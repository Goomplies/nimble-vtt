// Nimble Character Maker: build heroes step by step (or roll a random one), keep them on this computer,
// edit and level them up, print them Nimble-style, save PDFs, and export hero files for any table.
// Runs on the website (/maker) and inside the offline desktop app (same files).
import { h, toast, modal, field, linkify, initKeywords, installTooltips, debounce, esc } from './ui.js';
import { STATS, SKILLS, STAT_ARRAYS, CLASSES, heroDerived } from './nimble.js';
import { buildHero, levelUp, FLAT_HP, languageCount } from './hero.js';
import { openLevelUp } from './levelup.js';
import { renderPrint } from './print.js';
import { createSheetEditor } from './sheeteditor.js';
import { pickPhoto } from './photo.js';
import { randomHero, randomName, randomLook, randomLevelChoices, makeRng } from './random.js';
import { STAT_COLOR, icon, roughFrame } from './sheetart.js';

const main = document.getElementById('main');
const tools = document.getElementById('tools');
const statusEl = document.getElementById('status');
const app = window.nimbleMaker || null; // set by the desktop app (Save PDF, file dialogs)
const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
const FORMAT = 'nimble-vtt-hero';
let content = null;

// ------------------------------------------------------------------ storage (this computer)
const KEY = 'nimble:maker:heroes';
const all = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
function store(doc) {
  const list = all();
  list[doc.id] = { ...doc, updatedAt: Date.now() };
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch {
    toast('Could not save — this computer’s storage is full. Export some heroes to files and delete them here.', 'bad');
    return false;
  }
}
function remove(id) { const list = all(); delete list[id]; localStorage.setItem(KEY, JSON.stringify(list)); }
const setStatus = (t, cls = '') => { statusEl.textContent = t; statusEl.className = `small ${cls || 'muted'}`; };

// ------------------------------------------------------------------ routing (#/, #/new, #/hero/<id>)
function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [view, id] = hash.split('/');
  window.scrollTo(0, 0);
  if (view === 'new') return wizard();
  if (view === 'hero' && all()[id]) return heroView(id);
  return home();
}
window.addEventListener('hashchange', route);
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

async function start() {
  const r = await fetch('/api/content/public');
  content = await r.json();
  initKeywords(content.glossary || {}, content.spells || []);
  installTooltips(() => {});
  if (app) document.body.classList.add('in-app');
  route();
}

function topButtons(...btns) { tools.innerHTML = ''; tools.append(...btns.filter(Boolean)); }

// ------------------------------------------------------------------ home
function home() {
  document.title = 'Nimble Character Maker';
  setStatus('');
  topButtons(h('button', { onclick: () => importFile() }, '⤒ Import a hero file'));
  main.innerHTML = '';
  const heroes = Object.values(all()).sort((a, b) => b.updatedAt - a.updatedAt);
  main.append(h('section', { class: 'mk-hero-banner' },
    h('h1', null, 'Make a hero'),
    h('p', null, 'Walk through the steps with every option explained, or roll a random hero in one click. Everything stays on this computer; print it, save it as a PDF, or export it for any Nimble VTT table.'),
    h('div', { class: 'mk-actions' },
      h('button', { class: 'mk-action', onclick: () => go('#/new') },
        h('span', { class: 'mk-action-ic', html: icon('swirl') }), h('b', null, 'Guided hero'), h('span', null, 'Step by step: class, ancestry, background, stats, level.')),
      h('button', { class: 'mk-action', onclick: () => randomDialog() },
        h('span', { class: 'mk-action-ic', html: icon('spark') }), h('b', null, 'Random hero'), h('span', null, 'A complete hero in one roll — pick a class or level if you like.')))));
  if (heroes.length) {
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('gem')}<span>Your heroes (${heroes.length})</span>` }),
      h('div', { class: 'mk-grid' }, ...heroes.map(heroCard))));
  } else {
    main.append(h('p', { class: 'muted mk-empty' }, 'No heroes yet. Your first one is two clicks away.'));
  }
}

function heroCard(doc) {
  const sh = doc.sheet || {};
  return h('a', { class: 'mk-card', href: `#/hero/${doc.id}` },
    h('div', { class: 'mk-card-top' },
      doc.img ? h('img', { src: doc.img, alt: '' }) : h('span', { class: 'mk-avatar' }, (doc.name || '?')[0]),
      h('div', null, h('b', null, doc.name), h('div', { class: 'small muted' }, `Level ${sh.level || 1} ${sh.ancestry || ''} ${sh.class || ''}`),
        sh.subclass ? h('div', { class: 'small muted' }, sh.subclass) : null)),
    h('div', { class: 'mk-mini-stats' }, ...STATS.map((s) => h('span', { style: { '--c': STAT_COLOR[s] } }, h('i', null, s), sign(sh.stats?.[s] ?? 0)))),
    h('div', { class: 'small muted' }, `HP ${sh.maxHp ?? '?'} · Defense ${sh.defense ?? '?'}${sh.maxMana ? ` · Mana ${sh.maxMana}` : ''}`));
}

