import test from 'node:test';
import assert from 'node:assert/strict';
import { newCampaign, applyOp } from '../server/ops.js';
import { templateCells, tokensInCells } from '../public/js/geometry.js';
import { monsterSaves, setRng } from '../public/js/nimble.js';

const GM = { isGM: true, playerId: null, content: { spells: [], monsters: [] }, events: [] };

test('monster save notation', () => {
  assert.deepEqual(monsterSaves('STR++, WIL–'), { STR: 2, DEX: 0, INT: 0, WIL: -1 });
  assert.deepEqual(monsterSaves('ALL+'), { STR: 1, DEX: 1, INT: 1, WIL: 1 });
  assert.deepEqual(monsterSaves(''), { STR: 0, DEX: 0, INT: 0, WIL: 0 });
});

test('a burst catches the tokens inside it', () => {
  const s = { cols: 20, rows: 20, tokens: {
    a: { id: 'a', x: 5, y: 5, size: 1 }, b: { id: 'b', x: 7, y: 5, size: 1 }, far: { id: 'far', x: 15, y: 15, size: 1 },
  } };
  const tpl = { type: 'burst', size: 2, ox: 5.5, oy: 5.5, tx: 6, ty: 5.5, casterSize: 1 };
  const ids = tokensInCells(s, templateCells(tpl, s).hit).map((t) => t.id);
  assert.deepEqual(ids.sort(), ['b'], 'the caster square itself is not hit, the far token is outside');
});

test('saves.roll: heroes add their stat, monsters use [sv] advantage, results go to chat', () => {
  const c = newCampaign('t', 'k', 'T');
  const hero = applyOp(c, 'actor.create', { type: 'hero', name: 'Ada', sheet: { stats: { STR: 0, DEX: 3, INT: 0, WIL: 0 }, saves: { DEX: 'adv' } } }, GM);
  const mon = applyOp(c, 'actor.create', { type: 'monster', name: 'Brute', stat: { saves: 'DEX+', hp: '30' } }, GM);
  const th = applyOp(c, 'token.create', { actorId: hero, x: 2, y: 2 }, GM);
  const tm = applyOp(c, 'token.create', { actorId: mon, x: 4, y: 2 }, GM);
  let i = 0;
  const seq = [10, 4, 3, 12];
  setRng(() => (seq[i++ % seq.length] - 1) / 20 + 1e-9);
  const res = applyOp(c, 'saves.roll', { ids: [th, tm], stat: 'DEX', dc: 13, label: 'Fireball' }, GM);
  setRng(Math.random);
  const ada = res.find((r) => r.tokenId === th), brute = res.find((r) => r.tokenId === tm);
  assert.equal(ada.adv, 1); assert.equal(ada.total, 13); assert.equal(ada.success, true, 'kept 10 of [10,4], +3 DEX = 13 vs DC 13');
  assert.equal(brute.adv, 1); assert.equal(brute.total, 12); assert.equal(brute.success, false, 'kept 12 of [3,12] vs DC 13');
  const msg = c.chat.at(-1);
  assert.equal(msg.type, 'saves');
  assert.equal(msg.results.length, 2);
  assert.ok(!('tokenId' in msg.results[0]), 'chat does not carry token ids');
});

test('saves.roll is GM only', () => {
  const c = newCampaign('t', 'k', 'T');
  assert.throws(() => applyOp(c, 'saves.roll', { ids: [], stat: 'DEX', dc: 10 }, { isGM: false, playerId: 'p', content: GM.content, events: [] }));
});

test('hero sheet keeps shield, Defense bonus and spell tier', () => {
  const c = newCampaign('t2', 'k', 'T');
  const id = applyOp(c, 'actor.create', { type: 'hero', name: 'Bo', sheet: { shield: 'Medium shield', defenseBonus: 1, spellTier: 2, junk: 'x' } }, GM);
  applyOp(c, 'actor.update', { id, patch: { sheet: { spellTier: 3 } } }, GM);
  const sh = c.actors[id].sheet;
  assert.equal(sh.shield, 'Medium shield');
  assert.equal(sh.defenseBonus, 1);
  assert.equal(sh.spellTier, 3);
  assert.equal(sh.junk, undefined);
});
