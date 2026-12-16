// Hero building and leveling, shared by the table, the stand-alone sheet page and the tests.
// Pure functions: nothing here touches the page or the network.
import { STATS, SKILLS, STAT_ARRAYS, newHeroSheet } from './nimble.js';

export const SCHOOLS = ['Fire', 'Ice', 'Lightning', 'Wind', 'Radiant', 'Necrotic'];
// Core Rules pg. 33 (armor & shields)
export const ARMOR = {
  '': { label: 'Unarmored (DEX)', base: 0 },
  "Adventurer's Garb": { base: 2 }, 'Minor Enchantment': { base: 3 }, 'Major Enchantment': { base: 4 }, 'Epic Enchantment': { base: 5 },
  'Cheap Hides': { base: 3 }, 'Ox Hide': { base: 4 }, 'Hard Leather': { base: 5 }, Wyrmhide: { base: 6 },
  'Rusty Mail': { base: 6, maxDex: 2 }, 'Chain Shirt': { base: 9, maxDex: 2 }, 'Scale Mail': { base: 12, maxDex: 2 }, Dragonscale: { base: 15, maxDex: 2 },
  'Rusty Plate': { base: 10, noDex: true }, 'Half Plate': { base: 14, noDex: true }, 'Full Plate': { base: 18, noDex: true }, 'Adamantine Plate': { base: 22, noDex: true },
};
export const SHIELDS = { '': 0, 'Wooden Buckler': 2, 'Iron Shield': 4, 'Tower Shield': 6, 'Dragon Shield': 8 };
// Core Rules pg. 21: flat HP instead of rolling
export const FLAT_HP = { d4: 2, d6: 3, d8: 4, d10: 5, d12: 6, d20: 10 };
const SKILL_NAMES = SKILLS.map((s) => s[0]);
const clone = (x) => JSON.parse(JSON.stringify(x));

export function armorDefense(sh) {
  const dex = sh.stats?.DEX ?? 0;
  const a = ARMOR[sh.armor || ''] || ARMOR[''];
  let d = a.noDex ? a.base : a.base + (a.maxDex != null ? Math.min(dex, a.maxDex) : dex);
  d += SHIELDS[sh.shield || ''] || 0;
  return d;
}

/** Tiny arithmetic for mana formulas such as "(INT×3)+LVL" or "WIL+LVL". */
export function evalFormula(formula, vars) {
  const src = String(formula || '').replace(/[×x]/g, '*').replace(/–/g, '-')
    .replace(/\b(STR|DEX|INT|WIL|LVL|KEY)\b/g, (_, k) => `(${Number(vars[k] || 0)})`);
  if (!/^[\d+\-*() ]*$/.test(src)) return 0;
  let i = 0;
  const peek = () => src[i];
  const skip = () => { while (src[i] === ' ') i++; };
  const num = () => {
    skip();
    if (peek() === '(') { i++; const v = sum(); skip(); i++; return v; }
    if (peek() === '-') { i++; return -num(); }
    let s = ''; while (/\d/.test(peek() || '')) s += src[i++];
    return Number(s || 0);
  };
  const prod = () => { let v = num(); skip(); while (peek() === '*') { i++; v *= num(); skip(); } return v; };
  function sum() { let v = prod(); skip(); while (peek() === '+' || peek() === '-') { const op = src[i++]; const r = prod(); v = op === '+' ? v + r : v - r; skip(); } return v; }
  return sum();
}

const levelFeats = (c, lv) => (c?.levels?.[lv] || c?.levels?.[String(lv)] || []);

/** Highest spell tier and whether the hero has a mana pool, at a given level. */
export function classProgress(c, level) {
  let tier = 0; let mana = false;
  for (let lv = 1; lv <= level; lv++) {
    for (const f of levelFeats(c, lv)) {
      if (f.tier) tier = Math.max(tier, f.tier);
      if (/mana pool/i.test(f.text)) mana = true;
    }
  }
  return { tier, mana };
}

export function maxManaFor(sh, c) {
  if (!c?.mana || !classProgress(c, sh.level || 1).mana) return 0;
  return Math.max(0, evalFormula(c.mana, { ...sh.stats, LVL: sh.level || 1 })) + (sh.epicBoon === 'Epic Mind' ? 8 : 0);
}

