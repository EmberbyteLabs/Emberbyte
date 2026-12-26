import { createHash } from 'node:crypto'
import type { Entry } from '../shared/events.js'
import { duplicateMs, Limited, reservations, waitSeconds, windowMs, type Stamp } from '../shared/limits.js'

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
    const pending = reservations(this.stamps,source,events,exists,
      message=>createHash('sha256').update(message).digest('hex'),now)
    return () => { this.stamps.push(...pending) }
  }
}
