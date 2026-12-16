// The stand-alone character sheet (/sheet and /sheet/<id>): make a hero on any phone or computer,
// keep it at a private link, level it up step by step, print it, and bring it to a table.
import { h, toast, modal, field, linkify, initKeywords, installTooltips, debounce } from './ui.js';
import { STATS, SKILLS, STAT_ARRAYS, CLASSES, heroDerived } from './nimble.js';
import { classResources } from './classes.js';
import { pickPhoto } from './photo.js';
import { buildHero, undoLevel, recompute, ARMOR, SHIELDS, armorDefense, SCHOOLS, languageCount } from './hero.js';
import { renderPrint } from './print.js';
import { openLevelUp } from './levelup.js';
import { STAT_COLOR, icon, roughFrame } from './sheetart.js';

const main = document.getElementById('main');
const tools = document.getElementById('tools');
const statusEl = document.getElementById('status');
const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

let content = null;   // { options, spells, glossary }
let doc = null;       // { id, name, img, sheet }
let editKey = '';
let canEdit = false;

// ------------------------------------------------------------------ my heroes (this device)
const mine = () => { try { return JSON.parse(localStorage.getItem('nimble:sheets') || '[]'); } catch { return []; } };
function remember(d, key) {
  const list = mine().filter((x) => x.id !== d.id);
  const prev = mine().find((x) => x.id === d.id);
  list.unshift({ id: d.id, key: key || prev?.key || '', name: d.name, cls: d.sheet?.class || '', level: d.sheet?.level || 1, img: d.img || '' });
  localStorage.setItem('nimble:sheets', JSON.stringify(list.slice(0, 50)));
}
const keyFor = (id) => mine().find((x) => x.id === id)?.key || '';

