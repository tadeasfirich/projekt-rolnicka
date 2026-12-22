// Service worker: aplikace se otevře i bez sítě. Stav hry a frontu řeší aplikace (IndexedDB), ne tady.
// Vlastní soubory jdou vždy z paměti tabletu, síť hru nikdy nebrzdí.
// PO KAŽDÉ ZMĚNĚ SOUBORŮ ZVYŠ VERSION. Texty v data/*.json a js/config.js se obnoví i bez toho, ale až při druhém otevření.

const VERSION = 'rolnicka-v14';
// GitHub Pages drží soubory 10 minut v mezipaměti (i na své síti). Dotaz ?v=<verze> ji obejde,
// takže se po nasazení nikdy nesmíchá nový app.js se starým ui.js.
const fresh = (u) => { const x = new URL(u, self.location.href); if (!/\.(png|jpe?g|svg|woff2)$/.test(x.pathname)) x.searchParams.set('v', VERSION); return x.href; };
const FILES = [
  './', 'index.html', 'centrala.html', 'qr.html', 'plakaty.html', 'manifest.webmanifest', 'css/styles.css', 'css/pismo.css',
  'css/fonts/carlito-latin-400.woff2', 'css/fonts/carlito-latin-ext-400.woff2', 'css/fonts/carlito-latin-700.woff2', 'css/fonts/carlito-latin-ext-700.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/centrala.js', 'js/config.js', 'js/caesar.js', 'js/game.js', 'js/content.js', 'js/store.js',
  'js/graph.js', 'js/sync.js', 'js/ui.js', 'js/scanner.js', 'js/views/ukol.js', 'js/views/finale.js', 'js/views/reflexe.js', 'js/vendor/qrcode.js', 'js/vendor/jsqr.js', 'js/vendor/jsqr-worker.js',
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

// Aplikace se vždycky otevře hned z paměti tabletu a na síť nečeká. Celá verze se vymění najednou, až když je stažená.
async function zeSite(req, key) {
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(fresh(req.url), { cache: 'no-cache', signal: ctrl.signal });
    if (res.ok) { const c = await caches.open(VERSION); await c.put(key, res.clone()); }
    return res;
  } finally { clearTimeout(timer); }
}

async function ownFile(req, e) {
  const u = new URL(req.url); u.search = ''; u.hash = ''; // ?st=… i ?v=… je pořád tentýž soubor
  const key = u.href;
  if (!new URL(req.url).searchParams.has('obnovit')) { // ?obnovit = samooprava stránky po chybě
    const hit = await (await caches.open(VERSION)).match(key);
    if (hit) {
      // nastavení a texty úkolů se obnoví na pozadí, projeví se při příštím otevření
      if (/\/(data\/[^/]+\.json|js\/config\.js)$/.test(u.pathname)) e.waitUntil(zeSite(req, key).catch(() => {}));
      return hit;
    }
  }
  try {
    const res = await zeSite(req, key);
    if (res.ok) return res;
    return (await caches.match(key)) || res;
  } catch {
    return (await caches.match(key)) || (req.mode === 'navigate' && await caches.match('index.html')) || Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Microsoft (přihlášení, Graph, SharePoint) nikdy necachujeme
  if (/microsoftonline|graph\.microsoft|sharepoint\.com|msauth|live\.com|svc\.ms/.test(url.hostname)) return;

  if (url.origin === location.origin) {
    if (url.searchParams.has('ping')) return; // reflexe: opravdový dotaz na server, žádná paměť
    e.respondWith(ownFile(req, e));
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
