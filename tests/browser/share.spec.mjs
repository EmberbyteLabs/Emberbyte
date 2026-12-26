import { createServer } from 'node:http'
import { createHandler } from '../../build/node/server.js'
import { Store } from '../../build/node/store.js'
import { Desktop } from '../../build/node/desktop.js'
import { appFiles } from '../../build/node/static.js'
import { localShare } from '../../build/node/lan.js'
import { test, expect, button, connected } from './fixture.mjs'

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
