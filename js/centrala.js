// Centrála učitele: svolání, rozšifrování, přehled týmů, záchranné karty, finále na projektor, nová hra.

import { CONFIG, isTest } from './config.js';
import { resetTestBackend } from './testsp.js';
const TEST = isTest();
import * as store from './store.js';
import { h, mount, toast, modal, confirmDialog, pinDialog, downloadBlob } from './ui.js';
import { loadContent } from './content.js';
import { route, variantOf, splitWord, dilky, TYPE_LABEL, plural } from './game.js';
import { initAuth, auth, login, logout, sp, stavFields } from './graph.js';
import { markOk, markFail, onNet, net } from './sync.js';
import { finaleView } from './views/finale.js';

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
    tab: 'priprava', finale: { step: 'navod' },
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
  try { C = await loadContent(); } catch (e) {
    mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' }, h('h1', { class: 'title' }, 'Obsah hry se nenačetl'), h('p', null, e.message))));
    return;
  }
  S = { ...blank(), ...((await store.get('centrala')) || {}) };
  if (!S.trida) S.trida = C.classIds[0];
  await initAuth();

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
        h('button', { class: 'btn wide', onclick: async () => { if (await pinDialog(CONFIG.pin)) { try { sessionStorage.setItem('rolnicka-centrala', '1'); } catch { /* nic */ } start(); } } }, 'Zadat PIN')))));
    return;
  }
  start();
}

function start() {
  buildShell();
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  syncLoop();
  answersLoop();
  setInterval(tickClock, 1000);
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
  const tabs = [['prehled', 'Přehled'], ['finale', 'Finále'], ['zachrana', 'Záchranná karta'], ['priprava', 'Příprava']];
  mount(els.tabs, tabs.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(S.tab === id), onclick: () => { S.tab = id; save(); } }, label)));
  document.body.classList.toggle('projector', S.tab === 'finale');
  if (S.tab === 'finale') mount(els.main, finaleView({ content: C, cls: c, st: S, answersByTeam: byTeam(), save: (o) => save(o), onSolved: () => { S.faze = 'finale'; S.dirty = true; syncNow(); } }));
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
    recalled
      ? h('button', { class: 'btn xl', onclick: () => { S.faze = 'hra'; save({ push: true }); toast('Svolání zrušeno. Tablety se vrátí do hry.', { action: 'Zpět', onAction: () => { S.faze = 'svolani'; save({ push: true }); } }); } }, 'Zrušit svolání')
      : h('button', {
        class: 'btn primary xl', onclick: async () => {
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
  for (const r of answers.filter((x) => x.Stanoviste && x.Stanoviste !== '_svolani').sort((a, b) => String(a.Cas).localeCompare(String(b.Cas)))) {
    const t = Number(r.Tym);
    (out[t] = out[t] || []);
    if (!out[t].some((x) => x.Stanoviste === r.Stanoviste)) out[t].push(r);
  }
  return out;
}

function viewOverview() {
  const c = cls();
  if (!S.hra) return emptyGame();
  const bt = byTeam();
  const doneTotal = Object.values(bt).reduce((s, a) => s + a.length, 0);
  const rows = Array.from({ length: c.teams }, (_, i) => i + 1).map((team) => {
    const r = route(team, C.ids);
    const got = bt[team] || [];
    const doneIds = new Set(got.map((x) => x.Stanoviste));
    const next = r.find((id) => !doneIds.has(id));
    return h('tr', { class: 'click', onclick: () => teamDetail(team) },
      h('td', { class: 'n' }, String(team)),
      h('td', { class: 'muted' }, variantOf(team)),
      C.ids.map((id) => h('td', { class: 'cell', title: C.byId[id].title },
        h('span', { class: `mark lg ${doneIds.has(id) ? 'ok' : id === next ? 'wait' : 'opt'}`, 'aria-hidden': 'true' }),
        got.find((x) => x.Stanoviste === id && x.Spravne === 'ne') ? h('small', null, ' z') : null)),
      h('td', { class: 'num' }, got.map((x) => x.Dilek || '–').join(' ') || '–'),
      h('td', { class: 'num' }, `${got.length}/${C.ids.length}`));
  });
  return h('div', { class: 'stack' },
    h('div', null,
      h('div', { class: 'eyebrow' }, `${c.label} – hra ${S.hra}`),
      h('h1', { class: 'title' }, 'Přehled týmů'),
      h('p', { class: 'sub' }, `Hotovo ${doneTotal} z ${c.teams * C.ids.length} stanovišť. Řádek týmu ukáže jeho volné odpovědi.`),
      h('hr', { class: 'rule' })),
    !auth.account ? h('div', { class: 'box dashed' }, 'Centrála není přihlášená, takže data z tabletů nevidí. Finále jde i tak – slova ukážete z cil.json.') : null,
    h('div', { class: 'kpis' },
      kpi(Object.values(bt).filter((a) => a.length >= C.ids.length).length, 'týmů má všech 6'),
      kpi(doneTotal, 'hotových stanovišť'),
      kpi(answers.filter((x) => x.Napoveda === 'ano').length, 'nápověd'),
      kpi(answersAt ? new Date(answersAt).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–', 'poslední data')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, h('th', null, 'Tým'), h('th', null, 'Var.'), C.ids.map((id) => h('th', { title: C.byId[id].title }, C.byId[id].place)), h('th', null, 'Dílky'), h('th', null, 'Hotovo'))),
      h('tbody', null, rows))),
    h('div', { class: 'legend' },
      h('span', null, h('span', { class: 'mark ok' }), 'hotovo'), h('span', null, h('span', { class: 'mark wait' }), 'právě tam / na cestě'),
      h('span', null, h('span', { class: 'mark opt' }), 'čeká'), h('span', null, 'z = záchranná karta')),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: exportCsv }, 'Exportovat odpovědi (CSV)')));
}
const kpi = (n, t) => h('div', { class: 'kpi' }, h('b', { class: 'num' }, String(n)), h('span', null, t));

