// GM-only panels: scenes & maps, bestiary & monster editor, encounter builder, notes.
import { h, toast, modal, field, linkify, debounce } from './ui.js';
import { MONSTER_TABLE, DIFFICULTY, levelValue, encounterBudget, encounterRating, SIZES, monsterSaves } from './nimble.js';
import { pickPhoto, uploadBlob } from './photo.js';

const q = (op, data, app) => app.send(op, data).catch(() => {});

// ------------------------------------------------------------------------------ stat block
export function statBlock(app, m, name, opts = {}) {
  const box = h('div', { class: `statblock ${opts.compact ? 'compact' : ''}`, 'data-minion': m.minion ? '1' : null });
  const moves = [m.speed && `Speed ${m.speed}`, m.fly && `Fly ${m.fly}`, m.swim && `Swim ${m.swim}`, m.climb && `Climb ${m.climb}`, m.burrow && `Burrow ${m.burrow}`].filter(Boolean).join(' · ');
  box.append(h('div', { class: 'sb-head' }, h('b', null, name),
    h('span', { class: 'muted small' }, `${m.minion ? 'Minion' : `Level ${m.level}`} · ${m.size || 'medium'}${m.page ? ` · GMG p.${m.page}` : ''}`)));
  box.append(h('div', { class: 'sb-stats' },
    m.minion ? h('span', null, 'Any damage kills') : h('span', null, `HP ${m.hp}`),
    m.armor ? h('span', { title: m.armor.startsWith('H') ? 'Heavy armor: –20 damage per attack, crits ignore it' : 'Medium armor: –10 damage per attack, crits ignore it' }, `Armor ${m.armor}`) : null,
    moves ? h('span', null, moves) : null));
  // Saves: monsters roll a plain d20 unless [sv] says otherwise (+ = advantage, ++ = advantage 2, – = disadvantage)
  {
    const sv = m.minion ? monsterSaves('') : monsterSaves(m.saves); // minions ignore (dis)advantage
    box.append(h('div', { class: 'sb-saves' },
      h('span', { class: 'muted small', title: 'Monsters roll 1d20 for saves. + means advantage, ++ advantage 2, – disadvantage (GM’s Guide).' },
        m.saves ? `Saves ${m.saves}` : 'Saves: plain d20'),
      ...['STR', 'DEX', 'INT', 'WIL'].map((st) => h('button', {
        class: `chip ${sv[st] > 0 ? 'good' : sv[st] < 0 ? 'bad' : ''}`, title: `Roll a ${st} save for ${name}`,
        onclick: () => app.roll({ kind: 'check', mod: 0, adv: (app.adv || 0) + sv[st], label: `${name}: ${st} save`, who: name }),
      }, `${st}${sv[st] > 0 ? '+'.repeat(sv[st]) : sv[st] < 0 ? '–'.repeat(-sv[st]) : ''}`))));
  }
  for (const ab of m.abilities || []) {
    box.append(h('div', { class: 'sb-ab', 'data-label': `${name}: ${ab.name}` }, ab.name ? h('b', null, `${ab.name}. `) : null, h('span', { html: linkify(ab.text, { dice: true }) })));
  }
  if (m.notes) box.append(h('div', { class: 'sb-ab muted', html: linkify(m.notes, { dice: true }) }));
  if (m.minion) box.append(h('div', { class: 'muted small' }, 'Minions: no crits, ignore (dis)advantage, attack as a group (combined into a single attack).'));
  return box;
}

