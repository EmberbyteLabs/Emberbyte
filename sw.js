// This build's shell only. API responses and post data must never enter Cache Storage.
const scope = new URL(self.registration.scope)
const prefix = scope.pathname === '/' ? 'emberbyte-shell-' : 'emberbyte-device-'+encodeURIComponent(scope.pathname)+'-'
const resource = path => new URL(path.slice(1), scope).href
const cacheName = prefix + 'e9ed2e032b0ea4c4c0b7'
const files = {"/app.webmanifest":"sha256-w9IfWkZh/cD8dvmDNeOM/FsDZaWuBmfL6HJ4HyI7pSw=","/apple-touch-icon.png":"sha256-qWZ782stliBF8a8hBVWwxXKU7BicLIQp81W0ocj2wDo=","/assets/curve-l8Qred1g.js":"sha256-IdGfYr2A5qMXVQPdqeirPI0Z9WhwA/37Xpl2hN3tIkE=","/assets/device-queue-Bzr1r8fK.js":"sha256-4QVAZU/uZYbH9RFkCJHZIkyYOWotuHdgPIwT5pr7Tls=","/assets/device-relays-B0RlvDom.js":"sha256-p+M7VndlPls1s/jeHYLUT/AID5jVVKLdkK1h81o5ArM=","/assets/emberbyte-DLITCmik.png":"sha256-Us1Dv0wvKytzuG2gAyRt4fbKvm3aj2tDxKNkM5xbDTQ=","/assets/envelope-CqLjko3F.js":"sha256-Tto7vfhIWICDzttmn9ad52fFtkW8y37nEii8SHfe5jw=","/assets/hills-hsQGIsHO.svg":"sha256-6vV18o4XBVlYpIpaSiFNyMUPElnU1synY0AYj2iboxk=","/assets/index-BjsX2xVe.css":"sha256-zduLV7OLobohLMPIC5rcAfyDUJ3TFMYCchgKUPv1I7M=","/assets/index-CRDpb63w.js":"sha256-//NDxA1MfSJofX9IfSBCdpCRjCPI/Ep4T45X+BuhBuc=","/assets/jsQR-Bw4T_YgT.js":"sha256-L5VV6LHSFxgF7tNF66iCVj/SgSE4f1Ddp5T8Qn6ETwo=","/assets/portable-DOGaXMxB.js":"sha256-WAUFC8IwNaGdjUCmdUSxQliILGm8l8tahN1ulgMt03s=","/assets/releases-Co_WQ1PW.js":"sha256-dgF2/7HjENvH1cBeikRw4qEnZxzy0wl8H6nHASiIvqk=","/icon-192.png":"sha256-xnol8+avWKlSw1hVALFaa/Ak3PRMd+dYyEjXOPBct6k=","/icon-512.png":"sha256-Lvdd/G4+b4hUhF6LQFgLgaNtgyhCUPAJ/sajUi6fc3A=","/index.html":"sha256-JHJRi8zuMGtzptIhDesXFZqIfYv3/eUOyb5I6a4kZ5w=","/maskable-512.png":"sha256-AV1o2ZRxtTAGL9UaDgYQ2o0MTPnWgYJZ9QU0NmMKP00="}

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

self.addEventListener('message', event => {
  if (event.data === 'use-update') event.waitUntil(self.skipWaiting())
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
