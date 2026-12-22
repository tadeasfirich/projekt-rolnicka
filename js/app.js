// Tablet týmu: nastavení, rotace stanovišť, úkoly, dílky kódu, svolání a rozšifrování.

import { CONFIG, isTest, testLocked, unlockTest } from './config.js';
import { testNet, patchActive, ensureTestGame, resetTestBackend } from './testsp.js';
import * as store from './store.js';
import { h, mount, toast, modal, ask, confirmDialog, pinDialog, rolnicka, testGate } from './ui.js';
import { loadContent } from './content.js';
import { route, variantOf, splitWord, teamWord, fieldsOf, describeAnswers, keyQuestionFor, MSG, TYPE_LABEL, dilky, wordCount, afterCorrectText } from './game.js';
import { decrypt } from './caesar.js';
import { initAuth, auth, login, logout, sp, stavFields } from './graph.js';
import { startQueue, flush, pill, explain, markOk, markFail, net } from './sync.js';
import { taskView } from './views/ukol.js';
import { openScanner, closeScanner, scannerSupported } from './scanner.js';

let C = null;       // obsah hry
let S = null;       // stav tabletu (IndexedDB 'tablet')
let remoteActive = null; // poslední známá aktivní hra v SharePointu (i když patří jiné třídě)
let flash = null;   // jednorázová hláška na obrazovce „jděte na“
let timers = [];
let preview = null; // testovací náhled úkolu (neukládá se)
const TEST = isTest();

const root = document.getElementById('app');
const els = {};

// ---------- stav ----------
function blank() {
  return {
    trida: null, tym: null, gameId: null, setupAt: null,
    stage: 'setup', current: null,
    done: {}, order: [], arrived: {}, started: null,
    attempts: {}, hintAt: {}, hintUsed: {}, drafts: {}, mini: {},
    remote: null, ackRecall: '', releasedFor: '', localReveal: false, pendingNewGame: null,
  };
}
async function save() { await store.set('tablet', S); }
// Vrací true, když se stav oproti obrazovce opravdu změnil (jiná karta téže aplikace).
async function reload() {
  const before = podpis();
  const ulozeno = await store.get('tablet');
  if (!ulozeno && S?.tym) return false; // úložiště neodpovědělo: rozehranou hru nikdy nezahodit
  S = { ...blank(), ...(ulozeno || {}) };
  return podpis() !== before;
}
// Co je vidět na obrazovce. Změna spojení nebo rozepsané odpovědi v jiné kartě překreslení nestojí.
function podpis() { return S ? JSON.stringify([S.tym, S.trida, S.stage, S.current, S.order, S.pendingNewGame]) : ''; }

const cls = () => (S.trida ? C.classes[S.trida] : null);
const myRoute = () => route(S.tym, C.ids);
const nextStation = () => myRoute().find((id) => !S.done[id]) || null;
const variant = () => variantOf(S.tym);
const isTeacher = () => auth.account && CONFIG.teacherEmails.map((e) => e.toLowerCase()).includes(auth.email);
const askPin = (title) => pinDialog(CONFIG.pin, { skip: isTeacher(), title });

function myPieces() {
  const c = cls(); if (!c) return [];
  return splitWord(teamWord(c, S.tym), CONFIG.stationsCount || C.ids.length);
}

// ---------- start ----------
async function main() {
  window.__appStarted = true;
  try { sessionStorage.removeItem('rolnicka-healed'); } catch { /* nic */ }
  if (testLocked()) { testGate(root, unlockTest); return; }
  try { C = await loadContent(); } catch (e) {
    mount(root, h('main', { class: 'login' }, h('div', { class: 'login-card' },
      h('div', { class: 'eyebrow' }, 'Chyba'), h('h1', { class: 'title' }, 'Obsah hry se nenačetl'),
      h('p', null, e.message), h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Zkusit znovu'))));
    return;
  }
  await reload();
  buildShell();

  // QR naskenovaný fotoaparátem: adresa ?st=<id>
  const params = new URLSearchParams(location.search);
  const scanned = params.get('st');
  if (scanned) {
    params.delete('st');
    history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : '') + location.hash);
  }

  render();
  renderOverlay();
  if (scanned) handleScan(scanned);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  initAuth().then(() => {
    renderPillArea();
    // úvodní obrazovka ukazuje „Přihlásit tablet“ podle stavu přihlášení: po návratu z Microsoftu ji překreslit
    if (!S.tym || S.stage === 'setup') render();
    poll();
  });
  startQueue({ resolveHra });

  // Překreslit jen při skutečné změně: návrat z videa nebo z Google Lens nesmí smazat rozepsanou odpověď ani odskočit nahoru.
  const refresh = async () => { if (await reload()) render({ keepScroll: true }); renderOverlay(); };
  store.onExternalChange((key) => { if (key === 'tablet') refresh(); });
  // Probuzení: aplikace ve vlastním okně po návratu nehlásí vždy stejnou událost, proto se hlídají všechny.
  let naposled = 0;
  const wake = async () => {
    if (document.visibilityState !== 'visible' || Date.now() - naposled < 800) return;
    naposled = Date.now();
    await refresh(); keepAwake();
    if (auth.enabled && !auth.account) { await auth.recheck?.(); renderPillArea(); if (!S.tym || S.stage === 'setup') render(); }
    pollNow();
  };
  document.addEventListener('visibilitychange', wake);
  document.addEventListener('resume', wake);
  for (const ev of ['focus', 'pageshow', 'online']) window.addEventListener(ev, wake);
  keepAwake();
  navigator.storage?.persist?.().catch(() => {}); // ať prohlížeč postup týmu nesmaže při nedostatku místa
}

// Displej tabletu během hry nezhasíná (jinak by žáci zůstali před zamykací obrazovkou).
let wakeLock = null;
async function keepAwake() {
  if (!S.tym || document.visibilityState !== 'visible' || !navigator.wakeLock || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* nejde, hra jede dál */ }
}

// Hra založená v tabletu bez sítě (id „local…“) → skutečná hra ze SharePointu. null = ještě není známá, záznam počká.
// Záznamy staré místní hry se nikdy nepřipíšou hře jiné třídy; odejdou pod svým vlastním označením.
async function resolveHra(local) {
  const map = (await store.get('localHry')) || {};
  if (map[local]) return map[local];
  return local === S.gameId ? null : local;
}
const sendQueue = () => flush(resolveHra);

function buildShell() {
  els.who = h('small');
  els.pillArea = h('div', { class: 'topbar-right' });
  els.main = h('main', { class: 'content' });
  els.overlay = h('div', { class: 'takeover', hidden: true });
  els.banner = h('div', { class: 'banner', hidden: true });
  mount(root, h('div', { class: 'shell' },
    h('header', { class: 'topbar' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, h('i')), h('span', null, h('b', null, 'Mise ROLNIČKA'), els.who)),
      h('span', { class: 'spacer' }),
      els.pillArea),
    TEST ? h('div', { class: 'testbar' }, h('div', { class: 'testbar-in' },
      h('span', { class: 'mark wait', 'aria-hidden': 'true' }),
      h('span', { class: 'grow' }, h('b', null, 'Testovací režim'), ` – data jen v tomto prohlížeči; PIN ${CONFIG.pin}`),
      h('button', { class: 'btn small', onclick: openTestPanel }, 'Testovací panel'))) : null,
    els.banner,
    els.main,
    h('footer', { class: 'foot' }, h('button', { class: 'linkish', onclick: openAdmin }, 'Učitel – správa tabletu'))),
  els.overlay);
  renderPillArea();
}