// ------------------------------------------------------------------------------ scenes
export function renderScenes(app, el) {
  const st = app.state;
  const s = st.scene;
  el.append(h('h4', null, 'Scenes'));
  const list = h('div', { class: 'scene-list' });
  for (const sc of st.scenes) {
    list.append(h('div', { class: `scene-row ${sc.id === st.activeSceneId ? 'on' : ''}` },
      h('span', null, sc.name),
      sc.id === st.activeSceneId ? h('span', { class: 'tag' }, 'live') : h('button', { onclick: () => q('scene.activate', { id: sc.id }, app) }, 'Activate for everyone')));
  }
  el.append(list, h('div', { class: 'row' },
    h('button', { onclick: () => {
      const n = h('input', { value: 'New Dungeon' }); const c = h('input', { type: 'number', value: 30 }); const r = h('input', { type: 'number', value: 20 });
      modal('New scene', h('div', { class: 'stack' }, field('Name', n), h('div', { class: 'row' }, field('Columns', c), field('Rows', r)),
        h('p', { class: 'muted small' }, 'Each square is 5 ft. Paint rooms with the ▦ tool or upload a battle map below.')), [
        { label: 'Create & activate', primary: true, onClick: () => q('scene.create', { name: n.value, cols: +c.value, rows: +r.value, activate: true }, app) }]);
    } }, '+ New scene'),
    h('button', { onclick: () => q('scene.duplicate', { id: s.id }, app) }, 'Duplicate'),
    h('button', { class: 'danger', onclick: () => { if (confirm(`Delete scene “${s.name}”?`)) q('scene.delete', { id: s.id }, app); } }, 'Delete')));
  if (!s) return;

  const upd = (patch) => q('scene.update', { id: s.id, patch }, app);
  el.append(h('h4', null, `Live scene: ${s.name}`),
    h('div', { class: 'stack' },
      field('Name', h('input', { value: s.name, onchange: (e) => upd({ name: e.target.value }) })),
      h('div', { class: 'row' },
        field('Columns', h('input', { type: 'number', value: s.cols, onchange: (e) => upd({ cols: +e.target.value }) })),
        field('Rows', h('input', { type: 'number', value: s.rows, onchange: (e) => upd({ rows: +e.target.value }) })),
        field('Sight (squares)', h('input', { type: 'number', value: s.sight, title: 'How far heroes can see in this scene', onchange: (e) => upd({ sight: +e.target.value }) }))),
      field('Player vision', h('select', { onchange: (e) => upd({ fog: e.target.value }) },
        h('option', { value: 'los', selected: s.fog === 'los' }, 'Line of sight (walls & doors block, explored areas stay dim)'),
        h('option', { value: 'manual', selected: s.fog === 'manual' }, 'Manual fog only (reveal with the ◐ brush)'),
        h('option', { value: 'off', selected: s.fog === 'off' }, 'No fog (players see everything not hidden)'))),
      h('div', { class: 'row wrap' },
        h('button', { onclick: () => { if (confirm('Forget everything the party has explored on this scene?')) q('fog.reset', { sceneId: s.id }, app); } }, 'Reset explored fog'),
        h('button', { onclick: () => { const cells = []; for (let x = 0; x < s.cols; x++) for (let y = 0; y < s.rows; y++) cells.push([x, y]); q('fog.reveal', { sceneId: s.id, cells, on: true }, app); } }, 'Reveal all'),
        h('button', { class: 'danger', onclick: () => { if (confirm('Erase all painted tiles and walls on this scene?')) q('tiles.clear', { sceneId: s.id }, app); } }, 'Clear tiles & walls'),
        h('button', { onclick: () => placeHeroes(app) }, 'Place all heroes'))));

  // map image
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
  const ppc = h('input', { type: 'number', value: s.bg ? Math.round(50 / s.bg.scale) : 70, title: 'How many pixels one grid square is in the image' });
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    if (f.size > 25 * 1024 * 1024) { toast('Image too large (25 MB max)', 'bad'); return; }
    try {
      progress.textContent = 'Uploading map…';
      const url = await uploadBlob(app, f);
      const im = await loadImage(url);
      const px = Number(ppc.value) || 70;
      progress.textContent = 'Cutting the map into pieces so players only get what they have seen…';
      const chunks = await chunkImage(app, im, px, (k, n) => { progress.textContent = `Protecting the map: ${k}/${n} pieces`; });
      await app.send('scene.update', { id: s.id, patch: { bg: { url, x: 0, y: 0, scale: 50 / px, w: im.naturalWidth, h: im.naturalHeight, chunks }, cols: Math.ceil(im.naturalWidth / px), rows: Math.ceil(im.naturalHeight / px) } });
      progress.textContent = '';
      toast('Map uploaded. Trace walls with the ╱ tool so line of sight works.');
    } catch (e) { progress.textContent = ''; toast(e.message || 'Upload failed', 'bad'); }
  };
  const progress = h('div', { class: 'muted small' });
  // maps uploaded before map protection existed: cut them once
  if (s.bg && !s.bg.chunks && !app.chunking) {
    app.chunking = true;
    loadImage(s.bg.url).then((im) => chunkImage(app, im, Math.round(50 / s.bg.scale), (k, n) => { progress.textContent = `Protecting the map: ${k}/${n} pieces`; }))
      .then((chunks) => upd({ bg: { ...s.bg, chunks } })).then(() => { progress.textContent = ''; }).catch(() => {}).finally(() => { app.chunking = false; });
  }
  el.append(h('h4', null, 'Battle map image'),
    h('div', { class: 'stack' },
      h('div', { class: 'row' }, field('Pixels per square', ppc), field('Upload', file)), progress,
      s.bg ? h('p', { class: 'muted small' }, s.bg.chunks ? `🔒 Protected: players only download the parts of the map they have seen (${s.bg.chunks.length} pieces).` : 'Preparing map protection…') : null,
      s.bg ? h('div', { class: 'row wrap' },
        h('button', { onclick: () => { const px = Number(ppc.value) || 70; upd({ bg: { ...s.bg, scale: 50 / px }, cols: Math.ceil(s.bg.w / px), rows: Math.ceil(s.bg.h / px) }); } }, 'Apply grid size'),
        ...[['←', -0.1, 0], ['→', 0.1, 0], ['↑', 0, -0.1], ['↓', 0, 0.1]].map(([l, dx, dy]) => h('button', { title: 'Nudge the image to line up with the grid', onclick: () => upd({ bg: { ...s.bg, x: +(s.bg.x + dx).toFixed(2), y: +(s.bg.y + dy).toFixed(2) } }) }, l)),
        h('button', { class: 'danger', onclick: () => upd({ bg: null }) }, 'Remove image')) : h('p', { class: 'muted small' }, 'Tip: most VTT maps are 70–140 px per square. Painted tiles still work on top of an image (walls & doors block sight).')));

  el.append(h('h4', null, 'Scene notes (GM only)'), h('textarea', { rows: 4, value: s.notes || '', onchange: (e) => upd({ notes: e.target.value }) }));
  el.append(h('h4', null, 'Table'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: st.settings.sharedVision, onchange: (e) => q('settings.update', { sharedVision: e.target.checked }, app) }), 'Party shares vision (everyone sees what any hero sees)'));
}

