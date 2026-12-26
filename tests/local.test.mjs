import 'fake-indexeddb/auto'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openForum, readAll, enqueue, syncOnce, importBundle, exportBundle} from '../build/web/local.js'
import {sign, batchSize} from '../build/shared/events.js'
import {Store} from '../build/node/store.js'
import {createNode} from '../build/node/server.js'

const payload={kind:'post',topic:'general',title:'Test',body:'Offline'}

test('fresh tabs share a non-exportable identity and durable pending messages',async()=>{
  const [left,right]=await Promise.all([openForum('first'),openForum('first')])
  assert.equal(left.identity.author,right.identity.author)
  assert.equal(Number(left.registered)+Number(right.registered),1)
  const entry=await sign(left.identity,'A',payload)
  await enqueue(right.db,[entry])
  assert.equal((await enqueue(left.db,[entry])).length,0)
  left.db.close()
  right.db.close()
  const {db,identity,registered}=await openForum('first')
  assert.equal(registered,false)
  assert.equal(identity.privateKey.extractable,false)
  assert.equal(identity.author,left.identity.author)
  assert.equal(await db.count('pending'),1)
  assert.deepEqual(await readAll(db),[entry])
  const bundle=exportBundle([entry])
  assert.ok(!bundle.includes('privateKey'))
  const other=await openForum('second')
  const forged=await sign(identity,'A',{...payload,title:'Other'})
  forged.body='changed'
  await assert.rejects(importBundle(other.db,new Blob([exportBundle([entry,forged])])))
  assert.equal(await other.db.count('records'),0)
  assert.equal((await importBundle(other.db,new Blob([bundle]))).length,1)
  assert.equal((await importBundle(other.db,new Blob([bundle]))).length,0)
  assert.equal(await other.db.count('pending'),1)
  db.close()
  other.db.close()
})

test('retry after failed upload preserves queue, publishes once, and syncs into a distinct client',async t=>{
  const store=new Store(':memory:')
  const server=createNode({store})
  const a=await openForum('sender')
  const b=await openForum('reader')
  t.after(async()=>{
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    store.close()
    a.db.close()
    b.db.close()
  })
  const event=await sign(a.identity,'A',payload)
  await enqueue(a.db,[event])
  await assert.rejects(syncOnce(a.db,'http://127.0.0.1:1'))
  assert.equal(await a.db.count('pending'),1)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+server.address().port
  await syncOnce(a.db,origin)
  assert.equal(await a.db.count('pending'),0)
  assert.equal((await syncOnce(b.db,origin)).received,1)
  assert.deepEqual(await readAll(b.db),[event])
  assert.equal((await syncOnce(b.db,origin)).received,0)
  assert.equal(store.count,1)
})

test('a full node remains readable across pages and an interrupted upload stays pending', async t => {
  const store = new Store(':memory:', batchSize + 1)
  const sender = await openForum('crowded')
  const existing = await Promise.all(Array.from({length: batchSize + 1}, (_, i) =>
    sign(sender.identity, '已有', {...payload,title:'Post '+i})))
  await store.merge(existing.slice(0,batchSize))
  await store.merge(existing.slice(batchSize))
  const local = await sign(sender.identity, '未发', payload)
  await enqueue(sender.db, [local])
  const server = createNode({store})
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    store.close()
    sender.db.close()
  })
  const origin = 'http://127.0.0.1:'+server.address().port
  const stopped = await syncOnce(sender.db,origin,()=>false)
  assert.equal(stopped.sent,0)
  assert.equal(stopped.received,0)
  const result = await syncOnce(sender.db,origin)
  assert.equal(result.full,true)
  assert.equal(result.received,batchSize+1)
  assert.equal(result.more,false)
  assert.deepEqual(await sender.db.getAll('pending'),[local])
  assert.equal((await readAll(sender.db)).length,batchSize+2)
  const after = await syncOnce(sender.db,origin)
  assert.equal(after.received,0)
  assert.equal(after.full,true)
})
