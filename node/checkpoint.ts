import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const files=['public-v1.sqlite','public-v1.sqlite-wal','public-v1.sqlite-shm','public-v1.sqlite-journal']

// Only touch these four SQLite files, and only after the old process has closed.
// Private keys always stay in place. Never restore a snapshot after accepting writes.
export class Checkpoint {
  private directory:string
  constructor(private data:string,updates:string) { this.directory=join(updates,'before-switch') }

  save() {
    this.clear()
    mkdirSync(this.directory,{mode:0o700})
    const included:string[]=[]
    for (const name of files) {
      const source=join(this.data,name)
      if (!existsSync(source)) continue
      if (!lstatSync(source).isFile()) throw new Error('Invalid SQLite path')
      copyFileSync(source,join(this.directory,name),constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE)
      included.push(name)
    }
    if (!included.includes(files[0]!)) throw new Error('Missing public store')
    writeFileSync(join(this.directory,'complete'),JSON.stringify(included),{mode:0o600,flush:true,flag:'wx'})
  }

  restore() {
    const included = JSON.parse(readFileSync(join(this.directory,'complete'),'utf8'))
    if (!Array.isArray(included) || !included.includes(files[0])) throw new Error('Missing update checkpoint')
    for (const name of files) {
      const target=join(this.data,name)
      if (included.includes(name)) {
        const temp=target+'.'+randomUUID()+'.recover'
        copyFileSync(join(this.directory,name),temp,constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE)
        renameSync(temp,target)
      } else if (existsSync(target)) {
        renameSync(target,join(this.directory,'incomplete-'+randomUUID()))
      }
    }
  }

  clear() {
    if (!existsSync(this.directory)) return
    if (!lstatSync(this.directory).isDirectory()) throw new Error('Invalid checkpoint directory')
    rmSync(this.directory,{recursive:true,force:true})
  }
}
