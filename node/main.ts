import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer as httpsServer } from 'node:https'
import { Desktop } from './desktop.js'
import { appFiles } from './static.js'
import { join } from 'node:path'
import { LOCAL, PUBLIC } from '../shared/forum.js'
import { Releases, installed } from './releases.js'
import { AutomaticUpdates } from './auto.js'
import type { Entry } from '../shared/events.js'
import { connectRelays, relayURLs } from './relays.js'
import { connectPeers, peerOrigins } from './peers.js'
import { createHandler, createNode } from './server.js'
import { chooseAdapter, localShare } from './lan.js'
import { invitation, privateIPv4 } from '../shared/invite.js'
import { Store } from './store.js'

const managed = !!process.send && process.env.EMBER_BOOT === 'managed'
const probe = !!process.send && process.env.EMBER_BOOT === 'probe'
let active = probe
let stopping = false
const directory = process.env.EMBER_DATA || '.emberbyte'
const host = process.env.EMBER_HOST || '127.0.0.1'
const port = Number(process.env.PORT ?? 4173)
const limit = Number(process.env.EMBER_LIMIT ?? 20000)
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid EMBER_LIMIT')

const nearbyOnly = process.argv.includes('--offline') || process.env.EMBER_OFFLINE==='1'
const mode = process.env.EMBER_NETWORK ?? 'public'
if (mode !== 'public' && mode !== 'local') throw new Error('Invalid EMBER_NETWORK, use public or local')
const forum = mode === 'public' ? PUBLIC : LOCAL
const urls = mode === 'public' ? relayURLs(process.env.EMBER_RELAYS) : []
const origins = peerOrigins(process.env.EMBER_PEERS)
if (nearbyOnly && origins.some(origin=>{
  const host=new URL(origin).hostname
  return host!=='127.0.0.1' && host!=='[::1]' && !privateIPv4(host)
})) throw new Error('Offline peers require explicit loopback or private IPv4 addresses')
const interval = Number(process.env.EMBER_SYNC_MS ?? 10000)
if (!Number.isSafeInteger(interval) || interval < 1000 || interval > 3600000) throw new Error('Invalid EMBER_SYNC_MS')

const sharing = process.argv.includes('--share')
const publicURL = process.env.EMBER_PUBLIC_URL
if (publicURL && (!invitation(publicURL) || !publicURL.startsWith('https://'))) {
  throw new Error('EMBER_PUBLIC_URL must be a reachable HTTPS origin, without a path or credentials.')
}
const localMode = host === '127.0.0.1' && !!port && !publicURL && !process.env.EMBER_TLS_CERT && !origins.length
if (sharing && !localMode) {
  throw new Error('For a local gathering, use loopback and a fixed port without TLS, a public URL or upstream peers.')
}

mkdirSync(directory, {recursive: true, mode: 0o700})
const file = forum === PUBLIC ? 'public-v1.sqlite' : 'forum.sqlite'
const store = new Store(join(directory, file), limit, process.env.EMBER_KEY_FILE || undefined,forum)
const releases = forum===PUBLIC && !nearbyOnly ? new Releases(store,directory) : undefined
if (releases && process.env.EMBER_RELEASE_FILE) {
  const payload = readFileSync(process.env.EMBER_RELEASE_FILE)
  if (payload.byteLength>4096) throw new Error('Invalid EMBER_RELEASE_FILE')
  const signed = JSON.parse(payload.toString('utf8'))
  if (!releases.offer(signed) && releases.active()?.proof.id!==signed?.id) {
    console.warn('Release file ignored. Check publisher, version and expiry.')
  }
}
let peers: ReturnType<typeof connectPeers> | undefined
let relays: ReturnType<typeof connectRelays> | undefined
const updates = managed && releases ? new AutomaticUpdates(directory,releases) : undefined
const cert = process.env.EMBER_TLS_CERT
const key = process.env.EMBER_TLS_KEY
if (Boolean(cert) !== Boolean(key)) throw new Error('Provide both EMBER_TLS_CERT and EMBER_TLS_KEY')
const serveApp = appFiles(fileURLToPath(new URL('../../dist/', import.meta.url)))
const base = {
  store, releases, updates, serveApp, ready:()=>active,
  peers:()=>peers?.status() ?? {configured:0,online:0},
  relays:urls.length && !probe ? ()=>relays!.status() : undefined,
  onInsert:(event:Entry)=>relays?.enqueue(event)
}
function activate(failed?:string) {
  if (stopping || peers || probe) return
  peers = connectPeers(store, origins, interval,releases)
  relays = urls.length ? connectRelays(store,urls,releases,nearbyOnly) : undefined
  updates?.start(failed)
  active = true
  const addr = server.address()
  console.log(nearbyOnly ? 'Emberbyte · Offline. Public relays and online updates disabled.' : relays ? 'Emberbyte public forum · Public records sync to independent relays.' : 'Emberbyte local mode · Public relays disabled.')
  if (addr && typeof addr === 'object') console.log('Emberbyte · ' + (cert ? 'https' : 'http') + '://' + host + ':' + addr.port)
  if (sharing) console.log('Local sharing on. Open the forum on this computer to show the QR code. Stop with Ctrl+C.')
  if (managed) process.send?.({type:'online',version:installed})
}
async function openLocalNetwork() {
  const lan = localShare(chooseAdapter(process.env.EMBER_LAN_IP),port)
  const nearby = createNode({...base,invite:lan.invite,allow:lan.allow})
  await new Promise<void>((resolve,reject) => {
    nearby.once('error',reject)
    nearby.listen(port,lan.host,()=>{
      nearby.off('error',reject)
      resolve()
    })
  })
  return {
    invite:lan.invite,
    close:()=>new Promise<void>(resolve=>{
      nearby.close(()=>resolve())
      nearby.closeAllConnections()
    })
  }
}
const desktop = localMode && (sharing || process.argv.includes('--desktop'))
  ? new Desktop(port,openLocalNetwork) : undefined
const options = { ...base, invite:publicURL, desktop, archiveDirectory:desktop ? directory : undefined }
const server = cert && key
  ? httpsServer({cert: readFileSync(cert), key: readFileSync(key), requestTimeout: 15000, headersTimeout: 10000}, createHandler(options))
  : createNode(options)
if (!serveApp) console.log('API only. Run npm run build:web and restart to enable the web interface.')
if (managed || probe) {
  process.on('message',message=>{
    const input = message as {type?:string; failed?:string}
    if (input?.type==='stop') shutdown()
    if (managed && input?.type==='activate') activate(input.failed)
    if (managed && input?.type==='result') updates?.result(input.failed)
  })
  process.once('disconnect',shutdown)
}
server.listen(port, host, async () => {
  try {
    if (sharing) await desktop!.set(true)
    if (managed || probe) {
      const addr = server.address()
      if (!serveApp || !addr || typeof addr!=='object') throw new Error('Missing build or listener')
      const count = store.count
      if (count) store.page(count-1)
      process.send?.({type:'ready',version:installed,protocol:1,forum,port:addr.port,nodeId:store.id,count})
    } else activate()
  } catch {
    console.error('Node startup failed. Check the app files, data and listener.')
    process.exitCode = 1
    shutdown()
  }
})
function shutdown() {
  if (stopping) return
  stopping = true
  active = false
  updates?.stop()
  const drained = Promise.all([peers?.stop(),relays?.stop(),releases?.stop()])
  const closing = new Promise<void>(resolve => server.close(() => resolve()))
  void Promise.all([drained,closing,desktop?.shutdown()]).then(() => {
    store.close()
    if (process.connected) process.disconnect()
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
