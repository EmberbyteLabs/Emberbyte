import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { AppHandler } from './server.js'

const mime = new Map(Object.entries({
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.png':'image/png', '.svg':'image/svg+xml',
  '.webmanifest':'application/manifest+json', '.woff2':'font/woff2'
}))

// Only the static application can be compressed. Never mix keys, cookies or
// user-controlled content with these buffers. RFC 9110 §12.5.3.
function encoding(header: string | undefined, compressed: boolean) {
  const weights = new Map<string, number>()
  for (const item of (header ?? '').toLowerCase().split(',')) {
    const match = /^(gzip|identity|\*)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/.exec(item.trim())
    if (match) weights.set(match[1]!, Number(match[2] ?? 1))
  }
  const wildcard = weights.get('*')
  const gzip = compressed ? weights.get('gzip') ?? wildcard ?? 0 : 0
  const identity = weights.get('identity') ?? (wildcard === 0 ? 0 : 1)
  if (gzip > 0 && gzip >= (weights.get('identity') ?? 0)) return 'gzip'
  return identity > 0 ? 'identity' : undefined
}

/** Snapshot only built public assets. A request path is never passed to the filesystem. */
export function appFiles(root: string): AppHandler | undefined {
  if (!existsSync(root)) return
  const files = new Map<string, {type: string; bytes: Buffer; gzip?: Buffer}>()
  const collect = (folder: string, prefix: string) => {
    for (const entry of readdirSync(folder, {withFileTypes:true})) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const path = join(folder,entry.name)
      const key = prefix + '/' + entry.name
      const type = key === '/emberbyte-source.zip' ? 'application/zip'
        : key === '/license.txt' || key === '/THIRD_PARTY.md' ? 'text/plain; charset=utf-8'
        : key === '/openapi.json' || key === '/event.schema.json' ? 'application/json; charset=utf-8'
        : mime.get(extname(entry.name))
      if (entry.isDirectory()) collect(path, key)
      else if (entry.isFile() && type) {
        const bytes = readFileSync(path)
        const text = type.startsWith('text/') || type.startsWith('application/json') || type === 'image/svg+xml' || type === 'application/manifest+json'
        const gzip = text && bytes.length >= 512 ? gzipSync(bytes) : undefined
        files.set(key, {type, bytes, gzip: gzip && gzip.length < bytes.length ? gzip : undefined})
      }
    }
  }
  collect(root,'')
  return (path, response) => {
    const file = files.get(path === '/' ? '/index.html' : path)
    if (!file) {
      response.writeHead(404)
      response.end()
      return
    }
    const selected = encoding(response.req?.headers['accept-encoding'], !!file.gzip)
    if (!selected) {
      response.writeHead(406, {Vary:'Accept-Encoding'})
      response.end()
      return
    }
    const body = selected === 'gzip' ? file.gzip! : file.bytes
    response.writeHead(200, {
      Vary:'Accept-Encoding',
      ...(selected === 'gzip' ? {'Content-Encoding':'gzip'} : {}),
      'Content-Type':file.type,
      'Content-Length':body.length,
      'Cache-Control':'no-cache'
    })
    response.end(body)
  }
}
