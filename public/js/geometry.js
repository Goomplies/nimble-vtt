// Spell/area template geometry. Pure functions shared by the board and the server.
import { key } from './los.js';

export function templateCells(tpl, scene) {
  const light = new Set(), hit = new Set();
  const { ox, oy } = tpl;
  const cols = scene.cols, rows = scene.rows;
  const caster = tpl.casterSize || 1;
  const cx0 = Math.floor(ox - caster / 2), cy0 = Math.floor(oy - caster / 2);
  const inCaster = (x, y) => x >= cx0 && x < cx0 + caster && y >= cy0 && y < cy0 + caster;
  const cheb = (x, y) => Math.max(Math.max(cx0 - x, 0, x - (cx0 + caster - 1)), Math.max(cy0 - y, 0, y - (cy0 + caster - 1)));
  const R = Math.max(tpl.size || 0, tpl.range || 0) + 2;
  const xa = Math.max(0, Math.floor(ox - R - caster)), xb = Math.min(cols - 1, Math.ceil(ox + R + caster));
  const ya = Math.max(0, Math.floor(oy - R - caster)), yb = Math.min(rows - 1, Math.ceil(oy + R + caster));
  const dx = tpl.tx - ox, dy = tpl.ty - oy;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    if (inCaster(x, y)) continue;
    const vx = x + 0.5 - ox, vy = y + 0.5 - oy;
    const along = vx * ux + vy * uy, perp = Math.abs(vx * uy - vy * ux);
    const edge = caster / 2;
    switch (tpl.type) {
      case 'burst': if (cheb(x, y) <= tpl.size) hit.add(key(x, y)); break;
      case 'cone': if (along > edge - 0.2 && along <= edge + tpl.size + 0.01 && perp <= (along - edge) / 2 + 0.5) hit.add(key(x, y)); break;
      case 'line': if (along > edge - 0.2 && along <= edge + tpl.size + 0.01 && perp <= 0.5) hit.add(key(x, y)); break;
      case 'range': case 'reach': case 'square':
        if (cheb(x, y) <= tpl.range) light.add(key(x, y));
        break;
      default: break;
    }
  }
  if (tpl.type === 'range' || tpl.type === 'reach') {
    const tx = Math.floor(tpl.tx), ty = Math.floor(tpl.ty);
    if (cheb(tx, ty) <= tpl.range && !inCaster(tx, ty)) hit.add(key(tx, ty));
  }
  if (tpl.type === 'square') {
    const n = tpl.size, half = Math.floor(n / 2);
    const tx = Math.floor(tpl.tx) - half, ty = Math.floor(tpl.ty) - half;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (tx + i >= 0 && ty + j >= 0 && tx + i < cols && ty + j < rows) hit.add(key(tx + i, ty + j));
  }
  return { light, hit };
}

export function tokensInCells(scene, cells) {
  return Object.values(scene.tokens || {}).filter((t) => {
    for (let i = 0; i < t.size; i++) for (let j = 0; j < t.size; j++) if (cells.has(key(t.x + i, t.y + j))) return true;
    return false;
  });
}

