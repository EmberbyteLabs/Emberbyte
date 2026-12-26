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
