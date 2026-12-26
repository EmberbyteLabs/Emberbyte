import {test,expect,button,publish,waitCount} from './fixture.mjs'

test('a repeated reply stays in the editor instead of spamming the board',async ({node,page})=>{
  const origin = await node()
  await page.goto(origin)
  await expect(page.getByText('已连接',{exact:true})).toBeVisible()
  await publish(page,'问题','周末在哪儿集合？')
  await page.getByLabel('回复内容').fill('门口见')
  await button(page,'发送回复').click()
  await waitCount(origin,2)
  await page.getByLabel('回复内容').fill('门 口 见')
  await button(page,'发送回复').click()
  await expect(page.getByRole('alert')).toContainText('重复')
  await expect(page.getByLabel('回复内容')).toHaveValue('门 口 见')
  await waitCount(origin,2)
})
