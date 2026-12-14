// Hero sheet, character creation wizard, and the spell list.
import { h, toast, modal, field, linkify, debounce } from './ui.js';
import { STATS, SKILLS, STAT_ARRAYS, heroDerived, newHeroSheet, resolveFormula } from './nimble.js';
import { classResources, resValue, usageLimit } from './classes.js';
import { pickPhoto } from './photo.js';
import { exportHero, importHero } from './herofile.js';
import { initials } from './ui.js';

const SCHOOLS = ['Fire', 'Ice', 'Lightning', 'Wind', 'Radiant', 'Necrotic'];
// Core Rules pg. 33 (armor & shields)
export const ARMOR = {
  '': { label: 'Unarmored (DEX)', base: 0 },
  "Adventurer's Garb": { base: 2 }, 'Minor Enchantment': { base: 3 }, 'Major Enchantment': { base: 4 }, 'Epic Enchantment': { base: 5 },
  'Cheap Hides': { base: 3 }, 'Ox Hide': { base: 4 }, 'Hard Leather': { base: 5 }, Wyrmhide: { base: 6 },
  'Rusty Mail': { base: 6, maxDex: 2 }, 'Chain Shirt': { base: 9, maxDex: 2 }, 'Scale Mail': { base: 12, maxDex: 2 }, Dragonscale: { base: 15, maxDex: 2 },
  'Rusty Plate': { base: 10, noDex: true }, 'Half Plate': { base: 14, noDex: true }, 'Full Plate': { base: 18, noDex: true }, 'Adamantine Plate': { base: 22, noDex: true },
};
export const SHIELDS = { '': 0, 'Wooden Buckler': 2, 'Iron Shield': 4, 'Tower Shield': 6, 'Dragon Shield': 8 };
export function armorDefense(sh) {
  const dex = sh.stats?.DEX ?? 0;
  const a = ARMOR[sh.armor || ''] || ARMOR[''];
  let d = a.noDex ? a.base : a.base + (a.maxDex != null ? Math.min(dex, a.maxDex) : dex);
  d += SHIELDS[sh.shield || ''] || 0;
  return d;
}

function myHeroes(app) {
  const all = Object.values(app.state.actors).filter((a) => a.type === 'hero');
  return app.isGM() ? all : all.filter((a) => a.owner === app.state.you.playerId);
}
export function currentHero(app) {
  const mine = myHeroes(app);
  let a = app.state.actors[app.heroId];
  if (!a || a.type !== 'hero') a = mine[0];
  if (a) { app.heroId = a.id; localStorage.setItem(`nimble:hero:${app.cid}`, a.id); }
  return a || null;
}
const canEdit = (app, a) => app.isGM() || a.owner === app.state.you.playerId;
const heroVars = (sh) => { const d = heroDerived(sh); return { ...sh.stats, KEY: d.KEY, LVL: d.LVL }; };
const isRanged = (w) => /\b(range|bow|crossbow|sling|thrown?|javelin|dart)\b/i.test(`${w.name} ${w.notes || ''}`);

/** Roll a hero's weapon, adding class extras the player has queued (Quarry, Judgment, Momentum). */
export function heroAttack(app, a, w) {
  if (!a) { app.roll({ kind: 'attack', formula: w.formula, label: w.name }); return; }
  const p = pendingFor(app, a);
  const data = { kind: 'attack', formula: w.formula, label: w.name, actorId: a.id };
  if (p.quarry) data.quarry = true;
  if (p.momentum) data.momentum = p.momentum;
  const judg = resValue(a.sheet, { id: 'judgment', kind: 'pool' });
  if (judg.length && !isRanged(w) && p.judgment !== false) data.judgment = true;
  app.pending[a.id] = {};
  app.roll(data);
}
function pendingFor(app, a) { app.pending = app.pending || {}; return app.pending[a.id] || (app.pending[a.id] = {}); }
const pin = (app, a, slot) => h('button', { class: 'icon pin', title: 'Pin to hotbar', onclick: (e) => { e.stopPropagation(); e.preventDefault(); app.pin(slot, a); } }, '☆');

function heroPicker(app, el, a) {
  const mine = myHeroes(app);
  const all = Object.values(app.state.actors).filter((x) => x.type === 'hero');
  const row = h('div', { class: 'row picker' });
  if (mine.length > 1 || (a && !mine.includes(a))) {
    row.append(h('select', { onchange: (e) => { app.heroId = e.target.value; app.rerender(); } },
      ...all.filter((x) => app.isGM() || mine.includes(x) || x.id === a?.id).map((x) => h('option', { value: x.id, selected: x.id === a?.id }, x.name))));
  }
  row.append(h('button', { onclick: () => newHeroWizard(app) }, '+ New hero'),
    h('button', { title: 'Load a hero saved from any Nimble VTT table', onclick: () => importHero(app).then((id) => id && app.rerender()) }, '⤒ Import'));
  if (a && canEdit(app, a)) row.append(h('button', { title: 'Save this hero to a file you can load on another table', onclick: () => exportHero(app, a) }, '⤓ Export'));
  if (!app.isGM()) {
    const unclaimed = all.filter((x) => !x.owner || !app.state.players.some((p) => p.id === x.owner));
    if (unclaimed.length) row.append(h('select', { onchange: (e) => { if (e.target.value) app.send('actor.claim', { id: e.target.value }).then(() => { app.heroId = e.target.value; }).catch(() => {}); } },
      h('option', { value: '' }, 'Claim a hero…'), ...unclaimed.map((x) => h('option', { value: x.id }, x.name))));
  }
  el.append(row);
}

