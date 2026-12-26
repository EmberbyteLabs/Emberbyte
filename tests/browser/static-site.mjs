import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appFiles } from '../../build/node/static.js'
import { buildDevice } from '../../scripts/build-device.mjs'
import { expect, button, menu } from './fixture.mjs'

export async function site(endpoints,nearbyOnly=false) {
  const folder = await mkdtemp(join(tmpdir(),'emberbyte-pwa-'))
  await buildDevice(folder,endpoints,nearbyOnly)
  const send = appFiles(folder)
  const unexpected = []
  const server = createServer((req,res)=>{
    const path = new URL(req.url,'http://localhost').pathname
    if (!path.startsWith('/Emberbyte/') || path.includes('/api/') || req.method!=='GET') {
      unexpected.push(req.url)
      res.writeHead(404)
      res.end()
      return
    }
    send(path.slice('/Emberbyte'.length),res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base = 'http://127.0.0.1:'+server.address().port+'/Emberbyte/'
  async function stop() {
    if (!server.listening) return
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
  }
  return {folder,base,unexpected,stop,dispose:async()=>{await stop();await rm(folder,{recursive:true,force:true})}}
}

export async function identity(page) {
  await menu(page,'我的身份')
  const code = page.getByRole('dialog').locator('code')
  await expect(code).toHaveText(/^[\w-]{43}$/)
  const key = await code.textContent()
  await button(page,'关闭').click()
  return key
}

export async function qrPhoto(from) {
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
  return png
}
