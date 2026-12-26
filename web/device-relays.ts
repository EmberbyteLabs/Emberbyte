import { publisher } from '../shared/release.js'
import { validEnvelope, recordKind, releaseKind, type Envelope } from '../shared/envelope.js'
import { PUBLIC } from '../shared/forum.js'
import type { Entry } from '../shared/events.js'
import { Limited } from '../shared/limits.js'
import { acceptRelay, DeviceFull, type ForumDB } from './local.js'
import { finishDelivery, takeDelivery, type Delivery, type openDevice } from './device-queue.js'

type State = { online:number; configured:number; full:boolean }
type Listener = {
  status:(state:State)=>void
  received:(added:Entry[])=>void
  confirmed:()=>void
  release?:(proof:Envelope)=>void
}
type Device = Awaited<ReturnType<typeof openDevice>>

export function startDevice(session:Device, listener:Listener) {
  const online = new Set<string>()
  let full = false
  const update = (url:string, ready:boolean, capacity=false)=>{
    if (ready) online.add(url)
    else online.delete(url)
    full ||= capacity
    listener.status({configured:session.urls.length,online:online.size,full})
  }
  const links = session.urls.map(url=>connect(session.db,url,listener,update))
  return {
    sync(scan=false) { for (const link of links) link.sync(scan) },
    stop() { for (const link of links) link.stop() }
  }
}

