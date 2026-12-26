import { readFileSync } from 'node:fs'
import jsQR from 'jsqr'
import { relay } from '../relay.mjs'
import { createServer } from 'node:http'
import { createHandler } from '../../build/node/server.js'
import { Store } from '../../build/node/store.js'
import { Desktop } from '../../build/node/desktop.js'
import { appFiles } from '../../build/node/static.js'
import { localShare } from '../../build/node/lan.js'
import { test, expect, button, connected, publish } from './fixture.mjs'

test('only the owner can open and revoke a QR without restarting the forum',async({page})=>{
  const store=new Store(':memory:')
  const server=createServer()
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const port=server.address().port
  const origin='http://127.0.0.1:'+port
  let opened=0,closed=0
  // A real loopback page with a disposable adapter. Never bind a LAN port in CI.
  const desktop=new Desktop(port,async()=>{
    const {invite}=localShare({name:'test',address:'192.168.1.5',netmask:'255.255.255.0'},port)
    opened++
    return {invite,close:async()=>{closed++}}
  })
  server.on('request',createHandler({desktop,store,serveApp:appFiles('dist')}))
  try {
    const read=async()=>await(await fetch(origin+'/api/v1/info')).json()
    expect((await read()).invite).toBeUndefined()
    expect((await fetch(origin+'/api/v1/sharing/start',{method:'POST'})).status).toBe(403)
    await page.goto(origin)
    await connected(page)
    await button(page,'扫码邀请').click()
    const sheet=page.getByRole('dialog')
    const code=sheet.locator('canvas')
    await expect(button(sheet,'开启局域网分享')).toBeEnabled()
    await expect(code).toHaveCount(0)
    expect(opened).toBe(0)
    await button(sheet,'开启局域网分享').click()
    await expect(code).toBeVisible()
    const first=(await read()).invite
    expect(first).toContain('/join/')
    await button(sheet,'停止局域网分享').click()
    await expect(button(sheet,'开启局域网分享')).toBeEnabled()
    await expect(code).toHaveCount(0)
    expect((await read()).invite).toBeUndefined()
    expect(closed).toBe(1)
    await button(sheet,'开启局域网分享').click()
    await expect(code).toBeVisible()
    expect((await read()).invite).not.toBe(first)
    expect(opened).toBe(2)
  } finally {
    await desktop.shutdown()
    await new Promise(resolve=>server.close(resolve))
    store.close()
  }
})

async function decode(page,bytes,size=222) {
  const rgba = await page.locator('.join-code canvas').evaluate(async (canvas,{bytes,size})=>{
    const image = bytes ? await createImageBitmap(new Blob([Uint8Array.from(bytes)],{type:'image/png'})) : canvas
    const preview = document.createElement('canvas')
    preview.width=preview.height=size
    const target = preview.getContext('2d')
    target.drawImage(image,0,0,size,size)
    return Array.from(target.getImageData(0,0,size,size).data)
  },{bytes:bytes && Array.from(bytes),size})
  return jsQR(Uint8ClampedArray.from(rgba),size,size)?.data
}

test('public camera invitation, README and saved PNG all decode to the same long-term HTTPS address',async({page,node})=>{
  const endpoint=await relay()
  const expected='https://emberbytelabs.github.io/Emberbyte/'
  try {
    const origin=await node([],{EMBER_NETWORK:'public',EMBER_RELAYS:endpoint.url})
    const info=async()=>await(await fetch(origin+'/api/v1/info')).json()
    await page.setViewportSize({width:320,height:640})
    await page.goto(origin+'/?room=ignored&relay=ignored')
    await connected(page)
    await button(page,'扫码邀请').click()
    const sheet=page.getByRole('dialog')
    await expect(sheet.getByRole('link')).toHaveAttribute('href',expected)
    await expect(sheet.getByText('手机可独立使用')).toBeVisible()
    expect(await decode(page)).toBe(expected)
    expect(await decode(page,readFileSync('docs/join.png'),148)).toBe(expected)
    const saved=page.waitForEvent('download')
    await button(page,'保存二维码').click()
    expect(await decode(page,readFileSync(await (await saved).path()))).toBe(expected)
    expect((await info()).invite).toBeUndefined()
    expect(await sheet.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false)
    await button(sheet,'临时局域网分享').click()
    await expect(sheet.getByText('局域网分享未开启')).toBeVisible()
    await button(sheet,'返回长期二维码').click()
    expect(await decode(page)).toBe(expected)
    await button(sheet,'关闭').click()
    await publish(page,'独立的二维码','只分享公开的帖子编号。')
    await button(page,'分享讨论').click()
    const hash=new URL(page.url()).hash
    expect(hash).toMatch(/^#\/post\/[\w-]{43}$/)
    expect(await decode(page,undefined,270)).toBe(expected+hash)
    expect((await info()).invite).toBeUndefined()
    for (const file of ['README.md','README.en.md']) {
      expect(readFileSync(file,'utf8')).toContain('<a href="'+expected+'"><img src="docs/join.png"')
    }
  } finally { await endpoint.stop() }
})
