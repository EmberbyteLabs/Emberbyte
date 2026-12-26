import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { generateKeyPairSync } from 'node:crypto'
import { signNote } from '../scripts/devlog.mjs'
import { inspectNote } from '../build/shared/journal.js'
import { inspectRelease } from '../build/shared/release.js'
import { verify } from '../build/shared/events.js'

test('developer notes require the pinned editor and still verify as ordinary v2 posts',async()=>{
  const keys=generateKeyPairSync('ed25519')
  const key=keys.privateKey.export({format:'der',type:'pkcs8'})
  const author=keys.publicKey.export({format:'jwk'}).x
  const draft='Project news\n\nA local update'
  const bundle=await signNote(draft,key,author)
  const [post]=bundle.events
  assert.equal(post.alias,'EmberbyteLabs')
  assert.equal(post.version,2)
  assert.equal(bundle.format,'emberbyte-public-v1')
  assert.ok(await verify(post))
  assert.ok(await inspectNote(post,author))
  assert.equal(await inspectNote(post),undefined)
  assert.equal(await inspectNote({...post,body:'changed'},author),undefined)
  assert.equal(await inspectNote({...post,channel:'admin'},author),undefined)
  assert.equal(await inspectNote({...post,version:1},author),undefined)
  await assert.rejects(signNote(draft,key),/Wrong development log key/)
  await assert.rejects(signNote('No body',key,author))
})
test('the bundled timeline uses original release proofs, including after their installation window',()=>{
  const list=JSON.parse(readFileSync('web/release-history.json','utf8'))
  assert.ok(list.length>=3)
  for (const proof of list) {
    const item=inspectRelease(proof,undefined,proof.created_at*1000)
    assert.ok(item)
    assert.equal(inspectRelease(proof,undefined,item.expires*1000),undefined)
    assert.equal(inspectRelease({...proof,content:proof.content+' '},undefined,proof.created_at*1000),undefined)
  }
})
