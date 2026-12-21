// Centrála učitele: svolání, rozšifrování, přehled týmů, záchranné karty, finále na projektor, nová hra.

import { CONFIG, isTest, testLocked, unlockTest } from './config.js';
import { resetTestBackend } from './testsp.js';
const TEST = isTest();
import * as store from './store.js';
import { h, mount, toast, modal, confirmDialog, pinDialog, downloadBlob, testGate } from './ui.js';
import { loadContent } from './content.js';
import { route, variantOf, splitWord, dilky, TYPE_LABEL, plural } from './game.js';
import { initAuth, auth, login, logout, sp, stavFields } from './graph.js';
import { markOk, markFail, onNet, net } from './sync.js';
import { finaleView } from './views/finale.js';
import { reflexeView } from './views/reflexe.js';

let C = null;
let S = null;            // stav centrály
let answers = [];        // řádky Rolnicka_Odpovedi pro aktuální hru
let answersAt = 0;
let alerted = false;
const root = document.getElementById('app');
const els = {};

function blank() {
  return {
    trida: null, hra: null, itemId: null, faze: 'priprava', rozsifrovano: false, start: null,
    svolaniId: '', zachrana: [], potvrzeni: '', dirty: false, archiveItemId: null,
    tab: 'priprava', finale: { step: 'navod' }, reflexe: {},
  };
}
async function save({ quiet = false, push = false } = {}) {
  if (push) S.dirty = true;
  await store.set('centrala', S);
  if (!quiet) { render(); lastSig = ''; }
  if (push) syncNow();
}
const cls = () => C.classes[(S.hra && S.hraTrida) || S.trida] || null; // třída běžící hry
const prepCls = () => C.classes[S.trida] || C.classes[C.classIds[0]];   // třída vybraná pro novou hru
const isTeacher = () => auth.account && CONFIG.teacherEmails.map((e) => e.toLowerCase()).includes(auth.email);

// ---------- start ----------
async function main() {
  window.__appStarted = true;
  try { sessionStorage.removeItem('rolnicka-healed'); } catch { /* nic */ }
  if (testLocked()) { testGate(root, unlockTest); return; }
  try { C = await loadContent(); } catch (e) {
    mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' }, h('h1', { class: 'title' }, 'Obsah hry se nenačetl'), h('p', null, e.message))));
    return;
  }
  S = { ...blank(), ...((await store.get('centrala')) || {}) };
  if (!S.trida) S.trida = C.classIds[0];
  // Přihlášení nesmí zdržet centrálu: když se Microsoft neozve do 6 s, jde to dál s PINem a účet se doplní později.
  let started = false;
  const signIn = initAuth().then(() => { if (els.pill) renderStatus(); else if (isTeacher() && !started) { started = true; start(); } });
  await Promise.race([signIn, new Promise((r) => { setTimeout(r, 6000); })]);
  if (started) return;

  let unlocked = false;
  try { unlocked = sessionStorage.getItem('rolnicka-centrala') === '1'; } catch { /* nic */ }
  if (!unlocked && !isTeacher()) {
    mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' },
      h('span', { class: 'brand-mark big', 'aria-hidden': 'true' }, h('i')),
      h('div', { class: 'eyebrow' }, CONFIG.schoolName),
      h('h1', { class: 'title' }, 'Centrála mise'),
      h('p', { class: 'sub' }, TEST ? `Testovací režim – PIN je ${CONFIG.pin}.` : 'Jen pro učitele. Přihlaste se školním účtem, nebo zadejte PIN.'),
      h('hr', { class: 'rule' }),
      h('div', { class: 'btn-col' },
        auth.enabled && !TEST ? h('button', { class: 'btn primary wide xl', onclick: () => login() }, h('span', { class: 'ms-logo', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), 'Přihlásit přes Microsoft') : null,
        h('button', { class: 'btn wide', onclick: async () => { if (await pinDialog(CONFIG.pin)) { try { sessionStorage.setItem('rolnicka-centrala', '1'); } catch { /* nic */ } if (!started) { started = true; start(); } } } }, 'Zadat PIN')))));
    return;
  }
  started = true;
  start();
}

function start() {
  buildShell();
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  syncLoop();
  answersLoop();
  setInterval(() => { tickClock(); tickLive(); }, 1000);
  onNet(renderStatus);
}

function buildShell() {
  els.pill = h('span', { class: 'pill' });
  els.acct = h('div', { class: 'topbar-right' });
  els.bar = h('div', { class: 'command' });
  els.clock = h('div', { class: 'clock' });
  els.tabs = h('nav', { class: 'seg main-tabs' });
  els.main = h('main', { class: 'content wide' });
  mount(root, h('div', { class: 'shell centrala' },
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, h('i')), h('span', null, h('b', null, 'Centrála'), els.ctx = h('small'))),
      h('span', { class: 'spacer' }), els.clock, els.pill, els.acct),
    TEST ? h('div', { class: 'testbar' }, h('div', { class: 'testbar-in wide' },
      h('span', { class: 'mark wait', 'aria-hidden': 'true' }),
      h('span', { class: 'grow' }, h('b', null, 'Testovací režim'), ' – místo SharePointu náhrada v tomto prohlížeči. Tablet otevřete v další kartě: '),
      h('a', { class: 'btn small', href: './?test=1', target: '_blank' }, 'Otevřít tablet'))) : null,
    h('div', { class: 'command-wrap' }, els.bar),
    h('div', { class: 'tabs-wrap' }, els.tabs),
    els.main));
}

