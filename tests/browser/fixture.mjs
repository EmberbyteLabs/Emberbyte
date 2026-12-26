import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base, expect } from '@playwright/test'

export { expect }

async function start(data, peers = [], extra = {}) {
  const child = spawn(process.execPath, ['--experimental-sqlite', 'build/node/launcher.js','--desktop'], {
    env: {
      PORT: '0', EMBER_HOST: '127.0.0.1', EMBER_DATA: data,
      EMBER_NETWORK: 'local', EMBER_PEERS: peers.join(','), EMBER_SYNC_MS: '1000', ...extra
    },
    stdio: ['ignore', 'pipe', 'inherit']
  })
  const closed = new Promise(resolve => child.once('exit', resolve))
  const stop = async () => { child.kill('SIGTERM'); await closed }
  const origin = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', () => reject(new Error('Node failed to start')))
    child.stdout.on('data', chunk => {
      const match = chunk.toString().match(/https?:\/\/127\.0\.0\.1:\d+/)
      if (match) resolve(match[0])
    })
  })
  return { origin, stop }
}

export const test = base.extend({
  node: async ({}, use) => {
    const directory = await mkdtemp(join(tmpdir(), 'emberbyte-browser-'))
    const children = []
    try {
      const launch = async (peers = [], extra = {}) => {
        const path = join(directory, String(children.length))
        const child = await start(path, peers, extra)
        children.push({...child, path, peers, extra})
        return child.origin
      }
      launch.disconnect = async origin => {
        const child = children.find(c => c.origin === origin)
        await child.stop()
        return async () => {
          const restarted = await start(child.path, child.peers, {...child.extra, PORT: new URL(origin).port})
          children.push({...child, ...restarted})
        }
      }
      await use(launch)
    } finally {
      await Promise.all(children.map(child => child.stop()))
      await rm(directory, {recursive: true, force: true})
    }
  },
  checkErrors: [async ({ context }, use) => {
    const errors = []
    context.on('page', page => {
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', line => {
        if (line.type() === 'error' && !line.text().startsWith('Failed to load resource')) errors.push(line.text())
      })
    })
    await use()
    expect(errors).toEqual([])
  }, { auto: true }]
})

export function button(page, name) {
  return page.getByRole('button', {name, exact: true})
}
export async function menu(page, name) {
  await button(page,'菜单').click()
  await button(page.getByRole('dialog'),name).click()
}
export async function connected(page) {
  await expect(button(page,'菜单')).toHaveAttribute('title',/已连接$/)
}
export async function publish(page, title, body, offline = false) {
  await button(page, '发布帖子').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('标题').fill(title)
  await dialog.getByLabel('正文').fill(body)
  await button(dialog, offline ? '保存待同步' : '发布').click()
  await expect(page.getByRole('heading', {name:title, exact:true})).toBeVisible()
}
export async function waitCount(origin, count) {
  await expect.poll(async () => (await (await fetch(origin+'/api/v1/info')).json()).count).toBe(count)
}
