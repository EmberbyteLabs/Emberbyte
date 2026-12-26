import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { relay } from './relay.mjs'
import { newIdentity, sign } from '../build/shared/events.js'
import { recordKind, wrap } from '../build/shared/envelope.js'
import { PUBLIC } from '../build/shared/forum.js'
import { Store } from '../build/node/store.js'
import { connectRelays } from '../build/node/relays.js'
import { openDevice } from '../build/web/device-queue.js'
import { startDevice } from '../build/web/device-relays.js'
import { enqueue, readAll } from '../build/web/local.js'

async function until(fn,ms=8000) {
  for (let i=0;i<ms/25;i++) {
    if (await fn()) return
    await delay(25)
  }
  assert.fail('Timed out waiting for a device relay')
}
const post = (identity,title='Test',forum=PUBLIC)=>
  sign(identity,'A',{kind:'post',title,body:'Public',topic:'general'},Date.now(),forum)

function run(session) {
  const state = { online:0,received:[],confirmed:0 }
  const network = startDevice(session,{
    status:status=>Object.assign(state,status),
    received:rows=>state.received.push(...rows),
    confirmed:()=>state.confirmed++
  })
  return {network,state}
}

test('phone and desktop publish and reply as distinct users through independent relays',async t=>{
  const a = await relay()
  const b = await relay()
  const store = new Store(':memory:',100,undefined,PUBLIC)
  const desktop = connectRelays(store,[a.url,b.url])
  const desktopKey = await newIdentity()
  const device = await openDevice('bridge',[a.url,b.url])
  const {network,state} = run(device)
  t.after(async()=>{
    network.stop()
    await desktop.stop()
    await a.stop()
    await b.stop()
    device.db.close()
    store.close()
  })
  await until(()=>state.online===2 && desktop.status().online===2)
  const initial = await post(desktopKey)
  await store.merge([initial],'desktop',desktop.enqueue)
  await until(()=>state.received.length===1)
  assert.deepEqual(state.received,[initial])
  assert.notEqual(initial.author,device.identity.author)
  const response = await sign(device.identity,'Phone',{kind:'reply',target:initial.id,body:'Reply'},Date.now(),PUBLIC)
  await enqueue(device.db,[response])
  network.sync()
  await until(()=>store.count===2 && state.confirmed===2)
  assert.deepEqual(store.record(response.id),response)
  assert.equal(a.received.length,2)
  assert.equal(b.received.length,2)
  assert.equal(a.received[1].id,b.received[1].id)
  assert.equal(await device.db.count('pending'),0)
  network.stop()
  await desktop.stop()
  const offline = await post(device.identity,'Desktop disconnected')
  await enqueue(device.db,[offline])
  const independent = run(device)
  t.after(()=>independent.network.stop())
  await until(()=>independent.state.confirmed===2)
  assert.equal(JSON.parse(a.received.at(-1).content).id,offline.id)
  assert.equal(await device.db.count('records'),3)
})

test('standalone browser checks both layers, catches up over short pages and resumes after a dropped connection',async t=>{
  const source = await relay({pageLimit:3})
  const first = await post(await newIdentity())
  const time = Math.floor(Date.now()/1000)-100
  source.broadcast(wrap(recordKind,JSON.stringify(first),undefined,time))
  for (let i=1;i<9;i++) {
    const like = await sign(await newIdentity(),'Reader',{kind:'like',target:first.id},Date.now(),PUBLIC)
    source.broadcast(wrap(recordKind,JSON.stringify(like),undefined,time+i))
  }
  const device = await openDevice('history',[source.url])
  const {state,network} = run(device)
  t.after(async()=>{network.stop();await source.stop();device.db.close()})
  await until(async()=>await device.db.count('cursors')===1)
  assert.equal(state.received.length,9)
  assert.ok(source.queries.length>=4)
  assert.ok(source.queries.every(f=>f.kinds[0]===8077 && f['#t'][0]===PUBLIC))
  assert.equal(await device.db.count('deliveries'),0)
  const invalid = await post(await newIdentity(),'Bad outer')
  source.broadcast({...wrap(recordKind,JSON.stringify(invalid)),sig:'0'.repeat(128)})
  source.broadcast(wrap(recordKind,JSON.stringify({...first,body:'changed'})))
  source.broadcast(wrap(recordKind,JSON.stringify(await post(await newIdentity(),'Local','local-v1'))))
  source.broadcast(wrap(recordKind,'{'))
  const valid = await post(await newIdentity(),'Good')
  source.broadcast(wrap(recordKind,JSON.stringify(valid)))
  await until(()=>state.received.some(e=>e.id===valid.id))
  assert.equal(state.received.length,10)
  source.interrupt()
  await until(()=>!state.online)
  const extra = await post(await newIdentity(),'While disconnected')
  source.broadcast(wrap(recordKind,JSON.stringify(extra)))
  network.sync()
  await until(()=>state.received.length===11)
  assert.equal(state.received.at(-1).id,extra.id)
  assert.ok(source.queries.some(q=>q.since>0))
  assert.equal(source.received.length,0)
  assert.equal((await readAll(device.db)).length,11)
})

test('a relay echo or wrong OK is insufficient and retry uses the same ID after a pause',async t=>{
  const source = await relay({acknowledgement:false})
  const device = await openDevice('ack',[source.url])
  const event = await post(device.identity)
  await enqueue(device.db,[event])
  const {network,state} = run(device)
  t.after(async()=>{network.stop();await source.stop();device.db.close()})
  await until(()=>source.received.length===1)
  const client = [...source.clients.keys()][0]
  const id = source.received[0].id
  client.send(JSON.stringify(['OK','a'.repeat(64),true,'']))
  client.send(JSON.stringify(['OK',id,'true','']))
  client.send(JSON.stringify(['OK',id,false,'blocked']))
  await until(async()=>(await device.db.getAll('deliveries'))[0].attempts===1)
  assert.equal(await device.db.count('pending'),1)
  assert.equal(state.confirmed,0)
  network.stop()
  await until(()=>source.clients.size===0)
  const [row] = await device.db.getAll('deliveries')
  await device.db.put('deliveries',{...row,due:0})
  const resumed = run(device)
  t.after(()=>resumed.network.stop())
  await until(()=>source.received.length===2)
  assert.equal(source.received[1].id,id)
  const next = [...source.clients.keys()][0]
  next.send(JSON.stringify(['OK',id,true,'']))
  await until(()=>resumed.state.confirmed===1)
  assert.equal(await device.db.count('pending'),0)
  assert.equal(await device.db.count('records'),1)
})
