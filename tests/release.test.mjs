import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { schnorr } from '@noble/curves/secp256k1.js'
import { wrap, releaseKind, recordKind } from '../build/shared/envelope.js'
import { inspectRelease, canAdvance, compare, lifetime, project, maxPackage, packageName } from '../build/shared/release.js'

const {secretKey,publicKey}=schnorr.keygen()
const key=Buffer.from(publicKey).toString('hex')
const issued=Math.floor(Date.now()/1000)
const release={project,version:'0.2.0',bytes:3025,sha256:'a'.repeat(64),expires:issued+lifetime}
const proof=(changes={},at=issued,kind=releaseKind)=>wrap(kind,JSON.stringify({...release,...changes}),secretKey,at)

test('only the pinned key can authorize a bounded, canonical, unexpired Emberbyte package',()=>{
  const announcement=proof()
  assert.equal(inspectRelease(announcement),undefined)
  assert.equal(inspectRelease(announcement,key).version,'0.2.0')
  assert.equal(inspectRelease(announcement,key,release.expires*1000),undefined)
  assert.equal(inspectRelease({...announcement,content:announcement.content+' '},key),undefined)
  assert.equal(inspectRelease(proof({},issued,recordKind),key),undefined)
  assert.equal(inspectRelease(proof({},issued+500),key),undefined)
  for(const input of [{version:'../x'},{version:'01.2.0'},{bytes:-1},{bytes:maxPackage+1},{url:'https://example.org'},
    {project:'other'},{expires:issued},{expires:release.expires+1},{sha256:'junk'}]) {
    assert.equal(inspectRelease(proof(input),key),undefined)
  }
  assert.throws(()=>packageName('0.2.0/../'))
  assert.ok(compare('0.10.0','0.9.1')>0)
})

test('release progression rejects rollback, an equal-version substitution and expired replays',()=>{
  const current=inspectRelease(proof(),key)
  const allow=event=>canAdvance('0.1.0',current,inspectRelease(event,key))
  assert.equal(allow(proof()),false)
  assert.equal(allow(proof({version:'0.1.1'})),false)
  assert.equal(canAdvance('1.0.0',undefined,current),false)
  assert.equal(allow(proof({sha256:'b'.repeat(64),expires:release.expires+1},issued+1)),false)
  assert.equal(allow(proof({expires:release.expires+1},issued+1)),true)
  assert.equal(allow(proof({version:'0.3.0'})),true)
})

test('bundling refuses to touch an archive once its release proof exists',t=>{
  const directory=mkdtempSync(join(tmpdir(),'emberbyte-archive-test-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  writeFileSync(join(directory,'sources.txt'),'package.json\n')
  writeFileSync(join(directory,'package.json'),'{"version":"0.2.0"}')
  mkdirSync(join(directory,'release'))
  const base=join(directory,'release','Emberbyte-0.2.0')
  writeFileSync(base+'.json',JSON.stringify(proof()))
  writeFileSync(base+'.zip','original archive')
  writeFileSync(base+'.zip.sha256','original digest')
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/package.mjs',import.meta.url))],
    {cwd:directory,encoding:'utf8'})
  assert.notEqual(run.status,0)
  assert.match(run.stderr,/release proof already exists/)
  assert.equal(readFileSync(base+'.zip','utf8'),'original archive')
  assert.equal(readFileSync(base+'.zip.sha256','utf8'),'original digest')
})
