import { bytesToHex } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bounded, releaseFile, releaseProof } from '../shared/download.js'
import { canAdvance, compare, inspectRelease, packageName } from '../shared/release.js'
import type { NodeInfo } from '../shared/network.js'
import { version } from '../package.json'

export async function check(info:NonNullable<NodeInfo['release']>,signal:AbortSignal) {
  const raw = await releaseProof(location.origin,signal)
  const release = inspectRelease(raw)
  if (!release || release.version!==info.version || release.sha256!==info.digest ||
      compare(release.version,version)<0) throw new Error('Invalid software release')
  const key = 'ember:highest-release'
  const value = localStorage.getItem(key)
  if (value) {
    const saved = JSON.parse(value)
    const highest = inspectRelease(saved,undefined,saved.created_at*1000)
    if (!highest || (highest.proof.id!==release.proof.id && !canAdvance(version,highest,release))) {
      throw new Error('Rollback refused')
    }
  }
  localStorage.setItem(key,JSON.stringify(release.proof))
  void import('./journal-cache.js').then(({remember})=>remember(release.proof))
  return {...info,newer:compare(release.version,version)>0}
}

export async function download(info:NonNullable<NodeInfo['release']>,ownerKey?:string) {
  const signal = AbortSignal.timeout(60000)
  await check(info,signal)
  const release = inspectRelease(JSON.parse(localStorage.getItem('ember:highest-release')!))
  if (!release || release.sha256!==info.digest) throw new Error('Missing release')
  const suffix = '/'+release.sha256+'.zip'
  const data = !info.cached && ownerKey
    ? await bounded(await fetch('/api/v1/release'+suffix,{
        method:'POST',redirect:'error',cache:'no-store',headers:{'X-Emberbyte-Share':ownerKey},signal
      }),release.bytes)
    : await releaseFile(location.origin,suffix,release.bytes,signal)
  if (data.byteLength!==release.bytes || bytesToHex(sha256(data))!==release.sha256 ||
      !inspectRelease(release.proof) || JSON.parse(localStorage.getItem('ember:highest-release')!).id!==release.proof.id) {
    throw new Error('Untrusted package')
  }
  const url = URL.createObjectURL(new Blob([data],{type:'application/zip'}))
  const link = document.createElement('a')
  link.href=url
  link.download=packageName(release.version)
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