function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Could not read the image')); im.src = url; });
}
/** Cut the map into pieces about 4×4 squares big and upload them. Returns [{x,y,w,h,url}] in image pixels. */
async function chunkImage(app, im, px, onProgress) {
  const T = Math.max(64, Math.round(px * 4));
  const jobs = [];
  for (let y = 0; y < im.naturalHeight; y += T) for (let x = 0; x < im.naturalWidth; x += T) jobs.push({ x, y, w: Math.min(T, im.naturalWidth - x), h: Math.min(T, im.naturalHeight - y) });
  const out = [];
  let done = 0;
  const work = async (job) => {
    const c = document.createElement('canvas');
    c.width = job.w; c.height = job.h;
    c.getContext('2d').drawImage(im, job.x, job.y, job.w, job.h, 0, 0, job.w, job.h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.9));
    const url = await uploadBlob(app, blob);
    out.push({ ...job, url });
    onProgress?.(++done, jobs.length);
  };
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await work(queue.shift()); }));
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

function placeHeroes(app) {
  const s = app.state.scene;
  const heroes = Object.values(app.state.actors).filter((a) => a.type === 'hero' && !Object.values(s.tokens).some((t) => t.actorId === a.id));
  if (!heroes.length) { toast('Every hero is already on this scene.'); return; }
  startPlacing(app, `Click to place ${heroes.length} hero${heroes.length > 1 ? 'es' : ''}`, (cx, cy) => {
    heroes.forEach((a, i) => q('token.create', { sceneId: s.id, actorId: a.id, x: cx + (i % 3), y: cy + Math.floor(i / 3) }, app));
  });
}

