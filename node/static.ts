import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { AppHandler } from './server.js'

const mime = new Map(Object.entries({
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.png':'image/png', '.svg':'image/svg+xml',
  '.webmanifest':'application/manifest+json', '.woff2':'font/woff2'
}))

/** Snapshot only built public assets. A request path is never passed to the filesystem. */
export function appFiles(root: string): AppHandler | undefined {
  if (!existsSync(root)) return
  const files = new Map<string, {type: string; bytes: Buffer}>()
  const collect = (folder: string, prefix: string) => {
    for (const entry of readdirSync(folder, {withFileTypes:true})) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const path = join(folder,entry.name)
      const key = prefix + '/' + entry.name
      const type = key === '/emberbyte-source.zip' ? 'application/zip'
        : key === '/license.txt' || key === '/THIRD_PARTY.md' ? 'text/plain; charset=utf-8'
        : mime.get(extname(entry.name))
      if (entry.isDirectory()) collect(path, key)
      else if (entry.isFile() && type) files.set(key, {type, bytes:readFileSync(path)})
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
    response.writeHead(200, {
      'Content-Type':file.type,
      'Content-Length':file.bytes.length,
      'Cache-Control':'no-cache'
    })
    response.end(file.bytes)
  }
}
