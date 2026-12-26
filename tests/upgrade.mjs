// Full-process upgrade drill. Only disposable unzipped copies use this ephemeral
// publisher. The actual source, build, user data and release key stay untouched.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { unzipSync, zipSync } from 'fflate'
import { schnorr } from '@noble/curves/secp256k1.js'
import assert from 'node:assert/strict'
import { project, lifetime, publisher, packageName } from '../build/shared/release.js'
import { releaseKind, wrap } from '../build/shared/envelope.js'
import { PUBLIC } from '../build/shared/forum.js'
import { newIdentity, sign } from '../build/shared/events.js'
import { relay } from './relay.mjs'

const folder=mkdtempSync(join(tmpdir(),'emberbyte-upgrade-'))
const app=join(folder,'app')
const data=join(folder,'data')
const {version}=JSON.parse(readFileSync('package.json','utf8'))
const [major,minor,patch]=version.split('.').map(Number)
const next=n=>[major,minor,patch+n].join('.')
const {secretKey,publicKey}=schnorr.keygen()
const key=Buffer.from(publicKey).toString('hex')
const remote=await relay()
const server=createServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const port=server.address().port
await new Promise(done=>server.close(done))
const origin='http://127.0.0.1:'+port
let job,stopped
const files={}
for (const [name,bytes] of Object.entries(unzipSync(readFileSync('release/'+packageName(version))))) {
  const path=name.slice(('Emberbyte-'+version+'/').length)
  assert.ok(name==='Emberbyte-'+version+'/'+path && !path.includes('..') && !path.includes('\\'))
  files[path]=Buffer.from(bytes)
}
const trust='build/shared/release.js'
assert.ok(files[trust].toString().includes(publisher))
files[trust]=Buffer.from(files[trust].toString().replace(publisher,key))

