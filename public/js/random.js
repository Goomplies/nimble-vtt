// Random heroes for the character maker: a name, a class, ancestry, background, stats, and (if asked)
// levels with sensible random choices. Names and quirks come from our own little tables.
import { STATS, SKILLS, STAT_ARRAYS } from './nimble.js';
import { buildHero, levelUp, levelPlan, utilityOptions, languageCount } from './hero.js';

const FIRST_A = ['Ka', 'Bri', 'Tor', 'Mel', 'Fen', 'Ash', 'Ro', 'Vel', 'Nix', 'Bram', 'Ori', 'Sel', 'Dru', 'Hal', 'Wren', 'Iso', 'Mar', 'Tam', 'Zed', 'Ky', 'Lo', 'Pip', 'Gar', 'El', 'Thea', 'Cor', 'Jun', 'Sab', 'Quin', 'Rhe'];
const FIRST_B = ['ra', 'vin', 'dor', 'wyn', 'ric', 'ka', 'lo', 'mir', 'ton', 'sa', 'bek', 'li', 'ven', 'dra', 'nor', 'ith', 'ock', 'elle', 'an', 'is', 'o', 'ett', 'us', 'a'];
const LAST_A = ['Ash', 'Stone', 'Thistle', 'Bright', 'Copper', 'Black', 'Under', 'Iron', 'Lark', 'Moss', 'Dusk', 'Ember', 'Fair', 'Grim', 'Hollow', 'Quick', 'Oak', 'Silver', 'Storm', 'Tumble', 'Barley', 'Crow', 'Pebble', 'Kettle'];
const LAST_B = ['brook', 'hand', 'down', 'water', 'kettle', 'briar', 'hill', 'vein', 'spur', 'foot', 'walker', 'ly', 'wind', 'sby', 'well', 'fingers', 'heart', 'shield', 'bottom', 'whistle', 'mantle', 'field'];
const LOOKS = ['a crooked grin', 'braided hair full of trinkets', 'a scar across one eyebrow', 'far too many rings', 'a patched, well-loved cloak', 'ink-stained fingers', 'a booming laugh', 'mismatched boots', 'a lucky coin always in hand', 'a voice like gravel', 'a nervous squint', 'paint on their cheeks'];
const QUIRKS = ['hums when nervous', 'collects odd-shaped stones', 'names every weapon they own', 'can never resist a bet', 'talks to animals (they rarely answer)', 'keeps a list of everyone who owes them', 'is terrified of geese', 'insists on a proper breakfast', 'writes terrible poetry', 'apologises to doors after kicking them', 'keeps a tiny journal of every meal', 'trusts nobody who does not like soup'];
// Core Rules p. 21 lists these languages
const LANGUAGES = ['Dwarvish', 'Elvish', 'Goblin', 'Infernal', 'Thieves’ Cant', 'Celestial', 'Draconic', 'Primordial', 'Deep Speak'];

