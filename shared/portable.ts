// Only loaded for an explicitly shared, local HTTP room without SubtleCrypto.
// The long-term Web Crypto key is never opened or converted here.
import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'

export function portableIdentity(seed: Uint8Array) {
  return {
    publicKey: ed25519.getPublicKey(seed),
    signBytes: (bytes: Uint8Array) => ed25519.sign(bytes, seed)
  }
}

export function portableDigest(bytes: Uint8Array) {
  return sha256(bytes)
}

export function portableVerify(signature: Uint8Array, bytes: Uint8Array, author: Uint8Array) {
  return ed25519.verify(signature, bytes, author, {zip215: false})
}
