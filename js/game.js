// Pravidla hry bez rozhraní: obsah, rotace, varianty, dílky kódu a kontrola odpovědí.
// Nic tu nesahá na stránku, takže to jde otestovat i v Node (tests/).

import { encrypt, decrypt, clean } from './caesar.js';
import { CONFIG } from './config.js';

export const TYPE_LABEL = {
  tvrzeni: 'Ověř tvrzení',
  vyber: 'Vyber a zdůvodni',
  fotka: 'Pátrání podle fotky',
  zdroje: 'Dva zdroje se hádají',
  hledani: 'Pátrání na internetu',
  plakat: 'Čtení plakátu',
  video: 'Video a mapa',
};

export const MSG = {
  intro: 'Tohle je ROLNIČKA, umělá inteligence Mezinárodní vánoční doručovací služby. Za tři dny rozesílám vánoční přání do celého světa. Vánoce znám z českých dat (data jsou informace, ze kterých se AI učí), takže všude pošlu sníh, kapra a Ježíška. Prý se pletu. Dokažte to.',
  ok: 'Oprava přijata. Hm. Asi jste měli pravdu. Asi.',
  bad: 'Oprava zamítnuta. Zkuste to znovu, agenti. Já mám čas. Vánoce ne.',
  piece: 'Část kódu přidělena. Neztraťte ji, nemám zálohu. Vlastně mám. Ale neřeknu kde.',
  recall: 'Zpět na základnu do IT učebny. Všichni agenti, restart se blíží.',
  reveal: 'ROLNIČKA vám slovo rozluštila. Poskládejte tablety za sebou tak, aby věta dávala smysl.',
  success: 'Restart úspěšný. Opravy nahrány. Vánoce jsou všude jiné. Děkuji, agenti.',
};

// ---------- obsah ----------

// „stejné jako A“ a podobné textové odkazy nahradí obsahem varianty A (pojistka pro ruční úpravy JSONu)
export function normalizeStations(list) {
  return list.map((st) => {
    const A = st.variants.A;
    const B = { ...(st.variants.B || A) }; // jedna sada otázek pro všechny týmy: B = A
    for (const [k, v] of Object.entries(B)) {
      if (typeof v === 'string' && /stejn/i.test(v) && A[k] !== undefined && typeof A[k] !== 'string') B[k] = A[k];
    }
    const miniAkce = (st.miniAkce || []).map((m) => (typeof m === 'string' ? { type: guessMiniType(m), text: m } : { type: m.type || guessMiniType(m.text), text: m.text }));
    return { ...st, variants: { A, B }, miniAkce, images: st.images || [] };
  });
}

// typ mini-akce, když je v JSONu jen text: foto / video / text (napsat) / akce (jen odkliknout)
export function guessMiniType(t) {
  const x = norm(t);
  if (/natoc|video/.test(x)) return 'video';
  if (/vyfot|fotk|snimek obrazovky/.test(x)) return 'foto';
  if (/napis|vymyslete|recenz|jedna veta/.test(x)) return 'text';
  return 'akce';
}

// Testovací režim: správné a schválně špatné vyplnění úkolu
export function sampleAnswers(fields, { wrong = false } = {}) {
  const a = {};
  for (const f of fields) {
    if (f.kind === 'free') a[f.key] = 'Testovací odpověď týmu.';
    else if (f.kind === 'choice') a[f.key] = wrong ? (f.correct + 1) % f.options.length : f.correct;
    else if (f.kind === 'parts') {
      const parts = f.statement.map((p, i) => (isPart(p) ? i : -1)).filter((i) => i >= 0);
      a[f.key] = wrong ? parts.find((i) => i !== f.correct) : f.correct;
    } else if (f.kind === 'keywords') a[f.key] = wrong ? 'nevím' : f.keywords[0];
    else if (f.kind === 'number') a[f.key] = String(wrong ? f.correct + 1 : f.correct);
    else if (f.kind === 'map') a[f.key] = { nearest: wrong ? 'jinde' : f.target, x: 0, y: 0 };
  }
  return a;
}

export function buildClass(cil, id) {
  const c = cil.classes[id];
  if (!c) return null;
  const words = clean(c.sentence).split(/[^A-Z]+/).filter(Boolean);
  return {
    id: String(id),
    label: c.label || `Třída ${id}`,
    shift: Number(c.shift),
    keyHint: c.keyHint || '',
    sentence: words.join(' '),
    placeReveal: c.placeReveal || '',
    teams: Number(c.teams) || CONFIG.teamCount,
    words,
    cipherWords: words.map((w) => encrypt(w, c.shift)),
  };
}

