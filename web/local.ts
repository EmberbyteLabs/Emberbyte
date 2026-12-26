import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { batchSize, newIdentity, temporaryIdentity, verify, verifyBatch, type Entry, type Identity } from '../shared/events.js'
import { LOCAL, PUBLIC, eventVersion, type ForumId } from '../shared/forum.js'
import { Limited, deliver } from '../shared/limits.js'
import { localRoom } from '../shared/invite.js'
import { NetworkError, nodeInfo, pull, push } from '../shared/network.js'

interface LocalSchema extends DBSchema {
  keys: { key: string; value: Identity }
  records: { key: string; value: Entry }
  pending: { key: string; value: Entry }
  cursors: { key: string; value: number }
}

export type ForumDB = IDBPDatabase<LocalSchema>
const scopes = new WeakMap<ForumDB, ForumId>()
function scope(db: ForumDB) {
  const id = scopes.get(db)
  if (!id) throw new Error('Forum database not initialized')
  return id
}

// Ask before touching a key or queue. A cached selection only enables offline use.
// Every later exchange checks the scope again, including after a node restart.
export async function selectForum() {
  const key = 'ember:forum:' + (localRoom() ?? '')
  let current: ForumId
  try {
    current = (await nodeInfo(location.origin)).forum
  } catch {
    const known = localStorage.getItem(key)
    if (known !== PUBLIC && known !== LOCAL) throw new Error('Cannot identify forum')
    return known
  }
  try { localStorage.setItem(key, current) } catch { /* Online use only */ }
  return current
}

export async function openForum(name = 'emberbyte-v1', forum: ForumId = LOCAL) {
  const room = localRoom()
  const base = (forum === PUBLIC ? PUBLIC + ':' : '') + name
  const db = await openDB<LocalSchema>(room ? base + ':room:' + room : base, 1, {
    upgrade(store) {
      store.createObjectStore('keys')
      store.createObjectStore('records', {keyPath:'id'})
      store.createObjectStore('pending', {keyPath:'id'})
      store.createObjectStore('cursors')
    }
  })
  scopes.set(db,forum)
  if (room) return {db, ...await temporaryIdentity(forum === PUBLIC ? PUBLIC + ':' + room : room), temporary:true}
  let registered = false
  let identity = await db.get('keys', 'me')
  if (!identity) {
    const candidate = await newIdentity()
    // Recheck in an exclusive transaction in case two fresh tabs opened together.
    const tx = db.transaction('keys', 'readwrite')
    identity = await tx.store.get('me')
    if (!identity) {
      await tx.store.put(candidate, 'me')
      identity = candidate
      registered = true
    }
    await tx.done
  }
  return { db, identity, registered, temporary:false }
}

export async function readAll(db: ForumDB) {
  const records = await db.getAll('records')
  const valid: Entry[] = []
  for (let i = 0; i < records.length; i += 64) {
    const page = await Promise.all(records.slice(i, i + 64).map(value => verify(value)))
    for (const entry of page) if (entry && entry.version === eventVersion(scope(db))) valid.push(entry)
  }
  return valid
}

async function save(db: ForumDB, events: Entry[], checkpoint?: [string, number]) {
  const tx = db.transaction(['records', 'pending', 'cursors'], 'readwrite')
  const records = tx.objectStore('records')
  const added: Entry[] = []
  for (const entry of events) {
    if (await records.getKey(entry.id)) continue
    await records.add(entry)
    // Local submissions and files are queued atomically with the displayed record.
    if (!checkpoint) await tx.objectStore('pending').put(entry)
    added.push(entry)
  }
  if (checkpoint) await tx.objectStore('cursors').put(checkpoint[1], checkpoint[0])
  await tx.done
  return added
}

export async function enqueue(db: ForumDB, events: Entry[]) {
  const verified: Entry[] = []
  for (let i = 0; i < events.length; i += batchSize) {
    verified.push(...await verifyBatch(events.slice(i, i + batchSize),scope(db)))
  }
  return save(db, verified)
}

export const maxBundleBytes = 8 * 1024 * 1024
export function exportBundle(events: Entry[]) {
  const payload = JSON.stringify({ format: 'emberbyte-public-v1', events })
  if (events.length > 5000 || new TextEncoder().encode(payload).byteLength > maxBundleBytes) {
    throw new Error('Bundle too large')
  }
  return payload
}

export async function importBundle(db: ForumDB, file: Blob) {
  if (file.size > maxBundleBytes) throw new Error('Bundle too large')
  const input = JSON.parse(await file.text())
  if (input?.format !== 'emberbyte-public-v1' || !Array.isArray(input.events) ||
      !input.events.length || input.events.length > 5000) throw new Error('Invalid bundle')
  return enqueue(db, input.events)
}

export async function syncOnce(db: ForumDB, origin: string, active = () => true, retryAt = 0) {
  const info = await nodeInfo(origin)
  if (info.forum !== scope(db)) throw new Error('Different forum, reload required')
  let cursor = await db.get('cursors', info.nodeId) ?? 0
  if (cursor > info.count) cursor = 0
  const added: Entry[] = []
  let sent = 0
  let limitedUntil = retryAt > Date.now() ? retryAt : 0
  let full = false
  let more = false
  for (let n = 0; n < 8 && active(); n++) {
    const batch = full || limitedUntil ? [] : await db.getAll('pending', undefined, batchSize)
    if (batch.length && active()) {
      try {
        const safe = await verifyBatch(batch,info.forum)
        const delivery = await deliver(safe,rows=>push(origin,info.nodeId,rows))
        const tx = db.transaction('pending', 'readwrite')
        for (const event of batch.slice(0,delivery.count)) await tx.store.delete(event.id)
        await tx.done
        sent += delivery.count
      } catch (err) {
        // An outbox that cannot drain must not block reading the node.
        if (err instanceof Limited) limitedUntil = Date.now() + err.seconds * 1000
        else if (err instanceof NetworkError && err.status === 507) full = true
        else throw err
      }
    }
    if ((cursor < info.count || more) && active()) {
      const page = await pull(origin, info.nodeId, cursor)
      if (page.cursor === cursor && cursor < info.count) throw new Error('Stalled node')
      const verified = await verifyBatch(page.events,info.forum)
      added.push(...await save(db, verified, [info.nodeId, page.cursor]))
      cursor = page.cursor
      more = page.more
    }
    if (!more && (limitedUntil || full || batch.length < batchSize)) break
  }
  const queued = !full && !limitedUntil && active() && await db.count('pending') > 0
  // The initial node snapshot predates any new submissions in this round.
  if (sent && info.relays && active()) {
    const fresh = await nodeInfo(origin)
    if (fresh.forum === info.forum && fresh.nodeId === info.nodeId) info.relays = fresh.relays
  }
  return { info, received: added.length, added, sent, full, limitedUntil, more: more || queued, cursor }
}