// ------------------------------------------------------------------ random hero
function randomDialog() {
  const opts = content.options;
  const clsSel = h('select', null, h('option', { value: '' }, 'Any class'), ...Object.keys(opts.classes).map((c) => h('option', { value: c }, c)));
  const ancSel = h('select', null, h('option', { value: '' }, 'Any ancestry'), ...opts.ancestries.map((a) => h('option', { value: a.name }, a.name)));
  const lvl = h('input', { type: 'range', min: 1, max: 20, value: 1 });
  const lvlOut = h('b', null, '1');
  lvl.oninput = () => { lvlOut.textContent = lvl.value; };
  const preview = h('div', { class: 'mk-roll' });
  let rolled = null;
  const roll = () => {
    rolled = randomHero(opts, content.spells, { className: clsSel.value || undefined, ancestry: ancSel.value || undefined, level: Number(lvl.value) });
    preview.innerHTML = '';
    const sh = rolled.sheet;
    preview.append(h('div', { class: 'mk-roll-head' }, h('b', null, rolled.name), h('span', null, `Level ${sh.level} ${sh.ancestry} ${sh.class}${sh.subclass ? ` · ${sh.subclass}` : ''}`)),
      h('div', { class: 'small muted' }, `Background: ${sh.background || '—'}`),
      h('div', { class: 'mk-mini-stats' }, ...STATS.map((s) => h('span', { style: { '--c': STAT_COLOR[s] } }, h('i', null, s), sign(sh.stats[s])))),
      h('div', { class: 'small' }, `HP ${sh.maxHp} · Defense ${sh.defense} · Hit Dice ${sh.maxHitDice}${sh.hitDie}${sh.maxMana ? ` · Mana ${sh.maxMana}` : ''}`),
      (sh.picks || []).length ? h('div', { class: 'small' }, `Picks: ${sh.picks.map((p) => p.name).join(', ')}`) : null,
      h('div', { class: 'small muted' }, sh.notes));
  };
  roll();
  modal('🎲 Random hero', h('div', { class: 'stack' },
    h('div', { class: 'row wrap' }, field('Class', clsSel), field('Ancestry', ancSel)),
    h('label', { class: 'field' }, h('span', null, 'Level'), h('div', { class: 'row' }, lvl, lvlOut)),
    h('div', { class: 'row' }, h('button', { onclick: roll }, '🎲 Roll again')),
    preview,
    h('p', { class: 'muted small' }, 'Above level 1 the choices for each level (subclass, picks, stat increases) are made for you; you can undo levels and choose again on the sheet.')), [
    { label: 'Cancel', onClick: () => {} },
    { label: 'Keep this hero', primary: true, onClick: () => {
      const doc = { id: newId(), name: rolled.name, img: '', sheet: rolled.sheet, createdAt: Date.now() };
      if (store(doc)) { toast(`${doc.name} is ready!`); go(`#/hero/${doc.id}`); }
    } }]);
  [clsSel, ancSel].forEach((x) => { x.onchange = roll; });
  lvl.onchange = roll;
}

// ------------------------------------------------------------------ guided wizard
const STEPS = [
  { id: 'name', title: 'Name & look', icon: 'INT' },
  { id: 'class', title: 'Class', icon: 'STR' },
  { id: 'ancestry', title: 'Ancestry', icon: 'WIL' },
  { id: 'background', title: 'Background', icon: 'swirl' },
  { id: 'stats', title: 'Stats', icon: 'DEX' },
  { id: 'level', title: 'Level', icon: 'spark' },
  { id: 'review', title: 'Review', icon: 'gem' },
];

