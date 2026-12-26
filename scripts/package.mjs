import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { version } from './archive.mjs'
import { runtimeArchive } from './runtime.mjs'

const name = 'Emberbyte-' + version
if (existsSync('release/' + name + '.json')) {
  throw new Error('A release proof already exists for this version. Use a new version before bundling.')
}
const data = runtimeArchive()
const sha256 = createHash('sha256').update(data).digest('hex')
mkdirSync('release', {recursive:true})
writeFileSync('release/' + name + '.zip', data)
writeFileSync('release/' + name + '.zip.sha256', sha256 + '  ' + name + '.zip\n')
console.log('release/' + name + '.zip', data.byteLength, 'bytes')
console.log('SHA-256', sha256)
