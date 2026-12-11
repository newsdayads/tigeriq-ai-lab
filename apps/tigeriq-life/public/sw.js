// Network-only worker: never store authenticated HTML, API or account data.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('tigeriq-life-')).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));
