import { compare, inspectRelease, type Release } from '../shared/release.js'
import type { Envelope } from '../shared/envelope.js'
import bundled from './release-history.json'

const key = 'ember:journal:'+location.pathname.replace(/index\.html$/,'')
const changes = 'emberbyte-journal-change'
const verified = new Map<string,Release>()

// A proof may remain in the read-only timeline after expiry. Never offer it
// to the updater, change its high-water mark or start a download from this code.
function insert(item:unknown) {
  const proof=item as Envelope
  if (!Number.isSafeInteger(proof?.created_at) || proof.created_at>Date.now()/1000+300) return false
  const release=inspectRelease(item,undefined,proof.created_at*1000)
  if (!release) return false
  const known=verified.get(release.version)
  if (known && (known.sha256!==release.sha256 || known.expires>=release.expires)) return false
  verified.set(release.version,release)
  if (verified.size>64) verified.delete(history()[64]!.version)
  return true
}
export function history() {
  return [...verified.values()].sort((a,b)=>compare(b.version,a.version))
}
export function remember(proof:Envelope) {
  if (!insert(proof)) return
  try { localStorage.setItem(key,JSON.stringify(history().map(r=>r.proof))) } catch { /* memory only */ }
  window.dispatchEvent(new Event(changes))
}
// Carry only the latest verified announcement that peers may not already
// have in the application files. Expired entries stay in the local timeline.
export function forNeighbor() {
  const newest=history()[0]
  if (!newest || bundled.some(proof=>proof.id===newest.proof.id) || newest.expires<=Date.now()/1000) return
  return newest.proof
}
export function watch(callback:()=>void) {
  const reload = (event:StorageEvent)=>{
    if (event.key===key) { restore(); callback() }
  }
  window.addEventListener(changes,callback)
  window.addEventListener('storage',reload)
  return ()=>{ window.removeEventListener(changes,callback); window.removeEventListener('storage',reload) }
}
function restore() {
  try {
    const data=localStorage.getItem(key)
    if (!data || data.length>128*1024) return
    const list=JSON.parse(data)
    if (Array.isArray(list) && list.length<=64) for (const item of list) insert(item)
  } catch { /* ignore unreadable history */ }
}
for (const proof of bundled) insert(proof)
restore()
