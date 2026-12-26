import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sign, verify, verifyBatch, newIdentity, batchSize } from '../build/shared/events.js'
import { ranked, threadsOf } from '../build/shared/threads.js'

const alice = await newIdentity()
const bob = await newIdentity()
const now = Date.now()
const content = {kind:'post', topic:'community', title:'换书会 📖', body:'改到一楼。\n明天见！'}
const post = await sign(alice, '朔', content, now - 500)
const target = post.id

test('signatures cover content, display identity, type, timestamp and parent', async () => {
  assert.equal(alice.privateKey.extractable, false)
  assert.equal((await verify(JSON.parse(JSON.stringify(post)))).id, target)
  for (const change of [
    {body:'x'}, {alias:'y'}, {author:bob.author}, {topic:'tech'}, {created:1},
    {likes:42}, {version:2}, {title:'title'}, {signature:'x'.repeat(86)}, {id:'x'.repeat(43)}
  ]) assert.equal(await verify({...post, ...change}), null)
  const vote = await sign(bob, '水杉', {kind:'like', target})
  assert.equal(await verify({...vote, kind:'unlike'}), null)
  assert.equal(await verify({...vote, target:bob.author}), null)
  assert.deepEqual(await verify(vote), vote)
  await assert.rejects(verifyBatch([post, {...post, title:'spoof'}]))
  await assert.rejects(verifyBatch(Array(batchSize + 1).fill(post)))
  for (const x of [null, [], {}, 0, {kind:'reply'}]) assert.equal(await verify(x), null)
})

test('reject blank, future, oversized and invalid channel events', async () => {
  for (const change of [{body:''},{body:' '.repeat(5)},{body:'b'.repeat(6001)}, {title:'\n'}, {topic:'none'}]) {
    await assert.rejects(sign(alice, '朔', {...content,...change}))
  }
  await assert.rejects(sign(alice, '朔', content, Date.now() + 600_000))
})

test('Unicode limits keep maximum legitimate pages within the network budget', async () => {
  for (const unit of ['\ud800', '\udfff']) {
    await assert.rejects(sign(alice,'A',{...content,body:unit}))
    await assert.rejects(sign(alice,unit,content))
  }
  const record = await sign(alice, '名'.repeat(28), {...content, title:'🌳'.repeat(60), body:'一'.repeat(6000)})
  assert.equal((await verify(record)).id,record.id)
  const page = JSON.stringify({events:Array(batchSize).fill(record),nodeId:'0'.repeat(36),cursor:20000,more:true})
  assert.ok(Buffer.byteLength(page) < 512 * 1024)
})

test('out-of-order delivery and duplicate votes converge', async () => {
  const reply = await sign(bob, '水杉', {kind:'reply', target, body:'收到'}, now - 400)
  const like = await sign(bob, '水杉', {kind:'like', target}, now - 300)
  const unlike = await sign(bob, '水杉', {kind:'unlike', target}, now - 200)
  const again = await sign(bob, '水杉', {kind:'like', target}, now - 100)
  assert.equal(threadsOf([reply]).length, 0)
  assert.equal(threadsOf([post, unlike, like])[0].likes.size, 0)
  const events = [post, reply, like, unlike, again]
  assert.deepEqual((await verifyBatch(events)), events)
  const [view] = threadsOf(events, now)
  assert.equal(view.replies.length, 1)
  assert.equal(view.likes.size, 1)
  assert.deepEqual(threadsOf([...events,...events].reverse(), now), [view])
})

test('ranking counts distinct participants, ignores self promotion and supports recency', async () => {
  const fresh = await sign(alice, '朔', {...content,title:'新帖子'}, now)
  const one = await sign(bob, '水杉', {kind:'reply',target,body:'1'})
  const two = await sign(bob, '水杉', {kind:'reply',target,body:'2'})
  const self = await sign(alice, '朔', {kind:'like',target})
  const threads = threadsOf([post, fresh, one, two, self], now)
  assert.equal(threads[0].score,threadsOf([post, one],now)[0].score)
  assert.equal(ranked(threads,'hot')[0].post.id,post.id)
  assert.equal(ranked(threads,'new')[0].post.id,fresh.id)
})
