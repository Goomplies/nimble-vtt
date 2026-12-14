// Class resources (Fury Dice, Combat Dice, Judgment Dice, …) and ability use limits.
// Shared by the server (authoritative) and the browser (sheet UI). Pure functions only.
// Numbers come from the class PDFs in source/classes/ (see content/options.json).

const byLevel = (lvl, table) => { let v = table[0][1]; for (const [l, x] of table) if (lvl >= l) v = x; return v; };

/**
 * Resource kinds:
 *  pool    – rolled dice kept aside (array of values), e.g. Fury Dice
 *  counter – a number with an optional max, e.g. Combat Dice, Inspiration
 *  roll    – nothing stored, a button that rolls dice, e.g. Sneak Attack
 *  quarry  – a marked token id
 * refresh: when the counter fills back to max: 'safe' (Safe Rest), 'initiative' (when initiative is rolled)
 * clear:   when it empties: 'combatEnd', 'damage' (taking damage)
 */
const DEFS = {
  Berserker: (lvl, v) => [{
    id: 'fury', label: 'Fury Dice', kind: 'pool', max: Math.max(1, v.KEY),
    die: byLevel(lvl, [[1, 4], [6, 6], [9, 8], [13, 10], [17, 12]]), per: lvl >= 5 ? 2 : 1, min: lvl >= 20 ? 5 : 1,
    clear: ['combatEnd'], addTo: 'STR', freeAtTurnStart: lvl >= 2,
    help: 'Rage (1/turn, 1 action): roll Fury Dice and set them aside. Their total is added to every STR attack. Spend them to cut damage by STR+DEX each (That all you got?!) or to move DEX spaces each (Bloodlust). Lost when your Rage ends.',
    actions: [{ op: 'roll', label: 'Rage!' }, { op: 'spend', label: 'Spend 1' }, { op: 'clear', label: 'End Rage' }],
  }],
  Commander: (lvl, v) => (lvl < 2 ? [] : [{
    id: 'combat', label: 'Combat Dice', kind: 'counter', max: Math.max(1, v.STR), die: byLevel(lvl, [[1, 6], [5, 8], [9, 10], [13, 12], [17, 20]]),
    refresh: ['initiative'], clear: ['combatEnd'],
    help: 'You gain STR Combat Dice when you roll Initiative (+1 max for each “Fit for Any Battlefield” you spent on it: raise the max with +). Lost when combat ends.',
    actions: [{ op: 'rollSpend', label: 'Roll a die' }, { op: 'gain', label: '+1' }],
  }]),
  Hunter: (lvl) => [
    { id: 'quarry', label: 'Quarry', kind: 'quarry', help: 'Hunter’s Mark (1 action): attacks against your Quarry gain advantage OR +LVL damage. Select a token on the map, then press Mark.', actions: [{ op: 'mark', label: 'Mark selected' }, { op: 'clear', label: 'Clear' }] },
    ...(lvl < 2 ? [] : [{ id: 'toth', label: 'Thrill of the Hunt', kind: 'counter', max: 0, clear: ['combatEnd'], help: 'Gain a charge when you hit your Quarry in melee, crit it at range, or it dies. Lost when the encounter ends.', actions: [{ op: 'gain', label: '+1' }, { op: 'spend', label: 'Spend 1' }] }]),
  ],
  Oathsworn: (lvl) => [
    { id: 'judgment', label: 'Judgment Dice', kind: 'pool', max: lvl >= 14 ? 3 : 2, per: lvl >= 14 ? 3 : 2,
      die: byLevel(lvl, [[1, 6], [3, 8], [5, 10], [8, 12], [10, 20]]), clear: ['combatEnd'], expendOn: 'attack',
      help: 'When an enemy attacks you and you have none, roll Judgment Dice. They are added to your next Reach attack as radiant damage (lost on a miss).',
      actions: [{ op: 'roll', label: 'Roll Judgment' }, { op: 'clear', label: 'Clear' }] },
    { id: 'lay', label: 'Lay on Hands', kind: 'counter', max: 5 * lvl, refresh: ['safe'], help: 'A pool of healing (5×LVL), refilled by a Safe Rest. Select a token and spend any amount to heal it.', actions: [{ op: 'heal', label: 'Heal selected…' }] },
  ],
  Shadowmancer: (lvl, v) => (lvl < 2 ? [] : [{
    id: 'pilfer', label: 'Pilfered Power', kind: 'counter', max: Math.max(0, v.DEX), refresh: ['safe'], overdraw: true,
    help: 'You can steal power from your Patron to cast tiered spells DEX times per Safe Rest. Past that, your Patron damages you for half your max HP.',
    actions: [{ op: 'spend', label: 'Pilfer' }],
  }]),
  Songweaver: (lvl, v) => [{
    id: 'inspire', label: 'Inspiration', kind: 'counter', max: Math.max(0, 2 * v.WIL), refresh: ['safe'], regainOnInitiative: lvl >= 3 ? 2 : 0,
    help: '(2×WIL times per Safe Rest) Free reaction: an ally rerolls any single die or adds 1 to it. From level 3 you regain 2 uses when you roll Initiative.',
    actions: [{ op: 'spend', label: 'Inspire' }],
  }],
  Stormshifter: (lvl, v) => [{
    id: 'dire', label: 'Direbeast Form', kind: 'counter', max: Math.max(0, v.DEX), refresh: ['initiative', 'safe'],
    help: 'You can Beastshift into a Direbeast form DEX times per encounter (up to 1 minute).', actions: [{ op: 'spend', label: 'Shift' }],
  }],
  'The Cheat': (lvl) => [{
    id: 'sneak', label: 'Sneak Attack', kind: 'roll',
    formula: byLevel(lvl, [[1, '1d6'], [3, '1d8'], [7, '2d8'], [9, '2d10'], [11, '2d12'], [15, '2d20'], [17, '3d20']]),
    help: '(1/turn) When you crit, deal extra damage.', actions: [{ op: 'roll', label: 'Roll' }],
  }],
  Zephyr: (lvl, v) => [
    { id: 'momentum', label: 'Momentum', kind: 'counter', max: 0, clear: ['damage', 'combatEnd'], gainOnInitiative: lvl >= 14 ? 10 : 0, mult: lvl >= 12 ? 2 : 1,
      help: `Gain 1 for every space you move. Spend 1 to add ${lvl >= 12 ? 2 : 1} damage to a melee attack. All lost when you take damage or combat ends.`,
      actions: [{ op: 'gain', label: '+1' }, { op: 'gain5', label: '+5' }, { op: 'spend', label: 'Spend 1' }] },
    ...(lvl < 2 ? [] : [{ id: 'burst', label: 'Bursts of Speed', kind: 'counter', max: Math.max(0, v.DEX) + (lvl >= 20 ? 1 : 0), refresh: ['initiative'], clear: ['combatEnd'], help: 'Gain DEX Bursts of Speed when you roll Initiative. Spend 1 for a maneuver.', actions: [{ op: 'spend', label: 'Spend 1' }] }]),
  ],
};

