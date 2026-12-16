import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildHero, levelUp, undoLevel, levelPlan, evalFormula, maxManaFor, utilityOptions, FLAT_HP } from '../public/js/hero.js';
import { sanitizeSheet } from '../server/ops.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../content/${f}.json`, import.meta.url), 'utf8'));
const OPTS = read('options');
const SPELLS = read('spells');

test('mana formulas', () => {
  assert.equal(evalFormula('(INT×3)+LVL', { INT: 2, LVL: 4 }), 10);
  assert.equal(evalFormula('WIL+LVL', { WIL: -1, LVL: 2 }), 1);
  assert.equal(evalFormula('(INT×3)+LVL', { INT: -1, LVL: 2 }), -1);
  assert.equal(evalFormula('alert(1)', {}), 0);
});

test('buildHero makes a sensible level 1 hero for every class and ancestry', () => {
  for (const cls of Object.keys(OPTS.classes)) {
    for (const an of OPTS.ancestries) {
      const sh = buildHero(OPTS, cls, an.name, OPTS.backgrounds[0].name, 'Standard');
      const c = OPTS.classes[cls];
      assert.equal(sh.level, 1);
      assert.equal(sh.maxHp, c.startHp, cls);
      assert.equal(sh.hitDie, c.hitDie);
      assert.ok(sh.maxHitDice >= 1);
      assert.deepEqual(sh.keyStats, c.key.slice(0, 2));
      assert.ok(sh.stats[c.key[0]] >= sh.stats[c.key[1]] && sh.stats[c.key[0]] >= 2, `${cls} key stat first`);
      assert.equal(sh.saves[c.adv], 'adv');
      assert.ok(sh.attacks.length >= 1);
      assert.equal(sh.maxMana, 0, 'no mana at level 1');
      assert.deepEqual(sanitizeSheet(sh).stats, sh.stats);
    }
  }
});

function pickAll(sh, plan, k = 0) {
  const ch = { hp: { mode: 'flat' }, skill: 'Arcana', stats: [], picks: {}, utility: {} };
  for (const n of plan.needs) {
    if (n.kind === 'subclass') ch.subclass = n.options[k % n.options.length];
    if (n.kind === 'stat') ch.stats.push(...n.from.slice(0, n.n));
    if (n.kind === 'pick') ch.picks[n.feature] = n.options.slice(0, n.count).map((o) => o.name);
    if (n.kind === 'utility') {
      ch.utility[n.feature] = n.wholeSchool ? [sh.schools[0]] : utilityOptions(sh, SPELLS, n).slice(0, 1).map((s) => s.name);
    }
  }
  return ch;
}

test('a Mage levels 1 → 20 by the book', () => {
  let sh = buildHero(OPTS, 'Mage', 'Elf', '', 'Standard');
  const int0 = sh.stats.INT;
  const hp0 = sh.maxHp;
  const sheets = [sh];
  while (sh.level < 20) {
    const plan = levelPlan(sh, OPTS);
    sh = levelUp(sh, OPTS, pickAll(sh, plan), SPELLS);
    sheets.push(sh);
    assert.equal(sh.maxHitDice, sh.level, 'Hit Dice = level');
    assert.equal(sh.maxMana, maxManaFor(sh, OPTS.classes.Mage));
    if (sh.level >= 2) assert.equal(sh.maxMana, sh.stats.INT * 3 + sh.level);
  }
  assert.equal(sh.maxHp, hp0 + 19 * FLAT_HP.d6, 'flat HP per level');
  assert.equal(sh.subclass, 'Invoker of Control');
  for (const lv of [3, 7, 11, 15]) assert.ok(sh.abilities.some((a) => a.from === 'Invoker of Control' && a.level === lv), `subclass feature at ${lv}`);
  assert.equal(sh.spellTier, 9);
  assert.equal(sh.picks.filter((p) => p.list === 'Spellshaper Abilities').length, 4, '2 + 1 + 1 Spellshaper picks');
  assert.equal(sh.picks.filter((p) => p.list === 'Epic Boons').length, 1);
  // +1 INT at 4, 8, 12, 16 and +1 to "any 2" at 20 (the first two offered: STR, DEX)
  assert.equal(sh.stats.INT, int0 + 4);
  assert.equal(sh.skills.Arcana >= 19, true);
  assert.ok(sh.spells.length >= 3, 'utility spells learned');
  assert.ok(sh.history.length <= 20);
  // the sheet survives the server's checks
  const clean = sanitizeSheet(sh);
  assert.equal(clean.history.length, sh.history.length);
  assert.equal(clean.picks.length, sh.picks.length);
  // undo walks back exactly
  for (let i = sheets.length - 1; i > 0; i--) {
    const back = undoLevel(sheets[i]);
    const want = { ...sheets[i - 1] };
    assert.deepEqual({ ...back, history: undefined }, { ...want, history: undefined }, `undo level ${sheets[i].level}`);
  }
});

test('a Berserker: rolled HP, subclass at 3, Savage Arsenal picks', () => {
  let sh = buildHero(OPTS, 'Berserker', 'Human', '', 'Standard');
  const start = sh.maxHp;
  sh = levelUp(sh, OPTS, { hp: { mode: 'roll', value: 12 }, skill: 'Might' }, SPELLS);
  assert.equal(sh.maxHp, start + 12);
  assert.equal(sh.hp, sh.maxHp);
  assert.equal(sh.subclass, '', 'no subclass picked yet');
  const plan = levelPlan(sh, OPTS);
  assert.ok(plan.needs.some((n) => n.kind === 'subclass'));
  sh = levelUp(sh, OPTS, { hp: { mode: 'roll', value: 99 }, subclass: 'Path of the Red Mist' }, SPELLS);
  assert.equal(sh.maxHp, start + 24, 'a roll cannot beat the die');
  assert.equal(sh.subclass, 'Path of the Red Mist');
  assert.ok(sh.abilities.some((a) => a.name === 'Blood Frenzy'));
  const p4 = levelPlan(sh, OPTS);
  const ars = p4.needs.find((n) => n.kind === 'pick');
  assert.equal(ars.list, 'Savage Arsenal');
  sh = levelUp(sh, OPTS, { picks: { [ars.feature]: ['Rampage'] }, stats: ['STR'] }, SPELLS);
  assert.ok(sh.abilities.some((a) => a.name === 'Rampage' && a.level === 4));
  const p6 = levelPlan(levelUp(sh, OPTS, {}, SPELLS), OPTS);
  assert.ok(!p6.needs.find((n) => n.kind === 'pick').options.some((o) => o.name === 'Rampage'), 'taken picks are not offered again');
  // damage taken after a level stays taken after an undo
  sh.hp -= 5;
  const back = undoLevel(sh);
  assert.equal(back.level, 3);
  assert.equal(back.hp, sh.hp - FLAT_HP.d12);
  assert.ok(!back.abilities.some((a) => a.name === 'Rampage'));
});
