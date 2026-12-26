import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { test, expect, button } from './fixture.mjs'

test('the About panel offers this build’s source and license without including node state', async ({node,page}) => {
  const origin = await node()
  await page.goto(origin)
  await button(page,'关于 Emberbyte').click()
  const dialog = page.getByRole('dialog')
  const source = dialog.getByRole('link',{name:'下载此节点的源码（ZIP）'})
  const requested = page.waitForEvent('download')
  await source.click()
  const zip = unzipSync(readFileSync(await (await requested).path()))
  const {version} = JSON.parse(readFileSync('package.json','utf8'))
  const manifest = readFileSync('sources.txt','utf8').trim().split(/\r?\n/)
  expect(Object.keys(zip).length).toBe(manifest.length)
  for (const file of manifest) {
    const actual = zip['Emberbyte-'+version+'/'+file]
    expect(actual && Buffer.from(actual).equals(readFileSync(file)),file).toBe(true)
  }
  expect(Object.keys(zip).some(file=>/\/(\.git\/|\.emberbyte|\.env)|\.(key|pem|sqlite)/.test(file))).toBe(false)
  expect(await (await fetch(origin+'/license.txt')).text()).toContain('GNU AFFERO GENERAL PUBLIC LICENSE')
  expect(await (await fetch(origin+'/THIRD_PARTY.md')).text()).toContain('jsqr')
})
