// Fotky a videa z mini-akcí: výběr z fotoaparátu nebo galerie, zmenšení fotek, uložení jen v tabletu.

import { h } from './ui.js';
import * as store from './store.js';

const MAX_SIDE = 1600;
const MAX_VIDEO = 60 * 1024 * 1024;

// Zmenší fotku (JPEG, delší strana 1600 px), ať se do tabletu vejde hodně fotek.
export async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), hgt = Math.round(bmp.height * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = hgt;
    c.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
    return blob || file;
  } catch {
    return file;
  }
}

// Skrytý výběr souboru. capture = otevře rovnou fotoaparát (na Androidu), jinak galerie/soubory.
function picker({ video = false, capture = false, onFiles }) {
  const inp = h('input', { type: 'file', accept: video ? 'video/*' : 'image/*', hidden: true });
  if (capture) inp.setAttribute('capture', 'environment');
  if (!capture) inp.multiple = true;
  inp.addEventListener('change', () => { const files = [...inp.files]; inp.value = ''; if (files.length) onFiles(files); });
  return inp;
}

// Ovládání mini-akce s fotkou nebo videem. prefix = klíč v IndexedDB (hra|stanoviště|).
// onChange(počet) se zavolá po každém přidání.
export function mediaControl({ type, prefix, onChange, disabled = false }) {
  const video = type === 'video';
  const thumbs = h('div', { class: 'thumbs' });
  const status = h('p', { class: 'small muted media-status' });
  const urls = [];

  async function refresh() {
    urls.forEach((u) => URL.revokeObjectURL(u)); urls.length = 0;
    const list = await store.mediaList(prefix);
    thumbs.replaceChildren(...list.map(({ blob }) => {
      const u = URL.createObjectURL(blob); urls.push(u);
      return String(blob.type).startsWith('video')
        ? h('video', { src: u, class: 'thumb', controls: true, playsinline: true, preload: 'metadata' })
        : h('img', { src: u, class: 'thumb', alt: 'Fotka týmu' });
    }));
    return list.length;
  }

  async function add(files) {
    status.textContent = 'Ukládám…';
    let n = 0;
    for (const f of files) {
      let blob = f;
      if (f.type.startsWith('image')) blob = await shrinkImage(f);
      else if (f.size > MAX_VIDEO) { status.textContent = 'Video je moc dlouhé. Natočte kratší (pár sekund).'; continue; }
      await store.mediaPut(`${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, blob);
      n++;
    }
    const count = await refresh();
    if (n) status.textContent = video ? 'Video je uložené v tabletu.' : `${count === 1 ? 'Fotka je uložená' : 'Fotky jsou uložené'} v tabletu.`;
    onChange && onChange(count);
  }

  const camIn = picker({ video, capture: true, onFiles: add });
  const galIn = picker({ video, capture: false, onFiles: add });
  const el = h('div', { class: 'media-ctl' },
    disabled ? null : h('div', { class: 'media-btns' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => camIn.click() }, h('span', { class: video ? 'ico-rec' : 'ico-cam', 'aria-hidden': 'true' }), video ? 'Natočit video' : 'Vyfotit'),
      h('button', { type: 'button', class: 'btn', onclick: () => galIn.click() }, h('span', { class: 'ico-gal', 'aria-hidden': 'true' }), 'Nahrát z galerie')),
    camIn, galIn, thumbs, status);
  refresh().then((c) => onChange && onChange(c, true));
  return el;
}

// Všechny fotky a videa týmu (na konec hry)
export async function gallery(prefix) {
  const list = await store.mediaList(prefix);
  if (!list.length) return null;
  return h('div', { class: 'thumbs gallery' }, list.map(({ blob }) => {
    const u = URL.createObjectURL(blob);
    return String(blob.type).startsWith('video')
      ? h('video', { src: u, class: 'thumb', controls: true, playsinline: true, preload: 'metadata' })
      : h('img', { src: u, class: 'thumb', alt: 'Fotka týmu' });
  }));
}