export function startPlacing(app, label, onPlace) {
  document.querySelector('.place-bar')?.remove();
  const bar = h('div', { class: 'template-bar place-bar' }, h('b', null, label), h('span', { class: 'muted' }, 'Esc to cancel'),
    h('button', { onclick: () => { app.placing = null; bar.remove(); } }, 'Cancel'));
  document.querySelector('.stage').append(bar);
  app.placing = { label, onPlace: (cx, cy) => { app.placing = null; bar.remove(); onPlace(cx, cy); } };
  const esc = (e) => { if (e.key === 'Escape') { app.placing = null; bar.remove(); window.removeEventListener('keydown', esc); } };
  window.addEventListener('keydown', esc);
}

// ------------------------------------------------------------------------------ bestiary
function allMonsters(app) {
  return [...(app.state.bestiary || []), ...(app.content.monsters || [])];
}

export function renderBestiary(app, el) {
  const search = h('input', { placeholder: 'Search monsters…', value: app.bq || '' });
  const lvl = h('select', null, h('option', { value: '' }, 'Any level'), ...['legendary', 'minion', '1/3', '1/2', ...Array.from({ length: 20 }, (_, i) => String(i + 1))].map((l) => h('option', { value: l, selected: app.blvl === l }, l === 'minion' ? 'Minions' : l === 'legendary' ? 'Legendary' : `Level ${l}`)));
  const hidden = h('label', { class: 'chk', title: 'Place new monsters hidden from players' }, h('input', { type: 'checkbox', checked: app.placeHidden, onchange: (e) => { app.placeHidden = e.target.checked; } }), 'place hidden');
  el.append(h('div', { class: 'row' }, search, lvl), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => monsterEditor(app, null) }, '+ New monster'), hidden));
  const list = h('div', { class: 'bestiary' });
  el.append(list);
  const draw = () => {
    list.innerHTML = '';
    const ql = (app.bq || '').toLowerCase();
    const ms = allMonsters(app).filter((m) => (!ql || m.name.toLowerCase().includes(ql) || (m.abilities || []).some((a) => a.name.toLowerCase().includes(ql)))
      && (!app.blvl || String(m.level) === app.blvl || (app.blvl === 'minion' && m.minion) || (app.blvl === 'legendary' && m.legendary)));
    if (!app.content.monsters.length) list.append(h('p', { class: 'muted' }, 'Loading bestiary…'));
    for (const m of ms.slice(0, 150)) {
      const open = app.bopen === m.id;
      const row = h('div', { class: `b-row ${open ? 'open' : ''}` },
        h('div', { class: 'b-line', onclick: () => { app.bopen = open ? null : m.id; draw(); } },
          h('span', null, m.name, m.custom ? h('span', { class: 'tag' }, 'custom') : null, m.legendary ? h('span', { class: 'tag legend' }, 'legendary') : null),
          h('span', { class: 'muted small' }, `${m.minion ? 'minion' : `L${m.level}`} · ${m.minion ? '—' : `${m.hp} HP`}${m.armor ? ` · ${m.armor}` : ''}`)));
      if (open) {
        row.append(statBlock(app, m, m.name), h('div', { class: 'row wrap' },
          h('button', { class: 'primary', onclick: () => startPlacing(app, `Click the map to place ${m.name}`, (cx, cy) => q('monster.spawn', { sceneId: app.state.scene.id, id: m.id, x: cx, y: cy, hidden: !!app.placeHidden }, app)) }, 'Place on map'),
          h('button', { onclick: () => { addToDraft(app, m.id); toast(`${m.name} added to the encounter draft`); } }, '+ Encounter'),
          h('button', { onclick: () => monsterEditor(app, m, !m.custom) }, m.custom ? 'Edit' : 'Duplicate & edit'),
          m.custom ? h('button', { class: 'danger', onclick: () => q('bestiary.delete', { id: m.id }, app) }, 'Delete') : null));
      }
      list.append(row);
    }
  };
  search.addEventListener('input', debounce(() => { app.bq = search.value; draw(); }, 150));
  lvl.onchange = () => { app.blvl = lvl.value; draw(); };
  draw();
}

