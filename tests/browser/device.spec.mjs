import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appFiles } from '../../build/node/static.js'
import { buildDevice } from '../../scripts/build-device.mjs'
import { relay } from '../relay.mjs'
import { test, expect, button, connected, menu, publish, waitCount } from './fixture.mjs'

async function site(endpoints) {
  const folder = await mkdtemp(join(tmpdir(),'emberbyte-pwa-'))
  await buildDevice(folder,endpoints)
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
