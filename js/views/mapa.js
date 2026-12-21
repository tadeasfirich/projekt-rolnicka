// Mapa na zapíchnutí špendlíku (úkol moučná válka). Bez internetu a bez vyhledávání:
// jen obrys Španělska, sousední země, moře a popsaná města. Špendlík se počítá k nejbližšímu městu.

import { h } from '../ui.js';
import { SPAIN_MAP as M } from '../mapa-spanelsko.js';
import { EUROPE_MAP as E } from '../mapa-evropa.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k !== null && k !== undefined) el.append(k);
  return el;
};

const VIEWS = {
  cela: { box: [0, 0, M.w, M.h], label: 'Celé Španělsko' },
  vychod: { box: [330, 215, 380, 291], label: 'Přiblížit východ' },
};

// Nejbližší popsané město ke špendlíku (v souřadnicích mapy)
// Ibi je na mapě hned vedle Alicante. Kousek kolem Ibi se proto počítá jako zásah i pod širokým prstem.
export function nearestCity(x, y) {
  const ibi = M.cities.find((c) => c.name === 'Ibi');
  if (ibi && Math.hypot(ibi.x - x, ibi.y - y) < 14) return 'Ibi';
  let best = null, bd = Infinity;
  for (const c of M.cities) { const d = Math.hypot(c.x - x, c.y - y); if (d < bd) { bd = d; best = c; } }
  return best && bd < 60 ? best.name : 'nic';
}

// Slepá mapa Evropy: trefil se tým do Islandu (nebo těsně vedle na moři)?
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function europeHit(x, y) {
  const t = E.target;
  if (t.rings.some((r) => inRing(x, y, r))) return t.name;
  const near = t.rings.some((r) => r.some(([px, py]) => Math.hypot(px - x, py - y) < 14));
  return near ? t.name : 'jinde';
}

function blindMap({ value, onChange }) {
  let pin = value && value.x ? { x: value.x, y: value.y } : null;
  const box = h('div', { class: 'map-box' });
  const draw = () => {
    const svg = s('svg', { viewBox: `0 0 ${E.w} ${E.h}`, class: 'map-svg', role: 'img', 'aria-label': 'Slepá mapa Evropy – ťuknutím zapíchnete špendlík' },
      s('rect', { x: -100, y: -100, width: E.w + 200, height: E.h + 200, class: 'm-sea' }),
      s('path', { d: E.land, class: 'm-es', 'stroke-width': 0.9 }),
      s('path', { d: E.target.path, class: 'm-es', 'stroke-width': 0.9 }),
      pin ? s('g', { class: 'm-pin' },
        s('line', { x1: pin.x, y1: pin.y, x2: pin.x, y2: pin.y - 22, 'stroke-width': 3 }),
        s('circle', { cx: pin.x, cy: pin.y - 26, r: 8 }),
        s('circle', { cx: pin.x, cy: pin.y, r: 2.5, class: 'tip' })) : null);
    svg.addEventListener('click', (e) => {
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      pin = { x: +p.x.toFixed(1), y: +p.y.toFixed(1) };
      onChange({ ...pin, nearest: europeHit(pin.x, pin.y) });
      draw();
    });
    box.replaceChildren(svg);
  };
  draw();
  return h('div', { class: 'map-ctl' }, box, h('small', { class: 'muted' }, 'Slepá mapa – bez názvů. Ťukněte tam, kde leží Island. Špendlík jde přesunout dalším ťuknutím.'));
}

// value: { x, y, nearest } nebo nic; onChange(value)
export function mapControl({ map = 'spanelsko', value, onChange }) {
  if (map === 'evropa') return blindMap({ value, onChange });
  let view = 'cela';
  let pin = value && value.x ? { x: value.x, y: value.y } : null;
  const wrap = h('div', { class: 'map-ctl' });
  const svgBox = h('div', { class: 'map-box' });
  const btns = h('div', { class: 'seg map-zoom' });

  function draw() {
    const [bx, by, bw, bh] = VIEWS[view].box;
    const k = bw / M.w; // měřítko: v přiblížení zmenšit písmo a značky
    const svg = s('svg', { viewBox: `${bx} ${by} ${bw} ${bh}`, class: 'map-svg', role: 'img', 'aria-label': 'Mapa Španělska – ťuknutím zapíchnete špendlík' },
      s('rect', { x: -100, y: -100, width: M.w + 200, height: M.h + 200, class: 'm-sea' }),
      ['pt', 'fr', 'ad', 'ma', 'dz'].map((c) => M.land[c] ? s('path', { d: M.land[c], class: 'm-other', 'stroke-width': 1 * k }) : null),
      s('path', { d: M.land.es, class: 'm-es', 'stroke-width': 1.6 * k }),
      M.labels.map((l) => s('text', {
        x: l.x, y: l.y, class: ['m-label', l.big ? 'm-big' : '', l.small ? 'm-small' : ''].join(' '),
        'font-size': (l.big ? 20 : l.small ? 9 : 11) * k,
        transform: l.rot ? `rotate(${l.rot} ${l.x} ${l.y})` : null, 'text-anchor': 'middle',
      }, l.text)),
      M.cities.map((c) => s('g', { class: 'm-city' },
        s('rect', { x: c.x - 2.6 * k, y: c.y - 2.6 * k, width: 5.2 * k, height: 5.2 * k }),
        s('text', { x: c.x + c.dx * k, y: c.y + c.dy * k, 'font-size': 13 * k, 'text-anchor': c.anchor }, c.name))),
      pin ? s('g', { class: 'm-pin' },
        s('line', { x1: pin.x, y1: pin.y, x2: pin.x, y2: pin.y - 22 * k, 'stroke-width': 3 * k }),
        s('circle', { cx: pin.x, cy: pin.y - 26 * k, r: 8 * k }),
        s('circle', { cx: pin.x, cy: pin.y, r: 2.5 * k, class: 'tip' })) : null);
    svg.addEventListener('click', (e) => {
      const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      pin = { x: +p.x.toFixed(1), y: +p.y.toFixed(1) };
      onChange({ ...pin, nearest: nearestCity(pin.x, pin.y) });
      draw();
    });
    svgBox.replaceChildren(svg);
    btns.replaceChildren(...Object.entries(VIEWS).map(([id, v]) => h('button', { type: 'button', 'aria-pressed': String(id === view), onclick: () => { view = id; draw(); } }, v.label)));
  }
  draw();
  wrap.append(btns, svgBox, h('small', { class: 'muted' }, 'Ťukněte do mapy. Špendlík jde přesunout dalším ťuknutím.'));
  return wrap;
}
