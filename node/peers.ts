import { deliver, Limited } from '../shared/limits.js'
import { NetworkError, nodeInfo, pull, push } from '../shared/network.js'
import type { Releases } from './releases.js'
import { CapacityError, type Store } from './store.js'

// Only the node operator can configure remote URLs. Peer-supplied links are never followed.
export function peerOrigins(setting = '') {
  const origins = setting.split(',').map(x => x.trim()).filter(Boolean).map(raw => {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid EMBER_PEERS origin')
    return url.origin
  })
  return [...new Set(origins)]
}

type Checkpoint = { nodeId: string; received: number; sent: number }

export async function exchange(store: Store, origin: string) {
  const info = await nodeInfo(origin)
  if (info.forum !== store.forum) throw new Error('Different forum')
  if (info.nodeId === store.id) throw new Error('Already local')
  const key = 'peer:' + origin
  const row = store.db.prepare('SELECT value FROM settings WHERE key=?').get(key)
  let mark: Checkpoint = row ? JSON.parse(String(row.value)) : {nodeId: info.nodeId, received: 0, sent: 0}
  if (mark.nodeId !== info.nodeId || mark.received > info.count || mark.sent > store.count) {
    mark = {nodeId: info.nodeId, received: 0, sent: 0}
  }
  const save = () => store.db.prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)').run(key, JSON.stringify(mark))
  let received = 0
  let sent = 0
  let incomingFull = false
  let outgoingFull = false
  let delayed: Limited | undefined
  // Bound work per round. Only advance a cursor after a successful transaction or receipt.
  for (let i = 0; i < 8; i++) {
    if (!incomingFull && mark.received < info.count) {
      const page = await pull(origin, info.nodeId, mark.received)
      if (page.cursor === mark.received) throw new Error('Stalled peer')
      try {
        const delivery = await deliver(page.events, rows=>store.merge(rows,key))
        received += delivery.result.added
        mark.received += delivery.count
        save()
      } catch (err) {
        if (err instanceof Limited) delayed = err
        else if (!(err instanceof CapacityError)) throw err
        incomingFull = true
      }
    }
    if (!outgoingFull && mark.sent < store.count) {
      const page = store.page(mark.sent)
      try {
        const delivery = await deliver(page.events, rows=>push(origin,info.nodeId,rows))
        sent += delivery.result
        mark.sent += delivery.count
        save()
      } catch (err) {
        if (err instanceof Limited) delayed = err
        else if (!(err instanceof NetworkError) || err.status !== 507) throw err
        outgoingFull = true
      }
    }
    if ((outgoingFull || mark.sent >= store.count) && (incomingFull || mark.received >= info.count)) break
  }
  if (delayed) throw delayed
  if (incomingFull || outgoingFull) throw new CapacityError('Peer sync incomplete')
  return { received, sent }
}

export function connectPeers(store: Store, origins: string[], interval: number, releases?:Releases) {
  const online = new Set<string>()
  const failures = new Set<string>()
  let stopped = false
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const running = new Set<Promise<void>>()
  function round(origin: string) {
    let next = interval
    const task = exchange(store, origin).then(() => {
      if (!stopped) void releases?.syncPeer(origin)
      online.add(origin)
      failures.delete(origin)
    }).catch(error => {
      if (error instanceof Limited) next = Math.max(interval,error.seconds * 1000)
      online.delete(origin)
      if (!failures.has(origin)) console.warn('Peer sync interrupted, will retry:', origin)
      failures.add(origin)
    }).finally(() => {
      running.delete(task)
      if (!stopped) timers.set(origin, setTimeout(() => round(origin), next))
    })
    running.add(task)
  }
  for (const origin of origins) round(origin)
  return {
    status: () => ({ configured: origins.length, online: online.size }),
    stop: async () => {
      stopped = true
      for (const timer of timers.values()) clearTimeout(timer)
      await Promise.all(running)
    }
  }
}
