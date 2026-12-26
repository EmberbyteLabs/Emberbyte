import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { archive, sources, version } from './archive.mjs'

const bytes = archive('Emberbyte-' + version, sources)
writeFileSync('dist/emberbyte-source.zip', bytes)
copyFileSync('LICENSE','dist/license.txt')
for (const name of ['openapi.json','event.schema.json']) {
  copyFileSync('protocol/'+name,'dist/'+name)
}
for (const name of ['ws','fflate']) {
  const {version} = JSON.parse(readFileSync('node_modules/'+name+'/package.json','utf8'))
  appendFileSync('dist/THIRD_PARTY.md','\n## '+name+' - '+version+' (MIT)\n\n'+readFileSync('node_modules/'+name+'/LICENSE','utf8'))
}
console.log('Source download', sources.length, 'files')