// One socket per configured endpoint. Neither messages nor invitation links can add one.
function connect(db:ForumDB, url:string, listener:Listener,
    update:(url:string,ready:boolean,full?:boolean)=>void) {
  const cursor = 'read:'+url
  let stopped = false
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let disconnect = ()=>{}
  let wake = (_scan:boolean)=>{}
  let connected = false

  function retry() {
    if (stopped) return
    connected = false
    update(url,false)
    const wait = Math.min(120_000,1500*2**Math.min(attempt++,7))
    timer = setTimeout(start,wait+Math.random()*500)
  }
  async function start() {
    if (stopped || connected) return
    connected = true
    let socket: WebSocket
    let started = Math.floor(Date.now()/1000)
    let since:number
    try {
      const mark = await db.get('cursors',cursor)
      if (stopped) return
      since = Math.max(0,Math.min(started,mark ?? 0)-300)
      socket = new WebSocket(url)
    } catch { retry(); return }

    let closed = false
    let ready = false
    let reading = 'live'
    let boundary = started+300
    let oldest = boundary
    let batch = 0
    let pages = 0
    let deadline = Date.now()+20_000
    let nextProbe = Date.now()+60_000
    let probe = false
    let pending:Delivery|undefined
    let busy = false
    let sentAt = 0
    let nextSend = 0
    let requested = false
    let queued = 0
    let chain = Promise.resolve()
    let throttled = false
    let full = false
    let messages = 0
    let windowStart = Date.now()
    let endDelay = ()=>{}

    function close() {
      if (closed) return
      closed = true
      clearInterval(tick)
      endDelay()
      socket.close()
      if (pending) void finishDelivery(db,pending,false).catch(()=>{})
      retry()
    }
    function send(...parts:unknown[]) {
      if (!closed && !stopped && socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(parts))
    }
    function subscribe(id:string,limit=100) {
      reading = id
      batch = 0
      oldest = boundary
      deadline = Date.now()+20_000
      send('REQ',id,{kinds:[recordKind],'#t':[PUBLIC],since,limit,
        ...(id==='live'?{}:{until:boundary})})
    }
    async function pump() {
      if (!ready || busy || pending || closed || stopped || Date.now()<nextSend) return
      busy = true
      requested = false
      try {
        const item = await takeDelivery(db,url)
        if (closed || stopped) return
        if (!item) { nextSend = requested ? 0 : Date.now()+8000; return }
        pending = item
        sentAt = Date.now()
        send('EVENT',item.envelope)
      } catch { close() } finally { busy=false }
    }
    wake = (scan:boolean)=>{
      requested=true
      nextSend=0
      if (scan && ready && !reading && !closed && !full) {
        // Renew the actual live subscription, including events missed on a stale socket.
        since=Math.max(0,started-300)
        started=Math.floor(Date.now()/1000)
        boundary=started+300
        subscribe('live')
      }
      void pump()
    }

    async function receive([type,id,value]:unknown[]) {
      if (closed || stopped || (id!=='live' && id!==reading)) return
      if (type==='EOSE' && id===reading && reading) {
        if (reading!=='live') send('CLOSE',reading)
        // Overlap the last second, then move past a repeated boundary.
        const until = oldest<boundary ? oldest : boundary-1
        if (batch && until>=since && !full) {
          // A full page may have cut through one second. Ask for a wider overlap
          // within our frame budget. A relay can still enforce a smaller hard cap.
          const limit = oldest<boundary && batch>=100 ? 160 : 100
          boundary = until
          subscribe('back-'+(++pages),limit)
        } else {
          reading = ''
          if (!full) await db.put('cursors',started,cursor)
        }
        return
      }
      if (type!=='EVENT' || full || !validEnvelope(value,recordKind)) return
      if (id===reading && value.created_at>=since && value.created_at<=boundary) {
        batch++
        oldest = Math.min(oldest,value.created_at)
      }
      let record:unknown
      try { record = JSON.parse(value.content) } catch { return }
      while (!stopped && !closed) {
        try {
          const added = await acceptRelay(db,url,record)
          if (added.length && !stopped) listener.received(added)
          return
        } catch (error) {
          if (error instanceof DeviceFull || (error instanceof DOMException && error.name==='QuotaExceededError')) {
            full = true
            update(url,ready,true)
            return
          }
          if (!(error instanceof Limited)) throw error
          throttled = true
          await new Promise<void>(resolve=>{
            const wait = setTimeout(resolve,error.seconds*1000)
            endDelay = ()=>{clearTimeout(wait); resolve()}
          })
          throttled = false
          deadline = Date.now()+20_000
        }
      }
    }

    let announcements=0
    socket.onopen = ()=>{
      subscribe('live')
      if (listener.release) send('REQ','releases',{kinds:[releaseKind],authors:[publisher],'#t':[PUBLIC],limit:16})
    }
    socket.onclose = socket.onerror = close
    socket.onmessage = event=>{
      if (closed || stopped) return
      if (Date.now()-windowStart>10_000) { messages=0; windowStart=Date.now() }
      if (typeof event.data!=='string' || event.data.length>65_536 ||
          (event.data.length>16_384 && new TextEncoder().encode(event.data).length>65_536) ||
          ++messages>1500) return close()
      let frame:unknown
      try { frame=JSON.parse(event.data) } catch { return }
      if (!Array.isArray(frame)) return
      const [type,id,value] = frame
      if (id==='releases') {
        if (type==='EVENT' && listener.release && ++announcements<=64 && value?.pubkey===publisher &&
            validEnvelope(value,releaseKind)) listener.release(value)
        return
      }
      if (type==='OK' && pending && id===pending.envelope.id && typeof value==='boolean') {
        const item = pending
        pending = undefined
        busy = true
        nextSend = Date.now()+500
        void finishDelivery(db,item,value).then(()=>{
          if (value && !stopped) listener.confirmed()
        }).catch(close).finally(()=>{busy=false})
        return
      }
      if (type==='CLOSED' && (id==='live' || id===reading || id==='health')) return close()
      if (id==='health' && type==='EOSE' && probe) {
        send('CLOSE','health')
        probe = false
        nextProbe = Date.now()+60_000
        return
      }
      if ((id!=='live' && id!==reading) || (type!=='EVENT' && type!=='EOSE')) return
      if (id==='live' && type==='EOSE' && !ready) {
        ready = true
        attempt = 0
        update(url,true,full)
        void pump()
      }
      if (++queued>192) return close()
      chain = chain.then(()=>receive(frame)).catch(close).finally(()=>{queued--})
    }
    const tick = setInterval(()=>{
      const now = Date.now()
      if ((reading && !throttled && now>deadline) || (pending && now-sentAt>15_000)) return close()
      // Browsers have no WebSocket ping API. A tiny subscription checks a stale radio link.
      if (ready && now>=nextProbe) {
        if (probe) return close()
        probe = true
        nextProbe = now+20_000
        send('REQ','health',{kinds:[recordKind],'#t':[PUBLIC],since:Math.floor(now/1000),limit:1})
      }
      void pump()
    },500)
    disconnect = close
  }

  void start()
  return {
    sync(scan:boolean) {
      if (connected) wake(scan)
      else { clearTimeout(timer); void start() }
    },
    stop() { stopped=true; clearTimeout(timer); disconnect() }
  }
}