function renderPillArea() {
  mount(els.pillArea, pill((text) => modal((close) => [
    h('h2', { class: 'dlg-title' }, 'Ukládání'), h('p', { class: 'dlg-text' }, text),
    h('button', { class: 'btn primary wide', onclick: () => close() }, 'Rozumím')])));
}

function clearTimers() { timers.forEach(clearInterval); timers = []; }

// ---------- vykreslení ----------
function render({ keepScroll = false } = {}) {
  clearTimers();
  const y = window.scrollY;
  const c = cls();
  els.who.textContent = S.tym ? `Tým ${S.tym} – ${c?.label || `Třída ${S.trida}`}` : 'Tablet není nastavený';
  renderBanner();
  if (preview) { mount(els.main, viewPreview()); window.scrollTo(0, keepScroll ? y : 0); return; }
  if (!S.tym || !c) { mount(els.main, viewSetupNeeded()); return; }
  let view;
  if (S.stage === 'intro') view = viewIntro();
  else if (S.stage === 'task' && S.current && !S.done[S.current]) view = viewTask();
  else if (S.stage === 'reward' && S.current && S.done[S.current]) view = viewReward();
  else if (!nextStation()) view = viewFinal();
  else view = viewGo();
  mount(els.main, view);
  window.scrollTo(0, keepScroll ? y : 0);
}

function slots({ big = false } = {}) {
  const pieces = myPieces();
  return h('div', { class: ['slots', big ? 'big' : ''], 'aria-label': 'Získané dílky kódu' },
    pieces.map((_, i) => {
      if (i >= S.order.length) return h('span', { class: 'slot empty' }, '');
      const p = S.done[S.order[i]]?.piece ?? pieces[i];
      return h('span', { class: ['slot', p ? '' : 'none'] }, p || '–');
    }));
}

const needLogin = () => !TEST && auth.enabled && (!auth.account || auth.needsLogin);

