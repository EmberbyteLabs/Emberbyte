import { randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

type Session = { invite:string; close:()=>Promise<void> }

// The owner must be on the loopback page. Never trust a forwarded address or
// expose the control key on the LAN listener, even to an invited participant.
export class Desktop {
  private readonly key = randomBytes(24).toString('base64url')
  private session?: Session
  private changes = Promise.resolve()
  private shuttingDown = false

  constructor(private port:number, private start:()=>Promise<Session>) {}

  private local(req:IncomingMessage) {
    const {host,origin} = req.headers
    const suffix = this.port === 80 ? '' : ':'+this.port
    return req.socket.remoteAddress === '127.0.0.1' &&
      (host === '127.0.0.1'+suffix || host === 'localhost'+suffix) &&
      (!origin || origin === 'http://'+host) &&
      (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin') &&
      !Object.keys(req.headers).some(k=>k==='forwarded' || k==='via' || k.startsWith('x-forwarded-'))
  }

  info(req:IncomingMessage) {
    return this.local(req) ? {shareKey:this.key, invite:this.session?.invite} : {}
  }

  authorized(req:IncomingMessage) {
    return this.local(req) && req.method === 'POST' &&
      req.headers.origin === 'http://'+req.headers.host &&
      req.headers['x-emberbyte-share'] === this.key
  }

  set(enabled:boolean) {
    // Serialize clicks from multiple tabs and process shutdown. A failed bind
    // must not leave a working QR or prevent a later attempt.
    const next = this.changes.then(async ()=>{
      if (enabled) {
        if (!this.session && !this.shuttingDown) this.session = await this.start()
      } else if (this.session) {
        const active = this.session
        this.session = undefined
        await active.close()
      }
    })
    this.changes = next.catch(()=>{})
    return next
  }

  shutdown() {
    this.shuttingDown = true
    return this.set(false)
  }
}