export function makeRng(seed = Date.now()) {
  let s = (Math.imul((Number(seed) >>> 0) ^ 0x9e3779b9, 2654435761) >>> 0) || 1;
  const next = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  for (let i = 0; i < 6; i++) next(); // let nearby seeds drift apart
  return next;
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const shuffle = (rng, arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function randomName(rng = Math.random) {
  const first = pick(rng, FIRST_A) + pick(rng, FIRST_B);
  return rng() < 0.75 ? `${first} ${pick(rng, LAST_A)}${pick(rng, LAST_B)}` : first;
}
export const randomLook = (rng = Math.random) => `Has ${pick(rng, LOOKS)} and ${pick(rng, QUIRKS)}.`;

/** Random choices for one level-up, in the shape levelUp() expects. */
export function randomLevelChoices(sh, opts, spells, rng = Math.random) {
  const plan = levelPlan(sh, opts);
  const c = opts.classes[sh.class];
  const keySkills = SKILLS.filter(([, st]) => (sh.keyStats || []).includes(st)).map(([n]) => n);
  const ch = { hp: rng() < 0.5 ? { mode: 'flat' } : { mode: 'roll', value: Math.max(1 + Math.floor(rng() * sides(sh)), 1 + Math.floor(rng() * sides(sh))) },
    skill: rng() < 0.7 && keySkills.length ? pick(rng, keySkills) : pick(rng, SKILLS)[0], stats: [], picks: {}, utility: {}, epicStats: [] };
  for (const n of plan.needs) {
    if (n.kind === 'subclass') {
      const leveled = c.subclasses.filter((s) => !s.story);
      ch.subclass = pick(rng, leveled.length ? leveled : c.subclasses).name;
    }
    if (n.kind === 'stat') {
      // a KEY stat increase goes on the better KEY stat most of the time; otherwise spread it around
      const order = n.n === 1 ? (rng() < 0.75 ? [...n.from].sort((a, b) => sh.stats[b] - sh.stats[a]) : shuffle(rng, n.from)) : shuffle(rng, n.from);
      ch.stats.push(...order.slice(0, n.n));
    }
    if (n.kind === 'pick') {
      if (n.optional && rng() < 0.3) continue;
      ch.picks[n.feature] = shuffle(rng, n.options).slice(0, n.count).map((o) => o.name);
      if (ch.picks[n.feature].includes('Epic Stats')) ch.epicStats = shuffle(rng, STATS).slice(0, 3);
    }
    if (n.kind === 'utility') {
      if (n.wholeSchool) { const s = (sh.schools || []).filter((x) => !(sh.spells || []).some((y) => spells.find((z) => z.name === y.name)?.element === x)); if (s.length) ch.utility[n.feature] = [pick(rng, s)]; continue; }
      const limit = n.count * Math.max(1, n.schools?.length || (n.each ? (sh.schools || []).length : 1));
      const options = utilityOptions(sh, spells, n);
      // one from each school when the feature says so
      const bySchool = {};
      for (const o of shuffle(rng, options)) (bySchool[o.element] = bySchool[o.element] || []).push(o);
      const chosen = [];
      for (const list of Object.values(bySchool)) if (chosen.length < limit) chosen.push(list[0].name);
      for (const o of options) if (chosen.length < limit && !chosen.includes(o.name)) chosen.push(o.name);
      ch.utility[n.feature] = chosen;
    }
  }
  return ch;
}
const sides = (sh) => Number(String(sh.hitDie).replace('d', '')) || 8;

/**
 * A whole random hero. o: { className?, ancestry?, background?, level?: 1-20, seed? }
 * Returns { name, sheet }.
 */
export function randomHero(opts, spells, o = {}) {
  const rng = makeRng(o.seed ?? Math.floor(Math.random() * 2 ** 31));
  const cls = o.className && opts.classes[o.className] ? o.className : pick(rng, Object.keys(opts.classes));
  const anc = o.ancestry || pick(rng, opts.ancestries.map((a) => a.name));
  const bg = o.background ?? pick(rng, opts.backgrounds.map((b) => b.name));
  const arr = pick(rng, Object.keys(STAT_ARRAYS));
  const c = opts.classes[cls];
  const rest = shuffle(rng, STATS.filter((s) => !c.key.includes(s)));
  const keys = rng() < 0.5 ? [...c.key] : [...c.key].reverse();
  let sheet = buildHero(opts, cls, anc, bg, arr, [...keys, ...rest]);
  const level = Math.max(1, Math.min(20, Number(o.level) || 1));
  while (sheet.level < level) sheet = levelUp(sheet, opts, randomLevelChoices(sheet, opts, spells, rng), spells);
  // languages from INT, and a dash of personality
  const extra = shuffle(rng, LANGUAGES).filter((l) => !String(sheet.languages).includes(l)).slice(0, languageCount(sheet) - 1);
  if (extra.length) sheet.languages = ['Common', ...extra].join(', ');
  sheet.notes = randomLook(rng);
  sheet.gold = Math.floor(rng() * 20) + 5;
  return { name: randomName(rng), sheet };
}