function viewSetupNeeded() {
  return h('div', { class: 'login-card center' },
    h('span', { class: 'brand-mark big', 'aria-hidden': 'true' }, h('i')),
    h('div', { class: 'eyebrow' }, CONFIG.schoolName),
    h('h1', { class: 'title' }, 'Tablet není nastavený'),
    h('p', { class: 'sub' }, needLogin()
      ? 'Nejdřív přihlaste účet tabletu, pak vyberte třídu a číslo týmu. Tablet se zamkne a hra může začít.'
      : 'Učitel vybere třídu a číslo týmu. Pak se tablet zamkne a hra může začít.'),
    h('hr', { class: 'rule' }),
    needLogin()
      ? h('button', { class: 'btn primary wide xl', onclick: () => login().catch(() => toast('Přihlášení teď nejde. Zkontrolujte síť.')) },
        h('span', { class: 'ms-logo', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), '1. Přihlásit tablet k SharePointu')
      : (auth.enabled && auth.account ? h('p', { class: 'small muted' }, `Přihlášeno: ${auth.email}`) : null),
    h('button', { class: `btn ${needLogin() ? '' : 'primary '}wide xl`, onclick: startSetup }, needLogin() ? '2. Nastavit tablet (učitel)' : 'Nastavit tablet (učitel)'),
    TEST ? h('button', { class: 'btn wide', onclick: openTestPanel }, 'Testovací panel – náhled všech úkolů') : null);
}

function viewIntro() {
  const first = C.byId[myRoute()[0]];
  return h('div', { class: 'stack' },
    h('div', null,
      h('div', { class: 'eyebrow' }, `Tým ${S.tym} – ${cls().label}`),
      h('h1', { class: 'title' }, 'Příchozí zpráva'),
      h('p', { class: 'sub' }, 'Kdo drží tablet, čte nahlas.'),
      h('hr', { class: 'rule' })),
    rolnicka(MSG.intro),
    h('div', { class: 'box' }, h('h4', null, 'Pravidla agentů'),
      h('ol', { class: 'rules' },
        h('li', null, 'Kdo drží tablet, čte nahlas. Po každém stanovišti tablet předáte dál doleva.'),
        h('li', null, 'Na stanovišti naskenujte QR na plakátu. Úkol se otevře jen na místě, kam vás tablet pošle.'),
        h('li', null, 'Neběhejte a neopisujte od jiných týmů. Každý tým má jiné pořadí i jiný kód.'))),
    h('div', { class: 'box fill go-first' }, h('h4', null, 'První místo'),
      h('b', { class: 'place' }, first.place), h('span', { class: 'muted' }, first.title)),
    h('button', {
      class: 'btn primary wide xl', onclick: async () => {
        S.stage = 'go';
        markStarted();
        await save(); render();
      },
    }, 'Začít misi'));
}

function viewGo() {
  const id = nextStation();
  const st = C.byId[id];
  const step = S.order.length + 1;
  const codeInp = h('input', { type: 'text', class: 'code-input', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'KÓD', 'aria-label': 'Kód pod QR' });
  const submitCode = (e) => { e.preventDefault(); const v = codeInp.value.trim(); if (v) handleScan(v); };
  const f = flash; flash = null;
  return h('div', { class: 'stack' },
    h('div', null,
      h('div', { class: 'eyebrow' }, `Stanoviště ${step} z ${C.ids.length}`),
      h('h1', { class: 'title' }, 'Jděte na místo'),
      h('p', { class: 'sub' }, 'Tam naskenujte QR kód na plakátu.'),
      h('hr', { class: 'rule' })),
    f ? f : null,
    h('div', { class: 'destination' },
      h('span', { class: 'dest-arrow', 'aria-hidden': 'true' }),
      h('div', null, h('b', { class: 'place' }, st.place), h('div', { class: 'muted' }, st.title))),
    h('div', { class: 'btn-col' },
      h('button', { class: 'btn primary wide xl', onclick: () => openScanner(handleScan) }, h('span', { class: 'qr-icon', 'aria-hidden': 'true' }), 'Naskenovat QR'),
      scannerSupported() ? null : h('p', { class: 'small muted' }, 'Nebo naskenujte QR fotoaparátem tabletu.')),
    h('form', { class: 'code-form', onsubmit: submitCode },
      h('label', { class: 'field' }, h('span', null, 'QR nejde? Opište čtyřpísmenný kód pod ním.'),
        h('div', { class: 'code-row' }, codeInp, h('button', { class: 'btn', type: 'submit' }, 'Otevřít')))),
    S.order.length ? h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', null, 'Kód zatím'), h('span', { class: 'muted small' }, dilky(S.order.length))), slots()) : null);
}

function viewTask() {
  const st = C.byId[S.current];
  const id = st.id;
  return taskView({
    station: st, variant: variant(), trida: S.trida, team: S.tym,
    draft: S.drafts[id], attempts: S.attempts[id] || 0, hintAt: S.hintAt[id] || null, hintUsed: !!S.hintUsed[id],
    step: S.order.length + 1, total: C.ids.length,
    test: TEST,
    fill: async (a) => { S.drafts[id] = a; await save(); render({ keepScroll: true }); },
    addTimer: (t) => timers.push(t),
    onDraft: async (a) => { S.drafts[id] = a; await save(); },
    onHintStart: async (ts) => { S.hintAt[id] = ts; await save(); },
    onHintShown: async () => { S.hintUsed[id] = true; await save(); },
    onAttempt: async (ok, answers, attempts) => {
      S.drafts[id] = answers; S.attempts[id] = attempts;
      if (!ok) { await save(); return; }
      await completeStation(id, { answers, attempts });
      render();
    },
  });
}

function viewReward() {
  const id = S.current;
  const st = C.byId[id];
  const d = S.done[id];
  const kq = keyQuestionFor(st, S.trida);
  const after = afterCorrectText(fieldsOf(st, variant(), S.trida)) || st.omyl?.hlaska;
  const next = nextStation();
  return h('div', { class: 'stack' }, ...[
    h('div', null,
      h('div', { class: 'eyebrow' }, `${st.place} – hotovo`),
      h('h1', { class: 'title' }, st.title),
      h('hr', { class: 'rule' })),
    rolnicka(d.rescue ? 'Záchranná karta přijata. Oprava nahrána. Příště to zvládnete sami. Asi.' : MSG.ok, after ? h('p', { class: 'voice-text' }, after) : null),
    kq ? h('div', { class: 'box dashed' }, h('h4', null, 'Klíčové číslo'), h('p', { class: 'big-num num' }, String(kq.answer)), h('p', null, kq.note)) : null,
    rolnicka(MSG.piece,
      h('div', { class: 'piece' }, d.piece ? d.piece : h('span', { class: 'piece-none' }, 'Tentokrát bez písmene.')),
      h('p', { class: 'small dim' }, `Máte ${dilky(S.order.length)} z ${C.ids.length}.`)),
    slots(),
    h('div', { class: 'box handover' }, h('span', { class: 'turn-left', 'aria-hidden': 'true' }), h('b', null, 'Předejte tablet tomu, kdo stojí vlevo.')),
    next
      ? h('div', { class: 'stack-s' },
        h('div', { class: 'destination small' }, h('span', { class: 'dest-arrow', 'aria-hidden': 'true' }),
          h('div', null, h('div', { class: 'muted small' }, 'Další místo'), h('b', { class: 'place' }, C.byId[next].place), h('div', { class: 'muted' }, C.byId[next].title))),
        h('button', { class: 'btn primary wide xl', onclick: async () => { S.stage = 'go'; S.current = null; await save(); render(); } }, 'Jdeme na další místo'))
      : h('button', { class: 'btn primary wide xl', onclick: async () => { S.stage = 'final'; S.current = null; await save(); render(); } }, 'Dokončit misi'),
  ].filter(Boolean));
}

function viewFinal() {
  const c = cls();
  const word = teamWord(c, S.tym);
  return h('div', { class: 'stack' },
    h('div', null,
      h('div', { class: 'eyebrow' }, `Tým ${S.tym} – mise splněna`),
      h('h1', { class: 'title' }, 'Všech šest oprav je hotovo'),
      h('hr', { class: 'rule' })),
    rolnicka(`${CONFIG.recallText}. Přineste svoje slovo.`),
    h('div', { class: 'word-card' },
      h('div', { class: 'eyebrow' }, 'Vaše zašifrované slovo'),
      h('div', { class: 'word' }, word),
      h('div', { class: 'word-pos' }, `Ve větě patří na ${S.tym}. místo (z ${c.words.length})`)),
    slots());
}

// ---------- banner: nová hra ----------
function renderBanner() {
  renderOverlay();
  const p = S.pendingNewGame;
  if (!p || !S.tym) { els.banner.hidden = true; return; }
  els.banner.hidden = false;
  mount(els.banner, h('div', { class: 'banner-in' },
    h('span', { class: 'mark wait', 'aria-hidden': 'true' }),
    h('span', { class: 'grow' }, `V centrále je připravená nová hra (${C.classes[p.trida]?.label || p.trida}). Tablet ji přepne učitel PINem.`),
    h('button', { class: 'btn small', onclick: () => resetForNewGame(p) }, 'Přepnout')));
}

// ---------- svolání a rozšifrování: přebíjí všechno ----------
function recallActive() {
  const r = S.remote;
  return !!(r && r.hra === S.gameId && ['svolani', 'finale', 'konec'].includes(r.faze) && S.releasedFor !== (r.svolaniId || r.faze));
}
function revealActive() {
  return !!(S.localReveal || (S.remote && S.remote.hra === S.gameId && S.remote.rozsifrovano));
}

let overlayKey = '';
function renderOverlay() {
  const c = cls();
  const rec = c && S.tym && recallActive();
  const rev = c && S.tym && revealActive();
  const key = `${rec}|${rev}|${S.order.length}|${S.tym}|${S.trida}|${S.pendingNewGame?.hra || ''}`;
  if (key === overlayKey) return;
  overlayKey = key;
  if (rec || rev) closeScanner(); // otevřený fotoaparát by svolání zakryl
  if (!rec && !rev) { els.overlay.hidden = true; document.body.classList.remove('locked'); return; }
  els.overlay.hidden = false;
  document.body.classList.add('locked');
  const plain = teamWord(c, S.tym, { plain: true });
  const order = `Slovo č. ${S.tym} z ${c.words.length}`;
  mount(els.overlay, h('div', { class: 'takeover-in' },
    rev
      ? [
        h('h4', null, 'ROLNIČKA'),
        h('p', { class: 'takeover-msg' }, MSG.reveal),
        h('div', { class: 'reveal-word' }, plain),
        CONFIG.showOrderAfterReveal ? h('p', { class: 'takeover-sub' }, order) : null,
      ]
      : [
        h('h4', null, 'ROLNIČKA'),
        h('p', { class: 'takeover-big' }, CONFIG.recallText),
        h('p', { class: 'takeover-msg' }, MSG.recall),
        h('div', { class: 'takeover-code' },
          h('div', { class: 'takeover-sub' }, S.order.length ? `Zatím ${dilky(S.order.length)} kódu` : 'Zatím žádný dílek kódu'),
          slots({ big: true }),
          h('p', { class: 'takeover-sub' }, order)),
      ],
    S.pendingNewGame ? h('button', { class: 'btn dark-outline', onclick: () => resetForNewGame(S.pendingNewGame) },
      `Nová hra (${C.classes[S.pendingNewGame.trida]?.label || S.pendingNewGame.trida}) – přepnout tablet (učitel)`) : null,
    h('button', { class: 'linkish light', onclick: openAdmin }, 'Učitel')));
}

// ---------- skenování ----------
function parseScan(text) {
  const t = String(text || '').trim();
  try {
    const st = String(new URL(t).searchParams.get('st') || '').toLowerCase();
    return C.byId[st] ? st : null;
  } catch { /* není adresa */ }
  const up = t.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/0/g, 'O'); // „P L N 0“ → PLNO
  if (C.byCode[up]) return C.byCode[up].id;
  if (C.byId[t.toLowerCase()]) return t.toLowerCase();
  return null;
}

async function handleScan(text) {
  if (!S.tym) { toast('Tablet ještě není nastavený. Zavolejte učitele.'); return; }
  if (recallActive()) return;
  const id = parseScan(text);
  if (!id) { flashMsg(h('p', { class: 'form-err' }, 'Tenhle kód neznám. Zkontrolujte ho a zkuste to znovu.')); return; }
  const st = C.byId[id];
  const next = nextStation();
  if (S.stage === 'task' && S.current === id) { render(); return; }
  if (!next) { render(); return; }
  if (S.stage === 'reward' && S.current === id) { render(); return; }
  if (S.done[id]) {
    flashMsg(rolnicka(`Tohle stanoviště už máte hotové. Vaše další stanoviště: ${C.byId[next].place} (${C.byId[next].title}).`));
    return;
  }
  if (id !== next) {
    flashMsg(rolnicka(`Sem teď nemáte jít. Vaše další stanoviště: ${C.byId[next].place} (${C.byId[next].title}).`));
    return;
  }
  // Tým, který neťukl na „Jdeme na další místo“ (nebo na „Začít misi“), se nezdržuje: sken správného místa stačí.
  markStarted();
  S.stage = 'task'; S.current = st.id;
  if (!S.arrived) S.arrived = {};
  if (!S.arrived[id]) { S.arrived[id] = Date.now(); logEvent('_prichod', { st: id }); }
  await save();
  render();
}

function markStarted() {
  if (S.started) return;
  S.started = Date.now(); logEvent('_start', { dalsi: nextStation() });
}

// Události pro sledování týmů v centrále (vyrazili, dorazili na stanoviště).
// Ukládají se do stejného seznamu jako odpovědi, Stanoviste začíná podtržítkem.
function logEvent(kind, data) {
  if (!S.gameId) return;
  store.queueAdd({
    list: 'odpovedi',
    fields: {
      Title: `${S.gameId} – tým ${S.tym} – ${kind}`,
      Trida: String(S.trida), Hra: S.gameId, Tym: Number(S.tym), Stanoviste: kind, Varianta: variant(),
      Spravne: '', Odpovedi: JSON.stringify(data), Dilek: '', Napoveda: 'ne', Pokusy: 0, Cas: new Date().toISOString(),
    },
  }).then(sendQueue).catch(() => {});
}
function flashMsg(node) {
  // uprostřed úkolu jen upozornit: tým o rozdělanou práci nepřijde a nemusí znovu skenovat
  if (S.stage === 'task' && S.current && !S.done[S.current]) {
    render({ keepScroll: true });
    modal((close) => [node, h('button', { class: 'btn primary wide', onclick: () => close() }, 'Zpět k úkolu')]);
    return;
  }
  flash = node;
  if (S.stage !== 'go') { S.stage = 'go'; S.current = null; save(); }
  render();
}

// ---------- dokončení stanoviště ----------
async function completeStation(id, { answers = {}, attempts = 1, rescue = false } = {}) {
  if (S.done[id]) return;
  const k = S.order.length;
  const piece = myPieces()[k] || '';
  const st = C.byId[id];
  S.done[id] = { at: Date.now(), k, piece, attempts, hint: !!S.hintUsed[id], rescue };
  S.order.push(id);
  S.stage = 'reward'; S.current = id;
  await save();
  const fields = fieldsOf(st, variant(), S.trida);
  const odp = rescue ? { zachrana: true } : describeAnswers(fields, answers);
  await store.queueAdd({
    list: 'odpovedi',
    fields: {
      Title: `${S.gameId} – tým ${S.tym} – ${id}`,
      Trida: String(S.trida), Hra: S.gameId, Tym: Number(S.tym), Stanoviste: id, Varianta: variant(),
      Spravne: rescue ? 'ne' : 'ano', Odpovedi: JSON.stringify(odp), Dilek: piece,
      Napoveda: S.hintUsed[id] ? 'ano' : 'ne', Pokusy: Number(attempts), Cas: new Date().toISOString(),
    },
  });
  sendQueue();
}

// ---------- nastavení tabletu ----------
async function startSetup() {
  if (!(await askPin('Nastavit tablet'))) return;
  setupDialog();
}

function setupDialog(pre = {}) {
  let trida = pre.trida || remoteActive?.trida || S.trida || C.classIds[0];
  let tym = pre.tym || S.tym || null;
  modal((close) => {
    const body = h('div', { class: 'stack-s' });
    const draw = () => {
      const c = C.classes[trida];
      mount(body,
        h('h2', { class: 'dlg-title' }, 'Nastavení tabletu'),
        remoteActive ? h('p', { class: 'dlg-text' }, `V centrále běží hra: ${C.classes[remoteActive.trida]?.label || remoteActive.trida}.`) : h('p', { class: 'dlg-text' }, 'Vyberte třídu a číslo týmu. Jména žáků se nikde nezadávají.'),
        h('div', { class: 'field' }, h('span', { class: 'muted' }, 'Třída'),
          h('div', { class: 'seg' }, C.classIds.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === trida), onclick: () => { trida = id; draw(); } }, C.classes[id].label)))),
        h('div', { class: 'field' }, h('span', { class: 'muted' }, 'Číslo týmu'),
          h('div', { class: 'team-grid' }, Array.from({ length: c.teams }, (_, i) => i + 1).map((n) => h('button', {
            type: 'button', class: 'team-btn', 'aria-pressed': String(n === tym), onclick: () => { tym = n; draw(); },
          }, h('b', { class: 'num' }, String(n)))))),
        h('button', {
          class: 'btn primary wide xl', disabled: !tym || undefined,
          onclick: async () => {
            const keep = S;
            S = blank();
            S.trida = trida; S.tym = tym; S.setupAt = Date.now(); S.stage = 'intro';
            S.gameId = remoteActive && remoteActive.trida === trida ? remoteActive.hra : `local-${trida}-${Date.now().toString(36)}`;
            if (remoteActive && remoteActive.hra === S.gameId) S.remote = remoteActive;
            S.ackRecall = S.remote?.svolaniId || '';
            if (keep.gameId) await store.set(`archiv-${keep.gameId}-${Date.now()}`, keep);
            if (keep.setupAt) await store.mediaDel(`${keep.setupAt}|`); // fotky předchozího týmu z tabletu pryč
            await save();
            close(); render(); renderOverlay(); pollNow(); keepAwake();
            toast(`Tablet je nastavený: tým ${tym}, ${C.classes[trida].label}.`);
          },
        }, 'Uložit a zamknout'),
        h('button', { class: 'btn ghost wide', onclick: () => close() }, 'Zpět'));
    };
    draw();
    return body;
  });
}

