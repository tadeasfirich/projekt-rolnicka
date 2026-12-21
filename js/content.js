// Načtení obsahu hry z data/*.json. Vždy nejdřív ze sítě (změna cíle na poslední chvíli platí hned),
// při výpadku z poslední uložené kopie v zařízení.

import * as store from './store.js';
import { normalizeStations, buildClass, classIds } from './game.js';

async function fetchJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

export async function loadContent() {
  let cil, stanoviste, source = 'net';
  try {
    [cil, stanoviste] = await Promise.all([fetchJson('data/cil.json'), fetchJson('data/stanoviste.json')]);
    await store.set('content', { cil, stanoviste, at: Date.now() });
  } catch (e) {
    const cached = await store.get('content');
    if (!cached) throw new Error(`Obsah hry se nepodařilo načíst (${e.message}). Zkontrolujte síť nebo JSON soubory.`);
    ({ cil, stanoviste } = cached);
    source = 'cache';
  }
  const stations = normalizeStations(stanoviste);
  const byId = Object.fromEntries(stations.map((s) => [s.id, s]));
  const classes = Object.fromEntries(classIds(cil).map((id) => [id, buildClass(cil, id)]));
  return {
    source,
    tutorial: cil.tutorial,
    classes,
    classIds: classIds(cil),
    stations,
    byId,
    ids: stations.map((s) => s.id),
    byCode: Object.fromEntries(stations.map((s) => [String(s.code).toUpperCase(), s])),
  };
}
