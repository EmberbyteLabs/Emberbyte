import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer as httpsServer } from 'node:https'
import { appFiles } from './static.js'
import { join } from 'node:path'
import { connectPeers, peerOrigins } from './peers.js'
import { createHandler, createNode } from './server.js'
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

mkdirSync(directory, {recursive: true, mode: 0o700})
const store = new Store(join(directory, 'forum.sqlite'), limit, process.env.EMBER_KEY_FILE || undefined)
const peers = connectPeers(store, origins, interval)
const cert = process.env.EMBER_TLS_CERT
const key = process.env.EMBER_TLS_KEY
if (Boolean(cert) !== Boolean(key)) throw new Error('Provide both EMBER_TLS_CERT and EMBER_TLS_KEY')
const serveApp = appFiles(fileURLToPath(new URL('../../dist/', import.meta.url)))
const options = { store, peers: peers.status, serveApp }
const server = cert && key
  ? httpsServer({cert: readFileSync(cert), key: readFileSync(key), requestTimeout: 15000, headersTimeout: 10000}, createHandler(options))
  : createNode(options)
if (!serveApp) console.log('API only. Run npm run build:web and restart to enable the web interface.')
server.listen(port, host, () => {
  const addr = server.address()
  if (addr && typeof addr === 'object') console.log('Emberbyte · ' + (cert ? 'https' : 'http') + '://' + host + ':' + addr.port)
})
function shutdown() {
  const drained = peers.stop()
  server.close(() => { void drained.then(() => store.close()) })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