async function resetForNewGame(p) {
  if (!(await askPin('Nová hra na tabletu'))) return;
  setupDialog({ trida: p.trida, tym: S.tym });
}

// ---------- správa tabletu (učitel) ----------
async function openAdmin() {
  if (!(await askPin('Správa tabletu'))) return;
  const c = cls();
  modal((close) => {
    const remaining = S.tym ? myRoute().filter((id) => !S.done[id]) : [];
    return [
      h('h2', { class: 'dlg-title' }, 'Správa tabletu'),
      S.tym ? h('p', { class: 'dlg-text' }, `Tým ${S.tym}, ${c?.label}; hotovo ${S.order.length} z ${C.ids.length}.`) : null,
      h('div', { class: 'box fill small' },
        h('div', null, 'SharePoint: ', h('b', null, auth.enabled ? (auth.account ? (auth.needsLogin ? 'přihlášení vypršelo' : auth.email) : 'nepřihlášeno') : 'vypnuto v config.js')),
        h('div', null, 'Hra: ', h('span', { class: 'num' }, S.gameId || '–')),
        h('div', null, 'Ve frontě: ', h('b', { class: 'num' }, String(net.pending))),
        h('div', { class: 'muted' }, explain())),
      h('div', { class: 'btn-col admin-actions' },
        S.tym && c ? h('button', {
          class: 'btn', onclick: async () => { S.localReveal = !S.localReveal; await save(); close(); renderOverlay(); },
        }, S.localReveal ? 'Zase zašifrovat tento tablet' : 'Rozšifrovat tento tablet') : null,
        recallActive() ? h('button', {
          class: 'btn', onclick: async () => { S.releasedFor = S.remote.svolaniId || S.remote.faze; await save(); close(); renderOverlay(); },
        }, 'Uvolnit tento tablet ze svolání') : null,
        remaining.length ? h('button', { class: 'btn', onclick: () => { close(); rescueDialog(remaining); } }, 'Záchranná karta – uznat stanoviště') : null,
        auth.enabled && (!auth.account || auth.needsLogin)
          ? h('button', { class: 'btn primary', onclick: () => login().catch(() => toast('Přihlášení teď nejde. Hra jede dál.')) }, 'Přihlásit tablet k SharePointu')
          : null,
        auth.enabled && net.pending ? h('button', { class: 'btn', onclick: () => { sendQueue(); close(); } }, 'Odeslat frontu znovu') : null,
        h('button', {
          class: 'btn', onclick: async () => {
            close();
            if (S.tym && !(await confirmDialog('Nová hra na tabletu?', 'Postup tohoto týmu se uloží do archivu v tabletu a tablet začne znovu.', 'Ano, nová hra'))) return;
            setupDialog();
          },
        }, S.tym ? 'Nová hra / změnit tým' : 'Nastavit tablet'),
        auth.account ? h('button', { class: 'btn ghost', onclick: () => logout() }, 'Odhlásit tablet') : null,
        h('button', { class: 'btn ghost', onclick: () => close() }, 'Zavřít')),
    ];
  });
}

