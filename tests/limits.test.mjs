import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ingress } from '../build/node/limits.js'
import { newIdentity, sign } from '../build/shared/events.js'
import { checkDraft, Limited } from '../build/shared/limits.js'
import { createNode } from '../build/node/server.js'
import { Store } from '../build/node/store.js'
import { openForum, enqueue, syncOnce } from '../build/web/local.js'

const post = title => ({kind:'post',topic:'general',title,body:'Shared message'})

async function host(t) {
  const store = new Store(':memory:')
  const node = createNode({store})
  await new Promise(resolve => node.listen(0,'127.0.0.1',resolve))
  const origin = 'http://127.0.0.1:' + node.address().port
  t.after(async () => {
    node.closeAllConnections()
    await new Promise(resolve => node.close(resolve))
    store.close()
  })
  return {store,origin,send:events => fetch(origin+'/api/v1/events',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({events})
  })}
}

test('node uses receipt time, not nickname or claimed date, and deduplicates signed retries', async t => {
  const {send,store} = await host(t)
  const author = await newIdentity()
  const a = await sign(author,'First name',post('Hello'))
  assert.equal((await send([a])).status,200)
  const repeat = await sign(author,'Other name',post('Ｈe llo'), 100)
  const duplicate = await send([repeat])
  assert.equal(duplicate.status,429)
  assert.equal((await duplicate.json()).error,'duplicate_message')
  const second = await sign(author,'B',post('Other'),101)
  const third = await sign(author,'C',post('More'),102)
  const fourth = await sign(author,'D',post('Last'),103)
  const rejected = await send([second,third,fourth])
  assert.equal(rejected.status,429)
  assert.ok(Number(rejected.headers.get('Retry-After'))>0)
  assert.equal(rejected.headers.get('Emberbyte-Retry-Prefix'),'2')
  assert.equal(store.count,1)
  assert.equal((await send([second,third])).status,200)
  assert.equal((await send([fourth])).status,429)
  assert.equal((await (await send([a])).json()).added,0)
  assert.equal(store.count,3)
  assert.throws(()=>checkDraft([a],author.author,post('hel\u200blo')),Limited)
})

test('limits per source, per interaction and time windows are independent and bounded',()=>{
  const policy = new Ingress()
  const now = 200000
  const push = (address,event,at=now) => policy.plan(address,[event],()=>false,at)()
  const message = i => ({...post('post '+i),author:'key'+i,id:'id'+i})
  for (let i=0;i<36;i++) push('A',message(i))
  assert.throws(()=>push('A',message(36)),Limited)
  push('B',message(37))
  push('A',message(38),now+60001)
  for (let i=0;i<90;i++) policy.request('A',now)
  assert.throws(()=>policy.request('A',now),Limited)
  policy.request('A',now+60000)
  for (let i=0;i<10;i++) push('C',{kind:'reply',target:'thread',body:'text '+i,author:'actor',id:'reply'+i})
  assert.throws(()=>push('D',{kind:'reply',target:'thread',body:'eleven',author:'actor',id:'r11'}),Limited)
  for (let i=0;i<30;i++) push('C',{kind:'like',author:'actor',id:'like'+i})
  assert.throws(()=>push('D',{kind:'unlike',author:'actor',id:'unlike'}),Limited)
})

test('offline batches drain only their acknowledged prefix and keep receiving during cooldown',async t=>{
  const {store,origin} = await host(t)
  const {db,identity} = await openForum('slow')
  t.after(()=>db.close())
  const entries = await Promise.all(Array.from({length:5},(_,i)=>sign(identity,'A',post('p'+i))))
  await enqueue(db,entries)
  const first = await syncOnce(db,origin)
  assert.equal(first.sent,3)
  const next = await syncOnce(db,origin)
  assert.ok(next.limitedUntil>Date.now())
  assert.equal(store.count,3)
  assert.equal(await db.count('pending'),2)
  const other = await sign(await newIdentity(),'B',post('Another post'))
  await store.merge([other])
  const readable = await syncOnce(db,origin,()=>true,next.limitedUntil)
  assert.equal(readable.received,1)
  assert.equal(readable.added[0].id,other.id)
  assert.equal(await db.count('pending'),2)
})