/** Number of languages a hero knows: Common + 1 per point of INT (Core Rules pg. 21). */
export const languageCount = (sh) => 1 + Math.max(0, sh.stats?.INT ?? 0);

/** A new level 1 hero from a few choices. opts = content/options.json */
export function buildHero(opts, className, ancestry, background, arrayName, statOrder) {
  const c = opts.classes[className] || { key: [], levels: {} };
  const sh = newHeroSheet();
  sh.class = className; sh.ancestry = ancestry; sh.background = background;
  const vals = [...(STAT_ARRAYS[arrayName] || STAT_ARRAYS.Standard)].sort((a, b) => b - a);
  const order = statOrder && statOrder.length === 4 ? statOrder : [...c.key, ...STATS.filter((s) => !c.key.includes(s))];
  order.forEach((s, i) => { sh.stats[s] = vals[i]; });
  sh.keyStats = c.key.slice(0, 2);
  sh.saves = { STR: '', DEX: '', INT: '', WIL: '' };
  if (c.adv) sh.saves[c.adv] = 'adv';
  if (c.dis) sh.saves[c.dis] = 'dis';
  sh.hitDie = c.hitDie || 'd8';
  sh.hp = sh.maxHp = c.startHp || 10;
  sh.hitDice = sh.maxHitDice = 1;
  sh.inventory = (c.gear || '').split(/,\s*/).filter(Boolean).map((g) => ({ name: g, slots: /battleaxe|staff|greataxe|greatsword|longbow|shortbow|glaive|maul|crossbow/i.test(g) ? 2 : 1 }));
  const weapons = opts.weapons || [];
  sh.attacks = [];
  for (const it of sh.inventory) {
    const w = weapons.find((x) => it.name.toLowerCase().includes(x.name.toLowerCase().replace(/s$/, '')) || x.name.toLowerCase().split('/').some((p) => it.name.toLowerCase().includes(p)));
    if (w) sh.attacks.push({ name: w.name, formula: w.damage.replace('STR/DEX', sh.stats.DEX > sh.stats.STR ? 'DEX' : 'STR'), notes: w.properties });
  }
  sh.attacks.push({ name: 'Unarmed Strike', formula: '1d4+STR', notes: '' });
  for (const it of sh.inventory) {
    const k = Object.keys(ARMOR).find((x) => x && it.name.toLowerCase().includes(x.toLowerCase().replace("'", '’').replace('’', "'")) || (x && it.name.replace('’', "'").toLowerCase() === x.toLowerCase()));
    if (k) sh.armor = k;
    const s = Object.keys(SHIELDS).find((x) => x && it.name.toLowerCase().includes(x.toLowerCase()));
    if (s) sh.shield = s;
  }
  sh.abilities = levelFeats(c, 1).map((f) => ({ name: f.name, text: f.text, level: 1 }));
  const text = [...levelFeats(c, 1), ...levelFeats(c, 2)].map((f) => f.text).join(' ');
  sh.schools = SCHOOLS.filter((s) => new RegExp(`\\b${s}\\b`).test(text));
  // ancestry adjustments (Core Rules pg. 23–27)
  const an = (opts.ancestries || []).find((x) => x.name === ancestry);
  if (an) {
    sh.size = /^Large/.test(an.size) ? 'large' : /^Small/.test(an.size) ? 'small' : 'medium';
    const t = an.text;
    if (/\+1 to all skills/.test(t)) for (const k of Object.keys(sh.skills)) sh.skills[k] = 1;
    const sp = t.match(/([+–-]\d) Speed/); if (sp) sh.speed += Number(sp[1].replace('–', '-'));
    const df = t.match(/\+(\d) Defense/); if (df) sh.defenseBonus = Number(df[1]);
    const hd = t.match(/\+(\d) max Hit Dice/); if (hd) { sh.maxHitDice += Number(hd[1]); sh.hitDice = sh.maxHitDice; }
    const wd = t.match(/\+(\d) max Wounds/); if (wd) sh.maxWounds += Number(wd[1]);
    for (const m of t.matchAll(/\+(\d) (?:to )?(Might|Stealth|Finesse|Arcana|Lore|Insight|Influence|Naturecraft|Perception|Examination)/g)) sh.skills[m[2]] = (sh.skills[m[2]] || 0) + Number(m[1]);
  }
  const bgo = (opts.backgrounds || []).find((x) => x.name === background);
  if (bgo) {
    for (const m of bgo.text.matchAll(/\+(\d) (?:to )?(Might|Stealth|Finesse|Arcana|Lore|Insight|Influence|Naturecraft|Perception|Examination)/g)) sh.skills[m[2]] = (sh.skills[m[2]] || 0) + Number(m[1]);
    const ini = bgo.text.match(/\+(\d) Initiative/); if (ini) sh.initiativeBonus = String(sh.stats.DEX + Number(ini[1]));
    sh.abilities.push({ name: `Background: ${bgo.name}`, text: bgo.text });
  }
  if (an) sh.abilities.push({ name: `Ancestry: ${an.name}`, text: an.text });
  sh.defense = armorDefense(sh) + (sh.defenseBonus || 0);
  sh.languages = 'Common';
  sh.spellTier = classProgress(c, 1).tier;
  sh.maxMana = sh.mana = maxManaFor(sh, c);
  sh.subclass = ''; sh.picks = []; sh.history = []; sh.epicBoon = '';
  return sh;
}

