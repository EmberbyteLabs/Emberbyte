import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { relay } from './relay.mjs'
import { Store, CapacityError } from '../build/node/store.js'
import { Outbox } from '../build/node/outbox.js'
import { defaults, relayURLs, connectRelays } from '../build/node/relays.js'
import { newIdentity, sign } from '../build/shared/events.js'
import { recordKind, wrap, validEnvelope } from '../build/shared/envelope.js'
import { PUBLIC } from '../build/shared/forum.js'

const entry = async (title='public test')=>sign(await newIdentity(),'A',{kind:'post',topic:'general',title,body:'测试'},Date.now(),PUBLIC)
async function until(predicate,ms=8000) {
  for (let n=0;n<ms/25;n++) {
    if (predicate()) return
    await delay(25)
  }
  assert.fail('Relay state did not converge')
}
test('built-in public bootstrap has independent secure endpoints and rejects ambiguous overrides',()=>{
  assert.ok(new Set(defaults.map(s=>new URL(s).hostname)).size>=3)
  assert.ok(relayURLs().every(url=>url.startsWith('wss://')))
  assert.deepEqual(relayURLs('wss://example.org,wss://example.org/'),['wss://example.org/'])
  for (const value of ['','wss://example.org/#private','http://localhost','ws://public.example','wss://username@host','wss://host/?token=1']) {
    assert.throws(()=>relayURLs(value))
  }
})

test('the encrypted outbox survives restart, preserves wire IDs and never skips unconfirmed work',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'emberbyte-outbox-'))
  const path = join(dir,'public.sqlite')
  let store = new Store(path,2,undefined,PUBLIC)
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
  const hosts = ['wss://one.example/','wss://two.example/']
  let box = new Outbox(store,hosts)
  const one = await entry('do not store plaintext here')
  const two = await entry('a second delivery')
  await store.merge([one,two],undefined,box.enqueue)
  await assert.rejects(store.merge([await entry('too much')],undefined,box.enqueue),CapacityError)
  assert.equal(box.pending(),2)
  const first = box.next(hosts[0])
  assert.equal(first.id,one.id)
  assert.deepEqual(first,box.next(hosts[1]))
  assert.ok(validEnvelope(first.envelope,recordKind))
  box.retry(hosts[0],one.id,100)
  assert.equal(box.next(hosts[0],100).id,two.id)
  assert.equal(box.pending(),2)
  store.close()
  assert.equal(readFileSync(path).includes(Buffer.from(one.title)),false)
  store = new Store(path,2,undefined,PUBLIC)
  box = new Outbox(store,hosts)
  assert.deepEqual(first,box.next(hosts[1]))
  box.accept(hosts[1],one.id)
  box.accept(hosts[1],two.id)
  assert.equal(box.pending(),0)
  box.accept(hosts[0],two.id)
  assert.deepEqual(first,box.next(hosts[0],5200))
  box.accept(hosts[0],one.id)
  assert.equal(box.next(hosts[0]),undefined)
  assert.equal(store.count,2)
})

test('a public relay cannot invent a forum signature, change the scope, or trigger an echo loop',async t=>{
  const remote = await relay()
  const store = new Store(':memory:',200,undefined,PUBLIC)
  const links = connectRelays(store,[remote.url])
  t.after(async()=>{await links.stop(); await remote.stop(); store.close()})
  await until(()=>links.status().online===1)
  const valid = await entry()
  const envelope = wrap(recordKind,JSON.stringify(valid))
  remote.broadcast(wrap(recordKind,JSON.stringify({...valid,title:'forged'})))
  remote.broadcast({...envelope,sig:'0'.repeat(128)})
  remote.broadcast(wrap(recordKind,JSON.stringify(await sign(await newIdentity(),'L',{kind:'like',target:valid.id}))))
  remote.broadcast({...envelope,tags:[['t',PUBLIC],['alt','wrong text']]})
  remote.broadcast(wrap(recordKind,'invalid json'))
  const author = await newIdentity()
  const history = []
  for (let n=0;n<4;n++) {
    const e = await sign(author,'B',{kind:'post',topic:'tech',title:'test '+n,body:'x'},Date.now(),PUBLIC)
    history.push(e)
    remote.broadcast(wrap(recordKind,JSON.stringify(e)))
  }
  await until(()=>store.count===3)
  await delay(100)
  assert.deepEqual(store.page(0).events,history.slice(0,3))
  assert.equal(links.status().pending,0)
  assert.equal(remote.received.length,0)
})

test('a fresh installation follows more than one history page, deduplicates overlaps and rejoins after disconnect',async t=>{
  const remote = await relay({pageLimit:32})
  const store = new Store(':memory:',200,undefined,PUBLIC)
  const post = await entry()
  const time = Math.floor(Date.now()/1000)-100
  remote.broadcast(wrap(recordKind,JSON.stringify(post),undefined,time))
  for (let i=1;i<70;i++) {
    const like = await sign(await newIdentity(),'reader',{kind:'like',target:post.id},Date.now(),PUBLIC)
    remote.broadcast(wrap(recordKind,JSON.stringify(like),undefined,time+i))
  }
  const links = connectRelays(store,[remote.url])
  t.after(async()=>{await links.stop(); await remote.stop(); store.close()})
  await until(()=>store.count===70)
  assert.ok(remote.queries.length>=3)
  assert.ok(store.record(post.id))
  remote.interrupt()
  await until(()=>links.status().online===0)
  const next = await entry('new post')
  remote.broadcast(wrap(recordKind,JSON.stringify(next)))
  await until(()=>store.count===71)
  assert.deepEqual(store.record(next.id),next)
  assert.equal(remote.received.length,0)
})

test('a rejection never counts as acceptance and does not block the next submission',async t=>{
  const bad = await entry('denied')
  const remote = await relay({accept:event=>JSON.parse(event.content).id!==bad.id})
  const store = new Store(':memory:',100,undefined,PUBLIC)
  const links = connectRelays(store,[remote.url])
  t.after(async()=>{await links.stop(); await remote.stop(); store.close()})
  await store.merge([bad,await entry('accepted')],'local',links.enqueue)
  await until(()=>remote.archive.size===1 && links.status().pending===1)
  assert.equal(remote.received.length,2)
  assert.equal([...remote.archive.values()][0].id,remote.received[1].id)
})
