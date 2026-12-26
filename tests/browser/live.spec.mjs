import { networkInterfaces } from 'node:os'
import { privateIPv4 } from '../../build/shared/invite.js'
import { test, expect, button, publish } from './fixture.mjs'
import { site, identity, qrPhoto } from './static-site.mjs'

async function sendCode(from,into) {
  const code=await qrPhoto(from.getByRole('dialog'))
  await into.locator('input[type=file]:not([capture])').setInputFiles({name:'signal.png',mimeType:'image/png',buffer:code})
  await expect(into.getByLabel('对方的配对文本')).toHaveValue(/^EMBERBYTE-LIVE-1 /)
}

async function connect(a,b) {
  for(const page of [a,b]) {
    await button(page,'扫码邀请').click()
    await button(page,'当面收帖').click()
    await button(page,'同一 Wi-Fi').click()
    // Test the optional private address path on WebKit hosts without mDNS.
    if (page.context().browser().browserType().name()==='webkit') {
      const own=Object.entries(networkInterfaces()).filter(([name])=>/^(en|eth|wlan)/.test(name))
        .flatMap(([,list])=>list??[]).find(addr=>!addr.internal && privateIPv4(addr.address))?.address
      if (own) {
        await page.getByText('无法连接？',{exact:true}).click()
        await page.getByLabel('本机局域网地址').fill(own)
      }
    }
  }
  await button(a,'出示我的码').click()
  await button(b,'扫对方的码').click()
  await sendCode(a,b)
  await button(b,'生成回执码').click()
  await button(a,'扫对方的码').click()
  await sendCode(b,a)
  await button(a,'连接并交换').click()
  await expect(a.getByRole('dialog')).toHaveCount(0,{timeout:22000})
  await expect(b.getByRole('dialog')).toHaveCount(0,{timeout:22000})
}

test('three isolated browser nodes relay new posts, replies and reactions live after the site shuts down',async({browser})=>{
  test.setTimeout(100000)
  const siteA=await site([],true)
  const pages=[]
  const exceptions=[]
  try {
    for(let i=0;i<3;i++){
      const context=await browser.newContext({viewport:{width:390,height:844}})
      const p=await context.newPage()
      pages.push(p)
      p.on('pageerror',err=>exceptions.push(err.message))
      p.on('websocket',ws=>exceptions.push(ws.url()))
      await p.goto(siteA.base)
      await expect(button(p,'离线就绪')).toBeVisible()
    }
    const [a,b,c]=pages
    const authors=await Promise.all(pages.map(identity))
    expect(new Set(authors).size).toBe(3)
    await siteA.stop()
    for(const page of pages)await page.reload()
    await connect(a,b)
    await connect(b,c)
    await expect(button(b,'附近设备')).toHaveText(/附近已连接 · 2/)
    await publish(a,'路过的帖子','传给另一台设备。',true)
    await expect(c.getByText('路过的帖子')).toBeVisible()
    await c.getByText('路过的帖子').click()
    await button(c,'点赞').click()
    await c.getByLabel('回复内容').fill('第三台收到。')
    await button(c,'保存待同步').click()
    await expect(a.getByText('第三台收到。')).toBeVisible()
    await expect(button(a,'点赞')).toHaveText('1')
    await button(c,'取消点赞').click()
    await expect(button(a,'点赞')).toHaveText('0')
    await button(b,'附近设备').click()
    await button(b,'全部断开').click()
    await button(b,'关闭').click()
    for(const page of [a,c])await expect(button(page,'附近设备')).toHaveCount(0)
    await publish(a,'等重新见面','断开后才写下。',true)
    await button(c,'Emberbyte').click()
    await expect(c.getByText('等重新见面')).toHaveCount(0)
    await connect(a,c)
    await expect(c.getByText('等重新见面')).toBeVisible()
    await c.reload()
    await expect(c.getByText('路过的帖子')).toHaveCount(1)
    await expect(c.getByText('等重新见面')).toHaveCount(1)
    expect(exceptions).toEqual([])
    expect(siteA.unexpected).toEqual([])
  } finally {
    await Promise.all(pages.map(page=>page.context().close()))
    await siteA.dispose()
  }
})
