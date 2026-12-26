import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { archive, sources, version } from './archive.mjs'

const name = 'Emberbyte-' + version
const runtime = sources.filter(file => /^(node|shared)\/.*\.ts$/.test(file))
  .map(file => 'build/' + file.replace(/\.ts$/, '.js'))
const assets = readdirSync('dist/assets').filter(file => /^[\w.-]+\.(png|svg|css|js)$/.test(file))
  .map(file => 'dist/assets/' + file)
const built = ['index.html','sw.js','app.webmanifest','apple-touch-icon.png','icon-192.png',
  'icon-512.png','maskable-512.png','THIRD_PARTY.md','license.txt','emberbyte-source.zip']
  .map(file => 'dist/' + file)
const data = archive(name, [...sources, ...runtime, ...assets, ...built])
const sha256 = createHash('sha256').update(data).digest('hex')
mkdirSync('release', {recursive:true})
writeFileSync('release/' + name + '.zip', data)
writeFileSync('release/' + name + '.zip.sha256', sha256 + '  ' + name + '.zip\n')
console.log('release/' + name + '.zip', data.byteLength, 'bytes')
console.log('SHA-256', sha256)
