// Skener QR přímo v aplikaci. Čte ho BarcodeDetector (Chrome na Androidu); kde není nebo selže,
// převezme to knihovna jsQR z tohoto webu. Obojí funguje bez internetu. Poslední záloha je kód pod QR.

import { h, modal } from './ui.js';

export function scannerSupported() {
  return !!navigator.mediaDevices?.getUserMedia;
}

const limit = (p, ms) => Promise.race([p, new Promise((_, no) => { setTimeout(() => no(new Error('limit')), ms); })]);

// čtečka: funkce (video) → text nebo null
async function nativeReader() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await limit(window.BarcodeDetector.getSupportedFormats(), 1500); // na některých tabletech neodpoví nikdy
    if (!formats.includes('qr_code')) return null;
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    return async (video) => (await limit(det.detect(video), 1500))[0]?.rawValue || null;
  } catch { return null; }
}
function jsqrReader() {
  const worker = new Worker('js/vendor/jsqr-worker.js');
  const canvas = document.createElement('canvas');
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  const read = async (video) => {
    const k = Math.min(1, 600 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * k), hh = Math.round(video.videoHeight * k);
    if (!w || !hh) return null;
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
    cx.drawImage(video, 0, 0, w, hh);
    const { buffer } = cx.getImageData(0, 0, w, hh).data;
    return limit(new Promise((ok, no) => {
      worker.onmessage = (e) => ok(e.data); worker.onerror = no;
      worker.postMessage({ buf: buffer, w, h: hh }, [buffer]);
    }), 4000);
  };
  read.close = () => worker.terminate();
  return read;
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
  let stream = null, stop = false, js = null;
  const video = h('video', { class: 'scan-video', playsinline: true, muted: true, autoplay: true });
  video.muted = true;
  const msg = h('p', { class: 'dlg-text' }, 'Namiřte tablet na QR kód na plakátu.');
  const close = modal((cl) => [
    h('h2', { class: 'dlg-title' }, 'Naskenovat QR'),
    msg,
    h('div', { class: 'scan-frame' }, video, h('span', { class: 'scan-aim', 'aria-hidden': 'true' })),
    h('button', { class: 'btn ghost wide', onclick: () => cl() }, 'Zavřít a opsat kód'),
  ], { onClose: () => { stop = true; closeOpen = null; document.removeEventListener('visibilitychange', navrat); js?.close(); stream?.getTracks().forEach((t) => t.stop()); video.srcObject = null; } });
  closeOpen = close;

  async function startCam() {
    stream?.getTracks().forEach((t) => t.stop());
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 960 }, height: { ideal: 540 } }, audio: false });
    } catch {
      msg.textContent = 'Fotoaparát se nepodařilo spustit. Zavřete okno a opište čtyřpísmenný kód pod QR.';
      return false;
    }
    if (stop) { s.getTracks().forEach((t) => t.stop()); return false; }
    stream = s;
    video.srcObject = s;
    await limit(video.play(), 3000).catch(() => {}); // někdy se neozve, i když obraz běží
    return true;
  }
  // Android fotoaparát po odchodu z aplikace vypne. Po návratu ho spustit znovu, jinak zůstane černý obraz.
  function navrat() { if (!stop && document.visibilityState === 'visible' && stream && stream.getVideoTracks()[0]?.readyState !== 'live') startCam(); }
  document.addEventListener('visibilitychange', navrat);

  (async () => {
    if (!(await startCam())) return;
    const nat = await nativeReader();
    let chyby = 0;
    const started = Date.now();
    const hotovo = (txt) => { if (stop || !txt) return false; close(); onResult(txt); return true; };
    const loop = async () => {
      if (stop) return;
      if (video.readyState >= 2) {
        if (nat && chyby < 4) {
          try { if (hotovo(await nat(video))) return; chyby = 0; } catch { chyby += 1; }
        }
        // čtečka z Androidu chybí, selhává, nebo 3 s nic nenašla: přidá se vlastní, běží stranou v pracovním vlákně
        if (!stop && (!nat || chyby >= 4 || Date.now() - started > 3000)) {
          try { js = js || jsqrReader(); if (hotovo(await js(video))) return; } catch { js?.close(); js = null; }
        }
      }
      if (stop) return;
      if (Date.now() - started > 8000) msg.textContent = 'Nejde to? Zavřete okno a opište čtyřpísmenný kód pod QR.';
      setTimeout(loop, 220);
    };
    loop();
  })();
}