function rescueDialog(remaining) {
  let pick = remaining[0];
  modal((close) => {
    const body = h('div', { class: 'stack-s' });
    const draw = () => mount(body,
      h('h2', { class: 'dlg-title' }, 'Záchranná karta'),
      h('p', { class: 'dlg-text' }, 'Položte týmu rychlou otázku. Když odpoví správně, stanoviště se uzná a tým dostane dílek.'),
      h('div', { class: 'seg' }, remaining.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === pick), onclick: () => { pick = id; draw(); } }, C.byId[id].title))),
      h('div', { class: 'box fill' }, h('h4', null, 'Otázka'), h('p', null, C.byId[pick].rescue)),
      h('button', {
        class: 'btn primary wide', onclick: async () => {
          await completeStation(pick, { rescue: true });
          close(); render();
        },
      }, 'Odpověděli správně'),
      h('button', { class: 'btn ghost wide', onclick: () => close() }, 'Zpět'));
    draw();
    return body;
  });
}

// ---------- spojení s centrálou (SharePoint) ----------
setInterval(() => { if (polling && Date.now() - polling > 25000) poll(); }, 5000); // hlídač: zaseknuté spojení se samo obnoví
let pollTimer = null, pollN = 0, polling = 0;
function pollNow() { clearTimeout(pollTimer); poll(); }

