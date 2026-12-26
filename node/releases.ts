import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bounded, releaseFile, releaseProof } from '../shared/download.js'
import { canAdvance, compare, inspectRelease, publisher, releaseURL, type Release } from '../shared/release.js'
import type { Store } from './store.js'

export const installed:string = JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).version
const checkpoint = 'release:highest'

async function rebuild() {
  const script = new URL('../scripts/runtime.mjs',import.meta.url)
  const {runtimeArchive} = await import(script.href)
  return runtimeArchive() as Uint8Array
}

// An explicit desktop action can use the official release as a fallback. Never
// follow a URL from the proof, a post, a peer, or an arbitrary redirect.
async function official(release:Release,signal:AbortSignal) {
  let url = new URL(releaseURL(release.version))
  for (let i=0;i<4;i++) {
    const response = await fetch(url,{redirect:'manual',signal,credentials:'omit'})
    if (response.status<300 || response.status>=400) return bounded(response,release.bytes)
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (!location) break
    url = new URL(location,url)
    if (url.protocol!=='https:' || url.username || url.password || url.port ||
        !['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(url.hostname)) break
  }
  throw new Error('Unavailable release')
}

function matches(release:Release, data:Uint8Array) {
  return release.bytes===data.length && createHash('sha256').update(data).digest('hex')===release.sha256
}

export class Releases {
  private known?:Release
  private cached?:Uint8Array
  private readonly file:string
  private stopped = false
  private jobs = new Set<Promise<void>>()
  private controller = new AbortController()
  private fetching = false
  private rebuilding?:string
  private checked = new Map<string,number>()

  constructor(private store:Store, directory:string, readonly version=installed,
              readonly key=publisher, private copy=rebuild) {
    this.file = join(directory,'verified-release.zip')
    const row = store.db.prepare('SELECT value FROM settings WHERE key=?').get(checkpoint)
    if (!row) return
    const proof = JSON.parse(String(row.value))
    // Retain the rollback floor even after the proof expires. Never serve expired data.
    this.known = inspectRelease(proof,key,proof.created_at*1000)
    if (!this.known) throw new Error('Invalid saved release proof')
    const current = this.active()
    if (current) this.restore(current)
  }

  active() {
    const known = this.known
    if (known && known.expires>Date.now()/1000 && known.proof.created_at<=Date.now()/1000+300 &&
        compare(known.version,this.version)>=0) return known
  }

  info = () => {
    const release = this.active()
    if (!release) return
    return {version:release.version, digest:release.sha256, cached:!!this.cached,
      newer:compare(release.version,this.version)>0}
  }

  offer(input:unknown) {
    const next = inspectRelease(input,this.key)
    if (this.stopped || !next || !canAdvance(this.version,this.known,next)) return false
    this.store.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(checkpoint,JSON.stringify(next.proof))
    if (this.known?.sha256!==next.sha256) this.cached = undefined
    this.known = next
    this.checked.clear()
    this.restore(next)
    return true
  }

  private run(task:()=>Promise<void>) {
    const job = task().catch(()=>{/* A missing copy never blocks forum traffic. */}).finally(()=>this.jobs.delete(job))
    this.jobs.add(job)
    return job
  }

  private restore(next:Release) {
    if (this.cached) return
    try {
      const file = lstatSync(this.file)
      if (file.isFile() && file.size===next.bytes && this.keep(next,readFileSync(this.file),false)) return
    } catch { /* Missing or unreadable copy. */ }
    if (this.version!==next.version || this.rebuilding===next.sha256) return
    this.rebuilding = next.sha256
    void this.run(async()=>{
      try { this.keep(next,await this.copy(),false) }
      finally { this.rebuilding=undefined }
    })
  }

  private keep(release:Release,data:Uint8Array,persist:boolean) {
    if (this.stopped || this.active()?.sha256!==release.sha256 || !matches(release,data)) return false
    if (persist) {
      const temp = this.file+'.'+randomUUID()+'.tmp'
      writeFileSync(temp,data,{mode:0o600,flag:'wx',flush:true})
      renameSync(temp,this.file)
    }
    this.cached = data
    return true
  }

  read(digest:string) {
    const release = this.active()
    if (release && release.sha256===digest && this.cached) return this.cached
  }

  // Only call for explicitly configured peers. The content-addressed file is
  // fetched once, then this node can serve it without a working upstream.
  async syncPeer(origin:string) {
    if (this.stopped || (this.checked.get(origin)??0)>Date.now()) return
    this.checked.set(origin,Date.now()+60000)
    await this.run(async()=>{
      const signal = AbortSignal.any([this.controller.signal,AbortSignal.timeout(20000)])
      const input = await releaseProof(origin,signal)
      this.offer(input)
      const release = this.active()
      if (!release || release.proof.id!==input?.id || this.cached || this.fetching || this.stopped) return
      this.fetching = true
      try {
        const bytes = await releaseFile(origin,'/'+release.sha256+'.zip',release.bytes,signal)
        this.keep(release,bytes,true)
      } finally { this.fetching=false }
    })
  }

  async github(digest:string) {
    if (this.fetching || this.stopped) return false
    const release = this.active()
    if (!release || release.sha256!==digest) return false
    if (this.cached) return true
    this.fetching = true
    await this.run(async()=>{
      try {
        const signal = AbortSignal.any([this.controller.signal,AbortSignal.timeout(45000)])
        this.keep(release,await official(release,signal),true)
      } finally { this.fetching=false }
    })
    return !!this.read(digest)
  }

  async stop() {
    this.stopped = true
    this.controller.abort()
    await Promise.all(this.jobs)
  }
}
