import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { appFiles } from '../build/node/static.js'

test('only built app files are served and requests cannot walk out of the public tree',t=>{
  const dir=mkdtempSync(join(tmpdir(),'emberbyte-dist-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'index.html'),'home')
  writeFileSync(join(dir,'.local.js'),'private')
  writeFileSync(join(dir,'data.sqlite'),'private')
  writeFileSync(join(dir,'emberbyte-source.zip'),'sources')
  writeFileSync(join(dir,'backup.zip'),'private')
  writeFileSync(join(dir,'secrets.txt'),'private')
  if (process.platform!=='win32') symlinkSync(dir,join(dir,'loop'))
  const send=appFiles(dir)
  function serve(path) {
    let status, contents
    send(path,{writeHead:code=>{status=code},end:value=>{contents=value?.toString()}})
    return [status,contents]
  }
  assert.deepEqual(serve('/'),[200,'home'])
  assert.deepEqual(serve('/emberbyte-source.zip'),[200,'sources'])
  for (const path of ['/backup.zip','/secrets.txt','/.local.js','/data.sqlite','/loop/index.html','/../index.html','/.git/config']) {
    assert.deepEqual(serve(path),[404,undefined])
  }
})
