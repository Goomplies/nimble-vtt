// All state changes go through applyOp(campaign, op, data, ctx). Permissions are checked here:
// the GM can do anything; players can only touch their own heroes/tokens and public actions.
import { uid, newJoinCode } from './store.js';
import {
  rollAttack, rollCheck, rollPlain, rollInitiative, resolveFormula, heroDerived, newHeroSheet,
  applyArmor, SIZES, levelValue, monsterSaves,
} from '../public/js/nimble.js';
import { isOpaque, key } from '../public/js/los.js';
import { classResources, resValue, usageLimit } from '../public/js/classes.js';

const MAX_CHAT = 300;

export function newCampaign(id, gmKey, name) {
  const c = {
    id, gmKey, name, created: Date.now(), v: 1, joinCode: newJoinCode(),
    players: {}, actors: {}, scenes: {}, activeSceneId: null,
    combat: { active: false, round: 0, turn: 0, entries: [] },
    chat: [], encounters: [], bestiary: [], notes: '',
    settings: { sharedVision: true },
  };
  const s = makeScene('Scene 1', 30, 20);
  c.scenes[s.id] = s;
  c.activeSceneId = s.id;
  return c;
}

export function makeScene(name, cols = 30, rows = 20) {
  return {
    id: uid(8), name, cols, rows, gridPx: 50, bg: null,
    tiles: {}, walls: [], tokens: {}, revealed: [], explored: [], fog: 'los', sight: 24, rev: 0,
  };
}

const need = (cond, msg = 'Not allowed') => { if (!cond) throw new Error(msg); };
const gm = (ctx) => need(ctx.isGM, 'GM only');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v, n = 200) => String(v ?? '').slice(0, n);

