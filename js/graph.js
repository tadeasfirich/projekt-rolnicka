// Přihlášení (MSAL) a SharePoint seznamy přes Microsoft Graph.
// Všechno je „nejlepší snaha“: když něco selže, hra jede dál v tabletu a jen se to zkusí znovu.

import { CONFIG, msalConfigured, appBase, isTest } from './config.js';
import { testSp, stavFields } from './testsp.js';

const TEST = isTest();
const TEST_ACCOUNT = { username: 'test@rolnicka.local', name: 'Testovací účet' };

const GRAPH = 'https://graph.microsoft.com/v1.0';
let msal = null, pca = null, account = null;
let loadError = null;

export const auth = {
  get enabled() { return TEST || msalConfigured(); },
  get test() { return TEST; },
  get account() { return account; },
  get email() { return (account?.username || '').toLowerCase(); },
  get name() { return account?.name || account?.username || ''; },
  get loadError() { return loadError; },
  // Přihlášení proběhlo v prohlížeči, ale tahle otevřená aplikace o něm ještě neví: načíst účet znovu.
  async recheck() {
    if (TEST || account || !auth.enabled) return account;
    pca = null;
    return casLimit(initAuth(), 10000).catch(() => null);
  },
  needsLogin: false, // tichá obnova přihlášení nevyšla – učitel musí tablet přihlásit znovu
};

const casLimit = (p, ms) => Promise.race([p, new Promise((_, no) => { setTimeout(() => no(Object.assign(new Error('Bez připojení'), { offline: true })), ms); })]);

// Adresa přesměrování: složka aplikace (tablet) nebo centrala.html. Obě musí být v Entra ID.
function redirectUri() {
  const page = location.pathname.split('/').pop();
  return appBase() + (page === 'centrala.html' ? 'centrala.html' : '');
}

async function loadMsal() {
  if (pca) return pca;
  msal = await import(CONFIG.cdn.msal);
  pca = new msal.PublicClientApplication({
    auth: {
      clientId: CONFIG.msal.clientId,
      authority: `https://login.microsoftonline.com/${CONFIG.msal.tenantId}`,
      redirectUri: redirectUri(),
      navigateToLoginRequestUrl: false,
    },
    cache: { cacheLocation: 'localStorage' },
  });
  await pca.initialize();
  return pca;
}

// Spustit hned po načtení stránky. Vrací účet nebo null; nikdy nevyhodí chybu.
export async function initAuth() {
  if (TEST) { account = TEST_ACCOUNT; return account; }
  if (!auth.enabled) return null;
  try {
    const p = await loadMsal();
    const res = await p.handleRedirectPromise();
    if (res?.account) account = res.account;
    if (!account) account = p.getActiveAccount() || p.getAllAccounts()[0] || null;
    if (account) p.setActiveAccount(account);
    loadError = null;
    return account;
  } catch (e) {
    loadError = e;
    return null;
  }
}

export async function login(extraScopes = []) {
  if (TEST) { account = TEST_ACCOUNT; return; }
  const p = await loadMsal();
  await p.loginRedirect({ scopes: [...CONFIG.scopes, ...extraScopes], prompt: 'select_account' });
}

export async function logout() {
  if (TEST) return;
  const p = await loadMsal();
  await p.logoutRedirect({ account, postLogoutRedirectUri: redirectUri() });
}

// Tichý token. Nikdy nepřesměrovává sám od sebe (to by tabletu uprostřed hry zmizela obrazovka).
export async function token(scopes = CONFIG.scopes) {
  if (TEST) return 'test';
  if (!account) { const e = new Error('Nepřihlášeno'); e.code = 'login'; throw e; }
  const p = await casLimit(loadMsal(), 10000);
  try {
    const r = await casLimit(p.acquireTokenSilent({ scopes, account }), 12000); // Microsoft se občas neozve vůbec
    auth.needsLogin = false;
    return r.accessToken;
  } catch (e) {
    if (e.offline) throw e;
    if (e instanceof msal.InteractionRequiredAuthError) {
      auth.needsLogin = true;
      const err = new Error('Přihlášení vypršelo'); err.code = 'login'; throw err;
    }
    // bez sítě, nebo jiná chyba přihlášení (např. chybí adresa přesměrování v Entra ID)
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const err = new Error(offline ? 'Bez připojení' : `Přihlášení k Microsoftu selhalo (${e.errorCode || e.message})`);
    err.offline = offline; throw err;
  }
}

