import { archivePage } from './archive.js'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AutomaticUpdates } from './auto.js'
import type { Releases } from './releases.js'
import { packageName } from '../shared/release.js'
import type { Desktop } from './desktop.js'
import type { RelayStatus } from '../shared/network.js'
import type { Entry } from '../shared/events.js'
import { PUBLIC } from '../shared/forum.js'
import { Limited } from '../shared/limits.js'
import { CapacityError, type Store } from './store.js'

export type AppHandler = (path: string, res: ServerResponse) => void
export interface ServerOptions {
  store: Store
  serveApp?: AppHandler
  relays?: () => RelayStatus
  onInsert?: (entry:Entry)=>void
  peers?: () => { configured: number; online: number }
  invite?: string
  desktop?: Desktop
  archiveDirectory?: string
  releases?: Releases
  ready?:()=>boolean
  updates?:AutomaticUpdates
  allow?: (req: IncomingMessage, res: ServerResponse) => boolean
}

function json(res: ServerResponse, code: number, data: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

class TooLarge extends Error {}

async function readBody(req: IncomingMessage) {
  const limit = 512 * 1024
  if (Number(req.headers['content-length']) > limit) throw new TooLarge()
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) throw new TooLarge()
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createHandler({store, serveApp, peers, invite, desktop, archiveDirectory, allow, onInsert, relays, releases, ready, updates}: ServerOptions): http.RequestListener {
  return async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    try {
      if (ready && !ready()) { req.resume(); return json(res,503,{error:'starting'}) }
      if (allow && !allow(req,res)) return
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname
      if (path==='/api/v1/archive') {
        req.resume()
        if (store.forum!==PUBLIC || !archiveDirectory || !desktop?.authorized(req)) {
          return json(res,403,{error:'owner_only'})
        }
        const after = url.searchParams.get('after') ?? '0'
        if (!/^\d{1,15}$/.test(after)) return json(res,400,{error:'invalid_cursor'})
        try { return json(res,200,await archivePage(archiveDirectory,Number(after))) }
        catch { return json(res,409,{error:'archive_unavailable'}) }
      }
      if (path==='/api/v1/updates/enable' || path==='/api/v1/updates/disable') {
        req.resume()
        if (!desktop?.authorized(req) || !updates) return json(res,403,{error:'owner_only'})
        return json(res,200,updates.set(path.endsWith('/enable')))
      }
      if (desktop && (path === '/api/v1/sharing/start' || path === '/api/v1/sharing/stop')) {
        req.resume()
        if (!desktop.authorized(req)) return json(res,403,{error:'local_only'})
        try {
          await desktop.set(path.endsWith('/start'))
          return json(res,200,desktop.info(req))
        } catch {
          return json(res,409,{error:'network_unavailable'})
        }
      }
      if (path === '/api/v1/info' && req.method === 'GET') {
        const owner = desktop?.info(req)
        return json(res, 200, {
          updates:owner?.shareKey ? updates?.status() : undefined,
          release:releases?.info(), version: 1, forum: store.forum, relays:relays?.(), nodeId: store.id, count: store.count, invite, ...owner,
          peers: peers?.() ?? { configured: 0, online: 0 }
        })
      }
      if (releases && path === '/api/v1/release' && req.method === 'GET') {
        const current = releases.active()
        return current ? json(res,200,current.proof) : json(res,404,{error:'release_unavailable'})
      }
      const download = /^\/api\/v1\/release\/([a-f0-9]{64})\.zip$/.exec(path)
      if (download && releases) {
        const digest=download[1]!
        if (req.method==='POST') {
          req.resume()
          if (!desktop?.authorized(req)) return json(res,403,{error:'local_only'})
          if (!await releases.github(digest)) return json(res,503,{error:'release_unavailable'})
        } else if (req.method!=='GET') return json(res,405,{error:'method'})
        const data=releases.read(digest)
        const current=releases.active()
        if (!data || !current) return json(res,404,{error:'release_unavailable'})
        res.writeHead(200,{
          'Content-Type':'application/zip','Content-Length':data.byteLength,'Cache-Control':'no-store',
          'Content-Disposition':'attachment; filename="'+packageName(current.version)+'"'
        })
        return res.end(data)
      }
      if (path === '/api/v1/events') {
        if (req.method === 'GET') {
          const cursor = url.searchParams.get('after') ?? '0'
          if (!/^\d{1,15}$/.test(cursor) || Number(cursor) > store.count) {
            return json(res, 400, {error: 'invalid_cursor'})
          }
          return json(res, 200, store.page(Number(cursor)))
        }
        if (req.method !== 'POST') return json(res, 405, {error:'method'})
        if (req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, {error:'cross_site'})
        if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
          req.resume()
          return json(res, 415, {error:'json_required'})
        }
        if (store.forum === PUBLIC && req.headers['x-emberbyte-forum'] !== PUBLIC) {
          req.resume()
          return json(res, 409, {error:'forum_mismatch'})
        }
        const source = req.socket.remoteAddress || 'unknown'
        store.ingress.request(source)
        const input = await readBody(req)
        try {
          return json(res, 200, await store.merge(input?.events, source, onInsert))
        } catch (err) {
          if (err instanceof CapacityError) return json(res, 507, {error: 'node_full'})
          if (err instanceof Error && err.message.startsWith('Invalid ')) {
            return json(res, 400, {error:'invalid_events'})
          }
          throw err
        }
      }
      if (serveApp && (req.method === 'GET' || req.method === 'HEAD')) return serveApp(path, res)
      json(res, 404, {error:'not_found'})
    } catch (err) {
      if (res.headersSent || res.destroyed) return
      if (err instanceof Limited) {
        req.resume()
        res.setHeader('Retry-After',String(err.seconds))
        res.setHeader('Emberbyte-Retry-Prefix',String(err.prefix))
        return json(res,429,{error:err.duplicate ? 'duplicate_message' : 'slow_down'})
      }
      if (err instanceof TooLarge) {
        req.resume()
        return json(res, 413, {error: 'too_large'})
      }
      if (err instanceof SyntaxError || err instanceof URIError) return json(res, 400, {error:'bad_request'})
      json(res, 500, {error:'internal_error'})
    }
  }
}

export function createNode(options: ServerOptions) {
  return http.createServer({requestTimeout: 15_000, headersTimeout: 10_000}, createHandler(options))
}
