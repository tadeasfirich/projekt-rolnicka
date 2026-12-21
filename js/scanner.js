// Skener QR přímo v aplikaci. Čte ho BarcodeDetector (Chrome na Androidu); kde není nebo selže,
// převezme to knihovna jsQR z tohoto webu. Obojí funguje bez internetu. Poslední záloha je kód pod QR.

import { h, modal } from './ui.js';

export function scannerSupported() {
  return !!navigator.mediaDevices?.getUserMedia;
}

let jsqrP = null;
function loadJsQr() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  jsqrP = jsqrP || new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/jsqr.js';
    s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error('jsQR')));
    s.onerror = () => { jsqrP = null; reject(new Error('jsQR')); };
    document.head.append(s);
  });
  return jsqrP;
}

// čtečka: funkce (video) → text nebo null
async function nativeReader() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    return async (video) => (await det.detect(video))[0]?.rawValue || null;
  } catch { return null; }
}
async function jsqrReader() {
  const jsQR = await loadJsQr();
  const canvas = document.createElement('canvas');
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
    if (!canvas.width || !canvas.height) return null;
    cx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = cx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

let closeOpen = null;
export function closeScanner() { if (closeOpen) closeOpen(); }

// onResult(text) – text z QR (adresa s ?st=… nebo cokoli jiného)
export function openScanner(onResult) {
  if (!scannerSupported()) {
    modal((close) => [
      h('h2', { class: 'dlg-title' }, 'Skener tu nejde'),
      h('p', { class: 'dlg-text' }, 'Opište čtyřpísmenný kód pod QR.'),
      h('button', { class: 'btn primary wide', onclick: () => close() }, 'Rozumím'),
    ]);
    return;
  }
  closeScanner();
  let stream = null, stop = false;
  const video = h('video', { class: 'scan-video', playsinline: true, muted: true, autoplay: true });
  video.muted = true;
  const msg = h('p', { class: 'dlg-text' }, 'Namiřte tablet na QR kód na plakátu.');
  const close = modal((cl) => [
    h('h2', { class: 'dlg-title' }, 'Naskenovat QR'),
    msg,
    h('div', { class: 'scan-frame' }, video, h('span', { class: 'scan-aim', 'aria-hidden': 'true' })),
    h('button', { class: 'btn ghost wide', onclick: () => cl() }, 'Zavřít a opsat kód'),
  ], { onClose: () => { stop = true; closeOpen = null; stream?.getTracks().forEach((t) => t.stop()); } });
  closeOpen = close;

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch {
      msg.textContent = 'Fotoaparát se nepodařilo spustit. Zavřete okno a opište čtyřpísmenný kód pod QR.';
      return;
    }
    if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = stream;
    await video.play().catch(() => {});
    let read = await nativeReader(), native = !!read, errors = 0;
    const started = Date.now();
    const loop = async () => {
      if (stop) return;
      if (video.readyState >= 2) {
        try {
          if (!read) read = await jsqrReader();
          const txt = await read(video);
          errors = 0;
          if (stop) return;
          if (txt) { close(); onResult(txt); return; }
        } catch {
          errors += 1;
          if (native && errors >= 4) { native = false; read = null; errors = 0; } // čtečka v Androidu nefunguje → jsQR
        }
      }
      if (Date.now() - started > 12000) msg.textContent = 'Nejde to? Zavřete okno a opište čtyřpísmenný kód pod QR.';
      setTimeout(loop, 180);
    };
    loop();
  })();
}
