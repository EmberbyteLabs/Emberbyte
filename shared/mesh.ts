import { idPattern, verify, type Entry } from './events.js'
import type { Envelope } from './envelope.js'
import { PUBLIC } from './forum.js'
import { Limited } from './limits.js'

export const maxFrame=24576
const pageSize=16
const maxIds=20000
const utf8=new TextEncoder()

export interface MeshCallbacks {
  send:(frame:string)=>void
  store:(record:Entry)=>Promise<number>
  status:(sent:number,received:number)=>void
  failed:()=>void
  announcement?:(proof:Envelope)=>void
}

// The transport is reliable and ordered. There is at most one unacknowledged
// record in each direction. No server, node name, IP, nickname or clock cursor
// decides which records are missing. A new connection can start from scratch.
export class Mesh {
  private stopped=false
  private running=false
  private ready=false
  private sent=0
  private received=0
  private rescanned=0
  private requested=0
  private messages=0
  private window=Date.now()
  private chain=Promise.resolve()
  private reading=0
  private local=new Map<string,Entry>()
  private queue=new Set<string>()
  private known=new Set<string>()
  private asked:string[]=[]
  private offered:string[]=[]
  private sending:string[]=[]
  private backoff?:ReturnType<typeof setTimeout>
  private timer?:ReturnType<typeof setTimeout>

  constructor(private callbacks:MeshCallbacks) {}

  start(announcement?:Envelope) {
    if (this.running || this.stopped) return
    this.running=true
    this.write('hello',PUBLIC,announcement)
    this.deadline()
  }

  // The caller supplies only explicitly shared records. Recheck the current
  // selection on every actual send, even if the ID has already been advertised.
  update(records:readonly Entry[]) {
    if (this.stopped) return
    this.local=new Map(records.filter(r=>r.version===2).map(r=>[r.id,r]))
    this.queue=new Set([...this.local.keys()].filter(id=>!this.known.has(id)))
    this.pump()
  }

  refresh() {
    if (!this.ready || this.stopped || Date.now()-this.requested<3000) return
    this.requested=Date.now()
    this.write('refresh',PUBLIC)
    this.reconcile()
  }

  private reconcile() {
    if (Date.now()-this.rescanned<3000) return
    this.rescanned=Date.now()
    this.known.clear()
    this.queue=new Set(this.local.keys())
    this.pump()
  }

  receive(text:string) {
    if (this.stopped) return
    if (Date.now()-this.window>10000) {this.window=Date.now();this.messages=0}
    if (!this.running || typeof text!=='string' || text.length>maxFrame ||
        utf8.encode(text).length>maxFrame || ++this.reading>32 || ++this.messages>3000) return this.fail()
    this.chain=this.chain.then(async()=>{
      if (!this.stopped) await this.read(JSON.parse(text))
    }).catch(()=>this.fail()).finally(()=>{this.reading--})
  }

  private write(kind:string, data:unknown, announcement?:Envelope) {
    if (this.stopped) return
    try {
      const text=JSON.stringify(announcement ? [kind,data,announcement] : [kind,data])
      if (utf8.encode(text).length>maxFrame) throw new Error()
      this.callbacks.send(text)
    } catch { this.fail() }
  }

  private deadline() {
    clearTimeout(this.timer)
    if (!this.stopped && (!this.ready || this.asked.length || this.offered.length || this.sending.length)) {
      this.timer=setTimeout(()=>this.fail(),120000)
    }
  }

  private pump() {
    if (!this.ready || this.stopped || this.backoff || this.offered.length || this.sending.length) return
    for (const id of this.queue) {
      this.queue.delete(id)
      if (this.known.has(id)) continue
      this.offered.push(id)
      if (this.offered.length===pageSize) break
    }
    if (this.offered.length) {
      this.write('offer',this.offered)
      this.deadline()
    }
  }

