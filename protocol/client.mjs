// SPDX-License-Identifier: AGPL-3.0-only
// Public v2 reference client. Standard Node.js APIs only, independent of the app.
// Import to build a client. The command line only verifies fixtures or reads a node.
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const forum = 'emberbyte-main-v1'
const batch = 24
const identifier = /^[A-Za-z0-9_-]{43}$/
const fields = {
  post: ['topic','title','body'],
  reply: ['target','body'],
  like: ['target'],
  unlike: ['target']
}
const integer = n => Number.isSafeInteger(n) && n >= 0
function requireThat(ok, message = 'Invalid public event') {
  if (!ok) throw new Error(message)
}
function exact(value, names) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name))
}
function parseBytes(encoded, length) {
  requireThat(typeof encoded === 'string' && encoded.length === Math.ceil(length * 4 / 3))
  const bytes = Buffer.from(encoded, 'base64url')
  requireThat(bytes.length === length && bytes.toString('base64url') === encoded)
  return bytes
}
function text(x, limit, multiline = false) {
  requireThat(typeof x === 'string' && x.length > 0 && x.length <= limit && x === x.trim())
  requireThat(!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(x))
  requireThat(multiline || !/[\t\n]/.test(x))
}
function actionFields(kind) {
  requireThat(typeof kind === 'string' && Object.hasOwn(fields, kind))
  return fields[kind]
}

// The wire object may have any key order. Only this compact array is signed.
export function preimage(event, now = Date.now()) {
  const {version, author, alias, created, kind} = event
  const extra = actionFields(kind)
  requireThat(version === 2 && integer(created) && created > 0 && created <= now + 300000)
  parseBytes(author, 32)
  text(alias, 28)
  if (kind === 'post') {
    requireThat(['general','community','tech','help','ideas'].includes(event.topic))
    text(event.title, 120)
    text(event.body, 6000, true)
  } else {
    requireThat(typeof event.target === 'string' && identifier.test(event.target))
    if (kind === 'reply') text(event.body, 2000, true)
  }
  return Buffer.from(JSON.stringify(['emberbyte/forum', 2, forum, author, alias, created, kind,
    ...extra.map(key => event[key])]), 'utf8')
}

const digest = data => createHash('sha256').update(data).digest('base64url')

export function verifyEvent(event, now = Date.now()) {
  try {
    requireThat(exact(event, ['version','author','alias','created','kind','id','signature',
      ...actionFields(event.kind)]))
    const data = preimage(event, now)
    requireThat(digest(data) === event.id)
    const key = createPublicKey({format:'jwk', key:{kty:'OKP', crv:'Ed25519', x:event.author}})
    return verify(null, data, key, parseBytes(event.signature, 64))
  } catch { return false }
}

// Ephemeral for examples. Production clients should keep keys in protected storage.
export function newKey() {
  return generateKeyPairSync('ed25519').privateKey
}

export function signEvent(privateKey, alias, action, created = Date.now()) {
  requireThat(privateKey.type === 'private' && privateKey.asymmetricKeyType === 'ed25519')
  requireThat(exact(action, ['kind', ...actionFields(action.kind)]))
  const author = createPublicKey(privateKey).export({format:'jwk'}).x
  const event = {version:2, author, alias, created, ...action}
  const bytes = preimage(event)
  return {...event, id:digest(bytes), signature:sign(null, bytes, privateKey).toString('base64url')}
}

async function json(origin, suffix, events) {
  const headers = {Accept:'application/json'}
  const options = {headers, signal:AbortSignal.timeout(8000), redirect:'error', credentials:'omit', cache:'no-store'}
  if (events) {
    headers['Content-Type'] = 'application/json'
    headers['X-Emberbyte-Forum'] = forum
    options.method = 'POST'
    options.body = JSON.stringify({events})
    requireThat(Buffer.byteLength(options.body) <= 524288, 'Batch too large')
  }
  const response = await fetch(origin + '/api/v1/' + suffix, options)
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel()
    const error = new Error('Node returned HTTP ' + response.status)
    error.status = response.status
    if (error.status === 429) {
      const seconds = Number(response.headers.get('Retry-After'))
      const prefix = Number(response.headers.get('Emberbyte-Retry-Prefix'))
      error.retryAfter = integer(seconds) && seconds > 0 ? Math.min(seconds,300) : 60
      error.retryPrefix = integer(prefix) && prefix < (events?.length ?? 0) ? prefix : 0
    }
    throw error
  }
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.byteLength
    requireThat(length <= 524288, 'Oversized response')
    chunks.push(chunk)
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
}

// A client must confirm the forum before sending. Never return owner capabilities.
export async function connect(address) {
  const url = new URL(address)
  const loopback = ['127.0.0.1','[::1]','localhost'].includes(url.hostname)
  requireThat((url.protocol === 'https:' || (loopback && url.protocol === 'http:')) &&
    url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash,
    'Expected an HTTPS or loopback HTTP origin')
  const {origin} = url
  const info = await json(origin, 'info')
  const {nodeId, count} = info
  requireThat(info.version === 1 && info.forum === forum && typeof nodeId === 'string' &&
    /^[a-f0-9-]{36}$/.test(nodeId) && integer(count), 'Not a public Emberbyte node')
  return {
    nodeId, count,
    async page(after = 0) {
      requireThat(integer(after) && after <= 999999999999999, 'Bad cursor')
      const page = await json(origin, 'events?after=' + after)
      const {events, more, cursor} = page
      requireThat(page.nodeId === nodeId && Array.isArray(events) && events.length <= batch &&
        cursor === after + events.length && typeof more === 'boolean' &&
        (events.length || (!more && cursor >= count)) && (more || cursor >= count) &&
        events.every(event => verifyEvent(event)), 'Invalid signed page')
      return {events, more, cursor}
    },
    async send(events) {
      requireThat(Array.isArray(events) && events.length > 0 && events.length <= batch &&
        events.every(event => verifyEvent(event)), 'Invalid submission')
      const receipt = await json(origin, 'events', events)
      requireThat(receipt.nodeId === nodeId && integer(receipt.added) &&
        receipt.added <= events.length, 'Invalid receipt')
      return {added:receipt.added, nodeId}
    }
  }
}

async function main(address) {
  if (!address) {
    const vectors = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'))
    for (const {event, utf8Hex} of vectors.records) {
      requireThat(verifyEvent(event, vectors.now) && preimage(event, vectors.now).toString('hex') === utf8Hex)
    }
    for (const event of vectors.reject) requireThat(!verifyEvent(event, vectors.now), 'Accepted invalid sample')
    console.log('Verified', vectors.records.length, 'records and rejected', vectors.reject.length, 'invalid samples offline.')
    return
  }
  const client = await connect(address)
  let cursor = 0
  const seen = new Set()
  do {
    const page = await client.page(cursor)
    for (const event of page.events) seen.add(event.id)
    cursor = page.cursor
    if (!page.more) break
  } while (cursor < Math.min(client.count, 20000))
  console.log(forum, '· verified', seen.size, 'distinct records · cursor', cursor)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch(error => {
    console.error(error instanceof SyntaxError ? 'Invalid JSON from node or fixture' : error.message)
    process.exitCode = 1
  })
}