// ------------------------------------------------------------------------------------- sheet
export function renderSheet(app, el) {
  const a = currentHero(app);
  heroPicker(app, el, a);
  if (!a) {
    el.append(h('div', { class: 'empty' }, h('p', null, 'You have no hero yet.'), h('button', { class: 'primary big', onclick: () => newHeroWizard(app) }, 'Create a hero'),
      h('p', { class: 'muted small' }, 'Already have one from another table? Use ⤒ Import above.')));
    return;
  }
  const sh = a.sheet;
  const edit = canEdit(app, a);
  const d = heroDerived(sh);
  const cls = app.content.options.classes?.[sh.class];
  const save = debounce((patch) => app.send('actor.update', { id: a.id, patch }).catch(() => {}), 350);
  const setS = (k, v) => { sh[k] = v; save({ sheet: { [k]: v } }); };
  const inp = (k, opts = {}) => h('input', { type: opts.type || 'text', value: sh[k] ?? '', disabled: !edit, class: opts.cls, placeholder: opts.ph,
    onchange: (e) => setS(k, opts.type === 'number' ? Number(e.target.value) : e.target.value) });
  const num = (k, cls) => inp(k, { type: 'number', cls: cls || 'n' });

  // header
  const onTable = Object.values(app.state.scene?.tokens || {}).some((t) => t.actorId === a.id);
  const avatar = h('button', { class: 'avatar big', title: edit ? 'Change your puck photo' : a.name, disabled: !edit,
    onclick: async () => { const url = await pickPhoto(app, { title: `${a.name}'s token photo`, current: a.img }); if (url != null) app.send('actor.update', { id: a.id, patch: { img: url } }).catch(() => {}); } },
  a.img ? h('img', { src: a.img, alt: '' }) : h('span', null, initials(a.name)));
  el.append(h('div', { class: 'sheet-head' },
    h('div', { class: 'row' }, avatar, h('input', { class: 'hero-name grow', value: a.name, disabled: !edit, onchange: (e) => app.send('actor.update', { id: a.id, patch: { name: e.target.value } }) })),
    h('div', { class: 'row wrap' },
      sel(Object.keys(app.content.options.classes || {}), sh.class, (v) => { setS('class', v); app.rerender(); }, 'Class', !edit),
      h('label', { class: 'mini' }, 'LVL', num('level')),
      sel(app.content.options.ancestries.map((x) => x.name), sh.ancestry, (v) => setS('ancestry', v), 'Ancestry', !edit),
      sel(app.content.options.backgrounds.map((x) => x.name), sh.background, (v) => setS('background', v), 'Background', !edit)),
    h('div', { class: 'row wrap muted small' },
      cls ? `${sh.class}: KEY ${cls.key.join(' + ')} · Hit Die ${cls.hitDie} · Saves ${cls.adv}▲ ${cls.dis}▼ · ${cls.armor} · ${cls.weapons}` : 'Pick a class to see its basics.',
      !onTable && edit ? h('button', { class: 'link', onclick: () => {
        const c = app.board.screenCenterCell();
        app.send('token.create', { sceneId: app.state.scene.id, actorId: a.id, x: c.cx, y: c.cy }).catch(() => {});
      } }, 'Place my token on the map') : null,
      app.isGM() ? sel(['', ...app.state.players.map((p) => p.id)], a.owner || '', (v) => app.send('actor.update', { id: a.id, patch: { owner: v || null } }), 'Player', false,
        (id) => (id ? app.state.players.find((p) => p.id === id)?.name : '— unassigned —')) : null)));

  // vitals
  const wounds = h('div', { class: 'wounds', title: 'Wounds: 6 and you die' });
  for (let i = 0; i < (sh.maxWounds || 6); i++) wounds.append(h('span', { class: `w ${i < sh.wounds ? 'on' : ''}`, onclick: () => edit && (setS('wounds', i < sh.wounds ? i : i + 1), app.rerender()) }));
  const conds = a.conditions || [];
  el.append(h('div', { class: 'vitals' },
    h('div', { class: 'vital hp' }, h('label', null, 'HP'), h('div', { class: 'row' }, num('hp', 'big'), h('span', null, '/'), num('maxHp')), h('label', null, 'temp', num('tempHp'))),
    h('div', { class: 'vital' }, h('label', null, 'Wounds'), wounds, conds.length ? h('div', { class: 'small bad' }, conds.join(', ')) : null),
    h('div', { class: 'vital hp' }, h('label', null, 'Hit Dice'), h('div', { class: 'row' }, num('hitDice'), h('span', null, '/'), num('maxHitDice'), inp('hitDie', { cls: 'n' }))),
    h('div', { class: 'vital' }, h('label', null, 'Mana'), h('div', { class: 'row' }, num('mana'), h('span', null, '/'), num('maxMana')),
      cls?.mana ? h('span', { class: 'muted small', title: 'From your class' }, `max = ${cls.mana}`) : null),
    h('div', { class: 'vital' }, h('label', null, 'Defense'), num('defense', 'big'),
      h('button', { class: 'link small', title: 'Recalculate from armor + shield', onclick: () => { setS('defense', armorDefense(sh)); app.rerender(); } }, `armor: ${armorDefense(sh)}`)),
    h('div', { class: 'vital' }, h('label', null, 'Speed'), num('speed', 'big')),
    h('div', { class: 'vital' }, h('label', null, 'Initiative'), h('div', { class: 'big-n' }, `${d.initiative >= 0 ? '+' : ''}${d.initiative}`), h('input', { class: 'n', placeholder: 'DEX', value: sh.initiativeBonus, disabled: !edit, title: 'Override (blank = DEX)', onchange: (e) => setS('initiativeBonus', e.target.value) })),
    h('div', { class: 'vital' }, h('label', null, 'Save DC'), h('div', { class: 'big-n' }, d.saveDC), h('span', { class: 'muted small' }, `KEY ${d.KEY}`))));

  if (edit) {
    el.append(h('div', { class: 'row wrap rest' },
      h('button', { title: 'Catch Breath: spend Hit Dice (roll + STR each)', onclick: () => spendDice(app, a, false) }, 'Catch Breath'),
      h('button', { title: 'Make Camp: 8 hours with food and sleep, Hit Dice heal their max', onclick: () => spendDice(app, a, true) }, 'Make Camp'),
      h('button', { onclick: () => app.send('rest.safe', { actorId: a.id }).catch(() => {}) }, 'Safe Rest'),
      h('select', { title: 'Armor', disabled: !edit, onchange: (e) => { sh.armor = e.target.value; setS('armor', e.target.value); setS('defense', armorDefense(sh)); app.rerender(); } },
        ...Object.keys(ARMOR).map((k) => h('option', { value: k, selected: (sh.armor || '') === k }, k || 'No armor'))),
      h('select', { title: 'Shield', disabled: !edit, onchange: (e) => { sh.shield = e.target.value; setS('shield', e.target.value); setS('defense', armorDefense(sh)); app.rerender(); } },
        ...Object.keys(SHIELDS).map((k) => h('option', { value: k, selected: (sh.shield || '') === k }, k || 'No shield')))));
  }

  // class resources
  const resList = classResources(sh, heroVars(sh));
  if (resList.length) el.append(h('h4', null, 'Class resources'), resourceBlock(app, a, resList, edit));

  // stats & saves
  const stats = h('div', { class: 'stats' });
  for (const s of STATS) {
    const mark = sh.saves?.[s] || '';
    const isKey = (sh.keyStats || []).includes(s);
    stats.append(h('div', { class: `stat ${isKey ? 'key' : ''}` },
      h('button', { class: 'stat-name', title: `Roll a ${s} save${mark === 'adv' ? ' (advantaged)' : mark === 'dis' ? ' (disadvantaged)' : ''}`,
        onclick: () => { app.adv += mark === 'adv' ? 1 : mark === 'dis' ? -1 : 0; app.roll({ kind: 'check', mod: sh.stats[s], label: `${s} save`, actorId: a.id }); } }, `${s} ⚄`),
      h('input', { type: 'number', class: 'stat-val', value: sh.stats[s], disabled: !edit, onchange: (e) => { sh.stats[s] = Number(e.target.value); save({ sheet: { stats: sh.stats } }); app.rerender(); } }),
      h('div', { class: 'row tiny' },
        h('button', { class: `save-mark ${mark}`, disabled: !edit, title: 'Advantaged ▲ / disadvantaged ▼ save', onclick: () => { const next = { '': 'adv', adv: 'dis', dis: '' }[mark]; sh.saves = { ...sh.saves, [s]: next }; save({ sheet: { saves: sh.saves } }); app.rerender(); } }, mark === 'adv' ? '▲' : mark === 'dis' ? '▼' : '–'),
        h('label', { class: 'chk', title: 'KEY stat' }, h('input', { type: 'checkbox', checked: isKey, disabled: !edit, onchange: (e) => { const ks = new Set(sh.keyStats || []); e.target.checked ? ks.add(s) : ks.delete(s); setS('keyStats', [...ks].slice(0, 2)); app.rerender(); } }), 'KEY'),
        edit ? pin(app, a, { kind: 'save', label: `${s} save`, ref: s }) : null)));
  }
  el.append(h('h4', null, 'Stats & Saves', h('span', { class: 'muted small' }, '· click to roll a save')), stats);

  // skills
  const skills = h('div', { class: 'skills' });
  for (const [sk, st] of SKILLS) {
    const total = d.skill(sk);
    skills.append(h('div', { class: 'skill' },
      h('button', { class: 'link', onclick: () => app.roll({ kind: 'check', mod: total, label: `${sk} check`, actorId: a.id }) }, sk, h('span', { class: 'muted' }, ` ${st}`)),
      h('b', null, `${total >= 0 ? '+' : ''}${total}`),
      edit ? pin(app, a, { kind: 'check', label: sk, ref: sk }) : null,
      h('input', { type: 'number', class: 'n', title: 'Skill points (added to the stat)', value: sh.skills?.[sk] || 0, disabled: !edit, onchange: (e) => { sh.skills = { ...sh.skills, [sk]: Number(e.target.value) }; save({ sheet: { skills: sh.skills } }); app.rerender(); } })));
  }
  el.append(h('h4', null, 'Skills', h('span', { class: 'muted small' }, 'stat + points · click to roll')), skills);

  // attacks
  const atk = h('div', { class: 'attacks' });
  (sh.attacks || []).forEach((w, i) => {
    const upd = (k, v) => { sh.attacks[i] = { ...sh.attacks[i], [k]: v }; save({ sheet: { attacks: sh.attacks } }); };
    let preview = '';
    try { preview = resolveFormula(w.formula, { ...sh.stats, KEY: d.KEY, LVL: d.LVL }); } catch { /* */ }
    atk.append(h('div', { class: 'attack' },
      h('input', { value: w.name, disabled: !edit, onchange: (e) => upd('name', e.target.value) }),
      h('input', { value: w.formula, class: 'formula', disabled: !edit, title: `= ${preview}`, onchange: (e) => upd('formula', e.target.value) }),
      h('button', { class: 'primary', title: `Roll ${preview} (Primary Die: 1 misses, max crits & explodes)`, onclick: () => heroAttack(app, a, w) }, 'Roll'),
      edit ? pin(app, a, { kind: 'attack', label: w.name, ref: w.name, formula: w.formula }) : null,
      edit ? h('button', { class: 'icon', title: 'Remove', onclick: () => { sh.attacks.splice(i, 1); save({ sheet: { attacks: sh.attacks } }); app.rerender(); } }, '×') : null));
  });
  if (edit) {
    const weapons = app.content.options.weapons || [];
    atk.append(h('div', { class: 'row' },
      h('select', { onchange: (e) => {
        const w = weapons.find((x) => x.name === e.target.value);
        if (!w) return;
        sh.attacks = [...(sh.attacks || []), { name: w.name, formula: w.damage.replace('STR/DEX', (sh.stats.DEX > sh.stats.STR ? 'DEX' : 'STR')), notes: w.properties }];
        save({ sheet: { attacks: sh.attacks } }); app.rerender();
      } }, h('option', { value: '' }, '+ Add weapon…'), ...weapons.map((w) => h('option', { value: w.name }, `${w.name} (${w.damage})`))),
      h('button', { onclick: () => { sh.attacks = [...(sh.attacks || []), { name: 'Attack', formula: '1d6+KEY' }]; save({ sheet: { attacks: sh.attacks } }); app.rerender(); } }, '+ Custom')));
  }
  el.append(h('h4', null, 'Attacks', h('span', { class: 'muted small' }, ' uses the advantage bar above')), atk);

  // abilities
  const ab = h('div', { class: 'abilities' });
  const vv = heroVars(sh);
  (sh.abilities || []).forEach((x, i) => {
    const lim = usageLimit(x.text, vv);
    const used = Number(sh.res?.uses?.[x.name] || 0);
    const pips = lim && lim.max <= 12 ? h('span', { class: 'use-pips', title: `${used}/${lim.max} used per ${lim.per === 'safe' ? 'Safe Rest' : lim.per}` },
      ...Array.from({ length: lim.max }, (_, k) => h('span', { class: `up ${k < used ? 'on' : ''}` }))) : lim ? h('span', { class: 'muted small' }, `${used}/${lim.max}`) : null;
    ab.append(h('details', { class: 'ability' },
      h('summary', null, h('span', { class: 'grow' }, x.name, x.level ? h('span', { class: 'muted small' }, ` L${x.level}`) : null), pips,
        edit ? h('button', { class: 'use', title: 'Use: post it to chat (and count the use)', onclick: (e) => { e.preventDefault(); app.send('ability.use', { actorId: a.id, index: i }).catch(() => {}); } }, 'Use') : null,
        edit ? pin(app, a, { kind: 'ability', label: x.name.replace(/^(Background|Ancestry): /, ''), ref: x.name }) : null,
        edit ? h('button', { class: 'icon', title: 'Remove', onclick: (e) => { e.preventDefault(); if (!confirm(`Remove ${x.name}?`)) return; sh.abilities.splice(i, 1); save({ sheet: { abilities: sh.abilities } }); app.rerender(); } }, '×') : null),
      h('div', { html: linkify(x.text, { dice: true }) })));
  });
  if (edit) {
    ab.append(h('div', { class: 'row' },
      cls ? h('button', { onclick: () => {
        const have = new Set((sh.abilities || []).map((x) => x.name));
        const add = [];
        for (let lv = 1; lv <= (sh.level || 1); lv++) for (const f of cls.levels[lv] || []) if (!have.has(f.name)) add.push({ ...f, level: lv });
        sh.abilities = [...(sh.abilities || []), ...add];
        save({ sheet: { abilities: sh.abilities } }); app.rerender();
        toast(add.length ? `Added ${add.length} class feature${add.length > 1 ? 's' : ''}` : 'Already up to date');
      } }, `Add ${sh.class} features up to level ${sh.level}`) : null,
      h('button', { onclick: () => {
        const n = h('input'); const t = h('textarea', { rows: 5 });
        modal('Add ability', h('div', { class: 'stack' }, field('Name', n), field('Text', t)), [{ label: 'Add', primary: true, onClick: () => { sh.abilities = [...(sh.abilities || []), { name: n.value || 'Ability', text: t.value }]; save({ sheet: { abilities: sh.abilities } }); app.rerender(); } }]);
      } }, '+ Custom')));
  }
  el.append(h('h4', null, 'Abilities & Features'), ab);

  // inventory
  const used = (sh.inventory || []).reduce((s, x) => s + Number(x.slots || 0), 0);
  const inv = h('div', { class: 'inventory' });
  (sh.inventory || []).forEach((x, i) => {
    const upd = (k, v) => { sh.inventory[i] = { ...sh.inventory[i], [k]: v }; save({ sheet: { inventory: sh.inventory } }); };
    inv.append(h('div', { class: 'row' }, h('input', { value: x.name, disabled: !edit, onchange: (e) => upd('name', e.target.value) }),
      h('input', { type: 'number', class: 'n', value: x.slots, disabled: !edit, title: 'slots', onchange: (e) => { upd('slots', Number(e.target.value)); app.rerender(); } }),
      edit ? h('button', { class: 'icon', onclick: () => { sh.inventory.splice(i, 1); save({ sheet: { inventory: sh.inventory } }); app.rerender(); } }, '×') : null));
  });
  if (edit) inv.append(h('button', { onclick: () => { sh.inventory = [...(sh.inventory || []), { name: 'Item', slots: 1 }]; save({ sheet: { inventory: sh.inventory } }); app.rerender(); } }, '+ Item'));
  el.append(h('h4', null, 'Inventory ', h('span', { class: used > d.slots ? 'bad small' : 'muted small' }, `${used} / ${d.slots} slots`), h('span', { class: 'muted small' }, ' · gold '), h('input', { type: 'number', class: 'n', value: sh.gold, disabled: !edit, onchange: (e) => setS('gold', Number(e.target.value)) })), inv);

  el.append(h('h4', null, 'Languages'), inp('languages'));
  el.append(h('h4', null, 'Notes'), h('textarea', { rows: 5, disabled: !edit, value: sh.notes || '', onchange: (e) => setS('notes', e.target.value) }));
  if (edit) el.append(h('div', { class: 'row danger-zone' }, h('button', { class: 'danger link', onclick: () => { if (confirm(`Delete ${a.name}? This cannot be undone.`)) app.send('actor.delete', { id: a.id }).then(() => { app.heroId = ''; app.rerender(); }).catch(() => {}); } }, 'Delete hero')));
}

