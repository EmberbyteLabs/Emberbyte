import { createCipheriv, createDecipheriv, createSecretKey, randomBytes, type KeyObject } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'

/** This key protects the node's disk copy only. It never signs or verifies posts. */
export function storageKey(database: string, file = database + '.key') {
  if (database === ':memory:') return createSecretKey(randomBytes(32))
  if (!existsSync(file)) {
    if (existsSync(database) && statSync(database).size) {
      throw new Error('Existing database without its storage key. Restore the key or choose a new EMBER_DATA directory.')
    }
    writeFileSync(file, randomBytes(32), {mode:0o600, flag:'wx', flush:true})
  }
  if (!statSync(file).isFile() || statSync(file).size !== 32) throw new Error('Expected a 32-byte node storage key')
  return createSecretKey(readFileSync(file))
}

function context(nodeId: string, recordId: string) {
  return Buffer.from(JSON.stringify(['emberbyte/local-storage', 1, nodeId, recordId]))
}

export function seal(key: KeyObject, nodeId: string, recordId: string, text: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv, {authTagLength:16})
  cipher.setAAD(context(nodeId,recordId))
  const ciphertext = Buffer.concat([cipher.update(text,'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext])
}

export function unseal(key: KeyObject, nodeId: string, recordId: string, bytes: unknown) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 28) throw new Error('Invalid stored record')
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0,12), {authTagLength:16})
  decipher.setAAD(context(nodeId,recordId))
  decipher.setAuthTag(bytes.subarray(12,28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}
