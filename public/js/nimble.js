// Nimble rules engine, shared by the server (authoritative rolls) and the browser (previews).
// Pure functions only: no DOM, no Node APIs.

export const STATS = ['STR', 'DEX', 'INT', 'WIL'];
export const SKILLS = [
  ['Arcana', 'INT'], ['Examination', 'INT'], ['Finesse', 'DEX'], ['Influence', 'WIL'], ['Insight', 'WIL'],
  ['Lore', 'INT'], ['Might', 'STR'], ['Naturecraft', 'WIL'], ['Perception', 'WIL'], ['Stealth', 'DEX'],
];
export const SIZES = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
export const CONDITIONS = [
  'Blind', 'Bloodied', 'Charged', 'Charmed', 'Concentrating', 'Dazed', 'Distracted', 'Dying', 'Frightened',
  'Grappled', 'Hidden', 'Incapacitated', 'Invisible', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Riding',
  'Silenced', 'Slowed', 'Smoldering', 'Taunted', 'Guilty', 'Empowered', 'Weakened',
];
export const STAT_ARRAYS = {
  Standard: [2, 2, 0, -1],
  Balanced: [2, 1, 1, 0],
  'Min-Max': [3, 1, -1, -1],
};
// Hero classes from the Core Rules (pg. 19). Only facts stated in the Core Rules are filled in
// (e.g. Berserker STR▲/INT▼, Cheat KEY DEX+INT); the rest come from the class PDFs in
// source/classes/ — until then they are editable on the sheet.
export const CLASSES = {
  Berserker: { key: [], adv: 'STR', dis: 'INT', hitDie: 'd12', blurb: 'An unstoppable force of wrath and ruin.' },
  'The Cheat': { key: ['DEX', 'INT'], adv: 'DEX', dis: 'WIL', hitDie: '', blurb: 'Sneaky, backstabbing, dirty-fighting rogue.' },
  Commander: { key: [], adv: '', dis: '', hitDie: 'd10', blurb: 'A battlefield tactician, leader, and weapon master.' },
  Hunter: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Resourceful survivalist, bow master, and skilled tracker.' },
  Mage: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Wield and shape the elements of fire, ice, and lightning.' },
  Oathsworn: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Faithful guardian and avenger of the weak.' },
  Shadowmancer: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Summon hordes of expendable minions.' },
  Shepherd: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Master life and death. Lead a faithful companion.' },
  Songweaver: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Inspiring presence, sharp wit, sharper tongue.' },
  Stormshifter: { key: [], adv: '', dis: '', hitDie: '', blurb: 'Master of weather, beast, and nature.' },
  Zephyr: { key: [], adv: '', dis: '', hitDie: '', blurb: 'A disciplined martial artist with swift hands and swift feet.' },
};

// GM's Guide "Monster Builder" table: level -> [HP none, HP medium armor, HP heavy armor, dmg/round 1 attack, save DC]
export const MONSTER_TABLE = {
  '1/3': [10, null, null, 2.5, 10], '1/2': [15, null, null, 4.5, 11], 1: [21, 12, null, 7, 11], 2: [31, 19, null, 10, 11],
  3: [41, 27, null, 14, 12], 4: [52, 37, 24, 17, 12], 5: [64, 49, 30, 20, 13], 6: [75, 60, 37, 24, 13],
  7: [87, 72, 44, 27, 13], 8: [100, 84, 60, 30, 13], 9: [112, 95, 73, 33, 14], 10: [126, 107, 88, 37, 14],
  11: [140, 121, 97, 40, 14], 12: [155, 135, 105, 43, 15], 13: [170, 150, 112, 46, 15], 14: [186, 165, 119, 49, 15],
  15: [202, 180, 125, 52, 15], 16: [219, 196, 139, 55, 16], 17: [236, 212, 152, 58, 16], 18: [254, 230, 167, 61, 16],
  19: [272, 247, 182, 64, 17], 20: [292, 266, 199, 68, 18],
};

