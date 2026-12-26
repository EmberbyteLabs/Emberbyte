import { setTimeout as delay } from 'node:timers/promises'
import { recordKind, releaseKind, validEnvelope } from '../shared/envelope.js'
import { PUBLIC } from '../shared/forum.js'
import { Limited } from '../shared/limits.js'
import type { Releases } from './releases.js'
import { Outbox } from './outbox.js'
import { connect } from './socket.js'
import { CapacityError, type Store } from './store.js'

export const defaults = ['wss://relay.primal.net', 'wss://relay.nostr.net', 'wss://nos.lol']

export function relayURLs(setting?:string) {
  const entries = setting === undefined ? defaults : setting.split(',').map(s=>s.trim())
  if (entries.length > 8) throw new Error('Too many EMBER_RELAYS')
  return [...new Set(entries.map(raw=>{
    const url = new URL(raw)
    const loopback = url.protocol === 'ws:' && ['127.0.0.1','[::1]'].includes(url.hostname)
    if ((!loopback && url.protocol !== 'wss:') || url.username || url.password ||
        url.search || url.hash || raw.length > 512) throw new Error('Invalid EMBER_RELAYS URL')
    return url.href
  }))]
}

// The smallest advertised page size of the default relays is 100.
const pageSize = 100
type Delivery = NonNullable<ReturnType<Outbox['next']>>

