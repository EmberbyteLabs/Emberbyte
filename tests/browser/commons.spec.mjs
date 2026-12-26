import { test, expect, button, publish, connected, waitCount, menu } from './fixture.mjs'
import { relay } from '../relay.mjs'

test('two fresh installations meet through public relays, even across outages and late joins', async ({node,page,context}) => {
  const primary = await relay()
  const secondary = await relay()
  const settings = {EMBER_NETWORK:'public',EMBER_RELAYS:primary.url+','+secondary.url}
  const info = async origin=>await (await fetch(origin+'/api/v1/info')).json()
  let failed = false
  try {
    const a = await node([],settings)
    await expect.poll(async()=> (await info(a)).relays.online).toBe(2)
    await page.setViewportSize({width:390,height:844})
    await page.goto(a)
    await connected(page)
    await expect(button(page,'公共广场 · 已连接')).toBeVisible()
    await publish(page,'街角的书店','星期天一起读书。')
    const hash = new URL(page.url()).hash
    await expect.poll(()=>primary.archive.size).toBe(1)
    await expect.poll(()=>secondary.archive.size).toBe(1)
    expect([...primary.archive.keys()]).toEqual([...secondary.archive.keys()])
    const restart = await node.disconnect(a)
    await primary.stop()
    failed = true

    const b = await node([],settings)
    await waitCount(b,1)
    const reader = await context.newPage()
    await reader.goto(b+'/'+hash)
    await connected(reader)
    await expect(reader.getByText('星期天一起读书。')).toBeVisible()
    await reader.getByLabel('回复内容').fill('我会带两本书。')
    await button(reader,'发送回复').click()
    await expect.poll(()=>secondary.archive.size).toBe(2)
    await restart()
    await waitCount(a,2)
    await page.reload()
    await expect(page.getByText('我会带两本书。')).toBeVisible()
    const [first,second] = await Promise.all([info(a),info(b)])
    expect(first.nodeId).not.toEqual(second.nodeId)
    expect(first.forum).toBe('emberbyte-main-v1')
    expect(second.forum).toBe(first.forum)
    expect(first.peers.configured).toBe(0)
    expect(second.relays).toMatchObject({online:1,configured:2,pending:0})
    await menu(page,'节点与同步')
    await expect(page.getByText(/在线中继 1 \/ 2/)).toBeVisible()
    expect(secondary.received).toHaveLength(2)
  } finally {
    if (!failed) await primary.stop()
    await secondary.stop()
  }
})

test('an unreachable relay never looks like a fresh independent public forum',async({node,page})=>{
  const endpoint = await relay()
  await endpoint.stop()
  const origin = await node([],{EMBER_NETWORK:'public',EMBER_RELAYS:endpoint.url})
  await page.goto(origin)
  await expect(button(page,'公共广场 · 中继未连接，正在重试')).toBeVisible()
  await publish(page,'断网待传','本机保留。')
  await waitCount(origin,1)
  await menu(page,'节点与同步')
  await expect(page.getByText(/待中继确认 1/)).toBeVisible()
})
