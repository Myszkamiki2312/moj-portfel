const CACHE_PREFIX = 'bloomberg-dashboard-shell-'
const CACHE_NAME = `${CACHE_PREFIX}v2`
const APP_SHELL = ['/', '/icon.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest']

function isCacheable(response) {
  if (!response.ok || [204, 205, 206].includes(response.status)) return false

  const cacheControl = response.headers.get('cache-control') ?? ''
  const vary = response.headers.get('vary') ?? ''
  return !/(?:^|,)\s*no-(?:store|cache)\s*(?:=|,|$)/i.test(cacheControl)
    && !vary.split(',').some(value => value.trim() === '*')
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    const responses = await Promise.all(APP_SHELL.map(async path => {
      const response = await fetch(path)
      if (!response.ok) throw new Error(`Failed to precache ${path}: HTTP ${response.status}`)
      return response
    }))
    await Promise.all(responses.map((response, i) =>
      isCacheable(response) ? cache.put(APP_SHELL[i], response) : undefined
    ))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

async function rememberResponse(cache, request, response) {
  if (cache && isCacheable(response)) {
    // A storage failure should not prevent a working network response from loading.
    await cache.put(request, response.clone()).catch(() => undefined)
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME).catch(() => undefined)
  const cached = await cache?.match(request).catch(() => undefined)
  if (cached) return cached

  const response = await fetch(request)
  await rememberResponse(cache, request, response)
  return response
}

async function networkFirstNavigation(request, pathname) {
  const response = await fetch(request).catch(() => undefined)
  const cache = await caches.open(CACHE_NAME).catch(() => undefined)

  if (!response || response.status >= 500) {
    const shell = await cache?.match('/').catch(() => undefined)
    return shell ?? response ?? Response.error()
  }

  if (pathname === '/') await rememberResponse(cache, '/', response)
  return response
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(request))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request, url.pathname))
  }
})

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let payload
    try { payload = event.data?.json() } catch { /* Use the generic notification below. */ }
    const title = typeof payload?.title === 'string' ? payload.title.trim().slice(0, 120) : ''
    const body = typeof payload?.body === 'string' ? payload.body.trim().slice(0, 500) : ''
    const tag = typeof payload?.tag === 'string' ? payload.tag.trim().slice(0, 128) : ''
    await self.registration.showNotification(title || 'Terminal Rynkowy', {
      body: body || 'Otwórz dashboard, aby sprawdzić alerty cenowe.',
      icon: '/icon-192.png',
      ...(tag ? { tag } : {}),
    })
  })().catch(() => undefined))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/'))
})