// Images: uploads from this campaign; the GM may also link an https image.
function imgUrl(c, ctx, v) {
  const u = str(v, 400).trim();
  if (!u) return '';
  if (new RegExp(`^/uploads/${c.id}/[A-Za-z0-9_-]+\\.(png|jpg|webp|gif)$`).test(u)) return u;
  if (ctx.isGM && /^https:\/\/[^\s"'<>]+$/.test(u)) return u;
  throw new Error('Images must be uploaded to this table');
}
function setActorImg(c, a, url) {
  a.img = url;
  for (const s of Object.values(c.scenes)) for (const t of Object.values(s.tokens)) if (t.actorId === a.id) { t.img = url; s.rev++; }
}

function scene(c, id) {
  const s = c.scenes[id || c.activeSceneId];
  need(s, 'No such scene');
  return s;
}
function ownsActor(c, ctx, actor) { return ctx.isGM || (actor && actor.owner && actor.owner === ctx.playerId); }
function ownsToken(c, ctx, t) {
  if (ctx.isGM) return true;
  if (t.owner && t.owner === ctx.playerId) return true;
  const a = c.actors[t.actorId];
  return !!(a && a.owner === ctx.playerId);
}
function who(c, ctx) {
  return ctx.isGM ? { id: 'gm', name: 'GM', gm: true } : { id: ctx.playerId, name: c.players[ctx.playerId]?.name || 'Player', gm: false };
}
export function postChat(c, ctx, msg) {
  const m = { id: uid(8), ts: Date.now(), from: who(c, ctx), ...msg };
  c.chat.push(m);
  if (c.chat.length > MAX_CHAT) c.chat.splice(0, c.chat.length - MAX_CHAT);
  return m;
}
function vars(actor) {
  if (!actor || actor.type !== 'hero') return { STR: 0, DEX: 0, INT: 0, WIL: 0, KEY: 0, LVL: 1 };
  const d = heroDerived(actor.sheet);
  return { ...actor.sheet.stats, KEY: d.KEY, LVL: d.LVL };
}
function tokenHp(c, t) {
  const a = c.actors[t.actorId];
  if (a && a.type === 'hero') return a.sheet;
  return t;
}

// ------------------------------------------------------------------------------- damage & healing
export function damageToken(c, s, t, amount, opts = {}) {
  const a = c.actors[t.actorId];
  const isHero = a && a.type === 'hero';
  const tgt = isHero ? a.sheet : t;
  let dmg = Math.max(0, Math.round(num(amount)));
  if (opts.heal) {
    tgt.hp = Math.min(num(tgt.maxHp), num(tgt.hp) + dmg);
    if (tgt.hp > 0) setCond(isHero ? a : t, 'Dying', false);
    if (!isHero && tgt.hp > 0) t.dead = false;
    return { healed: dmg };
  }
  if (!isHero) {
    dmg = opts.ignoreArmor ? dmg : applyArmor(dmg, t.armor, opts.crit);
    if (t.minion && dmg > 0) { t.hp = 0; t.dead = true; return { dealt: dmg, died: true }; }
  }
  const before = num(tgt.hp);
  let rest = dmg;
  if (num(tgt.tempHp) > 0) { const used = Math.min(num(tgt.tempHp), rest); tgt.tempHp -= used; rest -= used; }
  if (isHero) {
    if (dmg > 0) clearResources(a, 'damage');
    const conds = a.conditions || (a.conditions = []);
    if (before <= 0 && rest > 0) {
      tgt.wounds = num(tgt.wounds) + (opts.crit ? 3 : 2);
    } else {
      tgt.hp = before - rest;
      if (tgt.hp <= 0 && before > 0) { tgt.hp = 0; tgt.wounds = num(tgt.wounds) + 1; if (!conds.includes('Dying')) conds.push('Dying'); }
    }
    if (num(tgt.wounds) >= num(tgt.maxWounds, 6)) { tgt.wounds = num(tgt.maxWounds, 6); if (!conds.includes('Dead')) conds.push('Dead'); }
    return { dealt: dmg, wounds: tgt.wounds };
  }
  t.hp = Math.max(0, before - rest);
  if (t.hp <= 0) t.dead = true;
  return { dealt: dmg, died: !!t.dead };
}
function setCond(obj, name, on) {
  obj.conditions = obj.conditions || [];
  const i = obj.conditions.indexOf(name);
  if (on && i < 0) obj.conditions.push(name);
  if (!on && i >= 0) obj.conditions.splice(i, 1);
}

// ------------------------------------------------------------------------------- class resources
function resList(a) { return a && a.type === 'hero' ? classResources(a.sheet, vars(a)) : []; }
function res(a) { return a.sheet.res || (a.sheet.res = {}); }
function clearResources(a, when) {
  for (const r of resList(a)) {
    if (!(r.clear || []).includes(when)) continue;
    res(a)[r.id] = r.kind === 'pool' ? [] : r.kind === 'counter' ? 0 : null;
  }
}
function refreshResources(a, when) {
  for (const r of resList(a)) {
    if (r.kind !== 'counter') continue;
    if ((r.refresh || []).includes(when)) res(a)[r.id] = r.max;
    if (when === 'initiative' && r.regainOnInitiative) res(a)[r.id] = Math.min(r.max, resValue(a.sheet, r) + r.regainOnInitiative);
    if (when === 'initiative' && r.gainOnInitiative) res(a)[r.id] = resValue(a.sheet, r) + r.gainOnInitiative;
  }
}
function resetUses(a, per) {
  const u = res(a).uses;
  if (!u) return;
  for (const ab of a.sheet.abilities || []) {
    const lim = usageLimit(ab.text, vars(a));
    if (lim && (per.includes(lim.per))) delete u[ab.name];
  }
}
function rollPoolDice(r, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.max(r.min || 1, 1 + Math.floor(Math.random() * r.die)));
  return out;
}
function addToPool(a, r, rolled) {
  // at max you roll as normal and keep the best ones
  const pool = [...resValue(a.sheet, r), ...rolled].sort((x, y) => y - x).slice(0, r.max);
  res(a)[r.id] = pool;
  return pool;
}

function useResource(c, ctx, d) {
  const a = c.actors[d.actorId];
  need(a && a.type === 'hero' && ownsActor(c, ctx, a), 'Not your hero');
  const r = resList(a).find((x) => x.id === d.resId);
  need(r, 'Unknown resource');
  const R = res(a);
  const cur = resValue(a.sheet, r);
  const say = (text, extra = {}) => postChat(c, ctx, { type: 'resource', actorName: a.name, res: r.label, text, ...extra });
  switch (d.op) {
    case 'roll': {
      if (r.kind === 'roll') {
        const roll = rollPlain(r.formula);
        return say(`${r.label}: +${roll.total} damage`, { roll, rollKind: 'damage' }).id;
      }
      need(r.kind === 'pool');
      const rolled = rollPoolDice(r, r.per || 1);
      const pool = addToPool(a, r, rolled);
      say(`${r.label}: rolled ${rolled.map((x) => `d${r.die}→${x}`).join(', ')} · now [${pool.join(', ')}] = ${pool.reduce((s, x) => s + x, 0)}`);
      return pool;
    }
    case 'spend': {
      if (r.kind === 'pool') {
        need(cur.length, `No ${r.label} left`);
        const i = Number.isInteger(d.index) && d.index >= 0 && d.index < cur.length ? d.index : cur.length - 1;
        const [v] = cur.splice(i, 1);
        R[r.id] = cur;
        say(`${a.name} spends a ${r.label.replace(/s$/, '').replace(/Dice$/, 'Die')} (${v})`);
        return cur;
      }
      need(r.kind === 'counter');
      const n = clamp(num(d.amount, 1), 1, 999);
      if (cur < n && r.overdraw) {
        R[r.id] = 0;
        const half = Math.floor(num(a.sheet.maxHp) / 2);
        const tok = Object.values(scene(c).tokens).find((t) => t.actorId === a.id);
        if (tok) damageToken(c, scene(c), tok, half, { ignoreArmor: true });
        else a.sheet.hp = Math.max(0, num(a.sheet.hp) - half);
        say(`${a.name} pilfers past the limit: the Patron strikes back for ${half} damage!`);
        return 0;
      }
      need(cur >= n, `No ${r.label} left`);
      R[r.id] = cur - n;
      say(`${a.name} uses ${r.label}${n > 1 ? ` ×${n}` : ''} (${R[r.id]}${r.max ? `/${r.max}` : ''} left)`);
      return R[r.id];
    }
    case 'rollSpend': {
      need(r.kind === 'counter' && cur > 0, `No ${r.label} left`);
      R[r.id] = cur - 1;
      const roll = rollPlain(`1d${r.die}`);
      return say(`${r.label}: d${r.die} → ${roll.total} (${R[r.id]} left)`, { roll }).id;
    }
    case 'gain': case 'gain5': {
      const n = d.op === 'gain5' ? 5 : clamp(num(d.amount, 1), 1, 99);
      if (r.kind === 'counter') { R[r.id] = r.max ? Math.min(r.max + 99, cur + n) : cur + n; return R[r.id]; }
      return cur;
    }
    case 'set': {
      if (r.kind === 'counter') R[r.id] = clamp(num(d.value), 0, 999);
      if (r.kind === 'pool') R[r.id] = (Array.isArray(d.value) ? d.value : []).map((x) => clamp(num(x), 1, 20)).slice(0, 12);
      return R[r.id];
    }
    case 'bonus': { R[`${r.id}:bonus`] = clamp(num(R[`${r.id}:bonus`]) + num(d.amount), -5, 20); return R[`${r.id}:bonus`]; }
    case 'clear': { R[r.id] = r.kind === 'pool' ? [] : r.kind === 'counter' ? 0 : null; if (r.kind === 'pool') say(`${a.name}: ${r.label} cleared`); return null; }
    case 'mark': {
      need(r.kind === 'quarry');
      const t = scene(c).tokens[d.tokenId];
      need(t, 'Select a token on the map first');
      R[r.id] = { tokenId: t.id, name: t.name };
      say(`${a.name} marks ${t.name} as their Quarry`);
      return R[r.id];
    }
    case 'heal': {
      need(r.kind === 'counter');
      const n = clamp(num(d.amount), 1, cur);
      need(n > 0, `No ${r.label} left`);
      const s = scene(c);
      const t = s.tokens[d.tokenId];
      need(t, 'Select a token on the map first');
      R[r.id] = cur - n;
      damageToken(c, s, t, n, { heal: true });
      s.rev++;
      say(`${a.name} lays hands on ${t.name}: +${n} HP (${R[r.id]} left)`);
      return R[r.id];
    }
    default: throw new Error('Unknown resource action');
  }
}

function useAbility(c, ctx, d) {
  const a = c.actors[d.actorId];
  need(a && a.type === 'hero' && ownsActor(c, ctx, a), 'Not your hero');
  const ab = (a.sheet.abilities || [])[num(d.index, -1)];
  need(ab, 'No such ability');
  const lim = usageLimit(ab.text, vars(a));
  const R = res(a);
  if (lim && !d.noCount) {
    const uses = R.uses || (R.uses = {});
    const used = num(uses[ab.name]);
    need(used < lim.max || ctx.isGM || d.force, `${ab.name}: already used ${used}/${lim.max} per ${lim.per === 'safe' ? 'Safe Rest' : lim.per}`);
    uses[ab.name] = used + 1;
  }
  return postChat(c, ctx, { type: 'ability', actorName: a.name, name: str(ab.name, 80), text: str(ab.text, 2000), limit: lim, used: lim ? R.uses?.[ab.name] : null, whisper: d.mode === 'gm' ? 'gm' : null }).id;
}

// ------------------------------------------------------------------------------- monsters → tokens
function parseHp(hp, heroCount) {
  const s = String(hp || '').replace(/\s/g, '');
  const m = s.match(/^(\d+)(\/hero)?/);
  if (!m) return 0;
  return Number(m[1]) * (m[2] ? Math.max(1, heroCount) : 1);
}
function heroCount(c) { return Math.max(1, Object.values(c.actors).filter((a) => a.type === 'hero').length); }

export function monsterActor(c, m) {
  // reuse one actor per bestiary entry
  const existing = Object.values(c.actors).find((a) => a.type === 'monster' && a.monsterId === m.id && !a.custom);
  if (existing) return existing;
  const a = {
    id: uid(8), type: 'monster', monsterId: m.id, name: m.name, owner: null, img: m.img || '',
    stat: {
      level: m.level, size: m.size, hp: m.hp, armor: m.armor || '', speed: m.speed || '', fly: m.fly || '',
      swim: m.swim || '', climb: m.climb || '', burrow: m.burrow || '', saves: m.saves || '', minion: !!m.minion,
      abilities: (m.abilities || []).map((x) => ({ name: str(x.name, 80), text: str(x.text, 2000) })), notes: m.notes || '', page: m.page,
    },
  };
  c.actors[a.id] = a;
  return a;
}

export function spawnToken(c, s, actor, x, y, extra = {}) {
  const st = actor.stat || {};
  const size = SIZES[st.size || actor.sheet?.size || 'medium'] || 1;
  const hp = actor.type === 'hero' ? undefined : parseHp(st.hp, heroCount(c));
  const t = {
    id: uid(8), actorId: actor.id, name: actor.name, x: clamp(Math.round(x), 0, s.cols - size), y: clamp(Math.round(y), 0, s.rows - size),
    size, img: actor.img || '', disposition: actor.type === 'hero' ? 'hero' : (extra.disposition || 'enemy'),
    hidden: !!extra.hidden, conditions: [], sight: actor.type === 'hero' ? 0 : 0,
    ...(actor.type === 'hero' ? {} : { hp, maxHp: hp, tempHp: 0, armor: st.armor || '', minion: !!st.minion }),
  };
  s.tokens[t.id] = t;
  s.rev++;
  return t;
}

function freeSpotNear(s, x, y, size) {
  const occ = new Set();
  for (const t of Object.values(s.tokens)) for (let i = 0; i < t.size; i++) for (let j = 0; j < t.size; j++) occ.add(key(t.x + i, t.y + j));
  for (let r = 0; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = x + dx, ny = y + dy;
      let ok = nx >= 0 && ny >= 0 && nx + size <= s.cols && ny + size <= s.rows;
      for (let i = 0; ok && i < size; i++) for (let j = 0; ok && j < size; j++) {
        if (occ.has(key(nx + i, ny + j)) || isOpaque(s, nx + i, ny + j)) ok = false;
      }
      if (ok) return [nx, ny];
    }
  }
  return [x, y];
}