async function poll() {
  clearTimeout(pollTimer);
  const beh = Date.now();
  if (beh - polling < 25000) return; // starší dotaz ještě běží; po 25 s se považuje za mrtvý
  polling = beh;
  let wait = CONFIG.pollSeconds * 1000;
  try {
    // Karta na pozadí (puštěné video, starší karta po skenu fotoaparátem) nic nestahuje ani nepotvrzuje svolání.
    if (document.visibilityState === 'hidden') { wait = 5000; return; }
    if (auth.enabled && !auth.account && auth.loadError) { await initAuth(); renderPillArea(); } // síť se vrátila až po startu
    if (!auth.enabled || !auth.account) { wait = 10000; return; }
    if (!S.remote?.itemId || S.remote.hra !== S.gameId || pollN % 10 === 0 || ['konec'].includes(S.remote?.faze)) {
      remoteActive = await sp.activeGame();
      await applyActive(remoteActive);
    }
    if (S.remote?.itemId && S.remote.hra === S.gameId) {
      const row = await sp.getGame(S.remote.itemId);
      await applyRow(row);
    }
    markOk();
  } catch (e) {
    markFail(e);
    if (e.code === 'login') wait = 15000;
  } finally {
    if (polling === beh) { polling = 0; pollN++; clearTimeout(pollTimer); pollTimer = setTimeout(poll, wait); }
  }
}

