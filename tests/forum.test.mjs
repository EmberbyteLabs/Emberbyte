import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../build/node/store.js'
import { createNode } from '../build/node/server.js'
import { exchange } from '../build/node/peers.js'
import { sign, newIdentity, verify } from '../build/shared/events.js'
import { LOCAL, PUBLIC } from '../build/shared/forum.js'
import { nodeInfo } from '../build/shared/network.js'
import { openForum, enqueue, syncOnce, exportBundle, importBundle } from '../build/web/local.js'

const post = {kind:'post',topic:'general',title:'only here',body:'test data'}

test('the forum is part of the author signature and a stored database cannot change scope', async t => {
  const author = await newIdentity()
  const now = Date.now()
  const legacy = await sign(author,'A',post,now)
  const current = await sign(author,'A',post,now,PUBLIC)
  assert.notEqual(legacy.id,current.id)
  assert.equal(await verify({...legacy,version:2}),null)
  assert.equal(await verify({...current,version:1}),null)
  const dir = mkdtempSync(join(tmpdir(),'emberbyte-scope-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path = join(dir,'scope.sqlite')
  const store = new Store(path)
  await store.merge([legacy])
  store.db.exec("DELETE FROM settings WHERE key='forum'")
  store.close()
  assert.throws(()=>new Store(path,100,undefined,PUBLIC),/Storage verification failed/)
  const reopened = new Store(path)
  assert.deepEqual(reopened.page(0).events,[legacy])
  await assert.rejects(reopened.merge([current]),/forum/)
  reopened.close()
})

test('old tabs, offline queues, file imports and explicit peers cannot publish local entries to the commons',async t=>{
  const old = await openForum('same-origin',LOCAL)
  const fresh = await openForum('same-origin',PUBLIC)
  assert.notEqual(old.identity.author,fresh.identity.author)
  const legacy = await sign(old.identity,'A',post)
  const current = await sign(fresh.identity,'B',post,Date.now(),PUBLIC)
  const local = new Store(':memory:')
  const store = new Store(':memory:',100,undefined,PUBLIC)
  const server = createNode({store})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin = 'http://127.0.0.1:'+server.address().port
  t.after(async()=>{
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    local.close()
    store.close()
    old.db.close()
    fresh.db.close()
  })
  assert.equal((await nodeInfo(origin)).forum,PUBLIC)
  await enqueue(old.db,[legacy])
  await local.merge([legacy])
  await assert.rejects(exchange(local,origin),/Different forum/)
  await assert.rejects(syncOnce(old.db,origin),/Different forum/)
  await assert.rejects(importBundle(fresh.db,new Blob([exportBundle([legacy])])),/forum/)
  const send = headers=>fetch(origin+'/api/v1/events',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({events:[legacy]})})
  assert.equal((await send({})).status,409)
  assert.equal((await send({'X-Emberbyte-Forum':PUBLIC})).status,400)
  assert.equal(await fresh.db.count('pending'),0)
  assert.equal(store.count,0)
  await enqueue(fresh.db,[current])
  assert.equal((await syncOnce(fresh.db,origin)).sent,1)
  assert.deepEqual(store.page(0).events,[current])
  assert.equal(await old.db.count('pending'),1)
})
