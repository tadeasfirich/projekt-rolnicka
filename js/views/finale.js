// Finále na projektor: návod na šifru s posuvnou abecedou, tabule slov, klíč a kontrola věty.

import { h, mount } from '../ui.js';
import { ALPHA, decrypt, sameSentence } from '../caesar.js';
import { MSG, splitWord, shuffled } from '../game.js';

// Posuvná abeceda: nahoře zašifrované písmeno, dole to, na které se změní při posunu zpět.
export function slider({ shift = 0, onChange, sample } = {}) {
  let k = shift;
  const wrap = h('div', { class: 'slider' });
  const draw = () => {
    const top = h('div', { class: 'alpha-row' }, [...ALPHA].map((c) => h('span', { class: 'cell' }, c)));
    const bottom = h('div', { class: 'alpha-row shifted' }, [...ALPHA].map((c) => h('span', { class: 'cell' }, decrypt(c, k))));
    const arrows = h('div', { class: 'alpha-row arrows', 'aria-hidden': 'true' }, [...ALPHA].map(() => h('span', { class: 'cell' }, h('i'))));
    mount(wrap,
      h('div', { class: 'slider-head' },
        h('button', { class: 'btn xl sq', 'aria-label': 'Posun o jedno méně', onclick: () => { k = (k + 25) % 26; draw(); onChange && onChange(k); } }, '−'),
        h('div', { class: 'shift-label' }, h('span', { class: 'eyebrow' }, 'Posun zpět'), h('b', { class: 'num' }, String(k))),
        h('button', { class: 'btn xl sq', 'aria-label': 'Posun o jedno víc', onclick: () => { k = (k + 1) % 26; draw(); onChange && onChange(k); } }, '+')),
      h('div', { class: 'alpha' },
        h('div', { class: 'alpha-label' }, 'Šifra'), top, h('div', { class: 'alpha-label' }, ''), arrows,
        h('div', { class: 'alpha-label' }, 'Text'), bottom),
      sample ? h('div', { class: 'sample' },
        h('div', { class: 'sample-row' }, h('span', { class: 'alpha-label' }, 'Šifra'), h('span', { class: 'sample-word' }, sample)),
        h('div', { class: 'sample-row' }, h('span', { class: 'alpha-label' }, 'Text'), h('span', { class: 'sample-word plain' }, decrypt(sample, k)))) : null);
  };
  draw();
  return wrap;
}

