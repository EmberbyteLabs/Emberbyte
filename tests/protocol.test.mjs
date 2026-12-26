// SPDX-License-Identifier: AGPL-3.0-only
// Nothing here uses the public relay list, production keys or the user's data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { connect, forum, newKey, preimage, signEvent, verifyEvent } from '../protocol/client.mjs'
import { LOCAL, PUBLIC } from '../build/shared/forum.js'
import { verify, verifyBatch, newIdentity, sign, topics, batchSize } from '../build/shared/events.js'
import { threadsOf } from '../build/shared/threads.js'
import { recordKind, releaseKind, validEnvelope } from '../build/shared/envelope.js'
import { inspectRelease, maxPackage, publisher } from '../build/shared/release.js'
import { createNode } from '../build/node/server.js'
import { Store } from '../build/node/store.js'
import { connectRelays } from '../build/node/relays.js'
import { relay } from './relay.mjs'

const samples = JSON.parse(readFileSync(new URL('../protocol/vectors.json', import.meta.url)))
const events = samples.records.map(s => s.event)
const post = {kind:'post', topic:'community', title:'Local test', body:'Two clients 🔥'}

async function listen(t, server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections() }))
  return 'http://127.0.0.1:' + server.address().port
}
async function node(t, network, url) {
  const store = new Store(':memory:', 100, undefined, network)
  const links = url && connectRelays(store,[url])
  const origin = await listen(t, createNode({store, onInsert:links?.enqueue, relays:links?.status}))
  t.after(async () => { await links?.stop(); store.close() })
  return {origin, store, links}
}

test('fixed UTF-8 bytes, Ed25519 signatures, event IDs, votes and both relay kinds agree', async () => {
  assert.equal(samples.forum, forum)
  assert.equal(forum, PUBLIC)
  assert.deepEqual(events.map(e=>e.kind), ['post','reply','like','unlike'])
  for (const {event, utf8Hex} of samples.records) {
    assert.equal(verifyEvent(event, samples.now), true)
    assert.equal(preimage(event, samples.now).toString('hex'), utf8Hex)
    assert.equal(await verify(event, samples.now), event)
    assert.equal(verifyEvent(Object.fromEntries(Object.entries(event).reverse())), true)
  }
  for (const bad of samples.reject) {
    assert.equal(verifyEvent(bad, samples.now), false)
    const value = await verify(bad, samples.now)
    assert.ok(value === null || value.version === 1)
  }
  assert.equal(threadsOf([...events].reverse(),samples.now)[0].likes.size,0)
  assert.equal(threadsOf(events.slice(0,3),samples.now)[0].likes.size,1)
  assert.equal(validEnvelope(samples.envelope, recordKind, samples.now),true)
  assert.deepEqual(JSON.parse(samples.envelope.content),events[0])
  const {proof, fixturePublicKey, sampleBytesHex} = samples.demoRelease
  assert.equal(inspectRelease(proof, undefined, samples.now), undefined)
  const release = inspectRelease(proof, fixturePublicKey, samples.now)
  const bytes = Buffer.from(sampleBytesHex,'hex')
  assert.equal(release.bytes, bytes.length)
  assert.equal(release.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(inspectRelease(proof, fixturePublicKey, release.expires*1000), undefined)
})

test('app and independent client sign for one another, preserving Unicode and strict fields', async () => {
  const identity = await newIdentity()
  const key = newKey()
  for (const action of [post, {kind:'reply',target:events[0].id,body:'line one\nline two'},
    {kind:'like',target:events[0].id}, {kind:'unlike',target:events[0].id}]) {
    assert.equal(verifyEvent(await sign(identity,'读者',action,Date.now(),PUBLIC)),true)
    const external = signEvent(key,'读者',action)
    assert.deepEqual(await verifyBatch([external],PUBLIC),[external])
    await assert.rejects(verifyBatch([external],LOCAL))
    assert.equal(verifyEvent({...external,unknown:true}),false)
  }
  assert.ok(verifyEvent(signEvent(key,'🌱'.repeat(14),post)))
  assert.throws(()=>signEvent(key,'🌱'.repeat(15),post))
  for (const body of ['',' end','line\r\nnext','\u202e','\ud800','a'.repeat(6001)]) {
    assert.throws(()=>signEvent(key,'A',{...post,body}))
  }
  assert.throws(()=>signEvent(key,'A',{...post,signature:'unsigned'}))
})

test('two independent clients exchange a post and reply through two nodes and one loopback relay', async t => {
  const hub = await relay()
  t.after(()=>hub.stop())
  const a = await node(t,PUBLIC,hub.url)
  const b = await node(t,PUBLIC,hub.url)
  const author = await connect(a.origin)
  const reader = await connect(b.origin)
  assert.notEqual(author.nodeId, reader.nodeId)
  assert.equal('shareKey' in author, false)
  const message = signEvent(newKey(), 'Author', post)
  assert.equal((await author.send([message])).added,1)
  assert.equal((await author.send([message])).added,0)
  const until = async check => {
    for (let i=0; i<200; i++) {
      if (check()) return
      await delay(40)
    }
    assert.fail('Timed out waiting for the loopback relay')
  }
  await until(()=>b.store.count === 1 && a.links.status().pending === 0)
  const authorCursor = (await author.page()).cursor
  const page = await reader.page()
  assert.deepEqual(page.events,[message])
  const reply = signEvent(newKey(),'Reader',{kind:'reply',target:message.id,body:'Seen'})
  assert.equal((await reader.send([reply])).added,1)
  await until(()=>a.store.count === 2 && b.links.status().pending === 0)
  assert.deepEqual((await author.page(authorCursor)).events,[reply])
  assert.equal(hub.received.length,2)
  assert.ok(hub.received.every(x=>validEnvelope(x,recordKind)))
})

test('the independent client checks page boundaries, 429 prefixes and local forum isolation', async t => {
  const {origin,store} = await node(t,PUBLIC)
  const client = await connect(origin)
  const key = newKey()
  const posts = [1,2,3,4].map(n=>signEvent(key,'A',{...post,title:String(n)}))
  await assert.rejects(client.send(posts), e=>e.status===429 && e.retryPrefix===3 && e.retryAfter>0)
  assert.equal(store.count,0)
  assert.equal((await client.send(posts.slice(0,3))).added,3)
  const reactions = Array.from({length:22},()=>signEvent(newKey(),'B',{kind:'like',target:posts[0].id}))
  await client.send(reactions)
  const page = await client.page()
  assert.equal(page.cursor,24)
  assert.equal(page.more,true)
  assert.deepEqual(await client.page(24),{events:reactions.slice(-1),more:false,cursor:25})
  await assert.rejects(client.send([...posts,...reactions]))
  await assert.rejects(client.send([samples.reject[0]]))
  await assert.rejects(connect((await node(t,LOCAL)).origin),/Not a public/)
  await assert.rejects(connect('http://example.org'))
})

test('an untrusted node cannot advance an invalid page or issue a mismatched receipt', async t => {
  const nodeId = '12345678-1234-1234-1234-123456789abc'
  let response = {nodeId,version:1,count:1,forum}
  const origin = await listen(t,createServer((req,res)=>{
    req.resume()
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(response))
  }))
  const client = await connect(origin)
  const valid = {nodeId,events:[events[0]],more:false,cursor:1}
  for (const fields of [{nodeId:'other'},{cursor:99},{events:[samples.reject[0]]},
    {events:[],cursor:0,more:true},{padding:'x'.repeat(524288)}]) {
    response = {...valid,...fields}
    await assert.rejects(client.page())
  }
  response = {nodeId:'other',added:1}
  await assert.rejects(client.send([events[0]]))
  response = {nodeId,added:2}
  await assert.rejects(client.send([events[0]]))
})

