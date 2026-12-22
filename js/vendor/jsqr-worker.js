// Čtení QR mimo hlavní vlákno: aplikace se při skenování neseká ani na slabém tabletu.
/* global importScripts, jsQR */
importScripts('jsqr.js');
self.onmessage = (e) => {
  const { buf, w, h } = e.data;
  let text = null;
  try { text = jsQR(new Uint8ClampedArray(buf), w, h, { inversionAttempts: 'dontInvert' })?.data || null; } catch { /* další snímek */ }
  self.postMessage(text);
};
