// Service worker: aplikace se otevře i bez sítě. Stav hry a frontu řeší aplikace (IndexedDB), ne tady.
// Vlastní soubory (i data/*.json) se berou nejdřív ze sítě, ať změna na poslední chvíli hned platí.
// Z mezipaměti se vezmou, když síť nejde, server vrátí chybu (404, 503…) nebo neodpoví do TIMEOUT.
// Při nové verzi zvyš VERSION.

const VERSION = 'rolnicka-v13';
const TIMEOUT = 2500;       // déle na server nečekáme, tým stojí u plakátu
const SLOW_PAUSE = 20000;   // po jednom zdržení bere dalších 20 s všechno rovnou z paměti tabletu
// GitHub Pages drží soubory 10 minut v mezipaměti (i na své síti). Dotaz ?v=<verze> ji obejde,
// takže se po nasazení nikdy nesmíchá nový app.js se starým ui.js.
const fresh = (u) => { const x = new URL(u, self.location.href); if (!/\.(png|jpe?g|svg|woff2)$/.test(x.pathname)) x.searchParams.set('v', VERSION); return x.href; };
const FILES = [
  './', 'index.html', 'centrala.html', 'qr.html', 'plakaty.html', 'manifest.webmanifest', 'css/styles.css', 'css/pismo.css',
  'css/fonts/carlito-latin-400.woff2', 'css/fonts/carlito-latin-ext-400.woff2', 'css/fonts/carlito-latin-700.woff2', 'css/fonts/carlito-latin-ext-700.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/centrala.js', 'js/config.js', 'js/caesar.js', 'js/game.js', 'js/content.js', 'js/store.js',
  'js/graph.js', 'js/sync.js', 'js/ui.js', 'js/scanner.js', 'js/views/ukol.js', 'js/views/finale.js', 'js/views/reflexe.js', 'js/vendor/qrcode.js', 'js/vendor/jsqr.js',
  'js/views/mapa.js', 'js/mapa-spanelsko.js', 'js/mapa-evropa.js', 'js/testsp.js',
  'data/cil.json', 'data/stanoviste.json', 'data/img/medvedi-1.jpg', 'data/img/medvedi-2.jpg',
  'data/img/poleno-tio.jpg', 'data/img/caganer.jpg', 'data/img/kocka.jpg', 'data/img/kocka-reykjavik.jpg', 'data/img/mouka.jpg',
];

self.addEventListener('install', (e) => {
  // Buď se uloží úplně všechno, nebo nic: při chybě serveru zůstane v provozu předchozí verze.
  e.waitUntil(caches.open(VERSION)
    .then((c) => Promise.all(FILES.map((f) => fetch(fresh(f), { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`${f}: ${r.status}`);
      return c.put(f, r);
    }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'rolnicka-cdn').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

let slowUntil = 0;

async function ownFile(req) {
  const key = new URL(req.url); key.search = ''; key.hash = ''; // ?st=… i ?v=… je pořád tentýž soubor
  const hit = await caches.match(key.href);
  if (hit && Date.now() < slowUntil) return hit;
  const fromNet = fetch(fresh(req.url), { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(key.href, copy)).catch(() => {}); }
    return res;
  });
  if (!hit) {
    try { return await fromNet; } catch {
      return (req.mode === 'navigate' && await caches.match('index.html')) || Response.error();
    }
  }
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r('late'), TIMEOUT); });
  const res = await Promise.race([fromNet.catch(() => null), late]);
  clearTimeout(timer);
  if (res === 'late') { slowUntil = Date.now() + SLOW_PAUSE; return hit; }
  return res && res.ok ? res : hit;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Microsoft (přihlášení, Graph, SharePoint) nikdy necachujeme
  if (/microsoftonline|graph\.microsoft|sharepoint\.com|msauth|live\.com|svc\.ms/.test(url.hostname)) return;

  if (url.origin === location.origin) {
    if (url.searchParams.has('ping')) return; // reflexe: opravdový dotaz na server, žádná paměť
    e.respondWith(ownFile(req));
    return;
  }
  // knihovna přihlášení: mezipaměť napřed
  if (/(cdn|fastly)\.jsdelivr\.net/.test(url.hostname)) {
    e.respondWith(caches.open('rolnicka-cdn').then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }))));
  }
});