test('the published interface resolves offline and agrees with protocol constants and examples', () => {
  const api = JSON.parse(readFileSync(new URL('../protocol/openapi.json',import.meta.url)))
  const {$schema,...event} = JSON.parse(readFileSync(new URL('../protocol/event.schema.json',import.meta.url)))
  assert.equal($schema,'https://json-schema.org/draft/2020-12/schema')
  assert.equal(api.openapi,'3.1.0')
  const {schemas} = api.components
  assert.deepEqual(schemas.Event,event)
  assert.equal(event.properties.version.const,2)
  assert.deepEqual(event.properties.topic.enum,topics)
  assert.equal(schemas.PostBatch.properties.events.maxItems,batchSize)
  assert.equal(schemas.Page.properties.events.maxItems,batchSize)
  const archive = api.paths['/api/v1/archive']
  assert.deepEqual(Object.keys(archive),['post'])
  assert.deepEqual(archive.post.tags,['Owner'])
  assert.deepEqual(archive.post.parameters.filter(p=>p.in==='header'),api.paths['/api/v1/sharing/start'].post.parameters)
  assert.equal(archive.post.responses[200].content['application/json'].schema.$ref,'#/components/schemas/ArchivePage')
  assert.equal(schemas.ArchivePage.properties.events.maxItems,batchSize)
  assert.equal(schemas.ArchivePage.properties.events.items.$ref,'#/components/schemas/ArchiveEvent')
  assert.equal(schemas.ArchiveEvent.properties.version.const,1)
  assert.equal(schemas.ReleaseProof.properties.pubkey.const,publisher)
  assert.equal(schemas.ReleaseProof.properties.kind.const,releaseKind)
  assert.equal(schemas.ReleaseContent.properties.bytes.maximum,maxPackage)
  assert.equal(schemas.RecordEnvelope.properties.kind.const,recordKind)
  assert.equal(schemas.RecordEnvelope.properties.tags.prefixItems[0].prefixItems[1].const,PUBLIC)
  assert.equal(api.paths['/api/v1/events'].post.parameters.find(p=>p.name==='X-Emberbyte-Forum').schema.const,PUBLIC)
  assert.ok(api.paths['/api/v1/events'].post.responses[429].headers['Emberbyte-Retry-Prefix'])
  for (const [,target] of JSON.stringify(api).matchAll(/"\$ref":"([^"]+)"/g)) {
    assert.match(target,/^#\//)
    assert.ok(target.slice(2).split('/').reduce((value,key)=>value?.[key],api))
  }
  for (const name of ['forum-sync','forum-sync-en']) {
    const source = readFileSync(new URL('../figures/'+name+'.mmd',import.meta.url),'utf8')
    const wrapper = readFileSync(new URL('../figures/'+name+'.md',import.meta.url),'utf8')
    assert.ok(wrapper.includes('```mermaid\n'+source+'```'))
  }
})
