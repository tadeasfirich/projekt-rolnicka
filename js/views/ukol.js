// Obrazovka úkolu na stanovišti: zadání podle varianty, pole pro odpověď, nápověda s odpočtem, odeslání.

import { h, rolnicka } from '../ui.js';
import { TYPE_LABEL, MSG, fieldsOf, checkAnswers, isPart, stripBrackets, sampleAnswers, fieldHidden, shuffled } from '../game.js';
import { hintSeconds } from '../config.js';
import { mapControl } from './mapa.js';

// ctx: { station, variant, trida, draft, attempts, hintAt, hintUsed, step, total,
//        onDraft(answers), onAttempt(ok, answers) → Promise, onHintStart(), onHintShown(), addTimer(id) }
export function taskView(ctx) {
  const { station, variant, trida } = ctx;
  const v = station.variants[variant];
  const fields = fieldsOf(station, variant, trida);
  const HINT = hintSeconds();
  const answers = { ...(ctx.draft || {}) };
  const marks = {};
  let attempts = ctx.attempts || 0;

  let saveTimer = null;
  const wrappers = {};
  // pole s „after“ se ukáže, až je správně pole, na kterém závisí
  const reveal = () => {
    for (const f of fields) {
      const w = wrappers[f.key];
      if (!w) continue;
      const hide = fieldHidden(f, fields, answers);
      if (w.hidden !== hide) { w.hidden = hide; if (!hide) w.classList.add('revealed'); }
    }
  };
  const changed = () => {
    reveal();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => ctx.onDraft({ ...answers }), 250);
  };

  const intro = v.prompt || v.intro || (station.type === 'zdroje' ? 'Mám dva zdroje a každý tvrdí něco trochu jiného. Kterému mám věřit? Prověřte to.' : null);

  const fieldEls = fields.map((f) => {
    const mk = h('div', { class: 'q-flag', hidden: true });
    marks[f.key] = mk;
    let control;
    if (f.kind === 'parts') {
      const btns = [];
      control = h('p', { class: 'statement' }, f.statement.map((part, i) => {
        if (!isPart(part)) return part;
        const pick = () => { answers[f.key] = i; btns.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); clearFlag(f.key); changed(); };
        // span místo tlačítka: dlouhá část se zalomí jako běžný text
        const b = h('span', {
          class: 'part', role: 'button', tabindex: '0', 'aria-pressed': String(Number(answers[f.key]) === i && answers[f.key] !== undefined),
          onclick: pick, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } },
        }, stripBrackets(part));
        btns.push(b);
        return b;
      }));
    } else if (f.kind === 'choice') {
      const btns = [];
      // Pořadí možností zamíchané podle týmu: v datech je správná skoro vždycky první. Ukládá se původní číslo.
      const poradi = shuffled(f.options.map((_, i) => i), `${station.id}-${f.key}-${ctx.team || 0}`);
      control = h('div', { class: 'options', role: 'radiogroup' }, poradi.map((i) => {
        const o = f.options[i];
        const b = h('button', {
          type: 'button', class: 'option', role: 'radio',
          'aria-checked': String(answers[f.key] !== undefined && Number(answers[f.key]) === i),
          onclick: () => { answers[f.key] = i; btns.forEach((x) => x.setAttribute('aria-checked', String(x === b))); clearFlag(f.key); changed(); },
        }, h('span', { class: 'radio', 'aria-hidden': 'true' }), h('span', null, o));
        btns.push(b);
        return b;
      }));
    } else if (f.kind === 'map') {
      control = mapControl({ map: f.map, value: answers[f.key], onChange: (v) => { answers[f.key] = v; clearFlag(f.key); changed(); } });
    } else if (f.kind === 'free') {
      control = h('textarea', { rows: 3, placeholder: 'Napište aspoň dvě slova.', oninput: (e) => { answers[f.key] = e.target.value; clearFlag(f.key); changed(); } });
      control.value = answers[f.key] || '';
    } else if (f.kind === 'number') {
      control = h('input', { type: 'text', inputmode: 'numeric', class: 'num-input', autocomplete: 'off', oninput: (e) => { answers[f.key] = e.target.value; clearFlag(f.key); changed(); } });
      control.value = answers[f.key] ?? '';
    } else {
      control = h('input', { type: 'text', autocomplete: 'off', oninput: (e) => { answers[f.key] = e.target.value; clearFlag(f.key); changed(); } });
      control.value = answers[f.key] || '';
    }
    const w = h('div', { class: ['q', f.isKey ? 'q-key' : ''], hidden: fieldHidden(f, fields, answers) || undefined },
      f.isKey ? h('div', { class: 'eyebrow' }, 'Klíčová otázka') : null,
      h('h3', { class: 'q-label' }, f.label),
      control,
      f.kind === 'free' ? h('small', { class: 'muted' }, 'Volná odpověď – nehodnotí se, jen ji pošleme učiteli na reflexi.') : null,
      mk);
    wrappers[f.key] = w;
    return w;
  });

  function clearFlag(key) { marks[key].hidden = true; }
  function flag(key, text) {
    marks[key].hidden = false;
    marks[key].replaceChildren(h('span', { class: 'mark bad', 'aria-hidden': 'true' }), text);
  }

  // ---------- nápověda ----------
  const hintBox = h('div', { class: 'hint-area' });
  let hintTimer = null;
  // Stanoviště, která potřebují internet, mají i písemnou stopu. Ukáže se s nápovědou, bez sítě hned.
  const stopa = () => (station.stopa ? h('div', { class: 'box dashed' }, h('h4', null, 'Nejde internet? Písemná stopa'), h('p', null, station.stopa)) : null);
  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  function renderHint() {
    clearInterval(hintTimer);
    const started = ctx.hintAt;
    if (ctx.hintUsed) {
      hintBox.replaceChildren(...[h('div', { class: 'box fill' }, h('h4', null, 'Nápověda'), h('p', null, station.hint)), stopa()].filter(Boolean));
      return;
    }
    if (!started) {
      hintBox.replaceChildren(h('button', {
        type: 'button', class: 'btn wide', onclick: () => { ctx.hintAt = Date.now(); ctx.onHintStart(ctx.hintAt); renderHint(); },
      }, 'Nápověda'),
      h('p', { class: 'small muted' }, `Nápověda se ukáže až za ${HINT} sekund. Zkuste to mezitím sami.`), ...[offline() ? stopa() : null].filter(Boolean));
      return;
    }
    const count = h('b', { class: 'num' });
    const ring = h('span', { class: 'count-ring', 'aria-hidden': 'true' });
    hintBox.replaceChildren(h('div', { class: 'box dashed hint-wait' }, ring, h('div', null, h('div', null, 'Nápověda za ', count), h('small', { class: 'muted' }, 'Mezitím ještě jednou projděte plakát.'))));
    const tick = () => {
      const left = Math.max(0, HINT - Math.floor((Date.now() - started) / 1000));
      count.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      ring.style.setProperty('--p', String(1 - left / HINT));
      if (left <= 0) { clearInterval(hintTimer); ctx.hintUsed = true; ctx.onHintShown(); renderHint(); }
    };
    tick();
    hintTimer = setInterval(tick, 500);
    ctx.addTimer(hintTimer);
  }
  renderHint();

  // ---------- odeslání ----------
  const feedback = h('div', { class: 'feedback', 'aria-live': 'polite' });
  const submit = h('button', { type: 'button', class: 'btn primary wide xl' }, 'Odeslat opravu');
  submit.addEventListener('click', async () => {
    for (const k of Object.keys(marks)) clearFlag(k);
    const res = checkAnswers(fields, answers);
    if (res.missing.length) {
      for (const k of res.missing) {
        const f = fields.find((x) => x.key === k);
        flag(k, f.kind === 'free' ? 'Napište aspoň dvě slova.' : f.kind === 'choice' || f.kind === 'parts' ? 'Vyberte jednu možnost.' : f.kind === 'map' ? 'Zapíchněte špendlík do mapy.' : 'Doplňte odpověď.');
      }
      feedback.replaceChildren(h('p', { class: 'form-err' }, 'Něco chybí. Doplňte označená místa.'));
      marks[res.missing[0]].closest('.q')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!res.ok) {
      attempts += 1;
      for (const k of res.wrong) flag(k, 'Tohle nesedí.');
      const extra = attempts >= 2 && !ctx.hintUsed
        ? h('button', { type: 'button', class: 'btn dark-outline', onclick: () => hintBox.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, 'Chcete nápovědu? Je dole.')
        : null;
      feedback.replaceChildren(rolnicka(MSG.bad, extra));
      await ctx.onAttempt(false, { ...answers }, attempts);
      if (attempts >= 2 && !ctx.hintAt && !ctx.hintUsed) hintBox.classList.add('offer');
      feedback.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    submit.disabled = true;
    await ctx.onAttempt(true, { ...answers }, attempts + 1);
  });

  const sources = v.sources && Array.isArray(v.sources)
    ? h('div', { class: 'sources' }, v.sources.map((s, i) => h('div', { class: 'box' },
      h('h4', null, `Zdroj ${i + 1}`), h('b', null, s.name), h('p', { class: 'quote' }, `„${s.says}“`))))
    : null;

  const imgs = v.images || station.images || [];
  const images = imgs.length
    ? h('div', { class: ['photos', imgs.length > 1 ? 'two' : ''] }, imgs.map((im) => h('figure', null,
      h('img', { src: im.src, alt: im.alt || 'Fotka', loading: 'eager' }),
      im.credit ? h('figcaption', null, im.credit) : null)))
    : null;

  // testovací režim: vyplnit odpovědi a ukázat řešení
  const testBox = ctx.test ? h('div', { class: 'box dashed testbox' },
    h('h4', null, 'Test – jen v testovacím režimu'),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn small', onclick: () => ctx.fill(sampleAnswers(fields)) }, 'Vyplnit správně'),
      h('button', { type: 'button', class: 'btn small', onclick: () => ctx.fill(sampleAnswers(fields, { wrong: true })) }, 'Vyplnit špatně')),
    h('p', { class: 'small' }, h('b', null, 'Řešení: '), station.teacherNote)) : null;

  return h('div', { class: 'task' },
    h('div', { class: 'eyebrow' }, `${station.place} – ${TYPE_LABEL[station.type] || ''}`),
    h('h1', { class: 'title' }, station.title),
    h('p', { class: 'sub' }, `Stanoviště ${ctx.step} z ${ctx.total}. Kdo drží tablet, čte nahlas.`),
    h('hr', { class: 'rule' }),
    intro ? rolnicka(intro) : null,
    images,
    testBox,
    station.media ? h('a', { class: 'btn wide media', href: station.media.url, target: '_blank', rel: 'noopener' }, h('span', { class: 'play', 'aria-hidden': 'true' }), station.media.label) : null,
    sources,
    h('div', { class: 'questions' }, fieldEls),
    feedback,
    submit,
    h('div', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', null, 'Zaseknutí?')), hintBox),
  );
}
