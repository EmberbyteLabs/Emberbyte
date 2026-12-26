import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer, get } from 'node:http'
import { gunzipSync } from 'node:zlib'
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
  writeFileSync(join(dir,'openapi.json'),'contract')
  writeFileSync(join(dir,'event.schema.json'),'schema')
  writeFileSync(join(dir,'policy.json'),'private')
  writeFileSync(join(dir,'versions.json'),'private')
  if (process.platform!=='win32') symlinkSync(dir,join(dir,'loop'))
  const send=appFiles(dir)
  function serve(path) {
    let status, contents
    send(path,{writeHead:code=>{status=code},end:value=>{contents=value?.toString()}})
    return [status,contents]
  }
  assert.deepEqual(serve('/'),[200,'home'])
  assert.deepEqual(serve('/emberbyte-source.zip'),[200,'sources'])
  assert.deepEqual(serve('/openapi.json'),[200,'contract'])
  assert.deepEqual(serve('/event.schema.json'),[200,'schema'])
  for (const path of ['/versions.json','/policy.json','/backup.zip','/secrets.txt','/.local.js','/data.sqlite','/loop/index.html','/../index.html','/.git/config']) {
    assert.deepEqual(serve(path),[404,undefined])
  }
})

test('a single mobile download is compressed without changing any decoded bytes', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'emberbyte-wire-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const script=Buffer.from('console.log("星星之火")\n'.repeat(120))
  writeFileSync(join(dir,'main.js'),script)
  writeFileSync(join(dir,'photo.png'),script)
  const send=appFiles(dir)
  const server=createServer((req,res)=>send(req.url,res))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const read=(value,path='/main.js',method='GET')=>new Promise((resolve,reject)=>{
    const headers=value===undefined ? {} : {'Accept-Encoding':value}
    get({host:'127.0.0.1',port:server.address().port,path,headers,method},res=>{
      const chunks=[]
      res.on('data',chunk=>chunks.push(chunk))
      res.on('end',()=>resolve({headers:res.headers,code:res.statusCode,body:Buffer.concat(chunks)}))
      res.on('error',reject)
    }).on('error',reject)
  })
  for (const value of ['gzip, deflate, br','GZip; q=0.6','*','gzip, identity;q=0']) {
    const {body,headers,code}=await read(value)
    assert.equal(code,200)
    assert.equal(headers.vary,'Accept-Encoding')
    assert.equal(headers['content-encoding'],'gzip')
    assert.equal(Number(headers['content-length']),body.length)
    assert.ok(body.length < script.length)
    assert.deepEqual(gunzipSync(body),script)
  }
  for (const value of [undefined,'','br','gzip;q=0, *','gzip;q=0.1, identity;q=0.9']) {
    const {body,headers}=await read(value)
    assert.equal(headers['content-encoding'],undefined)
    assert.deepEqual(body,script)
  }
  assert.equal((await read('gzip;q=0, identity;q=0')).code,406)
  assert.equal((await read('*;q=0')).code,406)
  assert.deepEqual((await read('gzip','/photo.png')).body,script)
  const head=await read('gzip','/main.js','HEAD')
  assert.equal(head.body.length,0)
  assert.equal(head.headers['content-encoding'],'gzip')
  assert.equal(head.headers['content-length'],(await read('gzip')).headers['content-length'])
})