/** The resources a hero has right now (depends on class, level and stats). vars: {STR,DEX,INT,WIL,KEY,LVL} */
export function classResources(sheet, vars) {
  const fn = DEFS[sheet?.class];
  if (!fn) return [];
  const lvl = Math.max(1, Number(sheet.level) || 1);
  return fn(lvl, vars).map((r) => ({ ...r, max: r.max != null ? r.max + Number(sheet.res?.[`${r.id}:bonus`] || 0) : r.max }));
}

export function resValue(sheet, r) {
  const v = sheet.res?.[r.id];
  if (r.kind === 'pool') return Array.isArray(v) ? v : [];
  if (r.kind === 'counter') return Number(v) || 0;
  return v ?? null;
}

/** Parse a use limit from the start of an ability's text: "(1/turn)", "(2×WIL times/Safe Rest)", "(1/encounter)". */
export function usageLimit(text, vars = {}) {
  const m = String(text || '').match(/^\s*\((\d+|\d*\s*[×x]\s*(?:STR|DEX|INT|WIL|KEY|LVL)|STR|DEX|INT|WIL|KEY|LVL)\s*(?:times?\s*)?\/\s*(turn|round|encounter|Safe Rest|day)\)/i);
  if (!m) return null;
  let n = m[1].replace(/\s/g, '');
  const mm = n.match(/^(\d*)[×x]?(STR|DEX|INT|WIL|KEY|LVL)$/);
  if (mm) n = (Number(mm[1] || 1)) * Number(vars[mm[2]] ?? 0);
  const per = m[2].toLowerCase().replace('safe rest', 'safe');
  return { max: Math.max(0, Number(n)), per };
}
