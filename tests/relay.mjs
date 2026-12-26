import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { schnorr } from '@noble/curves/secp256k1.js'

// A loopback NIP-01 relay with independent wire validation. No test contacts a public relay.
export async function relay({accept=()=>true, acknowledgement=true, pageLimit=500}={}) {
  const server = new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:65536})
  await once(server,'listening')
  const url = 'ws://127.0.0.1:'+server.address().port
  const archive = new Map()
  const received = []
  const queries = []
  const clients = new Map()
  let available = true
  function matches(event,f) {
    return (!f.kinds || f.kinds.includes(event.kind)) &&
      (!f.authors || f.authors.includes(event.pubkey)) &&
      (!f['#t'] || event.tags.some(([tag,value])=>tag==='t' && f['#t'].includes(value))) &&
      (f.since === undefined || event.created_at>=f.since) &&
      (f.until === undefined || event.created_at<=f.until)
  }
  function broadcast(event) {
    archive.set(event.id,event)
    for (const [client,subscriptions] of clients) for (const [id,f] of subscriptions) {
      if (matches(event,f)) client.send(JSON.stringify(['EVENT',id,event]))
    }
  }
  server.on('connection',client=>{
    if (!available) { client.close(); return }
    const subscriptions = new Map()
    clients.set(client,subscriptions)
    client.on('close',()=>clients.delete(client))
    client.on('error',()=>{})
    client.on('message',data=>{
      const [type,item,f] = JSON.parse(data.toString())
      if (type==='CLOSE') subscriptions.delete(item)
      if (type==='REQ') {
        queries.push(f)
        subscriptions.set(item,f)
        for (const event of [...archive.values()].filter(e=>matches(e,f))
          .sort((a,b)=>b.created_at-a.created_at || a.id.localeCompare(b.id)).slice(0,Math.min(f.limit,pageLimit))) {
          client.send(JSON.stringify(['EVENT',item,event]))
        }
        client.send(JSON.stringify(['EOSE',item]))
      }
      if (type==='EVENT') {
        const {pubkey,created_at,kind,tags,content,id,sig}=item
        const hash = createHash('sha256').update(JSON.stringify([0,pubkey,created_at,kind,tags,content])).digest()
        received.push(item)
        const ok = id === hash.toString('hex') && schnorr.verify(Buffer.from(sig,'hex'),hash,Buffer.from(pubkey,'hex')) && accept(item)
        if (ok) broadcast(item)
        if (acknowledgement) client.send(JSON.stringify(['OK',id,ok,ok?'':'blocked: test']))
      }
    })
  })
  function interrupt() { for (const client of server.clients) client.terminate() }
  async function stop() {
    interrupt()
    await new Promise(resolve=>server.close(resolve))
  }
  const setAvailable = value=>{
    available=value
    if (!value) for (const client of server.clients) client.close(1001)
  }
  return {url,archive,broadcast,received,queries,clients,stop,interrupt,setAvailable}
}