// ctx: { content, cls, st (stav centrály), save(), answersByTeam, setReveal }
export function finaleView(ctx) {
  const { cls, st } = ctx;
  const f = st.finale;
  const step = f.step || 'navod';
  const tabs = [['navod', '1 Návod'], ['slova', '2 Slova'], ['klic', '3 Klíč'], ['veta', '4 Věta']];
  const body = h('div', { class: 'finale-body' });

  if (f.solved) {
    return h('div', { class: 'finale success' },
      h('span', { class: 'brand-mark big', 'aria-hidden': 'true' }, h('i')),
      h('div', { class: 'eyebrow light' }, 'ROLNIČKA'),
      h('h1', { class: 'finale-big' }, 'Restart úspěšný'),
      h('p', { class: 'finale-msg' }, MSG.success),
      h('div', { class: 'place-reveal' }, h('h4', null, 'Záložní server'), h('p', null, cls.placeReveal)),
      h('button', { class: 'linkish light', onclick: () => { f.solved = false; ctx.save(); } }, 'Zpět na finále'));
  }

  const nav = h('div', { class: 'seg finale-tabs' }, tabs.map(([id, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(id === step), onclick: () => { f.step = id; ctx.save(); } }, label)));

  if (step === 'navod') {
    const t = ctx.content.tutorial;
    mount(body,
      h('h2', { class: 'finale-title' }, 'Caesarova šifra'),
      h('p', { class: 'finale-lead' }, t.explain),
      slider({ shift: f.tutShift ?? 0, sample: t.cipher, onChange: (k) => { f.tutShift = k; ctx.save({ quiet: true }); } }),
      h('p', { class: 'muted' }, `Zkuste posun ${t.shift}: z ${t.cipher} bude ${t.plain}.`));
  } else if (step === 'slova') {
    const revealed = st.rozsifrovano;
    const cards = [];
    if (revealed) {
      for (const w of shuffled(cls.words, st.hra)) cards.push(h('div', { class: 'wcard plain' }, h('div', { class: 'wtext' }, w)));
    } else {
      cls.cipherWords.forEach((w, i) => {
        const team = i + 1;
        const pieces = splitWord(w, ctx.content.ids.length);
        const got = ctx.answersByTeam[team] || [];
        const show = f.showAll || (f.shown || []).includes(team);
        const letters = pieces.map((p, k) => (show || k < got.length ? p : p.replace(/./g, '_'))).join('');
        const noTeam = team > cls.teams;
        cards.push(h('div', { class: ['wcard', noTeam ? 'noteam' : ''] },
          h('div', { class: 'eyebrow' }, noTeam ? `Slovo ${team} – bez týmu` : `Slovo ${team} – tým ${team}`),
          h('div', { class: 'wtext' }, letters || '–'),
          h('div', { class: 'small muted' }, noTeam ? 'Žádný tým ho nesbírá.' : `${Math.min(got.length, pieces.length)} z ${pieces.length} stanovišť`),
          !show ? h('button', { class: 'btn small ghost', onclick: () => { f.shown = [...(f.shown || []), team]; ctx.save(); } }, 'Ukázat') : null));
      });
    }
    mount(body,
      h('h2', { class: 'finale-title' }, revealed ? 'Rozluštěná slova – v náhodném pořadí' : 'Zašifrovaná slova'),
      h('p', { class: 'finale-lead' }, revealed ? 'Seřaďte tablety za sebe tak, aby věta dávala smysl.' : 'Každý tým přinesl jedno slovo. Číslo slova = pořadí ve větě.'),
      h('div', { class: 'wgrid' }, cards),
      revealed ? null : h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: () => { f.showAll = !f.showAll; ctx.save(); } }, f.showAll ? 'Skrýt chybějící písmena' : 'Ukázat všechna slova')));
  } else if (step === 'klic') {
    const inp = h('input', { type: 'text', inputmode: 'numeric', class: 'key-input', autocomplete: 'off', 'aria-label': 'Klíč' });
    const out = h('div', { class: 'key-out' });
    const check = (e) => {
      e.preventDefault();
      const v = Number(String(inp.value).trim());
      if (v === cls.shift) { f.keyOk = true; f.keyWrong = false; ctx.save(); } else { f.keyWrong = true; ctx.save(); }
    };
    if (f.keyWrong) mount(out, h('div', { class: 'box dark' }, h('h4', null, 'ROLNIČKA'), h('p', { class: 'voice-text' }, 'Klíč nesedí. Na kterém stanovišti jste ho našli?')));
    const hint = h('p', { class: 'muted', hidden: true }, `Nápověda: ${cls.keyHint}`);
    mount(body,
      h('h2', { class: 'finale-title' }, 'Klíč'),
      f.keyOk
        ? [h('div', { class: 'box dark' }, h('h4', null, 'ROLNIČKA'), h('p', { class: 'voice-text' }, `Klíč sedí: posun ${cls.shift} zpět. Teď rozluštěte slova.`)),
          slider({ shift: cls.shift }),
          h('button', { class: 'linkish', onclick: () => { f.keyOk = false; ctx.save(); } }, 'Zadat klíč znovu')]
        : [h('p', { class: 'finale-lead' }, 'Jaké číslo jste našli na stanovišti? To je posun šifry.'),
          h('form', { class: 'key-form', onsubmit: check }, inp, h('button', { class: 'btn primary xl', type: 'submit' }, 'Zkontrolovat klíč')),
          out,
          h('button', { class: 'linkish', onclick: () => { hint.hidden = false; } }, 'Nápověda ke klíči'), hint]);
  } else {
    const ta = h('textarea', { class: 'sentence-input', rows: 2, placeholder: 'Sem napište rozluštěnou větu', 'aria-label': 'Rozluštěná věta' });
    ta.value = f.sentence || '';
    ta.addEventListener('input', () => { f.sentence = ta.value; f.sentenceWrong = false; ctx.save({ quiet: true }); });
    const out = h('div');
    if (f.sentenceWrong) mount(out, h('div', { class: 'box dark' }, h('h4', null, 'ROLNIČKA'), h('p', { class: 'voice-text' }, 'Restart odmítnut. Věta zatím nedává smysl. Zkontrolujte slova i jejich pořadí.')));
    mount(body,
      h('h2', { class: 'finale-title' }, 'Rozluštěná věta'),
      h('p', { class: 'finale-lead' }, 'Napište celou větu. Na diakritice a velkých písmenech nezáleží.'),
      ta,
      h('button', {
        class: 'btn primary xl wide', onclick: () => {
          f.sentence = ta.value;
          if (sameSentence(ta.value, cls.sentence)) { f.solved = true; f.sentenceWrong = false; ctx.onSolved(); ctx.save(); } else { f.sentenceWrong = true; ctx.save(); }
        },
      }, 'Restartovat ROLNIČKU'),
      out);
  }
  return h('div', { class: 'finale' }, nav, body);
}