// Než se zapíše cokoli ze serveru, vzít nejnovější stav: tým mohl mezitím postoupit v jiné kartě.
async function dorovnat() { if (await reload()) render({ keepScroll: true }); }

async function applyActive(active) {
  await dorovnat();
  if (!active) { if (S.pendingNewGame) { S.pendingNewGame = null; await save(); renderBanner(); } return; }
  if (!S.tym) return;
  if (active.hra === S.gameId) { await applyRow(active); if (S.pendingNewGame) { S.pendingNewGame = null; await save(); renderBanner(); } return; }
  if (String(S.gameId).startsWith('local') && active.trida === S.trida) {
    await store.set('localHry', { ...((await store.get('localHry')) || {}), [S.gameId]: active.hra });
    S.gameId = active.hra; // tablet nastavený bez sítě se připojí k hře své třídy
    S.ackRecall = active.svolaniId || '';
    await save();
    await applyRow(active);
    return;
  }
  // jiná hra (např. druhá třída): přepne jen učitel PINem
  if (!S.pendingNewGame || S.pendingNewGame.hra !== active.hra) {
    S.pendingNewGame = { hra: active.hra, trida: active.trida };
    await save(); renderBanner();
  }
}

async function applyRow(row) {
  await dorovnat();
  if (row.hra !== S.gameId) return;
  const before = JSON.stringify(S.remote || {});
  S.remote = { itemId: row.itemId, hra: row.hra, faze: row.faze, rozsifrovano: row.rozsifrovano, svolaniId: row.svolaniId };
  // záchranné karty z centrály
  for (const z of row.zachrana || []) {
    if (Number(z.tym) === Number(S.tym) && C.byId[z.st] && !S.done[z.st]) {
      const wasHere = (S.stage === 'task' && S.current === z.st) || (S.stage === 'go' && nextStation() === z.st);
      const { stage, current } = S;
      await completeStation(z.st, { rescue: true });
      if (!wasHere) { S.stage = stage; S.current = current; await save(); } // tým zůstane u toho, co zrovna dělá
      render();
      toast(`Záchranná karta: stanoviště ${C.byId[z.st].title} uznáno.`);
    }
  }
  // potvrzení svolání (jednou za každé svolání)
  let ackChanged = false;
  if (row.faze === 'svolani' && row.svolaniId && S.ackRecall !== row.svolaniId) {
    S.ackRecall = row.svolaniId; ackChanged = true;
    await store.queueAdd({
      list: 'odpovedi',
      fields: {
        Title: `${S.gameId} – tým ${S.tym} – svolání`, Trida: String(S.trida), Hra: S.gameId, Tym: Number(S.tym),
        Stanoviste: '_svolani', Varianta: variant(), Spravne: 'ano', Odpovedi: JSON.stringify({ svolaniId: row.svolaniId }),
        Dilek: '', Napoveda: 'ne', Pokusy: 0, Cas: new Date().toISOString(),
      },
    });
    sendQueue();
  }
  if (JSON.stringify(S.remote) !== before || ackChanged) await save();
  renderOverlay();
}

// ---------- testovací režim ----------
let previewTrida = null;