// ------------------------------------------------------------------------------- combat
export function ensureCombat(c) {
  const cb = c.combat;
  if (!cb.active) return;
  const s = c.scenes[cb.sceneId];
  if (!s) { c.combat = { active: false, round: 0, turn: 0, entries: [] }; return; }
  cb.entries = cb.entries.filter((e) => {
    e.tokenIds = e.tokenIds.filter((id) => s.tokens[id]);
    return e.tokenIds.length > 0;
  });
  if (cb.turn >= cb.entries.length) cb.turn = 0;
}

function startCombat(c, ctx, d) {
  const s = scene(c);
  const surprise = d.surprise || 'none';
  const heroes = [], groups = new Map();
  for (const t of Object.values(s.tokens)) {
    if (t.hidden && !d.includeHidden) continue;
    const a = c.actors[t.actorId];
    if (a && a.type === 'hero') {
      const sh = a.sheet;
      const dd = heroDerived(sh);
      let adv = 0;
      if (/^elf\b/i.test(sh.ancestry || '')) adv += 1;
      if (surprise === 'adv') adv += 1;
      if (surprise === 'dis') adv -= 1;
      const r = rollInitiative(dd.initiative, { adv, full: surprise === 'full' });
      refreshResources(a, 'initiative');
      resetUses(a, ['encounter', 'round', 'turn']);
      heroes.push({ id: uid(6), kind: 'hero', actorId: a.id, owner: a.owner, tokenIds: [t.id], name: a.name, init: { total: r.total, nat: r.nat, dice: r.dice, mod: r.mod, adv }, actions: r.actions, maxActions: 3, reactions: {} });
    } else if (!t.dead) {
      const gk = `${t.disposition === 'enemy' ? 'z' : 'a'}:${t.actorId || t.name}`;
      if (!groups.has(gk)) groups.set(gk, { id: uid(6), kind: t.disposition === 'enemy' ? 'monsters' : 'allies', actorId: t.actorId, tokenIds: [], name: a?.name || t.name });
      groups.get(gk).tokenIds.push(t.id);
    }
  }
  heroes.sort((a, b) => b.init.total - a.init.total);
  const others = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, g]) => g);
  c.combat = { active: true, sceneId: s.id, round: 1, turn: 0, surprise, entries: [...heroes, ...others] };
  const lines = heroes.map((h) => `${h.name}: ${h.init.total} → ${h.actions} action${h.actions > 1 ? 's' : ''}`);
  postChat(c, ctx, { type: 'initiative', text: 'Roll Initiative!', lines, surprise });
}

function endCombat(c, ctx) {
  if (!c.combat.active) return;
  for (const a of Object.values(c.actors)) if (a.type === 'hero') { clearResources(a, 'combatEnd'); resetUses(a, ['encounter', 'round', 'turn']); }
  c.combat = { active: false, round: 0, turn: 0, entries: [] };
  postChat(c, ctx, { type: 'system', text: 'Combat ended.' });
}

function nextTurn(c, dir = 1, ctx) {
  const cb = c.combat;
  if (!cb.active || !cb.entries.length) return;
  const cur = cb.entries[cb.turn];
  if (dir > 0 && cur && cur.kind === 'hero') {
    cur.actions = 3; cur.reactions = {};
    const a = c.actors[cur.actorId];
    if (a) resetUses(a, ['turn']);
  }
  cb.turn += dir;
  let newRound = false;
  if (cb.turn >= cb.entries.length) { cb.turn = 0; cb.round++; newRound = true; }
  if (cb.turn < 0) { cb.turn = cb.entries.length - 1; cb.round = Math.max(1, cb.round - 1); }
  if (newRound) for (const e of cb.entries) { const a = c.actors[e.actorId]; if (e.kind === 'hero' && a) resetUses(a, ['round']); }
  // start-of-turn effects (e.g. Intensifying Fury: a free Fury Die while raging)
  const next = cb.entries[cb.turn];
  const a = dir > 0 && next?.kind === 'hero' ? c.actors[next.actorId] : null;
  if (a && ctx) {
    for (const r of resList(a)) {
      if (r.freeAtTurnStart && resValue(a.sheet, r).length) {
        const rolled = rollPoolDice(r, 1);
        const pool = addToPool(a, r, rolled);
        postChat(c, ctx, { type: 'resource', actorName: a.name, res: r.label, text: `Intensifying Fury: ${a.name} rolls a free Fury Die (${rolled[0]}) · now [${pool.join(', ')}]` });
      }
    }
  }
}

function entryAllowed(c, ctx, e) {
  if (ctx.isGM) return true;
  const a = c.actors[e.actorId];
  return e.kind === 'hero' && a && a.owner === ctx.playerId;
}

