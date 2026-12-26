import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer as httpsServer } from 'node:https'
import { appFiles } from './static.js'
import { join } from 'node:path'
import { connectPeers, peerOrigins } from './peers.js'
import { createHandler, createNode } from './server.js'
import { chooseAdapter, localShare } from './lan.js'
import { invitation } from '../shared/invite.js'
import { Store } from './store.js'

const directory = process.env.EMBER_DATA || '.emberbyte'
const host = process.env.EMBER_HOST || '127.0.0.1'
const port = Number(process.env.PORT ?? 4173)
const limit = Number(process.env.EMBER_LIMIT ?? 20000)
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid EMBER_LIMIT')

const origins = peerOrigins(process.env.EMBER_PEERS)
const interval = Number(process.env.EMBER_SYNC_MS ?? 10000)
if (!Number.isSafeInteger(interval) || interval < 1000 || interval > 3600000) throw new Error('Invalid EMBER_SYNC_MS')

const sharing = process.argv.includes('--share')
const publicURL = process.env.EMBER_PUBLIC_URL
if (publicURL && (!invitation(publicURL) || !publicURL.startsWith('https://'))) {
  throw new Error('EMBER_PUBLIC_URL must be a reachable HTTPS origin, without a path or credentials.')
}
if (sharing && (host !== '127.0.0.1' || !port || publicURL || process.env.EMBER_TLS_CERT || origins.length)) {
  throw new Error('For a local gathering, use loopback and a fixed port without TLS, a public URL or upstream peers.')
}
const lan = sharing ? localShare(chooseAdapter(process.env.EMBER_LAN_IP),port) : undefined

mkdirSync(directory, {recursive: true, mode: 0o700})
const store = new Store(join(directory, 'forum.sqlite'), limit, process.env.EMBER_KEY_FILE || undefined)
const peers = connectPeers(store, origins, interval)
const cert = process.env.EMBER_TLS_CERT
const key = process.env.EMBER_TLS_KEY
if (Boolean(cert) !== Boolean(key)) throw new Error('Provide both EMBER_TLS_CERT and EMBER_TLS_KEY')
const serveApp = appFiles(fileURLToPath(new URL('../../dist/', import.meta.url)))
const options = { store, peers: peers.status, serveApp, invite:lan?.invite ?? publicURL }
const nearby = lan && createNode({...options,allow:lan.allow})
const server = cert && key
  ? httpsServer({cert: readFileSync(cert), key: readFileSync(key), requestTimeout: 15000, headersTimeout: 10000}, createHandler(options))
  : createNode(options)
if (!serveApp) console.log('API only. Run npm run build:web and restart to enable the web interface.')
server.listen(port, host, () => {
  if (lan && nearby) nearby.listen(port, lan.host, () => {
    console.log('Local sharing on. Open the forum on this computer to show the QR code. Stop with Ctrl+C.')
  })
  const addr = server.address()
  if (addr && typeof addr === 'object') console.log('Emberbyte · ' + (cert ? 'https' : 'http') + '://' + host + ':' + addr.port)
})
function shutdown() {
  const drained = peers.stop()
  const closing = [server,nearby].filter(s => s?.listening).map(s =>
    new Promise<void>(resolve => s!.close(() => resolve())))
  void Promise.all([drained,...closing]).then(() => store.close())
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
