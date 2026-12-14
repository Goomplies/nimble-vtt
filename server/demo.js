// A ready-to-play demo table: a small goblin warren, two heroes, and a saved encounter.
import { makeScene, monsterActor, spawnToken } from './ops.js';
import { uid } from './store.js';
import { newHeroSheet } from '../public/js/nimble.js';
import { key } from '../public/js/los.js';

export function paintRoom(s, x, y, w, h) {
  for (let i = x - 1; i <= x + w; i++) for (let j = y - 1; j <= y + h; j++) {
    const inside = i >= x && i < x + w && j >= y && j < y + h;
    const k = key(i, j);
    if (inside) s.tiles[k] = 'floor';
    else if (!s.tiles[k]) s.tiles[k] = 'wall';
  }
}
export function paintCorridor(s, x1, y1, x2, y2) {
  const cells = [];
  for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) cells.push([x, y1]);
  for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) cells.push([x2, y]);
  for (const [x, y] of cells) {
    s.tiles[key(x, y)] = 'floor';
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const k = key(x + dx, y + dy);
      if (!s.tiles[k]) s.tiles[k] = 'wall';
    }
  }
}

export function seedDemo(c, content) {
  c.name = c.name === 'New Campaign' ? 'Demo: Goblins of the Crag' : c.name;
  const s = makeScene('Goblin Warren', 40, 26);
  c.scenes = { [s.id]: s };
  c.activeSceneId = s.id;

  paintRoom(s, 2, 9, 7, 7);        // entrance cave (heroes)
  paintCorridor(s, 9, 12, 16, 12); // tunnel east
  paintRoom(s, 17, 8, 9, 9);       // slop hall (goblins)
  paintCorridor(s, 21, 17, 21, 21);
  paintRoom(s, 16, 22, 11, 3);     // lower gallery
  paintCorridor(s, 26, 12, 31, 12);
  paintRoom(s, 32, 6, 6, 12);      // boss den
  s.tiles[key(16, 12)] = 'door';    // door into the slop hall
  s.tiles[key(31, 12)] = 'door';    // door into the boss den
  s.tiles[key(21, 17)] = 'door';
  for (const [x, y] of [[19, 10], [20, 10], [19, 11], [24, 14], [24, 15]]) s.tiles[key(x, y)] = 'difficult';
  s.notes = 'Slop hall: 2 goblins/hero + a Ratrider. The Taskmaster waits in the den.';

  const hero = (name, cls, stats, extra) => {
    const sheet = { ...newHeroSheet(), class: cls, ...extra, stats };
    const a = { id: uid(8), type: 'hero', name, img: '', owner: null, conditions: [], sheet };
    c.actors[a.id] = a;
    return a;
  };
  const cls = content.options?.classes || {};
  const ber = cls.Berserker || {};
  const mage = cls.Mage || {};
  const ragnar = hero('Ragnar', 'Berserker', { STR: 3, DEX: 1, INT: -1, WIL: -1 }, {
    ancestry: 'Human', background: 'Fearless', keyStats: ber.key || ['STR', 'DEX'], saves: { STR: 'adv', DEX: '', INT: 'dis', WIL: '' },
    hp: 20, maxHp: 20, hitDie: ber.hitDie || 'd12', defense: 1, initiativeBonus: '2',
    attacks: [{ name: 'Battleaxe', formula: '1d10+STR', notes: '2-handed' }],
    abilities: (ber.levels?.['1'] || []).map((f) => ({ name: f.name, text: f.text })),
    inventory: [{ name: 'Battleaxe', slots: 2 }, { name: 'Rations (meat)', slots: 1 }, { name: 'Rope (50 ft.)', slots: 1 }],
  });
  const book = hero('Book', 'Mage', { STR: -1, DEX: 1, INT: 3, WIL: 1 }, {
    ancestry: 'Elf', background: 'Academy Dropout', keyStats: mage.key || ['INT', 'WIL'], saves: { STR: 'dis', DEX: '', INT: 'adv', WIL: '' },
    hp: 10, maxHp: 10, level: 2, hitDie: mage.hitDie || 'd6', hitDice: 2, maxHitDice: 2, mana: 8, maxMana: 8, defense: 3, speed: 7,
    schools: ['Fire', 'Ice', 'Lightning'],
    spells: (content.spells || []).filter((sp) => ['Fire', 'Ice', 'Lightning'].includes(sp.school) && sp.tier <= 1).map((sp) => sp.id),
    attacks: [{ name: 'Staff', formula: '1d8+STR', notes: '' }],
    abilities: (mage.levels?.['1'] || []).map((f) => ({ name: f.name, text: f.text })),
  });
  spawnToken(c, s, ragnar, 4, 11);
  spawnToken(c, s, book, 4, 13);

  const find = (id) => (content.monsters || []).find((m) => m.id === id);
  const gob = find('goblin'), rat = find('goblin-ratrider'), boss = find('goblin-taskmaster');
  if (gob) { const a = monsterActor(c, gob); for (const [x, y, i] of [[20, 11, 1], [22, 13, 2], [23, 10, 3], [19, 14, 4]]) spawnToken(c, s, a, x, y).name = `Goblin ${i}`; }
  if (rat) spawnToken(c, s, monsterActor(c, rat), 22, 9);
  if (boss) spawnToken(c, s, monsterActor(c, boss), 34, 11, { hidden: true });

  c.encounters.push({ id: uid(6), name: 'Goblin reinforcements', notes: 'Arrive from the lower gallery on round 3.', monsters: [{ id: 'goblin', count: 3 }, { id: 'goblin-minion', count: 4 }] });
  c.bestiary.push({
    id: 'c-greenthumb', custom: true, name: 'Greenthumb (custom)', level: '3', size: 'small', hp: '41', armor: '', speed: '6', saves: '', minion: false,
    abilities: [{ name: 'Botanical Wizard', text: 'Make-believe custom monster: edit me in the Bestiary tab.' }, { name: 'Thorn Bolt', text: '(Range 8) 2d6+4.' }], notes: '',
  });
  c.notes = 'Session 1 — The heroes were hired to clear the goblin warren. Reward: 20 gp each.';
}