// ------------------------------------------------------------------------------- spells
function spellDamageFormula(text) {
  const m = text.match(/Damage:\s*([^.,;(]+)/);
  if (!m) return null;
  let f = m[1].trim().replace(/\s+(ice|fire|lightning|radiant|necrotic|piercing|slashing|bludgeoning|psychic)\b.*$/i, '');
  f = f.replace(/\s+to\b.*$/i, '').replace(/\s+(minus|with|and|against|vs)\b.*$/i, '');
  return f.trim() || null;
}
function spellHealFormula(text) {
  const m = text.match(/Heal (?:a target |them )?([0-9d+KEYLVL×x ]+) HP/) || text.match(/Restore ([0-9d+]+) HP/);
  return m ? m[1].trim() : null;
}

function castSpell(c, ctx, d) {
  const actor = c.actors[d.actorId];
  need(actor && ownsActor(c, ctx, actor), 'Not your hero');
  const spell = ctx.content.spells.find((s) => s.id === d.spellId) || (actor.sheet?.customSpells || []).find((s) => s.id === d.spellId);
  need(spell, 'Unknown spell');
  const up = clamp(num(d.upcast), 0, 9);
  const cost = (spell.tier || 0) + (spell.tier ? up : 0);
  let pilfered = false;
  if (actor.type === 'hero' && cost > 0) {
    const pil = resList(actor).find((r) => r.id === 'pilfer');
    if (pil && !num(actor.sheet.maxMana)) {
      useResource(c, ctx, { actorId: actor.id, resId: 'pilfer', op: 'spend', amount: 1 });
      pilfered = true;
    } else {
      need(ctx.isGM || num(actor.sheet.mana) >= cost, `Not enough mana (${cost} needed)`);
      actor.sheet.mana = Math.max(0, num(actor.sheet.mana) - cost);
    }
  }
  const v = vars(actor);
  const out = { type: 'spell', spell: { id: spell.id, name: spell.name, school: spell.school, tier: spell.tier, actions: spell.actions, aoe: spell.aoe }, upcast: up, cost: pilfered ? 0 : cost, pilfered, actorName: actor.name };
  const dmg = spellDamageFormula(spell.text);
  const heal = spellHealFormula(spell.text);
  try {
    if (dmg) {
      const f = resolveFormula(dmg, v);
      out.roll = spell.aoe ? { ...rollPlain(f), aoe: true } : rollAttack(f, { adv: num(d.adv) });
      out.rollKind = 'damage';
    } else if (heal) {
      out.roll = rollPlain(resolveFormula(heal, v));
      out.rollKind = 'heal';
    }
  } catch { /* text-only spell */ }
  if (/save/i.test(spell.text)) {
    out.dc = 10 + v.KEY;
    const sv = spell.text.match(/\b(STR|DEX|INT|WIL) save/);
    if (sv) out.saveStat = sv[1];
    out.halfOnSave = /half[^.]*save|minus a [A-Z]{3} save/i.test(spell.text);
  }
  out.actorId = actor.id;
  if (d.template) {
    const tpl = sanitizeTemplate(d.template);
    out.template = tpl;
    ctx.events.push({ msg: { t: 'fx', template: tpl, by: who(c, ctx), label: spell.name, ms: 8000 } });
  }
  postChat(c, ctx, { ...out, whisper: d.mode === 'gm' ? 'gm' : null });
  return out;
}
function sanitizeTemplate(t) {
  return {
    type: ['cone', 'line', 'square', 'burst', 'range', 'reach', 'self'].includes(t.type) ? t.type : 'burst',
    ox: num(t.ox), oy: num(t.oy), tx: num(t.tx), ty: num(t.ty), size: clamp(num(t.size, 1), 0, 60), range: clamp(num(t.range), 0, 200),
  };
}

// ------------------------------------------------------------------------------- music & ambience
export const AMBIENCE = ['rain', 'wind', 'fire', 'cave', 'night'];
function music(c) {
  if (!c.music) c.music = { ambience: {}, tracks: [], playing: null, startedAt: 0, loop: true, volume: 0.7 };
  return c.music;
}
function audioUrl(c, v) {
  const u = str(v, 600).trim();
  if (new RegExp(`^/uploads/${c.id}/[A-Za-z0-9_-]+\\.(mp3|ogg|m4a|wav|webm)$`).test(u)) return u;
  if (/^https:\/\/[^\s"'<>]+$/.test(u)) return u;
  throw new Error('Use an uploaded audio file or an https:// link to an audio file');
}
function setMusic(c, ctx, d) {
  gm(ctx);
  const m = music(c);
  if (d.ambience && typeof d.ambience === 'object') {
    for (const k of AMBIENCE) if (k in d.ambience) m.ambience[k] = clamp(Number(d.ambience[k]) || 0, 0, 1);
  }
  if (d.addTrack) {
    need(m.tracks.length < 40, 'Up to 40 tracks');
    m.tracks.push({ id: uid(6), name: str(d.addTrack.name, 80) || 'Track', url: audioUrl(c, d.addTrack.url) });
  }
  if (d.removeTrack) {
    m.tracks = m.tracks.filter((t) => t.id !== d.removeTrack);
    if (m.playing === d.removeTrack) m.playing = null;
  }
  if ('play' in d) {
    need(!d.play || m.tracks.some((t) => t.id === d.play), 'No such track');
    m.playing = d.play || null;
    m.startedAt = Date.now();
  }
  if ('loop' in d) m.loop = !!d.loop;
  if ('volume' in d) m.volume = clamp(Number(d.volume) || 0, 0, 1);
  return m;
}

// ------------------------------------------------------------------------------- area saves
/** Roll a save for each token: heroes d20+stat (▲/▼ from the sheet), monsters d20 with [sv] advantage, minions plain. */
function rollSaves(c, ctx, d) {
  gm(ctx);
  const s = scene(c, d.sceneId);
  const stat = ['STR', 'DEX', 'INT', 'WIL'].includes(d.stat) ? d.stat : 'DEX';
  const dc = clamp(num(d.dc, 10), 1, 40);
  const results = [];
  let secret = false;
  for (const id of (d.ids || []).slice(0, 60)) {
    const t = s.tokens[id];
    if (!t) continue;
    const a = c.actors[t.actorId];
    let mod = 0, adv = 0;
    if (a?.type === 'hero') {
      mod = num(a.sheet.stats?.[stat]);
      adv = a.sheet.saves?.[stat] === 'adv' ? 1 : a.sheet.saves?.[stat] === 'dis' ? -1 : 0;
    } else if (a && !a.stat?.minion) {
      adv = monsterSaves(a.stat?.saves)[stat];
    }
    adv = clamp(adv + num(d.adv?.[id]), -6, 6);
    const r = rollCheck(mod, { adv, dc });
    if (t.hidden) secret = true;
    results.push({ tokenId: id, name: t.name, total: r.total, success: r.success, nat20: r.nat20, nat1: r.nat1, adv, dice: r.dice.filter((x) => !x.drop).map((x) => x.v) });
  }
  need(results.length, 'No targets');
  postChat(c, ctx, { type: 'saves', label: str(d.label, 80) || 'Area', stat, dc, results: results.map(({ tokenId, ...r }) => r), whisper: secret || d.mode === 'gm' ? 'gm' : null });
  return results;
}

// ------------------------------------------------------------------------------- the op table
const OPS = {
  'campaign.rename': (c, d, ctx) => { gm(ctx); c.name = str(d.name, 80) || c.name; },
  'settings.update': (c, d, ctx) => {
    gm(ctx);
    if ('sharedVision' in d) c.settings.sharedVision = !!d.sharedVision;
    if ('voiceUrl' in d) {
      const u = str(d.voiceUrl, 400).trim();
      need(!u || /^https:\/\/[^\s"'<>]+$/.test(u), 'Voice link must start with https://');
      c.settings.voiceUrl = u;
    }
    if ('gmAvatar' in d) c.settings.gmAvatar = imgUrl(c, ctx, d.gmAvatar);
  },
  /** A fresh join code (the old one stops working), e.g. if it was shared too widely. */
  'settings.joinCode': (c, d, ctx) => { gm(ctx); c.joinCode = newJoinCode(); return c.joinCode; },
  'player.rename': (c, d, ctx) => { need(ctx.playerId); c.players[ctx.playerId].name = str(d.name, 40) || 'Player'; },
  'player.update': (c, d, ctx) => {
    if (ctx.isGM && !d.playerId) { if ('avatar' in d) c.settings.gmAvatar = imgUrl(c, ctx, d.avatar); return; }
    need(ctx.playerId, 'Players only');
    const p = c.players[ctx.playerId];
    if ('name' in d) p.name = str(d.name, 40).trim() || p.name;
    if ('avatar' in d) p.avatar = imgUrl(c, ctx, d.avatar);
    if ('color' in d && /^#[0-9a-f]{6}$/i.test(d.color)) p.color = d.color;
  },
  'hotbar.set': (c, d, ctx) => { gm(ctx); c.gmHotbar = sanitizeHotbar(d.slots); },
  'session.start': (c, d, ctx) => startSession(c, ctx, d),
  'session.end': (c, d, ctx) => endSession(c, ctx),
  'notes.update': (c, d, ctx) => { gm(ctx); c.notes = str(d.text, 100000); },

  // ---- scenes
  'scene.create': (c, d, ctx) => {
    gm(ctx);
    const s = makeScene(str(d.name, 60) || 'New Scene', clamp(num(d.cols, 30), 5, 200), clamp(num(d.rows, 20), 5, 200));
    c.scenes[s.id] = s;
    if (d.activate) c.activeSceneId = s.id;
    return s.id;
  },
  'scene.update': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.id);
    const p = d.patch || {};
    if ('name' in p) s.name = str(p.name, 60);
    if ('cols' in p) s.cols = clamp(num(p.cols), 5, 200);
    if ('rows' in p) s.rows = clamp(num(p.rows), 5, 200);
    if ('fog' in p) s.fog = ['los', 'manual', 'off'].includes(p.fog) ? p.fog : 'los';
    if ('sight' in p) s.sight = clamp(num(p.sight), 1, 60);
    if ('bg' in p) {
      const b = p.bg;
      s.bg = b && b.url ? {
        url: imgUrl(c, ctx, b.url), x: num(b.x), y: num(b.y), scale: clamp(num(b.scale, 1), 0.05, 20), w: num(b.w), h: num(b.h),
        // pieces of the image that players receive only once they have seen that part of the map
        chunks: Array.isArray(b.chunks) ? b.chunks.slice(0, 2500).map((ch) => ({ x: num(ch.x), y: num(ch.y), w: num(ch.w), h: num(ch.h), url: imgUrl(c, ctx, ch.url) })) : null,
      } : null;
    }
    if ('notes' in p) s.notes = str(p.notes, 20000);
    s.rev++;
  },
  'scene.activate': (c, d, ctx) => { gm(ctx); scene(c, d.id); c.activeSceneId = d.id; },
  'scene.delete': (c, d, ctx) => {
    gm(ctx);
    need(Object.keys(c.scenes).length > 1, 'Keep at least one scene');
    delete c.scenes[d.id];
    if (c.activeSceneId === d.id) c.activeSceneId = Object.keys(c.scenes)[0];
  },
  'scene.duplicate': (c, d, ctx) => {
    gm(ctx);
    const s = JSON.parse(JSON.stringify(scene(c, d.id)));
    s.id = uid(8); s.name += ' (copy)'; s.tokens = {}; s.explored = []; s.revealed = [];
    c.scenes[s.id] = s;
    return s.id;
  },

  // ---- dungeon painter
  'tiles.paint': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    const ok = new Set(['floor', 'wall', 'door', 'door-open', 'difficult', 'water', 'pit']);
    for (const [x, y, v] of (d.cells || []).slice(0, 20000)) {
      if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) continue;
      if (v && ok.has(v)) s.tiles[key(x, y)] = v; else delete s.tiles[key(x, y)];
    }
    s.rev++;
  },
  'tiles.clear': (c, d, ctx) => { gm(ctx); const s = scene(c, d.sceneId); s.tiles = {}; s.walls = []; s.explored = []; s.rev++; },
  'walls.add': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    for (const w of (d.walls || []).slice(0, 2000)) {
      s.walls.push({ id: uid(6), x1: num(w.x1), y1: num(w.y1), x2: num(w.x2), y2: num(w.y2), door: !!w.door, open: false });
    }
    s.rev++;
  },
  'walls.remove': (c, d, ctx) => { gm(ctx); const s = scene(c, d.sceneId); const ids = new Set(d.ids || []); s.walls = s.walls.filter((w) => !ids.has(w.id)); s.rev++; },
  'door.toggle': (c, d, ctx) => {
    const s = scene(c, d.sceneId);
    const near = (x, y) => ctx.isGM || Object.values(s.tokens).some((t) => ownsToken(c, ctx, t)
      && Math.abs(t.x + t.size / 2 - x) <= t.size / 2 + 1.6 && Math.abs(t.y + t.size / 2 - y) <= t.size / 2 + 1.6);
    if (d.wallId) {
      const w = s.walls.find((x) => x.id === d.wallId && x.door);
      need(w, 'No door');
      need(near((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2), 'Too far from the door');
      w.open = !w.open;
    } else {
      const k = key(num(d.x), num(d.y));
      const t = s.tiles[k];
      need(t === 'door' || t === 'door-open', 'No door');
      need(near(num(d.x) + 0.5, num(d.y) + 0.5), 'Too far from the door');
      s.tiles[k] = t === 'door' ? 'door-open' : 'door';
    }
    s.rev++;
  },
  'fog.reveal': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    const set = new Set(s.revealed);
    for (const [x, y] of (d.cells || []).slice(0, 40000)) { if (d.on) set.add(key(x, y)); else set.delete(key(x, y)); }
    s.revealed = [...set];
    if (!d.on) { const ex = new Set(s.explored); for (const [x, y] of d.cells || []) ex.delete(key(x, y)); s.explored = [...ex]; }
    s.rev++;
  },
  'fog.reset': (c, d, ctx) => { gm(ctx); const s = scene(c, d.sceneId); s.explored = []; s.revealed = []; s.rev++; },

  // ---- tokens
  'token.create': (c, d, ctx) => {
    const s = scene(c, d.sceneId);
    const a = c.actors[d.actorId];
    need(a, 'No such actor');
    need(ctx.isGM || (a.type === 'hero' && a.owner === ctx.playerId), 'Not allowed');
    const [x, y] = freeSpotNear(s, Math.round(num(d.x)), Math.round(num(d.y)), SIZES[a.stat?.size || a.sheet?.size || 'medium'] || 1);
    const t = spawnToken(c, s, a, x, y, { disposition: d.disposition, hidden: ctx.isGM && !!d.hidden });
    return t.id;
  },
  'token.update': (c, d, ctx) => {
    const s = scene(c, d.sceneId);
    const t = s.tokens[d.id];
    need(t, 'No such token');
    need(ownsToken(c, ctx, t), 'Not your token');
    const p = d.patch || {};
    if ('conditions' in p) {
      const list = (p.conditions || []).map((x) => str(x, 30)).slice(0, 30);
      const a = c.actors[t.actorId];
      if (a && a.type === 'hero') a.conditions = list; else t.conditions = list;
    }
    if ('img' in p) { t.img = imgUrl(c, ctx, p.img); s.rev++; }
    if (ctx.isGM) {
      for (const k of ['name', 'disposition']) if (k in p) t[k] = str(p[k], 300);
      for (const k of ['hp', 'maxHp', 'tempHp', 'sight', 'size']) if (k in p) t[k] = num(p[k]);
      if ('hidden' in p) t.hidden = !!p.hidden;
      if ('dead' in p) t.dead = !!p.dead;
      if ('armor' in p) t.armor = str(p.armor, 4);
      if ('minion' in p) t.minion = !!p.minion;
      if ('owner' in p) t.owner = p.owner ? str(p.owner, 20) : null;
      if ('x' in p) t.x = clamp(num(p.x), 0, s.cols - 1);
      if ('y' in p) t.y = clamp(num(p.y), 0, s.rows - 1);
      s.rev++;
    }
  },
  'token.move': (c, d, ctx) => {
    const s = scene(c, d.sceneId);
    const t = s.tokens[d.id];
    need(t, 'No such token');
    need(ownsToken(c, ctx, t), 'Not your token');
    const x = clamp(Math.round(num(d.x)), 0, s.cols - t.size), y = clamp(Math.round(num(d.y)), 0, s.rows - t.size);
    if (!ctx.isGM) {
      for (let i = 0; i < t.size; i++) for (let j = 0; j < t.size; j++) need(!isOpaque(s, x + i, y + j), 'Blocked');
      need(pathClear(s, t, x, y), 'A wall is in the way');
    }
    t.x = x; t.y = y;
    s.rev++;
  },
  'token.delete': (c, d, ctx) => { gm(ctx); const s = scene(c, d.sceneId); for (const id of [].concat(d.ids || d.id)) delete s.tokens[id]; s.rev++; },
  'token.damage': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    const res = [];
    for (const id of (d.ids || []).slice(0, 100)) {
      const t = s.tokens[id];
      if (!t) continue;
      res.push({ name: t.name, ...damageToken(c, s, t, d.amount, { crit: !!d.crit, heal: !!d.heal, ignoreArmor: !!d.ignoreArmor }) });
    }
    if (res.length && d.announce !== false) {
      postChat(c, ctx, { type: 'system', text: res.map((r) => r.healed != null ? `${r.name} healed ${r.healed}` : `${r.name} takes ${r.dealt}${r.died ? ' (down!)' : ''}`).join(' · '), whisper: d.secret ? 'gm' : null });
    }
    s.rev++;
    return res;
  },

  // ---- actors (heroes, NPCs, monsters)
  'actor.create': (c, d, ctx) => {
    const type = ['hero', 'npc', 'monster'].includes(d.type) ? d.type : 'hero';
    need(ctx.isGM || type === 'hero', 'GM only');
    const a = { id: uid(8), type, name: str(d.name, 60) || (type === 'hero' ? 'New Hero' : 'New Creature'), img: '', owner: ctx.isGM ? (d.owner || null) : ctx.playerId, conditions: [] };
    if (type === 'hero') a.sheet = sanitizeSheet({ ...newHeroSheet(), ...(d.sheet && typeof d.sheet === 'object' ? d.sheet : {}) });
    else a.stat = { level: '1', size: 'medium', hp: '21', armor: '', speed: '', saves: '', minion: false, abilities: [], notes: '', ...(d.stat || {}) };
    if (type !== 'hero') { a.custom = true; a.owner = null; }
    c.actors[a.id] = a;
    return a.id;
  },
  'actor.update': (c, d, ctx) => {
    const a = c.actors[d.id];
    need(a, 'No such actor');
    need(ownsActor(c, ctx, a), 'Not yours');
    const p = d.patch || {};
    if ('name' in p) {
      a.name = str(p.name, 60);
      for (const s of Object.values(c.scenes)) for (const t of Object.values(s.tokens)) if (t.actorId === a.id) t.name = a.name;
    }
    if ('img' in p) setActorImg(c, a, imgUrl(c, ctx, p.img));
    if ('conditions' in p) a.conditions = (p.conditions || []).map((x) => str(x, 30));
    if (a.type === 'hero' && p.sheet) {
      a.sheet = sanitizeSheet({ ...a.sheet, ...p.sheet });
      for (const s of Object.values(c.scenes)) for (const t of Object.values(s.tokens)) if (t.actorId === a.id) t.size = SIZES[a.sheet.size] || 1;
    }
    if (a.type !== 'hero' && p.stat) { gm(ctx); a.stat = { ...a.stat, ...p.stat }; }
    if (ctx.isGM && 'owner' in p) a.owner = p.owner || null;
    if (ctx.isGM && 'notes' in p) a.notes = str(p.notes, 20000);
  },
  'actor.delete': (c, d, ctx) => {
    const a = c.actors[d.id];
    need(a && ownsActor(c, ctx, a), 'Not yours');
    delete c.actors[d.id];
    for (const s of Object.values(c.scenes)) for (const [id, t] of Object.entries(s.tokens)) if (t.actorId === d.id) delete s.tokens[id];
  },
  'actor.claim': (c, d, ctx) => {
    need(ctx.playerId, 'Players only');
    const a = c.actors[d.id];
    need(a && a.type === 'hero', 'No such hero');
    need(!a.owner || !c.players[a.owner] || d.force, 'Already claimed');
    a.owner = ctx.playerId;
  },

  // ---- combat
  'combat.start': (c, d, ctx) => { gm(ctx); startCombat(c, ctx, d); },
  'combat.end': (c, d, ctx) => { gm(ctx); endCombat(c, ctx); },
  'combat.next': (c, d, ctx) => {
    const e = c.combat.entries[c.combat.turn];
    need(c.combat.active && e, 'No combat');
    need(ctx.isGM || entryAllowed(c, ctx, e), 'Not your turn');
    nextTurn(c, 1, ctx);
  },
  'combat.prev': (c, d, ctx) => { gm(ctx); nextTurn(c, -1); },
  'combat.spend': (c, d, ctx) => {
    const e = c.combat.entries.find((x) => x.id === d.entryId);
    need(e && entryAllowed(c, ctx, e), 'Not allowed');
    e.actions = clamp(num(e.actions) - num(d.n, 1), 0, 6);
  },
  'combat.set': (c, d, ctx) => {
    const e = c.combat.entries.find((x) => x.id === d.entryId);
    need(e && entryAllowed(c, ctx, e), 'Not allowed');
    e.actions = clamp(num(d.actions), 0, 6);
  },
  'combat.reaction': (c, d, ctx) => {
    const e = c.combat.entries.find((x) => x.id === d.entryId);
    need(e && entryAllowed(c, ctx, e) && e.kind === 'hero', 'Not allowed');
    const name = str(d.name, 30);
    need(!e.reactions[name], `${name} already used this round`);
    need(num(e.actions) > 0, 'No actions left');
    e.actions--;
    e.reactions[name] = true;
    postChat(c, ctx, { type: 'system', text: `${e.name} reacts: ${name}` });
  },
  'combat.add': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c);
    need(c.combat.active, 'No combat');
    for (const id of d.tokenIds || []) {
      const t = s.tokens[id];
      if (!t || c.combat.entries.some((e) => e.tokenIds.includes(id))) continue;
      const a = c.actors[t.actorId];
      if (a && a.type === 'hero') {
        const r = rollInitiative(heroDerived(a.sheet).initiative, {});
        c.combat.entries.splice(c.combat.entries.findIndex((e) => e.kind !== 'hero') >>> 0, 0,
          { id: uid(6), kind: 'hero', actorId: a.id, owner: a.owner, tokenIds: [t.id], name: a.name, init: { total: r.total, nat: r.nat, dice: r.dice, mod: r.mod }, actions: r.actions, maxActions: 3, reactions: {} });
      } else {
        const g = c.combat.entries.find((e) => e.kind !== 'hero' && e.actorId === t.actorId);
        if (g) g.tokenIds.push(t.id);
        else c.combat.entries.push({ id: uid(6), kind: t.disposition === 'enemy' ? 'monsters' : 'allies', actorId: t.actorId, tokenIds: [t.id], name: a?.name || t.name });
      }
    }
  },
  'combat.move': (c, d, ctx) => {
    gm(ctx);
    const cb = c.combat;
    const i = cb.entries.findIndex((e) => e.id === d.entryId);
    const j = clamp(i + num(d.dir), 0, cb.entries.length - 1);
    if (i < 0 || i === j) return;
    const cur = cb.entries[cb.turn];
    const [e] = cb.entries.splice(i, 1);
    cb.entries.splice(j, 0, e);
    cb.turn = Math.max(0, cb.entries.indexOf(cur));
  },

  // ---- chat & dice
  'chat.send': (c, d, ctx) => {
    const text = str(d.text, 2000).trim();
    need(text, 'Empty');
    postChat(c, ctx, { type: 'text', text, whisper: d.whisper === 'gm' ? 'gm' : null });
  },
  'roll': (c, d, ctx) => {
    const actor = d.actorId ? c.actors[d.actorId] : null;
    if (actor) need(ownsActor(c, ctx, actor), 'Not yours');
    const v = vars(actor);
    let r;
    const adv = clamp(num(d.adv), -6, 6);
    if (d.kind === 'check') r = rollCheck(num(d.mod), { adv, dc: d.dc != null && d.dc !== '' ? num(d.dc) : undefined });
    else if (d.kind === 'plain') r = rollPlain(resolveFormula(d.formula, v));
    else r = rollAttack(resolveFormula(d.formula, v), { adv, noCrit: !!d.noCrit, minion: !!d.minion, vicious: !!d.vicious });
    const extras = r.type === 'attack' && actor?.type === 'hero' ? attackExtras(c, ctx, actor, d, r) : [];
    if (extras.length) {
      r.extras = extras;
      const add = extras.reduce((s, x) => s + x.value, 0);
      r.rawTotal += add;
      if (!r.miss) r.total = Math.max(0, r.total + add);
    }
    const mode = ['public', 'gm', 'blind'].includes(d.mode) ? d.mode : 'public';
    const msg = postChat(c, ctx, {
      type: 'roll', label: str(d.label, 120), roll: r, actorName: actor?.name || str(d.who, 60) || '',
      whisper: mode === 'public' ? null : 'gm', blind: mode === 'blind', armor: str(d.armor, 4),
      sneak: actor?.type === 'hero' && r.crit ? resList(actor).find((x) => x.id === 'sneak')?.formula : undefined,
      actorId: actor?.type === 'hero' ? actor.id : undefined,
    });
    return d.wantTotal ? { id: msg.id, total: r.miss ? 0 : r.total, crit: !!r.crit } : msg.id;
  },
  'saves.roll': (c, d, ctx) => rollSaves(c, ctx, d),
  // ---- drawings & notes on the map: anyone can draw; the GM's can be hidden from players
  'draw.add': (c, d, ctx) => {
    const s = scene(c, d.sceneId);
    need(ctx.isGM || c.players[ctx.playerId], 'Join the table first');
    s.drawings = s.drawings || [];
    need(s.drawings.length < 400, 'The map is full of drawings: erase some first');
    const pts = (Array.isArray(d.pts) ? d.pts : []).slice(0, 1600).map((v) => Math.round(clamp(num(v), -5, 1000) * 20) / 20);
    need(pts.length >= 2 && pts.length % 2 === 0, 'Empty drawing');
    const text = str(d.text, 200).trim();
    const dr = {
      id: uid(8), by: ctx.isGM ? 'gm' : ctx.playerId, color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#e8c26a',
      w: clamp(num(d.w, 3), 1, 12), pts, hidden: ctx.isGM ? !!d.hidden : false,
    };
    if (text) { dr.text = text; dr.pts = pts.slice(0, 2); }
    s.drawings.push(dr);
    s.rev++;
    return dr.id;
  },
  'draw.remove': (c, d, ctx) => {
    const s = scene(c, d.sceneId);
    const ids = new Set((d.ids || []).slice(0, 400));
    const before = (s.drawings || []).length;
    s.drawings = (s.drawings || []).filter((x) => !ids.has(x.id) || !(ctx.isGM || x.by === ctx.playerId));
    if (s.drawings.length !== before) s.rev++;
  },
  'draw.update': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    const dr = (s.drawings || []).find((x) => x.id === d.id);
    need(dr, 'No such drawing');
    if ('hidden' in d) dr.hidden = !!d.hidden;
    s.rev++;
  },
  'draw.clear': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    s.drawings = d.which === 'players' ? (s.drawings || []).filter((x) => x.by === 'gm') : [];
    s.rev++;
  },
  'music.set': (c, d, ctx) => { setMusic(c, ctx, d); },
  'spell.cast': (c, d, ctx) => castSpell(c, ctx, d),
  'resource.use': (c, d, ctx) => useResource(c, ctx, d),
  'ability.use': (c, d, ctx) => useAbility(c, ctx, d),
  'rest.field': (c, d, ctx) => {
    const a = c.actors[d.actorId];
    need(a && a.type === 'hero' && ownsActor(c, ctx, a), 'Not yours');
    const sh = a.sheet;
    const n = clamp(num(d.dice, 1), 1, num(sh.hitDice));
    need(n > 0, 'No Hit Dice left');
    const sides = Number(String(sh.hitDie || 'd8').replace(/\D/g, '')) || 8;
    let heal = 0;
    const rolls = [];
    for (let i = 0; i < n; i++) {
      const r = d.camp ? sides : 1 + Math.floor(Math.random() * sides);
      rolls.push(r);
      heal += Math.max(0, r + num(sh.stats.STR));
    }
    sh.hitDice -= n;
    sh.hp = Math.min(num(sh.maxHp), num(sh.hp) + heal);
    if (sh.hp > 0) setCond(a, 'Dying', false);
    postChat(c, ctx, { type: 'system', text: `${a.name} ${d.camp ? 'makes camp' : 'catches their breath'}: ${n} Hit ${n > 1 ? 'Dice' : 'Die'} [${rolls.join(', ')}] ${num(sh.stats.STR) >= 0 ? '+' : ''}${num(sh.stats.STR)} STR each → +${heal} HP` });
  },
  'rest.safe': (c, d, ctx) => {
    const ids = d.actorId ? [d.actorId] : Object.values(c.actors).filter((a) => a.type === 'hero').map((a) => a.id);
    need(ctx.isGM || (ids.length === 1 && ownsActor(c, ctx, c.actors[ids[0]])), 'Not allowed');
    for (const id of ids) {
      const a = c.actors[id];
      if (!a || a.type !== 'hero') continue;
      const sh = a.sheet;
      sh.hp = num(sh.maxHp); sh.hitDice = num(sh.maxHitDice); sh.mana = num(sh.maxMana); sh.tempHp = 0;
      sh.wounds = Math.max(0, num(sh.wounds) - 1);
      setCond(a, 'Dying', false);
      refreshResources(a, 'safe');
      resetUses(a, ['safe', 'day', 'encounter', 'round', 'turn']);
    }
    postChat(c, ctx, { type: 'system', text: `Safe Rest: ${ids.map((id) => c.actors[id]?.name).filter(Boolean).join(', ')} recover HP, Hit Dice, mana, and heal 1 Wound.` });
  },

  // ---- encounters & bestiary (GM)
  'bestiary.save': (c, d, ctx) => {
    gm(ctx);
    const m = d.monster || {};
    const entry = {
      id: m.id && String(m.id).startsWith('c-') ? m.id : `c-${uid(6)}`, custom: true, name: str(m.name, 60) || 'Creature',
      level: str(m.level, 8) || '1', size: str(m.size, 12) || 'medium', hp: str(m.hp, 12), armor: str(m.armor, 4), speed: str(m.speed, 6),
      fly: str(m.fly, 6), swim: str(m.swim, 6), climb: str(m.climb, 6), burrow: str(m.burrow, 6), saves: str(m.saves, 40), minion: !!m.minion,
      abilities: (m.abilities || []).slice(0, 30).map((x) => ({ name: str(x.name, 80), text: str(x.text, 2000) })), notes: str(m.notes, 5000), img: imgUrl(c, ctx, m.img),
    };
    const i = c.bestiary.findIndex((x) => x.id === entry.id);
    if (i >= 0) c.bestiary[i] = entry; else c.bestiary.push(entry);
    // keep any actor made from it in sync
    for (const a of Object.values(c.actors)) if (a.type === 'monster' && a.monsterId === entry.id) { a.name = entry.name; setActorImg(c, a, entry.img); a.stat = { ...a.stat, ...entry }; }
    return entry.id;
  },
  'bestiary.delete': (c, d, ctx) => { gm(ctx); c.bestiary = c.bestiary.filter((x) => x.id !== d.id); },
  'encounter.save': (c, d, ctx) => {
    gm(ctx);
    const e = d.encounter || {};
    const entry = { id: e.id || uid(6), name: str(e.name, 80) || 'Encounter', notes: str(e.notes, 5000), monsters: (e.monsters || []).slice(0, 60).map((m) => ({ id: str(m.id, 60), count: clamp(num(m.count, 1), 1, 50) })) };
    const i = c.encounters.findIndex((x) => x.id === entry.id);
    if (i >= 0) c.encounters[i] = entry; else c.encounters.push(entry);
    return entry.id;
  },
  'encounter.delete': (c, d, ctx) => { gm(ctx); c.encounters = c.encounters.filter((x) => x.id !== d.id); },
  'encounter.deploy': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    const enc = d.encounter || c.encounters.find((x) => x.id === d.id);
    need(enc, 'No encounter');
    const ids = [];
    let k = 0;
    for (const m of enc.monsters) {
      const src = c.bestiary.find((x) => x.id === m.id) || ctx.content.monsters.find((x) => x.id === m.id);
      if (!src) continue;
      const a = monsterActor(c, src);
      for (let i = 0; i < m.count; i++) {
        const size = SIZES[src.size] || 1;
        const [x, y] = freeSpotNear(s, Math.round(num(d.x)) + (k % 4) * size, Math.round(num(d.y)) + Math.floor(k / 4) * size, size);
        const t = spawnToken(c, s, a, x, y, { hidden: !!d.hidden, disposition: 'enemy' });
        if (m.count > 1) t.name = `${a.name} ${i + 1}`;
        ids.push(t.id);
        k++;
      }
    }
    return ids;
  },
  'monster.spawn': (c, d, ctx) => {
    gm(ctx);
    const s = scene(c, d.sceneId);
    const src = c.bestiary.find((x) => x.id === d.id) || ctx.content.monsters.find((x) => x.id === d.id);
    need(src, 'Unknown monster');
    const a = monsterActor(c, src);
    const size = SIZES[src.size] || 1;
    const [x, y] = freeSpotNear(s, Math.round(num(d.x)), Math.round(num(d.y)), size);
    const n = Object.values(s.tokens).filter((t) => t.actorId === a.id).length;
    const t = spawnToken(c, s, a, x, y, { hidden: !!d.hidden, disposition: d.disposition || 'enemy' });
    if (n > 0) t.name = `${a.name} ${n + 1}`;
    return t.id;
  },
};

