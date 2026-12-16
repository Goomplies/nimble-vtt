import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomHero, makeRng, randomName } from '../public/js/random.js';
import { sanitizeSheet } from '../server/ops.js';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../content/${f}.json`, import.meta.url), 'utf8'));
const OPTS = read('options');
const SPELLS = read('spells');

test('random heroes of every class reach the level asked for', () => {
  let seed = 1;
  for (const className of Object.keys(OPTS.classes)) {
    for (const level of [1, 3, 8, 20]) {
      const { name, sheet } = randomHero(OPTS, SPELLS, { className, level, seed: seed++ });
      assert.ok(name.length > 2, 'has a name');
      assert.equal(sheet.class, className);
      assert.equal(sheet.level, level);
      assert.ok(sheet.maxHitDice >= level, 'at least one Hit Die per level');
      assert.ok(sheet.maxHp > 0);
      if (level >= 3) assert.ok(sheet.subclass, `${className} has a subclass at ${level}`);
      assert.deepEqual(sanitizeSheet(sheet).stats, sheet.stats, 'passes the server checks');
    }
  }
});

test('the same seed gives the same hero; names vary', () => {
  const a = randomHero(OPTS, SPELLS, { seed: 42, level: 5 });
  const b = randomHero(OPTS, SPELLS, { seed: 42, level: 5 });
  const noTime = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'at' ? undefined : v)));
  assert.deepEqual(noTime(a), noTime(b));
  const names = new Set(Array.from({ length: 40 }, (_, i) => randomName(makeRng(i + 1))));
  assert.ok(names.size >= 35, `names vary (${names.size}/40)`);
});