function sel(options, value, onChange, label, disabled, labelOf) {
  return h('select', { title: label, disabled, onchange: (e) => onChange(e.target.value) },
    h('option', { value: '' }, `— ${label} —`), ...options.map((o) => h('option', { value: o, selected: o === value }, labelOf ? labelOf(o) : o)),
    value && !options.includes(value) ? h('option', { value, selected: true }, value) : null);
}

function resourceBlock(app, a, list, edit) {
  const sh = a.sheet;
  const box = h('div', { class: 'resources' });
  const use = (r, op, extra = {}) => app.send('resource.use', { actorId: a.id, resId: r.id, op, ...extra }).catch(() => {});
  const pend = pendingFor(app, a);
  for (const r of list) {
    const v = resValue(sh, r);
    const row = h('div', { class: `res res-${r.kind}` });
    const title = h('div', { class: 'res-head' }, h('b', null, r.label), r.die ? h('span', { class: 'muted small' }, ` d${r.die}`) : null, r.formula ? h('span', { class: 'muted small' }, ` ${r.formula}`) : null,
      h('span', { class: 'res-help muted small', title: r.help }, 'ⓘ'));
    row.append(title);
    if (r.kind === 'pool') {
      const dice = h('div', { class: 'res-dice' }, ...v.map((x, i) => h('span', { class: 'd', title: edit ? 'Click to spend this die' : '', onclick: () => edit && use(r, 'spend', { index: i }) }, x)));
      if (!v.length) dice.append(h('span', { class: 'muted small' }, 'none'));
      dice.append(h('span', { class: 'muted small' }, ` ${v.length}/${r.max}${v.length ? ` · total ${v.reduce((s, x) => s + x, 0)}` : ''}`));
      row.append(dice);
      if (r.id === 'fury' && v.length) row.append(h('div', { class: 'small ok-text' }, `+${v.reduce((s, x) => s + x, 0)} on every STR attack (added automatically)`));
      if (r.id === 'judgment' && v.length) row.append(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: pend.judgment !== false, onchange: (e) => { pend.judgment = e.target.checked; } }), 'add to my next melee attack'));
    } else if (r.kind === 'counter') {
      const pips = h('div', { class: 'res-pips' });
      if (r.max && r.max <= 20) for (let k = 0; k < Math.max(r.max, v); k++) pips.append(h('span', { class: `pip ${k < v ? 'on' : ''}` }));
      pips.append(h('b', null, ` ${v}${r.max ? ` / ${r.max}` : ''}`));
      if (edit && r.max != null && ['combat'].includes(r.id)) pips.append(h('button', { class: 'icon', title: 'Raise max (Fit for Any Battlefield)', onclick: () => use(r, 'bonus', { amount: 1 }) }, '+'), h('button', { class: 'icon', title: 'Lower max', onclick: () => use(r, 'bonus', { amount: -1 }) }, '−'));
      row.append(pips);
      if (r.id === 'momentum' && v) {
        row.append(h('div', { class: 'row small' }, 'Next melee attack: +', h('input', { type: 'number', class: 'n', min: 0, max: v, value: pend.momentum || 0, onchange: (e) => { pend.momentum = Math.max(0, Math.min(v, Number(e.target.value) || 0)); } }), ` Momentum (×${r.mult} damage)`));
      }
    } else if (r.kind === 'quarry') {
      const q = v?.tokenId ? app.state.scene?.tokens[v.tokenId] : null;
      row.append(h('div', { class: 'small' }, v?.name ? `Marked: ${v.name}${q ? '' : ' (not on this map)'}` : 'No Quarry marked'));
      if (v?.name) row.append(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!pend.quarry, onchange: (e) => { pend.quarry = e.target.checked; } }), `next attack is vs my Quarry: +${heroDerived(sh).LVL} damage (or use the advantage bar instead)`));
    }
    if (edit) {
      row.append(h('div', { class: 'row wrap res-actions' }, ...(r.actions || []).map((ac) => h('button', {
        onclick: () => {
          if (ac.op === 'mark') { const id = [...app.selected][0]; if (!id) { toast('Select a token on the map first', 'bad'); return; } use(r, 'mark', { tokenId: id }); return; }
          if (ac.op === 'heal') {
            const id = [...app.selected][0];
            if (!id) { toast('Select the token to heal on the map first', 'bad'); return; }
            const n = h('input', { type: 'number', min: 1, max: v, value: Math.min(v, 5) });
            modal(`Lay on Hands → ${app.state.scene.tokens[id]?.name}`, field(`HP to restore (${v} left in the pool)`, n), [{ label: 'Heal', primary: true, onClick: () => use(r, 'heal', { tokenId: id, amount: Number(n.value) }) }]);
            return;
          }
          use(r, ac.op);
        },
      }, ac.label)), r.kind !== 'quarry' && r.id !== 'lay' ? pin(app, a, { kind: 'resource', label: `${r.label.split(' ')[0]}${r.actions?.[0]?.label ? `: ${r.actions[0].label}` : ''}`, ref: r.id, text: r.actions?.[0]?.op }) : null));
    }
    box.append(row);
  }
  return box;
}

