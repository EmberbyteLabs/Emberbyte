import { createSecretKey } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { batchSize, verifyBatch } from '../shared/events.js'
import { LOCAL } from '../shared/forum.js'
import { unseal } from './storage-key.js'

// Only the loopback owner may explicitly preview this separate, older store.
// Do not construct Store here. It creates files, writes settings and enables WAL.
export async function archivePage(directory:string, after:number) {
  const file = join(directory,'forum.sqlite')
  const keyFile = file+'.key'
  if (!existsSync(file)) return {events:[],cursor:0,more:false}
  if (!lstatSync(file).isFile() || !lstatSync(keyFile).isFile() || lstatSync(keyFile).size!==32) {
    throw new Error('Invalid archive')
  }
  const key = createSecretKey(readFileSync(keyFile))
  const db = new DatabaseSync(file,{readOnly:true})
  try {
    const get = db.prepare('SELECT value FROM settings WHERE key=?')
    const node = get.get('id')?.value
    const forum = get.get('forum')?.value ?? LOCAL
    if (typeof node!=='string' || forum!==LOCAL ||
        unseal(key,node,'storage-v1',get.get('storage-v1')?.value)!=='emberbyte') throw new Error('Wrong scope')
    const rows = db.prepare('SELECT seq,id,data FROM events WHERE seq>? ORDER BY seq LIMIT ?').all(after,batchSize+1)
    const page = rows.slice(0,batchSize)
    const events = await verifyBatch(page.map(row=>{
      const item = JSON.parse(unseal(key,node,String(row.id),row.data))
      if (item.id!==row.id) throw new Error('Invalid record')
      return item
    }),LOCAL)
    return {events,cursor:Number(page.at(-1)?.seq ?? after),more:rows.length>batchSize}
  } finally { db.close() }
}
