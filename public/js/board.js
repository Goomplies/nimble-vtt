// Battle map canvas: rendering + pointer tools (select/move, measure, paint, walls, fog, place, spell templates).
import { key } from './los.js';
import { templateCells, tokensInCells } from './geometry.js';
import { initials } from './ui.js';

const TILE = {
  floor: '#2b2d34', wall: '#121317', door: '#2b2d34', 'door-open': '#2b2d34', difficult: '#2b2d34', water: '#1c3347', pit: '#08080a',
};
const DISP = { hero: '#6fb3e0', ally: '#8fd18a', neutral: '#c9c9c9', enemy: '#e0736f' };
const COND_COLOR = { Dying: '#e0736f', Dead: '#777', Bloodied: '#c0504d', Prone: '#d9a441', Poisoned: '#7fbf4d', Frightened: '#b48ad9', Dazed: '#e6d06a', Slowed: '#6fa8dc', Restrained: '#a67c52', Grappled: '#a67c52', Smoldering: '#ff8a3d', Charged: '#7fd4ff', Blind: '#999', Invisible: '#ddd', Hidden: '#555', Concentrating: '#c99be8', Taunted: '#ff6f91', Incapacitated: '#888' };

export { templateCells, tokensInCells } from './geometry.js';

// ----------------------------------------------------------------------------- board
export function createBoard(canvas, app) {
  const ctx = canvas.getContext('2d');
  const cam = { x: 0, y: 0, z: 1 };
  const images = new Map();
  let dirty = true, dpr = 1, W = 0, H = 0;
  let drag = null;           // active pointer gesture
  let hover = { cx: -1, cy: -1, wx: 0, wy: 0 };
  let wallChain = null;      // {x,y} start of next wall segment
  let painted = null;        // pending paint cells Map key->[x,y,v]
  const pings = [];
  let fogCanvas = null, fogKey = '';
  let centered = '';

  const S = () => app.state?.scene;
  const G = () => S()?.gridPx || 50;

  function resize() {
    dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const toWorld = (px, py) => ({ x: (px - W / 2) / cam.z + cam.x, y: (py - H / 2) / cam.z + cam.y });
  const toCell = (px, py) => { const w = toWorld(px, py); return { cx: Math.floor(w.x / G()), cy: Math.floor(w.y / G()), gx: w.x / G(), gy: w.y / G() }; };

  function centerOn(gx, gy, zoom) {
    cam.x = gx * G(); cam.y = gy * G();
    if (zoom) cam.z = zoom;
    dirty = true;
  }
  function fit() {
    const s = S(); if (!s) return;
    // on phones the bottom sheet and hotbar cover the lower part of the map
    const covered = window.matchMedia('(max-width: 760px)').matches ? 150 : 60;
    const avail = Math.max(120, H - covered);
    const z = Math.max(0.15, Math.min(2, Math.min(W / (s.cols * G() + 40), avail / (s.rows * G() + 40))));
    // a player on a small screen: centre on their own hero at a readable zoom instead
    if (!app.isGM() && z < 0.6) {
      const mine = Object.values(s.tokens || {}).find(t => !t.hidden && canMove(t));
      if (mine) { const zz = 0.75; centerOn(mine.x + 0.5, mine.y + 0.5 + covered / 2 / zz / G(), zz); return; }
    }
    centerOn(s.cols / 2, s.rows / 2 + covered / 2 / z / G(), z);
  }

  function img(url) {
    if (!url) return null;
    if (images.has(url)) return images.get(url);
    const im = new Image();
    im.onload = () => { dirty = true; };
    im.src = url;
    images.set(url, im);
    return im;
  }

  // ------------------------------------------------------------------- drawing
  function draw() {
    const s = S();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#16171b';
    ctx.fillRect(0, 0, W, H);
    if (!s) return;
    if (centered !== s.id) { centered = s.id; fit(); }
    const g = G();
    ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, dpr * (W / 2 - cam.x * cam.z), dpr * (H / 2 - cam.y * cam.z));

    // board area
    ctx.fillStyle = s.bg ? '#101114' : '#1c1d22';
    ctx.fillRect(0, 0, s.cols * g, s.rows * g);
    const k = (g / 50) * (s.bg?.scale || 1); // world px per image px
    if (s.bg?.url) {
      const im = img(s.bg.url);
      if (im && im.complete && im.naturalWidth) ctx.drawImage(im, s.bg.x * g, s.bg.y * g, im.naturalWidth * k, im.naturalHeight * k);
    } else if (s.bg?.chunks) {
      // players: only the pieces of the map they have seen
      for (const ch of s.bg.chunks) {
        const im = img(ch.url);
        if (im && im.complete && im.naturalWidth) ctx.drawImage(im, s.bg.x * g + ch.x * k, s.bg.y * g + ch.y * k, ch.w * k + 0.5, ch.h * k + 0.5);
      }
    }
    // tiles
    const hasBg = !!(s.bg?.url || s.bg?.chunks);
    for (const [k, v] of Object.entries(s.tiles || {})) {
      const [x, y] = k.split(',').map(Number);
      if (hasBg && (v === 'floor' || v === 'difficult')) { if (v === 'difficult') dots(x, y, g); continue; }
      ctx.fillStyle = TILE[v] || '#333';
      if (hasBg && v === 'wall') ctx.globalAlpha = 0.85;
      ctx.fillRect(x * g, y * g, g, g);
      ctx.globalAlpha = 1;
      if (v === 'wall') { ctx.strokeStyle = '#1d1e24'; ctx.lineWidth = 1; ctx.strokeRect(x * g + 0.5, y * g + 0.5, g - 1, g - 1); }
      if (v === 'difficult') dots(x, y, g);
      if (v === 'door' || v === 'door-open') drawDoorTile(s, x, y, g, v === 'door-open');
    }
    // grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1 / cam.z;
    ctx.beginPath();
    for (let x = 0; x <= s.cols; x++) { ctx.moveTo(x * g, 0); ctx.lineTo(x * g, s.rows * g); }
    for (let y = 0; y <= s.rows; y++) { ctx.moveTo(0, y * g); ctx.lineTo(s.cols * g, y * g); }
    ctx.stroke();
    // wall segments
    for (const w of s.walls || []) {
      ctx.strokeStyle = w.door ? (w.open ? '#8a6a3b' : '#c98b3f') : (app.isGM() ? '#e8c26a' : '#0c0c0e');
      ctx.lineWidth = w.door ? 6 : 5;
      ctx.setLineDash(w.door && w.open ? [6, 6] : []);
      ctx.beginPath(); ctx.moveTo(w.x1 * g, w.y1 * g); ctx.lineTo(w.x2 * g, w.y2 * g); ctx.stroke();
      ctx.setLineDash([]);
    }

    // persistent spell effects broadcast by other players
    const now = performance.now();
    for (let i = app.fx.length - 1; i >= 0; i--) {
      const fx = app.fx[i];
      if (now > fx.until) { app.fx.splice(i, 1); continue; }
      const a = Math.min(1, (fx.until - now) / 1500);
      drawTemplate(fx.template, g, `rgba(232,194,106,${0.28 * a})`, `rgba(232,194,106,${0.08 * a})`, fx.label);
    }
    if (app.fx.length) dirty = true;
    // local spell preview
    if (app.template) {
      const t = app.template;
      drawTemplate(t.tpl, g, 'rgba(111,179,224,0.35)', 'rgba(111,179,224,0.09)', t.spell.name);
    }

    // tokens
    const sel = app.selected;
    const toks = Object.values(s.tokens || {}).sort((a, b) => (a.dead ? 0 : 1) - (b.dead ? 0 : 1) || b.size - a.size);
    for (const t of toks) {
      let tx = t.x, ty = t.y;
      if (drag?.kind === 'token' && drag.ids.includes(t.id)) { tx = t.x + drag.dx; ty = t.y + drag.dy; }
      drawToken(t, tx, ty, g, sel.has(t.id));
    }
    // current turn ring
    const cb = app.state.combat;
    if (cb?.active) {
      const e = cb.entries[cb.turn];
      for (const id of e?.tokenIds || []) {
        const t = s.tokens[id]; if (!t) continue;
        ctx.strokeStyle = '#e8c26a'; ctx.lineWidth = 3 / cam.z;
        ctx.setLineDash([8 / cam.z, 6 / cam.z]);
        ctx.strokeRect(t.x * g - 3, t.y * g - 3, t.size * g + 6, t.size * g + 6);
        ctx.setLineDash([]);
      }
    }

    // fog
    drawFog(s, g);

    // drawings & notes (above the fog, like pencil on the map)
    drawDrawings(s, g);

    // overlays: measure ruler, drag ruler, paint preview, wall preview
    if (drag?.kind === 'token' && (drag.dx || drag.dy)) {
      const t = s.tokens[drag.ids[0]];
      if (t) ruler(t.x + t.size / 2, t.y + t.size / 2, t.x + drag.dx + t.size / 2, t.y + drag.dy + t.size / 2, g, speedOf(t));
    }
    if (drag?.kind === 'measure') ruler(drag.sx, drag.sy, drag.ex, drag.ey, g);
    if (drag?.kind === 'rect') {
      const [x0, y0, x1, y1] = rectOf(drag);
      ctx.strokeStyle = '#e8c26a'; ctx.lineWidth = 2 / cam.z;
      ctx.strokeRect(x0 * g, y0 * g, (x1 - x0 + 1) * g, (y1 - y0 + 1) * g);
      label(`${x1 - x0 + 1} × ${y1 - y0 + 1}`, (x1 + 1) * g, y0 * g - 6);
    }
    if (app.tool === 'walls' && wallChain) {
      const p = snapPoint(hover.wx, hover.wy, drag?.alt);
      ctx.strokeStyle = app.wallDoor ? '#c98b3f' : '#e8c26a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(wallChain.x * g, wallChain.y * g); ctx.lineTo(p.x * g, p.y * g); ctx.stroke();
    }
    if (app.tool === 'walls' || app.tool === 'paint' || app.tool === 'fog') {
      if (app.tool === 'walls') { const p = snapPoint(hover.wx, hover.wy); ctx.fillStyle = '#e8c26a'; ctx.beginPath(); ctx.arc(p.x * g, p.y * g, 4 / cam.z, 0, 7); ctx.fill(); }
      else {
        const r = app.tool === 'fog' ? app.fogBrush.size - 1 : 0;
        ctx.strokeStyle = 'rgba(232,194,106,.8)'; ctx.lineWidth = 1.5 / cam.z;
        ctx.strokeRect((hover.cx - r) * g, (hover.cy - r) * g, (2 * r + 1) * g, (2 * r + 1) * g);
      }
    }
    // pings
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i];
      const age = (now - p.t) / 1400;
      if (age > 1) { pings.splice(i, 1); continue; }
      ctx.strokeStyle = p.color || '#e8c26a';
      ctx.globalAlpha = 1 - age;
      ctx.lineWidth = 3 / cam.z;
      for (const k of [0, 0.3]) { ctx.beginPath(); ctx.arc(p.x * g, p.y * g, (0.3 + (age + k) * 1.6) * g, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = 1;
      dirty = true;
    }
  }

  function dots(x, y, g) {
    ctx.fillStyle = 'rgba(200,180,120,.35)';
    for (const [a, b] of [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]]) { ctx.beginPath(); ctx.arc((x + a) * g, (y + b) * g, g * 0.05, 0, 7); ctx.fill(); }
  }
  function drawDoorTile(s, x, y, g, open) {
    const t = s.tiles;
    const horiz = (t[key(x - 1, y)] === 'wall' || t[key(x + 1, y)] === 'wall');
    ctx.fillStyle = open ? 'rgba(201,139,63,.35)' : '#c98b3f';
    if (horiz) ctx.fillRect(x * g + 2, (y + 0.38) * g, g - 4, g * 0.24);
    else ctx.fillRect((x + 0.38) * g, y * g + 2, g * 0.24, g - 4);
    if (open) { ctx.strokeStyle = '#c98b3f'; ctx.lineWidth = 2; ctx.strokeRect(x * g + 4, y * g + 4, g - 8, g - 8); }
  }

  function drawTemplate(tpl, g, strong, weak, text) {
    const s = S();
    const { light, hit } = templateCells(tpl, s);
    ctx.fillStyle = weak;
    for (const k of light) { const [x, y] = k.split(',').map(Number); ctx.fillRect(x * g, y * g, g, g); }
    ctx.fillStyle = strong;
    for (const k of hit) { const [x, y] = k.split(',').map(Number); ctx.fillRect(x * g + 1, y * g + 1, g - 2, g - 2); }
    if (text) label(text, tpl.tx * g, tpl.ty * g - 10);
  }

  function speedOf(t) {
    const a = app.state.actors?.[t.actorId];
    if (a?.sheet) return Number(a.sheet.speed) || 6;
    const sp = parseInt(a?.stat?.speed, 10);
    return Number.isFinite(sp) && sp > 0 ? sp : 6;
  }

  function drawToken(t, x, y, g, selected) {
    const r = (t.size * g) / 2;
    const cx = x * g + r, cy = y * g + r;
    const a = app.state.actors?.[t.actorId];
    const color = DISP[t.disposition] || '#aaa';
    ctx.save();
    if (t.hidden) ctx.globalAlpha = 0.45;
    if (t.dead) ctx.globalAlpha *= 0.55;
    // body
    ctx.beginPath(); ctx.arc(cx, cy, r - 3, 0, 7);
    ctx.fillStyle = '#23252b'; ctx.fill();
    const im = img(t.img || a?.img);
    if (im && im.complete && im.naturalWidth) {
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r - 4, 0, 7); ctx.clip();
      // cover-fit: fill the circle without stretching the photo
      const side = Math.min(im.naturalWidth, im.naturalHeight);
      ctx.drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, cx - r + 4, cy - r + 4, 2 * r - 8, 2 * r - 8);
      ctx.restore();
    } else {
      ctx.fillStyle = color; ctx.font = `600 ${Math.round(r * 0.72)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(initials(t.name), cx, cy + 1);
    }
    ctx.lineWidth = 3; ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, r - 3, 0, 7); ctx.stroke();
    // HP ring
    const hp = hpFrac(t, a);
    if (hp != null) {
      ctx.lineWidth = 3; ctx.strokeStyle = hp > 0.5 ? '#7fcf86' : hp > 0 ? '#e0a33f' : '#e0736f';
      ctx.beginPath(); ctx.arc(cx, cy, r - 0.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, hp)); ctx.stroke();
    }
    if (selected) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / cam.z; ctx.setLineDash([4 / cam.z, 3 / cam.z]); ctx.beginPath(); ctx.arc(cx, cy, r + 2, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
    // conditions
    const conds = (a?.type === 'hero' ? a.conditions : t.conditions) || [];
    conds.slice(0, 6).forEach((cname, i) => {
      const ang = Math.PI * 0.75 + i * 0.42;
      ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * (r - 4), cy + Math.sin(ang) * (r - 4), Math.max(4, g * 0.09), 0, 7);
      ctx.fillStyle = COND_COLOR[cname] || '#ccc'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#111'; ctx.stroke();
    });
    if (t.dead) {
      ctx.strokeStyle = '#e0736f'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - r * 0.5, cy - r * 0.5); ctx.lineTo(cx + r * 0.5, cy + r * 0.5); ctx.moveTo(cx + r * 0.5, cy - r * 0.5); ctx.lineTo(cx - r * 0.5, cy + r * 0.5); ctx.stroke();
    }
    ctx.restore();
    if (selected || (hover.cx >= x && hover.cx < x + t.size && hover.cy >= y && hover.cy < y + t.size) || cam.z > 1.4) {
      label(t.name + (t.hidden ? ' (hidden)' : ''), cx, y * g + t.size * g + 12, true);
    }
  }
  function hpFrac(t, a) {
    if (a?.type === 'hero') { const s = a.sheet; return s.maxHp ? s.hp / s.maxHp : null; }
    if (t.maxHp) return t.hp / t.maxHp;
    if (t.hpState === 'bloodied') return 0.45;
    if (t.hpState === 'healthy') return 1;
    if (t.hpState === 'down') return 0;
    return null;
  }

  function label(text, x, y, center) {
    ctx.save();
    ctx.font = `500 ${12 / cam.z}px Inter, system-ui, sans-serif`;
    const w = ctx.measureText(text).width;
    const px = center ? x - w / 2 : x;
    ctx.fillStyle = 'rgba(15,16,19,.85)';
    ctx.fillRect(px - 4 / cam.z, y - 10 / cam.z, w + 8 / cam.z, 16 / cam.z);
    ctx.fillStyle = '#e9e9ec'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(text, px, y - 2 / cam.z);
    ctx.restore();
  }

  function ruler(x0, y0, x1, y1, g, speed) {
    const d = Math.max(Math.abs(Math.round(x1 - x0)), Math.abs(Math.round(y1 - y0)));
    ctx.strokeStyle = '#e8c26a'; ctx.lineWidth = 2.5 / cam.z; ctx.setLineDash([10 / cam.z, 6 / cam.z]);
    ctx.beginPath(); ctx.moveTo(x0 * g, y0 * g); ctx.lineTo(x1 * g, y1 * g); ctx.stroke(); ctx.setLineDash([]);
    let txt = `${d} space${d === 1 ? '' : 's'} · ${d * 5} ft`;
    if (speed) { const acts = Math.ceil(d / speed); txt += d ? ` · ${acts} move${acts > 1 ? 's' : ''}` : ''; }
    label(txt, x1 * g + 14 / cam.z, y1 * g);
  }

  function drawFog(s, g) {
    const gmView = app.isGM() && !app.viewAs;
    let vis, known;
    if (app.isGM()) {
      if (s.fog === 'off') return;
      vis = new Set(app.state.vision || []);
      for (const k of s.revealed || []) vis.add(k);
      known = s.fog === 'los' ? new Set(s.explored || []) : new Set(s.revealed || []);
    } else {
      if (!s.vision) return;
      vis = new Set(s.vision); known = new Set(s.explored || []);
    }
    const fk = `${s.id}|${s.cols}x${s.rows}|${gmView}|${vis.size}|${known.size}|${[...vis].slice(0, 6).join(';')}|${app.revTick}`;
    if (fk !== fogKey || !fogCanvas) {
      fogKey = fk;
      fogCanvas = fogCanvas || document.createElement('canvas');
      fogCanvas.width = s.cols + 2; fogCanvas.height = s.rows + 2;
      const fc = fogCanvas.getContext('2d');
      const im = fc.createImageData(s.cols + 2, s.rows + 2);
      for (let y = -1; y <= s.rows; y++) for (let x = -1; x <= s.cols; x++) {
        const k = key(x, y);
        let a;
        if (vis.has(k)) a = 0;
        else if (known.has(k)) a = gmView ? 0.18 : 0.6;
        else a = gmView ? 0.4 : 1;
        const i = ((y + 1) * (s.cols + 2) + (x + 1)) * 4;
        im.data[i] = 10; im.data[i + 1] = 11; im.data[i + 2] = 14; im.data[i + 3] = Math.round(a * 255);
      }
      fc.putImageData(im, 0, 0);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fogCanvas, -g, -g, (s.cols + 2) * g, (s.rows + 2) * g);
    ctx.restore();
  }

  // ------------------------------------------------------------------- input
  function tokenAt(cx, cy) {
    const s = S(); if (!s) return null;
    const list = Object.values(s.tokens || {}).filter((t) => cx >= t.x && cx < t.x + t.size && cy >= t.y && cy < t.y + t.size);
    return list.sort((a, b) => (a.dead ? 1 : 0) - (b.dead ? 1 : 0))[0] || null;
  }
  function canMove(t) { return app.isGM() || t.mine || app.state.actors?.[t.actorId]?.owner === app.state.you.playerId; }
  function snapPoint(gx, gy, free) {
    if (free) return { x: Math.round(gx * 4) / 4, y: Math.round(gy * 4) / 4 };
    return { x: Math.round(gx), y: Math.round(gy) };
  }
  function rectOf(d) { return [Math.min(d.sx, d.ex), Math.min(d.sy, d.ey), Math.max(d.sx, d.ex), Math.max(d.sy, d.ey)]; }
  function drawDrawings(s, g) {
    const list = [...(s.drawings || [])];
    if (drag?.kind === 'draw') list.push({ pts: drag.pts, color: app.draw.color, w: app.draw.w, hidden: app.isGM() && !app.draw.show });
    const gmView = app.isGM() && !app.viewAs;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const d of list) {
      if (d.hidden && !gmView) continue;
      ctx.globalAlpha = d.hidden ? 0.55 : 0.95;
      if (d.hidden) ctx.setLineDash([6 / cam.z, 5 / cam.z]);
      if (d.text) {
        const fs = Math.max(10, 0.42 * g);
        ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4 / cam.z; ctx.strokeStyle = 'rgba(10,10,12,.85)';
        ctx.strokeText(d.text, d.pts[0] * g, d.pts[1] * g);
        ctx.fillStyle = d.color; ctx.fillText(d.text, d.pts[0] * g, d.pts[1] * g);
        if (d.hidden) { ctx.fillStyle = '#aaa'; ctx.fillText('👁‍🗨', d.pts[0] * g - fs * 1.2, d.pts[1] * g); }
      } else {
        ctx.strokeStyle = d.color; ctx.lineWidth = d.w * 1.2 / Math.max(0.6, cam.z) * Math.min(1, cam.z * 1.5);
        ctx.beginPath();
        ctx.moveTo(d.pts[0] * g, d.pts[1] * g);
        for (let i = 2; i < d.pts.length; i += 2) ctx.lineTo(d.pts[i] * g, d.pts[i + 1] * g);
        if (d.pts.length === 2) ctx.lineTo(d.pts[0] * g + 0.1, d.pts[1] * g);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }
  /** The drawing under a point (grid units), if any; `mineOnly` limits it to what you may erase. */
  function drawingNear(gx, gy, mineOnly) {
    const s = S();
    let best = null, bd = 0.45;
    for (const d of s.drawings || []) {
      if (mineOnly && !app.isGM() && d.by !== app.state.you.playerId) continue;
      if (d.text) {
        const w = d.text.length * 0.25 + 0.3;
        if (gx >= d.pts[0] - 0.6 && gx <= d.pts[0] + w && Math.abs(gy - d.pts[1]) < 0.4) return d;
        continue;
      }
      for (let i = 0; i + 1 < d.pts.length; i += 2) {
        const x1 = d.pts[i], y1 = d.pts[i + 1], x2 = d.pts[i + 2] ?? x1, y2 = d.pts[i + 3] ?? y1;
        const vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((gx - x1) * vx + (gy - y1) * vy) / l2));
        const dist = Math.hypot(gx - (x1 + t * vx), gy - (y1 + t * vy));
        if (dist < bd) { bd = dist; best = d; }
      }
    }
    return best;
  }

  function wallNear(gx, gy) {
    const s = S();
    let best = null, bd = 0.3;
    for (const w of s.walls || []) {
      const vx = w.x2 - w.x1, vy = w.y2 - w.y1;
      const l2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((gx - w.x1) * vx + (gy - w.y1) * vy) / l2));
      const d = Math.hypot(gx - (w.x1 + t * vx), gy - (w.y1 + t * vy));
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  function paintCell(x, y, v) {
    const s = S();
    if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) return;
    const k = key(x, y);
    painted.set(k, [x, y, v]);
    if (v) s.tiles[k] = v; else delete s.tiles[k];
    if (v === 'floor' || v === 'difficult' || v === 'water') {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = x + dx, ny = y + dy, nk = key(nx, ny);
        if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) continue;
        if (!s.tiles[nk]) { s.tiles[nk] = 'wall'; painted.set(nk, [nx, ny, 'wall']); }
      }
    }
  }
  function paintRect(x0, y0, x1, y1, brush) {
    if (brush === 'room') {
      for (let x = x0 - 1; x <= x1 + 1; x++) for (let y = y0 - 1; y <= y1 + 1; y++) {
        const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
        const s = S(); const k = key(x, y);
        if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) continue;
        if (inside) paintCellRaw(x, y, 'floor');
        else if (!s.tiles[k] || s.tiles[k] === 'wall') paintCellRaw(x, y, 'wall');
      }
    } else {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) paintCell(x, y, brush === 'erase' ? null : brush);
    }
  }
  function paintCellRaw(x, y, v) {
    const s = S(); const k = key(x, y);
    painted.set(k, [x, y, v]);
    if (v) s.tiles[k] = v; else delete s.tiles[k];
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // ---- touch: two fingers pinch-zoom and pan, a long press pings
  const touches = new Map();
  let pinch = null, longPress = null;
  const cancelLong = () => { clearTimeout(longPress); longPress = null; };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    cancelLong();
    if (touches.size === 2) {
      drag = null; painted = null;
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: cam.z, mid: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
      e.stopImmediatePropagation();
    } else if (touches.size === 1) {
      const c = toCell(e.offsetX, e.offsetY);
      longPress = setTimeout(() => { longPress = null; if (!drag || drag.kind === 'pan') { drag = null; app.ping(c.gx, c.gy); } }, 600);
    }
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return;
    const prev = touches.get(e.pointerId);
    if (Math.hypot(prev.x - e.offsetX, prev.y - e.offsetY) > 8) cancelLong();
    touches.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      cam.z = Math.max(0.15, Math.min(4, pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)));
      // keep the world point between the fingers under the fingers
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      cam.x = pinch.mid.x - (mx - W / 2) / cam.z; cam.y = pinch.mid.y - (my - H / 2) / cam.z;
      dirty = true;
      e.stopImmediatePropagation();
    }
  }, true);
  const touchEnd = (e) => {
    if (e.pointerType !== 'touch') return;
    touches.delete(e.pointerId);
    cancelLong();
    if (touches.size < 2 && pinch) { pinch = null; drag = null; e.stopImmediatePropagation(); }
  };
  canvas.addEventListener('pointerup', touchEnd, true);
  canvas.addEventListener('pointercancel', touchEnd, true);

  canvas.addEventListener('pointerdown', (e) => {
    const s = S(); if (!s) return;
    canvas.setPointerCapture(e.pointerId);
    const c = toCell(e.offsetX, e.offsetY);
    const w = toWorld(e.offsetX, e.offsetY);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && app.spaceDown)) {
      if (e.button === 2 && app.tool === 'walls') {
        if (wallChain) { wallChain = null; dirty = true; return; }
        const wl = wallNear(c.gx, c.gy);
        if (wl) app.send('walls.remove', { sceneId: s.id, ids: [wl.id] });
        return;
      }
      drag = { kind: 'pan', px: e.clientX, py: e.clientY, cx: cam.x, cy: cam.y };
      return;
    }
    if (e.altKey && app.tool !== 'walls') { app.ping(c.gx, c.gy); return; }

    if (app.template) {
      if (e.button === 0) app.confirmTemplate();
      return;
    }
    if (app.placing) { app.placing.onPlace(c.cx, c.cy); return; }

    switch (app.tool) {
      case 'measure': drag = { kind: 'measure', sx: c.cx + 0.5, sy: c.cy + 0.5, ex: c.cx + 0.5, ey: c.cy + 0.5 }; break;
      case 'paint': {
        painted = new Map();
        const brush = app.paint.brush;
        if (brush === 'room' || e.shiftKey) drag = { kind: 'rect', sx: c.cx, sy: c.cy, ex: c.cx, ey: c.cy, brush };
        else { drag = { kind: 'paint', brush }; paintCell(c.cx, c.cy, brush === 'erase' ? null : brush); }
        break;
      }
      case 'walls': {
        const p = snapPoint(c.gx, c.gy, e.altKey);
        if (!wallChain) wallChain = p;
        else if (p.x !== wallChain.x || p.y !== wallChain.y) {
          app.send('walls.add', { sceneId: s.id, walls: [{ x1: wallChain.x, y1: wallChain.y, x2: p.x, y2: p.y, door: app.wallDoor }] });
          wallChain = app.wallDoor ? null : p;
        }
        break;
      }
      case 'fog': drag = { kind: 'fog', cells: new Map() }; fogPaint(c.cx, c.cy); break;
      case 'draw': {
        const mode = app.draw.mode;
        if (mode === 'pen') drag = { kind: 'draw', pts: [round2(c.gx), round2(c.gy)] };
        else if (mode === 'text') app.drawText(c.gx, c.gy);
        else if (mode === 'erase') { drag = { kind: 'erase' }; eraseAt(c.gx, c.gy); }
        else if (mode === 'eye') {
          const d = drawingNear(c.gx, c.gy);
          if (d) app.send('draw.update', { sceneId: s.id, id: d.id, hidden: !d.hidden }).catch(() => {});
        }
        break;
      }
      default: {
        const t = tokenAt(c.cx, c.cy);
        // doors: click a door tile or door segment
        const tile = s.tiles?.[key(c.cx, c.cy)];
        if (!t && (tile === 'door' || tile === 'door-open')) { app.send('door.toggle', { sceneId: s.id, x: c.cx, y: c.cy }); return; }
        const wl = !t && wallNear(c.gx, c.gy);
        if (wl && wl.door) { app.send('door.toggle', { sceneId: s.id, wallId: wl.id }); return; }
        if (t) {
          if (e.shiftKey) app.toggleSelect(t.id); else if (!app.selected.has(t.id)) app.select([t.id]);
          if (canMove(t)) {
            const ids = [...app.selected].filter((id) => s.tokens[id] && canMove(s.tokens[id]));
            drag = { kind: 'token', ids, sx: c.cx, sy: c.cy, dx: 0, dy: 0 };
          }
          if (e.detail === 2) app.openToken(t);
        } else {
          app.select([]);
          drag = { kind: 'pan', px: e.clientX, py: e.clientY, cx: cam.x, cy: cam.y };
        }
      }
    }
    dirty = true;
  });

  const round2 = (v) => Math.round(v * 20) / 20;
  function eraseAt(gx, gy) {
    const s = S();
    const d = drawingNear(gx, gy, true);
    if (!d || d.erasing) return;
    d.erasing = true;
    app.send('draw.remove', { sceneId: s.id, ids: [d.id] }).catch(() => {});
    s.drawings = s.drawings.filter((x) => x !== d);
  }
  function fogPaint(cx, cy) {
    const r = app.fogBrush.size - 1;
    for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) drag.cells.set(key(x, y), [x, y]);
    const s = S();
    const set = new Set(s.revealed || []);
    for (const k of drag.cells.keys()) app.fogBrush.reveal ? set.add(k) : set.delete(k);
    s.revealed = [...set];
    app.revTick++;
  }

  canvas.addEventListener('pointermove', (e) => {
    const c = toCell(e.offsetX, e.offsetY);
    const moved = c.cx !== hover.cx || c.cy !== hover.cy;
    hover = { cx: c.cx, cy: c.cy, wx: c.gx, wy: c.gy };
    if (app.template) { app.updateTemplate(c.gx, c.gy); dirty = true; }
    if (moved || app.tool === 'walls') dirty = true;
    if (!drag) return;
    switch (drag.kind) {
      case 'pan':
        cam.x = drag.cx - (e.clientX - drag.px) / cam.z;
        cam.y = drag.cy - (e.clientY - drag.py) / cam.z;
        dirty = true; break;
      case 'token': drag.dx = c.cx - drag.sx; drag.dy = c.cy - drag.sy; dirty = true; break;
      case 'measure': drag.ex = c.cx + 0.5; drag.ey = c.cy + 0.5; dirty = true; break;
      case 'rect': drag.ex = c.cx; drag.ey = c.cy; dirty = true; break;
      case 'paint': if (moved) { paintCell(c.cx, c.cy, drag.brush === 'erase' ? null : drag.brush); dirty = true; } break;
      case 'fog': if (moved) { fogPaint(c.cx, c.cy); dirty = true; } break;
      case 'draw': {
        const lx = drag.pts[drag.pts.length - 2], ly = drag.pts[drag.pts.length - 1];
        if (Math.hypot(c.gx - lx, c.gy - ly) > 0.12 && drag.pts.length < 1600) { drag.pts.push(round2(c.gx), round2(c.gy)); dirty = true; }
        break;
      }
      case 'erase': eraseAt(c.gx, c.gy); dirty = true; break;
      default: break;
    }
  });

  canvas.addEventListener('pointerup', () => {
    const s = S();
    if (!drag || !s) { drag = null; return; }
    const d = drag;
    drag = null;
    if (d.kind === 'token' && (d.dx || d.dy)) {
      for (const id of d.ids) {
        const t = s.tokens[id]; if (!t) continue;
        const nx = t.x + d.dx, ny = t.y + d.dy;
        app.send('token.move', { sceneId: s.id, id, x: nx, y: ny });
        t.x = Math.max(0, Math.min(s.cols - t.size, nx)); t.y = Math.max(0, Math.min(s.rows - t.size, ny));
      }
    }
    if (d.kind === 'rect') { const [x0, y0, x1, y1] = rectOf(d); paintRect(x0, y0, x1, y1, d.brush); }
    if ((d.kind === 'rect' || d.kind === 'paint') && painted?.size) {
      app.send('tiles.paint', { sceneId: s.id, cells: [...painted.values()] });
      painted = null;
    }
    if (d.kind === 'draw') {
      const hidden = app.isGM() && !app.draw.show;
      app.send('draw.add', { sceneId: s.id, pts: d.pts, color: app.draw.color, w: app.draw.w, hidden }).catch(() => {});
      s.drawings = [...(s.drawings || []), { id: 'tmp', pts: d.pts, color: app.draw.color, w: app.draw.w, hidden, by: app.isGM() ? 'gm' : app.state.you.playerId }];
    }
    if (d.kind === 'fog' && d.cells.size) app.send('fog.reveal', { sceneId: s.id, cells: [...d.cells.values()], on: app.fogBrush.reveal });
    dirty = true;
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const before = toWorld(e.offsetX, e.offsetY);
    cam.z = Math.max(0.15, Math.min(4, cam.z * Math.exp(-e.deltaY * 0.0015)));
    const after = toWorld(e.offsetX, e.offsetY);
    cam.x += before.x - after.x; cam.y += before.y - after.y;
    dirty = true;
  }, { passive: false });

  canvas.addEventListener('dblclick', (e) => {
    if (app.tool === 'walls') { wallChain = null; dirty = true; }
    e.preventDefault();
  });
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'Escape') { wallChain = null; drag = null; dirty = true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && app.tool === 'walls') {
      const wl = wallNear(hover.wx, hover.wy);
      if (wl) app.send('walls.remove', { sceneId: S().id, ids: [wl.id] });
    }
  });

  function loop() {
    if (dirty) { dirty = false; draw(); }
    requestAnimationFrame(loop);
  }
  loop();

  return {
    invalidate() { dirty = true; },
    fit, centerOn,
    /** grid point → CSS pixels relative to the canvas */
    toScreen(gx, gy) { return { x: (gx * G() - cam.x) * cam.z + W / 2, y: (gy * G() - cam.y) * cam.z + H / 2 }; },
    centerOnToken(t) { if (t) { cam.x = (t.x + t.size / 2) * G(); cam.y = (t.y + t.size / 2) * G(); dirty = true; } },
    addPing(p) { pings.push({ ...p, t: performance.now() }); dirty = true; },
    resetWallChain() { wallChain = null; dirty = true; },
    get cam() { return cam; },
    screenCenterCell() { const c = toCell(W / 2, H / 2); return c; },
  };
}
