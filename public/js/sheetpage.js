// The stand-alone character sheet (/sheet and /sheet/<id>): make a hero on any phone or computer,
// keep it at a private link, level it up step by step, print it, and bring it to a table.
import { h, toast, modal, field, linkify, initKeywords, installTooltips, debounce } from './ui.js';
import { STATS, STAT_ARRAYS, CLASSES } from './nimble.js';
import { buildHero } from './hero.js';
import { renderPrint } from './print.js';
import { createSheetEditor } from './sheeteditor.js';

const main = document.getElementById('main');
const tools = document.getElementById('tools');
const statusEl = document.getElementById('status');
const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);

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

function toolbar() {
  tools.innerHTML = '';
  const share = h('button', { onclick: () => shareMenu() }, '🔗 Share');
  tools.append(
    h('button', { onclick: () => printSheet(), title: 'Print, or save as a PDF' }, '🖨 Print'),
    share,
    h('button', { onclick: () => useAtTable(), title: 'Bring this hero to a game' }, '⚔ Use at a table'));
}

async function uploadPhoto(blob) {
  const r = await fetch(`/api/sheets/${doc.id}/photo`, { method: 'POST', headers: { 'content-type': blob.type || 'image/webp', 'x-edit-key': editKey }, body: blob });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Upload failed');
  return j.url;
}

const editor = createSheetEditor({
  main, get content() { return content; }, getDoc: () => doc, canEdit: () => canEdit, changed: () => changed(), uploadPhoto,
  onRename: (name) => { document.title = `${name} · Nimble sheet`; },
});
function render() { toolbar(); editor.render(); }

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
