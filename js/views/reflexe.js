// Reflexe na projektor: 1 Cesta (data celé třídy, bez pořadí týmů), 2 Omyly AI, 3 Kde to bylo uložené, 4 Co si beru.
// Funguje i bez sítě; oddíl 3 umí server doopravdy zavolat a ukázat, odkud odpověděl.

import { h, mount } from '../ui.js';
import { plural } from '../game.js';

const TABS = [['cesta', '1 Naše cesta'], ['omyly', '2 Proč se pletla'], ['servery', '3 Kde to bylo uložené'], ['beru', '4 Co si beru']];

export function reflexeView(ctx) {
  const f = (ctx.st.reflexe = ctx.st.reflexe || {});
  const step = f.step || 'cesta';
  const nav = h('div', { class: 'seg finale-tabs' }, TABS.map(([id, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(id === step), onclick: () => { f.step = id; ctx.save(); } }, label)));
  const body = { cesta, omyly, servery, beru }[step](ctx, f);
  return h('div', { class: 'finale reflexe' }, nav, h('div', { class: 'finale-body' }, body));
}

const head = (title, lead) => [h('h2', { class: 'finale-title' }, title), h('p', { class: 'finale-lead' }, lead)];
const avg = (a) => (a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const minSec = (ms) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const mark = (k) => h('span', { class: `mark lg ${k}`, 'aria-hidden': 'true' });

// ---------- 1 Naše cesta ----------
function cesta(ctx) {
  const all = Object.values(ctx.answersByTeam).flat();
  if (!all.length) {
    return [head('Naše cesta', 'Tady měla být data z tabletů. Proč tu asi nejsou?'),
      h('div', { class: 'box dashed' }, h('p', { class: 'finale-lead' }, 'Centrála není spojená se serverem s výsledky. Odpovědi zůstaly uložené v tabletech. Pokračujte třetí záložkou.'))];
  }
  const rows = ctx.content.stations.map((s) => {
    const a = all.filter((x) => x.Stanoviste === s.id && x.Spravne !== 'ne');
    return { s, t: avg(ctx.stays[s.id]), n: a.length, first: a.filter((x) => Number(x.Pokusy) === 1).length, hint: a.filter((x) => x.Napoveda === 'ano').length };
  });
  const max = Math.max(1, ...rows.map((r) => r.t || 0));
  const opraveno = all.length;
  return [head('Naše cesta', `Společně jste opravili ${opraveno} ${plural(opraveno, 'omyl', 'omyly', 'omylů')}. Kde jste se zdrželi nejdéle a proč?`),
    h('div', { class: 'table-wrap' }, h('table', { class: 'cesta' },
      h('thead', null, h('tr', null, h('th', null, 'Stanoviště'), h('th', null, 'Průměrný čas'), h('th', null, 'Napoprvé'), h('th', null, 'S nápovědou'))),
      h('tbody', null, rows.map((r) => h('tr', null,
        h('td', null, h('b', null, r.s.title), h('small', { class: 'muted' }, r.s.place)),
        h('td', { class: 'cas' }, r.t ? [h('span', { class: 'cas-bar', style: { width: `${Math.max(4, (r.t / max) * 70)}%` } }), h('b', { class: 'num' }, minSec(r.t))] : '–'),
        h('td', { class: 'num' }, r.n ? `${r.first} z ${r.n}` : '–'),
        h('td', { class: 'num' }, r.n ? `${r.hint} z ${r.n}` : '–')))))),
    h('p', { class: 'finale-lead' }, 'Co vám pomohlo, když jste se zasekli?')];
}

// ---------- 2 Proč se pletla ----------
function omyly(ctx, f) {
  f.odkryte = f.odkryte || [];
  return [head('Proč se ROLNIČKA pletla', 'Šest stanovišť, šest různých druhů omylu. Nejdřív řekněte svůj důvod, pak kartu odkryjte.'),
    h('div', { class: 'wgrid omyly' }, ctx.content.stations.filter((s) => s.omyl).map((s) => {
      const open = f.odkryte.includes(s.id);
      return h('button', {
        type: 'button', class: ['wcard', 'omyl', open ? 'open' : ''], 'aria-expanded': String(open),
        onclick: () => { f.odkryte = open ? f.odkryte.filter((x) => x !== s.id) : [...f.odkryte, s.id]; ctx.save(); },
      },
      h('span', { class: 'eyebrow' }, s.title),
      h('span', { class: 'omyl-tvrz' }, `„${s.omyl.tvrdila}“`),
      open ? [h('b', { class: 'omyl-typ' }, s.omyl.typ), h('span', null, s.omyl.pravda)] : h('span', { class: 'muted' }, 'Proč se spletla? Ťuknutím odkryjete.'));
    })),
    f.odkryte.length === ctx.content.stations.length ? h('p', { class: 'finale-lead' }, 'Který z těchto omylů jste už zažili u opravdové AI?') : null];
}

// ---------- 3 Kde to bylo uložené ----------
const MISTA = [
  { id: 'wifi', nazev: 'Školní Wi-Fi', co: 'Cesta mezi tabletem a servery' },
  { id: 'web', nazev: 'Server se hrou', co: 'GitHub: stránka, úkoly, obrázky' },
  { id: 'data', nazev: 'Server s výsledky', co: 'Microsoft SharePoint školy: odpovědi, svolání' },
  { id: 'video', nazev: 'Server s videem', co: 'euronews: moučná válka' },
];
// → [stav, vysvětlení]; ok = jde, wait = jde nouzově, bad = nejde
const CINNOSTI = [
  ['Pokračovat ve hře na tabletu', (b) => (b.wifi && b.web ? ['ok', 'Čerstvá verze ze serveru.'] : ['wait', 'Z paměti tabletu. Hra se do něj uložila ráno.'])],
  ['Otevřít hru na úplně novém tabletu', (b) => (b.wifi && b.web ? ['ok', 'Stáhne se ze serveru.'] : ['bad', 'V paměti nic není a není odkud stáhnout.'])],
  ['Naskenovat QR a zjistit, kam běžet dál', () => ['ok', 'V kódu je jen adresa. Trasu zná tablet sám.']],
  ['Odpovědět a dostat dílek šifry', () => ['ok', 'Správné odpovědi i šifra jsou v tabletu.']],
  ['Pustit video na hřišti', (b) => (b.wifi && b.video ? ['ok', 'Video teče přímo ze serveru.'] : ['wait', 'Video ne. Zbude písemná stopa v nápovědě.'])],
  ['Vidět v centrále, kde jsou týmy', (b) => (b.wifi && b.data ? ['ok', 'Tablety hlásí každý příchod.'] : ['bad', 'Zprávy čekají ve frontě v tabletech.'])],
  ['Svolat všechny tablety jedním tlačítkem', (b) => (b.wifi && b.data ? ['ok', 'Tablet se ptá serveru každé 3 vteřiny.'] : ['wait', 'Tlačítko ne. Učitel musí volat hlasem.'])],
  ['Rozluštit závěrečnou větu', () => ['ok', 'Na to stačí hlava, klíč a abeceda.']],
];
const POP = { PRG: 'Praha', FRA: 'Frankfurt', MUC: 'Mnichov', VIE: 'Vídeň', BER: 'Berlín', HAM: 'Hamburk', DUS: 'Düsseldorf', AMS: 'Amsterdam', WAW: 'Varšava', LHR: 'Londýn', LCY: 'Londýn', LON: 'Londýn', CDG: 'Paříž', PAR: 'Paříž', MXP: 'Milán', LIN: 'Milán', FCO: 'Řím', ZRH: 'Curych', CPH: 'Kodaň', BMA: 'Stockholm', BRU: 'Brusel', MAD: 'Madrid', VCE: 'Benátky' };

let zivy = null; // poslední živá zkouška (neukládá se)
async function zavolejServer() {
  const t = performance.now();
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(`data/cil.json?ping=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
    const ms = Math.round(performance.now() - t);
    if (!r.ok) return { ok: false, text: `Server se ozval, ale hlásí chybu ${r.status}.` };
    const pop = (r.headers.get('x-served-by') || '').match(/-([A-Z]{3})\s*$/)?.[1];
    return { ok: true, ms, misto: pop ? (POP[pop] || `letištní kód ${pop}`) : null };
  } catch { return { ok: false, text: 'Server neodpovídá. A tahle stránka přesto běží. Odkud?' }; } finally { clearTimeout(timer); }
}
async function vPameti() {
  try {
    let n = 0, b = 0;
    for (const name of (await caches.keys()).filter((k) => k !== 'rolnicka-cdn')) {
      const c = await caches.open(name);
      for (const req of await c.keys()) { n += 1; b += (await (await c.match(req)).blob()).size; }
    }
    return n ? `${n} ${plural(n, 'soubor', 'soubory', 'souborů')}, ${(b / 1048576).toFixed(1).replace('.', ',')} MB` : null;
  } catch { return null; }
}

function servery(ctx, f) {
  f.vyp = f.vyp || [];
  const bezi = Object.fromEntries(MISTA.map((m) => [m.id, !f.vyp.includes(m.id)]));
  const zive = h('div', { class: 'zive' });
  const drawZive = () => mount(zive,
    h('button', { type: 'button', class: 'btn xl', onclick: async (e) => { e.target.disabled = true; e.target.textContent = 'Volám…'; zivy = { ...(await zavolejServer()), pamet: await vPameti() }; drawZive(); } }, 'Zavolat server doopravdy'),
    zivy ? h('div', { class: 'zive-out', role: 'status' }, mark(zivy.ok ? 'ok' : 'bad'), h('div', null,
      h('b', null, zivy.ok ? `Server odpověděl za ${zivy.ms} ms${zivy.misto ? `. Místo: ${zivy.misto}` : ''}.` : zivy.text),
      zivy.pamet ? h('div', null, `V paměti tohoto počítače je uložená kopie hry: ${zivy.pamet}.`) : null)) : null);
  drawZive();
  return [head('Kde to bylo uložené', 'Vypněte jedno místo. Nejdřív hádejte, co přestane fungovat, pak odkryjte.'),
    h('div', { class: 'mista' }, MISTA.map((m) => h('button', {
      type: 'button', class: ['misto', bezi[m.id] ? '' : 'off'], role: 'switch', 'aria-checked': String(bezi[m.id]),
      onclick: () => { f.vyp = bezi[m.id] ? [...f.vyp, m.id] : f.vyp.filter((x) => x !== m.id); f.ukaz = false; ctx.save(); },
    }, h('span', { class: 'misto-stav' }, mark(bezi[m.id] ? 'ok' : 'bad'), bezi[m.id] ? 'běží' : 'vypnuto'), h('b', null, m.nazev), h('small', null, m.co)))),
    h('div', { class: 'cinnosti' }, CINNOSTI.map(([nazev, fn]) => {
      const [stav, proc] = fn(bezi);
      return h('div', { class: 'cinnost' }, f.ukaz ? mark(stav) : h('span', { class: 'otaznik', 'aria-hidden': 'true' }, '?'),
        h('div', null, h('b', null, nazev), f.ukaz ? h('span', null, proc) : null));
    })),
    f.ukaz
      ? h('div', { class: 'legend' }, h('span', null, h('span', { class: 'mark ok' }), 'jde'), h('span', null, h('span', { class: 'mark wait' }), 'jde nouzově'), h('span', null, h('span', { class: 'mark bad' }), 'nejde'))
      : h('button', { type: 'button', class: 'btn primary xl', onclick: () => { f.ukaz = true; ctx.save(); } }, 'Ukázat, co funguje'),
    zive];
}

// ---------- 4 Co si beru ----------
const OTAZKY = [
  ['Průběh', 'Které rozhodnutí vašemu týmu nejvíc pomohlo?'],
  ['Pocity', 'Kdy jste byli nejvíc napjatí? A kdy se vám ulevilo?'],
  ['Poznatky', 'Podle čeho poznáte, že si AI něco domyslela?'],
  ['Poznatky', 'Co mělo být uložené v tabletu a co na serveru? Proč?'],
  ['Perspektiva', 'Doplňte větu: Až mi AI příště něco odpoví, já…'],
];
function beru(ctx, f) {
  const i = Math.min(f.otazka || 0, OTAZKY.length - 1);
  return [h('div', { class: 'eyebrow' }, `${OTAZKY[i][0]} – otázka ${i + 1} z ${OTAZKY.length}`),
    h('p', { class: 'otazka' }, OTAZKY[i][1]),
    h('p', { class: 'finale-lead muted' }, 'Nejdřív minutu ve dvojici. Kdo nechce mluvit před třídou, řekne „dál“.'),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn xl', disabled: i === 0 || undefined, onclick: () => { f.otazka = i - 1; ctx.save(); } }, 'Předchozí'),
      h('button', { type: 'button', class: 'btn primary xl', disabled: i === OTAZKY.length - 1 || undefined, onclick: () => { f.otazka = i + 1; ctx.save(); } }, 'Další otázka'))];
}
