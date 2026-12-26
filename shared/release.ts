import { releaseKind, validEnvelope, type Envelope } from './envelope.js'

export const publisher = '1e18e11e38101ff8b33e338b1b5ef515248a93df4b8baa7a21b4d2ada9a3bdcf'
export const project = 'EmberbyteLabs/Emberbyte'
export const maxPackage = 16 * 1024 * 1024
export const lifetime = 180 * 24 * 60 * 60
export type Release = { proof:Envelope; version:string; bytes:number; sha256:string; expires:number }

export function stable(value:unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(value)
}

export function compare(a:string,b:string) {
  if (!stable(a) || !stable(b)) throw new Error('Invalid version')
  const parts = a.split('.').map(Number)
  const other = b.split('.').map(Number)
  for (let i=0;i<3;i++) {
    const difference = parts[i]!-other[i]!
    if (difference) return difference
  }
  return 0
}

// The trust anchor belongs to the software, never to a relay or download response.
// Strict fields also rule out peer-supplied URLs, commands and file paths.
export function inspectRelease(input:unknown, key=publisher, now=Date.now()):Release | undefined {
  if (!input || typeof input!=='object' || (input as Envelope).pubkey!==key ||
      !validEnvelope(input,releaseKind,now) || input.content.length>512) return
  try {
    const {version,bytes,sha256,expires} = JSON.parse(input.content)
    if (!stable(version) || !Number.isSafeInteger(bytes) || bytes<1 || bytes>maxPackage ||
        typeof sha256!=='string' || !/^[a-f0-9]{64}$/.test(sha256) ||
        !Number.isSafeInteger(expires) || expires<=now/1000 || expires<=input.created_at ||
        expires>input.created_at+lifetime ||
        JSON.stringify({project,version,bytes,sha256,expires})!==input.content) return
    return {proof:input,version,bytes,sha256,expires}
  } catch { return }
}

export function packageName(version:string) {
  if (!stable(version)) throw new Error('Invalid version')
  return 'Emberbyte-'+version+'.zip'
}

export function releaseURL(version:string) {
  return 'https://github.com/'+project+'/releases/download/v'+version+'/'+packageName(version)
}

export function canAdvance(current:string, known:Release|undefined, candidate:Release) {
  if (compare(candidate.version,current)<0) return false
  if (!known) return true
  const diff = compare(candidate.version,known.version)
  // A renewed proof can extend the lifetime of exactly the same archive.
  return diff>0 || (diff===0 && candidate.sha256===known.sha256 && candidate.bytes===known.bytes &&
    candidate.proof.created_at>known.proof.created_at && candidate.expires>known.expires)
}
