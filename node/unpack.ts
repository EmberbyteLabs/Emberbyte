import { unzipSync } from 'fflate'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const maxExpanded = 64*1024*1024
const maxEntry = 16*1024*1024
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** Called only after publisher, size and digest verification. No executable
 * scripts or dependencies are invoked by the extractor. */
export function unpackVerified(parent:string, version:string, data:Uint8Array) {
  const prefix = 'Emberbyte-'+version+'/'
  const paths = new Set<string>()
  let total = 0
  const files = unzipSync(data,{filter:entry=>{
    const path = entry.name.slice(prefix.length)
    const key = path.toLowerCase()
    const kind = (entry.attrs>>>28)&15
    if (!entry.name.startsWith(prefix) || path.length>240 || paths.has(key) ||
        (kind!==0 && kind!==8) || (entry.compression!==0 && entry.compression!==8) ||
        path.split('/').some(segment=>
          !/^[A-Za-z0-9_.-]+$/.test(segment) || segment.endsWith('.') || reserved.test(segment) ||
          (segment.startsWith('.') && path!=='.gitignore')) ||
        paths.size>=1024 || entry.originalSize>maxEntry || (total+=entry.originalSize)>maxExpanded) {
      throw new Error('Unsafe package entry')
    }
    paths.add(key)
    return true
  }})
  for (const required of ['package.json','build/node/main.js','dist/index.html','dist/sw.js','dist/emberbyte-source.zip']) {
    if (!files[prefix+required]?.length) throw new Error('Incomplete release')
  }
  const manifest = JSON.parse(new TextDecoder().decode(files[prefix+'package.json']))
  if (manifest.name!=='emberbyte' || manifest.version!==version || manifest.type!=='module') {
    throw new Error('Wrong package')
  }
  const dir = mkdtempSync(join(parent,'run-'))
  try {
    for (const [name,content] of Object.entries(files)) {
      const file = join(dir,name.slice(prefix.length))
      mkdirSync(dirname(file),{recursive:true,mode:0o700})
      writeFileSync(file,content,{flag:'wx',mode:0o600})
    }
    return dir
  } catch (error) {
    rmSync(dir,{recursive:true,force:true})
    throw error
  }
}