function spendDice(app, a, camp) {
  const n = h('input', { type: 'number', value: 1, min: 1, max: a.sheet.hitDice });
  modal(camp ? 'Make Camp' : 'Catch Breath', h('div', { class: 'stack' },
    h('p', { class: 'muted' }, camp ? 'Rest 8 hours with food and sleep: each Hit Die heals its max + STR.' : 'At least 10 minutes: roll each Hit Die + STR.'),
    field(`Hit Dice to spend (${a.sheet.hitDice} left, ${a.sheet.hitDie})`, n)), [
    { label: 'Rest', primary: true, onClick: () => app.send('rest.field', { actorId: a.id, dice: Number(n.value), camp }).catch(() => {}) }]);
}

// ------------------------------------------------------------------------------------- wizard
export function newHeroWizard(app) {
  const opts = app.content.options;
  const name = h('input', { placeholder: 'Hero name' });
  const clsSel = h('select', null, ...Object.values(opts.classes || {}).map((c) => h('option', { value: c.name }, c.name)));
  const anc = h('select', null, ...opts.ancestries.map((x) => h('option', { value: x.name }, `${x.name} (${x.size}) · ${x.category}`)));
  const bg = h('select', null, h('option', { value: '' }, '— background —'), ...opts.backgrounds.map((x) => h('option', { value: x.name }, x.name)));
  const arr = h('select', null, ...Object.entries(STAT_ARRAYS).map(([k, v]) => h('option', { value: k }, `${k} (${v.map((n) => (n >= 0 ? `+${n}` : n)).join(', ')})`)));
  const info = h('div', { class: 'muted small wizard-info' });
  const showInfo = () => {
    const c = opts.classes[clsSel.value];
    const an = opts.ancestries.find((x) => x.name === anc.value);
    info.innerHTML = '';
    if (c) info.append(h('div', null, h('b', null, c.name), ` — KEY ${c.key.join(' + ')}, Hit Die ${c.hitDie}, ${c.startHp} HP, saves ${c.adv}▲ ${c.dis}▼. Gear: ${c.gear}.`));
    if (an) info.append(h('div', { html: `<b>${an.name}.</b> ${linkify(an.text.split('. ').slice(-3).join('. '))}` }));
  };
  [clsSel, anc].forEach((x) => { x.onchange = showInfo; });
  showInfo();
  modal('Create a hero', h('div', { class: 'stack' }, field('Name', name), h('div', { class: 'row' }, field('Class', clsSel), field('Ancestry', anc)),
    h('div', { class: 'row' }, field('Background', bg), field('Stat array', arr)), info,
    h('p', { class: 'muted small' }, 'The highest numbers go to your class KEY stats; you can rearrange everything on the sheet.')), [
    { label: 'Create', primary: true, onClick: () => {
      const sheet = buildHero(app, clsSel.value, anc.value, bg.value, arr.value);
      app.send('actor.create', { type: 'hero', name: name.value.trim() || 'New Hero', sheet })
        .then((id) => { app.heroId = id; app.setTab('hero'); toast('Hero created — place your token from the sheet.'); }).catch(() => {});
    } }]);
}