function offer(target,fault='') {
  const copy={...files}
  copy['package.json']=Buffer.from(JSON.stringify({...JSON.parse(files['package.json']),version:target}))
  if (fault==='probe') delete copy['dist/sw.js']
  if (fault==='startup') {
    copy['build/node/main.js']=Buffer.from(files['build/node/main.js'].toString()+
      "\nif(process.env.EMBER_BOOT==='managed') throw new Error('Expected test startup failure')\n")
  }
  if (fault==='late') {
    copy['build/node/main.js']=Buffer.from(files['build/node/main.js'].toString()+
      "\nif(process.env.EMBER_BOOT==='managed') process.on('message',msg=>{if(msg.type==='activate')setTimeout(()=>process.exit(1),1800)})\n")
  }
  const bytes=zipSync(Object.fromEntries(Object.entries(copy).map(([name,value])=>['Emberbyte-'+target+'/'+name,value])))
  const at=Math.floor(Date.now()/1000)
  const content=JSON.stringify({project,version:target,bytes:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex'),expires:at+lifetime})
  writeFileSync(join(data,'verified-release.zip'),bytes)
  remote.broadcast(wrap(releaseKind,content,secretKey,at))
}

function start() {
  job=spawn(process.execPath,['--experimental-sqlite','build/node/launcher.js','--desktop'],{
    cwd:app,env:{PORT:String(port),EMBER_DATA:data,EMBER_RELAYS:remote.url},stdio:['ignore','inherit','inherit']
  })
  stopped=once(job,'exit')
}
async function stop() {
  if (job && job.exitCode===null) job.kill('SIGTERM')
  if (stopped) await stopped
}
async function info(test,timeout=23000) {
  const limit=Date.now()+timeout
  while (Date.now()<limit) {
    if (job.exitCode!==null) throw new Error('Supervisor quit unexpectedly')
    try {
      const result=await fetch(origin+'/api/v1/info',{signal:AbortSignal.timeout(1500)})
      if (result.ok) {
        const value=await result.json()
        if (test(value)) return value
      }
    } catch { /* Brief restart. */ }
    await delay(150)
  }
  throw new Error('Expected node state was not reached')
}
const toggle=(enabled,key)=>fetch(origin+'/api/v1/updates/'+(enabled?'enable':'disable'),{
  method:'POST',headers:{Origin:origin,'X-Emberbyte-Share':key}
})

try {
  for(const [name,value] of Object.entries(files)){
    const dest=join(app,name)
    mkdirSync(dirname(dest),{recursive:true})
    writeFileSync(dest,value)
  }
  start()
  const old=await info(s=>s.relays?.online===1)
  assert.equal(old.updates.enabled,false)
  assert.equal((await toggle(true,'invalid')).status,403)
  const message=await sign(await newIdentity(),'A',{kind:'post',topic:'general',title:'recovery test',body:'local fixture'},Date.now(),PUBLIC)
  const saved=await fetch(origin+'/api/v1/events',{method:'POST',headers:{
    'Content-Type':'application/json','X-Emberbyte-Forum':PUBLIC},body:JSON.stringify({events:[message]})})
  assert.equal(saved.status,200)
  const originalKey=readFileSync(join(data,'public-v1.sqlite.key'))
  offer(next(1))
  await info(s=>s.release?.cached)
  await delay(4300)
  assert.equal((await info(()=>true)).updates.version,version)
  assert.equal((await toggle(true,old.shareKey)).status,200)
  const updated=await info(s=>s.updates.version===next(1))
  assert.equal(updated.updates.enabled,true)
  assert.equal(updated.nodeId,old.nodeId)
  assert.notEqual(updated.shareKey,old.shareKey)
  assert.equal(updated.count,1)
  await delay(4500)
  await stop()
  start()
  const restarted=await info(s=>s.updates.version===next(1))
  assert.equal(restarted.updates.enabled,true)
  assert.equal(restarted.nodeId,old.nodeId)
  console.log('PASS owner consent, real port switch, stable identity, restart into signed slot')
  offer(next(2),'probe')
  const declined=await info(s=>s.updates.failed===next(2))
  assert.equal(declined.shareKey,restarted.shareKey)
  assert.equal(declined.updates.version,next(1))
  console.log('PASS preflight failure left running node untouched')
  offer(next(3),'startup')
  const rolled=await info(s=>s.updates.failed===next(3))
  assert.equal(rolled.nodeId,old.nodeId)
  assert.notEqual(rolled.shareKey,restarted.shareKey)
  assert.equal(rolled.updates.version,next(1))
  assert.equal(rolled.updates.enabled,true)
  assert.deepEqual((await (await fetch(origin+'/api/v1/events')).json()).events,[message])
  assert.deepEqual(originalKey,readFileSync(join(data,'public-v1.sqlite.key')))
  console.log('PASS startup failure rolled back, data and key intact')
  offer(next(4),'late')
  const live=await info(s=>s.updates.version===next(4))
  assert.equal(live.nodeId,old.nodeId)
  const reply=await sign(await newIdentity(),'B',{kind:'reply',target:message.id,body:'during activation'},Date.now(),PUBLIC)
  assert.equal((await fetch(origin+'/api/v1/events',{method:'POST',headers:{
    'Content-Type':'application/json','X-Emberbyte-Forum':PUBLIC},body:JSON.stringify({events:[reply]})})).status,200)
  const late=await info(s=>s.updates.failed===next(4))
  assert.equal(late.updates.version,next(1))
  assert.equal(late.nodeId,old.nodeId)
  assert.deepEqual((await (await fetch(origin+'/api/v1/events')).json()).events,[message,reply])
  assert.equal((await toggle(false,late.shareKey)).status,200)
  await stop()
  start()
  const recovered=await info(s=>s.updates.failed===next(4))
  assert.equal(recovered.updates.enabled,false)
  assert.equal(recovered.count,2)
  assert.equal(recovered.updates.version,next(1))
  console.log('PASS late failure preserved new writes, failed version suppressed, opt-out persisted')
} finally {
  await stop()
  await remote.stop()
  rmSync(folder,{recursive:true,force:true})
}
