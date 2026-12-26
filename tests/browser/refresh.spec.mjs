import { test, expect, button, menu, connected } from './fixture.mjs'
import { site } from './static-site.mjs'
import { relay } from '../relay.mjs'
import { recordKind,wrap } from '../../build/shared/envelope.js'
import { sign,newIdentity } from '../../build/shared/events.js'
import { PUBLIC } from '../../build/shared/forum.js'

test('pulling the feed and tapping refresh both retrieve missed live events without duplicating them',async({page})=>{
  const network=await relay()
  const host=await site([network.url])
  const key=await newIdentity()
  async function missing(title) {
    const entry=await sign(key,'A',{kind:'post',topic:'help',title,body:'during a silent gap'},Date.now(),PUBLIC)
    const envelope=wrap(recordKind,JSON.stringify(entry))
    // Silent insertion: a connected socket receives nothing until the feed requests data.
    network.archive.set(envelope.id,envelope)
    await expect(page.getByText(title)).toHaveCount(0)
  }
  async function pull(distance) {
    await page.evaluate(d=>{
      for (const type of ['touchstart','touchmove','touchend']) {
        const event=new Event(type,{bubbles:true,cancelable:true})
        Object.defineProperty(event,'touches',{value:type==='touchend'?[]:[{clientY:type==='touchstart'?15:15+d,clientX:100}]})
        document.dispatchEvent(event)
      }
    },distance)
  }
  try {
    await page.setViewportSize({width:320,height:640})
    await page.goto(host.base)
    await connected(page)
    await expect(button(page,'离线就绪')).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
    await host.stop()
    await missing('missed by the live subscription')
    await pull(25)
    await expect(page.getByText('missed by the live subscription')).toHaveCount(0)
    await pull(100)
    await expect(page.getByText('missed by the live subscription')).toHaveCount(1)
    await expect(button(page,'刷新帖子')).toBeEnabled()
    await missing('second silent event')
    await button(page,'刷新帖子').click()
    await expect(page.getByText('second silent event')).toHaveCount(1)
    await expect(page.getByText('missed by the live subscription')).toHaveCount(1)
    await expect(button(page,'刷新帖子')).toBeEnabled()
    await menu(page,'节点与同步')
    await button(page,'暂停同步').click()
    await button(page,'关闭').click()
    await expect.poll(()=>network.clients.size).toBe(0)
    const count=network.queries.length
    await button(page,'刷新帖子').click()
    await expect(page.getByText('已暂停联网同步')).toBeVisible()
    expect(network.queries.length).toBe(count)
    expect(network.received).toHaveLength(0)
  } finally {await host.dispose();await network.stop()}
})

test('offline scrolling loads more posts and returns to the same thread from detail',async({page})=>{
  const network=await relay()
  const host=await site([network.url])
  try {
    const now=Date.now()-5000
    for(let i=0;i<28;i++) {
      const entry=await sign(await newIdentity(),'读者'+i,{kind:'post',topic:'ideas',title:'讨论 '+i,
        body:'一段本机已经收到的内容。'},now-i*2000,PUBLIC)
      const envelope=wrap(recordKind,JSON.stringify(entry))
      network.archive.set(envelope.id,envelope)
    }
    await page.setViewportSize({width:375,height:720})
    await page.goto(host.base)
    await connected(page)
    await expect(button(page,'离线就绪')).toBeVisible()
    await menu(page,'节点与同步')
    await expect(page.getByText(/本机记录 28/)).toBeVisible()
    await button(page,'关闭').click()
    await host.stop()
    network.setAvailable(false)
    await page.reload()
    await expect(page.getByText(/离线 · /)).toBeVisible()
    await expect(page.locator('.post-link')).toHaveCount(20)
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
    await expect(page.locator('.post-link')).toHaveCount(28)
    const post=page.getByRole('heading',{name:'讨论 23',exact:true})
    await post.evaluate(el=>el.scrollIntoView({block:'center'}))
    const y=await post.evaluate(el=>el.getBoundingClientRect().top)
    await post.click()
    await expect(page.locator('article.detail h1')).toHaveText('讨论 23')
    await button(page,'返回').click()
    await expect(post).toBeInViewport()
    await expect.poll(()=>post.evaluate(el=>el.getBoundingClientRect().top).then(top=>Math.abs(top-y))).toBeLessThan(3)
    await post.click()
    await expect(page.locator('article.detail h1')).toHaveText('讨论 23')
    await page.goBack()
    await expect(post).toBeInViewport()
    await expect(page.locator('.post-link')).toHaveCount(28)
    expect(network.received).toHaveLength(0)
  } finally {await host.dispose();await network.stop()}
})
