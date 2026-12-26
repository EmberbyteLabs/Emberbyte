import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { version } from './archive.mjs'
import { runtimeArchive } from './runtime.mjs'

const name = 'Emberbyte-' + version
const data = runtimeArchive()
const sha256 = createHash('sha256').update(data).digest('hex')
mkdirSync('release', {recursive:true})
writeFileSync('release/' + name + '.zip', data)
writeFileSync('release/' + name + '.zip.sha256', sha256 + '  ' + name + '.zip\n')
console.log('release/' + name + '.zip', data.byteLength, 'bytes')
console.log('SHA-256', sha256)
