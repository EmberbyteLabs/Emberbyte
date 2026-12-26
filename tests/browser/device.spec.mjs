import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appFiles } from '../../build/node/static.js'
import { buildDevice } from '../../scripts/build-device.mjs'
import { relay } from '../relay.mjs'
import { test, expect, button, connected, menu, publish, waitCount } from './fixture.mjs'

export async function site(endpoints,nearbyOnly=false) {
  const folder = await mkdtemp(join(tmpdir(),'emberbyte-pwa-'))
  await buildDevice(folder,endpoints,nearbyOnly)
  const send = appFiles(folder)
  const unexpected = []
  const server = createServer((req,res)=>{
    const path = new URL(req.url,'http://localhost').pathname
    if (!path.startsWith('/Emberbyte/') || path.includes('/api/') || req.method!=='GET') {
      unexpected.push(req.url)
      res.writeHead(404)
      res.end()
      return
    }
    send(path.slice('/Emberbyte'.length),res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base = 'http://127.0.0.1:'+server.address().port+'/Emberbyte/'
  async function stop() {
    if (!server.listening) return
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
  }
  return {folder,base,unexpected,stop,dispose:async()=>{await stop();await rm(folder,{recursive:true,force:true})}}
}

async function identity(page) {
  await menu(page,'我的身份')
  const code = page.getByRole('dialog').locator('code')
  await expect(code).toHaveText(/^[\w-]{43}$/)
  const key = await code.textContent()
  await button(page,'关闭').click()
  return key
}

test('two authors on a desktop and a static phone share a thread, even after the desktop and host shut down',
  async({page,context,node,browser})=>{
  const remote = await relay()
  const host = await site([remote.url])
  const pc = await browser.newPage()
  try {
    const origin = await node([],{EMBER_NETWORK:'public',EMBER_RELAYS:remote.url})
    await pc.goto(origin)
    await connected(pc)
    const pcKey = await identity(pc)
    await publish(pc,'社区交换角','周六可以分享种子吗？')
    const hash = new URL(pc.url()).hash
    await expect.poll(()=>remote.archive.size).toBe(1)
    await page.setViewportSize({width:390,height:844})
    await page.goto(host.base+hash)
    await connected(page)
    await expect(page.getByText('周六可以分享种子吗？')).toBeVisible()
    const key = await identity(page)
    expect(key).not.toBe(pcKey)
    await menu(page,'关于 Emberbyte')
    await expect(page.getByText('已可离线打开')).toBeVisible()
    await expect(page.getByRole('switch')).toHaveCount(0)
    await expect(page.getByRole('link',{name:/下载此节点的源码/})).toHaveJSProperty('href',host.base+'emberbyte-source.zip')
    await button(page,'关闭').click()
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    await menu(page,'节点与同步')
    await expect(page.getByText('本机独立节点')).toBeVisible()
    await expect(page.getByText(/在线中继 1 \/ 1/)).toBeVisible()
    await button(page,'关闭').click()
    await button(page,'点赞').click()
    await page.getByLabel('回复内容').fill('我会带向日葵种子。')
    await button(page,'发送回复').click()
    await waitCount(origin,3)
    await pc.reload()
    await expect(pc.getByText('我会带向日葵种子。')).toBeVisible()
    await expect(button(pc,'点赞')).toHaveText('1')
    const records = [...remote.archive.values()].map(e=>JSON.parse(e.content))
    expect(records.find(e=>e.kind==='post').author).toBe(pcKey)
    expect(records.filter(e=>e.kind!=='post').every(e=>e.author===key)).toBe(true)
    await pc.close()
    const restart = await node.disconnect(origin)
    await host.stop()
    await page.reload()
    await connected(page)
    expect(await identity(page)).toBe(key)
    await page.getByLabel('回复内容').fill('电脑已经关机，手机可以独立发言。')
    await button(page,'发送回复').click()
    await expect.poll(()=>remote.archive.size).toBe(4)
    await expect(page.locator('.pending')).toHaveCount(0)
    remote.setAvailable(false)
    await expect(page.getByText(/离线 · /)).toBeVisible()
    await publish(page,'地铁上写下的消息','等信号恢复再送出。',true)
    const thread = page.url()
    await expect(page.getByText(/1 条记录已存本机/)).toBeVisible()
    await page.close()
    const reopened = await context.newPage()
    await reopened.goto(thread)
    await expect(reopened.getByText('等信号恢复再送出。')).toBeVisible()
    await expect(reopened.getByText(/1 条记录已存本机/)).toBeVisible()
    await expect(reopened.getByText(/请重新扫码|原来的 Wi-Fi|临时身份/)).toHaveCount(0)
    expect(await identity(reopened)).toBe(key)
    remote.setAvailable(true)
    await connected(reopened)
    await expect.poll(()=>remote.archive.size).toBe(5)
    await expect(reopened.locator('.pending')).toHaveCount(0)
    await restart()
    await waitCount(origin,5)
    expect(remote.received).toHaveLength(5)
    await reopened.close()
    expect(host.unexpected).toEqual([])
  } finally {
    if (!pc.isClosed()) await pc.close()
    await host.dispose()
    await remote.stop()
  }
})

test('static subpath caches only its own shell and pauses all device deliveries until resumed',
  async({page,context})=>{
  const a = await relay()
  const b = await relay()
  const host = await site([a.url,b.url])
  try {
    const manifest = JSON.parse(await readFile(join(host.folder,'app.webmanifest'),'utf8'))
    for (const key of ['id','start_url','scope']) expect(new URL(manifest[key],host.base).href).toBe(host.base)
    for (const icon of manifest.icons) expect(new URL(icon.src,host.base).href.startsWith(host.base)).toBe(true)
    await page.setViewportSize({width:320,height:640})
    await page.goto(host.base+'?room=untrusted&relay=invalid')
    await connected(page)
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    const files = await page.evaluate(async()=>{
      const key = (await caches.keys()).find(key=>key.startsWith('emberbyte-device-'))
      return (await (await caches.open(key)).keys()).map(req=>req.url)
    })
    expect(files).toContain(host.base+'index.html')
    expect(files).toContain(host.base+'app.webmanifest')
    expect(files.every(url=>url.startsWith(host.base) && !/api\/|\.zip|\.json|\?/.test(url))).toBe(true)
    await menu(page,'节点与同步')
    await expect(page.getByText(/在线中继 2 \/ 2/)).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
    await button(page,'暂停同步').click()
    await button(page,'关闭').click()
    await expect.poll(()=>a.clients.size+b.clients.size).toBe(0)
    const tab = await context.newPage()
    await tab.goto(host.base)
    await expect(tab.getByText(/已暂停 · /)).toBeVisible()
    await publish(tab,'先留在手机','恢复后再同步。',true)
    await tab.reload()
    await expect(tab.getByText(/1 条记录已存本机/)).toBeVisible()
    expect(a.received.length+b.received.length).toBe(0)
    await menu(tab,'节点与同步')
    await button(tab,'恢复同步').click()
    await button(tab,'关闭').click()
    await expect.poll(()=>a.archive.size+b.archive.size).toBe(2)
    await expect(tab.locator('.pending')).toHaveCount(0)
    expect(a.received[0].id).toBe(b.received[0].id)
    await tab.close()
    await page.close()
    expect(host.unexpected).toEqual([])
  } finally { await host.dispose();await a.stop();await b.stop() }
})

test('a nearby-only site runs after the entire host disappears without a relay or a desktop',async({page,context})=>{
  const host=await site([],true)
  const sockets=[]
  context.on('page',next=>next.on('websocket',ws=>sockets.push(ws.url())))
  page.on('websocket',ws=>sockets.push(ws.url()))
  try {
    await page.goto(host.base)
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    const before=await identity(page)
    await menu(page,'节点与同步')
    await expect(page.getByText(/在线中继 0 \/ 0/)).toBeVisible()
    await expect(button(page,'恢复同步')).toHaveCount(0)
    await button(page,'关闭').click()
    await host.stop()
    await page.reload()
    await publish(page,'只靠手机','没有外网也能发言',true)
    const url=page.url()
    await page.close()
    const fresh=await context.newPage()
    await fresh.goto(url)
    await expect(fresh.getByText('没有外网也能发言')).toBeVisible()
    expect(await identity(fresh)).toBe(before)
    expect(sockets).toEqual([])
    expect(host.unexpected).toEqual([])
    await fresh.close()
  } finally {await host.dispose()}
})

test('desktop offline mode makes no relay connection and drains the same queue on normal restart',async({node,page})=>{
  const remote=await relay()
  const data=await mkdtemp(join(tmpdir(),'ember-desktop-offline-'))
  const options={EMBER_DATA:data,EMBER_NETWORK:'public',EMBER_RELAYS:remote.url}
  let origin
  try {
    origin=await node([],{...options,EMBER_OFFLINE:'1'})
    await page.goto(origin)
    const state=async()=>await(await fetch(origin+'/api/v1/info')).json()
    await expect(button(page,'公共广场 · 仅附近交流')).toBeVisible()
    await publish(page,'本机节点','只在局域网内写入')
    await waitCount(origin,1)
    const current=await state()
    expect(current.relays).toMatchObject({configured:0,pending:1})
    expect(current.updates).toBeUndefined()
    expect(remote.queries).toHaveLength(0)
    expect(remote.received).toHaveLength(0)
    await page.close()
    await node.disconnect(origin)
    origin=await node([],options)
    await expect.poll(()=>remote.received.length).toBe(1)
    expect((await state()).nodeId).toBe(current.nodeId)
    expect(JSON.parse(remote.received[0].content).title).toBe('本机节点')
  } finally {
    if (origin) await node.disconnect(origin)
    await remote.stop()
    await rm(data,{force:true,recursive:true})
  }
})

test('offline readiness checks real cached bytes and can repair missing or damaged resources',async({page})=>{
  const host=await site([],true)
  try {
    await page.goto(host.base)
    await expect(button(page,'离线就绪')).toBeVisible()
    const key=await identity(page)
    await page.evaluate(async()=>{
      const name=(await caches.keys()).find(k=>k.startsWith('emberbyte-device-'))
      const cache=await caches.open(name)
      const urls=(await cache.keys()).map(r=>r.url)
      await cache.delete(urls.find(url=>url.endsWith('icon-192.png')))
      await cache.put(urls.find(url=>url.endsWith('icon-512.png')),new Response('wrong contents'))
      window.dispatchEvent(new Event('offline'))
    })
    await button(page,'检查离线文件').click()
    await button(page,'重新准备离线文件').click()
    await expect(page.getByText('已可离线打开')).toBeVisible()
    await button(page,'关闭').click()
    await host.stop()
    await page.reload()
    await expect(button(page,'离线就绪')).toBeVisible()
    expect(await identity(page)).toBe(key)
    const sizes=await page.evaluate(async()=>Promise.all([192,512].map(async n=>{
      const resp=await caches.match(new URL('icon-'+n+'.png',location.href))
      return (await resp.arrayBuffer()).byteLength
    })))
    expect(sizes).toEqual(await Promise.all([192,512].map(async n=>(await readFile('dist/icon-'+n+'.png')).length)))
  } finally { await host.dispose() }
})
