import { createServer } from 'node:net'
import { once } from 'node:events'
import { test, expect, button, menu, connected } from './fixture.mjs'
import { relay } from '../relay.mjs'

test('only a loopback owner can opt in, cancel or later disable automatic updates',async({page,node})=>{
  const remote=await relay()
  const socket=createServer()
  socket.listen(0,'127.0.0.1')
  await once(socket,'listening')
  const port=socket.address().port
  await new Promise(resolve=>socket.close(resolve))
  try {
    const origin=await node([],{EMBER_NETWORK:'public',EMBER_RELAYS:remote.url,PORT:String(port)})
    const state=async()=>await (await fetch(origin+'/api/v1/info')).json()
    const initial=await state()
    expect(initial.updates.enabled).toBe(false)
    expect((await fetch(origin+'/api/v1/updates/enable',{method:'POST'})).status).toBe(403)
    const forwarded={Origin:origin,'X-Emberbyte-Share':initial.shareKey,'X-Forwarded-For':'127.0.0.1'}
    expect((await fetch(origin+'/api/v1/updates/enable',{method:'POST',headers:forwarded})).status).toBe(403)
    const visitor=await (await fetch(origin+'/api/v1/info',{headers:forwarded})).json()
    expect(visitor.updates).toBeUndefined()
    expect(visitor.shareKey).toBeUndefined()

    await page.setViewportSize({width:320,height:640})
    await page.goto(origin)
    await connected(page)
    await menu(page,'关于 Emberbyte')
    const toggle=page.getByRole('switch',{name:'节点自动升级'})
    const knobOffset = ()=>toggle.evaluate(el=>{
      const track=el.getBoundingClientRect()
      const knob=el.querySelector('span').getBoundingClientRect()
      return Math.round((knob.left+knob.right-track.left-track.right)/2)
    })
    await expect(toggle).not.toBeChecked()
    expect(await knobOffset()).toBeLessThan(-6)
    page.once('dialog',dialog=>dialog.dismiss())
    await toggle.click()
    expect((await state()).updates.enabled).toBe(false)
    page.once('dialog',dialog=>dialog.accept())
    await toggle.click()
    await expect(toggle).toBeChecked()
    expect(await knobOffset()).toBeGreaterThan(6)
    expect((await state()).updates.enabled).toBe(true)
    await button(page,'关闭').click()
    await menu(page,'关于 Emberbyte')
    await expect(toggle).toBeChecked()
    await button(page,'关闭').click()
    const restart=await node.disconnect(origin)
    await restart()
    await page.reload()
    await connected(page)
    await menu(page,'关于 Emberbyte')
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    expect((await state()).updates.enabled).toBe(false)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
  } finally { await remote.stop() }
})
