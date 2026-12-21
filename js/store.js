// Úložiště v zařízení (IndexedDB): stav hry a fronta záznamů pro SharePoint.
// Všechno se zapisuje hned – zavření Chromu, vybitý tablet ani restart nic nesmažou.

import { isTest } from './config.js';

const DB_NAME = isTest() ? 'rolnicka-test' : 'rolnicka';
const DB_VER = 2;
const LS = isTest() ? 'rolnicka-test:' : 'rolnicka:';
let dbp = null;
const memory = new Map(); // nouzová záloha, kdyby IndexedDB nešla (anonymní okno apod.)

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VER); } catch { resolve(null); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    if (!db) { reject(new Error('no-idb')); return; }
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

function reqP(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export async function get(key) {
  try {
    const db = await open();
    if (!db) throw new Error('no-idb');
    return await reqP(db.transaction('kv').objectStore('kv').get(key)) ?? null;
  } catch {
    try { const v = localStorage.getItem(LS + key); if (v) return JSON.parse(v); } catch { /* nic */ }
    return memory.has(key) ? structuredClone(memory.get(key)) : null;
  }
}

export async function set(key, value) {
  const plain = JSON.parse(JSON.stringify(value));
  try {
    await tx('kv', 'readwrite', (s) => s.put(plain, key));
  } catch {
    memory.set(key, plain);
    try { localStorage.setItem(LS + key, JSON.stringify(plain)); } catch { /* nic */ }
  }
  try { bc?.postMessage({ key }); } catch { /* nic */ }
}

export async function del(key) {
  try { await tx('kv', 'readwrite', (s) => s.delete(key)); } catch { memory.delete(key); }
  try { localStorage.removeItem(LS + key); } catch { /* nic */ }
}

// ---------- fotky a videa z mini-akcí (jen v tabletu, do SharePointu se neposílají) ----------
const memMedia = new Map();

export async function mediaPut(key, blob) {
  try { await tx('media', 'readwrite', (s) => s.put(blob, key)); } catch { memMedia.set(key, blob); }
}

// → [{ key, blob }] s klíčem začínajícím prefixem
export async function mediaList(prefix) {
  try {
    const db = await open();
    if (!db) throw new Error('no-idb');
    const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
    const st = db.transaction('media').objectStore('media');
    const [keys, vals] = await Promise.all([reqP(st.getAllKeys(range)), reqP(st.getAll(range))]);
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
  try { await tx('queue', 'readwrite', (s) => s.add(it)); } catch { memQueue.push({ ...it, id: memId++ }); }
  notifyQueue();
}

export async function queueAll() {
  try {
    const db = await open();
    if (!db) throw new Error('no-idb');
    return await reqP(db.transaction('queue').objectStore('queue').getAll());
  } catch { return memQueue.slice(); }
}

export async function queuePut(item) {
  try { await tx('queue', 'readwrite', (s) => s.put(item)); } catch { /* paměťová fronta se mění na místě */ }
}

export async function queueDel(id) {
  try { await tx('queue', 'readwrite', (s) => s.delete(id)); } catch {
    const i = memQueue.findIndex((x) => x.id === id); if (i >= 0) memQueue.splice(i, 1);
  }
  notifyQueue();
}

export async function queueClear() {
  try { await tx('queue', 'readwrite', (s) => s.clear()); } catch { memQueue.length = 0; }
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
