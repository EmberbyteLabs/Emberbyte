import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { newIdentity, sign } from '../build/shared/events.js'
import { PUBLIC } from '../build/shared/forum.js'
import { Limited } from '../build/shared/limits.js'
import { maxFrame, Mesh } from '../build/shared/mesh.js'

const post=(key,title)=>sign(key,'A',{kind:'post',topic:'general',title,body:'line'},Date.now(),PUBLIC)
async function until(predicate) {
  for(let i=0;i<200;i++) {if(predicate()) return; await delay(15)}
  assert.fail('Replication stalled')
}
function endpoint() {
  const db=new Map(), links=new Set(), frames=[]
  let limited=false
  async function store(entry) {
    if (limited) {limited=false;throw new Limited(1)}
    if(db.has(entry.id)) return 0
    db.set(entry.id,entry)
    for(const link of links)link.update([...db.values()])
    return 1
  }
  function plug(send) {
    const link=new Mesh({
      store,send:frame=>{frames.push(JSON.parse(frame));queueMicrotask(()=>send(frame))},
      failed:()=>assert.fail('Unexpected link failure'),status:()=>{}
    })
    links.add(link)
    link.update([...db.values()])
    return link
  }
  return {db,store,frames,plug,throttle(){limited=true}}
}

function pair(t,a,b) {
  const left=a.plug(text=>right.receive(text))
  const right=b.plug(text=>left.receive(text))
  left.start()
  right.start()
  const stop=()=>{left.close();right.close()}
  t.after(stop)
  return stop
}

test('A to B to C forwards only missing signed records and stays live in both directions',async t=>{
  const [a,b,c]=[endpoint(),endpoint(),endpoint()]
  const author=await newIdentity()
  const events=await Promise.all(Array.from({length:39},(_,i)=>post(author,'entry '+i)))
  for(const e of events) await a.store(e)
  await b.store(events[0])
  const ab=pair(t,a,b)
  pair(t,b,c)
  await until(()=>c.db.size===39)
  assert.equal(a.frames.filter(([kind])=>kind==='item').length,38)
  const reply=await sign(await newIdentity(),'C',{kind:'reply',target:events[2].id,body:'reply'},Date.now(),PUBLIC)
  await c.store(reply)
  await until(()=>a.db.has(reply.id))
  for(const ep of [b,c]) assert.deepEqual(ep.db,a.db)
  ab()
  const later=await post(author,'after disconnect')
  await a.store(later)
  await delay(25)
  assert.ok(!b.db.has(later.id))
  pair(t,a,b)
  await until(()=>c.db.has(later.id))
  assert.equal(a.frames.filter(([kind])=>kind==='item').length,39)
})

test('a peer carries one authenticated release separately from posts, without trusting altered or stale proofs',async t=>{
  const proof=JSON.parse(readFileSync('web/release-history.json','utf8')).at(-1)
  const now=proof.created_at*1000
  t.mock.timers.enable({apis:['Date'],now})
  const received=[]
  const hello=[]
  function make(){
    const link=new Mesh({
      send:text=>hello.push(JSON.parse(text)),store:()=>assert.fail('queued as a post'),
      announcement:value=>received.push(value),failed:()=>assert.fail('unexpected disconnect'),
      status:()=>{}
    })
    t.after(()=>link.close())
    return link
  }
  const source=make()
  source.start(proof)
  assert.deepEqual(hello[0],['hello',PUBLIC,proof])
  const receiver=make()
  receiver.start()
  assert.deepEqual(hello[1],['hello',PUBLIC])
  receiver.receive(JSON.stringify(hello[0]))
  await until(()=>received.length===1)
  assert.deepEqual(received,[proof])
  for(const forged of [{...proof,content:proof.content+' '},{...proof,pubkey:'a'.repeat(64)},null]) {
    const peer=make()
    peer.start()
    peer.receive(JSON.stringify(['hello',PUBLIC,forged]))
  }
  await delay(35)
  t.mock.timers.setTime(JSON.parse(proof.content).expires*1000)
  const late=make()
  late.start()
  late.receive(JSON.stringify(hello[0]))
  await delay(35)
  assert.deepEqual(received,[proof])
})

test('one temporarily busy neighbor can retry the same page without a second signature',async t=>{
  const a=endpoint(),b=endpoint()
  const entry=await post(await newIdentity(),'entry')
  await a.store(entry)
  b.throttle()
  pair(t,a,b)
  await until(()=>b.db.size===1)
  assert.deepEqual(b.db.get(entry.id),entry)
  assert.equal(a.frames.filter(([kind])=>kind==='item').length,2)
})

test('bad claims, forged records, out-of-scope entries and unsolicited pushes close the stream',async()=>{
  const key=await newIdentity()
  const one=await post(key,'sync')
  const v1=await sign(key,'A',{kind:'like',target:one.id})
  for(const sequence of [
    [['hello','local-v1']],[['item',one]],[['need',[one.id]]],[['offer',[one.id,one.id]]],
    [['offer',[one.id]],['item',{...one,body:'forgery'}]],
    [['offer',[v1.id]],['item',v1]], [['saved','x'.repeat(maxFrame)]]
  ]) {
    let failed=0
    const side=new Mesh({send:()=>{},store:()=>assert.fail('persisted'),status:()=>{},failed:()=>failed++})
    side.start()
    side.receive(JSON.stringify(['hello',PUBLIC]))
    for (const frame of sequence) side.receive(JSON.stringify(frame))
    await until(()=>failed===1)
  }
})
