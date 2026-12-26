import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Desktop } from '../build/node/desktop.js'

const host='127.0.0.1:4173'
function request(headers={},remoteAddress='127.0.0.1') {
  return {method:'POST',headers:{host,origin:'http://'+host,...headers},socket:{remoteAddress}}
}

test('only the local page can read the sharing key or change the listener',()=>{
  const owner=new Desktop(4173,()=>assert.fail('a read must not open a port'))
  const {'shareKey':key}=owner.info(request())
  assert.ok(key)
  const headers={'x-emberbyte-share':key}
  assert.ok(owner.authorized(request(headers)))
  assert.equal(owner.authorized(request()),false)
  assert.equal(owner.authorized(request({...headers,origin:undefined})),false)
  assert.equal(owner.authorized({...request(headers),method:'GET'}),false)
  for (const req of [
    request(headers,'192.168.1.4'),request({...headers,origin:'http://other.example'}),
    request({...headers,host:'example.org:4173',origin:'http://example.org:4173'}),
    request({...headers,'sec-fetch-site':'cross-site'}),request({...headers,'x-forwarded-for':'127.0.0.1'}),
    request({...headers,'forwarded':'for=127.0.0.1'}),request({...headers,'via':'1.1 proxy'})
  ]) {
    assert.equal(owner.authorized(req),false)
    assert.deepEqual(owner.info(req),{})
  }
})

test('sharing recovers from bind errors, serializes clicks and closes on exit',async()=>{
  let opened=0,closed=0
  const owner=new Desktop(4173,async()=>{
    if (++opened===1) throw new Error('Test address unavailable')
    return {invite:'session-'+opened,close:async()=>{closed++}}
  })
  await assert.rejects(owner.set(true),/unavailable/)
  assert.equal(owner.info(request()).invite,undefined)
  await Promise.all([owner.set(true),owner.set(true)])
  assert.equal(owner.info(request()).invite,'session-2')
  await Promise.all([owner.set(false),owner.set(false),owner.set(true)])
  assert.equal(owner.info(request()).invite,'session-3')
  assert.equal(closed,1)
  await owner.shutdown()
  await owner.set(true)
  assert.equal(owner.info(request()).invite,undefined)
  assert.equal(closed,2)
})