/** After stats change, keep Initiative, Defense and mana in step (unless the player typed their own numbers). */
export function recompute(sh, c, before, { mana = true } = {}) {
  const prev = before || sh;
  const dDex = (sh.stats.DEX ?? 0) - (prev.stats?.DEX ?? 0);
  if (dDex && sh.initiativeBonus !== '' && sh.initiativeBonus != null) sh.initiativeBonus = String(Number(sh.initiativeBonus) + dDex);
  const oldDef = armorDefense(prev) + (prev.defenseBonus || 0);
  if (Number(sh.defense) === oldDef || before == null) sh.defense = armorDefense(sh) + (sh.defenseBonus || 0);
  if (!mana) return sh;
  const oldMana = maxManaFor(prev, c);
  const newMana = maxManaFor(sh, c);
  if (Number(sh.maxMana) === oldMana || before == null) {
    sh.mana = Math.max(0, Number(sh.mana || 0) + newMana - oldMana);
    sh.maxMana = newMana;
  }
  return sh;
}

/**
 * What the next level brings: the features to add and the choices the player must make.
 * Returns { level, feats, needs: [{ kind, feature, ... }] }
 */
export function levelPlan(sh, opts, subclassName) {
  const c = opts.classes[sh.class];
  const level = (Number(sh.level) || 1) + 1;
  if (!c || level > 20) return { level, feats: [], subFeats: [], needs: [] };
  const feats = levelFeats(c, level);
  const needs = [];
  const sub = subclassName ?? sh.subclass;
  for (const f of feats) {
    if (f.subclass && !sh.subclass) needs.push({ kind: 'subclass', feature: f.name, options: c.subclasses.map((s) => s.name) });
    if (f.statUp) needs.push({ kind: 'stat', feature: f.name, from: f.statUp.from, n: f.statUp.n });
    if (f.pick) {
      const list = f.pick.list === 'Epic Boons' ? opts.epicBoons : c.choices?.[f.pick.list]?.items || [];
      const taken = new Set((sh.picks || []).map((p) => p.name));
      needs.push({ kind: 'pick', feature: f.name, list: f.pick.list, count: f.pick.count, optional: !!f.pick.optional,
        options: list.filter((x) => !taken.has(x.name) || f.pick.list === 'Weapon Mastery') });
    }
    if (f.utility) needs.push({ kind: 'utility', feature: f.name, ...f.utility });
  }
  const s = c.subclasses.find((x) => x.name === sub);
  const subFeats = s ? (s.levels?.[level] || s.levels?.[String(level)] || []) : [];
  return { level, feats, subFeats, needs };
}

/** Spells a player can pick for a "Utility Spell" choice. */
export function utilityOptions(sh, spells, need) {
  const util = (spells || []).filter((s) => s.school === 'Utility');
  const schools = need.schools?.length ? need.schools : sh.schools || [];
  const have = new Set((sh.spells || []).map((s) => s.name));
  return util.filter((s) => schools.includes(s.element) && !have.has(s.name));
}

/**
 * Apply one level (Core Rules pg. 21). Returns a new sheet; the old one is untouched.
 * choices: {
 *   hp: { mode: 'flat' } | { mode: 'roll', value },   // the higher of two Hit Die rolls
 *   skill: 'Arcana', move: { from, to } (optional),
 *   subclass: 'Invoker of Chaos', stats: ['INT'], picks: { [featureName]: ['Item', …] },
 *   utility: { [featureName]: ['Spell name' | 'School'] },
 * }
 */
