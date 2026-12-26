import { LOCAL, PUBLIC, type ForumId } from './forum.js'
import { localRoom } from './invite.js'
import { Limited } from './limits.js'
import { batchSize, type Entry } from './events.js'

export interface RelayStatus { configured:number; online:number; pending:number; full:boolean }
export interface AutoStatus {
  enabled:boolean
  phase:'idle'|'fetching'|'checking'|'retry'
  version:string
  failed?:string
}

export interface NodeInfo {
  updates?:AutoStatus
  version: 1
  forum: ForumId
  relays?: RelayStatus
  release?: {version:string; digest:string; cached:boolean; newer:boolean}
  nodeId: string
  count: number
  peers: { configured: number; online: number }
  invite?: string
  shareKey?: string
}
export interface Page { nodeId: string; cursor: number; more: boolean; events: unknown[] }

export class NetworkError extends Error {
  constructor(public readonly status: number) { super('Node returned HTTP ' + status) }
}

const natural = (num: unknown) => Number.isSafeInteger(num) && Number(num) >= 0

// Peers may be untrusted. Bound response size and time, including on streamed responses.
async function request(origin: string, path: string, events?: Entry[]) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const room = localRoom()
    const headers = new Headers()
    if (room && origin === location.origin) headers.set('X-Emberbyte-Room',room)
    if (events) {
      headers.set('Content-Type','application/json')
      if (events[0]?.version === 2) headers.set('X-Emberbyte-Forum',PUBLIC)
    }
    const response = await fetch(origin + '/api/v1/' + path, {
      headers,
      signal: controller.signal, redirect: 'error', cache: 'no-store', credentials: 'same-origin',
      ...(events ? {
        method: 'POST',
        body: JSON.stringify({ events })
      } : {})
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      if (response.status === 429) {
        const seconds = Number(response.headers.get('retry-after'))
        const prefix = Number(response.headers.get('emberbyte-retry-prefix'))
        throw new Limited(Number.isSafeInteger(seconds) && seconds > 0 ? Math.min(seconds,300) : 60,prefix)
      }
      throw new NetworkError(response.status)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let size = 0
    let data = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 512 * 1024) {
        await reader.cancel()
        throw new Error('Oversized response')
      }
      data += decoder.decode(value, { stream: true })
    }
    return JSON.parse(data + decoder.decode())
  } finally {
    clearTimeout(timer)
  }
}

export async function nodeInfo(origin: string): Promise<NodeInfo> {
  const info = await request(origin, 'info')
  if (info?.version !== 1 || typeof info.nodeId !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(info.nodeId) || !natural(info.count) ||
      !natural(info.peers?.online) || !natural(info.peers?.configured)) throw new Error('Invalid node')
  if (info.forum === undefined) info.forum = LOCAL
  if (info.forum !== LOCAL && info.forum !== PUBLIC) throw new Error('Unknown forum')
  const r = info.relays
  if (r !== undefined && (!natural(r?.configured) || !natural(r?.online) || r.online > r.configured ||
      !natural(r.pending) || typeof r.full !== 'boolean')) throw new Error('Invalid relay status')
  const auto = info.updates
  if (auto!==undefined && (typeof auto?.enabled!=='boolean' ||
      !['idle','fetching','checking','retry'].includes(auto.phase) ||
      typeof auto.version!=='string' || (auto.failed!==undefined && typeof auto.failed!=='string'))) {
    throw new Error('Invalid update status')
  }
  const release = info.release
  if (release !== undefined && (typeof release?.version!=='string' ||
      !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(release.version) || typeof release.digest!=='string' ||
      !/^[0-9a-f]{64}$/.test(release.digest) || typeof release.cached!=='boolean' ||
      typeof release.newer!=='boolean')) throw new Error('Invalid release status')
  return info
}

export async function pull(origin: string, id: string, after: number): Promise<Page> {
  const page = await request(origin, 'events?after=' + after)
  if (page?.nodeId !== id || !Array.isArray(page.events) || page.events.length > batchSize ||
      page.cursor !== after + page.events.length || typeof page.more !== 'boolean' ||
      (page.more && !page.events.length)) throw new Error('Invalid page')
  return page
}

export async function push(origin: string, id: string, events: Entry[]): Promise<number> {
  const ack = await request(origin, 'events', events)
  if (ack?.nodeId !== id || !natural(ack.added) || ack.added > events.length) throw new Error('Invalid receipt')
  return ack.added
}
