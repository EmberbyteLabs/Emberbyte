import { test, expect, button, publish, waitCount } from './fixture.mjs'

async function openPair(page) {
  await button(page,'节点').click()
  const dialog = page.getByRole('dialog')
  await button(dialog,'附近直连').click()
  await expect(dialog.getByRole('heading',{name:'附近直连'})).toBeVisible()
  return dialog
}

async function scan(from, into) {
  const png = await from.locator('.qr svg').screenshot({timeout:8000})
  await into.locator('input[type=file]:not([capture])').setInputFiles({
    name:'pair.png',mimeType:'image/png',buffer:png
  })
  await expect(into.getByLabel('对方的配对文本')).toHaveValue(/^EMBERBYTE-PAIR-1 /)
}

test('two offline browsers scan each other’s QR codes and transfer signed records directly', async ({node,page,context}) => {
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
  for (const panel of [offer,response]) {
    await expect(panel.getByText(/已发送 1 条，本机新增 1 条/)).toBeVisible({timeout:13000})
    await button(panel, '完成').click()
  }
  for (const p of [page,b]) {
    await button(p,'广场').click()
    await p.reload()
    await expect(p.getByText('来自第一台设备')).toBeVisible()
    await expect(p.getByText('来自第二台设备')).toBeVisible()
  }
  await startA()
  await startB()
  for (const p of [page,b]) {
    await button(p, '节点').click()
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