export function levelUp(sheet, opts, choices = {}, spells = []) {
  const c = opts.classes[sheet.class];
  const before = clone(sheet);
  const sh = clone(sheet);
  delete before.history;
  const plan = levelPlan(sh, opts, choices.subclass);
  if (!c || plan.level > 20) throw new Error('This hero cannot gain another level.');
  const L = plan.level;
  const entry = { level: L, at: Date.now(), before: snapshot(before), notes: [] };
  sh.level = L;
  // HP
  const flat = FLAT_HP[sh.hitDie] ?? 4;
  const sides = Number(String(sh.hitDie).replace('d', '')) || 8;
  let gain = flat;
  if (choices.hp?.mode === 'roll') gain = Math.max(1, Math.min(sides, Math.round(Number(choices.hp.value) || 1)));
  sh.maxHp = Number(sh.maxHp || 0) + gain;
  sh.hp = Number(sh.hp || 0) + gain;
  entry.hp = gain; entry.hpMode = choices.hp?.mode === 'roll' ? 'roll' : 'flat';
  // Hit Dice
  sh.maxHitDice = Number(sh.maxHitDice || 0) + 1;
  sh.hitDice = Number(sh.hitDice || 0) + 1;
  // Skills: +1 point, and optionally move 1 point (not out of a negative skill)
  sh.skills = sh.skills || {};
  if (choices.skill && SKILL_NAMES.includes(choices.skill)) { sh.skills[choices.skill] = Number(sh.skills[choices.skill] || 0) + 1; entry.skill = choices.skill; }
  const mv = choices.move;
  if (mv && SKILL_NAMES.includes(mv.from) && SKILL_NAMES.includes(mv.to) && mv.from !== mv.to && Number(sh.skills[mv.from] || 0) > 0) {
    sh.skills[mv.from] -= 1; sh.skills[mv.to] = Number(sh.skills[mv.to] || 0) + 1; entry.move = { from: mv.from, to: mv.to };
  }
  // Subclass
  if (choices.subclass && !sh.subclass && plan.needs.some((n) => n.kind === 'subclass')) {
    if (!c.subclasses.some((s) => s.name === choices.subclass)) throw new Error('Unknown subclass');
    sh.subclass = choices.subclass;
  }
  // Features
  sh.abilities = sh.abilities || [];
  for (const f of plan.feats) {
    if (isBookkeeping(f)) continue; // applied to the numbers (or replaced by what was picked) instead of listed
    sh.abilities.push({ name: f.name, text: f.text, level: L, auto: L });
  }
  const sub = c.subclasses.find((s) => s.name === sh.subclass);
  const subFeats = sub ? (sub.levels?.[L] || sub.levels?.[String(L)] || []) : [];
  for (const f of subFeats) sh.abilities.push({ name: f.name, text: f.text, level: L, auto: L, from: sub.name });
  // Stat increases
  const statsBefore = { ...sh.stats };
  const statNeeds = plan.needs.filter((n) => n.kind === 'stat');
  const chosen = [...(choices.stats || [])];
  for (const n of statNeeds) {
    const pickN = chosen.splice(0, n.n).filter((s) => n.from.includes(s));
    const uniq = [...new Set(pickN)];
    const list = uniq.length ? uniq : n.from.slice(0, n.n);   // nothing chosen: take the first ones offered
    for (const s of list) sh.stats[s] = Number(sh.stats[s] || 0) + 1;
    entry.notes.push(`${n.feature}: +1 ${list.join(', +1 ')}`);
  }
  // Picks from class lists (and the Epic Boon)
  sh.picks = sh.picks || [];
  for (const n of plan.needs.filter((x) => x.kind === 'pick')) {
    const names = (choices.picks?.[n.feature] || []).slice(0, n.count);
    for (const nm of names) {
      const it = n.options.find((o) => o.name === nm);
      if (!it) continue;
      sh.picks.push({ list: n.list, name: it.name, level: L });
      sh.abilities.push({ name: it.name, text: `${it.cost ? `(${it.cost}) ` : ''}${it.text}`, level: L, auto: L, from: n.list });
      if (n.list === 'Epic Boons') {
        sh.epicBoon = it.name;
        if (it.name === 'Epic Speed') { sh.speed = Number(sh.speed || 0) + 4; if (sh.initiativeBonus !== '' && sh.initiativeBonus != null) sh.initiativeBonus = String(Number(sh.initiativeBonus) + 4); else sh.initiativeBonus = String((sh.stats.DEX || 0) + 4); }
        if (it.name === 'Epic Stats') for (const s of (choices.epicStats || []).filter((x) => STATS.includes(x)).slice(0, 3)) sh.stats[s] += 1;
      }
    }
  }
  // Utility spells
  sh.spells = sh.spells || [];
  for (const n of plan.needs.filter((x) => x.kind === 'utility')) {
    for (const nm of choices.utility?.[n.feature] || []) {
      if (n.wholeSchool) {
        if (!SCHOOLS.includes(nm)) continue;
        for (const s of spells.filter((x) => x.school === 'Utility' && x.element === nm)) if (!sh.spells.some((y) => y.name === s.name)) sh.spells.push({ name: s.name, id: s.id, level: L, auto: L });
      } else {
        const s = spells.find((x) => x.school === 'Utility' && x.name === nm);
        if (s && !sh.spells.some((y) => y.name === s.name)) sh.spells.push({ name: s.name, id: s.id, level: L, auto: L });
      }
    }
  }
  // Numbers that follow from the rest
  sh.spellTier = Math.max(Number(sh.spellTier || 0), classProgress(c, L).tier);
  const manaBefore = maxManaFor({ ...before, stats: statsBefore }, c);
  const manaNow = maxManaFor(sh, c);
  if (Number(before.maxMana || 0) === manaBefore || !before.maxMana) {
    sh.mana = Math.max(0, Number(sh.mana || 0) + manaNow - Number(before.maxMana || 0));
    sh.maxMana = manaNow;
  }
  recompute(sh, c, { ...before, stats: statsBefore }, { mana: false });
  sh.history = [...(sheet.history || []), entry].slice(-20);
  return sh;
}