// Extra damage from class resources, applied on the server so everyone sees the same numbers.
function attackExtras(c, ctx, a, d, r) {
  const out = [];
  const formula = String(d.formula || '');
  for (const rr of resList(a)) {
    const cur = resValue(a.sheet, rr);
    if (rr.id === 'fury' && cur.length && /\bSTR\b/.test(formula) && d.fury !== false) out.push({ label: 'Fury', value: cur.reduce((s, x) => s + x, 0) });
    if (rr.id === 'judgment' && cur.length && d.judgment) {
      if (!r.miss) out.push({ label: 'Judgment (radiant)', value: cur.reduce((s, x) => s + x, 0) });
      res(a).judgment = []; // expended on the attack, lost on a miss
    }
    if (rr.id === 'momentum' && num(d.momentum) > 0) {
      const n = Math.min(num(d.momentum), cur);
      if (n > 0) { res(a).momentum = cur - n; out.push({ label: `Momentum ×${n}`, value: n * (rr.mult || 1) }); }
    }
  }
  if (d.quarry) out.push({ label: 'Quarry (+LVL)', value: vars(a).LVL });
  return out;
}

function pathClear(s, t, x, y) {
  // straight-line check from old center to new center through opaque cells / wall segments
  const ox = t.x + t.size / 2, oy = t.y + t.size / 2, nx = x + t.size / 2, ny = y + t.size / 2;
  const steps = Math.ceil(Math.hypot(nx - ox, ny - oy) * 3);
  for (let i = 1; i < steps; i++) {
    const px = ox + ((nx - ox) * i) / steps, py = oy + ((ny - oy) * i) / steps;
    if (isOpaque(s, Math.floor(px), Math.floor(py))) return false;
  }
  for (const w of s.walls) {
    if (w.door && w.open) continue;
    const d = (nx - ox) * (w.y2 - w.y1) - (ny - oy) * (w.x2 - w.x1);
    if (Math.abs(d) < 1e-9) continue;
    const tt = ((w.x1 - ox) * (w.y2 - w.y1) - (w.y1 - oy) * (w.x2 - w.x1)) / d;
    const u = ((w.x1 - ox) * (ny - oy) - (w.y1 - oy) * (nx - ox)) / d;
    if (tt > 0 && tt < 1 && u >= 0 && u <= 1) return false;
  }
  return true;
}

