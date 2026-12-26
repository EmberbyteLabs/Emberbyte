import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { archive, sources, version } from './archive.mjs'

const bytes = archive('Emberbyte-' + version, sources)
writeFileSync('dist/emberbyte-source.zip', bytes)
copyFileSync('LICENSE','dist/license.txt')
const sockets = JSON.parse(readFileSync('node_modules/ws/package.json','utf8'))
appendFileSync('dist/THIRD_PARTY.md', '\n## ws - '+sockets.version+' (MIT)\n\n'+readFileSync('node_modules/ws/LICENSE','utf8'))
console.log('Source download', sources.length, 'files')