// ---------- vykreslení ----------
function render() {
  const c = cls();
  els.ctx.textContent = S.hra ? `${c?.label} – ${fazeLabel(S.faze)}` : 'Hra není založená';
  renderStatus();
  renderBar();
  const tabs = [['prehled', 'Přehled'], ['finale', 'Finále'], ['reflexe', 'Reflexe'], ['zachrana', 'Záchranná karta'], ['priprava', 'Příprava']];
  mount(els.tabs, tabs.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(S.tab === id), onclick: () => { S.tab = id; save(); } }, label)));
  document.body.classList.toggle('projector', S.tab === 'finale' || S.tab === 'reflexe');
  document.body.classList.toggle('jen-reflexe', S.tab === 'reflexe'); // při reflexi velitelský pruh nepřekáží
  if (S.tab === 'finale') mount(els.main, finaleView({ content: C, cls: c, st: S, answersByTeam: byTeam(), save: (o) => save(o), onSolved: () => { S.faze = 'finale'; S.dirty = true; syncNow(); } }));
  else if (S.tab === 'reflexe') mount(els.main, reflexeView({ content: C, cls: c, st: S, answersByTeam: byTeam(), stays: stays(), pocetTymu: c.teams, save: (o) => save(o) }));
  else if (S.tab === 'prehled') mount(els.main, viewOverview());
  else if (S.tab === 'zachrana') mount(els.main, viewRescue());
  else mount(els.main, viewPrep());
}

function fazeLabel(f) {
  return { priprava: 'příprava', hra: 'hra běží', svolani: 'svoláno', finale: 'finále', konec: 'konec' }[f] || f;
}

function renderStatus() {
  if (!els.pill) return;
  let mk = 'ok', text = 'Spojeno', cls_ = 'pill';
  if (!auth.enabled) { mk = 'opt'; text = 'Bez SharePointu'; }
  else if (!auth.account || auth.needsLogin) { mk = 'bad'; text = 'Nepřihlášeno'; cls_ += ' warn'; }
  else if (net.offline) { mk = 'wait'; text = 'Bez sítě'; cls_ += ' warn'; }
  else if (S.dirty) { mk = 'wait'; text = 'Odesílám…'; }
  else if (net.error) { mk = 'bad'; text = 'Chyba'; cls_ += ' warn'; }
  els.pill.className = cls_;
  mount(els.pill, h('span', { class: `mark ${mk}`, 'aria-hidden': 'true' }), text);
  els.pill.title = net.error || '';
  mount(els.acct, auth.account
    ? h('button', { class: 'who', title: 'Odhlásit', onclick: async () => { if (await confirmDialog('Odhlásit se?', auth.email, 'Odhlásit')) logout(); } }, h('span', { class: 'who-name' }, auth.name), h('span', { class: 'who-dot', 'aria-hidden': 'true' }))
    : auth.enabled ? h('button', { class: 'btn small', onclick: () => login() }, 'Přihlásit') : null);
}

function confirmedCount() {
  if (!S.svolaniId) return 0;
  const teams = new Set();
  for (const r of answers) {
    if (r.Stanoviste !== '_svolani') continue;
    try { if (JSON.parse(r.Odpovedi || '{}').svolaniId === S.svolaniId) teams.add(Number(r.Tym)); } catch { /* nic */ }
  }
  return teams.size;
}

function renderBar() {
  const c = cls();
  if (!S.hra) { mount(els.bar, h('p', { class: 'muted' }, 'Nejdřív založte hru na kartě Příprava.')); return; }
  const recalled = S.faze === 'svolani' || S.faze === 'finale';
  const conf = confirmedCount();
  mount(els.bar,
    S.faze === 'priprava' ? h('button', { class: 'btn primary xl', onclick: startGame }, 'Spustit odpočet hry') : null,
    recalled
      ? h('button', { class: 'btn xl', onclick: () => { S.faze = 'hra'; save({ push: true }); toast('Svolání zrušeno. Tablety se vrátí do hry.', { action: 'Zpět', onAction: () => { S.faze = 'svolani'; save({ push: true }); } }); } }, 'Zrušit svolání')
      : h('button', {
        class: `btn ${S.faze === 'priprava' ? '' : 'primary '}xl`, onclick: async () => {
          if (!(await confirmDialog(`Opravdu svolat všech ${c.teams} týmů?`, `Všechny tablety přepnou na „${CONFIG.recallText}“ a hra se zamkne.`, 'Svolat všechny'))) return;
          S.faze = 'svolani'; S.svolaniId = Date.now().toString(36); S.tab = S.tab === 'priprava' ? 'prehled' : S.tab;
          save({ push: true });
        },
      }, 'Svolat všechny na základnu'),
    S.rozsifrovano
      ? h('button', { class: 'btn dashed-btn xl', onclick: () => { S.rozsifrovano = false; save({ push: true }); toast('Šifra je zase zašifrovaná.', { action: 'Zpět', onAction: () => { S.rozsifrovano = true; save({ push: true }); } }); } }, 'Zase zašifrovat')
      : h('button', {
        class: 'btn dashed-btn xl', onclick: async () => {
          if (!(await confirmDialog('Opravdu rozšifrovat šifru?', 'Všechny tablety ukážou rozluštěné slovo a projektor zamíchaná rozluštěná slova.', 'Rozšifrovat'))) return;
          S.rozsifrovano = true; save({ push: true });
        },
      }, 'Rozšifrovat šifru'),
    h('div', { class: 'command-status' },
      recalled ? h('span', null, h('span', { class: `mark ${conf >= c.teams ? 'ok' : 'wait'}`, 'aria-hidden': 'true' }), ` Svolání potvrdilo ${conf} z ${c.teams} ${plural(c.teams, 'tabletu', 'tabletů', 'tabletů')}`) : null,
      S.rozsifrovano ? h('span', null, h('span', { class: 'mark ok', 'aria-hidden': 'true' }), ' Rozšifrováno') : null,
      S.dirty ? h('span', { class: 'muted' }, h('span', { class: 'mark wait', 'aria-hidden': 'true' }), ' čeká na odeslání') : null));
}

