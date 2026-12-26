import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  // The node only serves same-origin assets. Keep the CSP free of inline data.
  build: { assetsInlineLimit: 0, license: { fileName: 'THIRD_PARTY.md' } },
})