/** One outbound connection per configured relay. Never dial addresses from posts. */
function follow(store:Store, outbox:Outbox, url:string, releases?:Releases) {
  let online = false
  let stopped = false
  let attempts = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let shutdown: ()=>Promise<void> = async()=>{}
  const source = 'relay:'+url
  const cursor = 'read:'+url
  const forwarding = 'forwarded-release:'+url
  let full = false

  function start() {
    if (stopped) return
    const socket = connect(url)
    const controller = new AbortController()
    const {signal} = controller
    const started = Math.floor(Date.now()/1000)
    const mark = store.db.prepare('SELECT value FROM settings WHERE key=?').get(cursor)
    const since = Math.max(0, Math.min(started, Number(mark?.value ?? 0)) - 300)
    let reading = 'live'
    let batch = 0
    let boundary = started + 300
    let oldest = boundary
    let deadline = Date.now()+20000
    let lastPong = Date.now()
    let lastPing = 0
    let pending:Delivery|undefined
    let sentAt = 0
    let chain = Promise.resolve()
    let queued = 0
    let throttled = false
    let window = Date.now()
    let messages = 0
    let pages = 0
    let progress = false
    let updatesReady = false
    let offered = ''
    let gossipAfter = 0
    let announcements = 0

    function send(...parts:unknown[]) {
      if (!signal.aborted && socket.readyState === socket.OPEN) socket.send(JSON.stringify(parts))
    }
    function subscribe(id:string) {
      reading = id
      batch = 0
      oldest = boundary
      deadline = Date.now()+20000
      send('REQ', id, {kinds:[recordKind], '#t':[PUBLIC], since, limit:pageSize,
        ...(id === 'live' ? {} : {until:boundary})})
    }
    function pump() {
      if (!online || stopped || signal.aborted || pending || socket.readyState !== socket.OPEN) return
      pending = outbox.next(url)
      if (pending) {
        sentAt = Date.now()
        send('EVENT',pending.envelope)
      }
    }

    async function receive([type,sub,item]:unknown[]) {
      if (signal.aborted || (sub !== 'live' && sub !== reading)) return
      if (type === 'EOSE' && reading && sub === reading) {
        if (reading !== 'live') send('CLOSE',reading)
        // Keep the oldest second in both pages. Repeated IDs cost no quota.
        const stopAt = oldest < boundary ? oldest : boundary-1
        // If a relay returns an unexpectedly short page, probe the preceding
        // range once more. A repeated second must not trap us in a loop.
        if ((batch >= pageSize || progress) && stopAt >= since && !full) {
          progress = false
          boundary = stopAt
          subscribe('back-'+(++pages))
        } else {
          reading = ''
          if (!full) store.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(cursor,String(started))
        }
        return
      }
      if (type !== 'EVENT' || !validEnvelope(item,recordKind)) return
      if (sub === reading) {
        if (item.created_at < boundary) progress = true
        batch++
        oldest = Math.min(oldest,item.created_at)
      }
      if (full) return
      let record:unknown
      try { record = JSON.parse(item.content) } catch { return }
      // The signed inner action must also pass our regular admission controls.
      // Preserve the cursor during throttling. Stop promptly on disconnect.
      while (!signal.aborted) {
        try {
          await store.merge([record],source)
          return
        } catch (error) {
          if (error instanceof CapacityError) { full = true; return }
          if (error instanceof Error && error.message.startsWith('Invalid ')) return
          if (!(error instanceof Limited)) throw error
          throttled = true
          await delay(error.seconds*1000,undefined,{signal})
          throttled = false
          deadline = Date.now()+20000
        }
      }
    }

    socket.on('open',()=>{
      subscribe('live')
      if (releases) send('REQ','releases',{kinds:[releaseKind],authors:[releases.key],'#t':[PUBLIC],limit:4})
    })
    socket.on('pong',()=>{lastPong=Date.now()})
    socket.on('error',()=>socket.terminate())
    socket.on('message',(data,binary)=>{
      if (stopped || signal.aborted || binary) return
      if (Date.now()-window > 10000) { window=Date.now(); messages=0 }
      if (++messages > 1500 || queued >= 192) return socket.terminate()
      let message:unknown
      try { message = JSON.parse(data.toString()) } catch { return }
      if (!Array.isArray(message)) return
      const [type,id,value] = message
      if (releases && id==='releases') {
        if (type==='EVENT' && ++announcements<=16) {
          releases.offer(value)
          if (value?.id===releases.active()?.proof.id) offered=value.id
        }
        if (type==='CLOSED') updatesReady=false
        if (type==='EOSE') {
          updatesReady=true
          gossipAfter=Date.now()+1500+Math.random()*3000
        }
        return
      }
      if (type === 'CLOSED' && (id === 'live' || id === reading)) return socket.terminate()
      if (type === 'OK' && pending && id === pending.envelope.id && typeof value === 'boolean') {
        if (value) outbox.accept(url,pending.id)
        else outbox.retry(url,pending.id)
        pending = undefined
        return
      }
      if (type !== 'EVENT' && type !== 'EOSE') return
      if (type === 'EOSE' && id === 'live') { online = true; attempts = 0 }
      queued++
      chain = chain.then(()=>receive(message)).catch(()=>socket.terminate()).finally(()=>{queued--})
    })
    const tick = setInterval(()=>{
      const now = Date.now()
      if ((reading && !throttled && now > deadline) || now-lastPong > 50000 ||
          (pending && now-sentAt > 15000)) return socket.terminate()
      if (socket.readyState !== socket.OPEN) return
      if (now-lastPing >= 20000) { lastPing=now; socket.ping() }
      // Forward only the publisher's original signed announcement. Never send
      // packages to public relays. An echo suppresses redundant broadcasts.
      if (updatesReady && now>=gossipAfter) {
        const proof = releases?.active()?.proof
        if (proof && proof.id!==offered) {
          offered=proof.id
          const last = store.db.prepare('SELECT value FROM settings WHERE key=?').get(forwarding)
          const [id,time] = String(last?.value??'').split(' ')
          if (proof.id!==id || now-Number(time)>=86400000) {
            store.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(forwarding,proof.id+' '+now)
            send('EVENT',proof)
          }
        }
      }
      try { pump() } catch { socket.terminate() }
    },500)
    const closed = new Promise<void>(resolve=>socket.once('close',()=>{
      online = false
      controller.abort()
      clearInterval(tick)
      if (!stopped && pending) outbox.retry(url,pending.id)
      void chain.finally(()=>{
        if (!stopped) {
          const wait = Math.min(120000,1500*2**Math.min(attempts++,7))
          timer = setTimeout(start,wait+Math.random()*500)
        }
        resolve()
      })
    }))
    shutdown = async()=>{controller.abort(); socket.terminate(); await closed}
  }
  start()
  return {
    online:()=>online, full:()=>full,
    stop:async()=>{stopped=true; clearTimeout(timer); await shutdown()}
  }
}

export function connectRelays(store:Store, urls:string[], releases?:Releases) {
  const outbox = new Outbox(store,urls)
  const links = urls.map(url=>follow(store,outbox,url,releases))
  return {
    enqueue:outbox.enqueue,
    status:()=>({
      configured:links.length, online:links.filter(link=>link.online()).length,
      pending:outbox.pending(), full:links.some(link=>link.full())
    }),
    stop:async()=>{await Promise.all(links.map(link=>link.stop()))}
  }
}
