import type { Content, Entry } from './events.js'

export const windowMs = 60_000
export const duplicateMs = 120_000
export const maximum = {post:3, reply:10, reaction:30} as const
export type Group = keyof typeof maximum

export function group(event: Content): Group {
  return event.kind === 'post' || event.kind === 'reply' ? event.kind : 'reaction'
}

export function normalizedMessage(event: Content) {
  const clean = (text: string) => text.normalize('NFKC').toLowerCase()
    .replace(/[\s\u200b-\u200f\u2060\ufeff]+/gu,'')
  if (event.kind === 'post') return JSON.stringify(['post',clean(event.title),clean(event.body)])
  if (event.kind === 'reply') return JSON.stringify(['reply',event.target,clean(event.body)])
}

export class Limited extends Error {
  constructor(public readonly seconds: number, public readonly prefix=0, public readonly duplicate=false) {
    super('Please slow down')
  }
}

export function waitSeconds(remaining: number) {
  return Math.max(1,Math.ceil(remaining/1000))
}

// Give immediate feedback even offline. The receiving node makes its own decision.
export function checkDraft(entries: Entry[], author: string, draft: Content, now = Date.now()) {
  const recent = entries.filter(e => e.author === author && now - e.created < duplicateMs)
  const message = normalizedMessage(draft)
  if (message) {
    const duplicate = recent.find(e => normalizedMessage(e) === message)
    if (duplicate) throw new Limited(waitSeconds(duplicate.created + duplicateMs - now),0,true)
  }
  const kind = group(draft)
  const times = recent.filter(e => group(e) === kind && now - e.created < windowMs).map(e => e.created)
  if (times.length >= maximum[kind]) throw new Limited(waitSeconds(Math.min(...times) + windowMs - now))
}

// A node can decline a whole batch and tell us how much would fit. Advance only
// after a separate successful receipt for that prefix. A blocked item stays queued.
export async function deliver<T,R>(items:T[], send:(rows:T[])=>Promise<R>) {
  try { return {result:await send(items), count:items.length} }
  catch (error) {
    if (!(error instanceof Limited) || !Number.isInteger(error.prefix) ||
        error.prefix <= 0 || error.prefix >= items.length) throw error
    const prefix = items.slice(0,error.prefix)
    return {result:await send(prefix),count:prefix.length}
  }
}

export type Stamp = { source:string; key:string; kind:Group; time:number; digest?:string }

// Both stores check a snapshot of the last two minutes using arrival time.
// The caller commits the returned reservations together with the accepted rows.
export function reservations(stamps:Stamp[], source:string, events:Entry[], exists:(id:string)=>boolean,
    fingerprint:(message:string)=>string, now:number) {
  const pending: Stamp[] = []
  const seen = new Set<string>()
  for (const [index,event] of events.entries()) {
    if (seen.has(event.id) || exists(event.id)) continue
    seen.add(event.id)
    const kind = group(event)
    const message = normalizedMessage(event)
    const digest = message ? fingerprint(message) : undefined
    let sameKey = 0, sameHost = 0, written = 0
    for (const previous of [stamps,pending]) {
      for (const item of previous) {
        if (digest && item.digest === digest && (item.key === event.author || item.source === source)) {
          throw new Limited(waitSeconds(item.time+duplicateMs-now),index,true)
        }
        if (item.time <= now-windowMs) continue
        if (item.key === event.author && item.kind === kind) sameKey++
        if (item.source === source) {
          sameHost++
          if (item.kind !== 'reaction') written++
        }
      }
    }
    if (sameKey >= maximum[kind] || sameHost >= 100 || (kind !== 'reaction' && written >= 36) ||
        stamps.length + pending.length >= 6000) {
      throw new Limited(60,index)
    }
    pending.push({source, key:event.author, kind, time:now, digest})
  }
  return pending
}
