// Úložiště v zařízení (IndexedDB): stav hry a fronta záznamů pro SharePoint.
// Všechno se zapisuje hned – zavření Chromu, vybitý tablet ani restart nic nesmažou.

import { isTest } from './config.js';

const DB_NAME = isTest() ? 'rolnicka-test' : 'rolnicka';
const DB_VER = 2;
const LS = isTest() ? 'rolnicka-test:' : 'rolnicka:';
let dbp = null;
const memory = new Map(); // nouzová záloha, kdyby IndexedDB nešla (anonymní okno apod.)

// Databáze může v tabletu zamrznout (drží ji uspaná karta) nebo se po návratu z pozadí sama zavřít.
// Proto má každá operace časový limit a po selhání se spojení otevře znovu.
const LIMIT = 2500;
const withLimit = (p, ms = LIMIT) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('idb-timeout')), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});
function dropDb() {
  const old = dbp; dbp = null;
  old?.then((db) => { try { db?.close(); } catch { /* nic */ } });
}

function open() {
  if (dbp) return dbp;
  const mine = new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VER); } catch { resolve(null); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { if (dbp === mine) dbp = null; };
      db.onversionchange = () => { db.close(); if (dbp === mine) dbp = null; };
      resolve(db);
    };
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  dbp = mine;
  return mine;
}

// run(db) → Promise; jeden pokus navíc s čerstvým spojením
async function withDb(run) {
  for (let i = 0; ; i++) {
    try {
      return await withLimit(open().then((db) => { if (!db) throw new Error('no-idb'); return run(db); }));
    } catch (e) {
      dropDb();
      if (i >= 1) throw e;
    }
  }
}

function tx(store, mode, fn) {
  return withDb((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    // zápis, který nestihl limit, se zruší, aby se po druhém pokusu neuložil dvakrát
    const stop = mode === 'readwrite' ? setTimeout(() => { try { t.abort(); } catch { /* už hotovo */ } }, LIMIT - 300) : 0;
    const r = fn(t.objectStore(store));
    t.oncomplete = () => { clearTimeout(stop); resolve(r ? r.result : undefined); };
    t.onerror = () => { clearTimeout(stop); reject(t.error); };
    t.onabort = () => { clearTimeout(stop); reject(t.error || new Error('abort')); };
  }));
}

function reqP(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

// Stav hry je hlavně v localStorage: zapíše se okamžitě a nikdy nečeká na jinou kartu.
// Databáze dostává kopii na pozadí; čte se z ní jen stav uložený starší verzí aplikace.
const S1 = `${LS}s:`;

export async function get(key) {
  try { const v = localStorage.getItem(S1 + key); if (v) return JSON.parse(v); } catch { /* nic */ }
  try {
    const v = await withDb((db) => reqP(db.transaction('kv').objectStore('kv').get(key)));
    if (v !== undefined && v !== null) return v;
  } catch { /* zkusí se zálohy níž */ }
  try { const v = localStorage.getItem(LS + key); if (v) return JSON.parse(v); } catch { /* nic */ }
  return memory.has(key) ? structuredClone(memory.get(key)) : null;
}

export async function set(key, value) {
  const text = JSON.stringify(value);
  const plain = JSON.parse(text);
  let hned = false;
  try { localStorage.setItem(S1 + key, text); hned = true; } catch { /* plné nebo zakázané úložiště */ }
  const kopie = tx('kv', 'readwrite', (s) => s.put(plain, key)).catch(() => { if (!hned) memory.set(key, plain); });
  if (!hned) await kopie;
  try { bc?.postMessage({ key }); } catch { /* nic */ }
}

export async function del(key) {
  try { localStorage.removeItem(S1 + key); localStorage.removeItem(LS + key); } catch { /* nic */ }
  memory.delete(key);
  try { await tx('kv', 'readwrite', (s) => s.delete(key)); } catch { /* nic */ }
}

// ---------- fotky a videa z mini-akcí (jen v tabletu, do SharePointu se neposílají) ----------
const memMedia = new Map();

export async function mediaPut(key, blob) {
  try { await tx('media', 'readwrite', (s) => s.put(blob, key)); } catch { memMedia.set(key, blob); }
}

// → [{ key, blob }] s klíčem začínajícím prefixem
export async function mediaList(prefix) {
  try {
    const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
    const [keys, vals] = await withDb((db) => {
      const st = db.transaction('media').objectStore('media');
      return Promise.all([reqP(st.getAllKeys(range)), reqP(st.getAll(range))]);
    });
    return keys.map((k, i) => ({ key: k, blob: vals[i] }));
  } catch {
    return [...memMedia.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, blob]) => ({ key, blob }));
  }
}

export async function mediaDel(prefix) {
  const list = await mediaList(prefix);
  try { await tx('media', 'readwrite', (s) => { for (const x of list) s.delete(x.key); return null; }); } catch { /* nic */ }
  for (const x of list) memMedia.delete(x.key);
}

export async function wipeAll() {
  try { await tx('kv', 'readwrite', (s) => s.clear()); } catch { /* nic */ }
  try { await tx('queue', 'readwrite', (s) => s.clear()); } catch { /* nic */ }
  try { await tx('media', 'readwrite', (s) => s.clear()); } catch { /* nic */ }
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(LS)) localStorage.removeItem(k); } catch { /* nic */ }
}

// ---------- fronta pro SharePoint ----------
// položka: { id, list: 'odpovedi', fields: {...}, createdAt, tries, lastError }

const memQueue = [];
let memId = 1;

export async function queueAdd(item) {
  const it = { ...item, createdAt: Date.now(), tries: 0 };
  try { await tx('queue', 'readwrite', (s) => s.add(it)); } catch { memQueue.push({ ...it, id: `m${memId++}` }); }
  notifyQueue();
}

export async function queueAll() {
  let disk = [];
  try { disk = await withDb((db) => reqP(db.transaction('queue').objectStore('queue').getAll())); } catch { /* jen paměť */ }
  return [...disk, ...memQueue].sort((a, b) => a.createdAt - b.createdAt);
}

const jenPamet = (id) => String(id).startsWith('m');
export async function queuePut(item) {
  if (jenPamet(item.id)) return; // paměťová fronta se mění na místě
  try { await tx('queue', 'readwrite', (s) => s.put(item)); } catch { /* nevadí, jde jen o počet pokusů */ }
}

export async function queueDel(id) {
  if (jenPamet(id)) { const i = memQueue.findIndex((x) => x.id === id); if (i >= 0) memQueue.splice(i, 1); }
  else await tx('queue', 'readwrite', (s) => s.delete(id));
  notifyQueue();
}

export async function queueClear() {
  memQueue.length = 0;
  try { await tx('queue', 'readwrite', (s) => s.clear()); } catch { /* nic */ }
  notifyQueue();
}

const queueListeners = new Set();
export function onQueue(fn) { queueListeners.add(fn); }
function notifyQueue() { for (const fn of queueListeners) { try { fn(); } catch { /* nic */ } } }

// Víc karet stejné aplikace (QR otevře novou kartu): ostatní karty se dozví o změně.
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(isTest() ? 'rolnicka-test' : 'rolnicka') : null;
export function onExternalChange(fn) {
  if (bc) bc.onmessage = (e) => fn(e.data?.key);
}