function teamDetail(team) {
  const got = byTeam()[team] || [];
  modal((close) => [
    h('h2', { class: 'dlg-title' }, `Tým ${team} – odpovědi`),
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
  const head = ['Trida', 'Hra', 'Tym', 'Stanoviste', 'Varianta', 'Spravne', 'Napoveda', 'Pokusy', 'Dilek', 'Cas', 'Odpovedi'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.join(';')];
  for (const r of answers.filter((x) => x.Stanoviste !== '_svolani')) {
    let odp = r.Odpovedi;
    try { const l = JSON.parse(r.Odpovedi); if (Array.isArray(l)) odp = l.map((a) => `${a.otazka}: ${a.odpoved}`).join(' | '); else odp = 'záchranná karta'; } catch { /* nic */ }
    lines.push([r.Trida, r.Hra, r.Tym, r.Stanoviste, r.Varianta, r.Spravne, r.Napoveda, r.Pokusy, r.Dilek, r.Cas, odp].map(esc).join(';'));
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
      S.faze === 'priprava' ? h('button', { class: 'btn primary', onclick: () => { S.faze = 'hra'; S.start = new Date().toISOString(); save({ push: true }); } }, 'Spustit odpočet hry') : null) : null,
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
        h('a', { class: 'btn ghost', href: 'centrala.html?test=0' }, 'Ukončit testovací režim'))) : null,
    TEST ? null : h('p', { class: 'small muted' }, `SharePoint: ${CONFIG.sharepoint.hostname}${CONFIG.sharepoint.sitePath}; seznamy ${CONFIG.sharepoint.lists.odpovedi} a ${CONFIG.sharepoint.lists.stav}.`));
}

async function simulateTeams() {
  const c = cls();
  const bt = byTeam();
  for (let team = 1; team <= c.teams; team++) {
    const r = route(team, C.ids);
    const have = (bt[team] || []).length;
    const target = Math.min(r.length, have + 1 + Math.floor(Math.random() * 3));
    const pieces = splitWord(c.cipherWords[team - 1] || '', C.ids.length);
    for (let k = have; k < target; k++) {
      await sp.addAnswer({
        Title: `${S.hra} – tým ${team} – ${r[k]}`, Trida: String(c.id), Hra: S.hra, Tym: team, Stanoviste: r[k], Varianta: variantOf(team),
        Spravne: 'ano', Odpovedi: JSON.stringify([{ otazka: 'Testovací otázka', odpoved: `Simulovaná odpověď týmu ${team}`, volna: true }]),
        Dilek: pieces[k] || '', Napoveda: Math.random() < 0.3 ? 'ano' : 'ne', Pokusy: 1, Cas: new Date(Date.now() + team * 10 + k).toISOString(),
      });
    }
  }
  toast('Týmy se posunuly. Přehled se obnoví do pár sekund.');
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

async function syncLoop() {
  clearTimeout(syncTimer);
  if (syncing) { syncTimer = setTimeout(syncLoop, 500); return; }
  syncing = true;
  try {
    if (!auth.enabled || !auth.account) return;
    if (S.archiveItemId) {
      await sp.updateGame(S.archiveItemId, { Faze: 'konec' });
      S.archiveItemId = null; await save({ quiet: true });
    }
    if (S.hra && !S.itemId && S.dirty) {
      S.itemId = await sp.createGame({ ...S, trida: S.hraTrida || S.trida });
      S.dirty = false; await save({ quiet: true });
    } else if (S.itemId && S.dirty) {
      const snap = JSON.stringify(stavFields({ ...S, trida: S.hraTrida || S.trida }));
      await sp.updateGame(S.itemId, JSON.parse(snap));
      if (JSON.stringify(stavFields({ ...S, trida: S.hraTrida || S.trida })) === snap) S.dirty = false;
      await save({ quiet: true });
    } else if (S.itemId) {
      // druhé zařízení centrály (mobil) mohlo něco změnit
      const row = await sp.getGame(S.itemId);
      if (row.faze !== S.faze || row.rozsifrovano !== S.rozsifrovano || row.svolaniId !== S.svolaniId || JSON.stringify(row.zachrana) !== JSON.stringify(S.zachrana)) {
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
    markFail(e);
    if (e.missingList) net.error = e.message;
  } finally {
    syncing = false;
    render2();
    syncTimer = setTimeout(syncLoop, 3000);
  }
}

let lastSig = '';
// překreslí jen to, co se mění samo (ne formuláře, do kterých se zrovna píše)
function render2() {
  renderStatus(); renderBar();
  els.ctx.textContent = S.hra ? `${cls()?.label} – ${fazeLabel(S.faze)}` : 'Hra není založená';
  const relevantAnswers = S.tab !== 'finale' || S.finale.step === 'slova';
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
      if (pot !== S.potvrzeni && S.itemId) { S.potvrzeni = pot; S.dirty = true; }
      if (changed) render2();
    }
  } catch (e) { markFail(e); }
  setTimeout(answersLoop, 5000);
}

main();
