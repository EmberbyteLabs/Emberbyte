import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Store,CapacityError} from '../build/node/store.js'
import {createNode} from '../build/node/server.js'
import {exchange, peerOrigins} from '../build/node/peers.js'
import {sign, newIdentity, batchSize} from '../build/shared/events.js'
import {threadsOf} from '../build/shared/threads.js'

test('peer lists accept only explicit origins', () => {
  assert.deepEqual(peerOrigins(' https://node.example/,https://node.example ,,'),['https://node.example'])
  for (const url of ['file:///x','http://node.example/path','https://user:pwd@node.example','not a url']) {
    assert.throws(()=>peerOrigins(url))
  }
})

test('A and C never directly connect, B relays posts and brings back replies over HTTP',async t=>{
  const [a,b,c]=[0,1,2].map(()=>new Store(':memory:'))
  const server=createNode({store:b})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const peer='http://127.0.0.1:'+server.address().port
  t.after(async()=>{
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    for(const db of [a,b,c]) db.close()
  })
  const authors=await Promise.all(Array.from({length:10},()=>newIdentity()))
  const reader=await newIdentity()
  const posts=await Promise.all(Array.from({length:batchSize+3},(_,i)=>sign(authors[i % authors.length],'禾',{kind:'post',title:'通知 '+i,topic:'community',body:'改到一楼'})))
  await a.merge(posts.slice(0,batchSize))
  await a.merge(posts.slice(batchSize))
  assert.equal((await exchange(a,peer)).sent,posts.length)
  assert.equal(c.count,0)
  assert.equal((await exchange(c,peer)).received,posts.length)
  const target=posts[0].id
  const reply=await sign(reader,'树',{kind:'reply',body:'我去贴指路牌',target})
  await c.merge([reply])
  assert.equal(a.count,posts.length)
  assert.equal((await exchange(c,peer)).sent,1)
  assert.equal((await exchange(a,peer)).received,1)
  assert.deepEqual(await exchange(a,peer),{received:0,sent:0})
  for (const db of [a,b,c]) {
    assert.equal(db.count,posts.length+1)
    const events=[...db.page(0).events,...db.page(batchSize).events]
    assert.deepEqual(threadsOf(events).find(t=>t.post.id===target).replies,[reply])
  }
  await assert.rejects(exchange(b,peer),/Already local/)
})

test('a peer at capacity still forwards its own records without discarding missing entries', async t => {
  const local = new Store(':memory:',1)
  const remote = new Store(':memory:')
  const server = createNode({store:remote})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    local.close()
    remote.close()
  })
  const identity = await newIdentity()
  const post = title => sign(identity,'A',{kind:'post',topic:'help',title,body:'body'})
  await local.merge([await post('a')])
  await remote.merge([await post('b')])
  const peer = 'http://127.0.0.1:'+server.address().port
  await assert.rejects(exchange(local, peer),CapacityError)
  assert.equal(local.count,1)
  assert.equal(remote.count,2)
  const mark = remote.page(0).events
  assert.equal(mark[1].title,'a')
  await assert.rejects(exchange(local, peer),CapacityError)
  assert.equal(remote.count,2)
})
