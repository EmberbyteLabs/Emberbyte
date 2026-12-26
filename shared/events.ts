import { LOCAL, PUBLIC, eventVersion, type ForumId } from './forum.js'

/** v1 is local. v2 signs the shared public forum into every action. */
export const topics = ['general', 'community', 'tech', 'help', 'ideas'] as const
export type Topic = typeof topics[number]
export type Content =
  | { kind: 'post'; topic: Topic; title: string; body: string }
  | { kind: 'reply'; target: string; body: string }
  | { kind: 'like' | 'unlike'; target: string }

interface Header {
  version: 1 | 2
  author: string
  alias: string
  created: number
}

export type Entry = Header & Content & { id: string; signature: string }
export type Post = Extract<Entry, {kind:'post'}>
export type Reply = Extract<Entry, {kind:'reply'}>
type WrappedIdentity = {
  author:string; wrappingKey:CryptoKey; iv:Uint8Array<ArrayBuffer>; sealed:ArrayBuffer
}
export type Identity = { author: string; privateKey: CryptoKey } | WrappedIdentity
type SessionIdentity = {author: string; signBytes: (bytes: Uint8Array) => Uint8Array}

const utf8 = new TextEncoder()
export const idPattern = /^[A-Za-z0-9_-]{43}$/
const supportedTopics = new Set<string>(topics)
// Unpaired UTF-16 surrogates expand to six bytes in JSON. Reject them so every
// legal batch fits the wire limit. Unicode mode still accepts full emoji pairs.
const control = /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u

function encode(input: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...(input instanceof Uint8Array ? input : new Uint8Array(input))))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decode(input: string) {
  const bytes = Uint8Array.from(atob(input.replaceAll('-', '+').replaceAll('_', '/')), ch => ch.charCodeAt(0))
  if (encode(bytes.buffer) !== input) throw new Error('Non-canonical encoding')
  return bytes
}

export async function newIdentity(): Promise<Identity> {
  let keys:CryptoKeyPair
  try {
    keys = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair
  } catch (error) {
    if (!(error instanceof DOMException) || error.name!=='NotSupportedError') throw error
    // Older WebViews have Web Crypto but no Ed25519. Keep the same wire
    // format. Only a ciphertext and a non-exportable wrapping key enter IDB.
    const {portableIdentity} = await import('./portable.js')
    const wrappingKey = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const seed = crypto.getRandomValues(new Uint8Array(32))
    try {
      const author = encode(portableIdentity(seed).publicKey)
      const sealed = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:decode(author)},wrappingKey,seed)
      return {author,wrappingKey,iv,sealed}
    } finally { seed.fill(0) }
  }
  const author = encode(await crypto.subtle.exportKey('raw', keys.publicKey))
  return { author, privateKey: keys.privateKey }
}

async function signWrapped({author,wrappingKey,iv,sealed}:WrappedIdentity, bytes:Uint8Array) {
  const {portableIdentity} = await import('./portable.js')
  const seed = new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:decode(author)},wrappingKey,sealed))
  try {
    const signer = portableIdentity(seed)
    if (encode(signer.publicKey)!==author) throw new Error('Invalid local identity')
    return signer.signBytes(bytes)
  } finally { seed.fill(0) }
}

export async function temporaryIdentity(room: string) {
  const key = 'emberbyte:temporary:' + room
  const current = sessionStorage.getItem(key)
  const seed = current ? decode(current) : crypto.getRandomValues(new Uint8Array(32))
  if (!current) sessionStorage.setItem(key, encode(seed))
  const {portableIdentity} = await import('./portable.js')
  const {publicKey,signBytes} = portableIdentity(seed)
  return {identity: {author:encode(publicKey),signBytes}, registered:!current}
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  if (crypto.subtle) return encode(await crypto.subtle.digest('SHA-256', bytes))
  return encode((await import('./portable.js')).portableDigest(bytes))
}

function text(value: unknown, max: number, multiline = false): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !control.test(value) && (multiline || !/[\n\t]/.test(value))
}

export function validAlias(value: unknown): value is string {
  return text(value, 28)
}

function valid(data: Header & Content, now: number) {
  if ((data.version !== 1 && data.version !== 2) || typeof data.author !== 'string' || !idPattern.test(data.author) ||
      !validAlias(data.alias) || !Number.isSafeInteger(data.created) ||
      data.created < 1 || data.created > now + 300_000) return false
  if (data.kind === 'post') return supportedTopics.has(data.topic) &&
    text(data.title, 120) && text(data.body, 6000, true)
  if (typeof data.target !== 'string' || !idPattern.test(data.target)) return false
  if (data.kind === 'reply') return text(data.body, 2000, true)
  return data.kind === 'like' || data.kind === 'unlike'
}

// Fixed order and a domain label keep signatures independent of JSON object key order.
function payload(data: Header & Content) {
  const fields: (string | number)[] = ['emberbyte/forum', data.version]
  if (data.version === 2) fields.push(PUBLIC)
  fields.push(data.author, data.alias, data.created, data.kind)
  if (data.kind === 'post') fields.push(data.topic, data.title, data.body)
  else {
    fields.push(data.target)
    if (data.kind === 'reply') fields.push(data.body)
  }
  return utf8.encode(JSON.stringify(fields))
}

export async function sign(identity: Identity | SessionIdentity, alias: string, content: Content, created = Date.now(), forum: ForumId = LOCAL): Promise<Entry> {
  const data = { ...content, version: eventVersion(forum), author: identity.author, alias, created }
  if (!valid(data, Date.now())) throw new Error('Invalid event fields')
  const bytes = payload(data)
  const id = await digest(bytes)
  const signature = encode('privateKey' in identity
    ? await crypto.subtle.sign('Ed25519', identity.privateKey, bytes)
    : 'wrappingKey' in identity ? await signWrapped(identity,bytes) : identity.signBytes(bytes))
  return { ...data, id, signature }
}

/** Reject all unsigned fields, including display metadata. Never trust forwarded counters. */
export async function verify(input: unknown, now = Date.now()): Promise<Entry | null> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const data = input as Entry
  if (!valid(data, now) || typeof data.id !== 'string' || !idPattern.test(data.id) ||
      typeof data.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(data.signature)) return null
  const size = data.kind === 'post' ? 10 : data.kind === 'reply' ? 9 : 8
  if (Object.keys(data).length !== size) return null
  try {
    const bytes = payload(data)
    if (await digest(bytes) !== data.id) return null
    if (crypto.subtle) {
      let key:CryptoKey|undefined
      try { key = await crypto.subtle.importKey('raw', decode(data.author), 'Ed25519', false, ['verify']) }
      catch (error) {
        if (!(error instanceof DOMException) || error.name!=='NotSupportedError') return null
      }
      if (key) return await crypto.subtle.verify('Ed25519', key, decode(data.signature), bytes) ? data : null
    }
    const {portableVerify} = await import('./portable.js')
    return portableVerify(decode(data.signature),bytes,decode(data.author)) ? data : null
  } catch { return null }
}

export const batchSize = 24
export async function verifyBatch(input: unknown, forum?: ForumId): Promise<Entry[]> {
  if (!Array.isArray(input) || input.length > batchSize) throw new Error('Invalid batch size')
  const checked = await Promise.all(input.map(event => verify(event)))
  return checked.map(event => {
    if (!event || (forum && event.version !== eventVersion(forum))) throw new Error('Invalid signed event or forum')
    return event
  })
}