function wizard() {
  document.title = 'New hero · Nimble Character Maker';
  const opts = content.options;
  const st = { step: 0, name: '', img: '', notes: '', cls: '', anc: '', bg: '', arr: 'Standard', order: null, level: 1, levelMode: 'guided', swapFrom: null };
  setStatus('');
  topButtons(h('button', { onclick: () => { if (confirm('Leave this hero unfinished?')) go('#/'); } }, '← My heroes'),
    h('button', { title: 'Fill every step at random (you can still change anything)', onclick: () => {
      const r = makeRng(Date.now());
      const p = (a) => a[Math.floor(r() * a.length)];
      st.name = st.name || randomName(r); st.notes = st.notes || randomLook(r);
      st.cls = p(Object.keys(opts.classes)); st.anc = p(opts.ancestries.map((a) => a.name)); st.bg = p(opts.backgrounds.map((b) => b.name));
      st.arr = p(Object.keys(STAT_ARRAYS)); st.order = null; STEPS.forEach((_, i) => seen.add(i)); st.step = STEPS.length - 1; draw();
    } }, '🎲 Randomize all'));
  main.innerHTML = '';
  const rail = h('nav', { class: 'mk-rail' });
  const body = h('section', { class: 'sp-card mk-step' });
  const side = h('aside', { class: 'sp-card mk-side' });
  main.append(h('div', { class: 'mk-wizard' }, rail, body, side));

  const orderFor = () => {
    const c = opts.classes[st.cls] || { key: [] };
    return st.order || [...c.key, ...STATS.filter((s) => !c.key.includes(s))];
  };
  const preview = () => (st.cls && st.anc ? buildHero(opts, st.cls, st.anc, st.bg, st.arr, orderFor()) : null);
  const seen = new Set([0]);
  const done = (i) => seen.has(i) && i !== st.step && [!!st.name.trim(), !!st.cls, !!st.anc, !!st.bg, !!st.cls, true, false][i];
  const next = () => { st.step = Math.min(STEPS.length - 1, st.step + 1); draw(); window.scrollTo(0, 0); };
  const back = () => { st.step = Math.max(0, st.step - 1); draw(); window.scrollTo(0, 0); };
  const dice = (title, fn) => h('button', { class: 'mk-dice', title, onclick: () => { fn(); draw(); } }, '🎲');

  function cards(items, selected, onPick, render, cls = '') {
    return h('div', { class: `sp-cards mk-cards ${cls}` }, ...items.map((it) => h('button', { type: 'button', class: `sp-pick ${selected === it.name ? 'on' : ''}`, onclick: () => { onPick(it.name); draw(); } }, ...render(it))));
  }

  function draw() {
    seen.add(st.step);
    // rail
    rail.innerHTML = '';
    STEPS.forEach((s, i) => rail.append(h('button', { class: `mk-railstep ${i === st.step ? 'on' : ''} ${done(i) ? 'done' : ''}`, onclick: () => { st.step = i; draw(); } },
      h('span', { class: 'n' }, done(i) && i !== st.step ? '✓' : String(i + 1)), h('span', { class: 'mk-rail-ic', html: icon(s.icon) }), s.title)));
    body.innerHTML = '';
    side.innerHTML = '';
    const step = STEPS[st.step];
    body.append(h('div', { class: 'mk-step-head' }, h('span', { class: 'mk-step-n' }, `Step ${st.step + 1} of ${STEPS.length}`), h('h2', null, step.title)));
    ({ name: stepName, class: stepClass, ancestry: stepAncestry, background: stepBackground, stats: stepStats, level: stepLevel, review: stepReview })[step.id]();
    // footer
    body.append(h('div', { class: 'mk-nav' },
      st.step ? h('button', { onclick: back }, '← Back') : h('span'),
      st.step < STEPS.length - 1 ? h('button', { class: 'primary big', onclick: next }, 'Next →') : null));
    drawSide();
  }

  function drawSide() {
    const sh = preview();
    side.append(h('h3', { html: `${icon('gem')}<span>Your hero so far</span>` }));
    side.append(h('div', { class: 'mk-side-name' }, st.img ? h('img', { src: st.img, alt: '' }) : null, h('b', null, st.name || 'Unnamed hero')),
      h('div', { class: 'small' }, [st.anc, st.cls].filter(Boolean).join(' ') || 'Pick a class and an ancestry'),
      st.bg ? h('div', { class: 'small muted' }, `Background: ${st.bg}`) : null);
    if (!sh) return;
    const d = heroDerived(sh);
    side.append(h('div', { class: 'mk-mini-stats' }, ...STATS.map((s) => h('span', { style: { '--c': STAT_COLOR[s] } }, h('i', null, `${s}${sh.saves[s] === 'adv' ? ' ▲' : sh.saves[s] === 'dis' ? ' ▼' : ''}`), sign(sh.stats[s])))),
      h('dl', { class: 'mk-facts' },
        h('dt', null, 'HP'), h('dd', null, sh.maxHp), h('dt', null, 'Defense'), h('dd', null, sh.defense),
        h('dt', null, 'Initiative'), h('dd', null, sign(d.initiative)), h('dt', null, 'Speed'), h('dd', null, sh.speed),
        h('dt', null, 'Hit Die'), h('dd', null, sh.hitDie), h('dt', null, 'Size'), h('dd', null, sh.size),
        h('dt', null, 'Slots'), h('dd', null, d.slots), h('dt', null, 'Languages'), h('dd', null, languageCount(sh))),
      h('div', { class: 'mk-side-skills' }, ...SKILLS.map(([n, s]) => h('span', { style: { '--c': STAT_COLOR[s] } }, n, h('b', null, sign(d.skill(n)))))));
  }

  // --- 1. name
  function stepName() {
    body.append(h('p', { class: 'mk-lead' }, 'Every Nimble hero is a few big choices: a class (what you do), an ancestry (what you are), a background (where you come from), and a stat array. Start with a name — or roll one.'));
    const nameIn = h('input', { class: 'mk-big-input', value: st.name, placeholder: 'Hero name', maxlength: 60, oninput: (e) => { st.name = e.target.value; side.querySelector('.mk-side-name b').textContent = st.name || 'Unnamed hero'; rail.children[0].classList.toggle('done', !!st.name.trim()); } });
    body.append(h('div', { class: 'row' }, nameIn, dice('Random name', () => { st.name = randomName(); })));
    const photo = h('button', { class: 'sp-photo', title: 'Add a picture (optional)', onclick: async () => {
      const url = await pickPhoto({ upload: blobToDataUrl }, { title: 'Hero picture', current: st.img, ring: '#8c7a5e' });
      if (url !== null) { st.img = url; draw(); }
    } }, st.img ? h('img', { src: st.img, alt: '' }) : h('span', null, '+ picture'));
    body.append(h('div', { class: 'row mk-gap' }, photo, h('div', { class: 'grow' },
      h('label', { class: 'field' }, h('span', null, 'Looks, personality, story (optional)'),
        h('div', { class: 'row' }, h('textarea', { rows: 3, placeholder: 'Has a crooked grin and hums when nervous…', oninput: (e) => { st.notes = e.target.value; } }, st.notes),
          dice('Random look and quirk', () => { st.notes = randomLook(); }))))));
  }

  // --- 2. class
  function stepClass() {
    body.append(h('p', { class: 'mk-lead' }, 'Your class is what your hero does in a fight and out of it. It decides your KEY stats, your Hit Die and starting HP, your saves, your gear, and the features you gain as you level up.'),
      h('div', { class: 'row mk-gap' }, dice('Random class', () => { st.cls = pickOne(Object.keys(opts.classes)); st.order = null; }), h('span', { class: 'muted small' }, 'Not sure? Roll one.')));
    body.append(cards(Object.values(opts.classes), st.cls, (n) => { st.cls = n; st.order = null; },
      (c) => [h('b', null, c.name), h('span', { class: 'small muted' }, CLASSES[c.name]?.blurb || ''),
        h('span', { class: 'mk-keys' }, ...c.key.map((k) => h('i', { style: { '--c': STAT_COLOR[k] } }, k)), h('i', { class: 'hd' }, c.hitDie))]));
    const c = opts.classes[st.cls];
    if (c) {
      body.append(h('div', { class: 'mk-detail' },
        h('h3', null, c.name), h('p', { class: 'mk-blurb' }, CLASSES[c.name]?.blurb || ''),
        h('dl', { class: 'mk-facts wide' },
          h('dt', null, 'KEY stats'), h('dd', null, c.key.join(' and ')),
          h('dt', null, 'Hit Die · starting HP'), h('dd', null, `${c.hitDie} · ${c.startHp} HP`),
          h('dt', null, 'Saves'), h('dd', null, `${c.adv} ▲ advantaged, ${c.dis} ▼ disadvantaged`),
          h('dt', null, 'Armor'), h('dd', null, c.armor), h('dt', null, 'Weapons'), h('dd', null, c.weapons),
          h('dt', null, 'Starting gear'), h('dd', null, c.gear),
          c.mana ? h('dt', null, 'Mana') : null, c.mana ? h('dd', null, c.mana) : null),
        h('h4', null, 'At level 1'),
        ...(c.levels['1'] || []).map((f) => h('p', null, h('b', null, `${f.name}. `), h('span', { html: linkify(f.text) }))),
        h('h4', null, 'Subclasses (choose one at level 3)'),
        ...c.subclasses.map((s) => h('p', { class: 'small' }, h('b', null, `${s.name}. `), (s.text || s.notes || '').slice(0, 240), (s.text || '').length > 240 ? '…' : ''))));
    }
  }

  // --- 3. ancestry
  function stepAncestry() {
    body.append(h('p', { class: 'mk-lead' }, 'Your ancestry is what you are: your size, and a trait or two that make your people special.'),
      h('div', { class: 'row mk-gap' }, dice('Random ancestry', () => { st.anc = pickOne(opts.ancestries.map((a) => a.name)); }), h('span', { class: 'muted small' }, 'Common ancestries are the most widespread; exotic ones are rare.')));
    for (const cat of [...new Set(opts.ancestries.map((a) => a.category))]) {
      body.append(h('h4', null, cat), cards(opts.ancestries.filter((a) => a.category === cat), st.anc, (n) => { st.anc = n; }, (a) => [h('b', null, a.name), h('span', { class: 'small muted' }, a.size)], 'small'));
    }
    const a = opts.ancestries.find((x) => x.name === st.anc);
    if (a) body.append(h('div', { class: 'mk-detail' }, h('h3', null, a.name), h('p', { class: 'small muted' }, `Size: ${a.size} · ${a.category}`), h('p', { html: linkify(a.text) })));
  }

  // --- 4. background
  function stepBackground() {
    body.append(h('p', { class: 'mk-lead' }, 'Your background is where you come from and what you did before adventuring. It gives you a talent the others don’t have.'),
      h('div', { class: 'row mk-gap' }, dice('Random background', () => { st.bg = pickOne(opts.backgrounds.map((b) => b.name)); })));
    body.append(cards(opts.backgrounds, st.bg, (n) => { st.bg = n; }, (b) => [h('b', null, b.name), h('span', { class: 'small muted' }, firstSentence(b.text))], 'small'));
    const b = opts.backgrounds.find((x) => x.name === st.bg);
    if (b) body.append(h('div', { class: 'mk-detail' }, h('h3', null, b.name), h('p', { html: linkify(b.text) })));
  }

  // --- 5. stats
  function stepStats() {
    const c = opts.classes[st.cls] || { key: [] };
    body.append(h('p', { class: 'mk-lead' }, 'Four stats: STR (might), DEX (speed and aim), INT (knowledge and magic), WIL (willpower and presence). Pick an array; the highest numbers go on your class’s KEY stats. Tap two stats to swap them.'));
    body.append(h('div', { class: 'mk-arrays' }, ...Object.entries(STAT_ARRAYS).map(([k, v]) => h('button', { class: `mk-array ${st.arr === k ? 'on' : ''}`, onclick: () => { st.arr = k; draw(); } },
      h('b', null, k), h('span', null, v.map(sign).join('  ')), h('i', { class: 'small' }, { Standard: 'Two strong stats, one weak spot.', Balanced: 'Good at most things.', 'Min-Max': 'One great stat, two weak ones.' }[k] || ''))),
    dice('Random array', () => { st.arr = pickOne(Object.keys(STAT_ARRAYS)); })));
    const vals = [...STAT_ARRAYS[st.arr]].sort((a, b) => b - a);
    const order = orderFor();
    const value = Object.fromEntries(order.map((s, i) => [s, vals[i]]));
    const sh = preview();
    body.append(h('div', { class: 'sp-stats mk-statpick' }, ...STATS.map((s, i) => h('button', { class: `sp-shield ${s} ${st.swapFrom === s ? 'swapping' : ''}`, style: { '--c': STAT_COLOR[s] }, onclick: () => {
      if (!st.swapFrom) { st.swapFrom = s; draw(); return; }
      const o = [...order]; const a = o.indexOf(st.swapFrom); const b = o.indexOf(s); [o[a], o[b]] = [o[b], o[a]];
      st.order = o; st.swapFrom = null; draw();
    } },
      h('span', { class: `sp-dia up ${sh?.saves[s] === 'adv' ? 'on' : ''}` }),
      h('div', { class: 'sq' }, h('span', { class: 'fr', html: roughFrame(STAT_COLOR[s], 11 + i) }), h('span', { class: 'mk-statval' }, sign(value[s])), c.key.includes(s) ? h('i', { class: 'key' }, 'KEY') : null),
      h('span', { class: 'lbl', html: `${icon(s)}<b>${s}</b>` }),
      h('span', { class: `sp-dia down ${sh?.saves[s] === 'dis' ? 'on' : ''}` })))),
    h('p', { class: 'muted small' }, st.swapFrom ? `Now tap the stat to swap with ${st.swapFrom}.` : `▲ means advantage on that save, ▼ disadvantage (from your class).`));
  }

  // --- 6. level
  function stepLevel() {
    body.append(h('p', { class: 'mk-lead' }, 'Most games start at level 1. Making a hero for a later adventure, or an NPC? Start higher and either choose every level yourself or let the maker choose.'));
    const out = h('b', { class: 'mk-levelout' }, String(st.level));
    const range = h('input', { type: 'range', min: 1, max: 20, value: st.level, oninput: (e) => { st.level = Number(e.target.value); out.textContent = e.target.value; modes.hidden = st.level === 1; } });
    const modes = h('div', { class: 'mk-modes', hidden: st.level === 1 },
      ...[['guided', 'Choose each level myself', 'You get the level-up guide for every level: HP, skill point, subclass, picks.'],
        ['random', 'Choose for me', 'The maker makes sensible random choices. You can undo levels and pick again later.']]
        .map(([k, t, d]) => h('label', { class: `sp-opt ${st.levelMode === k ? 'on' : ''}` }, h('input', { type: 'radio', name: 'lm', checked: st.levelMode === k, onchange: () => { st.levelMode = k; draw(); } }), h('div', null, h('b', null, t), h('div', { class: 'small muted' }, d)))));
    body.append(h('div', { class: 'row mk-gap' }, h('span', null, 'Starting level'), range, out), modes);
    const c = opts.classes[st.cls];
    if (c) {
      const lines = [];
      for (let lv = 2; lv <= Math.min(20, Math.max(5, st.level)); lv++) lines.push(h('li', null, h('b', null, `Level ${lv}: `), (c.levels[lv] || []).map((f) => f.name).join(', ')));
      body.append(h('div', { class: 'mk-detail' }, h('h3', null, `${c.name}: what the next levels bring`), h('p', { class: 'small muted' }, `Each level: more HP (roll your ${c.hitDie} with advantage, or take +${FLAT_HP[c.hitDie] ?? 4}), +1 Hit Die, +1 skill point.`), h('ul', { class: 'small' }, ...lines)));
    }
  }

  // --- 7. review
  function stepReview() {
    const missing = [];
    if (!st.cls) missing.push('a class'); if (!st.anc) missing.push('an ancestry');
    if (missing.length) {
      body.append(h('p', { class: 'mk-lead bad' }, `Still needed: ${missing.join(' and ')}.`));
      return;
    }
    const sh = preview();
    body.append(h('p', { class: 'mk-lead' }, `${st.name || 'Your hero'}: a level ${st.level} ${st.anc} ${st.cls}${st.bg ? `, ${st.bg}` : ''}. ${st.level > 1 ? (st.levelMode === 'guided' ? 'After you create the hero, the level-up guide opens for each level.' : 'Choices for each level will be made for you.') : ''}`));
    body.append(h('div', { class: 'mk-detail' }, h('h3', null, 'Starting abilities'), ...sh.abilities.map((a) => h('p', { class: 'small' }, h('b', null, `${a.name}. `), h('span', { html: linkify(a.text) }))),
      h('h4', null, 'Gear'), h('p', { class: 'small' }, sh.inventory.map((i) => i.name).join(', ')),
      h('h4', null, 'Attacks'), h('p', { class: 'small' }, sh.attacks.map((a) => `${a.name} ${a.formula}`).join(' · '))));
    const create = h('button', { class: 'primary big', onclick: () => {
      create.disabled = true;
      let sheet = sh;
      sheet.notes = st.notes;
      const doc = { id: newId(), name: st.name.trim() || randomName(), img: st.img, sheet, createdAt: Date.now() };
      if (st.level > 1 && st.levelMode === 'random') {
        const rng = makeRng(Date.now());
        while (doc.sheet.level < st.level) doc.sheet = levelUp(doc.sheet, opts, randomLevelChoices(doc.sheet, opts, content.spells, rng), content.spells);
      }
      if (!store(doc)) { create.disabled = false; return; }
      go(`#/hero/${doc.id}`);
      if (st.level > 1 && st.levelMode === 'guided') guidedLevels(doc.id, st.level);
      else toast(`${doc.name} is ready!`);
    } }, '✦ Create my hero');
    body.append(h('div', { class: 'mk-create' }, create));
  }

  draw();
}

