// Builds the state each client receives. The GM gets everything. Players get only:
//  - map tiles/walls they have seen (explored) or can see now,
//  - tokens currently in their party's line of sight (never GM-hidden tokens),
//  - monster HP as a coarse state (healthy / bloodied / down), never numbers,
//  - public chat plus their own whispers.
import { visibleFromMany, key } from '../public/js/los.js';
import { backupStatus } from './backup.js';
import { prettyCode } from './store.js';

const visCache = new Map(); // `${campaign}:${scene}` -> { rev, vis:Set }

export function partyVision(c, s) {
  const ck = `${c.id}:${s.id}`;
  const cached = visCache.get(ck);
  if (cached && cached.rev === s.rev) return cached.vis;
  const viewers = [];
  for (const t of Object.values(s.tokens)) {
    const a = c.actors[t.actorId];
    const isPartyToken = (a && a.type === 'hero') || (t.owner && c.players[t.owner]);
    if (!isPartyToken || t.hidden) continue;
    viewers.push({ x: t.x, y: t.y, size: t.size, sight: t.sight || s.sight || 24, owner: a?.owner || t.owner });
  }
  const vis = visibleFromMany(s, viewers);
  // remember explored cells (persisted with the scene)
  const ex = new Set(s.explored);
  const before = ex.size;
  for (const k of vis) ex.add(k);
  if (ex.size !== before) s.explored = [...ex];
  visCache.set(ck, { rev: s.rev, vis });
  return vis;
}

function tokenCells(t) {
  const out = [];
  for (let i = 0; i < t.size; i++) for (let j = 0; j < t.size; j++) out.push(key(t.x + i, t.y + j));
  return out;
}

function hpState(hp, max) {
  if (max <= 0) return 'unknown';
  if (hp <= 0) return 'down';
  if (hp <= max / 2) return 'bloodied';
  return 'healthy';
}

// Players never get the full map image: only the pieces ("chunks") that overlap squares
// the party has seen. Each chunk records its pixel rectangle in the original image.
function playerBg(s, known) {
  const bg = s.bg;
  if (!bg || !Array.isArray(bg.chunks)) return null;
  const per = bg.scale / 50; // squares per image pixel
  const chunks = bg.chunks.filter((ch) => {
    if (!known) return true;
    const x0 = Math.floor(bg.x + ch.x * per), y0 = Math.floor(bg.y + ch.y * per);
    const x1 = Math.ceil(bg.x + (ch.x + ch.w) * per), y1 = Math.ceil(bg.y + (ch.y + ch.h) * per);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (known.has(key(x, y))) return true;
    return false;
  });
  return { x: bg.x, y: bg.y, scale: bg.scale, w: bg.w, h: bg.h, chunks };
}

export function viewFor(c, client, online, content) {
  const s = c.scenes[c.activeSceneId];
  const base = {
    id: c.id, name: c.name, activeSceneId: c.activeSceneId, settings: c.settings, session: c.session || null, music: c.music || null, serverTime: Date.now(),
    players: Object.values(c.players).map(({ secret, uploads, ...p }) => ({ ...p, online: online.includes(p.id) })),
    gmOnline: online.includes('gm'), you: { isGM: client.isGM, playerId: client.playerId },
  };
  if (s && s.fog === 'los') partyVision(c, s);

  if (client.isGM) {
    return {
      ...base, gm: true, scenes: Object.values(c.scenes).map((x) => ({ id: x.id, name: x.name })),
      scene: s, actors: c.actors, combat: c.combat, chat: c.chat, encounters: c.encounters, bestiary: c.bestiary, notes: c.notes,
      recap: c.recap || '', gmHotbar: c.gmHotbar || [], backup: backupStatus(), joinCode: prettyCode(c.joinCode),
      vision: s && s.fog === 'los' ? [...partyVision(c, s)] : null,
    };
  }

  const pid = client.playerId;
  // ---- scene filtered by fog
  let scene = null;
  let visibleTokenIds = new Set();
  if (s) {
    const revealed = new Set(s.revealed);
    let seeNow, known;
    if (s.fog === 'off') {
      seeNow = null; known = null;
    } else {
      seeNow = s.fog === 'los' ? new Set(partyVision(c, s)) : new Set();
      for (const k of revealed) seeNow.add(k);
      known = new Set([...s.explored, ...seeNow]);
    }
    const tiles = {};
    for (const [k, v] of Object.entries(s.tiles)) if (!known || known.has(k)) tiles[k] = v;
    const walls = s.walls.filter((w) => {
      if (!known) return true;
      const mx = Math.floor((w.x1 + w.x2) / 2), my = Math.floor((w.y1 + w.y2) / 2);
      return known.has(key(mx, my)) || known.has(key(Math.floor(w.x1), Math.floor(w.y1))) || known.has(key(Math.floor(w.x2 - 0.01), Math.floor(w.y2 - 0.01)));
    });
    const tokens = {};
    for (const t of Object.values(s.tokens)) {
      const a = c.actors[t.actorId];
      const mine = (a && a.owner === pid) || t.owner === pid;
      const party = a && a.type === 'hero';
      if (t.hidden && !mine) continue;
      const seen = mine || party || !seeNow || tokenCells(t).some((k) => seeNow.has(k));
      if (!seen) continue;
      visibleTokenIds.add(t.id);
      const out = { id: t.id, actorId: t.actorId, name: t.name, x: t.x, y: t.y, size: t.size, img: t.img, disposition: t.disposition, dead: t.dead, owner: t.owner, mine };
      if (party) out.conditions = a.conditions || [];
      else {
        out.conditions = t.conditions || [];
        if (mine || t.disposition === 'ally') { out.hp = t.hp; out.maxHp = t.maxHp; }
        else out.hpState = t.minion ? (t.dead ? 'down' : 'minion') : hpState(t.hp, t.maxHp);
      }
      tokens[t.id] = out;
    }
    scene = {
      id: s.id, name: s.name, cols: s.cols, rows: s.rows, gridPx: s.gridPx, bg: playerBg(s, known), fog: s.fog, tiles, walls, tokens,
      vision: seeNow ? [...seeNow] : null, explored: known ? [...known] : null,
      drawings: (s.drawings || []).filter((d) => !d.hidden),
    };
  }

  // ---- actors: all heroes (sheets are table-public, editing is owner-only); monsters only by name
  const actors = {};
  for (const a of Object.values(c.actors)) {
    if (a.type === 'hero') actors[a.id] = a;
    else if (scene && Object.values(scene.tokens).some((t) => t.actorId === a.id)) actors[a.id] = { id: a.id, type: a.type, name: a.name, img: a.img };
  }

  // ---- combat: hide groups the party cannot see
  const combat = { ...c.combat, entries: (c.combat.entries || []).map((e) => {
    if (e.kind === 'hero') return e;
    const seen = e.tokenIds.some((id) => visibleTokenIds.has(id));
    return { id: e.id, kind: e.kind, name: seen ? e.name : '???', tokenIds: e.tokenIds.filter((id) => visibleTokenIds.has(id)) };
  }) };

  // ---- chat
  const chat = c.chat.filter((m) => !m.whisper || m.from.id === pid).map((m) => (m.blind ? { ...m, roll: null, text: '(blind roll sent to GM)' } : m));

  return { ...base, gm: false, scene, actors, combat, chat };
}