export function monsterEditor(app, m, copy) {
  const src = m ? JSON.parse(JSON.stringify(m)) : { name: 'New Monster', level: '1', size: 'medium', hp: '21', armor: '', speed: '', fly: '', saves: '', minion: false, abilities: [{ name: 'Attack', text: '1d8+2.' }], notes: '' };
  if (copy) { delete src.id; src.name = `${src.name} (variant)`; }
  const f = {};
  const inp = (k, w) => (f[k] = h('input', { value: src[k] ?? '', style: w ? { width: w } : null }));
  const size = h('select', null, ...Object.keys(SIZES).map((s) => h('option', { value: s, selected: src.size === s }, s)));
  const armor = h('select', null, ...[['', 'None'], ['M', 'Medium (–10)'], ['H', 'Heavy (–20)']].map(([v, l]) => h('option', { value: v, selected: (src.armor || '').startsWith(v) && (v || !src.armor) }, l)));
  const minion = h('input', { type: 'checkbox', checked: src.minion });
  const abilities = h('div', { class: 'stack' });
  const addAb = (a = { name: '', text: '' }) => {
    const n = h('input', { value: a.name, placeholder: 'Name' }); const t = h('textarea', { rows: 2, placeholder: 'e.g. (Reach 2) 1d10+5. On crit: Prone.' }); t.value = a.text;
    const row = h('div', { class: 'ab-edit' }, n, t, h('button', { class: 'icon', onclick: () => row.remove() }, '×'));
    abilities.append(row);
  };
  (src.abilities || []).forEach(addAb);
  const help = h('div', { class: 'builder-hint muted small' });
  const photoBtn = h('button', { onclick: async () => { const url = await pickPhoto(app, { title: 'Monster photo', current: f.img.value, ring: '#e0736f' }); if (url != null) { f.img.value = url; photoBtn.textContent = url ? 'Photo set ✓' : 'Upload photo'; } } }, src.img ? 'Change photo' : 'Upload photo');
  const hint = () => {
    const row = MONSTER_TABLE[f.level.value];
    if (!row) { help.textContent = 'Monster Builder: enter a level 1–20 (or 1/3, 1/2) for suggested stats.'; return; }
    const hp = armor.value === 'H' ? row[2] : armor.value === 'M' ? row[1] : row[0];
    help.textContent = `Monster Builder (GMG p.26), level ${f.level.value}: HP ≈ ${hp ?? '—'} · damage/round ≈ ${row[3]} · save DC ${row[4]}`;
  };
  modal(m && !copy ? `Edit ${src.name}` : 'Monster', h('div', { class: 'stack monster-editor' },
    field('Name', inp('name')),
    h('div', { class: 'row' }, field('Level', inp('level', '60px')), field('Size', size), field('HP', inp('hp', '70px')), field('Armor', armor),
      h('label', { class: 'chk' }, minion, 'Minion')),
    help,
    h('div', { class: 'row' }, field('Speed', inp('speed', '50px')), field('Fly', inp('fly', '50px')), field('Swim', inp('swim', '50px')), field('Climb', inp('climb', '50px')), field('Saves', inp('saves', '90px'))),
    h('div', null, h('b', null, 'Abilities & attacks'), h('span', { class: 'muted small' }, ' — dice in the text become click-to-roll')), abilities,
    h('button', { onclick: () => addAb() }, '+ Ability'),
    field('Notes / tactics (GM only)', (f.notes = h('textarea', { rows: 3 }))),
    h('div', { class: 'row' }, photoBtn, field('…or an image link (https://)', inp('img')))), [
    { label: 'Save to bestiary', primary: true, onClick: () => {
      const out = { id: copy ? undefined : src.id, name: f.name.value, level: f.level.value, size: size.value, hp: f.hp.value, armor: armor.value, speed: f.speed.value, fly: f.fly.value, swim: f.swim.value, climb: f.climb.value, saves: f.saves.value, minion: minion.checked, notes: f.notes.value, img: f.img.value,
        abilities: [...abilities.querySelectorAll('.ab-edit')].map((r) => ({ name: r.querySelector('input').value, text: r.querySelector('textarea').value })).filter((a) => a.name || a.text) };
      app.send('bestiary.save', { monster: out }).then((id) => { app.bopen = id; toast('Saved to your bestiary'); }).catch(() => {});
    } }]);
  f.notes.value = src.notes || '';
  [f.level, armor].forEach((x) => x.addEventListener('input', hint));
  armor.onchange = hint;
  hint();
}

