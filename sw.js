// Service worker: aplikace se otevře i bez sítě. Stav hry a frontu řeší aplikace (IndexedDB), ne tady.
// Všechny vlastní soubory (i data/*.json) se berou nejdřív ze sítě, ať změna na poslední chvíli hned platí;
// mezipaměť je jen záloha při výpadku. Při nové verzi zvyš VERSION.

const VERSION = 'rolnicka-v11';
// GitHub Pages drží soubory 10 minut v mezipaměti (i na své síti). Dotaz ?v=<verze> ji obejde,
// takže se po nasazení nikdy nesmíchá nový app.js se starým ui.js.
const fresh = (u) => { const x = new URL(u, self.location.href); if (!/\.(png|jpe?g|svg)$/.test(x.pathname)) x.searchParams.set('v', VERSION); return x.href; };
const FILES = [
  './', 'index.html', 'centrala.html', 'qr.html', 'plakaty.html', 'manifest.webmanifest', 'css/styles.css',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/centrala.js', 'js/config.js', 'js/caesar.js', 'js/game.js', 'js/content.js', 'js/store.js',
  'js/graph.js', 'js/sync.js', 'js/ui.js', 'js/scanner.js', 'js/views/ukol.js', 'js/views/finale.js', 'js/vendor/qrcode.js', 'js/views/mapa.js', 'js/mapa-spanelsko.js', 'js/mapa-evropa.js', 'js/testsp.js',
  'data/cil.json', 'data/stanoviste.json', 'data/img/medvedi-1.jpg', 'data/img/medvedi-2.jpg',
  'data/img/poleno-tio.jpg', 'data/img/poleno-tio-2.jpg', 'data/img/caganer.jpg', 'data/img/caganer-betlem.jpg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => Promise.all(FILES.map((f) => fetch(fresh(f), { cache: 'no-cache' }).then((r) => { if (r.ok) return c.put(f, r); return null; }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'rolnicka-cdn').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Microsoft (přihlášení, Graph, SharePoint) nikdy necachujeme
  if (/microsoftonline|graph\.microsoft|sharepoint\.com|msauth|live\.com|svc\.ms/.test(url.hostname)) return;

  if (url.origin === location.origin) {
    e.respondWith(fetch(fresh(req.url), { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
    return;
  }
  // knihovna přihlášení a písmo: mezipaměť napřed
  if (/(cdn|fastly)\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) {
    e.respondWith(caches.open('rolnicka-cdn').then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }))));
  }
});
