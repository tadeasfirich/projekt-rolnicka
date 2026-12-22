// Odesílání fronty do SharePointu a stav ukládání pro pilulku v hlavičce.

import * as store from './store.js';
import { sp, auth } from './graph.js';
import { h } from './ui.js';

export const net = {
  pending: 0,
  sending: false,
  error: '',      // poslední chyba ukládání
  offline: false,
  lastOk: 0,      // kdy naposledy prošel dotaz na SharePoint
  listeners: new Set(),
};
function emit() { for (const fn of net.listeners) { try { fn(); } catch { /* nic */ } } }
export function onNet(fn) { net.listeners.add(fn); }
export function markOk() { const was = net.offline || !!net.error; net.offline = false; net.error = ''; net.lastOk = Date.now(); if (was) emit(); }
export function markFail(e) {
  const was = net.offline;
  net.offline = !!e?.offline;
  if (!e?.offline && e?.message) net.error = e.message;
  if (was !== net.offline || !e?.offline) emit();
}

// resolveHra(místní id): skutečné id hry, nebo null, když ještě není známé (záznam počká ve frontě)
export function startQueue({ resolveHra } = {}) {
  store.onQueue(refreshCount);
  refreshCount();
  const tick = async () => {
    await flush(resolveHra);
    setTimeout(tick, net.pending ? 4000 : 6000);
  };
  setTimeout(tick, 1500);
  window.addEventListener('online', () => flush(resolveHra));
}

async function refreshCount() {
  net.pending = (await store.queueAll()).length;
  emit();
}

let flushing = 0, zamceno = 0;
const odeslane = new Set(); // odeslané záznamy, které se nepodařilo smazat z fronty: podruhé se neposílají
export async function flush(resolveHra) {
  if (Date.now() - flushing < 60000 || !auth.enabled || !auth.account) return;
  // Sken fotoaparátem otevře další kartu. Frontu smí odesílat vždy jen jedna, jinak by odpověď přišla dvakrát.
  // Uspaná karta by ale zámek držela navždy: po čtyřech marných pokusech si ho viditelná karta vezme.
  if (navigator.locks) {
    const opt = zamceno >= 4 && document.visibilityState === 'visible' ? { steal: true } : { ifAvailable: true };
    try {
      return await navigator.locks.request(`rolnicka-fronta-${auth.test ? 'test' : 'ostra'}`, opt, (lock) => {
        if (!lock) { zamceno += 1; return undefined; }
        zamceno = 0; return flushNow(resolveHra);
      });
    } catch { return undefined; }
  }
  return flushNow(resolveHra);
}

async function flushNow(resolveHra) {
  const beh = Date.now();
  if (beh - flushing < 60000) return;
  flushing = beh;
  try {
    const items = (await store.queueAll());
    if (!items.length) return;
    net.sending = true; emit();
    for (const it of items) {
      if (flushing !== beh) return; // mezitím převzal nový běh
      if (odeslane.has(it.id)) { await store.queueDel(it.id).then(() => odeslane.delete(it.id)).catch(() => {}); continue; }
      const fields = { ...it.fields };
      if (String(fields.Hra || '').startsWith('local')) {
        const real = resolveHra && await resolveHra(fields.Hra);
        if (!real) continue; // počká, až tablet pozná skutečnou hru
        fields.Title = String(fields.Title || '').replace(fields.Hra, real);
        fields.Hra = real;
      }
      try {
        await sp.addAnswer(fields);
        odeslane.add(it.id);
        await store.queueDel(it.id).then(() => odeslane.delete(it.id)).catch(() => {});
        markOk();
        net.error = '';
      } catch (e) {
        it.tries = (it.tries || 0) + 1; it.lastError = e.message;
        await store.queuePut(it);
        markFail(e);
        break;
      }
    }
  } finally {
    if (flushing === beh) { flushing = 0; net.sending = false; }
    await refreshCount();
  }
}

// ---------- pilulka ----------
export function pill(onExplain) {
  const el = h('button', { class: 'pill', type: 'button' });
  const render = () => {
    let cls = 'pill', mk = 'ok', text = 'Uloženo';
    if (!auth.enabled) { mk = 'opt'; text = 'Jen v tabletu'; }
    else if (auth.test && net.offline) { cls += ' warn'; mk = 'wait'; text = net.pending ? `Test bez sítě – čeká ${net.pending}` : 'Test bez sítě'; }
    else if (!auth.account || auth.needsLogin) { cls += ' warn'; mk = 'bad'; text = net.pending ? `Nepřihlášeno – čeká ${net.pending}` : 'Nepřihlášeno'; }
    else if (net.offline && net.pending) { cls += ' warn'; mk = 'wait'; text = `Bez sítě – čeká ${net.pending}`; }
    else if (net.offline) { cls += ' warn'; mk = 'wait'; text = 'Bez sítě'; }
    else if (net.error) { cls += ' warn'; mk = 'bad'; text = net.pending ? `Chyba ukládání – čeká ${net.pending}` : 'Chyba spojení'; }
    else if (net.pending || net.sending) { mk = 'wait'; text = 'Ukládám…'; }
    el.className = cls;
    el.replaceChildren(h('span', { class: `mark ${mk}`, 'aria-hidden': 'true' }), text);
  };
  el.addEventListener('click', () => onExplain && onExplain(explain()));
  onNet(render);
  render();
  return el;
}

export function explain() {
  if (auth.test) return `Testovací režim: místo SharePointu je náhrada v tomto prohlížeči (sdílí ji všechny karty).${net.offline ? ' Teď je zapnutý simulovaný výpadek sítě.' : ''}${net.pending ? ` Ve frontě čeká ${net.pending} záznamů.` : ''}`;
  if (!auth.enabled) return 'Aplikace nemá vyplněné přihlášení k Microsoftu (js/config.js). Hra jede jen v tabletu, svolání udělejte hlasem.';
  if (!auth.account || auth.needsLogin) return `Tablet není přihlášený k SharePointu. Hra jede dál a všechno se ukládá v tabletu. Učitel ho přihlásí PINem ve správě tabletu.${net.pending ? ` Čeká ${net.pending} záznamů.` : ''}`;
  if (net.offline) return `Tablet teď nemá síť. Nevadí – hraje se dál a odpovědi se odešlou, až se síť vrátí.${net.pending ? ` Čeká ${net.pending} záznamů.` : ''}`;
  if (net.error) return `SharePoint teď nefunguje: ${net.error}. Zkouším to znovu, hra jede dál a všechno je uložené v tabletu. Svolání udělejte hlasem.`;
  if (net.pending) return `Odesílám ${net.pending} záznamů do SharePointu.`;
  return 'Všechno je uložené v tabletu i v SharePointu.';
}
