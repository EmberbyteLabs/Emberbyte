import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localShare } from '../build/node/lan.js'
import { invitation } from '../build/shared/invite.js'
import { portableIdentity, portableDigest, portableVerify } from '../build/shared/portable.js'
import { newIdentity, sign, verify } from '../build/shared/events.js'

const adapter = {name:'test',address:'192.168.1.5',netmask:'255.255.255.0'}

test('only reachable-style website invitations are shown as camera QR codes', () => {
  assert.equal(invitation('https://forum.example.org:8443'), 'https://forum.example.org:8443/')
  const share = localShare(adapter,4173)
  assert.equal(invitation(share.invite),share.invite)
  for (const input of ['http://localhost:4173','https://127.0.0.1','https://[::1]','http://example.org',
      'https://a:b@forum.example.org','https://localhost','https://forum.example.org/path','javascript:void(0)','EMBERBYTE-PAIR-1 text']) {
    assert.equal(invitation(input),undefined)
  }
})

test('LAN invitations are limited to the chosen network, rotate on restart and never require a password', () => {
  const first = localShare(adapter,4173)
  const second = localShare(adapter,4173)
  const url = new URL(first.invite)
  function request(share, path, cookie = '', address = '192.168.1.6', host = url.host, room) {
    let code, headers
    const req = {method:'GET',url:path,headers:{cookie,host,'x-emberbyte-room':room},socket:{remoteAddress:address}}
    const res = {setHeader(){},writeHead(c,h){code=c;headers=h},end(){}}
    return {allowed:share.allow(req,res),code,headers}
  }
  assert.equal(request(first,'/api/v1/events').code,403)
  assert.equal(request(first,url.pathname,'','192.168.2.6').code,403)
  const joined = request(first,url.pathname)
  assert.equal(joined.code,303)
  assert.match(joined.headers.Location,/^\/\?room=[\w-]{16}$/)
  assert.match(joined.headers['Set-Cookie'],/HttpOnly/)
  const cookie = joined.headers['Set-Cookie'].split(';')[0]
  const room = new URL(joined.headers.Location,url).searchParams.get('room')
  assert.equal(request(first,'/api/v1/events',cookie,undefined,undefined,room).allowed,true)
  assert.equal(request(first,'/api/v1/events',cookie).code,403)
  const replacement = request(second,new URL(second.invite).pathname)
  const nextCookie = replacement.headers['Set-Cookie'].split(';')[0]
  assert.equal(request(second,'/api/v1/events',nextCookie,undefined,undefined,room).code,403)
  assert.equal(request(second,joined.headers.Location,nextCookie).code,403)
  assert.equal(request(first,'/api/v1/events',cookie,'192.168.1.8','example.org').code,403)
  assert.equal(request(second,url.pathname).code,403)
  assert.equal(request(second,'/api/v1/info',cookie).code,403)
})

test('device signatures interoperate between the temporary LAN client and Web Crypto', async () => {
  const temp = portableIdentity(crypto.getRandomValues(new Uint8Array(32)))
  const record = await sign({...temp,author:Buffer.from(temp.publicKey).toString('base64url')},'Guest',
    {kind:'post',title:'Camera',topic:'help',body:'Hello'})
  assert.deepEqual(await verify(record),record)
  const secure = await newIdentity()
  const payload = new TextEncoder().encode('interoperability')
  const signature = await crypto.subtle.sign('Ed25519',secure.privateKey,payload)
  assert.ok(portableVerify(new Uint8Array(signature),payload,Buffer.from(secure.author,'base64url')))
  assert.deepEqual(portableDigest(payload),new Uint8Array(await crypto.subtle.digest('SHA-256',payload)))
})
