import { readdirSync } from 'node:fs'
import { archive, sources, version } from './archive.mjs'

// Use the exact same allowlist and byte order for release builds and peer copies.
export function runtimeArchive() {
  const runtime = sources.filter(file => /^(node|shared)\/.*\.ts$/.test(file))
    .map(file => 'build/' + file.replace(/\.ts$/, '.js'))
  const assets = readdirSync('dist/assets').filter(file => /^[\w.-]+\.(png|svg|css|js)$/.test(file))
    .sort().map(file => 'dist/assets/' + file)
  const built = ['index.html','sw.js','app.webmanifest','apple-touch-icon.png','icon-192.png',
    'icon-512.png','maskable-512.png','THIRD_PARTY.md','license.txt','emberbyte-source.zip',
    'openapi.json','event.schema.json']
    .map(file => 'dist/' + file)
  return archive('Emberbyte-' + version, [...sources,...runtime,'build/scripts/runtime.mjs',...assets,...built])
}
