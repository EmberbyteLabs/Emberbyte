import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

export function privateUpdates(data:string) {
  const directory = join(data,'updates')
  mkdirSync(directory,{recursive:true,mode:0o700})
  if (!lstatSync(directory).isDirectory()) throw new Error('Invalid update directory')
  return directory
}

export function atomicSave(path:string,data:string|Uint8Array) {
  const temp = path+'.'+randomUUID()+'.tmp'
  writeFileSync(temp,data,{flag:'wx',mode:0o600,flush:true})
  renameSync(temp,path)
}

export function enabled(data:string) {
  const path = join(data,'updates','policy.json')
  if (!existsSync(path)) return false
  try {
    return lstatSync(path).isFile() && readFileSync(path,'utf8')==='{"enabled":true}\n'
  } catch { return false }
}

export function configure(data:string,allow:boolean) {
  atomicSave(join(privateUpdates(data),'policy.json'),JSON.stringify({enabled:allow})+'\n')
  return enabled(data)
}
