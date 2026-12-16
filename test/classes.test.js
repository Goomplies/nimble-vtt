import test from 'node:test';
import assert from 'node:assert/strict';
import { classResources, usageLimit } from '../public/js/classes.js';
import { newCampaign, applyOp } from '../server/ops.js';

const V = (o = {}) => ({ STR: 0, DEX: 0, INT: 0, WIL: 0, KEY: 0, LVL: 1, ...o });
const get = (cls, level, vars, id) => classResources({ class: cls, level }, V(vars)).find((r) => r.id === id);

test('Fury Die grows with level; 2 dice per Rage from level 5', () => {
  assert.equal(get('Berserker', 1, { KEY: 3 }, 'fury').die, 4);
  assert.equal(get('Berserker', 6, { KEY: 3 }, 'fury').die, 6);
  assert.equal(get('Berserker', 9, { KEY: 3 }, 'fury').die, 8);
  assert.equal(get('Berserker', 13, { KEY: 3 }, 'fury').die, 10);
  assert.equal(get('Berserker', 17, { KEY: 3 }, 'fury').die, 12);
  assert.equal(get('Berserker', 4, { KEY: 3 }, 'fury').per, 1);
  assert.equal(get('Berserker', 5, { KEY: 3 }, 'fury').per, 2);
  assert.equal(get('Berserker', 1, { KEY: 3 }, 'fury').max, 3, 'max Fury Dice = KEY');
});

test('Sneak Attack dice by level', () => {
  const f = (l) => get('The Cheat', l, {}, 'sneak').formula;
  assert.deepEqual([1, 3, 7, 9, 11, 15, 17].map(f), ['1d6', '1d8', '2d8', '2d10', '2d12', '2d20', '3d20']);
});

test('resources that depend on level appear only when earned', () => {
  assert.equal(get('Commander', 1, { STR: 3 }, 'combat'), undefined);
  assert.equal(get('Commander', 2, { STR: 3 }, 'combat').max, 3);
  assert.equal(get('Oathsworn', 14, {}, 'judgment').max, 3);
  assert.equal(get('Oathsworn', 4, {}, 'lay').max, 20, 'Lay on Hands = 5×LVL');
  assert.deepEqual(classResources({ class: 'Mage', level: 5 }, V()), []);
});

test('use limits are read from ability text', () => {
  assert.deepEqual(usageLimit('(1/turn) Do a thing'), { max: 1, per: 'turn' });
  assert.deepEqual(usageLimit('(1/encounter) Big move'), { max: 1, per: 'encounter' });
  assert.deepEqual(usageLimit('(2×WIL times/Safe Rest) Sing', { WIL: 3 }), { max: 6, per: 'safe' });
  assert.deepEqual(usageLimit('(DEX/Safe Rest) Hide', { DEX: 2 }), { max: 2, per: 'safe' });
  assert.equal(usageLimit('No limit here (1/turn)'), null);
});

// ---- server rules: refresh on initiative / Safe Rest, clear on damage / combat end
const GM = { isGM: true, playerId: null, content: { spells: [], monsters: [] }, events: [] };
function table(cls, level, stats) {
  const c = newCampaign('t', 'k', 'Test');
  const id = applyOp(c, 'actor.create', { type: 'hero', name: 'Hero', sheet: { class: cls, level, stats: { STR: 0, DEX: 0, INT: 0, WIL: 0, ...stats }, keyStats: Object.keys(stats) } }, GM);
  const tok = applyOp(c, 'token.create', { actorId: id, x: 2, y: 2 }, GM);
  return { c, a: c.actors[id], tok };
}

test('Commander gets Combat Dice on initiative and loses them when combat ends', () => {
  const { c, a } = table('Commander', 3, { STR: 3 });
  applyOp(c, 'combat.start', {}, GM);
  assert.equal(a.sheet.res.combat, 3);
  applyOp(c, 'combat.end', {}, GM);
  assert.equal(a.sheet.res.combat, 0);
});

test('Safe Rest refills Inspiration and Lay on Hands', () => {
  const s = table('Songweaver', 1, { WIL: 2 });
  s.a.sheet.res = { inspire: 0 };
  applyOp(s.c, 'rest.safe', {}, GM);
  assert.equal(s.a.sheet.res.inspire, 4);
  const o = table('Oathsworn', 2, { STR: 2 });
  o.a.sheet.res = { lay: 1 };
  applyOp(o.c, 'rest.safe', {}, GM);
  assert.equal(o.a.sheet.res.lay, 10);
});

test('Zephyr loses all Momentum when taking damage', () => {
  const { c, a, tok } = table('Zephyr', 3, { DEX: 2 });
  a.sheet.res = { momentum: 7 };
  a.sheet.hp = a.sheet.maxHp = 20;
  applyOp(c, 'token.damage', { ids: [tok], amount: 2 }, GM);
  assert.equal(a.sheet.res.momentum, 0);
});

test('Rage rolls Fury Dice into the pool, never more than KEY', () => {
  const { c, a } = table('Berserker', 5, { STR: 2 });
  const ctx = { ...GM };
  applyOp(c, 'resource.use', { actorId: a.id, resId: 'fury', op: 'roll' }, ctx);
  assert.equal(a.sheet.res.fury.length, 2, 'level 5 rolls 2 dice');
  applyOp(c, 'resource.use', { actorId: a.id, resId: 'fury', op: 'roll' }, ctx);
  assert.equal(a.sheet.res.fury.length, 2, 'capped at KEY = 2');
  assert.ok(a.sheet.res.fury.every((v) => v >= 1 && v <= 4));
});

import fs from 'node:fs';
const OPTIONS = JSON.parse(fs.readFileSync(new URL('../content/options.json', import.meta.url), 'utf8'));

test('every class has subclasses with level 3 features, and every "Choose" has a list', () => {
  const classes = Object.values(OPTIONS.classes);
  assert.equal(classes.length, 11);
  for (const c of classes) {
    assert.ok(c.subclasses.length >= 2, `${c.name} subclasses`);
    const leveled = c.subclasses.filter((s) => !s.story);
    for (const s of leveled) {
      for (const lv of ['3', '7', '11', '15']) assert.ok(s.levels[lv]?.length, `${c.name} / ${s.name} level ${lv}`);
    }
    for (const [lv, feats] of Object.entries(c.levels)) {
      for (const f of feats) {
        if (f.pick) {
          const list = f.pick.list === 'Epic Boons' ? OPTIONS.epicBoons : c.choices[f.pick.list]?.items;
          assert.ok(list?.length, `${c.name} L${lv} ${f.name}: list ${f.pick.list}`);
        }
        if (/^Choose\b/.test(f.text)) assert.ok(f.pick || f.subclass || f.utility, `${c.name} L${lv} ${f.name} has a hint`);
      }
    }
    assert.ok(Object.values(c.levels).flat().some((f) => f.subclass), `${c.name} subclass level`);
    assert.equal(Object.values(c.levels).flat().filter((f) => f.statUp).length, 9, `${c.name} stat increases`);
  }
  assert.equal(OPTIONS.epicBoons.length, 12);
});