// The parts of a sheet a level-up can change (abilities and spells are tagged with `auto` instead).
const SNAP_KEYS = ['level', 'hp', 'maxHp', 'hitDice', 'maxHitDice', 'mana', 'maxMana', 'stats', 'skills', 'subclass', 'spellTier',
  'defense', 'speed', 'initiativeBonus', 'picks', 'epicBoon'];
function snapshot(sh) { return Object.fromEntries(SNAP_KEYS.map((k) => [k, clone(sh[k] ?? null)])); }

/** Level features that only say "raise a number" or "choose something": the result goes on the sheet instead. */
export function isBookkeeping(f) {
  return (f.statUp && /Stat Increase/.test(f.name))
    || (f.tier && /^Tier \d Spells$/.test(f.name))
    || (f.subclass && f.name === 'Subclass')
    || (f.pick && (f.pick.list === 'Epic Boons' || (!f.pick.optional && /^(Choose|Learn) [^.]*\.$/.test(f.text.trim()))));
}

/** Undo the last level. Returns a new sheet. */
export function undoLevel(sheet) {
  const hist = sheet.history || [];
  const last = hist[hist.length - 1];
  if (!last) throw new Error('No level to undo');
  const sh = clone(sheet);
  const b = last.before || {};
  // current HP, Hit Dice and mana keep what happened since; only the level's gain is taken back
  sh.hp = Math.max(0, Number(sh.hp || 0) - (Number(sh.maxHp || 0) - Number(b.maxHp || 0)));
  sh.hitDice = Math.max(0, Math.min(Number(b.maxHitDice || 0), Number(sh.hitDice || 0) - 1));
  sh.mana = Math.max(0, Math.min(Number(b.maxMana || 0), Number(sh.mana || 0) - (Number(sh.maxMana || 0) - Number(b.maxMana || 0))));
  for (const [k, v] of Object.entries(b)) if (v !== null && !['hp', 'hitDice', 'mana'].includes(k)) sh[k] = v;
  sh.subclass = last.before?.subclass || '';
  sh.epicBoon = last.before?.epicBoon || '';
  sh.abilities = (sh.abilities || []).filter((a) => a.auto !== last.level);
  sh.spells = (sh.spells || []).filter((a) => a.auto !== last.level);
  sh.history = hist.slice(0, -1);
  return sh;
}