// Encounter difficulty as a fraction of the monster budget (budget = sum of hero levels).
export const DIFFICULTY = [
  ['Easy', 0.5], ['Standard', 1], ['Deadly', 1.25], ['Very Deadly', 1.5],
];

export function levelValue(level) {
  if (level === 'minion') return 0;           // minions are budgeted as a group by the GM
  if (typeof level === 'number') return level;
  const s = String(level).trim();
  if (s.includes('/')) { const [a, b] = s.split('/').map(Number); return b ? a / b : 0; }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

export function encounterBudget(heroLevels) {
  return heroLevels.reduce((a, b) => a + (Number(b) || 0), 0);
}

export function encounterRating(budget, monsterLevelSum) {
  if (!budget) return { label: '—', ratio: 0 };
  const ratio = monsterLevelSum / budget;
  let label = 'Trivial';
  for (const [name, f] of DIFFICULTY) if (ratio >= f * 0.999) label = name;
  if (ratio > 1.5) label = 'Beyond Deadly';
  return { label, ratio };
}

// ------------------------------------------------------------------------------------------ dice

let rng = Math.random;
export function setRng(fn) { rng = fn; }
export const die = (sides) => 1 + Math.floor(rng() * sides);

/** Remove n dice by value (lowest when dropLow, else highest); ties removed left to right. */
function dropDice(values, n, dropLow) {
  const kept = values.map((v, i) => ({ v, i, drop: false }));
  for (let k = 0; k < n; k++) {
    let best = -1;
    for (let j = 0; j < kept.length; j++) {
      if (kept[j].drop) continue;
      if (best < 0 || (dropLow ? kept[j].v < kept[best].v : kept[j].v > kept[best].v)) best = j;
    }
    if (best >= 0) kept[best].drop = true;
  }
  return kept;
}

/**
 * Replace stat words with values. "WIL d8" / "KEY d20" style means "roll <stat> dice".
 * vars: { STR, DEX, INT, WIL, KEY, LVL }
 */
export function resolveFormula(formula, vars = {}) {
  let f = String(formula || '').trim();
  f = f.replace(/\b(STR|DEX|INT|WIL|KEY|LVL)\s*d(\d+)/g, (_, s, d) => `${Math.max(1, vars[s] ?? 1)}d${d}`);
  f = f.replace(/\b(STR|DEX|INT|WIL|KEY|LVL)\b/g, (_, s) => String(vars[s] ?? 0));
  f = f.replace(/(\d+)\s*[×x*]\s*(\d+)/g, (_, a, b) => String(a * b));
  return f.replace(/\s+/g, '').replace(/\+-/g, '-').replace(/-\+/g, '-').replace(/--/g, '+');
}

/** Parse "2d6+3-1d4", "d66", "1d20+2" into terms. */
export function parseFormula(f) {
  const terms = [];
  const re = /([+-]?)(\d*)d(44|66|88|\d+)|([+-]?)(\d+)/gi;
  let m;
  const s = f.replace(/\s+/g, '');
  let consumed = 0;
  while ((m = re.exec(s))) {
    if (m.index !== consumed) throw new Error(`Cannot read dice formula "${f}"`);
    consumed = re.lastIndex;
    if (m[3] !== undefined) {
      const sign = m[1] === '-' ? -1 : 1;
      const countStr = m[2];
      const sides = m[3];
      if (['44', '66', '88'].includes(sides) && countStr === '') terms.push({ kind: 'tens', sides: Number(sides[0]), sign });
      else terms.push({ kind: 'dice', count: countStr === '' ? 1 : Number(countStr), sides: Number(sides), sign });
    } else {
      terms.push({ kind: 'flat', value: Number(m[5]) * (m[4] === '-' ? -1 : 1) });
    }
  }
  if (consumed !== s.length || !terms.length) throw new Error(`Cannot read dice formula "${f}"`);
  return terms;
}

/**
 * Nimble attack/damage roll.
 *  - Advantage/disadvantage adds dice to the FIRST dice group, dropping lowest/highest.
 *  - The leftmost remaining die is the Primary Die: a 1 misses, max explodes (crit) repeatedly.
 *  - d44/d66/d88 (tens dice) never miss or crit.
 * opts: { adv: n (negative = disadvantage), noCrit, minion, vicious }
 */
export function rollAttack(formula, opts = {}) {
  const terms = parseFormula(formula);
  const adv = opts.adv || 0;
  let total = 0, primary = null, miss = false, crit = false;
  const parts = [];
  let firstDice = true;
  for (const t of terms) {
    if (t.kind === 'flat') { total += t.value; parts.push({ kind: 'flat', value: t.value }); continue; }
    if (t.kind === 'tens') {
      const n = 2 + Math.abs(firstDice ? adv : 0);
      const vals = Array.from({ length: n }, () => die(t.sides));
      const kept = dropDice(vals, n - 2, adv >= 0);
      const k = kept.filter((d) => !d.drop).map((d) => d.v);
      const value = (k[0] * 10 + k[1]) * t.sign;
      total += value;
      parts.push({ kind: 'tens', sides: t.sides, dice: kept.map((d) => ({ v: d.v, drop: d.drop })), value });
      firstDice = false;
      continue;
    }
    const extra = firstDice && !opts.minion ? Math.abs(adv) : 0;
    const vals = Array.from({ length: t.count + extra }, () => die(t.sides));
    const kept = dropDice(vals, extra, adv >= 0);
    const dice = kept.map((d) => ({ v: d.v, drop: d.drop }));
    let sum = kept.filter((d) => !d.drop).reduce((a, d) => a + d.v, 0);
    const explosions = [];
    if (firstDice) {
      const p = kept.find((d) => !d.drop);
      primary = p ? p.v : null;
      if (primary === 1) miss = true;
      else if (primary === t.sides && !opts.noCrit && !opts.minion && t.sides > 1) {
        crit = true;
        let r;
        let guard = 0;
        do { r = die(t.sides); explosions.push(r); sum += r; guard++; } while (r === t.sides && guard < 50);
        if (opts.vicious) { const v = die(t.sides); explosions.push(v); sum += v; }
      }
    }
    total += sum * t.sign;
    parts.push({ kind: 'dice', count: t.count, sides: t.sides, sign: t.sign, dice, explosions, value: sum * t.sign, primary: firstDice });
    firstDice = false;
  }
  return { type: 'attack', formula, adv, total: miss ? 0 : Math.max(0, total), rawTotal: total, miss, crit, primary, parts };
}

/** d20 check/save: advantage adds d20s and drops the lowest. Natural 1 fails / natural 20 succeeds. */
export function rollCheck(mod = 0, opts = {}) {
  const adv = opts.adv || 0;
  const n = 1 + Math.abs(adv);
  const vals = Array.from({ length: n }, () => die(20));
  const kept = dropDice(vals, n - 1, adv >= 0);
  const nat = kept.find((d) => !d.drop).v;
  const total = nat + Number(mod || 0);
  return {
    type: 'check', mod: Number(mod || 0), adv, nat, total,
    dice: kept.map((d) => ({ v: d.v, drop: d.drop })),
    nat1: nat === 1, nat20: nat === 20,
    success: opts.dc != null ? (nat === 20 || (nat !== 1 && total >= opts.dc)) : undefined, dc: opts.dc,
  };
}

/** Plain sum roll (healing, hit dice, generic). No miss, no crit. */
export function rollPlain(formula) {
  const terms = parseFormula(formula);
  let total = 0;
  const parts = [];
  for (const t of terms) {
    if (t.kind === 'flat') { total += t.value; parts.push({ kind: 'flat', value: t.value }); continue; }
    if (t.kind === 'tens') {
      const a = die(t.sides), b = die(t.sides);
      total += (a * 10 + b) * t.sign;
      parts.push({ kind: 'tens', sides: t.sides, dice: [{ v: a }, { v: b }], value: (a * 10 + b) * t.sign });
      continue;
    }
    const dice = Array.from({ length: t.count }, () => ({ v: die(t.sides) }));
    const sum = dice.reduce((a, d) => a + d.v, 0) * t.sign;
    total += sum;
    parts.push({ kind: 'dice', count: t.count, sides: t.sides, sign: t.sign, dice, value: sum });
  }
  return { type: 'plain', formula, total, parts };
}

/** Initiative: d20 + bonus. 1 digit → 1 action, 2 digits → 2, 20+ or a natural 20 → 3. */
export function actionsFromInitiative(total, nat) {
  if (nat === 20 || total >= 20) return 3;
  if (total >= 10) return 2;
  return 1;
}

export function rollInitiative(bonus = 0, opts = {}) {
  if (opts.full) return { ...rollCheck(bonus, {}), actions: 3, surprise: true };
  const r = rollCheck(bonus, { adv: opts.adv || 0 });
  return { ...r, actions: actionsFromInitiative(r.total, r.nat) };
}

/** Monster armor: M = -10, H = -20 per attack, ignored on a crit. */
export function applyArmor(damage, armor, crit) {
  if (crit) return damage;
  const a = String(armor || '').toUpperCase();
  if (a.startsWith('H')) return Math.max(0, damage - 20);
  if (a.startsWith('M')) return Math.max(0, damage - 10);
  return damage;
}

/** Derived hero values. */
export function heroDerived(sheet) {
  const st = sheet.stats || {};
  const keyVals = (sheet.keyStats || []).map((k) => st[k] ?? 0);
  const KEY = keyVals.length ? Math.max(...keyVals) : 0;
  return {
    KEY,
    LVL: Number(sheet.level || 1),
    saveDC: 10 + KEY,
    initiative: sheet.initiativeBonus !== '' && sheet.initiativeBonus != null ? Number(sheet.initiativeBonus) : (st.DEX ?? 0),
    slots: 10 + (st.STR ?? 0),
    skill: (name) => {
      const stat = (SKILLS.find((s) => s[0] === name) || [])[1];
      return (st[stat] ?? 0) + Number((sheet.skills || {})[name] || 0);
    },
  };
}

export function newHeroSheet() {
  return {
    class: '', subclass: '', ancestry: '', background: '', level: 1,
    stats: { STR: 0, DEX: 0, INT: 0, WIL: 0 }, keyStats: [], saves: { STR: '', DEX: '', INT: '', WIL: '' },
    skills: Object.fromEntries(SKILLS.map(([s]) => [s, 0])),
    hp: 10, maxHp: 10, tempHp: 0, wounds: 0, maxWounds: 6, hitDie: 'd8', hitDice: 1, maxHitDice: 1,
    mana: 0, maxMana: 0, armor: '', defense: 0, speed: 6, initiativeBonus: '', size: 'medium',
    languages: 'Common', gold: 0,
    attacks: [{ name: 'Unarmed Strike', formula: '1d4+STR', notes: 'Can’t crit unless proficient' }],
    inventory: [], abilities: [], spells: [], schools: [], notes: '',
  };
}

/** "STR++, WIL–" or "ALL+" → { STR: 2, DEX: 0, INT: 0, WIL: -1 } (advantage dice per save) */
export function monsterSaves(text) {
  const out = { STR: 0, DEX: 0, INT: 0, WIL: 0 };
  for (const m of String(text || '').matchAll(/\b(STR|DEX|INT|WIL|ALL)\s*([+]+|[–-]+)/g)) {
    const n = m[2][0] === '+' ? m[2].length : -m[2].length;
    for (const k of m[1] === 'ALL' ? Object.keys(out) : [m[1]]) out[k] = n;
  }
  return out;
}
