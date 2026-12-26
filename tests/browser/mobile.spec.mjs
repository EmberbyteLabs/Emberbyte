import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test, expect, button, menu, publish } from './fixture.mjs'
import { identity } from './static-site.mjs'

// Run the actual in-package HTML. Only its operating-system radio boundary is virtual.
// No web server, WebSocket, hardware identity or test submission leaves this test.
test('Apple and Android bridge contracts share a verified offline post after a single opt-in',async({browser})=>{
  execFileSync(process.execPath,['scripts/build-mobile.mjs','--offline'])
  const html=readFileSync('build/mobile-offline/index.html','utf8')
  const url='https://app.emberbyte.invalid/Emberbyte/'
  const pages=[],out=[[],[]],errors=[]
  const event=(page,run,type,data='')=>page.evaluate(detail=>{
    window.dispatchEvent(new CustomEvent('emberbyte-radio',{detail}))
  },{run,type,data})
  try {
    for(const i of [0,1]) {
      const context=await browser.newContext({viewport:{width:375,height:768},hasTouch:true})
      const p=await context.newPage()
      pages.push(p)
      p.on('pageerror',e=>errors.push(e.message))
      p.on('console',line=>{if(line.type()==='error') errors.push(line.text().slice(0,180))})
      p.on('websocket',ws=>errors.push(ws.url()))
      await p.route('**/*',r=>{
        if(r.request().url()===url) return r.fulfill({status:200,body:html,contentType:'text/html;charset=UTF-8'})
        errors.push(r.request().url())
        return r.abort()
      })
      await p.exposeFunction('outbound',raw=>out[i].push(JSON.parse(raw)))
      await p.addInitScript(apple=>{
        const port={postMessage:text=>void window.outbound(text)}
        if (apple) Object.defineProperty(window,'webkit',{value:{messageHandlers:{emberbyte:port}}})
        else window.EmberbyteAndroid=port
      },i===0)
      await p.goto(url)
      expect(errors).toEqual([])
      await expect(button(p,'离线就绪')).toBeVisible()
      await expect(button(p,'发布帖子')).toBeEnabled()
      await menu(p,'关于 Emberbyte')
      const about=p.getByRole('dialog')
      await about.getByText('许可证与第三方声明',{exact:true}).click()
      await expect(about.locator('pre')).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE')
      await expect(about.locator('pre')).toContainText('@noble/curves')
      await expect(about.getByRole('link',{name:/查看应用和协议源码/})).toHaveAttribute('href',/EmberbyteLabs\/Emberbyte\/tree\/v[\d.]+$/)
      expect(await about.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false)
      await button(p,'关闭').click()
      expect(out[i]).toHaveLength(0)
      p.once('dialog',dialog=>dialog.accept())
      await button(p,'刷新帖子').click()
      await expect.poll(()=>out[i].some(msg=>['scan','advertise'].includes(msg.cmd))).toBeTruthy()
    }
    const run=out.map(items=>items.at(-1).run)
    for(const i of [0,1]) {
      await event(pages[i],'stale','open','20')
      await event(pages[i],run[i],'open',i?'180':'20')
    }
    async function drain() {
      for (let k=0;k<2000;k++) {
        let n=0
        for (const i of [0,1]) {
          const packet=out[i].shift()
          if(!packet)continue
          n++
          if(packet.cmd!=='write')continue
          expect(packet.run).toBe(run[i])
          await event(pages[1-i],run[1-i],'packet',packet.data)
          await event(pages[i],run[i],'sent')
        }
        if (!n) {
          await new Promise(resolve=>setTimeout(resolve,70))
          if (!out[0].length && !out[1].length) return
        }
      }
      throw new Error('Non-terminating transfer')
    }
    await drain()
    const [a,b]=pages
    const author=await identity(a)
    await publish(a,'应用内的帖子','不访问任何网页主机',true)
    await drain()
    await expect(b.getByText('应用内的帖子')).toBeVisible()
    await b.getByText('应用内的帖子').click()
    await b.getByLabel('回复内容').fill('来自另一台手机')
    await button(b,'保存待同步').click()
    await drain()
    await expect(a.getByText('来自另一台手机')).toBeVisible()
    for (const p of [a,b]) {
      await expect(button(p,'附近设备')).toHaveText('附近已连接 · 1')
      await expect(p.getByText(/等待同步|待确认/)).toHaveCount(0)
      await expect(p.locator('.pending')).toHaveCount(0)
    }
    await menu(a,'节点与同步')
    await a.getByRole('switch',{name:'附近自动同步'}).click()
    await expect.poll(()=>out[0].some(item=>item.cmd==='stop')).toBeTruthy()
    await button(a,'关闭').click()
    await a.reload()
    expect(await identity(a)).toBe(author)
    await expect(a.getByText('来自另一台手机')).toBeVisible()
    // A system refusal ends discovery until an explicit user retry, even after restart.
    await event(b,run[1],'denied')
    await expect.poll(()=>out[1].some(item=>item.cmd==='stop')).toBeTruthy()
    out[1].length=0
    await button(b,'返回').click()
    await b.reload()
    await expect(button(b,'离线就绪')).toBeVisible()
    await button(b,'刷新帖子').click()
    await expect(b.getByText('蓝牙权限已关闭，可在设置中开启')).toBeVisible()
    expect(out[1]).toHaveLength(0)
    await menu(b,'节点与同步')
    await expect(b.getByRole('switch',{name:'附近自动同步'})).toHaveAttribute('aria-checked','false')
    b.once('dialog',dialog=>dialog.accept())
    await button(b,'重试蓝牙').click()
    await expect.poll(()=>out[1].some(msg=>['scan','advertise'].includes(msg.cmd))).toBeTruthy()
    expect(errors).toEqual([])
  } finally {await Promise.all(pages.map(p=>p.context().close()))}
})
