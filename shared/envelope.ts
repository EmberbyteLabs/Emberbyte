import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { PUBLIC } from './forum.js'

// NIP-01 regular events. The outer transport signature never establishes authorship.
export const recordKind = 8077
export const releaseKind = 8078
export type Envelope = {
  kind: number
  pubkey: string
  created_at: number
  tags: string[][]
  content: string
  id: string
  sig: string
}

const encoder = new TextEncoder()
export function tagsFor(kind: number) {
  return [['t', PUBLIC], ['alt', kind === recordKind ? 'Emberbyte public forum record' : 'Emberbyte software release']]
}

function digest(event: Omit<Envelope,'sig'|'id'>) {
  const {pubkey, created_at, kind, tags, content} = event
  return sha256(encoder.encode(JSON.stringify([0, pubkey, created_at, kind, tags, content])))
}

export function wrap(kind:number, content:string, secret = schnorr.utils.randomSecretKey(), created_at = Math.floor(Date.now()/1000)): Envelope {
  const fields = {kind, content, pubkey:bytesToHex(schnorr.getPublicKey(secret)), created_at, tags:tagsFor(kind)}
  const hash = digest(fields)
  return {...fields, id:bytesToHex(hash), sig:bytesToHex(schnorr.sign(hash,secret))}
}

export function validEnvelope(input:unknown, kind:number, now = Date.now()): input is Envelope {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const event = input as Envelope
  if (Object.keys(event).length !== 7 || event.kind !== kind ||
      !Number.isSafeInteger(event.created_at) || event.created_at < 1 || event.created_at > now/1000 + 300 ||
      typeof event.content !== 'string' || event.content.length > 32000 ||
      typeof event.id !== 'string' || !/^[a-f0-9]{64}$/.test(event.id) ||
      typeof event.pubkey !== 'string' || !/^[a-f0-9]{64}$/.test(event.pubkey) ||
      typeof event.sig !== 'string' || !/^[a-f0-9]{128}$/.test(event.sig) ||
      !Array.isArray(event.tags) || event.tags.length !== 2) return false
  const required = tagsFor(kind)
  for (const [i,tag] of required.entries()) {
    const actual = event.tags[i]
    if (!Array.isArray(actual) || actual.length !== tag.length || actual[0] !== tag[0] || actual[1] !== tag[1]) return false
  }
  const hash = digest(event)
  return bytesToHex(hash) === event.id && schnorr.verify(hexToBytes(event.sig),hash,hexToBytes(event.pubkey))
}
