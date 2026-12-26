import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Envelope } from '../shared/envelope.js'
import { compare, inspectRelease, publisher, type Release } from '../shared/release.js'
import { atomicSave, privateUpdates } from './policy.js'
import { unpackVerified } from './unpack.js'

export interface BootState {
  active?:Envelope
  previous?:Envelope
  pending?:Envelope
  failed?:Envelope
}
export type Program = { root:string; version:string; proof?:Envelope; cleanup:()=>void }

export class Slots {
  readonly directory:string
  private file:string
  state:BootState
  constructor(data:string,readonly base:Program,private key=publisher) {
    this.directory = privateUpdates(data)
    this.file = join(this.directory,'versions.json')
    this.state = existsSync(this.file) ? JSON.parse(readFileSync(this.file,'utf8')) : {}
    for (const item of [this.state.active,this.state.previous,this.state.failed,this.state.pending]) {
      if (item) this.known(item)
    }
  }

  // Already installed programs remain bootable after an announcement expires.
  // Fresh candidates always need a currently valid proof.
  known(proof:Envelope) {
    const release = inspectRelease(proof,this.key,proof.created_at*1000)
    if (!release || proof.created_at>Date.now()/1000+300) throw new Error('Invalid saved program')
    return release
  }

  save(state:BootState) {
    atomicSave(this.file,JSON.stringify(state)+'\n')
    this.state=state
  }

  eligible(input:unknown,current:string) {
    const next = inspectRelease(input,this.key)
    if (!next || compare(next.version,current)<=0 || compare(next.version,this.base.version)<=0) return
    for (const known of [this.state.active,this.state.failed]) {
      if (known && compare(next.version,this.known(known).version)<=0) return
    }
    return next
  }

  private program(release:Release,bytes:Uint8Array):Program {
    if (release.bytes!==bytes.byteLength || createHash('sha256').update(bytes).digest('hex')!==release.sha256) {
      throw new Error('Damaged signed program')
    }
    const root = unpackVerified(this.directory,release.version,bytes)
    return {root,proof:release.proof,version:release.version,cleanup:()=>rmSync(root,{recursive:true,force:true})}
  }

  stage(input:unknown,bytes:Uint8Array,current:string) {
    const release = this.eligible(input,current)
    if (!release) throw new Error('Untrusted or stale update')
    const program = this.program(release,bytes)
    try { atomicSave(join(this.directory,release.sha256+'.zip'),bytes) }
    catch (error) { program.cleanup(); throw error }
    return program
  }

  load(proof?:Envelope):Program {
    if (!proof) return this.base
    const release = this.known(proof)
    if (compare(release.version,this.base.version)<=0) return this.base
    const file = join(this.directory,release.sha256+'.zip')
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size!==release.bytes) throw new Error('Invalid installed package')
    return this.program(release,readFileSync(file))
  }
}
