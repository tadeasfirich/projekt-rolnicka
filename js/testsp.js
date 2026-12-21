// Testovací „SharePoint“: totéž rozhraní jako skutečný (graph.js → sp), data v localStorage tohoto prohlížeče.
// Všechny karty se stejnou adresou ho sdílí, takže centrála v jedné kartě svolá tablet v druhé.

// Řádek seznamu Rolnicka_Stav ze stavu hry (stejné pro skutečný i testovací SharePoint)
export function stavFields(s) {
  return {
    Title: s.hra,
    Hra: s.hra,
    Trida: String(s.trida),
    Faze: s.faze,
    Rozsifrovano: s.rozsifrovano ? 'ano' : 'ne',
    ...(s.start ? { Start: s.start } : {}),
    Potvrzeni: s.potvrzeni || '',
    SvolaniId: s.svolaniId || '',
    Zachrana: JSON.stringify(s.zachrana || []),
  };
}


const KEY = 'rolnicka-test-sp';
const OFF = 'rolnicka-test-offline';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || { next: 1, stav: {}, odp: [] }; } catch { return { next: 1, stav: {}, odp: [] }; }
}
function store(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
const wait = () => new Promise((r) => setTimeout(r, 120));

async function guard() {
  await wait();
  if (localStorage.getItem(OFF) === '1') { const e = new Error('Bez připojení (simulovaný výpadek)'); e.offline = true; throw e; }
}

function row(id, it) {
  const f = it.fields;
  let zachrana = [];
  try { zachrana = f.Zachrana ? JSON.parse(f.Zachrana) : []; } catch { /* nic */ }
  return {
    itemId: id, created: it.created, hra: f.Hra || '', trida: String(f.Trida ?? ''), faze: f.Faze || 'priprava',
    rozsifrovano: f.Rozsifrovano === 'ano', start: f.Start || null, potvrzeni: f.Potvrzeni || '',
    svolaniId: f.SvolaniId || '', zachrana,
  };
}

export const testSp = {
  async getGame(itemId) {
    await guard();
    const it = load().stav[itemId];
    if (!it) { const e = new Error('Hra v testovacím SharePointu nenalezena'); e.status = 404; throw e; }
    return row(itemId, it);
  },
  async activeGame() {
    await guard();
    const db = load();
    const rows = Object.entries(db.stav).map(([id, it]) => row(id, it)).filter((x) => x.hra && x.faze !== 'konec');
    rows.sort((a, b) => String(b.created).localeCompare(String(a.created)));
    return rows[0] || null;
  },
  async allGames() {
    await guard();
    return Object.entries(load().stav).map(([id, it]) => row(id, it));
  },
  async createGame(s) {
    await guard();
    const db = load();
    const id = String(db.next++);
    db.stav[id] = { created: new Date().toISOString() + String(db.next).padStart(4, '0'), fields: stavFields(s) };
    store(db);
    return id;
  },
  async updateGame(itemId, fields) {
    await guard();
    const db = load();
    if (db.stav[itemId]) Object.assign(db.stav[itemId].fields, fields);
    store(db);
  },
  async addAnswer(fields) {
    await guard();
    const db = load();
    db.odp.push({ ...fields });
    store(db);
  },
  async answers(hra) {
    await guard();
    return load().odp.filter((x) => x.Hra === hra);
  },
  async ensureLists() { await guard(); return []; },
};

// ---------- ovládání z testovacího panelu ----------
export const testNet = {
  get offline() { return localStorage.getItem(OFF) === '1'; },
  set offline(v) { if (v) localStorage.setItem(OFF, '1'); else localStorage.removeItem(OFF); },
};

export function resetTestBackend() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(OFF);
}

// Přímý zápis do aktivní hry (svolání a rozšifrování z tabletu bez centrály).
export function patchActive(fields) {
  const db = load();
  const rows = Object.entries(db.stav).filter(([, it]) => it.fields.Faze !== 'konec');
  rows.sort((a, b) => String(b[1].created).localeCompare(String(a[1].created)));
  if (!rows.length) return false;
  Object.assign(rows[0][1].fields, fields);
  store(db);
  return true;
}

export function ensureTestGame(trida) {
  const db = load();
  const active = Object.values(db.stav).find((it) => it.fields.Faze !== 'konec');
  if (active) return active.fields.Hra;
  const hra = `TEST-T${trida}-${Date.now().toString(36)}`;
  const id = String(db.next++);
  db.stav[id] = { created: new Date().toISOString(), fields: stavFields({ hra, trida, faze: 'hra', rozsifrovano: false, zachrana: [] }) };
  store(db);
  return hra;
}
