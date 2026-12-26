import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store, CapacityError } from '../build/node/store.js'
import { createNode } from '../build/node/server.js'
import { sign, newIdentity, batchSize } from '../build/shared/events.js'

const signer = await newIdentity()
const make = title => sign(signer,'枫叶',{kind:'post',topic:'general',title,body:'你好，世界！'})
const first = await make('开帖')
const second = await make('再见')
const bad = {...first,body:'被改过'}

test('SQLite persists after restart and invalid batches never partially commit', async t => {
  const dir = mkdtempSync(join(tmpdir(),'emberbyte-'))
  const file = join(dir, 'test.sqlite')
  let db = new Store(file, 2)
  t.after(() => { db.close(); rmSync(dir,{recursive:true,force:true}) })
  const id = db.id
  await assert.rejects(db.merge([first,bad]))
  assert.equal(db.count,0)
  assert.equal((await db.merge([first,first])).added,1)
  db.close()
  db = new Store(file,2)
  assert.equal(db.id,id)
  assert.deepEqual(db.page(0).events,[first])
  await assert.rejects(db.merge([second,await make('第三篇')]),CapacityError)
  assert.equal(db.count,1)
  assert.equal((await db.merge([first,second])).added,1)
  assert.deepEqual(db.page(1).events,[second])
  assert.equal((await db.merge([first])).added,0)
})

test('node API verifies data, paginates without gaps and never returns files outside the app', async t => {
  const db = new Store(':memory:')
  const server = createNode({store:db})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    db.close()
  })
  const host = 'http://127.0.0.1:'+server.address().port
  const endpoint = host+'/api/v1/events'
  const push = events=>fetch(endpoint,{method:'POST', signal:AbortSignal.timeout(3000), headers:{'Content-Type':'application/json'}, body:JSON.stringify({events})})
  assert.equal((await push([bad])).status,400)
  assert.equal((await push([first,second])).status,200)
  assert.equal((await push([first])).status,200)
  assert.equal((await push(Array(batchSize+1).fill(first))).status,400)
  assert.equal((await push([{data:'x'.repeat(600000)}])).status,413)
  const stream = (async function* () { for (let i=0;i<12;i++) yield 'x'.repeat(50_000) })()
  const tooLarge = await fetch(endpoint, {method:'POST', headers:{'Content-Type':'application/json'},
    signal:AbortSignal.timeout(3000), body:stream, duplex:'half'})
  assert.equal(tooLarge.status,413)
  assert.equal((await fetch(endpoint,{method:'POST',body:'{}'})).status,415)
  const more = await Promise.all(Array.from({length:batchSize},async (_,i)=>
    sign(await newIdentity(),'读者',{kind:'post',topic:'general',title:'post '+i,body:'message '+i})))
  assert.equal((await push(more)).status,200)
  const a = await (await fetch(endpoint)).json()
  assert.equal(a.cursor,batchSize)
  assert.equal(a.more,true)
  const b = await (await fetch(endpoint+'?after='+a.cursor)).json()
  assert.equal(b.more,false)
  assert.deepEqual([...a.events,...b.events],[first,second,...more])
  assert.equal((await fetch(endpoint+'?after=-1')).status,400)
  assert.equal((await fetch(host+'/.git/config')).status,404)
  const info = await (await fetch(host+'/api/v1/info')).json()
  assert.equal(info.count,batchSize+2)
  assert.equal(info.nodeId,db.id)
})
