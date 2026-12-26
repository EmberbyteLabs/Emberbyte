import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { spawn, execFileSync } from 'node:child_process'
import { join,dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { unzipSync } from 'fflate'
import { chromium, webkit, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { inspectRelease, packageName } from '../build/shared/release.js'
import { PUBLIC } from '../build/shared/forum.js'
import { relay } from './relay.mjs'

const {version} = JSON.parse(readFileSync('package.json','utf8'))
const zip = readFileSync('release/'+packageName(version))
const files = unzipSync(zip)
const proof = process.argv.includes('--signed') ? JSON.parse(readFileSync('release/Emberbyte-'+version+'.json','utf8')) : undefined
if (proof) assert.equal(inspectRelease(proof)?.version,version)
const remote = await relay()
const root = mkdtempSync(join(tmpdir(),'emberbyte-install-'))
const jobs = []
const engine = process.argv.includes('--webkit') ? webkit : chromium
let browser

async function install(label) {
  const base = join(root,label)
  for (const [name,data] of Object.entries(files)) {
    assert.ok(name.startsWith('Emberbyte-'+version+'/') && !name.includes('..') && !name.includes('\\'))
    const file = join(base,name)
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,data)
  }
  const cwd = join(base,'Emberbyte-'+version)
  assert.equal(existsSync(join(cwd,'node_modules')),false)
  if (label==='first') {
    execFileSync(process.execPath,['scripts/build-device.mjs'],{cwd,env:{}})
    const paths = folder=>readdirSync(folder,{recursive:true}).sort()
    const generated = join(cwd,'build/site')
    assert.deepEqual(paths(generated),paths('build/site'))
    for (const name of paths(generated)) {
      if (name!=='assets') assert.ok(readFileSync(join(generated,name)).equals(readFileSync(join('build/site',name))),name)
    }
    assert.ok(!existsSync(join(cwd,'node_modules')))
    console.log('A clean ZIP reproduced the static device site byte-for-byte.')
  }
  // Deliberately leave EMBER_NETWORK and EMBER_PEERS unset. Only the test transport changes.
  const job = spawn(process.execPath,['--experimental-sqlite','build/node/launcher.js','--desktop'],{
    cwd,env:{PORT:'0',EMBER_RELAYS:remote.url},stdio:['ignore','pipe','inherit']
  })
  const stopped = new Promise(done=>job.once('exit',done))
  jobs.push(async()=>{job.kill('SIGTERM');await stopped})
  return new Promise((resolve,reject)=>{
    job.once('error',reject)
    job.once('exit',()=>reject(new Error('Could not start clean installation')))
    job.stdout.on('data',data=>{
      const match = /http:\/\/127\.0\.0\.1:\d+/.exec(data.toString())
      if (match) resolve(match[0])
    })
  })
}

async function status(origin) {
  return (await fetch(origin+'/api/v1/info')).json()
}
const button=(page,name)=>page.getByRole('button',{name,exact:true})
try {
  if (proof) remote.broadcast(proof)
  const a = await install('first')
  browser = await engine.launch()
  const writer = await browser.newPage({locale:'zh-CN',viewport:{width:390,height:844}})
  await writer.goto(a)
  await expect(button(writer,'公共广场 · 已连接')).toBeVisible({timeout:12000})
  await button(writer,'发布帖子').click()
  await writer.getByLabel('标题').fill('安装包互通验证')
  await writer.getByLabel('正文').fill('临时测试数据')
  await button(writer,'发布').click()
  await expect.poll(()=>remote.received.length).toBe(1)
  const b = await install('second')
  await expect.poll(async()=>(await status(b)).count).toBe(1)
  const reader = await browser.newPage({locale:'zh-CN',viewport:{width:320,height:700}})
  await reader.goto(b)
  await reader.getByText('安装包互通验证').first().click()
  await reader.getByLabel('回复内容').fill('两份独立副本')
  await button(reader,'发送回复').click()
  await expect.poll(async()=>(await status(a)).count).toBe(2)
  const first = await status(a),second = await status(b)
  assert.equal(first.forum,PUBLIC)
  assert.equal(second.forum,PUBLIC)
  assert.notEqual(first.nodeId,second.nodeId)
  assert.equal(first.peers.configured+second.peers.configured,0)
  console.log('Clean installations shared a thread and reply. No peer list or runtime dependencies.')
  if (proof) {
    for (const origin of [a,b]) {
      await expect.poll(async()=>(await status(origin)).release?.cached).toBe(true)
      const file = origin+'/api/v1/release/'+first.release.digest+'.zip'
      assert.ok(zip.equals(Buffer.from(await (await fetch(file)).arrayBuffer())))
    }
    await reader.reload()
    await button(reader,'菜单').click()
    await button(reader,'关于 Emberbyte').click()
    const copy = button(reader,'从节点下载安装包')
    await expect(copy).toBeVisible({timeout:10000})
    const download = reader.waitForEvent('download',{timeout:12000})
    await copy.click()
    const saved = await download
    assert.equal(saved.suggestedFilename(),packageName(version))
    assert.ok(zip.equals(readFileSync(await saved.path())))
    await expect(reader.getByText(/文件验证通过/)).toBeVisible()
    const width = await reader.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)
    assert.ok(width<=0)
    console.log('Both clean nodes reproduced the official archive. Browser download matched every byte.')
  }
  await delay(100)
  assert.equal(remote.received.length,2)
} finally {
  await browser?.close()
  await Promise.all(jobs.map(stop=>stop()))
  await remote.stop()
  rmSync(root,{recursive:true,force:true})
}