const SHEET_KEYS = Object.keys(newHeroSheet()).concat(['customSpells', 'hotbar', 'res', 'shield', 'defenseBonus', 'spellTier', 'picks', 'history', 'epicBoon']);
function cleanItem(x) {
  if (typeof x === 'string') return str(x, 400);
  if (typeof x === 'number') return num(x);
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = {};
  for (const [k, v] of Object.entries(x).slice(0, 24)) {
    if (k.length > 40) continue;
    if (typeof v === 'string') o[k] = str(v, 4000);
    else if (typeof v === 'number' || typeof v === 'boolean') o[k] = v;
    else if (v && typeof v === 'object' && JSON.stringify(v).length < 600) o[k] = v; // small nested bits, e.g. a spell shape
  }
  return o;
}
function sanitizeSheet(sh) {
  const out = Object.fromEntries(Object.entries(sh || {}).filter(([k]) => SHEET_KEYS.includes(k)));
  out.stats = Object.fromEntries(['STR', 'DEX', 'INT', 'WIL'].map((k) => [k, clamp(num(sh.stats?.[k]), -5, 10)]));
  for (const k of ['level', 'hp', 'maxHp', 'tempHp', 'wounds', 'maxWounds', 'hitDice', 'maxHitDice', 'mana', 'maxMana', 'defense', 'speed', 'gold']) out[k] = num(sh[k]);
  for (const k of ['class', 'subclass', 'ancestry', 'background', 'hitDie', 'armor', 'size', 'languages', 'notes', 'initiativeBonus']) out[k] = str(sh[k], k === 'notes' ? 20000 : 200);
  if ('shield' in out) out.shield = str(sh.shield, 40);
  if ('defenseBonus' in out) out.defenseBonus = clamp(num(sh.defenseBonus), 0, 10);
  if ('spellTier' in out) out.spellTier = clamp(num(sh.spellTier), 0, 9);
  if ('epicBoon' in out) out.epicBoon = str(sh.epicBoon, 60);
  if ('picks' in out) out.picks = Array.isArray(sh.picks) ? sh.picks.slice(0, 60).map(cleanItem).filter(Boolean) : [];
  if ('history' in out) out.history = Array.isArray(sh.history) ? sh.history.slice(-20).filter((x) => x && typeof x === 'object' && JSON.stringify(x).length < 6000) : [];
  out.keyStats = (sh.keyStats || []).filter((k) => ['STR', 'DEX', 'INT', 'WIL'].includes(k)).slice(0, 2);
  for (const k of ['attacks', 'inventory', 'abilities', 'spells', 'schools', 'customSpells']) out[k] = Array.isArray(sh[k]) ? sh[k].slice(0, 200).map(cleanItem).filter((x) => x != null) : [];
  out.saves = Object.fromEntries(['STR', 'DEX', 'INT', 'WIL'].map((k) => [k, ['adv', 'dis'].includes(sh.saves?.[k]) ? sh.saves[k] : '']));
  out.skills = Object.fromEntries(Object.entries(sh.skills && typeof sh.skills === 'object' ? sh.skills : {}).slice(0, 30).map(([k, v]) => [str(k, 40), clamp(num(v), -10, 20)]));
  out.hotbar = sanitizeHotbar(sh.hotbar);
  out.res = sh.res && typeof sh.res === 'object' && JSON.stringify(sh.res).length < 8000 ? sh.res : {};
  return out;
}
const SLOT_KINDS = ['attack', 'spell', 'ability', 'check', 'save', 'macro', 'resource'];
function sanitizeHotbar(slots) {
  if (!Array.isArray(slots)) return [];
  return slots.slice(0, 10).map((x) => (x && SLOT_KINDS.includes(x.kind) ? {
    kind: x.kind, label: str(x.label, 40), ref: str(x.ref, 80), formula: str(x.formula, 80), text: str(x.text, 500), mod: num(x.mod),
  } : null));
}

