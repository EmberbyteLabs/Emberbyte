import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createNode } from './server.js'
import { Store } from './store.js'

const directory = process.env.EMBER_DATA || '.emberbyte'
const host = process.env.EMBER_HOST || '127.0.0.1'
const port = Number(process.env.PORT ?? 4173)
const limit = Number(process.env.EMBER_LIMIT ?? 20000)
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid EMBER_LIMIT')

mkdirSync(directory, {recursive: true, mode: 0o700})
const store = new Store(join(directory, 'forum.sqlite'), limit)
const server = createNode({store})
server.listen(port, host, () => {
  const addr = server.address()
  if (addr && typeof addr === 'object') console.log('Emberbyte · http://' + host + ':' + addr.port)
})
function shutdown() {
  server.close(() => store.close())
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