export function buildHero(app, className, ancestry, background, arrayName) {
  const opts = app.content.options;
  const c = opts.classes[className] || { key: [], levels: {} };
  const sh = newHeroSheet();
  sh.class = className; sh.ancestry = ancestry; sh.background = background;
  const vals = [...(STAT_ARRAYS[arrayName] || STAT_ARRAYS.Standard)].sort((a, b) => b - a);
  const order = [...c.key, ...STATS.filter((s) => !c.key.includes(s))];
  order.forEach((s, i) => { sh.stats[s] = vals[i]; });
  sh.keyStats = c.key.slice(0, 2);
  sh.saves = { STR: '', DEX: '', INT: '', WIL: '' };
  if (c.adv) sh.saves[c.adv] = 'adv';
  if (c.dis) sh.saves[c.dis] = 'dis';
  sh.hitDie = c.hitDie || 'd8';
  sh.hp = sh.maxHp = c.startHp || 10;
  sh.hitDice = sh.maxHitDice = 1;
  sh.inventory = (c.gear || '').split(/,\s*/).filter(Boolean).map((g) => ({ name: g, slots: /battleaxe|staff|greataxe|greatsword|longbow|shortbow|glaive|maul|crossbow/i.test(g) ? 2 : 1 }));
  const weapons = opts.weapons || [];
  sh.attacks = [];
  for (const it of sh.inventory) {
    const w = weapons.find((x) => it.name.toLowerCase().includes(x.name.toLowerCase().replace(/s$/, '')) || x.name.toLowerCase().split('/').some((p) => it.name.toLowerCase().includes(p)));
    if (w) sh.attacks.push({ name: w.name, formula: w.damage.replace('STR/DEX', sh.stats.DEX > sh.stats.STR ? 'DEX' : 'STR'), notes: w.properties });
  }
  sh.attacks.push({ name: 'Unarmed Strike', formula: '1d4+STR', notes: '' });
  for (const it of sh.inventory) {
    const k = Object.keys(ARMOR).find((x) => x && it.name.toLowerCase().includes(x.toLowerCase().replace("'", '’').replace('’', "'")) || (x && it.name.replace('’', "'").toLowerCase() === x.toLowerCase()));
    if (k) sh.armor = k;
    const s = Object.keys(SHIELDS).find((x) => x && it.name.toLowerCase().includes(x.toLowerCase()));
    if (s) sh.shield = s;
  }
  sh.abilities = (c.levels?.[1] || []).map((f) => ({ ...f, level: 1 }));
  const text = [...(c.levels?.[1] || []), ...(c.levels?.[2] || [])].map((f) => f.text).join(' ');
  sh.schools = SCHOOLS.filter((s) => new RegExp(`\\b${s}\\b`).test(text));
  // ancestry adjustments (Core Rules pg. 23–27)
  const an = (opts.ancestries || []).find((x) => x.name === ancestry);
  if (an) {
    sh.size = /^Large/.test(an.size) ? 'large' : 'medium';
    const t = an.text;
    if (/\+1 to all skills/.test(t)) for (const k of Object.keys(sh.skills)) sh.skills[k] = 1;
    const sp = t.match(/([+–-]\d) Speed/); if (sp) sh.speed += Number(sp[1].replace('–', '-'));
    const df = t.match(/\+(\d) Defense/); if (df) sh.defenseBonus = Number(df[1]);
    const hd = t.match(/\+(\d) max Hit Dice/); if (hd) { sh.maxHitDice += Number(hd[1]); sh.hitDice = sh.maxHitDice; }
    const wd = t.match(/\+(\d) max Wounds/); if (wd) sh.maxWounds += Number(wd[1]);
    for (const m of t.matchAll(/\+(\d) (Might|Stealth|Finesse|Arcana|Lore|Insight|Influence|Naturecraft|Perception|Examination)/g)) sh.skills[m[2]] = (sh.skills[m[2]] || 0) + Number(m[1]);
  }
  const bgo = (opts.backgrounds || []).find((x) => x.name === background);
  if (bgo) {
    for (const m of bgo.text.matchAll(/\+(\d) (Might|Stealth|Finesse|Arcana|Lore|Insight|Influence|Naturecraft|Perception|Examination)/g)) sh.skills[m[2]] = (sh.skills[m[2]] || 0) + Number(m[1]);
    const ini = bgo.text.match(/\+(\d) Initiative/); if (ini) sh.initiativeBonus = String(sh.stats.DEX + Number(ini[1]));
    sh.abilities.push({ name: `Background: ${bgo.name}`, text: bgo.text });
  }
  if (an) sh.abilities.push({ name: `Ancestry: ${an.name}`, text: an.text });
  sh.defense = armorDefense(sh) + (sh.defenseBonus || 0);
  sh.languages = 'Common';
  return sh;
}