export function classIds(cil) {
  return Object.keys(cil.classes || {});
}

// ---------- rotace ----------

// Pořadí stanovišť v kruhu = pořadí v stanoviste.json. Tým n začíná na n-tém a jde po kruhu.
export function route(team, stationIds) {
  const n = stationIds.length;
  return stationIds.map((_, i) => stationIds[(team - 1 + i) % n]);
}

export function variantOf(team) {
  return Number(team) % 2 === 1 ? 'A' : 'B';
}

// ---------- dílky kódu ----------

// Rozdělí slovo na `parts` co nejrovnoměrnějších dílků. Kratší slovo = některé dílky prázdné (rozprostřené).
export function splitWord(word, parts = 6) {
  const L = word.length;
  const out = [];
  for (let i = 0; i < parts; i++) {
    const a = Math.floor((i * L) / parts);
    const b = Math.floor(((i + 1) * L) / parts);
    out.push(word.slice(a, b));
  }
  return out;
}

export function teamWord(cls, team, { plain = false } = {}) {
  const i = Number(team) - 1;
  return (plain ? cls.words[i] : cls.cipherWords[i]) || '';
}

// ---------- kontrola odpovědí ----------

export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
// „13“, „13.“, „12. prosince“, „12. 12.“ i „dvanáctého“ → číslo
const CISLA = ['nula', 'jed', 'dv[ae]', 'tri', 'ctyr', 'pet', 'sest', 'sedm', 'osm', 'devet', 'deset', 'jedenact', 'dvanact', 'trinact', 'ctrnact', 'patnact'];
export function parseNumber(s) {
  const t = norm(s);
  const m = t.match(/-?\d+/);
  if (m) return Number(m[0]);
  for (let i = CISLA.length - 1; i >= 0; i--) if (new RegExp(`(^|\\s)${CISLA[i]}`).test(t)) return i;
  return NaN;
}
export function wordCount(s) {
  return String(s ?? '').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
export function matchesKeywords(answer, keywords) {
  const a = norm(answer);
  return !!a && keywords.some((k) => a.includes(norm(k)));
}

export function keyQuestionFor(station, trida) {
  const list = station.keyQuestions || (station.keyQuestion ? [station.keyQuestion] : []);
  return list.find((kq) => String(kq.class) === String(trida)) || null;
}

// Popis všech polí úkolu – jednotně pro vykreslení, kontrolu i uložení.
// kind: 'choice' (options, correct) | 'parts' (výběr části tvrzení) | 'keywords' | 'number' | 'free'
export function fieldsOf(station, variant, trida) {
  const v = station.variants[variant];
  const f = [];
  switch (station.type) {
    case 'tvrzeni':
      f.push({ key: 'part', kind: 'parts', label: 'Ťukněte na část, která je špatně.', statement: v.statement, correct: v.wrongPart });
      if (v.fixLabel) f.push({ key: 'fix', kind: 'free', label: v.fixLabel });
      (v.fields || []).forEach((x, i) => f.push(spec(x, `f${i}`))); // další otázky pod tvrzením
      break;
    case 'vyber':
      f.push({ key: 'choice', kind: 'choice', label: v.question, options: v.options, correct: v.correct });
      if (v.reasonLabel) f.push({ key: 'reason', kind: 'free', label: v.reasonLabel });
      break;
    default: {
      // fotka, hledani, zdroje, video: obecný seznam polí (+ starší zápis step1/step2/extra)
      const specs = v.fields
        || [v.step1 && { ...v.step1, label: v.step1.question }, v.step2].filter(Boolean);
      specs.forEach((x, i) => f.push(spec(x, `f${i}`)));
      if (v.extra) f.push(spec({ ...v.extra, label: v.extra.question }, 'extra'));
      break;
    }
  }
  const kq = keyQuestionFor(station, trida);
  if (kq) {
    // když úkol už sám chce stejné číslo (Island A: počet chlapíků), z něj je klíčová otázka
    const same = f.find((x) => x.kind === 'number' && x.correct === Number(kq.answer));
    if (same) { same.isKey = true; same.note = kq.note; } else f.push({ key: 'key', kind: 'number', label: kq.question, correct: Number(kq.answer), note: kq.note, isKey: true });
  }
  return f;
}

// Jedno pole z JSONu → popis pro formulář. after = pole se ukáže až po správné odpovědi na jiné pole.
function spec(x, key) {
  const base = { key, label: x.label || x.question, after: x.after !== undefined && x.after !== null ? `f${x.after}` : null };
  if (x.free) return { ...base, kind: 'free' };
  if (x.map) return { ...base, kind: 'map', map: x.map, target: x.target };
  if (x.options) return { ...base, kind: 'choice', options: x.options, correct: x.correct, afterCorrect: x.afterCorrect };
  if (x.number !== undefined) return { ...base, kind: 'number', correct: Number(x.number), note: x.note };
  return { ...base, kind: 'keywords', keywords: x.keywords || [] };
}

export function fieldCorrect(f, a) {
  if (f.kind === 'free') return wordCount(a) >= 2;
  if (f.kind === 'map') return !!a && a.nearest === f.target;
  if (f.kind === 'choice' || f.kind === 'parts') return a !== undefined && a !== null && a !== '' && Number(a) === Number(f.correct);
  if (f.kind === 'number') return a !== undefined && a !== null && String(a).trim() !== '' && parseNumber(a) === f.correct;
  return !!String(a ?? '').trim() && matchesKeywords(a, f.keywords);
}

// pole, které se ještě nemá ukázat (čeká na správnou odpověď jinde)
export function fieldHidden(f, fields, answers) {
  if (!f.after) return false;
  const dep = fields.find((x) => x.key === f.after);
  return !!dep && !fieldCorrect(dep, answers?.[dep.key]);
}

export function afterCorrectText(fields) {
  return fields.find((x) => x.afterCorrect)?.afterCorrect || null;
}

// → { ok, wrong: [klíče špatně], missing: [klíče volných textů s méně než 2 slovy nebo nevyplněné] }
export function checkAnswers(fields, answers) {
  const wrong = [], missing = [];
  for (const f of fields) {
    const a = answers?.[f.key];
    if (fieldHidden(f, fields, answers)) continue; // skryté pole se hodnotí, až se ukáže
    if (f.kind === 'map') {
      if (!a) missing.push(f.key);
      else if (!fieldCorrect(f, a)) wrong.push(f.key);
    } else if (f.kind === 'free') {
      if (wordCount(a) < 2) missing.push(f.key);
    } else if (f.kind === 'choice' || f.kind === 'parts') {
      if (a === undefined || a === null || a === '') missing.push(f.key);
      else if (Number(a) !== Number(f.correct)) wrong.push(f.key);
    } else if (f.kind === 'number') {
      if (a === undefined || a === null || String(a).trim() === '') missing.push(f.key);
      else if (parseNumber(a) !== f.correct) wrong.push(f.key);
    } else if (f.kind === 'keywords') {
      if (!String(a ?? '').trim()) missing.push(f.key);
      else if (!matchesKeywords(a, f.keywords)) wrong.push(f.key);
    }
  }
  return { ok: !wrong.length && !missing.length, wrong, missing };
}

// Čitelná podoba odpovědí pro SharePoint a reflexi: [{ otazka, odpoved, volna }]
export function describeAnswers(fields, answers) {
  return fields.map((f) => {
    let a = answers?.[f.key];
    if ((f.kind === 'choice') && a !== undefined && a !== null && a !== '') a = f.options[Number(a)];
    if (f.kind === 'parts' && a !== undefined && a !== null && a !== '') a = stripBrackets(f.statement[Number(a)]);
    if (f.kind === 'map' && a) a = `špendlík u: ${a.nearest}`;
    return { otazka: f.label, odpoved: a === undefined || a === null ? '' : String(a), volna: f.kind === 'free' };
  });
}

export function stripBrackets(s) {
  return String(s).replace(/^\[|\]$/g, '');
}
export function isPart(s) {
  return /^\[.*\]$/.test(String(s));
}

// ---------- čeština ----------
export function plural(n, one, few, many) {
  return n === 1 ? one : n >= 2 && n <= 4 ? few : many;
}
export function dilky(n) {
  return `${n} ${plural(n, 'dílek', 'dílky', 'dílků')}`;
}

// deterministické zamíchání (na projektoru se při překreslení nemění); nikdy nevrátí původní pořadí, když to jde
export function shuffled(arr, seed = 'x') {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
  const out = arr.slice();
  for (let tries = 0; tries < 10; tries++) {
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    if (out.length < 2 || out.some((x, i) => x !== arr[i])) break;
  }
  return out;
}

export { encrypt, decrypt };
