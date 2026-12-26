import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { schnorr } from '@noble/curves/secp256k1.js'
import { connectRelays } from '../build/node/relays.js'
import { Releases } from '../build/node/releases.js'
import { Store } from '../build/node/store.js'
import { createNode } from '../build/node/server.js'
import { PUBLIC } from '../build/shared/forum.js'
import { releaseKind, wrap } from '../build/shared/envelope.js'
import { bounded } from '../build/shared/download.js'
import { lifetime, project } from '../build/shared/release.js'
import { relay } from './relay.mjs'
import { announce } from '../scripts/announce.mjs'

const data = Buffer.from('test release bytes')
const digest = bytes=>createHash('sha256').update(bytes).digest('hex')
const {secretKey,publicKey} = schnorr.keygen()
const publisher = Buffer.from(publicKey).toString('hex')
const proof=(version='0.2.0',bytes=data,key=secretKey,at=Math.floor(Date.now()/1000))=>wrap(releaseKind,
  JSON.stringify({project,version,bytes:bytes.length,sha256:digest(bytes),expires:at+lifetime}),key,at)

async function node(t,version,copy=async()=>data) {
  const path = mkdtempSync(join(tmpdir(),'emberbyte-release-'))
  const store = new Store(join(path,'db.sqlite'),5,undefined,PUBLIC)
  const releases = new Releases(store,path,version,publisher,copy)
  const server = createNode({store,releases})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin = 'http://127.0.0.1:'+server.address().port
  let closed = false
  const stop = async()=>{
    if (closed) return
    closed = true
    await releases.stop()
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    store.close()
  }
  t.after(async()=>{await stop(); rmSync(path,{recursive:true,force:true})})
  return {store,path,origin,releases,stop}
}

test('a signed package goes A to B to C while A is offline, without any public infrastructure',async t=>{
  const a = await node(t,'0.2.0')
  const b = await node(t,'0.1.0')
  const c = await node(t,'0.1.1')
  const announcement = proof()
  assert.equal(a.releases.offer(announcement),true)
  await delay(10)
  assert.deepEqual(a.releases.info(),{digest:digest(data),version:'0.2.0',cached:true,newer:false})
  await b.releases.syncPeer(a.origin)
  assert.equal(b.releases.info().cached,true)
  await a.stop()
  await c.releases.syncPeer(b.origin)
  assert.equal(c.releases.info().newer,true)
  assert.equal(c.store.count,0)
  const download = c.origin+'/api/v1/release/'+digest(data)+'.zip'
  assert.deepEqual(Buffer.from(await (await fetch(download)).arrayBuffer()),data)
  assert.equal((await fetch(download,{method:'POST'})).status,403)
  assert.equal((await fetch(download.replace(digest(data),'0'.repeat(64)))).status,404)
  assert.equal((await fetch(c.origin+'/verified-release.zip')).status,404)
  await c.stop()
  const store = new Store(join(c.path,'db.sqlite'),5,undefined,PUBLIC)
  const restored = new Releases(store,c.path,'0.1.1',publisher)
  assert.deepEqual(restored.read(digest(data)),data)
  assert.equal(restored.offer(proof('0.1.9')),false)
  assert.equal(restored.offer(proof('0.2.0',Buffer.from('changed'))),false)
  assert.equal(restored.offer(proof('0.4.0',data,schnorr.utils.randomSecretKey())),false)
  assert.equal(restored.offer(proof('0.3.0')),true)
  assert.equal(restored.offer(announcement),false)
  await restored.stop()
  store.close()
})

test('tampered local copies, invalid cached bytes and oversized streams fail closed',async t=>{
  const nodeA = await node(t,'0.2.0',async()=>Buffer.from('modified'))
  const offer = proof()
  writeFileSync(join(nodeA.path,'verified-release.zip'),Buffer.alloc(data.length))
  nodeA.releases.offer(offer)
  await delay(10)
  assert.equal(nodeA.releases.info().cached,false)
  assert.equal(nodeA.releases.read(digest(data)),undefined)
  const b = await node(t,'0.1.0')
  await b.releases.syncPeer(nodeA.origin)
  assert.equal(b.releases.info().cached,false)
  assert.equal(b.releases.info().newer,true)
  assert.equal(await b.releases.github('0'.repeat(64)),false)
  await assert.rejects(bounded(new Response(new Uint8Array(500)),100),/Oversized/)
  await assert.rejects(bounded(new Response('x',{headers:{'Content-Length':'99999'}}),100),/unavailable/)
})

test('announcement requires an explicit send, is read back over a new connection and skips existing copies',async()=>{
  const destination = await relay()
  const announcement = proof()
  try {
    assert.equal(await announce(destination.url,announcement),'missing')
    assert.equal(destination.received.length,0)
    assert.equal(await announce(destination.url,announcement,true),'verified')
    assert.equal(await announce(destination.url,announcement,true),'verified')
    assert.deepEqual(destination.received,[announcement])
  } finally { await destination.stop() }
})

test('one official proof bridges two relays without forwarding untrusted releases or ZIP bytes',async t=>{
  const first = await relay()
  const second = await relay()
  const middle = await node(t,'0.1.0')
  const signed = proof()
  first.broadcast(proof('9.9.9',data,schnorr.utils.randomSecretKey()))
  first.broadcast(proof('1.0.0',data,secretKey,Math.floor(Date.now()/1000)-lifetime-10))
  first.broadcast(signed)
  const links = connectRelays(middle.store,[first.url,second.url],middle.releases)
  try {
    for (let i=0;i<120 && !second.archive.has(signed.id);i++) await delay(50)
    assert.deepEqual(second.received,[signed])
    assert.equal(first.received.length,0)
    assert.equal(middle.releases.info().version,'0.2.0')
    assert.equal(middle.store.count,0)
    assert.equal(JSON.stringify(second.received).includes(data.toString()),false)
  } finally {
    await links.stop()
    await first.stop()
    await second.stop()
  }
})