// ------------------------------------------------------------------ server
async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...(opts.body && !(opts.body instanceof Blob) ? { 'content-type': 'application/json' } : {}), ...(editKey ? { 'x-edit-key': editKey } : {}), ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Something went wrong (${r.status})`);
  return j;
}
let saving = null;
let dirty = false;
const setStatus = (t, cls = '') => { statusEl.textContent = t; statusEl.className = `small ${cls || 'muted'}`; };
const saveSoon = debounce(() => save(), 600);
function changed() { dirty = true; setStatus('Saving…'); saveSoon(); remember(doc); }
async function save() {
  if (!canEdit || !doc) return;
  if (saving) { await saving; }
  dirty = false;
  saving = api(`/api/sheets/${doc.id}`, { method: 'PUT', body: JSON.stringify({ name: doc.name, sheet: doc.sheet, img: doc.img }) })
    .then(() => setStatus(dirty ? 'Saving…' : 'Saved ✓'))
    .catch((e) => { setStatus('Not saved — check your connection', 'bad'); toast(e.message, 'bad'); dirty = true; })
    .finally(() => { saving = null; });
  return saving;
}
window.addEventListener('beforeunload', (e) => { if (dirty) { save(); e.preventDefault(); } });

// ------------------------------------------------------------------ start
async function start() {
  const r = await fetch('/api/content/public');
  content = await r.json();
  initKeywords(content.glossary || {}, content.spells || []);
  installTooltips(() => {});
  const m = location.pathname.match(/^\/sheet\/([A-Za-z0-9]+)/);
  if (!m) return home();
  const id = m[1];
  const params = new URLSearchParams(location.search);
  if (params.get('k')) {
    editKey = params.get('k');
    history.replaceState(null, '', `/sheet/${id}`); // keep the private key out of the address bar and history
  } else editKey = keyFor(id);
  try {
    const j = await api(`/api/sheets/${id}`);
    doc = { id: j.id, name: j.name, img: j.img, sheet: j.sheet };
    canEdit = j.canEdit;
    if (canEdit) remember(doc, editKey);
    else if (editKey) { toast('That edit link is no longer valid — showing the sheet read-only.', 'bad'); editKey = ''; }
    setStatus(canEdit ? 'Saved ✓' : 'Read-only view', canEdit ? 'muted' : 'warn');
    document.title = `${doc.name} · Nimble sheet`;
    render();
  } catch (e) {
    main.innerHTML = '';
    main.append(h('div', { class: 'sp-card' }, h('h2', null, 'Sheet not found'), h('p', { class: 'muted' }, e.message), h('a', { href: '/sheet' }, 'Make a new hero')));
  }
}

// ------------------------------------------------------------------ home: my heroes + create
function home() {
  setStatus('');
  tools.innerHTML = '';
  main.innerHTML = '';
  const list = mine();
  if (list.length) {
    main.append(h('section', { class: 'sp-card' }, h('h2', null, 'Your heroes'),
      h('div', { class: 'sp-heroes' }, ...list.map((x) => h('a', { class: 'sp-hero', href: `/sheet/${x.id}` },
        x.img ? h('img', { src: x.img, alt: '' }) : h('span', { class: 'sp-avatar' }, (x.name || '?')[0]),
        h('span', null, h('b', null, x.name), h('span', { class: 'muted small' }, ` Level ${x.level} ${x.cls}`)),
        h('button', { class: 'icon', title: 'Forget on this device', onclick: (e) => { e.preventDefault(); if (confirm(`Remove ${x.name} from this list? The sheet itself is kept at its link.`)) { localStorage.setItem('nimble:sheets', JSON.stringify(mine().filter((y) => y.id !== x.id))); home(); } } }, '×')))),
      h('p', { class: 'muted small' }, 'These are remembered on this device. To open a hero somewhere else, use “Share → Copy my private link” on its sheet.')));
  }
  main.append(createForm());
}

function cardGrid(items, selected, onPick, render) {
  const grid = h('div', { class: 'sp-cards' });
  const draw = () => {
    grid.innerHTML = '';
    for (const it of items) {
      grid.append(h('button', { type: 'button', class: `sp-pick ${selected() === it.name ? 'on' : ''}`, onclick: () => { onPick(it.name); draw(); } }, ...render(it)));
    }
  };
  draw();
  grid.redraw = draw;
  return grid;
}

function createForm() {
  const opts = content.options;
  const st = { name: '', cls: '', anc: '', bg: '', arr: 'Standard', order: null };
  const box = h('section', { class: 'sp-card sp-create' }, h('h2', null, 'Make a hero'),
    h('p', { class: 'muted' }, 'Pick a few things — the rest of the sheet fills itself in. You can change anything afterwards.'));
  const nameIn = h('input', { placeholder: 'Hero name', maxlength: 60, oninput: (e) => { st.name = e.target.value; } });
  box.append(field('1. Name', nameIn));
  // class
  const clsInfo = h('div', { class: 'sp-info' });
  const showCls = () => {
    const c = opts.classes[st.cls];
    clsInfo.innerHTML = '';
    if (!c) return;
    clsInfo.append(h('p', null, h('b', null, c.name), ` — KEY stats ${c.key.join(' & ')}, Hit Die ${c.hitDie}, starts with ${c.startHp} HP. Saves: ${c.adv} ▲ ${c.dis} ▼.`),
      h('p', { class: 'muted small' }, `Armor: ${c.armor}. Weapons: ${c.weapons}. Gear: ${c.gear}.`),
      h('p', { class: 'small' }, `Subclasses at level 3: ${c.subclasses.map((s) => s.name).join(', ')}.`));
    st.order = null; drawStats();
  };
  box.append(h('h3', null, '2. Class'), cardGrid(Object.values(opts.classes), () => st.cls, (n) => { st.cls = n; showCls(); },
    (c) => [h('b', null, c.name), h('span', { class: 'muted small' }, CLASSES[c.name]?.blurb || ''), h('span', { class: 'tag small' }, `${c.key.join(' · ')} · ${c.hitDie}`)]), clsInfo);
  // ancestry
  const ancInfo = h('div', { class: 'sp-info' });
  const cats = [...new Set(opts.ancestries.map((a) => a.category))];
  box.append(h('h3', null, '3. Ancestry'));
  const ancGrids = [];
  for (const cat of cats) {
    const g = cardGrid(opts.ancestries.filter((a) => a.category === cat), () => st.anc, (n) => {
      st.anc = n; const a = opts.ancestries.find((x) => x.name === n);
      ancInfo.innerHTML = ''; ancInfo.append(h('p', { html: `<b>${a.name}</b> (${a.size}). ${linkify(a.text)}` }));
      ancGrids.forEach((x) => x.redraw());
    }, (a) => [h('b', null, a.name), h('span', { class: 'muted small' }, a.size)]);
    ancGrids.push(g);
    box.append(h('div', { class: 'muted small sp-cat' }, cat), g);
  }
  box.append(ancInfo);
  // background
  const bgInfo = h('div', { class: 'sp-info' });
  box.append(h('h3', null, '4. Background'), cardGrid(opts.backgrounds, () => st.bg, (n) => {
    st.bg = n; const b = opts.backgrounds.find((x) => x.name === n);
    bgInfo.innerHTML = ''; bgInfo.append(h('p', { html: `<b>${b.name}.</b> ${linkify(b.text)}` }));
  }, (b) => [h('b', null, b.name)]), bgInfo);
  // stats
  const statBox = h('div');
  let swapFrom = null;
  function drawStats() {
    statBox.innerHTML = '';
    const c = opts.classes[st.cls] || { key: [] };
    const vals = [...STAT_ARRAYS[st.arr]].sort((a, b) => b - a);
    const order = st.order || [...c.key, ...STATS.filter((s) => !c.key.includes(s))];
    const value = Object.fromEntries(order.map((s, i) => [s, vals[i]]));
    statBox.append(h('div', { class: 'row wrap' }, ...Object.entries(STAT_ARRAYS).map(([k, v]) => h('button', { type: 'button', class: st.arr === k ? 'on' : '', onclick: () => { st.arr = k; drawStats(); } }, `${k} (${v.map(sign).join(', ')})`))),
      h('div', { class: 'sp-statpick' }, ...STATS.map((s) => h('button', { type: 'button', class: `sp-stat ${s} ${swapFrom === s ? 'on' : ''}`, onclick: () => {
        if (!swapFrom) { swapFrom = s; drawStats(); return; }
        const o = [...order]; const i = o.indexOf(swapFrom); const j = o.indexOf(s); [o[i], o[j]] = [o[j], o[i]];
        st.order = o; swapFrom = null; drawStats();
      } }, h('span', null, s), h('b', null, sign(value[s])), c.key.includes(s) ? h('i', { class: 'small' }, 'KEY') : null))),
      h('p', { class: 'muted small' }, swapFrom ? `Now tap the stat to swap with ${swapFrom}.` : 'The highest numbers go on your class KEY stats. Tap two stats to swap them.'));
  }
  drawStats();
  box.append(h('h3', null, '5. Stats'), statBox);
  const go = h('button', { class: 'primary big', type: 'button', onclick: async () => {
    if (!st.cls) return toast('Pick a class first', 'bad');
    if (!st.anc) return toast('Pick an ancestry', 'bad');
    go.disabled = true;
    try {
      const c = opts.classes[st.cls];
      const sheet = buildHero(opts, st.cls, st.anc, st.bg, st.arr, st.order || [...c.key, ...STATS.filter((s) => !c.key.includes(s))]);
      const j = await api('/api/sheets', { method: 'POST', body: JSON.stringify({ name: st.name.trim() || 'New Hero', sheet }) });
      editKey = j.editKey;
      remember({ id: j.id, name: st.name.trim() || 'New Hero', sheet }, j.editKey);
      location.href = `/sheet/${j.id}`;
    } catch (e) { toast(e.message, 'bad'); go.disabled = false; }
  } }, 'Create my hero');
  box.append(h('div', { class: 'sp-go' }, go));
  return box;
}

// ------------------------------------------------------------------ the sheet
function set(path, value) {
  const sh = doc.sheet;
  const before = JSON.parse(JSON.stringify(sh));
  const keys = path.split('.');
  let o = sh;
  for (const k of keys.slice(0, -1)) o = o[k] = o[k] || {};
  o[keys.at(-1)] = value;
  if (path.startsWith('stats.') || path === 'armor' || path === 'shield') recompute(sh, content.options.classes[sh.class], before);
  changed();
  render();
}
const inp = (path, value, attrs = {}) => h('input', { value: value ?? '', disabled: !canEdit, onchange: (e) => set(path, attrs.type === 'number' ? num(e.target.value) : e.target.value), ...attrs });
const nIn = (path, value, attrs = {}) => inp(path, value, { type: 'number', class: 'n', inputmode: 'numeric', ...attrs });

function toolbar() {
  tools.innerHTML = '';
  const share = h('button', { onclick: () => shareMenu() }, '🔗 Share');
  tools.append(
    h('button', { onclick: () => printSheet(), title: 'Print, or save as a PDF' }, '🖨 Print'),
    share,
    h('button', { onclick: () => useAtTable(), title: 'Bring this hero to a game' }, '⚔ Use at a table'));
}

function render() {
  toolbar();
  const y = window.scrollY;
  const sh = doc.sheet;
  const opts = content.options;
  const c = opts.classes[sh.class];
  const d = heroDerived(sh);
  const vars = { ...sh.stats, KEY: d.KEY, LVL: d.LVL };
  main.innerHTML = '';
  if (!canEdit) main.append(h('div', { class: 'sp-ro small' }, 'Read-only view. Only the person with the private link can change this hero.'));

  // --- top
  const photo = h('button', { class: 'sp-photo', disabled: !canEdit, title: canEdit ? 'Change photo' : '', onclick: async () => {
    const url = await pickPhoto({ upload: uploadPhoto }, { title: 'Hero photo', current: doc.img, ring: '#e8c26a' });
    if (url === null) return;
    doc.img = url; changed(); render();
  } }, doc.img ? h('img', { src: doc.img, alt: '' }) : h('span', null, canEdit ? '+ photo' : (doc.name || '?')[0]));
  const nameIn = h('input', { class: 'sp-name', value: doc.name, disabled: !canEdit, maxlength: 60, onchange: (e) => { doc.name = e.target.value.trim() || 'Hero'; document.title = `${doc.name} · Nimble sheet`; changed(); } });
  const sub = sh.subclass ? ` · ${sh.subclass}` : '';
  main.append(h('section', { class: 'sp-card sp-top' }, photo,
    h('div', { class: 'grow' }, nameIn,
      h('div', { class: 'sp-line' }, `Level ${sh.level} ${sh.ancestry} ${sh.class}${sub}`),
      h('div', { class: 'muted small' }, sh.background ? `Background: ${sh.background}` : '')),
    canEdit ? h('div', { class: 'sp-lv' },
      h('button', { class: 'primary big', disabled: sh.level >= 20, onclick: () => openLevelUp(doc.sheet, content, doc.name, (next) => { doc.sheet = next; changed(); render(); }) }, sh.level >= 20 ? 'Level 20!' : `▲ Level up to ${sh.level + 1}`),
      (sh.history || []).length ? h('button', { class: 'link small', onclick: () => {
        if (!confirm(`Undo level ${sh.level}? Features, picks and HP gained at that level are removed.`)) return;
        doc.sheet = undoLevel(sh); changed(); render(); toast(`Back to level ${doc.sheet.level}`);
      } }, `↶ Undo level ${sh.level}`) : null) : null));

  // --- stats & saves: boxes like the Nimble sheet, ▲ diamond above for an advantaged save, ▼ below for disadvantaged
  const dia = (s, kind) => {
    const on = (sh.saves?.[s] || '') === kind;
    return h('button', { class: `sp-dia ${kind === 'adv' ? 'up' : 'down'} ${on ? 'on' : ''}`, disabled: !canEdit,
      title: kind === 'adv' ? 'Advantaged save (▲) — tap to mark' : 'Disadvantaged save (▼) — tap to mark',
      'aria-label': `${s} ${kind === 'adv' ? 'advantaged' : 'disadvantaged'} save${on ? ' (marked)' : ''}`,
      onclick: () => set(`saves.${s}`, on ? '' : kind) });
  };
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('STR')}<span>Stats &amp; saves</span>` }),
    h('div', { class: 'sp-stats' }, ...STATS.map((s, i) => h('div', { class: `sp-shield ${s}`, style: { '--c': STAT_COLOR[s] } },
      dia(s, 'adv'),
      h('div', { class: 'sq' }, h('span', { class: 'fr', html: roughFrame(STAT_COLOR[s], 11 + i) }),
        nIn(`stats.${s}`, sh.stats[s], { min: -5, max: 10, 'aria-label': s }),
        (sh.keyStats || []).includes(s) ? h('i', { class: 'key' }, 'KEY') : null),
      h('span', { class: 'lbl', html: `${icon(s)}<b>${s}</b>` }),
      dia(s, 'dis')))),
    h('p', { class: 'muted small' }, 'Tap ▲ above a stat for an advantaged save, ▼ below it for a disadvantaged one.')));

  // --- vitals
  const res = classResources(sh, vars);
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('WIL')}<span>Health &amp; defense</span>` }),
    h('div', { class: 'sp-vitals' },
      h('label', { class: 'sp-v big' }, h('span', null, 'HP'), h('div', { class: 'row' }, nIn('hp', sh.hp), h('span', null, '/'), nIn('maxHp', sh.maxHp))),
      h('label', { class: 'sp-v' }, h('span', null, 'Temp HP'), nIn('tempHp', sh.tempHp)),
      h('label', { class: 'sp-v' }, h('span', null, 'Wounds'), h('div', { class: 'row' }, nIn('wounds', sh.wounds), h('span', null, '/'), nIn('maxWounds', sh.maxWounds))),
      h('label', { class: 'sp-v' }, h('span', null, `Hit Dice (${sh.hitDie})`), h('div', { class: 'row' }, nIn('hitDice', sh.hitDice), h('span', null, '/'), nIn('maxHitDice', sh.maxHitDice))),
      h('label', { class: 'sp-v' }, h('span', null, 'Defense'), nIn('defense', sh.defense)),
      h('label', { class: 'sp-v' }, h('span', null, 'Initiative'), inp('initiativeBonus', sh.initiativeBonus === '' || sh.initiativeBonus == null ? '' : sh.initiativeBonus, { class: 'n', placeholder: sign(sh.stats.DEX), title: 'Blank = your DEX' })),
      h('label', { class: 'sp-v' }, h('span', null, 'Speed'), nIn('speed', sh.speed)),
      h('label', { class: 'sp-v' }, h('span', null, 'Size'), h('select', { disabled: !canEdit, onchange: (e) => set('size', e.target.value) }, ...['tiny', 'small', 'medium', 'large', 'huge'].map((z) => h('option', { value: z, selected: sh.size === z }, z)))),
      sh.maxMana || c?.mana ? h('label', { class: 'sp-v' }, h('span', null, 'Mana'), h('div', { class: 'row' }, nIn('mana', sh.mana), h('span', null, '/'), nIn('maxMana', sh.maxMana))) : null,
      sh.spellTier ? h('div', { class: 'sp-v' }, h('span', null, 'Spell tier'), h('b', null, sh.spellTier)) : null),
    h('div', { class: 'row wrap sp-armor' },
      field('Armor', h('select', { disabled: !canEdit, onchange: (e) => set('armor', e.target.value) }, ...Object.keys(ARMOR).map((k) => h('option', { value: k, selected: (sh.armor || '') === k }, k || 'No armor')))),
      field('Shield', h('select', { disabled: !canEdit, onchange: (e) => set('shield', e.target.value) }, ...Object.keys(SHIELDS).map((k) => h('option', { value: k, selected: (sh.shield || '') === k }, k || 'No shield')))),
      h('span', { class: 'muted small' }, `Armor + shield give ${armorDefense(sh) + (sh.defenseBonus || 0)} Defense.`)),
    res.length ? h('div', { class: 'sp-res' }, ...res.map((r) => h('span', { class: 'tag' }, `${r.label}${r.max != null ? `: ${r.max}` : ''}${r.die ? ` (d${r.die})` : ''}${r.formula ? ` ${r.formula}` : ''}`))) : null));

  // --- skills
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('INT')}<span>Skills</span>` }),
    h('p', { class: 'muted small' }, 'Total = stat + points. Points come from your ancestry, background and one each level.'),
    h('div', { class: 'sp-skills' }, ...SKILLS.map(([name, stat]) => h('div', { class: `sp-skill ${stat}`, style: { '--c': STAT_COLOR[stat] } },
      h('span', { class: 'nm' }, h('span', { class: 'badge', html: icon(stat) }), name),
      nIn(`skills.${name}`, sh.skills?.[name] || 0, { title: 'Skill points' }),
      h('b', null, sign(d.skill(name))))))));

  // --- attacks
  const listEditor = (key, cols, blank) => {
    const arr = sh[key] || [];
    return h('div', { class: 'sp-list' }, ...arr.map((it, i) => h('div', { class: 'row sp-li' },
      ...cols.map(([k, ph, cls]) => h('input', { class: cls || '', placeholder: ph, value: it[k] ?? '', disabled: !canEdit, onchange: (e) => { arr[i][k] = cls === 'n' ? num(e.target.value) : e.target.value; changed(); render(); } })),
      canEdit ? h('button', { class: 'icon', title: 'Remove', onclick: () => { arr.splice(i, 1); changed(); render(); } }, '×') : null)),
    canEdit ? h('button', { class: 'link', onclick: () => { sh[key] = [...arr, { ...blank }]; changed(); render(); } }, '+ add') : null);
  };
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('STR')}<span>Attacks</span>` }),
    listEditor('attacks', [['name', 'Weapon'], ['formula', 'Damage', 'w-formula'], ['notes', 'Notes']], { name: '', formula: '1d6+STR', notes: '' })));

  // --- abilities
  const ab = sh.abilities || [];
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('swirl')}<span>Abilities</span>` }),
    h('div', { class: 'sp-abil' }, ...ab.map((a, i) => h('details', { open: ab.length < 6 },
      h('summary', null, h('b', null, a.name), a.level ? h('span', { class: 'tag small' }, `L${a.level}`) : null, a.from ? h('span', { class: 'muted small' }, ` ${a.from}`) : null,
        canEdit ? h('button', { class: 'icon', title: 'Remove', onclick: (e) => { e.preventDefault(); if (confirm(`Remove “${a.name}”?`)) { ab.splice(i, 1); changed(); render(); } } }, '×') : null),
      h('div', { class: 'small', html: linkify(a.text || '') })))),
    canEdit ? h('button', { class: 'link', onclick: () => addAbility() }, '+ add an ability') : null));

  // --- spells
  if ((sh.schools || []).length || (sh.spells || []).length || sh.spellTier) {
    const known = new Set(sh.schools || []);
    const castable = (content.spells || []).filter((s) => known.has(s.school) && (s.tier || 0) <= (sh.spellTier || 0));
    const learned = (sh.spells || []).map((x) => (content.spells || []).find((s) => s.name === x.name) || x);
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('spark')}<span>Magic</span>` }),
      h('div', { class: 'row wrap' }, h('span', { class: 'muted small' }, 'Schools:'), ...SCHOOLS.map((s) => h('label', { class: `chk school ${s}` },
        h('input', { type: 'checkbox', checked: known.has(s), disabled: !canEdit, onchange: (e) => { const x = new Set(sh.schools || []); e.target.checked ? x.add(s) : x.delete(s); set('schools', [...x]); } }), s))),
      h('p', { class: 'muted small' }, `You can cast cantrips${sh.spellTier ? ` and spells up to tier ${sh.spellTier}` : ''} from your schools: ${castable.length} spells.${sh.maxMana ? ` Spell save DC ${d.saveDC}.` : ''}`),
      learned.length ? h('div', null, h('b', { class: 'small' }, 'Utility spells: '), ...learned.map((s) => h('span', { class: 'tag' }, s.name))) : null,
      h('details', null, h('summary', { class: 'small' }, 'Show the spells'), h('div', { class: 'sp-spells' }, ...castable.map((s) => h('div', { class: 'small' },
        h('b', null, s.name), h('span', { class: 'muted' }, ` ${s.school} · ${s.tier ? `tier ${s.tier}` : 'cantrip'} · ${s.actions}`), h('div', { html: linkify(s.text) })))))));
  }

  // --- gear
  const used = (sh.inventory || []).reduce((n, it) => n + num(it.slots, 1), 0);
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('gem')}<span>Items &amp; equipment</span>` }),
    h('p', { class: `small ${used > d.slots ? 'bad' : 'muted'}` }, `${used} of ${d.slots} inventory slots used (10 + STR).`),
    listEditor('inventory', [['name', 'Item'], ['slots', 'Slots', 'n']], { name: '', slots: 1 }),
    h('div', { class: 'row wrap' }, field('Gold', nIn('gold', sh.gold)),
      field(`Languages (you know ${languageCount(sh)})`, inp('languages', sh.languages, { placeholder: 'Common', class: 'grow' })))));

  // --- notes + level history
  main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('INT')}<span>Notes</span>` }),
    h('textarea', { rows: 5, disabled: !canEdit, placeholder: 'Looks, story, bonds, loot…', onchange: (e) => set('notes', e.target.value) }, sh.notes || ''),
    (sh.history || []).length ? h('details', null, h('summary', { class: 'small' }, 'Level history'),
      h('ul', { class: 'small' }, ...(sh.history || []).map((x) => h('li', null, `Level ${x.level}: +${x.hp} HP (${x.hpMode === 'roll' ? 'rolled' : 'flat'})${x.skill ? `, +1 ${x.skill}` : ''}${x.move ? `, moved a point ${x.move.from} → ${x.move.to}` : ''}${Array.isArray(x.notes) && x.notes.length ? `; ${x.notes.join('; ')}` : ''}`)))) : null));
  window.scrollTo(0, y);
}

async function uploadPhoto(blob) {
  const r = await fetch(`/api/sheets/${doc.id}/photo`, { method: 'POST', headers: { 'content-type': blob.type || 'image/webp', 'x-edit-key': editKey }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Upload failed');
  return j.url;
}

function addAbility() {
  const n = h('input', { placeholder: 'Name' });
  const t = h('textarea', { rows: 4, placeholder: 'What it does' });
  modal('Add an ability', h('div', { class: 'stack' }, field('Name', n), field('Text', t)), [{ label: 'Add', primary: true, onClick: () => {
    if (!n.value.trim()) return false;
    doc.sheet.abilities = [...(doc.sheet.abilities || []), { name: n.value.trim(), text: t.value.trim() }];
    changed(); render();
  } }]);
}

// ------------------------------------------------------------------ share / print / table
function shareMenu() {
  const base = `${location.origin}/sheet/${doc.id}`;
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { prompt('Copy this link:', text); }
  };
  modal('Share this hero', h('div', { class: 'stack' },
    h('p', null, h('b', null, 'Read-only link'), h('br'), h('span', { class: 'muted small' }, 'Anyone with it can see the sheet, but not change it. Good for your GM.')),
    h('div', { class: 'row' }, h('input', { value: base, readonly: true, class: 'grow' }), h('button', { onclick: () => copy(base, 'Read-only link') }, 'Copy')),
    canEdit ? h('p', null, h('b', null, 'Your private link'), h('br'), h('span', { class: 'muted small' }, 'Opens this hero for editing on any device. Keep it to yourself, like a password.')) : null,
    canEdit ? h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => copy(`${base}?k=${editKey}`, 'Private link') }, 'Copy my private link')) : null,
    h('p', { class: 'muted small' }, 'Tip: “Print → Save as PDF” gives you a paper copy.')), []);
}

function printSheet() {
  renderPrint(document.getElementById('print'), doc, content);
  setTimeout(() => window.print(), 50);
}

function useAtTable() {
  const code = h('input', { placeholder: 'KQ7-4PX', autocomplete: 'off', maxlength: 12 });
  const err = h('p', { class: 'bad small', hidden: true });
  modal('Use this hero at a table', h('div', { class: 'stack' },
    h('p', { class: 'muted small' }, 'Enter the table code from your GM. The table opens with this hero ready to add, and your photo comes along.'),
    field('Table code', code), err,
    h('p', { class: 'muted small' }, 'Already at a table? On its Hero tab press “⤒ From a sheet link” and paste the read-only link.')), [
    { label: 'Open the table', primary: true, onClick: () => {
      const v = code.value.replace(/[^a-z0-9]/gi, '');
      if (!v) return false;
      fetch(`/api/join/${encodeURIComponent(v)}`).then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { toast(j.error || 'No table with that code', 'bad'); return; }
        if (dirty) await save();
        location.href = `/c/${j.cid}?hero=${doc.id}`;
      });
      return true;
    } }]);
}

start().catch((e) => { main.innerHTML = ''; main.append(h('p', { class: 'bad' }, `Could not load: ${e.message}`)); });