// ------------------------------------------------------------------------------------- spells
export function renderSpells(app, el) {
  const a = currentHero(app);
  const sh = a?.sheet;
  const edit = a && canEdit(app, a);
  const all = app.content.spells;
  const showAll = app.spellShowAll ?? !a;
  const known = new Set(sh?.schools || []);
  const maxTier = sh ? Number(sh.spellTier ?? defaultTier(sh)) : 9;
  const q = (app.spellQuery || '').toLowerCase();
  const search = h('input', { placeholder: 'Search spells…', value: app.spellQuery || '', oninput: debounce((e) => { app.spellQuery = e.target.value; app.rerender(); setTimeout(() => { const i = document.querySelector('.spell-search input'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 0); }, 250) });
  el.append(h('div', { class: 'spell-search row' }, search,
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: showAll, onchange: (e) => { app.spellShowAll = e.target.checked; app.rerender(); } }), 'all schools')));
  if (a) {
    const schools = h('div', { class: 'row wrap schools' }, h('span', { class: 'muted small' }, `${a.name} knows:`),
      ...[...SCHOOLS, 'Utility'].map((s) => h('label', { class: `chk school ${s}` }, h('input', { type: 'checkbox', checked: known.has(s), disabled: !edit, onchange: (e) => {
        const set = new Set(sh.schools || []); e.target.checked ? set.add(s) : set.delete(s);
        app.send('actor.update', { id: a.id, patch: { sheet: { schools: [...set] } } }).catch(() => {});
      } }), s)),
      h('label', { class: 'mini', title: 'Highest spell tier unlocked' }, 'max tier', h('input', { type: 'number', class: 'n', value: maxTier, disabled: !edit, onchange: (e) => app.send('actor.update', { id: a.id, patch: { sheet: { spellTier: Number(e.target.value) } } }).catch(() => {}) })),
      h('span', { class: 'muted small' }, `Mana ${sh.mana}/${sh.maxMana} · DC ${heroDerived(sh).saveDC}`));
    el.append(schools);
  }
  const list = all.filter((s) => (showAll || known.has(s.school) || (s.school === 'Utility' && known.has(s.element)))
    && (!q || s.name.toLowerCase().includes(q) || s.text.toLowerCase().includes(q)));
  if (!list.length) el.append(h('p', { class: 'muted' }, a ? 'Tick the schools your hero knows (or “all schools”) to see spells.' : 'No spells match.'));
  let lastSchool = '';
  for (const s of list) {
    if (s.school !== lastSchool) { lastSchool = s.school; el.append(h('h4', { class: `school-h ${s.school}` }, `${s.school} Spells`)); }
    const locked = a && s.tier > maxTier;
    const pilfer = a && !sh.maxMana && classResources(sh, heroVars(sh)).some((r) => r.id === 'pilfer');
    const costOk = !a || !s.tier || sh.mana >= s.tier || pilfer;
    el.append(h('div', { class: `spell ${locked ? 'locked' : ''}` },
      h('div', { class: 'spell-head' }, h('b', null, s.name), h('span', { class: 'muted small' }, `${s.tier ? `Tier ${s.tier}` : 'Cantrip'}${s.aoe ? ', AoE' : ''}${s.element ? ` · ${s.element}` : ''} · ${s.actions}`)),
      h('div', { class: 'spell-text', html: linkify(s.text, { dice: true }) }),
      s.upcast ? h('div', { class: 'small', html: `<i>Upcast:</i> ${linkify(s.upcast)}` }) : null,
      s.highLevels ? h('div', { class: 'small', html: `<i>High Levels:</i> ${linkify(s.highLevels)}` }) : null,
      a && edit ? h('div', { class: 'row' },
        s.shape?.type && s.shape.type !== 'self' ? h('button', { disabled: locked, title: 'Show the area/range on the battle map (only you see it until you cast)', onclick: () => app.startTemplate(s, a) }, '◎ Preview on map') : null,
        h('button', { class: 'primary', disabled: locked || !costOk, title: costOk ? '' : 'Not enough mana', onclick: () => app.castSpell(s, a, null) }, s.tier ? (pilfer ? 'Cast (pilfer)' : `Cast (${s.tier} mana)`) : 'Cast'),
        pin(app, a, { kind: 'spell', label: s.name, ref: s.id })) : null));
  }
}
function defaultTier(sh) {
  if (!sh.maxMana && !sh.mana) return 0;
  return Math.max(1, Math.min(9, Math.floor((Number(sh.level) || 1) / 2)));
}
