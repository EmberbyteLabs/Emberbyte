import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { appFiles } from '../../build/node/static.js'
import { test, expect, button } from './fixture.mjs'

test('an incomplete build leaves the working shell in place, then a complete update can activate', async ({page,context,browserName}) => {
  const assets = appFiles('dist')
  const worker = await readFile('dist/sw.js','utf8')
  let revision = 'current'
  const server = createServer((req,res) => {
    res.setHeader('Cache-Control','no-cache')
    if (req.url === '/api/v1/info') {
      res.setHeader('Content-Type','application/json')
      return res.end(JSON.stringify({version:1,nodeId:'0'.repeat(36),count:0,peers:{online:0,configured:0}}))
    }
    if (req.url === '/sw.js') {
      res.setHeader('Content-Type','text/javascript')
      return res.end(worker.replace('const cacheName = prefix + ', "const cacheName = prefix + '"+revision+"-' + "))
    }
    if (revision === 'incomplete' && req.url === '/icon-192.png') return res.end('partial asset')
    assets(req.url, res)
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  try {
    await page.goto('http://127.0.0.1:'+server.address().port)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    revision = 'incomplete'
    const status = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      const failed = new Promise(resolve => {
        registration.addEventListener('updatefound', () => {
          const next = registration.installing
          next.addEventListener('statechange', () => {
            if (['installed', 'redundant'].includes(next.state)) resolve(next.state)
          })
        }, {once:true})
      })
      await registration.update()
      return failed
    })
    expect(status).toBe('redundant')
    const port = server.address().port
    if (browserName==='webkit') {
      // Stop the server so cached navigation still reaches the service worker.
      server.closeAllConnections()
      await new Promise(resolve=>server.close(resolve))
    } else await context.setOffline(true)
    await page.reload()
    await expect(button(page,'发布帖子')).toBeEnabled()
    if (browserName==='webkit') await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
    else await context.setOffline(false)
    revision = 'complete'
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    const update = button(page,'新版本已就绪，点击更新')
    await expect(update).toBeVisible()
    page.once('dialog', dialog => dialog.accept())
    await Promise.all([page.waitForEvent('load'), update.click()])
    await expect(button(page,'发布帖子')).toBeEnabled()
    await expect(update).toHaveCount(0)
    const keys = await page.evaluate(() => caches.keys())
    expect(keys.filter(k => k.startsWith('emberbyte-shell-'))).toEqual([expect.stringMatching(/shell-complete-/)])
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})