function openTestPanel() {
  if (!TEST) return;
  previewTrida = previewTrida || S.trida || C.classIds[0];
  modal((close) => {
    const body = h('div', { class: 'stack-s' });
    const draw = () => {
      const ready = !!(S.tym && cls());
      const st = S.remote && S.remote.hra === S.gameId ? S.remote : null;
      const remoteAct = async (fields, msg) => {
        if (!ready) return;
        ensureTestGame(S.trida);
        if (!patchActive(fields)) { toast('Testovací hra neexistuje.'); return; }
        toast(msg); close(); pollNow();
      };
      mount(body,
        h('h2', { class: 'dlg-title' }, 'Testovací panel'),
        h('p', { class: 'dlg-text' }, 'Vše tady funguje bez SharePointu. Centrálu otevřete v další kartě stejného prohlížeče – svolání a rozšifrování z ní dorazí i sem.'),

        h('div', { class: 'section-head' }, h('h2', null, 'Náhled úkolů')),
        h('p', { class: 'small muted' }, 'Projděte libovolné stanoviště a variantu. Nic se neukládá do hry týmu.'),
        h('div', { class: 'seg' }, C.classIds.map((cid) => h('button', { type: 'button', 'aria-pressed': String(cid === previewTrida), onclick: () => { previewTrida = cid; draw(); } }, C.classes[cid].label))),
        h('div', { class: 'preview-grid' }, C.stations.map((x) => h('div', { class: 'preview-row' },
          h('span', { class: 'grow' }, h('b', null, x.title), h('small', { class: 'muted' }, ` – ${x.place}`)),
          h('button', { class: 'btn small', onclick: () => { preview = { id: x.id, variant: 'A', trida: previewTrida }; close(); render(); } }, 'Otevřít')))),

        h('div', { class: 'section-head' }, h('h2', null, 'Hra tohoto tabletu')),
        ready
          ? h('div', { class: 'stack-s' },
            h('p', { class: 'small' }, `Tým ${S.tym}, ${cls().label}. Ťuknutím „Naskenovat“ zkusíte i špatné stanoviště.`),
            h('div', { class: 'preview-grid' }, myRoute().map((sid, i) => h('div', { class: 'preview-row' },
              h('span', { class: `mark ${S.done[sid] ? 'ok' : sid === nextStation() ? 'wait' : 'opt'}`, 'aria-hidden': 'true' }),
              h('span', { class: 'grow' }, `${i + 1}. ${C.byId[sid].title}`),
              h('button', { class: 'btn small', onclick: () => { close(); preview = null; handleScan(sid); } }, 'Naskenovat')))),
            h('div', { class: 'btn-row' },
              h('button', { class: 'btn small', onclick: () => { close(); preview = null; setupDialog(); } }, 'Změnit tým / třídu')))
          : h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', onclick: () => { close(); preview = null; setupDialog(); } }, 'Nastavit tým (bez PINu)')),

        h('div', { class: 'section-head' }, h('h2', null, 'Centrála a síť')),
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn small', href: 'centrala.html?test=1', target: '_blank' }, 'Otevřít centrálu'),
          st && ['svolani', 'finale'].includes(st.faze)
            ? h('button', { class: 'btn small', disabled: !ready || undefined, onclick: () => remoteAct({ Faze: 'hra' }, 'Svolání zrušeno.') }, 'Zrušit svolání')
            : h('button', { class: 'btn small', disabled: !ready || undefined, onclick: () => remoteAct({ Faze: 'svolani', SvolaniId: Date.now().toString(36) }, 'Svolávám… do pár sekund.') }, 'Svolat'),
          st?.rozsifrovano
            ? h('button', { class: 'btn small', disabled: !ready || undefined, onclick: () => remoteAct({ Rozsifrovano: 'ne' }, 'Zase zašifrováno.') }, 'Zase zašifrovat')
            : h('button', { class: 'btn small dashed-btn', disabled: !ready || undefined, onclick: () => remoteAct({ Rozsifrovano: 'ano' }, 'Rozšifrovávám… do pár sekund.') }, 'Rozšifrovat')),
        h('label', { class: 'check' }, h('input', {
          type: 'checkbox', checked: testNet.offline || undefined,
          onchange: (e) => { testNet.offline = e.target.checked; pollNow(); sendQueue(); },
        }), 'Simulovat výpadek sítě'),
        h('label', { class: 'check' }, h('input', {
          type: 'checkbox', checked: localStorage.getItem('rolnicka-test-longhint') === '1' || undefined,
          onchange: (e) => { if (e.target.checked) localStorage.setItem('rolnicka-test-longhint', '1'); else localStorage.removeItem('rolnicka-test-longhint'); render({ keepScroll: true }); },
        }), `Nápověda až po ${CONFIG.hintSeconds} s jako ve hře (jinak 5 s)`),

        h('div', { class: 'section-head' }, h('h2', null, 'Konec testu')),
        h('div', { class: 'btn-row' },
          h('button', {
            class: 'btn small', onclick: async () => {
              if (!(await confirmDialog('Vynulovat test?', 'Smaže testovací postup, fotky i testovací centrálu v tomto prohlížeči.', 'Vynulovat'))) return;
              await store.wipeAll(); resetTestBackend(); location.href = './?test=1';
            },
          }, 'Vynulovat test'),
          h('a', { class: 'btn small ghost', href: './' }, 'Ukončit testovací režim')),
        h('button', { class: 'btn ghost wide', onclick: () => close() }, 'Zavřít'));
    };
    draw();
    return body;
  }, { wide: true });
}

function viewPreview() {
  const p = preview;
  const st = C.byId[p.id];
  const idx = C.ids.indexOf(p.id);
  const nextId = C.ids[(idx + 1) % C.ids.length];
  const top = h('div', { class: 'btn-row preview-nav' },
    h('button', { class: 'back linkish-strong', onclick: openTestPanel }, 'Testovací panel'),
    h('span', { class: 'spacer' }),
    h('span', { class: 'tag' }, `Náhled – ${C.classes[p.trida]?.label}`));
  if (p.result) {
    const kq = keyQuestionFor(st, p.trida);
    const after = afterCorrectText(fieldsOf(st, p.variant, p.trida)) || st.omyl?.hlaska;
    return h('div', { class: 'stack' }, top,
      h('div', null, h('div', { class: 'eyebrow' }, `${st.place} – hotovo`), h('h1', { class: 'title' }, st.title), h('hr', { class: 'rule' })),
      rolnicka(MSG.ok, after ? h('p', { class: 'voice-text' }, after) : null),
      kq ? h('div', { class: 'box dashed' }, h('h4', null, 'Klíčové číslo'), h('p', { class: 'big-num num' }, String(kq.answer)), h('p', null, kq.note)) : null,
      rolnicka(MSG.piece),
      h('div', { class: 'btn-col' },
        h('button', { class: 'btn primary wide xl', onclick: () => { preview = { id: nextId, variant: p.variant, trida: p.trida }; render(); } }, `Další v náhledu: ${C.byId[nextId].title}`),
        h('button', { class: 'btn wide', onclick: () => { preview = { id: p.id, variant: 'A', trida: p.trida }; render(); } }, 'Zkusit stanoviště znovu'),
        h('button', { class: 'btn ghost wide', onclick: () => { preview = null; render(); } }, 'Ukončit náhled')));
  }
  return h('div', { class: 'stack' }, top, taskView({
    station: st, variant: p.variant, trida: p.trida,
    draft: p.draft, attempts: p.attempts || 0, hintAt: p.hintAt || null, hintUsed: !!p.hintUsed,
    step: idx + 1, total: C.ids.length, test: true,
    fill: (a) => { p.draft = a; render({ keepScroll: true }); },
    addTimer: (t) => timers.push(t),
    onDraft: (a) => { p.draft = a; },
    onHintStart: (ts) => { p.hintAt = ts; },
    onHintShown: () => { p.hintUsed = true; },
    onAttempt: async (ok, answers, attempts) => { p.draft = answers; p.attempts = attempts; if (ok) { p.result = true; render(); } },
  }));
}

main();