// ------------------------------------------------------------------------------- sessions
function startSession(c, ctx, d) {
  gm(ctx);
  if (d.sceneId) { scene(c, d.sceneId); c.activeSceneId = d.sceneId; }
  const s = scene(c);
  if (d.resetFog) { s.explored = []; s.revealed = []; }
  // put every hero who is not on the map next to the first hero already there (or the map centre)
  const anchor = Object.values(s.tokens).find((t) => c.actors[t.actorId]?.type === 'hero');
  let placed = 0;
  for (const a of Object.values(c.actors)) {
    if (a.type !== 'hero' || Object.values(s.tokens).some((t) => t.actorId === a.id)) continue;
    const ax = d.x != null ? num(d.x) : anchor ? anchor.x : Math.floor(s.cols / 2);
    const ay = d.y != null ? num(d.y) : anchor ? anchor.y : Math.floor(s.rows / 2);
    const [x, y] = freeSpotNear(s, ax, ay, SIZES[a.sheet?.size] || 1);
    spawnToken(c, s, a, x, y);
    placed++;
  }
  const n = (c.session?.n || 0) + 1;
  c.session = { n, active: true, startedAt: Date.now(), chatFrom: c.chat.length ? c.chat[c.chat.length - 1].id : null };
  const recap = str(d.recap ?? c.recap ?? '', 4000).trim();
  if ('recap' in d) c.recap = recap;
  postChat(c, ctx, { type: 'session', text: `Session ${n} begins`, recap, scene: s.name });
  s.rev++;
  return { n, placed };
}
function endSession(c, ctx) {
  gm(ctx);
  need(c.session?.active, 'No session running');
  if (c.combat.active) endCombat(c, ctx);
  const from = c.chat.findIndex((m) => m.id === c.session.chatFrom);
  const msgs = c.chat.slice(from + 1);
  const rolls = msgs.filter((m) => m.type === 'roll' || m.type === 'spell').length;
  const crits = msgs.filter((m) => m.roll?.crit).length;
  const spells = msgs.filter((m) => m.type === 'spell').length;
  const downs = msgs.filter((m) => m.type === 'system' && /\(down!\)/.test(m.text || '')).reduce((s, m) => s + (m.text.match(/\(down!\)/g) || []).length, 0);
  const mins = Math.round((Date.now() - c.session.startedAt) / 60000);
  c.session.active = false;
  postChat(c, ctx, { type: 'session', text: `Session ${c.session.n} ends`, lines: [`${mins} minutes`, `${rolls} rolls (${crits} crits)`, `${spells} spells cast`, `${downs} foes dropped`] });
}

export function applyOp(c, op, d, ctx) {
  const fn = OPS[op];
  need(fn, `Unknown action ${op}`);
  return fn(c, d, ctx);
}

export { levelValue, sanitizeSheet };
