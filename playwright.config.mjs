import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 8000 },
  use: { browserName: 'chromium', locale: 'zh-CN', screenshot: 'only-on-failure' }
})
