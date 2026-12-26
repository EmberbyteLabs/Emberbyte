import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { recordKind, validEnvelope, wrap, type Envelope } from '../shared/envelope.js'
import { verify } from '../shared/events.js'
import { PUBLIC } from '../shared/forum.js'
import { relayURLs } from '../shared/relays.js'
import { openForum, type ForumDB } from './local.js'

const encoder = new TextEncoder()
export async function openDevice(path:string, endpoints:string[], nearbyOnly=false) {
  const urls = nearbyOnly ? [] : relayURLs(endpoints.join(','))
  if (!path || urls.length !== endpoints.length) throw new Error('Invalid device configuration')
  const session = await openForum(path,PUBLIC,{
    urls, nearbyOnly, fingerprint:text=>bytesToHex(sha256(encoder.encode(text)))
  })
  // A relay-free build preserves every outstanding envelope and makes no delivery.
  if (nearbyOnly) return {...session,urls}
  const {db} = session
  // A new static build can replace an endpoint while messages are still offline.
  const tx = db.transaction(['pending','deliveries','envelopes'],'readwrite')
  try {
    const rows = tx.objectStore('deliveries')
    const remaining = new Set<string>()
    for (const [url,id] of await rows.getAllKeys()) {
      if (urls.includes(url)) remaining.add(id)
      else await rows.delete([url,id])
    }
    for (const id of await tx.objectStore('pending').getAllKeys()) {
      remaining.add(id)
      for (const url of urls) {
        if (!await rows.getKey([url,id])) await rows.add({url,id,due:0,attempts:0})
      }
    }
    const envelopes = tx.objectStore('envelopes')
    for (const id of await envelopes.getAllKeys()) if (!remaining.has(id)) await envelopes.delete(id)
    await tx.done
    return {...session, urls}
  } catch (error) {
    await tx.done.catch(()=>{})
    db.close()
    throw error
  }
}

export interface Delivery { url:string; id:string; lease:string; envelope:Envelope }

// One tab may send a particular copy at a time. A crash releases it after 15 s.
// Generate the outer ID inside the same transaction so every relay sees the same bytes.
export async function takeDelivery(db:ForumDB, url:string, now=Date.now()):Promise<Delivery|undefined> {
  const tx = db.transaction(['deliveries','records','envelopes'],'readwrite')
  const rows = tx.objectStore('deliveries')
  const envelopes = tx.objectStore('envelopes')
  const row = await rows.index('byDue').get(IDBKeyRange.bound([url,0],[url,now]))
  if (!row) { await tx.done; return }
  const {id} = row
  const entry = await tx.objectStore('records').get(id)
  const lease = crypto.randomUUID()
  await rows.put({...row,lease,due:now+15_000})
  let envelope = await envelopes.get(id)
  if (!envelope && entry) {
    envelope = wrap(recordKind,JSON.stringify(entry))
    await envelopes.add(envelope,id)
  }
  await tx.done
  if (!entry || entry.version !== 2 || entry.id !== id || !await verify(entry) ||
      !validEnvelope(envelope,recordKind) || envelope.content !== JSON.stringify(entry)) {
    throw new Error('Invalid stored submission')
  }
  return {url,id,lease,envelope}
}

export async function finishDelivery(db:ForumDB, item:Delivery, accepted:boolean, now=Date.now()) {
  const {url,id,lease} = item
  const tx = db.transaction(['deliveries','envelopes','pending'],'readwrite')
  const rows = tx.objectStore('deliveries')
  const row = await rows.get([url,id])
  const envelopes = tx.objectStore('envelopes')
  if (row && row.lease === lease && (await envelopes.get(id))?.id === item.envelope.id) {
    if (accepted) {
      await rows.delete([url,id])
      await tx.objectStore('pending').delete(id)
      if (!await rows.index('byId').getKey(id)) await envelopes.delete(id)
    } else {
      const due = now+Math.min(3600_000,5000*2**Math.min(row.attempts,10))
      await rows.put({url,id,due,attempts:row.attempts+1})
    }
  }
  await tx.done
}