const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const firstSentence = (t) => { const s = String(t || '').split(/(?<=[.!?])\s/)[0]; return s.length > 90 ? `${s.slice(0, 88)}…` : s; };
const blobToDataUrl = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('Could not read the picture')); fr.readAsDataURL(blob); });

/** Open the level-up guide again and again until the hero reaches the target level (Cancel stops). */
function guidedLevels(id, target) {
  const doc = all()[id];
  if (!doc || doc.sheet.level >= target) { if (doc) toast(`${doc.name} is ready at level ${doc.sheet.level}!`); return; }
  setTimeout(() => openLevelUp(doc.sheet, content, doc.name, (next) => {
    doc.sheet = next; store(doc); heroView(id); guidedLevels(id, target);
  }), 150);
}

// ------------------------------------------------------------------ one hero: sheet, print preview, files
let current = null;
const saveSoon = debounce(() => { if (current) { store(current); setStatus('Saved on this computer ✓'); } }, 400);
const editor = createSheetEditor({
  main: null, get content() { return content; }, getDoc: () => current, canEdit: () => true,
  changed: () => { setStatus('Saving…'); saveSoon(); }, uploadPhoto: (blob) => blobToDataUrl(blob),
  onRename: (name) => { document.title = `${name} · Nimble Character Maker`; },
});

