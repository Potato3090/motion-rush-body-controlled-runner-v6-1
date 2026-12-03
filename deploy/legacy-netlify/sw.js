// Deploy only to the previous v6.1 origin. Never delete its offline cache.
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    // Let Netlify redirect online. The previous installed game still opens offline.
    event.respondWith((async () => {
      try {
        return await fetch(request, { cache: 'no-store' })
      } catch {
        return await caches.match(new URL('/index.html', url), { ignoreSearch: true }) ?? Response.error()
      }
    })())
  } else {
    event.respondWith((async () => (
      await caches.match(request, { ignoreSearch: true }) ?? fetch(request)
    ))())
  }
})
