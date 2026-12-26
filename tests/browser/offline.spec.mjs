import { test, expect, button, publish, waitCount, menu, connected } from './fixture.mjs'

test('a local node still works when the device reports no internet', async ({node,page})=>{
  const origin=await node()
  await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>false}))
  await page.goto(origin)
  await connected(page)
  await publish(page,'本地交流','电脑与手机只连接同一个热点。')
  await waitCount(origin,1)
  await expect(page.locator('.pending')).toHaveCount(0)
  await page.reload()
  await connected(page)
  await expect(page.getByText('电脑与手机只连接同一个热点。')).toBeVisible()
})

test('installed shell survives offline reload and delivers a queued post exactly once', async ({node,page,context,browser,browserName}) => {
  const origin = await node()
  await page.setViewportSize({width: 390, height: 844})
  await page.goto(origin)
  await menu(page,'关于 Emberbyte')
  await expect(page.getByText('已可离线打开')).toBeVisible()
  await button(page,'关闭').click()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  const cache = await page.evaluate(async () => {
    const keys = await caches.keys()
    const requests = await (await caches.open(keys.find(k=>k.startsWith('emberbyte-shell-')))).keys()
    return requests.map(r => new URL(r.url).pathname)
  })
  expect(cache).toContain('/index.html')
  expect(cache).toContain('/app.webmanifest')
  expect(cache.some(p => p.startsWith('/api/'))).toBe(false)
  const manifest = await (await fetch(origin+'/app.webmanifest')).json()
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.map(icon => icon.sizes)).toEqual(expect.arrayContaining(['192x192','512x512']))
  for (const icon of manifest.icons) {
    const size = await page.evaluate(async src => {
      const img = new Image()
      img.src = src
      await img.decode()
      return img.naturalWidth+'x'+img.naturalHeight
    }, icon.src)
    expect(size).toBe(icon.sizes)
  }
  await menu(page,'我的身份')
  const key = await page.getByRole('dialog').locator('code').textContent()
  await button(page,'关闭').click()
  // WebKit's emulated offline switch can abort navigation before the service
  // worker sees it. Test an actual outage there. Keep Chromium's network test.
  const restart = browserName==='webkit' ? await node.disconnect(origin) : undefined
  if (!restart) await context.setOffline(true)
  await page.reload()
  await expect(page.getByText(/离线 · /)).toBeVisible()
  await publish(page,'没有网络时写下的帖子','本机保留，联网后再传。',true)
  const shared = page.url()
  await page.reload()
  await expect(page.getByText('本机保留，联网后再传。')).toBeVisible()
  await expect(page.getByText(/1 条记录已存本机/)).toBeVisible()
  await menu(page,'我的身份')
  await expect(page.getByRole('dialog').locator('code')).toHaveText(key)
  await button(page,'关闭').click()
  if (restart) {
    await restart()
    await waitCount(origin,0)
    await page.reload()
  } else {
    await waitCount(origin,0)
    await context.setOffline(false)
  }
  await waitCount(origin,1)
  await expect(page.locator('.pending')).toHaveCount(0)
  const other = await browser.newPage()
  try {
    await other.goto(shared)
    await expect(other.getByText('本机保留，联网后再传。')).toBeVisible()
    await other.reload()
    await waitCount(origin,1)
  } finally { await other.close() }
})

test('pausing sync persists across tabs and keeps new content local until resumed', async ({node,page,context}) => {
  const origin = await node()
  await page.goto(origin)
  await connected(page)
  await menu(page,'节点与同步')
  await button(page,'暂停同步').click()
  await button(page,'关闭').click()
  await publish(page,'暂时保留在这里','暂停后不自动发出。',true)
  const other = await context.newPage()
  await other.goto(origin)
  await expect(other.getByText('暂时保留在这里')).toBeVisible()
  await expect(other.getByText(/已暂停 · /)).toBeVisible()
  await waitCount(origin,0)
  await menu(other,'节点与同步')
  await button(other,'恢复同步').click()
  await waitCount(origin,1)
  await expect(page.locator('.pending')).toHaveCount(0)
})