// ------------------------------------------------------------------------------ encounters
function draft(app) { return app.encDraft || (app.encDraft = { name: 'New encounter', monsters: [] }); }
function addToDraft(app, id) {
  const d = draft(app);
  const e = d.monsters.find((x) => x.id === id);
  if (e) e.count++; else d.monsters.push({ id, count: 1 });
}

export function renderEncounters(app, el) {
  const d = draft(app);
  const heroes = Object.values(app.state.actors).filter((a) => a.type === 'hero');
  const budget = encounterBudget(heroes.map((a) => a.sheet.level || 1));
  const find = (id) => allMonsters(app).find((m) => m.id === id);
  // a legendary monster is a whole encounter for heroes of its level (GMG p.40), so it isn't counted against the budget
  const spent = d.monsters.reduce((s, m) => s + (find(m.id)?.legendary ? 0 : levelValue(find(m.id)?.level) * m.count), 0);
  const legends = d.monsters.map((m) => find(m.id)).filter((m) => m?.legendary);
  const minions = d.monsters.filter((m) => find(m.id)?.minion).reduce((s, m) => s + m.count, 0);
  const rating = encounterRating(budget, spent);
  el.append(h('h4', null, 'Encounter builder'),
    h('p', { class: 'muted small' }, `Monster budget = total hero levels: ${heroes.map((a) => `${a.name} ${a.sheet.level || 1}`).join(' + ') || 'no heroes yet'} = ${budget}. Easy ≈ 50%, Standard 100%, Deadly 125%, Very Deadly 150% (GMG p.22).`));
  const meter = h('div', { class: 'meter' });
  const max = budget * 1.6 || 1;
  for (const [n, frac] of DIFFICULTY) meter.append(h('span', { class: 'tick', style: { left: `${(frac * budget / max) * 100}%` }, title: n }, n));
  meter.append(h('div', { class: `fill ${rating.label.replace(/\s/g, '-').toLowerCase()}`, style: { width: `${Math.min(100, (spent / max) * 100)}%` } }));
  el.append(meter, h('div', { class: 'row' }, h('b', null, `${+spent.toFixed(2)} / ${budget}`), h('span', { class: `badge diff ${rating.label.replace(/\s/g, '-').toLowerCase()}` }, rating.label),
    minions ? h('span', { class: 'muted small' }, `+ ${minions} minion${minions > 1 ? 's' : ''} (count a pack of minions as you see fit)`) : null));
  if (legends.length) {
    const avg = heroes.length ? heroes.reduce((s, a) => s + (Number(a.sheet.level) || 1), 0) / heroes.length : 0;
    el.append(h('p', { class: 'muted small' }, ...legends.map((m) => `${m.name} is legendary: a full encounter on its own for level ${m.level} heroes (your party averages ${+avg.toFixed(1)}). Its HP is multiplied by the number of heroes. `)));
  }

  const name = h('input', { value: d.name, onchange: (e) => { d.name = e.target.value; } });
  el.append(field('Name', name));
  const list = h('div', { class: 'enc-list' });
  if (!d.monsters.length) list.append(h('p', { class: 'muted' }, 'Add monsters from the list below or from the Bestiary tab.'));
  d.monsters.forEach((m, i) => {
    const mon = find(m.id);
    list.append(h('div', { class: 'row enc-row' }, h('span', { class: 'grow' }, mon?.name || m.id, h('span', { class: 'muted small' }, ` ${mon?.minion ? 'minion' : `L${mon?.level}`}${mon?.legendary ? ' · legendary' : ''}`)),
      h('button', { onclick: () => { m.count = Math.max(0, m.count - 1); if (!m.count) d.monsters.splice(i, 1); app.rerender(); } }, '−'), h('b', null, m.count),
      h('button', { onclick: () => { m.count++; app.rerender(); } }, '+')));
  });
  const pick = h('input', { placeholder: 'Quick add: type a monster name…', list: 'mon-list' });
  const dl = h('datalist', { id: 'mon-list' }, ...allMonsters(app).map((m) => h('option', { value: m.name }, `L${m.level}`)));
  pick.onchange = () => { const m = allMonsters(app).find((x) => x.name.toLowerCase() === pick.value.toLowerCase()); if (m) { addToDraft(app, m.id); app.rerender(); } };
  el.append(list, pick, dl, h('div', { class: 'row wrap' },
    h('button', { class: 'primary', disabled: !d.monsters.length, onclick: () => app.send('encounter.save', { encounter: d }).then((id) => { d.id = id; toast('Encounter saved'); }).catch(() => {}) }, d.id ? 'Save changes' : 'Save encounter'),
    h('button', { disabled: !d.monsters.length, onclick: () => deploy(app, { ...d }) }, 'Deploy now'),
    h('button', { onclick: () => { app.encDraft = null; app.rerender(); } }, 'New')));

  el.append(h('h4', null, 'Saved encounters'));
  if (!app.state.encounters.length) el.append(h('p', { class: 'muted' }, 'None yet.'));
  for (const e of app.state.encounters) {
    const lv = e.monsters.reduce((s, m) => s + levelValue(find(m.id)?.level) * m.count, 0);
    el.append(h('div', { class: 'enc-saved' },
      h('div', null, h('b', null, e.name), h('span', { class: 'muted small' }, ` · ${e.monsters.map((m) => `${m.count}× ${find(m.id)?.name || m.id}`).join(', ')} · ${encounterRating(budget, lv).label}`)),
      e.notes ? h('div', { class: 'muted small' }, e.notes) : null,
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => deploy(app, e) }, 'Deploy'),
        h('button', { onclick: () => { app.encDraft = JSON.parse(JSON.stringify(e)); app.rerender(); } }, 'Edit'),
        h('button', { class: 'danger', onclick: () => q('encounter.delete', { id: e.id }, app) }, 'Delete'))));
  }
}
function deploy(app, enc) {
  startPlacing(app, `Click where “${enc.name}” should appear${app.placeHidden ? ' (hidden)' : ''}`, (cx, cy) =>
    app.send('encounter.deploy', { sceneId: app.state.scene.id, encounter: enc, x: cx, y: cy, hidden: !!app.placeHidden }).then((ids) => { app.select(ids); toast(`Deployed ${ids.length} monsters — they are selected.`); }).catch(() => {}));
}

