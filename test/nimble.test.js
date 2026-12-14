import test from 'node:test';
import assert from 'node:assert/strict';
import { rollAttack, rollCheck, setRng, actionsFromInitiative, resolveFormula, parseFormula, applyArmor, encounterRating, levelValue } from '../public/js/nimble.js';

// deterministic dice: feed a queue of die faces
function faces(sides, ...vals) { const q = [...vals]; setRng(() => (q.shift() - 1) / sides + 1e-9); }

test('initiative: 1 digit = 1 action, 2 digits = 2, 20+ or nat 20 = 3', () => {
  assert.equal(actionsFromInitiative(5, 3), 1);
  assert.equal(actionsFromInitiative(9, 7), 1);
  assert.equal(actionsFromInitiative(10, 8), 2);
  assert.equal(actionsFromInitiative(14, 12), 2);
  assert.equal(actionsFromInitiative(20, 18), 3);
  assert.equal(actionsFromInitiative(15, 20), 3);
  assert.equal(actionsFromInitiative(-1, 1), 1);
});

test('attack: primary die 1 misses', () => {
  faces(6, 1, 6);
  const r = rollAttack('2d6+3');
  assert.equal(r.miss, true);
  assert.equal(r.total, 0);
});

test('attack: max on primary die crits and explodes', () => {
  faces(8, 8, 8, 3);
  const r = rollAttack('1d8+2');
  assert.equal(r.crit, true);
  assert.equal(r.total, 8 + 8 + 3 + 2);
});

test('attack: only the leftmost die decides crit', () => {
  faces(6, 3, 6);
  const r = rollAttack('2d6');
  assert.equal(r.crit, false);
  assert.equal(r.total, 9);
});

test('advantage drops the lowest; disadvantage the highest (ties left to right)', () => {
  faces(6, 2, 5);           // 1d6 with advantage: roll 2, keep 5
  assert.equal(rollAttack('1d6', { adv: 1 }).total, 5);
  faces(6, 6, 2, 6, 4, 4);  // 2d6 dis 2 → 5 dice, drop the 2 highest (the 6s)
  const r = rollAttack('2d6', { adv: -2 });
  assert.equal(r.total, 6); // kept [2, 4]
});

test('minions cannot crit', () => {
  faces(6, 6);
  const r = rollAttack('1d6', { minion: true });
  assert.equal(r.crit, false);
  assert.equal(r.total, 6);
});

test('d66 reads tens and ones, never misses', () => {
  faces(6, 1, 4);
  const r = rollAttack('d66');
  assert.equal(r.total, 14);
  assert.equal(r.miss, false);
});

test('check: natural 1 fails, natural 20 succeeds', () => {
  faces(20, 1);
  assert.equal(rollCheck(15, { dc: 10 }).success, false);
  faces(20, 20);
  assert.equal(rollCheck(-5, { dc: 30 }).success, true);
  faces(20, 12);
  assert.equal(rollCheck(2, { dc: 14 }).success, true);
});

test('formula: stat words and "KEY d20" dice counts', () => {
  assert.equal(resolveFormula('1d8+STR', { STR: 3 }), '1d8+3');
  assert.equal(resolveFormula('KEY d20', { KEY: 4 }), '4d20');
  assert.equal(resolveFormula('1d6-STR', { STR: -1 }), '1d6+1');
  assert.throws(() => parseFormula('banana'));
});

test('monster armor: M −10, H −20, ignored on crit', () => {
  assert.equal(applyArmor(25, 'M', false), 15);
  assert.equal(applyArmor(25, 'H', false), 5);
  assert.equal(applyArmor(25, 'H', true), 25);
  assert.equal(applyArmor(5, 'H', false), 0);
});

test('encounter budget', () => {
  assert.equal(levelValue('1/2'), 0.5);
  assert.equal(encounterRating(6, 6).label, 'Standard');
  assert.equal(encounterRating(6, 9).label, 'Very Deadly');
  assert.equal(encounterRating(6, 3).label, 'Easy');
});
