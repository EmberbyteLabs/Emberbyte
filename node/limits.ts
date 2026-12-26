import { createHash } from 'node:crypto'
import type { Entry } from '../shared/events.js'
import { duplicateMs, group, Limited, maximum, normalizedMessage, waitSeconds, windowMs, type Group } from '../shared/limits.js'

type Stamp = { source:string; key:string; kind:Group; time:number; digest?:string }

export class Ingress {
  private attempts = new Map<string,number[]>()
  private stamps: Stamp[] = []

  // Bound request work before parsing JSON or checking signatures. Do not trust
  // client-supplied forwarding headers. All rate accounting is volatile.
  request(source:string, now=Date.now()) {
    const attempts = (this.attempts.get(source) ?? []).filter(t => t > now-windowMs)
    if (attempts.length >= 90) throw new Limited(waitSeconds(attempts[0]! + windowMs - now))
    if (!attempts.length && this.attempts.size >= 1024) {
      for (const [key,list] of this.attempts) if (list.at(-1)! <= now-windowMs) this.attempts.delete(key)
      if (this.attempts.size >= 1024) throw new Limited(60)
    }
    this.attempts.set(source,[...attempts,now])
  }

  // Only account for new records. Use the receiving node's clock, including
  // for imported files and peers. Commit counters only when SQLite commits.
  plan(source:string, events:Entry[], exists:(id:string)=>boolean, now=Date.now()) {
    this.stamps = this.stamps.filter(s => s.time > now-duplicateMs)
    const pending: Stamp[] = []
    const seen = new Set<string>()
    for (const [index,event] of events.entries()) {
      if (seen.has(event.id) || exists(event.id)) continue
      seen.add(event.id)
      const kind = group(event)
      const message = normalizedMessage(event)
      const digest = message ? createHash('sha256').update(message).digest('hex') : undefined
      let sameKey = 0, sameHost = 0, written = 0
      for (const previous of [this.stamps,pending]) {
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
          this.stamps.length + pending.length >= 6000) {
        throw new Limited(60,index)
      }
      pending.push({source, key:event.author, kind, time:now, digest})
    }
    return () => { this.stamps.push(...pending) }
  }
}
