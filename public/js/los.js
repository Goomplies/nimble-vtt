// Grid line-of-sight shared by server (authoritative fog) and GM client ("view as players").
// Coordinates are in grid cells. A cell blocks sight when it is a wall, a closed door, or empty
// "void" on a painted map. Free-form wall segments (traced over map images) also block sight.

export const key = (x, y) => `${x},${y}`;

export function isOpaque(scene, x, y) {
  if (x < 0 || y < 0 || x >= scene.cols || y >= scene.rows) return true;
  const t = scene.tiles ? scene.tiles[key(x, y)] : undefined;
  if (t === 'wall' || t === 'door') return true;
  if (!t && voidOpaque(scene)) return true;
  return false;
}

export function voidOpaque(scene) {
  if (scene._voidOpaque !== undefined) return scene._voidOpaque;
  return !scene.bg?.url && scene.tiles && Object.keys(scene.tiles).length > 0;
}

function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 1e-6 && t < 1 - 1e-6 && u >= 0 && u <= 1;
}

/** Walk the cells a ray passes through (Amanatides & Woo). Returns false if blocked. */
function rayClear(scene, ox, oy, px, py, tx, ty, walls) {
  let cx = Math.floor(ox), cy = Math.floor(oy);
  const dx = px - ox, dy = py - oy;
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? (cx + 1 - ox) : (ox - cx)) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? (cy + 1 - oy) : (oy - cy)) * tDeltaY : Infinity;
  const ocx = cx, ocy = cy;
  let guard = 0;
  while (!(cx === tx && cy === ty) && guard++ < 400) {
    if (tMaxX < tMaxY) { if (tMaxX > 1) break; cx += stepX; tMaxX += tDeltaX; }
    else { if (tMaxY > 1) break; cy += stepY; tMaxY += tDeltaY; }
    if (cx === tx && cy === ty) break;
    if (!(cx === ocx && cy === ocy) && isOpaque(scene, cx, cy)) return false;
  }
  for (const w of walls) {
    if (w.door && w.open) continue;
    if (segIntersect(ox, oy, px, py, w.x1, w.y1, w.x2, w.y2)) return false;
  }
  return true;
}

const SAMPLE = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];

/**
 * Cells visible to a viewer standing at (x, y) with footprint `size` and sight radius `sight` (cells).
 * Returns a Set of "x,y" keys.
 */
export function visibleFrom(scene, viewer, out = new Set()) {
  const size = viewer.size || 1;
  const ox = viewer.x + size / 2, oy = viewer.y + size / 2;
  const R = Math.min(viewer.sight || 40, 60);
  const x0 = Math.max(0, Math.floor(ox - R - 1)), x1 = Math.min(scene.cols - 1, Math.ceil(ox + R + 1));
  const y0 = Math.max(0, Math.floor(oy - R - 1)), y1 = Math.min(scene.rows - 1, Math.ceil(oy + R + 1));
  const walls = (scene.walls || []).filter((w) => {
    const minx = Math.min(w.x1, w.x2), maxx = Math.max(w.x1, w.x2), miny = Math.min(w.y1, w.y2), maxy = Math.max(w.y1, w.y2);
    return maxx >= x0 && minx <= x1 + 1 && maxy >= y0 && miny <= y1 + 1;
  });
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const k = key(x, y);
      if (out.has(k)) continue;
      const ddx = x + 0.5 - ox, ddy = y + 0.5 - oy;
      if (ddx * ddx + ddy * ddy > (R + 0.5) * (R + 0.5)) continue;
      if (x >= viewer.x && x < viewer.x + size && y >= viewer.y && y < viewer.y + size) { out.add(k); continue; }
      for (const [sx, sy] of SAMPLE) {
        if (rayClear(scene, ox, oy, x + sx, y + sy, x, y, walls)) { out.add(k); break; }
      }
    }
  }
  return out;
}

export function visibleFromMany(scene, viewers) {
  const out = new Set();
  for (const v of viewers) visibleFrom(scene, v, out);
  return out;
}
