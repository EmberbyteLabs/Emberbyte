import { test, expect, button, publish } from './fixture.mjs'
import { identity, site, qrPhoto } from './static-site.mjs'

test('three independent browsers can carry a post with only its QR photos and no reachable host',async({browser})=>{
  const host=await site([],true)
  const pages=[]
  try {
    for (let i=0;i<3;i++) {
      const context=await browser.newContext({viewport:{width:390,height:844}})
      const page=await context.newPage()
      pages.push(page)
      await page.goto(host.base)
      await expect(button(page,'离线就绪')).toBeVisible()
    }
    const [a,b,c]=pages
    const keys=await Promise.all(pages.map(identity))
    expect(new Set(keys).size).toBe(3)
    await host.stop()
    for (const page of pages) await page.reload()
    await publish(a,'山谷的天气','晴。'.repeat(110),true)
    for(const [from,into] of [[a,b],[b,c]]) {
      await button(from,'分享讨论').click()
      await button(from,'出示离线帖码').click()
      await button(into,'扫码邀请').click()
      await button(into,'当面收帖').click()
      await button(into,'扫码收帖').click()
      let parts=0
      do {
        const png=await qrPhoto(from.getByRole('dialog'))
        const target=into.locator('input[type=file]:not([capture])')
        await target.setInputFiles({name:'qr.png',mimeType:'image/png',buffer:png})
        parts++
        if (await button(from,'下一张').isDisabled()) break
        await expect(into.getByText('已收 '+parts,{exact:false})).toBeVisible()
        await button(from,'下一张').click()
      } while(parts<6)
      expect(parts).toBeGreaterThan(1)
      await expect(into.getByRole('dialog').locator('code')).toHaveText(keys[0])
      await expect(into.getByRole('main').getByText('山谷的天气')).toHaveCount(0)
      await button(into,'保存并查看').click()
      await expect(into.getByRole('heading',{name:'山谷的天气'})).toBeVisible()
      await button(from,'关闭').click()
      await into.reload()
      await expect(into.getByText('晴。'.repeat(110))).toBeVisible()
      expect(new URL(into.url()).hash).toBe(new URL(from.url()).hash)
    }
    expect(host.unexpected).toEqual([])
  } finally {
    await Promise.all(pages.map(page=>page.context().close()))
    await host.dispose()
  }
})
