import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'
import { schnorr } from '@noble/curves/secp256k1.js'
import { configure,enabled } from '../build/node/policy.js'
import { Checkpoint } from '../build/node/checkpoint.js'
import { Slots } from '../build/node/slots.js'
import { releaseKind, wrap } from '../build/shared/envelope.js'
import { project,lifetime } from '../build/shared/release.js'

const {secretKey,publicKey} = schnorr.keygen()
const key = Buffer.from(publicKey).toString('hex')
const base = {root:'test',version:'0.3.0',cleanup:()=>{}}
const version='0.4.0'
const entry = Buffer.from('test file')
const zip = (extra={})=>zipSync(Object.fromEntries(Object.entries({
  'package.json':Buffer.from(JSON.stringify({name:'emberbyte',type:'module',version})),
  'build/node/main.js':entry,'dist/index.html':entry,'dist/sw.js':entry,'dist/emberbyte-source.zip':entry,...extra
}).map(([name,data])=>['Emberbyte-'+version+'/'+name,data])))

function proof(bytes,at=Math.floor(Date.now()/1000)) {
  const content=JSON.stringify({project,version,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),expires:at+lifetime})
  return wrap(releaseKind,content,secretKey,at)
}

function folder(t) {
  const data=mkdtempSync(join(tmpdir(),'emberbyte-slots-'))
  t.after(()=>rmSync(data,{recursive:true,force:true}))
  return data
}

test('auto-updates require a persistent opt-in for this data directory and can be disabled',t=>{
  const dir=folder(t)
  assert.equal(enabled(dir),false)
  assert.equal(configure(dir,true),true)
  assert.equal(enabled(folder(t)),false)
  assert.equal(enabled(dir),true)
  writeFileSync(join(dir,'updates','policy.json'),'bad')
  assert.equal(enabled(dir),false)
  assert.equal(configure(dir,false),false)
})

test('a valid signature cannot authorize an unsafe or incomplete ZIP',t=>{
  const slots=new Slots(folder(t),base,key)
  for (const extra of [
    {'../outside':entry},{'/root':entry},{'dir\\file.txt':entry},{'name:stream':entry},
    {'dist/INDEX.HTML':entry},{'dir/CON.txt':entry},{'dist/sw.js':Buffer.alloc(0)},
    {'package.json':Buffer.from('{}')},{'link':[entry,{attrs:0o120777*65536,os:3}]}
  ]) {
    const data=zip(extra)
    assert.throws(()=>slots.stage(proof(data),data,base.version))
  }
  const bytes=zip()
  const release=proof(bytes)
  assert.throws(()=>slots.stage(release,Buffer.from('wrong'),base.version))
  assert.throws(()=>slots.stage(proof(bytes,1),bytes,base.version))
  assert.throws(()=>slots.stage(release,bytes,version))
  assert.throws(()=>new Slots(folder(t),base).stage(release,bytes,base.version))
})

test('stored slots reverify bytes, honor the recorded failed version and never reuse changed files',t=>{
  const dir=folder(t)
  const slots=new Slots(dir,base,key)
  const bytes=zip(), signed=proof(bytes)
  const staged=slots.stage(signed,bytes,base.version)
  const path=join(staged.root,'build/node/main.js')
  assert.deepEqual(readFileSync(path),entry)
  writeFileSync(path,'altered')
  slots.save({active:signed})
  const next = new Slots(dir,base,key)
  const restarted = next.load(next.state.active)
  assert.deepEqual(readFileSync(join(restarted.root,'build/node/main.js')),entry)
  staged.cleanup()
  restarted.cleanup()
  const {sha256}=JSON.parse(signed.content)
  writeFileSync(join(slots.directory,sha256+'.zip'),Buffer.alloc(bytes.length))
  assert.throws(()=>next.load(signed),/Damaged/)
  next.save({failed:signed})
  assert.equal(new Slots(dir,base,key).eligible(signed,base.version),undefined)
})

test('a failed switch restores the SQLite files as a set and leaves keys and unrelated files alone',t=>{
  const dir=folder(t)
  const slots=new Slots(dir,base,key)
  const checkpoint=new Checkpoint(dir,slots.directory)
  const db=join(dir,'public-v1.sqlite')
  writeFileSync(db,'saved')
  writeFileSync(db+'-wal','uncommitted WAL')
  writeFileSync(db+'.key','private')
  writeFileSync(join(dir,'forum.sqlite'),'legacy')
  checkpoint.save()
  writeFileSync(db,'modified')
  writeFileSync(db+'-wal','modified')
  writeFileSync(db+'-shm','new partial file')
  checkpoint.restore()
  checkpoint.restore()
  assert.equal(readFileSync(db,'utf8'),'saved')
  assert.equal(readFileSync(db+'-wal','utf8'),'uncommitted WAL')
  assert.equal(existsSync(db+'-shm'),false)
  assert.equal(readFileSync(db+'.key','utf8'),'private')
  assert.equal(readFileSync(join(dir,'forum.sqlite'),'utf8'),'legacy')
  checkpoint.clear()
})
