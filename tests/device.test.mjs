import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sign, newIdentity } from '../build/shared/events.js'
import { PUBLIC } from '../build/shared/forum.js'
import { Limited } from '../build/shared/limits.js'
import { recordKind, validEnvelope, wrap } from '../build/shared/envelope.js'
import { acceptRelay, enqueue, openForum, readAll, syncOnce } from '../build/web/local.js'
import { openDevice, takeDelivery, finishDelivery } from '../build/web/device-queue.js'

const urls = ['wss://first.example/','wss://second.example/']
const post = (identity,title='Device',forum=PUBLIC) =>
  sign(identity,'Mobile',{kind:'post',title,body:'Offline queue',topic:'general'},Date.now(),forum)

test('device identity and one stable delivery survive switching tabs, networks and restarts',async()=>{
  const [left,right,desktop] = await Promise.all([
    openDevice('first',urls), openDevice('first',urls), openForum('first',PUBLIC)
  ])
  assert.equal(left.identity.author,right.identity.author)
  assert.notEqual(left.identity.author,desktop.identity.author)
  assert.equal(left.identity.privateKey.extractable,false)
  assert.equal(left.temporary,false)
  assert.equal(Number(left.registered)+Number(right.registered),1)
  const entry = await post(left.identity)
  assert.equal((await enqueue(left.db,[entry,entry])).length,1)
  assert.equal(await right.db.count('deliveries'),2)
  assert.equal(await desktop.db.count('records'),0)
  await assert.rejects(syncOnce(left.db,'https://example.org'),/direct relays/)
  const now = Date.now()
  const results = await Promise.all([takeDelivery(left.db,urls[0],now),takeDelivery(right.db,urls[0],now)])
  const active = results.filter(Boolean)
  assert.equal(active.length,1)
  const first = active[0]
  assert.ok(validEnvelope(first.envelope,recordKind))
  assert.deepEqual(JSON.parse(first.envelope.content),entry)
  left.db.close()
  right.db.close()
  desktop.db.close()

  const {db,identity} = await openDevice('first',urls)
  assert.equal(identity.author,left.identity.author)
  assert.equal(await takeDelivery(db,urls[0],now+14_999),undefined)
  const afterCrash = await takeDelivery(db,urls[0],now+15_000)
  assert.deepEqual(afterCrash.envelope,first.envelope)
  await finishDelivery(db,first,true)
  await finishDelivery(db,{...afterCrash,envelope:wrap(recordKind,'{}')},true)
  assert.equal(await db.count('pending'),1)
  await finishDelivery(db,afterCrash,false,now+15_000)
  assert.equal(await takeDelivery(db,urls[0],now+19_999),undefined)
  const copy = await takeDelivery(db,urls[1],now+16_000)
  assert.deepEqual(copy.envelope,first.envelope)
  await finishDelivery(db,copy,true)
  assert.equal(await db.count('pending'),0)
  assert.equal(await db.count('deliveries'),1)
  assert.equal(await db.count('envelopes'),1)
  const retry = await takeDelivery(db,urls[0],now+20_000)
  assert.deepEqual(retry.envelope,copy.envelope)
  await finishDelivery(db,retry,true)
  assert.equal(await db.count('deliveries'),0)
  assert.equal(await db.count('envelopes'),0)
  assert.deepEqual(await readAll(db),[entry])
  db.close()
})

test('inbound device copies are independently verified, never echoed and rate limited across tabs',async()=>{
  const a = await openDevice('inbound',urls)
  const b = await openDevice('inbound',urls)
  const remote = await newIdentity()
  const entry = await post(remote)
  const local = await post(remote,'Local','local-v1')
  await assert.rejects(acceptRelay(a.db,'wss://unlisted.example/',entry))
  assert.deepEqual(await acceptRelay(a.db,urls[0],local),[])
  assert.deepEqual(await acceptRelay(a.db,urls[0],{...entry,body:'changed'}),[])
  await assert.rejects(enqueue(b.db,[entry,local]))
  assert.equal(await b.db.count('records'),0)
  assert.deepEqual(await acceptRelay(a.db,urls[0],entry),[entry])
  assert.deepEqual(await acceptRelay(b.db,urls[1],entry),[])
  await assert.rejects(acceptRelay(b.db,urls[1],await post(remote,'D E V I C E')),Limited)
  await acceptRelay(b.db,urls[0],await post(remote,'Second'))
  await acceptRelay(a.db,urls[1],await post(remote,'Third'))
  await assert.rejects(acceptRelay(b.db,urls[1],await post(remote,'Fourth')),Limited)
  assert.equal(await a.db.count('records'),3)
  assert.equal(await a.db.count('pending'),0)
  assert.equal(await a.db.count('deliveries'),0)
  assert.equal(await a.db.count('arrivals'),3)
  a.db.close()
  b.db.close()
})

test('reconfigure undelivered records and reject corrupted stored envelopes',async()=>{
  const a = await openDevice('rotate',[urls[0]])
  const entry = await post(a.identity)
  await enqueue(a.db,[entry])
  const first = await takeDelivery(a.db,urls[0])
  a.db.close()
  const {db} = await openDevice('rotate',[urls[1]])
  assert.equal(await db.count('deliveries'),1)
  assert.equal(await takeDelivery(db,urls[0]),undefined)
  await db.put('envelopes',wrap(recordKind,'{}'),entry.id)
  await assert.rejects(takeDelivery(db,urls[1]),/Invalid stored submission/)
  assert.equal(await db.count('pending'),1)
  await db.put('envelopes',first.envelope,entry.id)
  await db.put('records',{...entry,body:'corrupt'})
  await assert.rejects(takeDelivery(db,urls[1],Date.now()+16_000),/Invalid stored submission/)
  assert.deepEqual(await readAll(db),[])
  db.close()
  for (const invalid of [[],[...urls,urls[0]],['ws://remote.example/'],['wss://user@host.test/']]) {
    await assert.rejects(openDevice('invalid',invalid))
  }
})