  private next() {
    const id=this.sending[0]
    if (id) {
      const record=this.local.get(id)
      if (record) this.write('item',record)
      else this.write('skip',id)
    } else this.pump()
    this.deadline()
  }

  private remember(ids:string[]) {
    for (const id of ids) {
      this.known.add(id)
      this.queue.delete(id)
    }
    if (this.known.size>maxIds*2) throw new Error('Too many IDs')
  }

  private list(input:unknown):string[] {
    if (!Array.isArray(input) || input.length>pageSize ||
        input.some(id=>typeof id!=='string' || !idPattern.test(id)) ||
        new Set(input).size!==input.length) throw new Error('Invalid list')
    return input
  }

  private async read(frame:unknown) {
    if (!Array.isArray(frame) || (frame.length!==2 && !(frame.length===3 && frame[0]==='hello'))) {
      throw new Error('Invalid frame')
    }
    const [kind,data]=frame
    if (!this.ready) {
      if (kind!=='hello' || data!==PUBLIC) throw new Error('Unknown forum')
      // Only an initial hello can carry one live proof. Keep it out of the
      // post queue and updater. A bad optional proof cannot block discussion.
      if (frame.length===3 && this.callbacks.announcement && JSON.stringify(frame[2]).length<=2048) {
        const {inspectRelease}=await import('./release.js')
        const release=inspectRelease(frame[2])
        if (this.stopped) return
        if (release) this.callbacks.announcement(release.proof)
      }
      this.ready=true
      this.callbacks.status(0,0)
      this.pump()
    } else if (kind==='refresh' && data===PUBLIC) {
      this.reconcile()
    } else if (kind==='offer' && !this.asked.length) {
      const ids=this.list(data)
      if (!ids.length) throw new Error('Empty offer')
      this.remember(ids)
      this.asked=ids.filter(id=>!this.local.has(id))
      this.write('need',this.asked)
    } else if (kind==='need' && this.offered.length) {
      const ids=this.list(data)
      if (ids.some(id=>!this.offered.includes(id))) throw new Error('Unexpected request')
      this.remember(this.offered.filter(id=>!ids.includes(id)))
      this.offered=[]
      this.sending=ids
      this.next()
    } else if (kind==='item' && this.asked.length && data?.id===this.asked[0]) {
      const entry=await verify(data)
      if (!entry || entry.version!==2) throw new Error('Invalid signed record')
      if (this.stopped) return
      try {
        const added=await this.callbacks.store(entry)
        if (this.stopped) return
        this.received+=added
        this.asked.shift()
        this.write('saved',entry.id)
        this.callbacks.status(this.sent,this.received)
      } catch (error) {
        if (!(error instanceof Limited)) throw error
        this.asked=[]
        this.write('retry',[entry.id,Math.min(300,error.seconds)])
      }
    } else if (kind==='skip' && this.asked.length && this.asked[0]===data) {
      this.asked.shift()
      this.write('skipped',data)
    } else if ((kind==='saved' || kind==='skipped') && this.sending.length && data===this.sending[0]) {
      this.sending.shift()
      if (kind==='saved') {
        this.remember([data])
        this.callbacks.status(++this.sent,this.received)
      } else this.queue.delete(data)
      this.next()
    } else if (kind==='retry' && this.sending.length && Array.isArray(data) && data.length===2 &&
        data[0]===this.sending[0] && Number.isInteger(data[1]) && data[1]>=1 && data[1]<=300) {
      for (const id of this.sending) if (this.local.has(id)) this.queue.add(id)
      this.sending=[]
      this.backoff=setTimeout(()=>{this.backoff=undefined;this.pump()},data[1]*1000)
    } else throw new Error('Out of order')
    this.deadline()
  }

  private fail() {
    if (this.stopped) return
    this.close()
    this.callbacks.failed()
  }

  close() {
    this.stopped=true
    clearTimeout(this.backoff)
    clearTimeout(this.timer)
    this.local.clear()
    this.known.clear()
    this.queue.clear()
  }
}