function heroView(id, tab = 'sheet') {
  current = all()[id];
  if (!current) return home();
  document.title = `${current.name} · Nimble Character Maker`;
  setStatus('Saved on this computer ✓');
  topButtons(
    h('button', { onclick: () => go('#/') }, '← My heroes'),
    h('button', { onclick: () => printHero(), title: 'Print on paper' }, '🖨 Print'),
    h('button', { onclick: () => savePdf(), title: 'Save the two-page sheet as a PDF file' }, '📄 Save PDF'),
    h('button', { onclick: () => exportFile(), title: 'Save a hero file you can load into any Nimble VTT table or another computer' }, '⤓ Export'),
    h('button', { class: 'mk-more', onclick: () => moreMenu() }, '⋯'));
  main.innerHTML = '';
  const tabs = h('div', { class: 'mk-tabs' },
    h('button', { class: tab === 'sheet' ? 'on' : '', onclick: () => heroView(id, 'sheet') }, '✎ Sheet'),
    h('button', { class: tab === 'preview' ? 'on' : '', onclick: () => heroView(id, 'preview') }, '🖨 Print preview'));
  main.append(tabs);
  const box = h('div', { class: tab === 'sheet' ? 'mk-sheet' : 'mk-preview' });
  main.append(box);
  if (tab === 'sheet') {
    editor.mount(box);
    editor.render();
  } else {
    const pages = h('div', { class: 'mk-pages' });
    box.append(pages);
    renderPrint(pages, current, content);
    const fit = () => { const w = box.clientWidth - 8; pages.style.zoom = String(Math.min(1, w / 1060)); };
    fit();
    window.onresize = fit;
  }
}

