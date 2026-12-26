import { readFileSync, lstatSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { releaseKind, wrap } from '../build/shared/envelope.js'
import { project, packageName, lifetime, inspectRelease } from '../build/shared/release.js'
const { version } = JSON.parse(readFileSync('package.json','utf8'))

const [action,argument] = process.argv.slice(2)
const file = 'release/'+packageName(version)
const manifest = file.replace(/\.zip$/,'.json')
const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
const bytes = lstatSync(file).size
if (action==='sign' && argument) {
  const stat = lstatSync(argument)
  if (!stat.isFile() || stat.size!==32 || (process.platform!=='win32' && (stat.mode & 0o077))) {
    throw new Error('Expected an owner-only release key file')
  }
  const issued = Math.floor(Date.now()/1000)
  const expires = issued+lifetime
  const content = JSON.stringify({project,version,bytes,sha256,expires})
  const secret = readFileSync(argument)
  const signed = wrap(releaseKind,content,secret,issued)
  secret.fill(0)
  if (!inspectRelease(signed)) throw new Error('Not signed by the pinned publisher or invalid manifest')
  writeFileSync(manifest,JSON.stringify(signed)+'\n',{flag:'wx',mode:0o644,flush:true})
} else if (!['verify','announce','check'].includes(action)) throw new Error('Use sign <key-file>, verify, check or announce <id>')
const release = inspectRelease(JSON.parse(readFileSync(manifest,'utf8')))
if (!release || release.version!==version || release.sha256!==sha256 || release.bytes!==bytes) {
  throw new Error('Release signature, version, length or SHA-256 mismatch')
}
console.log('Verified',file,sha256,release.proof.id)
if (action==='announce' || action==='check') {
  if (action==='announce' && argument!==release.proof.id) throw new Error('Supply the exact verified announcement ID')
  const { defaults } = await import('../build/node/relays.js')
  const { announce } = await import('./announce.mjs')
  const results = await Promise.all(defaults.map(async url=>{
    const result = await announce(url,release.proof,action==='announce')
    console.log(url,result)
    return result
  }))
  if (!results.includes('verified')) process.exitCode=1
}
