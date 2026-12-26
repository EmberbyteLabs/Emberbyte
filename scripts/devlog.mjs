import { createPrivateKey, createPublicKey } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sign } from '../build/shared/events.js'
import { editor, inspectNote } from '../build/shared/journal.js'
import { PUBLIC } from '../build/shared/forum.js'

// Offline only. The owner previews a file before explicitly admitting it to the forum.
export async function signNote(text,key,expected=editor) {
  const privateKey=createPrivateKey({key,format:'der',type:'pkcs8'})
  const {crv,x:author}=createPublicKey(privateKey).export({format:'jwk'})
  if (crv!=='Ed25519' || author!==expected) throw new Error('Wrong development log key')
  const cryptoKey=await crypto.subtle.importKey('pkcs8',key,'Ed25519',false,['sign'])
  const [title,...lines]=text.replaceAll('\r\n','\n').split('\n')
  const record=await sign({author,privateKey:cryptoKey},'EmberbyteLabs',
    {kind:'post',topic:'tech',title:title.trim(),body:lines.join('\n').trim()},Date.now(),PUBLIC)
  if (!await inspectNote(record,expected)) throw new Error('Signature check failed')
  return {format:'emberbyte-public-v1',events:[record]}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [input,output,...extra]=process.argv.slice(2)
  if (!input || !output || extra.length || !output.endsWith('.json')) {
    throw new Error('Use node scripts/devlog.mjs draft.txt signed.json')
  }
  const file=join(homedir(),'.config','emberbyte','devlog-v1.key')
  const stat=lstatSync(file)
  if (!stat.isFile() || stat.size>256 || (process.platform!=='win32' && (stat.mode & 0o077))) {
    throw new Error('Expected owner-only development log key')
  }
  const text=readFileSync(input,'utf8')
  const bytes=readFileSync(file)
  try {
    const bundle=await signNote(text,bytes)
    writeFileSync(output,JSON.stringify(bundle)+'\n',{flag:'wx',mode:0o600,flush:true})
    console.log('Signed locally. Nothing published.',bundle.events[0].id)
  } finally { bytes.fill(0) }
}