function moreMenu() {
  modal('More', h('div', { class: 'stack' },
    h('button', { onclick: () => { const copy = { ...JSON.parse(JSON.stringify(current)), id: newId(), name: `${current.name} (copy)`, createdAt: Date.now() }; if (store(copy)) { document.querySelector('.modal-wrap')?.remove(); go(`#/hero/${copy.id}`); toast('Copied'); } } }, '⧉ Duplicate this hero'),
    h('button', { class: 'danger', onclick: () => {
      if (!confirm(`Delete ${current.name} from this computer? Export it first if you might want it back.`)) return;
      remove(current.id); document.querySelector('.modal-wrap')?.remove(); go('#/'); toast('Deleted');
    } }, '🗑 Delete this hero')), []);
}

function preparePrint() {
  renderPrint(document.getElementById('print'), current, content);
  document.body.classList.add('printing');
}
const finishPrint = () => document.body.classList.remove('printing');
window.addEventListener('afterprint', finishPrint);
function printHero() {
  preparePrint();
  if (app?.print) app.print().finally(finishPrint);
  else setTimeout(() => window.print(), 60);
}
async function savePdf() {
  if (!app?.savePdf) { toast('In the print window, choose “Save as PDF” as the printer.'); printHero(); return; }
  preparePrint();
  try {
    const where = await app.savePdf(`${fileName(current.name)}.pdf`);
    if (where) toast(`Saved ${where.split(/[\\/]/).pop()}`);
  } catch (e) { toast(e.message || 'Could not save the PDF', 'bad'); } finally { finishPrint(); }
}
const fileName = (n) => String(n || 'hero').replace(/[^\w '-]+/g, '').trim() || 'hero';

function exportFile() {
  const sheet = JSON.parse(JSON.stringify(current.sheet));
  const data = { format: FORMAT, version: 1, exported: new Date().toISOString(), name: current.name, img: /^data:image\//.test(current.img || '') ? current.img : null, sheet };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${fileName(current.name)}.nimble-hero.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('Hero file saved — load it on a table with Hero tab → ⤒ Import');
}

function importFile() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      if (f.size > 3_000_000) throw new Error('That file is too big to be a hero.');
      const data = JSON.parse(await f.text());
      if (data?.format !== FORMAT || !data.sheet || typeof data.sheet !== 'object') throw new Error('That is not a Nimble hero file.');
      const img = typeof data.img === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(data.img) ? data.img : '';
      const doc = { id: newId(), name: String(data.name || 'Imported hero').slice(0, 60), img, sheet: cleanSheet(data.sheet), createdAt: Date.now() };
      if (store(doc)) { toast(`${doc.name} imported`); go(`#/hero/${doc.id}`); }
    } catch (e) { toast(e.message || 'Could not read that file.', 'bad'); }
  };
  input.click();
}
/** Keep only plain data from an imported sheet (numbers as numbers, text as text). */
function cleanSheet(sh) {
  const base = buildHero(content.options, sh.class in content.options.classes ? sh.class : Object.keys(content.options.classes)[0], '', '', 'Standard');
  const out = { ...base, ...JSON.parse(JSON.stringify(sh)) };
  for (const k of ['level', 'hp', 'maxHp', 'tempHp', 'wounds', 'maxWounds', 'hitDice', 'maxHitDice', 'mana', 'maxMana', 'defense', 'speed', 'gold', 'spellTier']) out[k] = Number(out[k]) || 0;
  out.level = Math.min(20, Math.max(1, out.level));
  for (const k of ['abilities', 'attacks', 'inventory', 'spells', 'schools', 'picks', 'history']) if (!Array.isArray(out[k])) out[k] = [];
  out.stats = Object.fromEntries(STATS.map((s) => [s, Number(out.stats?.[s]) || 0]));
  return out;
}

start().catch((e) => { main.innerHTML = ''; main.append(h('p', { class: 'bad' }, `Could not load: ${esc(e.message)}`)); });