// ------------------------------------------------------------------------------ notes
export function renderSession(app, el) {
  const st = app.state;
  const s = st.scene;
  const heroes = Object.values(st.actors).filter((a) => a.type === 'hero');
  const onMap = heroes.filter((a) => Object.values(s?.tokens || {}).some((t) => t.actorId === a.id));
  const hidden = Object.values(s?.tokens || {}).filter((t) => t.hidden);
  const claimed = heroes.filter((a) => a.owner && st.players.some((p) => p.id === a.owner));
  const check = (ok, text, fix) => h('div', { class: `check ${ok ? 'ok' : ''}` }, h('span', { class: 'box' }, ok ? '✓' : ''), h('span', { class: 'grow' }, text), !ok && fix ? fix : null);
  const sceneSel = h('select', null, ...st.scenes.map((x) => h('option', { value: x.id, selected: x.id === st.activeSceneId }, x.name)));
  const recap = h('textarea', { rows: 4, placeholder: 'Previously… (posted to chat when you start)' });
  recap.value = st.recap || '';
  const resetFog = h('input', { type: 'checkbox' });
  const recapCheck = check(!!recap.value.trim(), 'Recap written', null);
  recap.addEventListener('input', () => { const ok = !!recap.value.trim(); recapCheck.classList.toggle('ok', ok); recapCheck.querySelector('.box').textContent = ok ? '✓' : ''; });
  el.append(h('h4', null, st.session?.active ? `Session ${st.session.n} is running` : `Session ${(st.session?.n || 0) + 1}`),
    h('div', { class: 'checklist' },
      check(true, 'Scene', sceneSel),
      check(heroes.length > 0, `${heroes.length} hero${heroes.length === 1 ? '' : 'es'} in the campaign`),
      check(claimed.length === heroes.length && heroes.length > 0, `${claimed.length}/${heroes.length} heroes claimed by a player`, h('button', { class: 'link', onclick: () => app.setTab('hero') }, 'assign')),
      check(onMap.length === heroes.length && heroes.length > 0, `${onMap.length}/${heroes.length} heroes on this map (missing ones are placed when you start)`),
      check(st.encounters.length > 0, `${st.encounters.length} saved encounter${st.encounters.length === 1 ? '' : 's'}`, h('button', { class: 'link', onclick: () => app.setTab('encounters') }, 'build')),
      check(hidden.length > 0, `${hidden.length} hidden monster${hidden.length === 1 ? '' : 's'} staged on this map`, h('button', { class: 'link', onclick: () => app.setTab('bestiary') }, 'stage')),
      check(!!st.settings.voiceUrl, st.settings.voiceUrl ? 'Voice link set' : 'No voice link (optional)'),
      recapCheck),
    recap,
    h('label', { class: 'chk' }, resetFog, 'Start with fresh fog on this map'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'primary big', onclick: () => app.send('session.start', { sceneId: sceneSel.value, recap: recap.value, resetFog: resetFog.checked })
        .then((r) => { toast(`Session ${r.n} started${r.placed ? ` · placed ${r.placed} hero${r.placed > 1 ? 'es' : ''}` : ''}`); app.setTab('chat'); }).catch(() => {}) }, st.session?.active ? 'Restart session' : '▶ Start session'),
      st.session?.active ? h('button', { onclick: () => app.send('session.end', {}).then(() => toast('Session ended — a summary is in the chat')).catch(() => {}) }, 'End session') : null,
      h('a', { class: 'link small', href: `/api/campaigns/${app.cid}/export?key=${encodeURIComponent(app.gmKey)}` }, 'Download backup'),
      h('button', { class: 'link small', onclick: () => restoreFile(app) }, 'Restore from file…')),
    driveBackup(app));
}

