'use strict';
const CACHE_NAME = 'spor-pwa-v5-2-8546b03ad3';
// The hosting provider redirects /index.html to /. Install only the canonical
// document so this expected redirect cannot prevent offline installation.
const CORE = ['/', '/app.js', '/styles.css', '/data/telegram-workouts.json', '/manifest.webmanifest', '/icons/apple-touch-icon.png', '/icons/icon-192.png', '/icons/icon-512.png'];
const TYPES = {
  '/': ['text/html'], '/index.html': ['text/html'], '/app.js': ['text/javascript', 'application/javascript'],
  '/styles.css': ['text/css'], '/data/telegram-workouts.json': ['application/json'],
  '/manifest.webmanifest': ['application/manifest+json', 'application/json'],
  '/icons/apple-touch-icon.png': ['image/png'], '/icons/icon-192.png': ['image/png'], '/icons/icon-512.png': ['image/png']
};
const ORIGIN = self.location.origin;
const SECURE = self.location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);
function valid(response, pathname) {
  if (!response || !response.ok || response.status !== 200 || response.redirected || !response.url || !['basic', 'default'].includes(response.type)) return false;
  const finalURL = new URL(response.url);
  const mime = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  return finalURL.origin === ORIGIN && finalURL.pathname === pathname && !finalURL.search && TYPES[pathname].includes(mime);
}
async function download(pathname) {
  const response = await fetch(new Request(new URL(pathname, ORIGIN), { cache: 'no-store', credentials: 'same-origin', redirect: 'error' }));
  if (!valid(response, pathname)) throw new Error('Geçersiz uygulama kaynağı: ' + pathname);
  if (pathname === '/' || pathname === '/index.html') {
    // Some private hosts serve their login page as 200 HTML at the original URL.
    // Require this app's boot assets as well as URL/MIME before caching HTML.
    const html = await response.clone().text();
    if (!/<script\b[^>]*\bsrc=["']\/?app\.js["']/i.test(html) ||
        !/<link\b[^>]*\bhref=["']\/?styles\.css["']/i.test(html) ||
        !/<link\b[^>]*\bhref=["']\/manifest\.webmanifest["']/i.test(html)) {
      throw new Error('Uygulama yerine giriş veya hata sayfası döndü');
    }
  }
  return response;
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (!SECURE) throw new Error('HTTPS veya localhost gerekli');
    // Fetch and validate EVERY resource before touching the live cache.
    let responses;
    try { responses = await Promise.all(CORE.map(download)); }
    catch(error) {
      if(typeof self.clients.matchAll==='function') {
        const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
        for(const client of clients)client.postMessage({type:'PWA_INSTALL_ERROR',message:String(error?.message || error)});
      }
      throw error;
    }
    const cache = await caches.open(CACHE_NAME);
    try { for (let i = 0; i < CORE.length; i++) await cache.put(CORE[i], responses[i].clone()); }
    catch (error) { await caches.delete(CACHE_NAME); throw error; }
    // Deliberately wait for an explicit SKIP_WAITING message to update a running app.
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('spor-pwa-') && key !== CACHE_NAME) await caches.delete(key);
    await self.clients.claim();
  })());
});
async function cached(pathname) {
  const cache = await caches.open(CACHE_NAME);
  const response = await cache.match(pathname);
  return valid(response, pathname) ? response : undefined;
}
function unavailable() { return new Response('Çevrimdışı uygulama henüz hazır değil.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
self.addEventListener('fetch', event => {
  if (!SECURE || event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const assetPath = url.pathname === '/index.html' ? '/' : url.pathname;
  if (url.origin !== ORIGIN || url.search || !CORE.includes(assetPath)) return;
  // A version is an immutable unit. Only a fully installed worker supplies new assets.
  event.respondWith((async () => (await cached(assetPath)) || unavailable())());
});
self.addEventListener('message', event => {
  if (!SECURE) return;
  if (event.data?.type === 'SKIP_WAITING') {
    // Only same-origin window clients may activate an already installed worker.
    if (event.source?.type === 'window' && new URL(event.source.url).origin === ORIGIN) event.waitUntil(self.skipWaiting());
  }
  if (event.data?.type === 'CACHE_STATUS') event.waitUntil((async () => {
    const missing = [];
    for (const pathname of CORE) if (!(await cached(pathname))) missing.push(pathname);
    const reply = { type: 'CACHE_STATUS', cacheName: CACHE_NAME, ready: missing.length === 0, missing };
    const target = event.ports?.[0] || event.source;
    target?.postMessage(reply);
  })());
});
