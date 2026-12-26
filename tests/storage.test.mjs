import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../build/node/store.js'
import { newIdentity, sign } from '../build/shared/events.js'

test('SQLite encrypts public events, checks the key on reopen and rejects altered or swapped rows', async t => {
  const directory = mkdtempSync(join(tmpdir(),'emberbyte-storage-'))
  const database = join(directory,'forum.sqlite')
  const key = join(directory,'external.key')
  const author = await newIdentity()
  const phrase = 'verification-phrase-0123456789'
  const make = title => sign(author,'new-user',{kind:'post',topic:'help',title,body:phrase})
  const entries = await Promise.all([make('one'),make('two')])
  let node = new Store(database, 100, key)
  t.after(() => { node.close(); rmSync(directory,{recursive:true,force:true}) })
  await node.merge(entries)
  const secret = readFileSync(key)
  assert.equal(secret.length,32)
  if (process.platform !== 'win32') assert.equal(statSync(key).mode & 0o077,0)
  for (const suffix of ['', '-wal', '-shm']) {
    if (existsSync(database+suffix)) assert.equal(readFileSync(database+suffix).includes(phrase),false)
  }
  node.close()
  const wrong = join(directory,'wrong.key')
  assert.throws(() => new Store(database,100,wrong), /without its storage key/)
  assert.equal(existsSync(wrong),false)
  writeFileSync(wrong,randomBytes(32))
  assert.throws(() => new Store(database,100,wrong), /verification failed/)
  node = new Store(database,100,key)
  assert.deepEqual(node.page(0).events,entries)
  const [first,second] = node.db.prepare('SELECT data FROM events ORDER BY seq').all()
  const overwrite = bytes => node.db.prepare('UPDATE events SET data=? WHERE seq=1').run(bytes)
  overwrite(second.data)
  assert.throws(() => node.page(0))
  const damaged = first.data.slice()
  damaged[damaged.length-1] ^= 1
  overwrite(damaged)
  assert.throws(() => node.page(0))
  overwrite(first.data)
  assert.deepEqual(node.page(0).events,entries)
})
