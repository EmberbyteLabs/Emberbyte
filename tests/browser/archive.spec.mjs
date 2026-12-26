import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../../build/node/store.js'
import { newIdentity, sign } from '../../build/shared/events.js'
import { PUBLIC } from '../../build/shared/forum.js'
import { relay } from '../relay.mjs'
import { test, expect, button, menu, connected, waitCount } from './fixture.mjs'

test('a loopback owner can view local-v1 posts without putting them into the public queue',async({page,node})=>{
  const folder=await mkdtemp(join(tmpdir(),'ember-archive-'))
  const socket=createServer()
  socket.listen(0,'127.0.0.1')
  await once(socket,'listening')
  const port=String(socket.address().port)
  await new Promise(resolve=>socket.close(resolve))
  const remote=await relay()
  const path=join(folder,'forum.sqlite')
  const store=new Store(path)
  const identity=await newIdentity()
  const draft={kind:'post',title:'局域网旧帖',body:'请只读预览',topic:'ideas'}
  const post=await sign(identity,'A',draft)
  const reply=await sign(identity,'A',{kind:'reply',target:post.id,body:'原回复'})
  await store.merge([post,reply])
  store.close()
  const old=await readFile(path)
  let origin
  try {
    origin=await node([],{EMBER_NETWORK:'public',EMBER_DATA:folder,EMBER_RELAYS:remote.url,PORT:port})
    await page.goto(origin)
    await connected(page)
    const endpoint=origin+'/api/v1/archive'
    const key=(await (await fetch(origin+'/api/v1/info')).json()).shareKey
    const headers={origin,'X-Emberbyte-Share':key}
    expect((await fetch(endpoint)).status).toBe(403)
    expect((await fetch(endpoint,{method:'POST'})).status).toBe(403)
    expect((await fetch(endpoint,{method:'POST',headers:{...headers,'x-forwarded-host':'remote'}})).status).toBe(403)
    expect((await fetch(endpoint+'?after=-2',{method:'POST',headers})).status).toBe(400)
    await menu(page,'本地旧帖')
    await button(page,'读取本机旧帖').click()
    await page.getByText(draft.title,{exact:true}).click()
    await expect(page.getByText(draft.body,{exact:true})).toBeVisible()
    await expect(page.getByText(/原回复/)).toBeVisible()
    await button(page,'关闭').click()
    await menu(page,'本地旧帖')
    const file=events=>page.locator('input[type=file]').setInputFiles({name:'backup.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({format:'emberbyte-public-v1',events}))})
    await file([{...post,title:'tampered'}])
    await expect(page.getByRole('alert')).toBeVisible()
    await file([post,await sign(identity,'A',draft,Date.now(),PUBLIC)])
    await expect(page.getByRole('alert')).toBeVisible()
    await file([post,reply])
    await expect(page.getByText(draft.title,{exact:true})).toBeVisible()
    await button(page,'关闭').click()
    await page.reload()
    await connected(page)
    await expect(page.getByText(draft.title,{exact:true})).toHaveCount(0)
    await waitCount(origin,0)
    expect(remote.received).toHaveLength(0)
    expect((await readFile(path)).equals(old)).toBeTruthy()
  } finally {
    if (origin) await node.disconnect(origin)
    await remote.stop()
    await rm(folder,{force:true,recursive:true})
  }
})
