// Skener QR přímo v aplikaci (BarcodeDetector v Chromu na Androidu). Kde není, poradí fotoaparát nebo kód.

import { h, modal } from './ui.js';

export function scannerSupported() {
  return 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

// onResult(text) – text z QR (adresa s ?st=… nebo cokoli jiného)
export function openScanner(onResult) {
  if (!scannerSupported()) {
    modal((close) => [
      h('h2', { class: 'dlg-title' }, 'Skener tu nejde'),
      h('p', { class: 'dlg-text' }, 'Naskenujte QR běžným fotoaparátem tabletu, nebo opište čtyřpísmenný kód pod QR.'),
      h('button', { class: 'btn primary wide', onclick: () => close() }, 'Rozumím'),
    ]);
    return;
  }
  let stream = null, stop = false;
  const video = h('video', { class: 'scan-video', playsinline: true, muted: true, autoplay: true });
  const msg = h('p', { class: 'dlg-text' }, 'Namiřte tablet na QR kód na plakátu.');
  const close = modal((cl) => [
    h('h2', { class: 'dlg-title' }, 'Naskenovat QR'),
    msg,
    h('div', { class: 'scan-frame' }, video, h('span', { class: 'scan-aim', 'aria-hidden': 'true' })),
    h('button', { class: 'btn ghost wide', onclick: () => cl() }, 'Zavřít'),
  ], { onClose: () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); } });

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      const loop = async () => {
        if (stop) return;
        try {
          const codes = await det.detect(video);
          if (codes.length) { const txt = codes[0].rawValue; close(); onResult(txt); return; }
        } catch { /* další snímek */ }
        setTimeout(loop, 180);
      };
      loop();
    } catch {
      msg.textContent = 'Fotoaparát se nepodařilo spustit. Povolte ho v Chromu, nebo opište kód pod QR.';
    }
  })();
}
