// This build's shell only. API responses and post data must never enter Cache Storage.
const scope = new URL(self.registration.scope)
const prefix = scope.pathname === '/' ? 'emberbyte-shell-' : 'emberbyte-device-'+encodeURIComponent(scope.pathname)+'-'
const resource = path => new URL(path.slice(1), scope).href
const cacheName = prefix + '__VERSION__'
const files = __FILES__

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // A partial deploy must not replace a previously working offline version.
    const cache = await caches.open(cacheName)
    await cache.addAll(Object.entries(files).map(([path, integrity]) => new Request(resource(path), {
      integrity, cache: 'reload', credentials: 'omit', mode: 'same-origin', redirect: 'error'
    })))
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const existing = await caches.keys()
    await Promise.all(existing.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

// Only check the immutable application files. No API calls, remote probes or
// user records are involved. Replace missing/corrupt assets in one atomic batch.
async function audit(repair) {
  const cache=await caches.open(cacheName)
  const missing=[]
  for (const [path,integrity] of Object.entries(files)) {
    const key=resource(path)
    const response=await cache.match(key)
    if (response?.ok) {
      const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer())
      if ('sha256-'+btoa(String.fromCharCode(...new Uint8Array(digest)))===integrity) continue
    }
    missing.push(new Request(key,{integrity,cache:'reload',credentials:'omit',mode:'same-origin',redirect:'error'}))
  }
  if (missing.length && repair) {
    await cache.addAll(missing)
    return audit(false)
  }
  return missing.length===0
}
self.addEventListener('message', event => {
  if (event.data === 'use-update') event.waitUntil(self.skipWaiting())
  if ((event.data==='audit' || event.data==='repair') && event.ports[0]) {
    event.waitUntil(audit(event.data==='repair').catch(()=>false).then(ok=>event.ports[0].postMessage(ok)))
  }
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  if (!url.pathname.startsWith(scope.pathname)) return
  const path = '/' + (url.pathname.slice(scope.pathname.length) || 'index.html')
  if (!Object.hasOwn(files, path)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const key = resource(path)
    const cached = await cache.match(key)
    if (cached) return cached
    const response = await fetch(key, { integrity: files[path], redirect: 'error', credentials: 'omit' })
    if (response.ok) await cache.put(key, response.clone())
    return response
  })())
})
