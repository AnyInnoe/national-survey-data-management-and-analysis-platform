const SHELL_CACHE = 'nsdmap-shell-v1'
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      const response = await fetch('/index.html')
      if (!response.ok) throw new Error('Could not fetch the app shell for offline use.')

      const html = await response.clone().text()
      await cache.put('/index.html', response.clone())
      await cache.put('/', response.clone())
      const assetPaths = Array.from(
        html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
        (match) => match[1],
      )
      if (assetPaths.length) await cache.addAll(assetPaths)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith('nsdmap-shell-') && cacheName !== SHELL_CACHE)
          .map((cacheName) => caches.delete(cacheName)),
      ))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) {
            try {
              const cache = await caches.open(SHELL_CACHE)
              await cache.put('/index.html', response.clone())
            } catch (cacheError) {
              console.error('Could not cache the app shell for offline use.', cacheError)
            }
          }
          return response
        })
        .catch(async () => (await caches.match('/index.html')) || caches.match('/')),
    )
    return
  }

  if (['script', 'style', 'image', 'font'].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse
        return fetch(request).then(async (response) => {
          if (response.ok) {
            try {
              const cache = await caches.open(SHELL_CACHE)
              await cache.put(request, response.clone())
            } catch (cacheError) {
              console.error('Could not cache a static app asset for offline use.', cacheError)
            }
          }
          return response
        })
      }),
    )
  }
})