function restoreFile(app) {
  const inp = h('input', { type: 'file', accept: '.json,application/json' });
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    if (!confirm(`Replace everything in this table with “${f.name}”? Heroes, maps, monsters and notes go back to how they were in that file. Your GM and player links stay the same.`)) return;
    try {
      const r = await fetch(`/api/campaigns/${app.cid}/restore`, { method: 'POST', headers: { 'x-gm-key': app.gmKey, 'content-type': 'application/json' }, body: await f.text() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      toast('Table restored from the file');
    } catch (e) { toast(`Restore failed: ${e.message}`, 'error'); }
  };
  inp.click();
}

const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
function driveBackup(app) {
  const b = app.state.backup;
  if (!b?.enabled) return h('p', { class: 'small muted backup-line' }, '☁ Google Drive backup is off. To make it automatic, see “Drive backup” in the README.');
  const bad = b.lastError && b.lastErrorAt >= b.lastOk;
  const btn = h('button', { class: 'link small', onclick: async () => {
    btn.disabled = true; btn.textContent = 'Backing up…';
    try {
      const r = await fetch(`/api/campaigns/${app.cid}/backup`, { method: 'POST', headers: { 'x-gm-key': app.gmKey } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'failed');
      toast('Saved to Google Drive');
    } catch (e) { toast(`Backup failed: ${e.message}`, 'error'); }
    btn.disabled = false; btn.textContent = 'Back up now';
  } }, 'Back up now');
  return h('p', { class: `small backup-line ${bad ? 'bad' : 'muted'}` },
    bad ? `☁ Drive backup problem: ${b.lastError} ` : `☁ Saved to Google Drive automatically${b.lastOk ? ` · last ${ago(b.lastOk)}` : ''}. `, btn);
}

export function renderNotes(app, el) {
  renderSession(app, el);
  el.append(app.music.gmPanel());
  const ta = h('textarea', { class: 'notes', rows: 24, value: app.state.notes || '', placeholder: 'Campaign notes, NPC names, plot threads… (only the GM sees this)' });
  const save = debounce(() => q('notes.update', { text: ta.value }, app), 600);
  ta.addEventListener('input', save);
  el.append(h('h4', null, 'GM notes'), ta, h('p', { class: 'muted small' }, 'Autosaves. Players never receive these notes.'));
  const npcs = Object.values(app.state.actors).filter((a) => a.type !== 'hero');
  el.append(h('h4', null, 'Creatures in this campaign'));
  for (const a of npcs) el.append(h('div', { class: 'row' }, h('span', { class: 'grow' }, a.name), h('span', { class: 'muted small' }, a.type)));
}
