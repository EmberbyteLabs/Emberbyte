import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { sep } from 'node:path'
import { zipSync } from 'fflate'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+([.-][a-zA-Z0-9]+)*$/.test(version)) throw new Error('Invalid version')
const name = 'Emberbyte-' + version
const archive = {}
const paths = execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(Boolean)
const include = path => {
  if (!lstatSync(path).isFile() || path.startsWith('/') || path.includes('..')) throw new Error('Invalid package file')
  const exec = path === 'Start.command'
  archive[name + '/' + path] = [readFileSync(path), {
    level: 9, os: 3, attrs: (exec ? 0o100755 : 0o100644) * 65536, mtime: new Date(2000,0,1)
  }]
}

// Package only tracked sources and the corresponding compiled app. Never walk the node data directory.
for (const file of paths) {
  if (/^(?:assets|docs|node|public|scripts|shared|tests|web)\/.+\.(?:png|svg|ts|tsx|html|webmanifest|md|css|js|mjs)$/.test(file) ||
      /^(?:LICENSE(?:\.md)?|README(?:\.en)?\.md|Start\.(?:command|cmd)|index\.html|package(?:-lock)?\.json|(?:playwright|vite)\.config\.mjs|tsconfig\.(?:node|web)\.json|\.gitignore)$/.test(file)) {
    include(file)
  }
  if (/^(node|shared)\/.*\.ts$/.test(file)) include('build/' + file.replace(/\.ts$/,'.js'))
}
for (const path of readdirSync('dist', {recursive:true}).sort()) {
  const file = path.split(sep).join('/')
  if (/^(?:assets\/[\w.-]+\.(?:png|svg|css|js)|sw\.js|index\.html|app\.webmanifest|(?:apple-touch-icon|icon-192|icon-512|maskable-512)\.png|THIRD_PARTY\.md)$/.test(file)) {
    include('dist/' + file)
  }
}
for (const path of ['package.json','build/node/main.js','dist/index.html','dist/sw.js','dist/THIRD_PARTY.md','Start.command','Start.cmd']) {
  if (!archive[name + '/' + path]) throw new Error('Missing package input: ' + path)
}
const data = zipSync(archive)
const sha256 = createHash('sha256').update(data).digest('hex')
mkdirSync('release', {recursive:true})
writeFileSync('release/' + name + '.zip', data)
writeFileSync('release/' + name + '.zip.sha256', sha256 + '  ' + name + '.zip\n')
console.log('release/' + name + '.zip', data.byteLength, 'bytes')
console.log('SHA-256', sha256)