function startGame() { S.faze = 'hra'; S.start = new Date().toISOString(); save({ push: true }); }

function tickClock() {
  if (!S.start || !['hra', 'svolani'].includes(S.faze)) { els.clock.replaceChildren(); return; }
  const min = (Date.now() - new Date(S.start).getTime()) / 60000;
  const t = Math.max(0, Math.floor(min * 60));
  const txt = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} / ${CONFIG.gameMinutes}:00`;
  els.clock.replaceChildren(h('span', { class: 'num' }, txt));
  if (min >= CONFIG.recallAlertMinute && S.faze === 'hra' && !alerted) {
    alerted = true;
    modal((close) => [h('h2', { class: 'dlg-title' }, 'Čas svolat týmy?'),
      h('p', { class: 'dlg-text' }, `Hra běží ${CONFIG.recallAlertMinute} minut. Centrála sama nic nespouští.`),
      h('button', { class: 'btn primary wide', onclick: () => close() }, 'Rozumím')]);
  }
}

// ---------- přehled ----------
function byTeam() {
  const out = {};
  for (const r of answers.filter((x) => x.Stanoviste && !isEvent(x)).sort(byCas)) {
    const t = Number(r.Tym);
    (out[t] = out[t] || []);
    if (!out[t].some((x) => x.Stanoviste === r.Stanoviste)) out[t].push(r);
  }
  return out;
}

const isEvent = (r) => String(r.Stanoviste || '').startsWith('_');
const byCas = (a, b) => String(a.Cas).localeCompare(String(b.Cas));
const ms = (iso) => new Date(iso).getTime();
const json = (t) => { try { return JSON.parse(t || '{}'); } catch { return {}; } };
// 75 s -> „1:15“, 3725 s -> „1:02:05“
function dur(msec) {
  if (msec == null || !Number.isFinite(msec)) return '–';
  const t = Math.max(0, Math.round(msec / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return t >= 3600 ? `${Math.floor(t / 3600)}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}` : `${Math.floor(t / 60)}:${p(t % 60)}`;
}
// Běžící čas: prvek s data-since se každou sekundu přepíše (tickLive).
const live = (since) => h('span', { class: 'num live', 'data-since': String(since) }, dur(Date.now() - since));
function tickLive() {
  for (const el of document.querySelectorAll('[data-since]')) el.textContent = dur(Date.now() - Number(el.dataset.since));
}

// Časová osa týmu z událostí tabletu: vyrazili (_start), dorazili (_prichod), hotovo (řádek stanoviště).
function timeline(team, done = byTeam()[team] || []) {
  const rows = answers.filter((r) => Number(r.Tym) === team).sort(byCas);
  const startRow = rows.find((r) => r.Stanoviste === '_start');
  const start = startRow ? ms(startRow.Cas) : null;
  const arrived = {};
  for (const r of rows) {
    if (r.Stanoviste !== '_prichod') continue;
    const st = json(r.Odpovedi).st;
    if (st && arrived[st] == null) arrived[st] = ms(r.Cas);
  }
  const steps = [];
  let prev = start;
  for (const d of done) {
    const end = ms(d.Cas);
    const at = arrived[d.Stanoviste] ?? null;
    steps.push({ id: d.Stanoviste, row: d, at, end, travel: at != null && prev != null ? at - prev : null, stay: at != null ? end - at : null });
    prev = end;
  }
  const doneIds = new Set(done.map((d) => d.Stanoviste));
  const next = route(team, C.ids).find((id) => !doneIds.has(id)) || null;
  let status;
  if (!next) status = { kind: 'done', total: start != null && prev != null ? prev - start : null };
  else if (arrived[next] != null) status = { kind: 'at', id: next, since: arrived[next] };
  else if (prev != null) status = { kind: 'go', id: next, since: prev };
  else status = { kind: 'base', id: next };
  return { steps, status, next, start };
}

// čas na každém stanovišti přes celou třídu: { id: [ms, …] } – pro reflexi, bez čísel týmů
function stays() {
  const out = {};
  for (const [t, list] of Object.entries(byTeam())) for (const x of timeline(Number(t), list).steps) if (Number.isFinite(x.stay)) (out[x.id] = out[x.id] || []).push(x.stay);
  return out;
}

function statusCell(tl) {
  const s = tl.status, st = s.id ? C.byId[s.id] : null;
  if (s.kind === 'done') return [h('b', null, 'Hotovo'), ' ', h('span', { class: 'num muted' }, s.total != null ? `za ${dur(s.total)}` : '')];
  if (s.kind === 'base') return [h('span', { class: 'muted' }, 'Na základně')];
  if (s.kind === 'at') return [h('span', { class: 'mark wait', 'aria-hidden': 'true' }), ' ', h('b', null, st.place), h('small', null, 'plní úkol ', live(s.since))];
  return [h('span', { class: 'go-arrow', 'aria-hidden': 'true' }), ' ', h('b', null, st.place), h('small', null, 'na cestě ', live(s.since))];
}

function viewOverview() {
  const c = cls();
  if (!S.hra) return emptyGame();
  const bt = byTeam();
  const doneTotal = Object.values(bt).reduce((s, a) => s + a.length, 0);
  const tls = {};
  const rows = Array.from({ length: c.teams }, (_, i) => i + 1).map((team) => {
    const got = bt[team] || [];
    const tl = tls[team] = timeline(team, got);
    const stay = Object.fromEntries(tl.steps.map((x) => [x.id, x.stay]));
    const doneIds = new Set(got.map((x) => x.Stanoviste));
    return h('tr', { class: 'click', onclick: () => teamDetail(team) },
      h('td', { class: 'n' }, String(team)),
      h('td', { class: 'now' }, statusCell(tl)),
      C.ids.map((id) => {
        const here = tl.status.id === id;
        const mark = doneIds.has(id) ? 'ok' : here && tl.status.kind === 'at' ? 'wait' : 'opt';
        return h('td', { class: 'cell', title: C.byId[id].title },
          h('span', { class: `mark lg ${mark}`, 'aria-hidden': 'true' }),
          here && tl.status.kind === 'go' ? h('span', { class: 'go-arrow sm', 'aria-hidden': 'true' }) : null,
          got.find((x) => x.Stanoviste === id && x.Spravne === 'ne') ? h('small', null, ' z') : null,
          doneIds.has(id) ? h('small', { class: 'num t' }, dur(stay[id])) : here && tl.status.kind === 'at' ? h('small', { class: 't' }, live(tl.status.since)) : null);
      }),
      h('td', { class: 'num' }, got.map((x) => x.Dilek || '–').join(' ') || '–'),
      h('td', { class: 'num' }, `${got.length}/${C.ids.length}`));
  });
  return h('div', { class: 'stack' },
    h('div', null,
      h('div', { class: 'eyebrow' }, `${c.label} – hra ${S.hra}`),
      h('h1', { class: 'title' }, 'Přehled týmů'),
      h('p', { class: 'sub' }, `Hotovo ${doneTotal} z ${c.teams * C.ids.length} stanovišť. Ťuknutím na řádek uvidíte časy a odpovědi týmu.`),
      h('hr', { class: 'rule' })),
    !auth.account ? h('div', { class: 'box dashed' }, 'Centrála není přihlášená, takže data z tabletů nevidí. Finále jde i tak – slova ukážete z cil.json.') : null,
    h('div', { class: 'kpis' },
      kpi(Object.values(bt).filter((a) => a.length >= C.ids.length).length, 'týmů má všech 6'),
      kpi(doneTotal, 'hotových stanovišť'),
      kpi(answers.filter((x) => !isEvent(x) && x.Napoveda === 'ano').length, 'nápověd'),
      kpi(dur(avg(Object.values(tls).flatMap((t) => t.steps.map((x) => x.stay)))), 'průměrně na stanovišti'),
      kpi(answersAt ? new Date(answersAt).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–', 'poslední data')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, h('th', null, 'Tým'), h('th', null, 'Teď'), C.ids.map((id) => h('th', { title: C.byId[id].title }, C.byId[id].place)), h('th', null, 'Dílky'), h('th', null, 'Hotovo'))),
      h('tbody', null, rows),
      h('tfoot', null, h('tr', null, h('td', null), h('td', { class: 'muted' }, 'Průměr na stanovišti'),
        C.ids.map((id) => h('td', { class: 'cell num muted' }, dur(avg(Object.values(tls).flatMap((t) => t.steps.filter((x) => x.id === id).map((x) => x.stay)))))),
        h('td', null), h('td', null))))),
    h('div', { class: 'legend' },
      h('span', null, h('span', { class: 'mark ok' }), 'hotovo, pod tím čas na stanovišti'), h('span', null, h('span', { class: 'mark wait' }), 'právě tam'),
      h('span', null, h('span', { class: 'go-arrow sm' }), 'míří sem'), h('span', null, h('span', { class: 'mark opt' }), 'čeká'), h('span', null, 'z = záchranná karta')),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: exportCsv }, 'Exportovat odpovědi (CSV)')));
}
const avg = (list) => { const v = list.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const kpi = (n, t) => h('div', { class: 'kpi' }, h('b', { class: 'num' }, String(n)), h('span', null, t));

function teamDetail(team) {
  const got = byTeam()[team] || [];
  const tl = timeline(team, got);
  const r = route(team, C.ids);
  const stepBy = Object.fromEntries(tl.steps.map((x) => [x.id, x]));
  const clock = (t) => (t != null ? new Date(t).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : '–');
  modal((close) => [
    h('h2', { class: 'dlg-title' }, `Tým ${team}`),
    h('p', { class: 'dlg-text status-line' }, statusCell(tl), tl.start != null ? h('span', { class: 'muted' }, ` – vyrazili v ${clock(tl.start)}`) : null),
    h('div', { class: 'table-wrap' }, h('table', { class: 'times' },
      h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Stanoviště'), h('th', null, 'Dorazili'), h('th', null, 'Cesta'), h('th', null, 'Na stanovišti'), h('th', null, 'Pokusy'), h('th', null, 'Nápověda'))),
      h('tbody', null, r.map((id, i) => {
        const x = stepBy[id], st = C.byId[id], cur = tl.status.id === id;
        return h('tr', null,
          h('td', { class: 'n' }, String(i + 1)),
          h('td', null, h('span', { class: `mark ${x ? 'ok' : cur && tl.status.kind === 'at' ? 'wait' : 'opt'}`, 'aria-hidden': 'true' }), ' ', h('b', null, st.place), h('small', { class: 'muted' }, ` ${st.title}`)),
          h('td', { class: 'num' }, x ? clock(x.at) : cur && tl.status.kind === 'at' ? clock(tl.status.since) : '–'),
          h('td', { class: 'num' }, x ? dur(x.travel) : cur && tl.status.kind === 'go' ? live(tl.status.since) : '–'),
          h('td', { class: 'num' }, x ? dur(x.stay) : cur && tl.status.kind === 'at' ? live(tl.status.since) : '–'),
          h('td', { class: 'num' }, x ? String(x.row.Pokusy ?? '–') : ''),
          h('td', null, x ? (x.row.Spravne === 'ne' ? 'záchranná karta' : x.row.Napoveda || 'ne') : ''));
      })))),
    h('h3', { class: 'dlg-sub' }, 'Odpovědi'),
    got.length ? null : h('p', { class: 'dlg-text' }, 'Zatím žádné odeslané stanoviště.'),
    got.map((r) => {
      let list = [];
      try { list = JSON.parse(r.Odpovedi || '[]'); } catch { /* nic */ }
      const st = C.byId[r.Stanoviste];
      return h('div', { class: 'answer-block' },
        h('div', { class: 'eyebrow' }, `${st?.place || r.Stanoviste} – ${TYPE_LABEL[st?.type] || ''} – ${r.Varianta}`),
        h('h3', null, st?.title || r.Stanoviste),
        Array.isArray(list) ? list.map((a) => h('div', { class: ['qa', a.volna ? 'free' : ''] }, h('small', { class: 'muted' }, a.otazka), h('p', null, a.odpoved || '–'))) : h('p', { class: 'muted' }, 'Uznáno záchrannou kartou.'),
        h('p', { class: 'small muted' }, `Pokusy ${r.Pokusy ?? '–'}; nápověda ${r.Napoveda || 'ne'}; dílek ${r.Dilek || '–'}`),
        st ? h('p', { class: 'small hint' }, st.teacherNote) : null);
    }),
    h('button', { class: 'btn primary wide', onclick: () => close() }, 'Zavřít'),
  ], { wide: true });
}

function exportCsv() {
  if (!answers.length) { toast('Zatím nejsou žádné odpovědi (nebo centrála není přihlášená).'); return; }
  const head = ['Trida', 'Hra', 'Tym', 'Stanoviste', 'Varianta', 'Spravne', 'Napoveda', 'Pokusy', 'Dilek', 'Dorazili', 'Cas', 'Cesta_s', 'NaStanovisti_s', 'Odpovedi'];
  const steps = {};
  for (const [t, list] of Object.entries(byTeam())) for (const x of timeline(Number(t), list).steps) steps[`${t}|${x.id}`] = x;
  const sec = (v) => (v != null ? Math.round(v / 1000) : '');
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.join(';')];
  for (const r of answers.filter((x) => !isEvent(x))) {
    let odp = r.Odpovedi;
    try { const l = JSON.parse(r.Odpovedi); if (Array.isArray(l)) odp = l.map((a) => `${a.otazka}: ${a.odpoved}`).join(' | '); else odp = 'záchranná karta'; } catch { /* nic */ }
    const x = steps[`${Number(r.Tym)}|${r.Stanoviste}`];
    lines.push([r.Trida, r.Hra, r.Tym, r.Stanoviste, r.Varianta, r.Spravne, r.Napoveda, r.Pokusy, r.Dilek, x?.at != null ? new Date(x.at).toISOString() : '', r.Cas, sec(x?.travel), sec(x?.stay), odp].map(esc).join(';'));
  }
  downloadBlob(`rolnicka-${S.hra}.csv`, new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
}

// ---------- záchranná karta ----------
let rescueTeam = 1, rescueSt = null;
function viewRescue() {
  const c = cls();
  if (!S.hra) return emptyGame();
  const bt = byTeam();
  const done = new Set([...(bt[rescueTeam] || []).map((x) => x.Stanoviste), ...S.zachrana.filter((z) => z.tym === rescueTeam).map((z) => z.st)]);
  const remaining = route(rescueTeam, C.ids).filter((id) => !done.has(id));
  if (!remaining.includes(rescueSt)) rescueSt = remaining[0] || null;
  const st = rescueSt ? C.byId[rescueSt] : null;
  return h('div', { class: 'stack narrow' },
    h('div', null,
      h('div', { class: 'eyebrow' }, 'Když se tým zasekne'),
      h('h1', { class: 'title' }, 'Záchranná karta'),
      h('p', { class: 'sub' }, 'Položte týmu jednu rychlou otázku. Správná odpověď uzná stanoviště a tablet dostane dílek.'),
      h('hr', { class: 'rule' })),
    h('div', { class: 'field' }, h('span', { class: 'muted' }, 'Tým'),
      h('div', { class: 'seg' }, Array.from({ length: c.teams }, (_, i) => i + 1).map((t) => h('button', { type: 'button', 'aria-pressed': String(t === rescueTeam), onclick: () => { rescueTeam = t; rescueSt = null; render(); } }, `Tým ${t}`)))),
    remaining.length
      ? h('div', { class: 'field' }, h('span', { class: 'muted' }, 'Stanoviště'),
        h('div', { class: 'seg' }, remaining.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === rescueSt), onclick: () => { rescueSt = id; render(); } }, C.byId[id].title))))
      : h('div', { class: 'box fill' }, 'Tým má všechna stanoviště hotová.'),
    st ? h('div', { class: 'box fill' }, h('h4', null, 'Otázka'), h('p', { class: 'aunas-text' }, st.rescue)) : null,
    st ? h('button', {
      class: 'btn primary wide xl', onclick: async () => {
        S.zachrana = [...S.zachrana, { tym: rescueTeam, st: rescueSt, at: new Date().toISOString() }];
        await save({ push: true });
        toast(`Tým ${rescueTeam}: ${st.title} uznáno. Tablet to dostane do pár sekund.`);
      },
    }, 'Odpověděli správně') : null,
    h('p', { class: 'hint' }, 'Bez sítě to jde i přímo na tabletu: Učitel – správa tabletu – Záchranná karta.'));
}

// ---------- příprava ----------
function emptyGame() {
  return h('div', { class: 'box dashed empty' }, h('p', null, 'Hra ještě není založená.'),
    h('button', { class: 'btn primary', onclick: () => { S.tab = 'priprava'; save(); } }, 'Založit hru'));
}

function viewPrep() {
  const c = prepCls();
  const spare = c.words.length > c.teams ? c.words.slice(c.teams).map((w, i) => ({ pos: c.teams + i + 1, w: c.cipherWords[c.teams + i] })) : [];
  return h('div', { class: 'stack narrow' },
    h('div', null,
      h('div', { class: 'eyebrow' }, 'Před hrou'),
      h('h1', { class: 'title' }, 'Příprava'),
      h('p', { class: 'sub' }, 'Vyberte třídu a založte novou hru. Předchozí hra zůstane v SharePointu jako archiv.'),
      h('hr', { class: 'rule' })),
    h('div', { class: 'field' }, h('span', { class: 'muted' }, 'Třída'),
      h('div', { class: 'seg' }, C.classIds.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === S.trida), onclick: () => { S.trida = id; save(); } }, C.classes[id].label)))),
    h('div', { class: 'box fill' },
      h('h4', null, `${c.label} – z cil.json`),
      h('p', null, 'Věta: ', h('b', { class: 'num' }, c.sentence)),
      h('p', null, 'Klíč: ', h('b', { class: 'num' }, String(c.shift)), h('span', { class: 'muted' }, ` – ${c.keyHint}`)),
      h('p', null, 'Šifra: ', h('b', { class: 'num' }, c.cipherWords.join(' '))),
      h('p', { class: 'small muted' }, `Poklad: ${c.placeReveal}`)),
    spare.length ? h('div', { class: 'box dashed' }, h('h4', null, 'Slova bez týmu'),
      h('p', null, `Týmů je ${c.teams}, slov ${c.words.length}. Tato slova ukažte sami (Finále – Slova – Ukázat):`),
      spare.map((x) => h('p', { class: 'num' }, `${x.pos}. ${x.w}`))) : null,
    S.hra ? h('div', { class: 'box' }, h('h4', null, 'Aktuální hra'),
      h('p', null, h('b', { class: 'num' }, S.hra), ` – ${cls()?.label || ''} – ${fazeLabel(S.faze)}`),
      S.faze === 'priprava' ? h('button', { class: 'btn primary', onclick: startGame }, 'Spustit odpočet hry') : null) : null,
    h('button', { class: 'btn primary wide xl', onclick: newGame }, `Nová hra – ${c.label}`),
    h('p', { class: 'small muted' }, 'Tablety se přepnou na novou hru až po zadání PINu (nahoře se jim ukáže pruh „Přepnout“).'),
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', null, 'Tisk a nastavení')),
      h('div', { class: 'btn-row' },
        h('a', { class: 'btn', href: 'plakaty.html', target: '_blank' }, 'Plakáty stanovišť k tisku'),
        h('a', { class: 'btn', href: 'qr.html', target: '_blank' }, 'Jen QR kódy'),
        h('a', { class: 'btn', href: './', target: '_blank' }, 'Otevřít tablet'),
        auth.account ? h('button', { class: 'btn', onclick: makeLists }, 'Založit seznamy v SharePointu') : null)),
    TEST ? h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', null, 'Testovací nástroje')),
      h('p', { class: 'small muted' }, 'Bez skutečných tabletů: připíše týmům náhodně hotová stanoviště s dílky, ať jde vyzkoušet přehled, svolání i tabule slov.'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', disabled: !S.hra || undefined, onclick: simulateTeams }, 'Simulovat postup týmů'),
        h('button', { class: 'btn ghost', onclick: async () => { if (await confirmDialog('Vynulovat testovací centrálu?', 'Smaže testovací hry a odpovědi v tomto prohlížeči.', 'Vynulovat')) { await store.wipeAll(); resetTestBackend(); location.reload(); } } }, 'Vynulovat test'),
        h('a', { class: 'btn ghost', href: 'centrala.html' }, 'Ukončit testovací režim'))) : null,
    TEST ? null : h('p', { class: 'small muted' }, `SharePoint: ${CONFIG.sharepoint.hostname}${CONFIG.sharepoint.sitePath}; seznamy ${CONFIG.sharepoint.lists.odpovedi} a ${CONFIG.sharepoint.lists.stav}.`));
}

async function simulateTeams() {
  const c = cls();
  const bt = byTeam();
  const now = Date.now();
  const rnd = (a, b) => (a + Math.random() * (b - a)) * 1000;
  const ev = (team, kind, t, data) => sp.addAnswer({
    Title: `${S.hra} – tým ${team} – ${kind}`, Trida: String(c.id), Hra: S.hra, Tym: team, Stanoviste: kind, Varianta: variantOf(team),
    Spravne: '', Odpovedi: JSON.stringify(data), Dilek: '', Napoveda: 'ne', Pokusy: 0, Cas: new Date(t).toISOString(),
  });
  for (let team = 1; team <= c.teams; team++) {
    const r = route(team, C.ids);
    const got = bt[team] || [];
    const tl = timeline(team, got);
    const pieces = splitWord(c.cipherWords[team - 1] || '', C.ids.length);
    let t = tl.start;
    if (t == null) { t = now - rnd(6 * 60, 22 * 60); await ev(team, '_start', t, { dalsi: r[0] }); }
    else if (tl.steps.length) t = tl.steps[tl.steps.length - 1].end;
    for (let k = got.length; k < r.length; k++) {
      let at = tl.status.kind === 'at' && tl.status.id === r[k] ? tl.status.since : t + rnd(40, 150);
      if (at > now) break;
      if (!(tl.status.kind === 'at' && tl.status.id === r[k])) await ev(team, '_prichod', at, { st: r[k] });
      const end = at + rnd(90, 330);
      if (end > now) break;
      await sp.addAnswer({
        Title: `${S.hra} – tým ${team} – ${r[k]}`, Trida: String(c.id), Hra: S.hra, Tym: team, Stanoviste: r[k], Varianta: variantOf(team),
        Spravne: 'ano', Odpovedi: JSON.stringify([{ otazka: 'Testovací otázka', odpoved: `Simulovaná odpověď týmu ${team}`, volna: true }]),
        Dilek: pieces[k] || '', Napoveda: Math.random() < 0.3 ? 'ano' : 'ne', Pokusy: 1 + Math.floor(Math.random() * 2), Cas: new Date(end).toISOString(),
      });
      t = end; tl.status = {};
    }
  }
  toast('Týmy se posunuly podle času. Přehled se obnoví do pár sekund.');
  S.tab = 'prehled'; save();
}

async function newGame() {
  const c = prepCls();
  if (!(await confirmDialog(`Nová hra – ${c.label}?`, S.hra ? 'Současná hra se ukončí a zůstane v archivu. Centrála začne od nuly s klíčem této třídy.' : 'Založí se nová hra pro tuto třídu.', 'Založit novou hru'))) return;
  if (S.hra) {
    await store.set(`archiv-centrala-${S.hra}`, S);
    if (S.itemId) S.archiveItemId = S.itemId;
  }
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const trida = S.trida;
  const archive = S.archiveItemId;
  S = { ...blank(), trida, hraTrida: trida, archiveItemId: archive, hra: `T${trida}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`, tab: 'prehled' };
  answers = [];
  alerted = false;
  await save({ push: true });
  toast(`Nová hra ${S.hra} je založená.`);
}

async function makeLists() {
  try {
    const made = await sp.ensureLists();
    toast(made.length ? `Založeno: ${made.join(', ')}` : 'Oba seznamy už existují.');
  } catch (e) { toast(`Seznamy se nepodařilo založit: ${e.message}`, { timeout: 8000 }); }
}

// ---------- synchronizace se SharePointem ----------
let syncTimer = null, syncing = false;
function syncNow() { clearTimeout(syncTimer); syncLoop(); }

const snapshot = () => JSON.stringify(stavFields({ ...S, trida: S.hraTrida || S.trida }));

async function syncLoop() {
  clearTimeout(syncTimer);
  if (syncing) { syncTimer = setTimeout(syncLoop, 500); return; }
  syncing = true;
  let failed = false;
  try {
    if (!auth.enabled || !auth.account) return;
    if (S.archiveItemId) {
      try { await sp.updateGame(S.archiveItemId, { Faze: 'konec' }); } catch (e) { if (e.status !== 404) throw e; } // řádek už někdo smazal: nevadí
      S.archiveItemId = null; await save({ quiet: true });
    }
    if (S.hra && !S.itemId && S.dirty) {
      const novy = S, snap = snapshot();
      const id = await sp.createGame({ ...S, trida: S.hraTrida || S.trida });
      novy.itemId = id;
      if (S === novy && snapshot() === snap) S.dirty = false; // mezitím svolané se odešle v dalším kole
      await save({ quiet: true });
    } else if (S.itemId && S.dirty) {
      const snap = snapshot();
      await sp.updateGame(S.itemId, JSON.parse(snap));
      if (snapshot() === snap) S.dirty = false;
      await save({ quiet: true });
    } else if (S.itemId) {
      // druhé zařízení centrály (mobil) mohlo něco změnit
      const id = S.itemId;
      const row = await sp.getGame(id);
      // Než odpověď dorazila, mohl učitel ťuknout na Svolat nebo založit novou hru. Jeho volba má přednost před starými daty.
      if (S.dirty || S.itemId !== id) { /* odešle se v dalším kole */ } else if (row.faze !== S.faze || row.rozsifrovano !== S.rozsifrovano || row.svolaniId !== S.svolaniId || JSON.stringify(row.zachrana) !== JSON.stringify(S.zachrana)) {
        Object.assign(S, { faze: row.faze, rozsifrovano: row.rozsifrovano, svolaniId: row.svolaniId, zachrana: row.zachrana, start: row.start || S.start });
        if (row.faze === 'konec') { S = { ...blank(), trida: S.trida, tab: 'priprava' }; }
        await save({ quiet: true });
      }
    } else if (!S.hra) {
      const a = await sp.activeGame();
      if (a) {
        Object.assign(S, { hra: a.hra, trida: a.trida, hraTrida: a.trida, itemId: a.itemId, faze: a.faze, rozsifrovano: a.rozsifrovano, svolaniId: a.svolaniId, zachrana: a.zachrana, start: a.start, tab: 'prehled' });
        await save({ quiet: true });
        toast(`Připojeno ke hře ${a.hra}.`);
      }
    }
    markOk(); net.error = '';
  } catch (e) {
    failed = true;
    markFail(e);
    if (e.missingList) net.error = e.message;
  } finally {
    syncing = false;
    render2();
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncLoop, S.dirty && !failed ? 700 : 3000);
  }
}

let lastSig = '';
// překreslí jen to, co se mění samo (ne formuláře, do kterých se zrovna píše)
function render2() {
  renderStatus(); renderBar();
  els.ctx.textContent = S.hra ? `${cls()?.label} – ${fazeLabel(S.faze)}` : 'Hra není založená';
  const relevantAnswers = S.tab === 'reflexe' ? (S.reflexe?.step || 'cesta') === 'cesta' : S.tab !== 'finale' || S.finale.step === 'slova';
  const sig = JSON.stringify([S.tab, S.faze, S.rozsifrovano, S.svolaniId, S.zachrana.length, S.hra, relevantAnswers ? answers.length : 0]);
  if (sig === lastSig) return;
  const active = document.activeElement;
  const typing = active && ['INPUT', 'TEXTAREA'].includes(active.tagName);
  if (!typing && !document.querySelector('.overlay')) { lastSig = sig; render(); }
}

async function answersLoop() {
  try {
    if (auth.enabled && auth.account && S.hra) {
      const rows = await sp.answers(S.hra);
      const changed = rows.length !== answers.length;
      answers = rows; answersAt = Date.now();
      const conf = confirmedCount();
      const pot = S.svolaniId ? `${S.svolaniId}: ${conf} z ${cls().teams}` : '';
      // Jen tenhle jeden sloupec: druhé zařízení (mobil) by jinak přepsalo svolání svým starším stavem.
      if (pot !== S.potvrzeni && S.itemId) { S.potvrzeni = pot; await sp.updateGame(S.itemId, { Potvrzeni: pot }); }
      if (changed) render2();
    }
  } catch (e) { markFail(e); }
  setTimeout(answersLoop, 5000);
}

main();