export async function tokenInteractive(scopes) {
  const p = await loadMsal();
  try { return (await p.acquireTokenSilent({ scopes, account })).accessToken; } catch {
    await p.acquireTokenRedirect({ scopes, account });
    return new Promise(() => {});
  }
}

async function graph(path, { method = 'GET', body, headers = {}, timeout = 8000, scopes } = {}) {
  const tk = await token(scopes);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res, text = '';
  try {
    res = await fetch(path.startsWith('http') ? path : GRAPH + path, {
      method,
      signal: ctrl.signal,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${tk}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    text = await res.text(); // pod stejným limitem: na slabé Wi-Fi se umí zaseknout i půlka odpovědi
  } catch {
    const e = new Error('Bez připojení'); e.offline = true; throw e;
  } finally { clearTimeout(timer); }
  if (!res.ok) {
    let msg = String(res.status);
    try { msg = JSON.parse(text).error?.message || msg; } catch { /* nic */ }
    if (res.status === 404) forgetIds(); // seznam mohl někdo smazat a založit znovu: příště se najde podle názvu
    const e = new Error(friendly(res.status, msg)); e.status = res.status; throw e;
  }
  return text ? JSON.parse(text) : null;
}

function friendly(status, msg) {
  if (status === 401) return 'Přihlášení vypršelo';
  if (status === 403) return 'Účet nemá k SharePointu přístup (potřebuje právo „Upravovat“ na webu)';
  if (status === 404) return 'Web nebo seznam v SharePointu nenalezen';
  if (status === 429) return 'SharePoint je přetížený, zkouším znovu';
  return `SharePoint: ${msg}`;
}

// ---------- web a seznamy ----------

const cacheKey = (k) => `rolnicka-sp:${CONFIG.sharepoint.hostname}${CONFIG.sharepoint.sitePath}:${k}`;
let siteId = CONFIG.sharepoint.siteId || null;
const listIds = {};
function forgetIds() {
  siteId = CONFIG.sharepoint.siteId || null;
  for (const k of Object.keys(listIds)) delete listIds[k];
  try { for (const k of ['site', 'list-stav', 'list-odpovedi']) localStorage.removeItem(cacheKey(k)); } catch { /* nic */ }
}

async function site() {
  if (siteId) return siteId;
  try { siteId = localStorage.getItem(cacheKey('site')); } catch { /* nic */ }
  if (siteId) return siteId;
  const s = await graph(`/sites/${CONFIG.sharepoint.hostname}:${CONFIG.sharepoint.sitePath}?$select=id`);
  siteId = s.id;
  try { localStorage.setItem(cacheKey('site'), siteId); } catch { /* nic */ }
  return siteId;
}

async function listId(which) {
  if (listIds[which]) return listIds[which];
  try { const c = localStorage.getItem(cacheKey('list-' + which)); if (c) return (listIds[which] = c); } catch { /* nic */ }
  const sid = await site();
  const name = CONFIG.sharepoint.lists[which];
  const r = await graph(`/sites/${sid}/lists?$select=id,displayName&$top=200`);
  const l = r.value.find((x) => x.displayName === name);
  if (!l) { const e = new Error(`Seznam „${name}“ v SharePointu chybí`); e.status = 404; e.missingList = true; throw e; }
  listIds[which] = l.id;
  try { localStorage.setItem(cacheKey('list-' + which), l.id); } catch { /* nic */ }
  return l.id;
}

const STAV_FIELDS = 'Title,Hra,Trida,Faze,Rozsifrovano,Start,Potvrzeni,Poznamka,SvolaniId,Zachrana';

function stavRow(item) {
  const f = item.fields || {};
  let zachrana = [];
  try { zachrana = f.Zachrana ? JSON.parse(f.Zachrana) : []; } catch { /* nic */ }
  return {
    itemId: item.id,
    created: item.createdDateTime,
    hra: f.Hra || '',
    trida: String(f.Trida ?? ''),
    faze: f.Faze || 'priprava',
    rozsifrovano: f.Rozsifrovano === 'ano',
    start: f.Start || null,
    potvrzeni: f.Potvrzeni || '',
    svolaniId: f.SvolaniId || '',
    zachrana,
  };
}

export { stavFields };

const realSp = {
  // jeden malý dotaz na jeden řádek – tablety ho volají každé 3 s
  async getGame(itemId) {
    const sid = await site(); const lid = await listId('stav');
    const it = await graph(`/sites/${sid}/lists/${lid}/items/${itemId}?$select=id,createdDateTime&$expand=fields($select=${STAV_FIELDS})`, { timeout: 4500 });
    return stavRow(it);
  },
  // nejnovější hra, která neskončila
  async activeGame() {
    const sid = await site(); const lid = await listId('stav');
    const r = await graph(`/sites/${sid}/lists/${lid}/items?$select=id,createdDateTime&$expand=fields($select=${STAV_FIELDS})&$top=200`);
    const rows = r.value.map(stavRow).filter((x) => x.hra && x.faze !== 'konec');
    rows.sort((a, b) => String(b.created).localeCompare(String(a.created)));
    return rows[0] || null;
  },
  async allGames() {
    const sid = await site(); const lid = await listId('stav');
    const r = await graph(`/sites/${sid}/lists/${lid}/items?$select=id,createdDateTime&$expand=fields($select=${STAV_FIELDS})&$top=200`);
    return r.value.map(stavRow);
  },
  async createGame(s) {
    const sid = await site(); const lid = await listId('stav');
    const it = await graph(`/sites/${sid}/lists/${lid}/items`, { method: 'POST', body: { fields: stavFields(s) } });
    return it.id;
  },
  async updateGame(itemId, fields) {
    const sid = await site(); const lid = await listId('stav');
    await graph(`/sites/${sid}/lists/${lid}/items/${itemId}/fields`, { method: 'PATCH', body: fields });
  },
  async addAnswer(fields) {
    const sid = await site(); const lid = await listId('odpovedi');
    await graph(`/sites/${sid}/lists/${lid}/items`, { method: 'POST', body: { fields } });
  },
  async answers(hra) {
    const sid = await site(); const lid = await listId('odpovedi');
    const sel = 'Title,Trida,Hra,Tym,Stanoviste,Varianta,Spravne,Odpovedi,Dilek,Napoveda,Pokusy,Cas';
    const out = [];
    let url = `/sites/${sid}/lists/${lid}/items?$expand=fields($select=${sel})&$filter=fields/Hra eq '${String(hra).replace(/'/g, "''")}'&$top=500`;
    while (url) {
      const r = await graph(url, { headers: { Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly' } });
      out.push(...r.value.map((x) => x.fields));
      url = r['@odata.nextLink'] || null;
    }
    return out;
  },
  // Založí oba seznamy (potřebuje oprávnění Sites.Manage.All – jen učitel z centrály)
  async ensureLists() {
    const scopes = CONFIG.manageScopes;
    await tokenInteractive([...CONFIG.scopes, ...scopes]);
    const sid = await site();
    const r = await graph(`/sites/${sid}/lists?$select=id,displayName&$top=200`, { scopes });
    const have = new Set(r.value.map((x) => x.displayName));
    const txt = (name) => ({ name, text: {} });
    const multi = (name) => ({ name, text: { allowMultipleLines: true, linesForEditing: 6, textType: 'plain' } });
    const num = (name) => ({ name, number: {} });
    const dt = (name) => ({ name, dateTime: { format: 'dateTime' } });
    const defs = {
      odpovedi: [txt('Trida'), txt('Hra'), num('Tym'), txt('Stanoviste'), txt('Varianta'), txt('Spravne'),
        multi('Odpovedi'), txt('Dilek'), txt('Napoveda'), num('Pokusy'), dt('Cas')],
      stav: [txt('Hra'), txt('Trida'), txt('Faze'), txt('Rozsifrovano'), dt('Start'), multi('Potvrzeni'),
        multi('Poznamka'), txt('SvolaniId'), multi('Zachrana')],
    };
    const created = [];
    for (const which of ['odpovedi', 'stav']) {
      const name = CONFIG.sharepoint.lists[which];
      if (have.has(name)) continue;
      await graph(`/sites/${sid}/lists`, {
        method: 'POST', scopes, timeout: 30000,
        body: { displayName: name, columns: defs[which], list: { template: 'genericList' } },
      });
      created.push(name);
    }
    return created;
  },
};

export const sp = TEST ? testSp : realSp;
