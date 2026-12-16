// Pick a photo, frame it in a circle (drag to move, slider to zoom), upload a small 256×256 WebP.
import { h, modal, toast } from './ui.js';

/** Upload a Blob to this table. Works for the GM and for players (their own photos). */
export async function uploadBlob(app, blob) {
  if (app.upload) return app.upload(blob); // the stand-alone sheet page uploads to the sheet instead
  const headers = { 'content-type': blob.type || 'image/webp' };
  if (app.gmKey && app.isGM()) headers['x-gm-key'] = app.gmKey;
  else {
    headers['x-player-id'] = localStorage.getItem(`nimble:pid:${app.cid}`) || '';
    headers['x-player-secret'] = localStorage.getItem(`nimble:secret:${app.cid}`) || '';
  }
  const r = await fetch(`/api/campaigns/${app.cid}/upload`, { method: 'POST', headers, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Upload failed');
  return j.url;
}

const OUT = 256;

/** Opens the picker; resolves with the uploaded URL ('' to remove, null if cancelled). */
export function pickPhoto(app, { title = 'Token photo', current = '', ring = '#6fb3e0' } = {}) {
  return new Promise((resolve) => {
    let img = null, zoom = 1, ox = 0, oy = 0, drag = null, done = false, saving = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const cv = h('canvas', { class: 'crop', width: OUT, height: OUT });
    const ctx = cv.getContext('2d');
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
    const zoomIn = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, disabled: true });
    const hint = h('p', { class: 'muted small' }, 'Choose a picture, then drag it to frame the face. It is resized to a small circle, so any photo works.');

    const base = () => (img ? Math.max(OUT / img.naturalWidth, OUT / img.naturalHeight) : 1);
    const clampOffsets = () => {
      if (!img) return;
      const w = img.naturalWidth * base() * zoom, hgt = img.naturalHeight * base() * zoom;
      ox = Math.min(0, Math.max(OUT - w, ox)); oy = Math.min(0, Math.max(OUT - hgt, oy));
    };
    const draw = (forExport) => {
      ctx.clearRect(0, 0, OUT, OUT);
      ctx.save();
      ctx.beginPath(); ctx.arc(OUT / 2, OUT / 2, OUT / 2, 0, 7); ctx.clip();
      ctx.fillStyle = '#23252b'; ctx.fillRect(0, 0, OUT, OUT);
      if (img) { const s = base() * zoom; ctx.drawImage(img, ox, oy, img.naturalWidth * s, img.naturalHeight * s); }
      ctx.restore();
      if (!forExport) { ctx.lineWidth = 6; ctx.strokeStyle = ring; ctx.beginPath(); ctx.arc(OUT / 2, OUT / 2, OUT / 2 - 3, 0, 7); ctx.stroke(); }
    };
    const load = (src) => {
      const im = new Image();
      im.onload = () => {
        img = im; zoom = 1; zoomIn.value = 1; zoomIn.disabled = false;
        const s = base();
        ox = (OUT - im.naturalWidth * s) / 2; oy = (OUT - im.naturalHeight * s) / 2;
        draw();
      };
      im.onerror = () => toast('Could not read that image', 'bad');
      im.src = src;
    };
    file.onchange = () => {
      const f = file.files[0];
      if (!f) return;
      if (f.size > 30 * 1024 * 1024) { toast('That file is too big', 'bad'); return; }
      load(URL.createObjectURL(f));
    };
    zoomIn.oninput = () => {
      const old = zoom; zoom = Number(zoomIn.value);
      // zoom around the centre
      ox = OUT / 2 - ((OUT / 2 - ox) * zoom) / old; oy = OUT / 2 - ((OUT / 2 - oy) * zoom) / old;
      clampOffsets(); draw();
    };
    cv.addEventListener('pointerdown', (e) => { if (!img) return; drag = { x: e.clientX, y: e.clientY, ox, oy }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const k = OUT / cv.getBoundingClientRect().width;
      ox = drag.ox + (e.clientX - drag.x) * k; oy = drag.oy + (e.clientY - drag.y) * k;
      clampOffsets(); draw();
    });
    cv.addEventListener('pointerup', () => { drag = null; });
    if (current) load(current); else draw();

    const m = modal(title, h('div', { class: 'stack photo-pick' }, h('div', { class: 'crop-wrap' }, cv), file, h('label', { class: 'field' }, h('span', null, 'Zoom'), zoomIn), hint), [
      current ? { label: 'Remove photo', onClick: () => finish('') } : null,
      { label: 'Cancel', onClick: () => finish(null) },
      { label: 'Save', primary: true, onClick: () => {
        if (!img) { toast('Choose a picture first', 'bad'); return false; }
        draw(true);
        saving = true;
        cv.toBlob(async (blob) => {
          try { finish(await uploadBlob(app, blob)); } catch (e) { toast(e.message, 'bad'); finish(null); }
        }, 'image/webp', 0.9);
        return true;
      } },
    ].filter(Boolean));
    // closing with × or Esc counts as cancel
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!saving) setTimeout(() => finish(null), 0); } });
    obs.observe(document.body, { childList: true });
  });
}
