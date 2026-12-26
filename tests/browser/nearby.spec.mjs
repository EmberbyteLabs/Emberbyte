import { readFile } from 'node:fs/promises'
import { test, expect, button, publish, waitCount, menu } from './fixture.mjs'

async function openPair(page) {
  await menu(page,'节点与同步')
  const dialog = page.getByRole('dialog')
  await button(dialog,'附近直连').click()
  await expect(dialog.getByRole('heading',{name:'附近直连'})).toBeVisible()
  return dialog
}

async function scan(from, into) {
  const svg = from.locator('.qr svg')
  await svg.waitFor()
  const page = svg.page()
  let png
  if (page.context().browser().browserType().name() === 'webkit') {
    // Playwright injects a style tag during WebKit screenshots, conflicting
    // with our CSP. Rasterize only the rendered SVG in a blank test tab.
    const preview = await page.context().newPage()
    try {
      const {markup,size,cells}=await svg.evaluate(el=>({
        markup:el.outerHTML, size:el.getBoundingClientRect().width, cells:el.viewBox.baseVal.width
      }))
      expect(size % cells).toBe(0)
      await preview.setContent(markup)
      png=await preview.locator('svg').screenshot({timeout:8000})
    } finally { await preview.close() }
  } else {
    png=await svg.screenshot({timeout:8000})
  }
  await into.locator('input[type=file]:not([capture])').setInputFiles({
    name:'pair.png',mimeType:'image/png',buffer:png
  })
  await expect(into.getByLabel('对方的配对文本')).toHaveValue(/^EMBERBYTE-PAIR-1 /)
}

async function selectedFile(page) {
  const save = page.waitForEvent('download')
  await button(page,'保存本次记录').click()
  const path = await (await save).path()
  await button(page,'关闭').click()
  return path
}

async function carryFile(page,path) {
  await menu(page,'节点与同步')
  page.once('dialog',prompt=>prompt.accept())
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(page.getByText(/新增 1 条/)).toBeVisible()
  await button(page,'关闭').click()
}

test('two offline browsers scan each other’s QR codes and exchange signed records', async ({node,page,context,browserName}) => {
  const sender = await node()
  const receiver = await node()
  const b = await context.newPage()
  for (const [p, origin] of [[page,sender],[b,receiver]]) {
    await p.setViewportSize({width:390,height:844})
    await p.goto(origin)
    await p.waitForFunction(()=> !!navigator.serviceWorker.controller)
    await expect(button(p,'发布帖子')).toBeEnabled()
  }
  const startA = await node.disconnect(sender)
  const startB = await node.disconnect(receiver)
  for (const p of [page,b]) {
    await p.reload()
    await expect(p.getByText(/离线 · /)).toBeVisible()
  }
  await publish(page,'来自第一台设备','好'.repeat(6000),true)
  await publish(b,'来自第二台设备','第二条记录也能回来。',true)
  const offer = await openPair(page)
  const response = await openPair(b)
  for (const panel of [offer,response]) {
    await expect(panel.getByRole('checkbox')).not.toBeChecked()
    await expect(panel.getByText(/将发送 0 条/)).toBeVisible()
    await panel.getByRole('checkbox').check()
    await expect(panel.getByText(/将发送 1 条/)).toBeVisible()
  }
  await button(offer,'出示邀请').click()
  await button(response,'接收邀请').click()
  await scan(offer,response)
  await button(response,'生成回执码').click()
  await button(offer,'读取回执').click()
  await scan(response,offer)
  await button(offer,'连接并交换').click()
  const success = /已发送 1 条，本机新增 1 条/
  // Chromium must complete the direct path. Some WebKit hosts cannot form
  // a local ICE route. Require a real two-way import if WebKit reports that.
  if (browserName==='webkit') {
    await expect(offer.getByText(success).or(button(offer,'保存本次记录'))).toBeVisible({timeout:30000})
  }
  if (browserName==='webkit' && await button(offer,'保存本次记录').isVisible()) {
    test.info().annotations.push({type:'transport',description:'WebKit used file recovery'})
    console.log('WebKit used file recovery after direct connection failure.')
    const fromA = await selectedFile(page)
    const fromB = await selectedFile(b)
    await carryFile(page,fromB)
    await carryFile(b,fromA)
  } else {
    for (const panel of [offer,response]) {
      await expect(panel.getByText(success)).toBeVisible({timeout:13000})
      await button(panel, '完成').click()
    }
  }
  for (const p of [page,b]) {
    await button(p,'Emberbyte').click()
    await p.reload()
    await expect(p.getByText('来自第一台设备')).toBeVisible()
    await expect(p.getByText('来自第二台设备')).toBeVisible()
  }
  await startA()
  await startB()
  for (const p of [page,b]) {
    await menu(p,'节点与同步')
    await button(p, '立即同步').click()
  }
  await waitCount(sender,2)
  await waitCount(receiver,2)
})

test('unrecognized invitations never create an exchange', async ({node,page}) => {
  const origin = await node()
  await page.setViewportSize({width:375,height:812})
  await page.goto(origin)
  await expect(button(page,'发布帖子')).toBeEnabled()
  const panel = await openPair(page)
  await button(panel,'接收邀请').click()
  await panel.getByLabel('对方的配对文本').fill('unrecognized')
  await button(panel,'生成回执码').click()
  await expect(panel.getByRole('alert')).toContainText('交换未完成')
  await button(panel,'重新开始').click()
  await expect(button(panel,'出示邀请')).toBeEnabled()
  await waitCount(origin,0)
})

test('a failed connection offers only the records selected for this exchange',async({node,page})=>{
  const origin=await node()
  await page.goto(origin)
  await expect(button(page,'菜单')).toHaveAttribute('title',/已连接$/)
  await publish(page,'可以传递','已发布的记录')
  await waitCount(origin,1)
  await expect(page.locator('.pending')).toHaveCount(0)
  await menu(page,'节点与同步')
  await button(page,'暂停同步').click()
  await button(page,'关闭').click()
  await publish(page,'未勾选的记录','不应写进导出的文件',true)
  const panel = await openPair(page)
  await expect(panel.getByText(/将发送 1 条/)).toBeVisible()
  await button(panel,'接收邀请').click()
  await panel.getByLabel('对方的配对文本').fill('invalid code')
  await button(panel,'生成回执码').click()
  await expect(panel.getByRole('alert')).toContainText('交换未完成')
  const data = JSON.parse(await readFile(await selectedFile(page),'utf8'))
  expect(data.format).toBe('emberbyte-public-v1')
  expect(data.events.map(record=>record.title)).toEqual(['可以传递'])
  await waitCount(origin,1)
})
