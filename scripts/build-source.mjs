import { copyFileSync, writeFileSync } from 'node:fs'
import { archive, sources, version } from './archive.mjs'

const bytes = archive('Emberbyte-' + version, sources)
writeFileSync('dist/emberbyte-source.zip', bytes)
copyFileSync('LICENSE','dist/license.txt')
console.log('Source download', sources.length, 'files')
