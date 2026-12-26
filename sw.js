// This build's shell only. API responses and post data must never enter Cache Storage.
const scope = new URL(self.registration.scope)
const prefix = scope.pathname === '/' ? 'emberbyte-shell-' : 'emberbyte-device-'+encodeURIComponent(scope.pathname)+'-'
const resource = path => new URL(path.slice(1), scope).href
const cacheName = prefix + '456fa0cd33bcc76c90ff'
const files = {"/app.webmanifest":"sha256-w9IfWkZh/cD8dvmDNeOM/FsDZaWuBmfL6HJ4HyI7pSw=","/apple-touch-icon.png":"sha256-qWZ782stliBF8a8hBVWwxXKU7BicLIQp81W0ocj2wDo=","/assets/curve-l8Qred1g.js":"sha256-IdGfYr2A5qMXVQPdqeirPI0Z9WhwA/37Xpl2hN3tIkE=","/assets/device-queue-COXCRr6N.js":"sha256-ST6l2zI/58Sx/50zSrpWhn6C6GUrrqOrEihs30Txov4=","/assets/device-relays-C2MPgBrw.js":"sha256-vX/wbxeSpiJgiyL9EzHbQjs+Q02wSedWLJiGTxkylgA=","/assets/emberbyte-DLITCmik.png":"sha256-Us1Dv0wvKytzuG2gAyRt4fbKvm3aj2tDxKNkM5xbDTQ=","/assets/envelope-BGd-gIU3.js":"sha256-h0PCTKKEhhASCVqLoc7PTqG+5ZIJ4m9/xkylTnlPNz0=","/assets/hills-hsQGIsHO.svg":"sha256-6vV18o4XBVlYpIpaSiFNyMUPElnU1synY0AYj2iboxk=","/assets/index-BFFCW625.js":"sha256-7WITS+6ibKyGn9J3XN8vs4Us2uXjIy16/rZOztxdY+o=","/assets/index-DqwHTQfd.css":"sha256-aBO58sDL1RCjDnh+cwRF4k/7d/hk9ot8hDuU7Hqe6QE=","/assets/journal-BLUfSOET.js":"sha256-MV24ozOtU67YHbZfjuWFhzfIB+A3DedLXMdxDicnIwk=","/assets/journal-cache-BMFehgQt.js":"sha256-KevRe1Ea5Okb/f0UN+PS5KjsiyiPgnyThrVgsfv6VYY=","/assets/jsQR-DSRrOXwj.js":"sha256-A3s2qVFQlJ815jTNBoqtdliTB1YjX9AgEqEhhu2ZgEE=","/assets/portable-DOGaXMxB.js":"sha256-WAUFC8IwNaGdjUCmdUSxQliILGm8l8tahN1ulgMt03s=","/assets/release-afbGxT3S.js":"sha256-sGRB7uSVDBMvbqmdn2ZZpmtlzDc4IslHh+HFwroUtu4=","/assets/releases-D7aOvzmb.js":"sha256-yw2APkCK9XPBJZLcXE7H+UdnZga9JQnICoJz4UK4IhI=","/icon-192.png":"sha256-xnol8+avWKlSw1hVALFaa/Ak3PRMd+dYyEjXOPBct6k=","/icon-512.png":"sha256-Lvdd/G4+b4hUhF6LQFgLgaNtgyhCUPAJ/sajUi6fc3A=","/index.html":"sha256-wDXfy7cpXmLJcTruLQXhciRsWR1WpGQ64ymnC3iGWhY=","/maskable-512.png":"sha256-AV1o2ZRxtTAGL9UaDgYQ2o0MTPnWgYJZ9QU0NmMKP00="}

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
