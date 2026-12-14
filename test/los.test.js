import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleFrom, key } from '../public/js/los.js';

function room() {
  // two rooms separated by a wall column at x=5 with a door at (5,2)
  const s = { cols: 11, rows: 5, tiles: {}, walls: [] };
  for (let x = 0; x < 11; x++) for (let y = 0; y < 5; y++) s.tiles[key(x, y)] = 'floor';
  for (let y = 0; y < 5; y++) s.tiles[key(5, y)] = 'wall';
  s.tiles[key(5, 2)] = 'door';
  return s;
}

test('closed door blocks sight; open door lets it through', () => {
  const s = room();
  let v = visibleFrom(s, { x: 1, y: 2, size: 1, sight: 20 });
  assert.ok(v.has(key(4, 2)));
  assert.ok(v.has(key(5, 2)), 'the door itself is visible');
  assert.ok(!v.has(key(8, 2)), 'cannot see past a closed door');
  s.tiles[key(5, 2)] = 'door-open';
  v = visibleFrom(s, { x: 1, y: 2, size: 1, sight: 20 });
  assert.ok(v.has(key(8, 2)));
});

test('wall segments block sight', () => {
  const s = { cols: 10, rows: 10, tiles: {}, walls: [{ x1: 5, y1: 0, x2: 5, y2: 10 }] };
  const v = visibleFrom(s, { x: 1, y: 5, size: 1, sight: 20 });
  assert.ok(v.has(key(4, 5)));
  assert.ok(!v.has(key(7, 5)));
});

test('sight radius limits vision', () => {
  const s = { cols: 30, rows: 3, tiles: {}, walls: [] };
  const v = visibleFrom(s, { x: 0, y: 1, size: 1, sight: 5 });
  assert.ok(v.has(key(5, 1)));
  assert.ok(!v.has(key(9, 1)));
});
