import { h, esc, toast, modal, field, linkify, initKeywords, installTooltips, debounce, initials } from './ui.js';
import { createBoard, templateCells, tokensInCells } from './board.js';
import { CONDITIONS } from './nimble.js';
import { renderSheet, renderSpells, newHeroWizard } from './sheet.js';
import { createHotbar } from './hotbar.js';
import { pickPhoto } from './photo.js';
import { importFromSheet } from './herofile.js';
import { openAreaResolver } from './area.js';
import { startTour, tourSeen } from './tour.js';
import { createMusic } from './music.js';
import { renderRules, openRule } from './rules.js';
import { renderScenes, renderBestiary, renderEncounters, renderNotes, statBlock } from './gm.js';

const cid = location.pathname.split('/').filter(Boolean)[1];
const params = new URLSearchParams(location.search);
const heroFromSheet = /^[A-Za-z0-9]{8,40}$/.test(params.get('hero') || '') ? params.get('hero') : ''; // from the sheet page's “Use at a table”
if (heroFromSheet && !params.get('gm')) history.replaceState(null, '', `/c/${cid}`);
if (params.get('gm')) { localStorage.setItem(`nimble:gm:${cid}`, params.get('gm')); history.replaceState(null, '', `/c/${cid}`); }
const gmKey = localStorage.getItem(`nimble:gm:${cid}`) || '';

export const app = window.nimble = {
  cid, gmKey, state: null, content: { spells: [], glossary: {}, options: {}, rules: [], monsters: [] },
  tool: 'select', paint: { brush: 'room' }, fogBrush: { size: 2, reveal: true }, wallDoor: false,
  selected: new Set(), fx: [], template: null, placing: null, revTick: 0, viewAs: false, spaceDown: false,
  adv: 0, rollMode: 'public', tab: 'chat', heroId: localStorage.getItem(`nimble:hero:${cid}`) || '',
  isGM: () => !!app.state?.you?.isGM,
};

// ------------------------------------------------------------------------------ networking
let ws, rid = 0, retry = 0;
const waiting = new Map();
function connect(name) {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    retry = 0;
    ws.send(JSON.stringify({ t: 'hello', campaign: cid, gmKey, playerId: localStorage.getItem(`nimble:pid:${cid}`), secret: localStorage.getItem(`nimble:secret:${cid}`), name }));
    document.body.classList.remove('offline');
  };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === 'welcome') {
      if (m.playerId) localStorage.setItem(`nimble:pid:${cid}`, m.playerId);
      if (m.secret) localStorage.setItem(`nimble:secret:${cid}`, m.secret);
    }
    else if (m.t === 'state') onState(m.state);
    else if (m.t === 'ack') { waiting.get(m.rid)?.res(m.result); waiting.delete(m.rid); }
    else if (m.t === 'error') { toast(m.error, 'bad'); if (m.rid) { waiting.get(m.rid)?.rej(new Error(m.error)); waiting.delete(m.rid); } }
    else if (m.t === 'ping') board.addPing(m);
    else if (m.t === 'fx') { app.fx.push({ ...m, until: performance.now() + (m.ms || 6000) }); board.invalidate(); }
  };
  ws.onclose = () => {
    document.body.classList.add('offline');
    setTimeout(() => connect(name), Math.min(8000, 500 * 2 ** retry++));
  };
}
app.send = (op, data) => new Promise((res, rej) => {
  const id = ++rid;
  waiting.set(id, { res, rej });
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'op', op, data, rid: id }));
  else { toast('Reconnecting…', 'bad'); rej(new Error('offline')); }
}).catch((e) => { throw e; });
const sendQuiet = (op, data) => app.send(op, data).catch(() => {});
app.ping = (x, y) => ws?.readyState === 1 && ws.send(JSON.stringify({ t: 'ping', x, y }));

// ------------------------------------------------------------------------------ layout
const root = document.getElementById('app');
const canvas = h('canvas', { id: 'board' });
const rail = h('div', { class: 'rail' });
const topbar = h('div', { class: 'topbar' });
const tabsEl = h('div', { class: 'tabs' });
const panel = h('div', { class: 'panel' });
const inspector = h('div', { class: 'inspector', hidden: true });
const rollFeed = h('div', { class: 'roll-feed' });
const toolOpts = h('div', { class: 'tool-opts', hidden: true });
const stage = h('div', { class: 'stage' }, canvas, toolOpts, inspector, rollFeed);
const sideHandle = h('button', { class: 'side-handle', title: 'Show / hide the panel', onclick: () => cycleSheet() }, h('span'));
const side = h('aside', { class: 'side' }, sideHandle, tabsEl, panel);
root.append(topbar, h('div', { class: 'main' }, rail, stage, side));
const board = createBoard(canvas, app);
app.board = board;
const hotbar = createHotbar(app, stage);
app.pending = {};
// phones: the side panel becomes a bottom sheet with three heights
function cycleSheet(to) {
  const order = ['peek', 'half', 'full'];
  const cur = side.dataset.sheet || 'peek';
  side.dataset.sheet = to || order[(order.indexOf(cur) + 1) % order.length];
  setTimeout(() => board.invalidate(), 250);
}
side.dataset.sheet = 'peek';

app.select = (ids) => { app.selected = new Set(ids); renderInspector(); hotbar.render(); board.invalidate(); };
app.toggleSelect = (id) => { app.selected.has(id) ? app.selected.delete(id) : app.selected.add(id); renderInspector(); hotbar.render(); board.invalidate(); };
app.openToken = (t) => {
  const a = app.state.actors[t.actorId];
  if (a?.type === 'hero') { app.heroId = a.id; setTab('hero'); }
  else if (app.isGM()) { app.select([t.id]); }
};

window.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select')) return;
  if (e.code === 'Space') { app.spaceDown = true; }
  const k = e.key.toLowerCase();
  const map = { v: 'select', m: 'measure', p: 'paint', w: 'walls', f: 'fog', d: 'draw' };
  if (k === 'a' && app.isGM() && !e.ctrlKey && !e.metaKey) { app.areaTool(); return; }
  if (map[k] && !e.ctrlKey && !e.metaKey && (app.isGM() || ['select', 'measure', 'draw'].includes(map[k]))) setTool(map[k]);
  if (k === 'escape') { cancelTemplate(); app.placing = null; setTool(app.tool); }
  if ((k === 'delete' || k === 'backspace') && app.tool === 'select' && app.isGM() && app.selected.size) {
    sendQuiet('token.delete', { sceneId: app.state.scene.id, ids: [...app.selected] }); app.select([]);
  }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') app.spaceDown = false; });

// ------------------------------------------------------------------------------ tools
const TOOLS = [
  ['select', '⬚', 'Select & move (V) · double-click a token to open it · click doors to open/close'],
  ['measure', '↔', 'Measure distance (M)'],
  ['paint', '▦', 'Dungeon painter (P) — GM'],
  ['walls', '╱', 'Draw walls & doors (W) — GM'],
  ['fog', '◐', 'Fog brush (F) — GM'],
  ['draw', '✎', 'Draw & write notes on the map (D)'],
];
function renderRail() {
  rail.innerHTML = '';
  for (const [id, icon, title] of TOOLS) {
    if (['paint', 'walls', 'fog'].includes(id) && !app.isGM()) continue;
    rail.append(h('button', { class: `tool ${app.tool === id ? 'on' : ''}`, title, onclick: () => setTool(id) }, icon));
  }
  if (app.isGM()) rail.append(h('button', { class: 'tool', title: 'Area of effect (A): select the source token, aim, then roll everyone’s saves and apply damage', onclick: () => app.areaTool() }, '✸'));
  rail.append(h('div', { class: 'grow' }));
  rail.append(h('button', { class: 'tool', title: 'Fit map to screen', onclick: () => board.fit() }, '⤢'));
  rail.append(h('button', { class: 'tool', title: 'Ping (or Alt+click on the map)', onclick: () => { const c = board.screenCenterCell(); app.ping(c.gx, c.gy); } }, '◎'));
}
function setTool(t) {
  app.tool = t;
  board.resetWallChain();
  renderRail();
  toolOpts.innerHTML = '';
  toolOpts.hidden = !['paint', 'walls', 'fog', 'draw'].includes(t);
  if (t === 'paint') {
    const brushes = [['room', 'Room'], ['floor', 'Floor'], ['wall', 'Wall'], ['door', 'Door'], ['difficult', 'Difficult'], ['water', 'Water'], ['pit', 'Pit'], ['erase', 'Erase']];
    toolOpts.append(...brushes.map(([b, l]) => h('button', { class: app.paint.brush === b ? 'on' : '', onclick: () => { app.paint.brush = b; setTool('paint'); } }, l)),
      h('span', { class: 'hint' }, app.paint.brush === 'room' ? 'Drag a rectangle: floor with walls around it.' : 'Drag to paint · Shift+drag for a rectangle · Floor auto-walls its edges.'));
  }
  if (t === 'walls') {
    toolOpts.append(h('button', { class: !app.wallDoor ? 'on' : '', onclick: () => { app.wallDoor = false; setTool('walls'); } }, 'Wall'),
      h('button', { class: app.wallDoor ? 'on' : '', onclick: () => { app.wallDoor = true; setTool('walls'); } }, 'Door'),
      h('span', { class: 'hint' }, 'Click to chain wall points (snaps to grid, Alt = free) · Right-click/Esc ends · Right-click a wall to delete. Trace walls over uploaded maps.'));
  }
  if (t === 'fog') {
    toolOpts.append(h('button', { class: app.fogBrush.reveal ? 'on' : '', onclick: () => { app.fogBrush.reveal = true; setTool('fog'); } }, 'Reveal'),
      h('button', { class: !app.fogBrush.reveal ? 'on' : '', onclick: () => { app.fogBrush.reveal = false; setTool('fog'); } }, 'Hide'),
      ...[1, 2, 3, 5].map((n) => h('button', { class: app.fogBrush.size === n ? 'on' : '', onclick: () => { app.fogBrush.size = n; setTool('fog'); } }, `${2 * n - 1}×${2 * n - 1}`)),
      h('span', { class: 'hint' }, 'Revealed areas stay visible to players regardless of line of sight.'));
  }
  if (t === 'draw') {
    const d = app.draw;
    const modes = [['pen', '✎ Pen'], ['text', 'T Note'], ['erase', '⌫ Erase'], ...(app.isGM() ? [['eye', '👁 Show/hide']] : [])];
    toolOpts.append(...modes.map(([m, l]) => h('button', { class: d.mode === m ? 'on' : '', onclick: () => { d.mode = m; setTool('draw'); } }, l)),
      h('span', { class: 'sep' }),
      ...DRAW_COLORS.map((col) => h('button', { class: `swatch ${d.color === col ? 'on' : ''}`, style: { '--c': col }, title: col, onclick: () => { d.color = col; setTool('draw'); } })),
      ...[[2, 'thin'], [4, 'thick']].map(([w, l]) => h('button', { class: d.w === w ? 'on' : '', onclick: () => { d.w = w; setTool('draw'); } }, l)),
      app.isGM() ? h('label', { class: 'chk', title: 'Off: your new drawings are GM-only notes (dashed). Use 👁 to show or hide one later.' },
        h('input', { type: 'checkbox', checked: d.show, onchange: (e) => { d.show = e.target.checked; } }), 'Players see new drawings') : null,
      app.isGM() ? h('button', { class: 'danger', onclick: () => { if (confirm('Erase every drawing on this map?')) sendQuiet('draw.clear', { sceneId: app.state.scene.id }); } }, 'Clear all') : null,
      h('span', { class: 'hint' }, d.mode === 'text' ? 'Click where the note goes.' : d.mode === 'erase' ? (app.isGM() ? 'Drag over drawings to erase.' : 'Drag over your own drawings to erase them.') : d.mode === 'eye' ? 'Click a drawing to show it to players or hide it again.' : 'Drag to draw.'));
  }
  board.invalidate();
}
const DRAW_COLORS = ['#e8c26a', '#e0736f', '#7fcf86', '#6fb3e0', '#f2f2f2'];
app.draw = { mode: 'pen', color: '#e8c26a', w: 2, show: false };
app.drawText = (gx, gy) => {
  const inp = h('input', { maxlength: 200, placeholder: 'e.g. Trap! · Secret door? · Camp' });
  modal('Note on the map', h('div', { class: 'stack' }, inp,
    app.isGM() ? h('p', { class: 'muted small' }, app.draw.show ? 'Players will see this note.' : 'Only you will see this note (tick “Players see new drawings” to share).') : null), [
    { label: 'Cancel', onClick: () => {} },
    { label: 'Place note', primary: true, onClick: () => {
      if (!inp.value.trim()) return false;
      sendQuiet('draw.add', { sceneId: app.state.scene.id, pts: [gx, gy], text: inp.value.trim(), color: app.draw.color, hidden: app.isGM() && !app.draw.show });
      return undefined;
    } },
  ]);
  setTimeout(() => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.querySelector('.modal-foot button.primary')?.click(); }), 0);
};

// ------------------------------------------------------------------------------ spell templates
app.startTemplate = (spell, actor, opts = {}) => {
  const s = app.state.scene;
  const tok = opts.tok || Object.values(s.tokens).find((t) => t.actorId === actor.id);
  if (!tok) { toast('Put your hero on the map first.', 'bad'); return; }
  const shape = spell.shape || { type: 'self' };
  if (shape.type === 'self') { app.castSpell(spell, actor, null); return; }
  app.template = {
    spell, actor, tok, onConfirm: opts.onConfirm,
    tpl: { type: shape.type, size: shape.size || 0, range: shape.range || 0, ox: tok.x + tok.size / 2, oy: tok.y + tok.size / 2, tx: tok.x + tok.size / 2 + 1, ty: tok.y + tok.size / 2, casterSize: tok.size },
  };
  canvas.classList.add('targeting');
  board.centerOnToken(tok);
  showTemplateBar();
  board.invalidate();
};
app.updateTemplate = (gx, gy) => {
  const t = app.template; if (!t) return;
  t.tpl.tx = gx; t.tpl.ty = gy;
  updateTemplateBar();
};
app.confirmTemplate = () => {
  const t = app.template; if (!t) return;
  if (t.onConfirm) { const tpl = { ...t.tpl }; cancelTemplate(); t.onConfirm(tpl); return; }
  app.castSpell(t.spell, t.actor, t.tpl);
};
// GM: area of effect from the selected token (monster breath, explosions, traps…), then resolve saves & damage
app.areaTool = () => {
  const s = app.state.scene;
  const tok = s && [...app.selected].map((id) => s.tokens[id]).find(Boolean);
  if (!tok) { toast('Select the token the area comes from first (e.g. the dragon).', 'bad'); return; }
  const type = h('select', null, ...[['burst', 'Reach X (all around)'], ['cone', 'Cone X'], ['line', 'Line X'], ['square', 'X×X square within range']].map(([v, l]) => h('option', { value: v, selected: v === (app.lastArea?.type || 'burst') }, l)));
  const size = h('input', { type: 'number', min: 1, max: 30, value: app.lastArea?.size || 3, style: { width: '64px' } });
  const range = h('input', { type: 'number', min: 1, max: 60, value: app.lastArea?.range || 8, style: { width: '64px' } });
  const label = h('input', { value: app.lastArea?.label || `${tok.name}'s attack` });
  modal('Area of effect', h('div', { class: 'stack' }, field('Name', label), h('div', { class: 'row' }, field('Shape', type), field('X (spaces)', size), field('Range (square)', range)),
    h('p', { class: 'muted small' }, 'Aim on the map and click. Then everyone inside rolls their save and you apply the damage.')), [
    { label: 'Cancel', onClick: () => {} },
    { label: 'Aim', primary: true, onClick: () => {
      app.lastArea = { type: type.value, size: Number(size.value) || 1, range: Number(range.value) || 1, label: label.value };
      const spell = { name: label.value || 'Area', shape: { type: type.value, size: Number(size.value) || 1, range: Number(range.value) || 1 } };
      app.startTemplate(spell, null, { tok, onConfirm: (tpl) => openAreaResolver(app, { label: spell.name, template: tpl, excludeTokenId: tok.id }) });
    } },
  ]);
};
function cancelTemplate() { app.template = null; canvas.classList.remove('targeting'); templateBar?.remove(); templateBar = null; board.invalidate(); }
let templateBar = null;
function showTemplateBar() {
  templateBar?.remove();
  templateBar = h('div', { class: 'template-bar' });
  canvas.parentElement.append(templateBar);
  updateTemplateBar();
}
function updateTemplateBar() {
  if (!templateBar || !app.template) return;
  const { spell, tpl } = app.template;
  const cells = templateCells(tpl, app.state.scene);
  const hit = tokensInCells(app.state.scene, cells.hit).filter((t) => !t.dead);
  templateBar.innerHTML = '';
  templateBar.append(
    h('b', null, `Preview: ${spell.name}`),
    h('span', null, describeShape(spell.shape)),
    h('span', { class: 'muted' }, hit.length ? `Targets: ${hit.map((t) => t.name).join(', ')}` : 'Move the mouse to aim'),
    h('button', { class: 'primary', onclick: () => app.confirmTemplate() }, app.template.onConfirm ? 'Place (click map)' : 'Cast (click map)'),
    h('button', { onclick: cancelTemplate }, 'Cancel (Esc)'));
}
export function describeShape(sh = {}) {
  return ({ cone: `Cone ${sh.size}`, line: `Line ${sh.size}`, burst: `Reach ${sh.size} AoE`, square: `${sh.size}×${sh.size} within Range ${sh.range}`, range: `Range ${sh.range}`, reach: `Reach ${sh.range}`, self: 'Self' })[sh.type] || '';
}
app.castSpell = (spell, actor, tpl) => {
  const upMax = spell.tier ? Math.max(0, Math.min(9 - spell.tier, Number(actor.sheet?.mana || 0) - spell.tier)) : 0;
  const up = h('input', { type: 'number', min: 0, max: 9, value: 0, style: { width: '60px' } });
  const cost = h('span', null);
  const upd = () => { cost.textContent = spell.tier ? `Mana cost: ${spell.tier + Number(up.value || 0)} (you have ${actor.sheet?.mana ?? 0})` : 'Cantrip: no mana'; };
  up.oninput = upd; upd();
  const adv = h('select', null, ...[[-2, 'Disadvantage 2'], [-1, 'Disadvantage'], [0, 'Normal'], [1, 'Advantage'], [2, 'Advantage 2']].map(([v, l]) => h('option', { value: v, selected: v === app.adv }, l)));
  const mode = h('select', null, h('option', { value: 'public' }, 'Everyone'), h('option', { value: 'gm' }, 'GM only'));
  modal(`Cast ${spell.name}`, h('div', { class: 'stack' },
    h('div', { class: 'spell-text', html: linkify(spell.text) }),
    spell.upcast && spell.tier ? h('div', { class: 'muted', html: `Upcast: ${linkify(spell.upcast)}` }) : null,
    h('div', { class: 'row' }, spell.tier ? field('Upcast +mana', up) : null, field('Roll', adv), field('Show to', mode)), cost,
    upMax === 0 && spell.tier ? null : null), [
    { label: 'Cancel', onClick: () => {} },
    { label: 'Cast', primary: true, onClick: () => {
      app.send('spell.cast', { actorId: actor.id, spellId: spell.id, upcast: Number(up.value || 0), adv: Number(adv.value), template: tpl, mode: mode.value })
        .then(() => { cancelTemplate(); app.adv = 0; renderAdv(); }).catch(() => {});
    } },
  ]);
};

// ------------------------------------------------------------------------------ dice
app.roll = (p) => {
  const data = { adv: app.adv, mode: app.rollMode, ...p };
  app.adv = 0; renderAdv();
  return app.send('roll', data).catch(() => {});
};

// ------------------------------------------------------------------------------ tabs
const TABS = [
  ['chat', 'Chat'], ['combat', 'Combat'], ['hero', 'Hero'], ['spells', 'Spells'], ['rules', 'Rules'],
  ['notes', 'Session', true], ['scenes', 'Scenes', true], ['bestiary', 'Bestiary', true], ['encounters', 'Encounters', true],
];
function renderTabs() {
  tabsEl.innerHTML = '';
  for (const [id, label, gmOnly] of TABS) {
    if (gmOnly && !app.isGM()) continue;
    tabsEl.append(h('button', { class: `${app.tab === id ? 'on' : ''} ${gmOnly ? 'gm' : ''}`, onclick: () => setTab(id) }, label));
  }
}
export function setTab(id, arg) {
  if (side.dataset.sheet === 'peek' && window.matchMedia('(max-width: 760px)').matches) cycleSheet('half');
  app.tab = id;
  app.tabArg = arg;
  renderTabs();
  renderPanel(true);
}
app.setTab = setTab;
app.openRule = (term, isSpell) => { setTab('rules'); openRule(app, panel, term, isSpell); };

let panelDirty = false;
function renderPanel(force) {
  if (!app.state) return;
  const active = document.activeElement;
  if (!force && active && panel.contains(active) && active.matches('input,textarea,select')) { panelDirty = true; return; }
  panelDirty = false;
  const scroll = panel.scrollTop;
  const keep = app.tab === 'chat' ? null : scroll;
  panel.innerHTML = '';
  const r = {
    chat: renderChat, combat: renderCombat, hero: renderSheet, spells: renderSpells, rules: renderRules,
    scenes: renderScenes, bestiary: renderBestiary, encounters: renderEncounters, notes: renderNotes,
  }[app.tab] || renderChat;
  r(app, panel);
  if (keep != null && !force) panel.scrollTop = keep;
}
panel.addEventListener('focusout', () => setTimeout(() => { if (panelDirty && !panel.contains(document.activeElement)) renderPanel(); }, 50));
app.rerender = () => renderPanel(true);

// ------------------------------------------------------------------------------ chat
function rollCard(m, compact) {
  const r = m.roll;
  const el = h('div', { class: `roll ${r?.crit ? 'crit' : ''} ${r?.miss ? 'miss' : ''}` });
  const title = m.type === 'spell' ? `${m.actorName} casts ${m.spell.name}${m.upcast ? ` (+${m.upcast})` : ''}` : `${m.actorName ? m.actorName + ': ' : ''}${m.label || (r?.formula ?? 'Roll')}`;
  el.append(h('div', { class: 'roll-title' }, title, m.whisper ? h('span', { class: 'tag' }, m.blind ? 'blind' : 'to GM') : null));
  if (m.type === 'spell') {
    el.append(h('div', { class: 'muted small' }, `${m.spell.tier ? `Tier ${m.spell.tier}` : 'Cantrip'} ${m.spell.school} · ${m.cost ? `${m.cost} mana` : 'no mana'}${m.dc ? ` · Save DC ${m.dc}${m.saveStat ? ` (${m.saveStat})` : ''}` : ''}`));
    if (app.isGM() && !compact && m.template && ['burst', 'cone', 'line', 'square'].includes(m.template.type)) {
      const casterTok = Object.values(app.state.scene?.tokens || {}).find((t) => t.actorId === m.actorId);
      el.append(h('div', { class: 'apply' }, h('button', { class: 'primary', onclick: () => openAreaResolver(app, {
        label: m.spell.name, template: m.template, amount: m.roll && !m.roll.miss ? m.roll.total : undefined, crit: m.roll?.crit,
        stat: m.saveStat, dc: m.dc, halfOnSave: m.halfOnSave, excludeTokenId: casterTok?.id,
      }) }, '✸ Resolve area: saves & damage')));
    }
  }
  if (r) {
    const dice = h('div', { class: 'dice' });
    if (r.type === 'check') {
      for (const d of r.dice) dice.append(h('span', { class: `d ${d.drop ? 'drop' : ''} ${d.v === 20 && !d.drop ? 'max' : ''} ${d.v === 1 && !d.drop ? 'one' : ''}` }, d.v));
      if (r.mod) dice.append(h('span', { class: 'mod' }, `${r.mod > 0 ? '+' : ''}${r.mod}`));
    } else {
      for (const p of r.parts) {
        if (p.kind === 'flat') { dice.append(h('span', { class: 'mod' }, `${p.value >= 0 ? '+' : ''}${p.value}`)); continue; }
        p.dice.forEach((d, i) => {
          const isPrimary = p.primary && !d.drop && p.dice.slice(0, i).every((x) => x.drop);
          dice.append(h('span', { class: `d d${p.sides} ${d.drop ? 'drop' : ''} ${isPrimary ? 'primary' : ''} ${isPrimary && d.v === p.sides ? 'max' : ''} ${isPrimary && d.v === 1 ? 'one' : ''}`, title: `d${p.sides}` }, d.v));
        });
        for (const x of p.explosions || []) dice.append(h('span', { class: 'd boom', title: 'crit!' }, x));
      }
    }
    for (const x of r.extras || []) dice.append(h('span', { class: 'mod extra', title: x.label }, `+${x.value} ${x.label}`));
    const badge = r.miss ? 'MISS' : r.crit ? 'CRIT!' : r.type === 'check' && r.nat20 ? 'NAT 20' : r.type === 'check' && r.nat1 ? 'NAT 1' : r.aoe ? 'AoE' : '';
    const total = h('div', { class: 'total' }, h('b', null, r.miss ? '0' : r.total), badge ? h('span', { class: 'badge' }, badge) : null,
      r.success != null ? h('span', { class: `badge ${r.success ? 'ok' : 'bad'}` }, r.success ? `Success vs ${r.dc}` : `Fail vs ${r.dc}`) : null);
    el.append(dice, total);
    const mineRoll = m.actorId && (app.isGM() || app.state.actors[m.actorId]?.owner === app.state.you.playerId);
    if (m.sneak && mineRoll && !compact) el.append(h('div', { class: 'apply' }, h('button', { onclick: () => sendQuiet('resource.use', { actorId: m.actorId, resId: 'sneak', op: 'roll' }) }, `+ Sneak Attack (${m.sneak})`)));
    if (app.isGM() && !compact && r.type !== 'check' && !r.miss && r.total > 0) {
      const heal = m.rollKind === 'heal';
      el.append(h('div', { class: 'apply' },
        h('span', { class: 'muted small' }, 'Apply to selected:'),
        h('button', { onclick: () => applyToSelected(r.total, { crit: r.crit, heal }) }, heal ? `Heal ${r.total}` : `${r.total}`),
        heal ? null : h('button', { onclick: () => applyToSelected(Math.floor(r.total / 2), { crit: false }) }, '½'),
        heal ? null : h('button', { title: 'Heal instead', onclick: () => applyToSelected(r.total, { heal: true }) }, '+HP')));
    }
  } else if (m.text) el.append(h('div', { class: 'muted' }, m.text));
  return el;
}
function applyToSelected(amount, opts) {
  if (!app.selected.size) { toast('Select tokens on the map first (Shift+click for several).', 'bad'); return; }
  sendQuiet('token.damage', { sceneId: app.state.scene.id, ids: [...app.selected], amount, ...opts });
}

function personAvatar(id, name, size = 'sm') {
  const p = id === 'gm' ? { avatar: app.state.settings.gmAvatar, color: '#e8c26a' } : app.state.players.find((x) => x.id === id) || {};
  return h('span', { class: `avatar ${size}`, style: { '--c': p.color || '#888' } }, p.avatar ? h('img', { src: p.avatar, alt: '' }) : h('span', null, initials(name)));
}
function chatMessage(m) {
  const who = h('span', { class: 'who', style: { color: m.from.gm ? '#e8c26a' : (app.state.players.find((p) => p.id === m.from.id)?.color || '#ccc') } }, personAvatar(m.from.id, m.from.name), m.from.name);
  if (m.type === 'roll' || m.type === 'spell') return h('div', { class: 'msg' }, who, rollCard(m));
  if (m.type === 'saves') {
    return h('div', { class: 'msg' }, who, h('div', { class: 'roll' },
      h('div', { class: 'roll-title' }, `${m.label}: ${m.stat} save vs DC ${m.dc}`, m.whisper ? h('span', { class: 'tag' }, 'to GM') : null),
      h('div', { class: 'save-list' }, ...m.results.map((r) => h('div', { class: `save-row ${r.success ? 'ok' : 'bad'}` },
        h('span', { class: 'grow' }, r.name), h('span', { class: 'muted small' }, r.dice.length < 2 ? '' : r.dice.join(' / ') + (r.adv ? ` (${r.adv > 0 ? 'adv' : 'dis'}${Math.abs(r.adv) > 1 ? ' ' + Math.abs(r.adv) : ''})` : '')),
        h('b', null, r.total), h('span', { class: 'badge' }, r.success ? 'saved' : 'failed'))))));
  }
  if (m.type === 'ability') {
    return h('div', { class: 'msg' }, who, m.whisper ? h('span', { class: 'tag' }, 'to GM') : null,
      h('div', { class: 'ability-card', 'data-label': `${m.actorName}: ${m.name}` }, h('div', { class: 'roll-title' }, `${m.actorName} uses ${m.name}`,
        m.limit ? h('span', { class: 'tag' }, `${m.used}/${m.limit.max} per ${m.limit.per === 'safe' ? 'Safe Rest' : m.limit.per}`) : null),
      h('div', { class: 'small', html: linkify(m.text, { dice: true }) })));
  }
  if (m.type === 'resource') return h('div', { class: 'msg' }, who, m.roll ? rollCard({ ...m, label: m.res }) : h('div', { class: 'res-msg' }, m.text));
  if (m.type === 'session') {
    return h('div', { class: 'msg session' }, h('b', null, `✦ ${m.text}`), m.scene ? h('span', { class: 'muted small' }, ` · ${m.scene}`) : null,
      m.recap ? h('div', { class: 'recap' }, h('div', { class: 'muted small' }, 'Previously…'), h('div', { html: linkify(m.recap) })) : null,
      m.lines ? h('ul', null, ...m.lines.map((l) => h('li', null, l))) : null);
  }
  if (m.type === 'initiative') {
    return h('div', { class: 'msg sys' }, h('b', null, `⚔ ${m.text}`), m.surprise && m.surprise !== 'none' ? h('span', { class: 'tag' }, `surprise: ${m.surprise}`) : null,
      h('ul', null, ...(m.lines || []).map((l) => h('li', null, l))));
  }
  if (m.type === 'system') return h('div', { class: 'msg sys' }, m.text);
  return h('div', { class: 'msg' }, who, m.whisper ? h('span', { class: 'tag' }, 'to GM') : null, h('div', { class: 'text', html: linkify(m.text) }));
}

function renderChat(app_, el) {
  const log = h('div', { class: 'chat-log' });
  for (const m of app.state.chat.slice(-150)) log.append(chatMessage(m));
  const input = h('input', { placeholder: 'Message · /r 2d6+3 · /w gm secret', onkeydown: (e) => { if (e.key === 'Enter') submit(); } });
  function submit() {
    const v = input.value.trim(); if (!v) return;
    input.value = '';
    const r = v.match(/^\/(r|roll|gr)\s+(.+)$/i);
    if (r) {
      const f = r[2].trim();
      const d20 = f.match(/^d20\s*([+-]\s*\d+)?$/i);
      if (d20) app.roll({ kind: 'check', mod: Number((d20[1] || '0').replace(/\s/g, '')), label: 'd20', mode: r[1].toLowerCase() === 'gr' ? 'gm' : app.rollMode });
      else app.roll({ kind: 'attack', formula: f, label: f, mode: r[1].toLowerCase() === 'gr' ? 'gm' : app.rollMode });
      return;
    }
    const w = v.match(/^\/w(?:hisper)?\s+gm\s+(.+)$/i);
    sendQuiet('chat.send', w ? { text: w[1], whisper: 'gm' } : { text: v });
  }
  const quick = h('div', { class: 'quick-dice' }, ...['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd66', 'd100'].map((d) => h('button', {
    title: d === 'd20' ? 'd20 check (no crits)' : `${d} attack roll (Nimble crit/miss rules)`,
    onclick: () => (d === 'd20' ? app.roll({ kind: 'check', mod: 0, label: 'd20' }) : app.roll({ kind: 'attack', formula: `1${d}`.replace('1d66', 'd66'), label: d })),
  }, d)));
  el.append(h('div', { class: 'chat' }, log, quick, input));
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
}

// roll mode + advantage bar under the tabs (always visible)
const advBar = h('div', { class: 'adv-bar' });
function renderAdv() {
  advBar.innerHTML = '';
  const label = app.adv > 0 ? `Advantage ${app.adv}` : app.adv < 0 ? `Disadvantage ${-app.adv}` : 'Normal roll';
  advBar.append(
    h('button', { title: 'More disadvantage', onclick: () => { app.adv = Math.max(-6, app.adv - 1); renderAdv(); } }, '−'),
    h('span', { class: `adv ${app.adv > 0 ? 'pos' : app.adv < 0 ? 'neg' : ''}`, title: 'Applies to your next roll', onclick: () => { app.adv = 0; renderAdv(); } }, label),
    h('button', { title: 'More advantage', onclick: () => { app.adv = Math.min(6, app.adv + 1); renderAdv(); } }, '+'),
    h('select', { title: 'Who sees your rolls', onchange: (e) => { app.rollMode = e.target.value; } },
      h('option', { value: 'public', selected: app.rollMode === 'public' }, 'Roll: everyone'),
      h('option', { value: 'gm', selected: app.rollMode === 'gm' }, 'Roll: to GM'),
      app.isGM() ? h('option', { value: 'blind', selected: app.rollMode === 'blind' }, 'Roll: GM only') : null));
}
tabsEl.after(advBar);

// ------------------------------------------------------------------------------ combat
function renderCombat(app_, el) {
  const cb = app.state.combat;
  const gm = app.isGM();
  if (!cb.active) {
    el.append(h('div', { class: 'empty' },
      h('p', null, 'No combat running.'),
      h('p', { class: 'muted small' }, 'Initiative in Nimble: each hero rolls d20 + DEX (Elves have advantage). A 1-digit result starts with 1 action, 2 digits with 2, and 20+ (or a natural 20) with all 3. Heroes go first, then monsters. Everyone gets 3 actions back at the end of their turn.')));
    if (gm) {
      const sur = h('select', null, h('option', { value: 'none' }, 'No surprise'), h('option', { value: 'adv' }, 'Party has advantage'), h('option', { value: 'full' }, 'Party surprises (all 3 actions)'), h('option', { value: 'dis' }, 'Party is surprised (disadvantage)'));
      el.append(h('div', { class: 'stack' }, sur, h('button', { class: 'primary big', onclick: () => sendQuiet('combat.start', { surprise: sur.value }) }, '⚔ Roll Initiative!'),
        h('p', { class: 'muted small' }, 'Adds every visible hero and monster on the current scene. Hidden tokens join when you add them.')));
    }
    return;
  }
  const head = h('div', { class: 'combat-head' }, h('b', null, `Round ${cb.round}`),
    gm ? h('span', null, h('button', { onclick: () => sendQuiet('combat.prev') }, '◀'), h('button', { class: 'primary', onclick: () => sendQuiet('combat.next') }, 'Next ▶'),
      h('button', { title: 'Add selected tokens', onclick: () => sendQuiet('combat.add', { tokenIds: [...app.selected] }) }, '+ Selected'),
      h('button', { class: 'danger', onclick: () => sendQuiet('combat.end') }, 'End')) : null);
  el.append(head);
  const list = h('div', { class: 'combat-list' });
  cb.entries.forEach((e, i) => {
    const cur = i === cb.turn;
    const actor = app.state.actors[e.actorId];
    const mine = gm || (e.kind === 'hero' && actor?.owner === app.state.you.playerId);
    const row = h('div', { class: `cb-row ${cur ? 'cur' : ''} ${e.kind}` });
    const name = h('div', { class: 'cb-name', onclick: () => { const t = app.state.scene.tokens[e.tokenIds[0]]; if (t) { board.centerOnToken(t); app.select(e.tokenIds); } } },
      h('span', { class: 'dot' }), e.name, e.kind !== 'hero' && e.tokenIds.length > 1 ? h('span', { class: 'muted' }, ` ×${e.tokenIds.length}`) : null);
    row.append(name);
    if (e.kind === 'hero') {
      row.append(h('span', { class: 'init', title: `Initiative ${e.init?.total} (rolled ${e.init?.nat}${e.init?.mod ? `, ${e.init.mod > 0 ? '+' : ''}${e.init.mod}` : ''})` }, e.init?.total));
      const pips = h('div', { class: 'pips', title: mine ? 'Click a filled pip to spend an action · right-click to give one back' : '' });
      for (let k = 0; k < Math.max(3, e.actions); k++) {
        pips.append(h('span', {
          class: `pip ${k < e.actions ? 'on' : ''}`,
          onclick: () => mine && k < e.actions && sendQuiet('combat.spend', { entryId: e.id, n: 1 }),
          oncontextmenu: (ev) => { ev.preventDefault(); if (mine) sendQuiet('combat.set', { entryId: e.id, actions: e.actions + 1 }); },
        }));
      }
      row.append(pips);
      if (mine) {
        const reacts = h('div', { class: 'reacts' }, ...['Defend', 'Interpose', 'Opportunity Attack', 'Help'].map((r) => h('button', {
          class: e.reactions?.[r] ? 'used' : '', disabled: !!e.reactions?.[r] || e.actions < 1, title: `${r}: costs 1 action, once per round`,
          onclick: () => sendQuiet('combat.reaction', { entryId: e.id, name: r }),
        }, r === 'Opportunity Attack' ? 'Opp. Atk' : r)));
        row.append(reacts);
        if (cur) row.append(h('button', { class: 'primary end-turn', onclick: () => sendQuiet('combat.next') }, 'End turn'));
      }
    } else {
      row.append(h('span', { class: 'muted small' }, e.kind === 'monsters' ? 'monsters' : 'allies'));
      if (gm) {
        const toks = e.tokenIds.map((id) => app.state.scene.tokens[id]).filter(Boolean);
        row.append(h('div', { class: 'mini-hp' }, ...toks.map((t) => h('span', { class: `hpchip ${t.dead ? 'dead' : ''}`, title: t.name, onclick: () => { app.select([t.id]); board.centerOnToken(t); } }, t.minion ? (t.dead ? '✕' : 'm') : `${t.hp}/${t.maxHp}`))));
        row.append(h('span', { class: 'reorder' }, h('button', { onclick: () => sendQuiet('combat.move', { entryId: e.id, dir: -1 }) }, '↑'), h('button', { onclick: () => sendQuiet('combat.move', { entryId: e.id, dir: 1 }) }, '↓')));
      }
    }
    list.append(row);
  });
  el.append(list);
  el.append(h('p', { class: 'muted small' }, 'Monsters act after the heroes; a monster group acts together. Reactions spend an action and can each be used once per round.'));
}

// ------------------------------------------------------------------------------ token inspector (GM + owners)
function renderInspector() {
  const s = app.state?.scene;
  const ids = [...app.selected].filter((id) => s?.tokens[id]);
  inspector.innerHTML = '';
  if (!ids.length) { inspector.hidden = true; return; }
  inspector.hidden = false;
  const gm = app.isGM();
  if (ids.length > 1) {
    inspector.append(h('div', { class: 'insp-head' }, h('b', null, `${ids.length} tokens selected`)), damageRow(ids),
      gm ? h('div', { class: 'row' }, h('button', { onclick: () => sendQuiet('combat.add', { tokenIds: ids }) }, 'Add to combat'), h('button', { onclick: () => ids.forEach((id) => sendQuiet('token.update', { sceneId: s.id, id, patch: { hidden: !s.tokens[id].hidden } })) }, 'Toggle hidden'), h('button', { class: 'danger', onclick: () => { sendQuiet('token.delete', { sceneId: s.id, ids }); app.select([]); } }, 'Delete')) : null);
    return;
  }
  const t = s.tokens[ids[0]];
  const a = app.state.actors[t.actorId];
  const isHero = a?.type === 'hero';
  const mine = gm || t.mine || a?.owner === app.state.you.playerId;
  const conds = (isHero ? a.conditions : t.conditions) || [];
  const hpText = isHero ? `${a.sheet.hp}/${a.sheet.maxHp} HP${a.sheet.tempHp ? ` (+${a.sheet.tempHp})` : ''} · ${a.sheet.wounds}/${a.sheet.maxWounds} Wounds` : t.maxHp != null ? `${t.hp}/${t.maxHp} HP${t.armor ? ` · Armor ${t.armor}` : ''}` : (t.hpState || '');
  inspector.append(h('div', { class: 'insp-head' }, h('b', null, t.name), h('span', { class: 'muted' }, hpText),
    h('button', { class: 'icon', title: 'Close', onclick: () => app.select([]) }, '×')));
  if (gm || mine) {
    const cl = h('div', { class: 'conds' }, ...CONDITIONS.map((c) => h('button', {
      class: conds.includes(c) ? 'on' : '', title: c,
      onclick: () => {
        const next = conds.includes(c) ? conds.filter((x) => x !== c) : [...conds, c];
        sendQuiet('token.update', { sceneId: s.id, id: t.id, patch: { conditions: next } });
      },
    }, c)));
    inspector.append(cl);
  }
  if (gm) {
    inspector.append(damageRow([t.id]));
    inspector.append(h('div', { class: 'row' },
      h('select', { onchange: (e) => sendQuiet('token.update', { sceneId: s.id, id: t.id, patch: { disposition: e.target.value } }) },
        ...['hero', 'ally', 'neutral', 'enemy'].map((d) => h('option', { value: d, selected: t.disposition === d }, d))),
      h('button', { onclick: () => sendQuiet('token.update', { sceneId: s.id, id: t.id, patch: { hidden: !t.hidden } }) }, t.hidden ? 'Reveal' : 'Hide'),
      h('button', { title: 'Set a photo for this token', onclick: async () => {
        const url = await pickPhoto(app, { title: `${t.name}: token photo`, current: t.img || a?.img, ring: t.disposition === 'enemy' ? '#e0736f' : '#6fb3e0' });
        if (url == null) return;
        if (isHero) sendQuiet('actor.update', { id: a.id, patch: { img: url } }); else sendQuiet('token.update', { sceneId: s.id, id: t.id, patch: { img: url } });
      } }, 'Photo'),
      h('button', { onclick: () => sendQuiet('combat.add', { tokenIds: [t.id] }) }, 'Add to combat'),
      !isHero ? h('button', { onclick: () => {
        const name = h('input', { value: t.name }); const hp = h('input', { type: 'number', value: t.hp }); const max = h('input', { type: 'number', value: t.maxHp });
        const armor = h('select', null, ...[['', 'None'], ['M', 'Medium'], ['H', 'Heavy']].map(([v, l]) => h('option', { value: v, selected: (t.armor || '').startsWith(v) && v }, l)));
        const owner = h('select', null, h('option', { value: '' }, '— GM —'), ...app.state.players.map((p) => h('option', { value: p.id, selected: t.owner === p.id }, p.name)));
        modal('Edit token', h('div', { class: 'stack' }, field('Name', name), h('div', { class: 'row' }, field('HP', hp), field('Max HP', max), field('Armor', armor)), field('Controlled by (e.g. a summon or companion)', owner)), [
          { label: 'Save', primary: true, onClick: () => sendQuiet('token.update', { sceneId: s.id, id: t.id, patch: { name: name.value, hp: +hp.value, maxHp: +max.value, armor: armor.value, owner: owner.value || null, dead: +hp.value <= 0 } }) }]);
      } }, 'Edit') : null,
      h('button', { class: 'danger', onclick: () => { sendQuiet('token.delete', { sceneId: s.id, ids: [t.id] }); app.select([]); } }, 'Delete')));
    if (a && a.type !== 'hero' && a.stat) inspector.append(statBlock(app, a.stat, a.name, { compact: true, tokenArmor: t.armor }));
  }
  if (isHero && mine) inspector.append(h('button', { class: 'link', onclick: () => { app.heroId = a.id; setTab('hero'); } }, 'Open hero sheet →'));
  if (!gm && t.mine && !isHero) inspector.append(h('button', { onclick: async () => { const url = await pickPhoto(app, { current: t.img }); if (url != null) sendQuiet('token.update', { sceneId: s.id, id: t.id, patch: { img: url } }); } }, 'Photo'));
}
function damageRow(ids) {
  const amt = h('input', { type: 'number', placeholder: 'amount', style: { width: '80px' } });
  const crit = h('input', { type: 'checkbox' });
  const go = (heal) => { if (!amt.value) return; sendQuiet('token.damage', { sceneId: app.state.scene.id, ids, amount: Number(amt.value), crit: crit.checked, heal }); amt.value = ''; };
  amt.onkeydown = (e) => { if (e.key === 'Enter') go(false); };
  return h('div', { class: 'row dmg' }, amt, h('button', { class: 'danger', onclick: () => go(false) }, 'Damage'), h('button', { onclick: () => go(true) }, 'Heal'),
    h('label', { class: 'chk', title: 'Crits ignore monster armor' }, crit, 'crit'));
}

// ------------------------------------------------------------------------------ top bar
app.music = createMusic(app);
app.music.onChange(() => renderTop());
function renderTop() {
  const st = app.state;
  topbar.innerHTML = '';
  topbar.append(h('div', { class: 'brand' }, h('b', null, 'Nimble'), h('span', null, 'VTT')),
    h('div', { class: 'tb-title' }, st.name, st.scene ? h('span', { class: 'muted' }, ` · ${st.scene.name}`) : null),
    h('div', { class: 'grow' }),
    st.session?.active ? h('span', { class: 'tag live', title: 'Session running' }, `Session ${st.session.n}`) : null,
    app.music.button(),
    st.settings.voiceUrl ? h('a', { class: 'btn voice', href: st.settings.voiceUrl, target: '_blank', rel: 'noopener', title: 'Open the voice / video call' }, '🎙 Join voice') : null,
    h('div', { class: 'people' },
      h('span', { class: `person ${st.gmOnline ? 'on' : ''}`, style: { '--c': '#e8c26a' }, title: st.gmOnline ? 'GM online' : 'GM offline' }, personAvatar('gm', 'GM', 'xs'), 'GM'),
      ...st.players.map((p) => h('span', { class: `person ${p.online ? 'on' : ''} ${p.id === st.you.playerId ? 'me' : ''}`, style: { '--c': p.color }, title: `${p.name}${p.online ? ' (online)' : ''}` }, personAvatar(p.id, p.name, 'xs'), p.name))),
    h('button', { class: 'me', title: 'Your name and picture', onclick: profile }, personAvatar(st.you.isGM ? 'gm' : st.you.playerId, st.you.isGM ? 'GM' : (st.players.find((p) => p.id === st.you.playerId)?.name || 'Me'), 'xs'), '▾'),
    app.isGM() ? h('label', { class: 'chk view-as', title: 'See the map exactly as your players do (fog & line of sight)' },
      h('input', { type: 'checkbox', checked: app.viewAs, onchange: (e) => { app.viewAs = e.target.checked; board.invalidate(); } }), 'View as players') : null,
    app.isGM() ? h('button', { class: 'invite-btn', onclick: shareLinks }, 'Invite') : null,
    h('button', { class: 'icon tour-btn', title: 'Quick tour of the screen', onclick: () => startTour(app.isGM()) }, '?'),
    h('button', { class: 'icon', title: 'About & license', onclick: about }, 'i'));
}
function profile() {
  const st = app.state;
  const me = st.you.isGM ? { name: 'GM', avatar: st.settings.gmAvatar } : st.players.find((p) => p.id === st.you.playerId) || {};
  const name = h('input', { value: me.name || '', disabled: st.you.isGM });
  const pic = h('button', { class: 'avatar big', onclick: async () => {
    const url = await pickPhoto(app, { title: 'Your picture', current: me.avatar, ring: me.color || '#e8c26a' });
    if (url != null) sendQuiet('player.update', { avatar: url });
  } }, me.avatar ? h('img', { src: me.avatar, alt: '' }) : h('span', null, initials(me.name || 'GM')));
  modal('You', h('div', { class: 'stack' }, h('div', { class: 'row' }, pic, h('div', { class: 'muted small' }, 'Your picture shows next to your name and chat messages. Set your hero’s puck photo on the Hero tab (click the round picture).')),
    st.you.isGM ? null : field('Name', name)), [
    { label: 'Save', primary: true, onClick: () => { if (!st.you.isGM && name.value.trim()) { localStorage.setItem('nimble:name', name.value.trim()); sendQuiet('player.update', { name: name.value.trim() }); } } }]);
}
function shareLinks() {
  const player = `${location.origin}/c/${cid}`;
  const gmL = `${location.origin}/c/${cid}?gm=${gmKey}`;
  const copy = (txt) => navigator.clipboard?.writeText(txt).then(() => toast('Copied'));
  const voice = h('input', { value: app.state.settings.voiceUrl || '', placeholder: 'https://discord.gg/…' });
  const code = app.state.joinCode || '';
  const codeEl = h('div', { class: 'join-code' }, code);
  const appLink = () => `nimble-vtt://join/${(app.state.joinCode || '').replace('-', '')}?server=${encodeURIComponent(location.origin)}`;
  const message = () => `Join my Nimble table “${app.state.name}”:\n• In your browser: ${player}\n• Or in the Nimble VTT app, enter the code ${app.state.joinCode} (server: ${location.origin})\n• No hero yet? Make one at ${location.origin}/sheet and press “Use at a table”`;
  modal('Invite your table', h('div', { class: 'stack' },
    field('Join code — players type this in the Nimble VTT app, or on the start page',
      h('div', { class: 'row' }, codeEl, h('div', { class: 'grow' }),
        h('button', { onclick: () => copy(app.state.joinCode) }, 'Copy'),
        h('button', { title: 'Make a new code. The old one stops working; links keep working.', onclick: () => app.send('settings.joinCode', {}).then((c) => { codeEl.textContent = `${c.slice(0, 3)}-${c.slice(3)}`; toast('New code made'); }).catch(() => {}) }, 'New code'))),
    h('div', { class: 'row' }, h('button', { class: 'primary nowrap', onclick: () => copy(message()) }, 'Copy an invite message'),
      h('span', { class: 'muted small' }, 'Link and code together, ready to paste into Discord or a text.')),
    /NimbleVTT/.test(navigator.userAgent) ? field('App link — opens the Nimble VTT app straight into this table', h('div', { class: 'row' }, h('input', { value: appLink(), readonly: true }), h('button', { onclick: () => copy(appLink()) }, 'Copy'))) : null,
    field('Player link — share with your group', h('div', { class: 'row' }, h('input', { value: player, readonly: true }), h('button', { onclick: () => copy(player) }, 'Copy'))),
    field('GM link — keep this secret (it gives full control)', h('div', { class: 'row' }, h('input', { value: gmL, readonly: true }), h('button', { onclick: () => copy(gmL) }, 'Copy'))),
    field('Voice / video call link (Discord, Meet, Zoom…) — shows a “Join voice” button for everyone',
      h('div', { class: 'row' }, voice, h('button', { onclick: () => sendQuiet('settings.update', { voiceUrl: voice.value.trim() }).then(() => toast('Saved')) }, 'Save'))),
    h('a', { href: `/api/campaigns/${cid}/export?key=${encodeURIComponent(gmKey)}`, class: 'link' }, 'Download a backup of this campaign (JSON)')));
}
function about() {
  modal('About', h('div', { class: 'stack license' },
    h('p', null, h('b', null, 'Nimble VTT'), ' is an independent product published under the Nimble 3rd Party Creator License. Nimble TTRPG © Nimble Co.'),
    h('p', null, 'This app is free to use for anyone who already owns the content, is trying the system out, or cannot afford to buy it right now. If you enjoy Nimble and are able, please support the game by purchasing the official content at ', h('a', { href: 'https://nimbleRPG.com', target: '_blank', rel: 'noopener' }, 'nimbleRPG.com'), '.'),
    h('p', { class: 'muted small' }, 'Keys: V select · M measure · P paint · W walls · F fog · Space+drag or right-drag to pan · wheel to zoom · Alt+click to ping · Shift+click to multi-select · Del removes selected tokens (GM).')));
}

// ------------------------------------------------------------------------------ state
let firstState = true;
function onState(st) {
  const prevScene = app.state?.scene?.id;
  const prevChatLen = app.state?.chat?.length || 0;
  const newMsgs = app.state ? st.chat.filter((m) => !app.state.chat.some((o) => o.id === m.id)) : [];
  app.state = st;
  if (firstState) {
    firstState = false;
    document.body.classList.toggle('is-gm', !!st.you.isGM);
    renderRail(); renderAdv();
    if (st.you.isGM) loadMonsters();
    fetch(`/api/content/rules?c=${cid}&key=${encodeURIComponent(gmKey)}`).then((r) => r.json()).then((rules) => { app.content.rules = rules; if (app.tab === 'rules') renderPanel(true); });
    if (!st.you.isGM && !Object.values(st.actors).some((a) => a.type === 'hero' && a.owner === st.you.playerId)) app.tab = 'hero';
    if (heroFromSheet) {
      const k = `nimble:fromsheet:${cid}:${heroFromSheet}`;
      if (!localStorage.getItem(k)) {
        importFromSheet(app, heroFromSheet).then((id) => { if (id) { localStorage.setItem(k, '1'); app.tab = 'hero'; renderTabs(); renderPanel(true); } });
      }
    }
    if (!tourSeen()) setTimeout(() => { if (!document.querySelector('.modal-wrap')) startTour(app.isGM()); }, 700);
  }
  if (prevScene !== st.scene?.id) { app.select([]); }
  for (const id of [...app.selected]) if (!st.scene?.tokens[id]) app.selected.delete(id);
  app.revTick++;
  app.music.update(app.state);
  renderTop(); renderTabs(); renderPanel(); renderInspector(); hotbar.render();
  board.invalidate();
  // show new rolls in the floating feed when the chat tab is not open
  if (prevChatLen && app.tab !== 'chat') {
    for (const m of newMsgs.filter((x) => x.roll || x.type === 'spell' || x.type === 'initiative' || x.type === 'ability').slice(-3)) {
      const card = h('div', { class: 'feed-card' }, h('span', { class: 'who' }, m.from.name), m.type === 'initiative' ? h('div', null, `⚔ ${m.text}`, h('ul', null, ...(m.lines || []).map((l) => h('li', null, l)))) : m.type === 'ability' ? h('div', null, h('b', null, `${m.actorName}: ${m.name}`)) : rollCard(m.type === 'resource' ? { ...m, label: m.res } : m, true));
      rollFeed.append(card);
      setTimeout(() => card.classList.add('out'), 5500);
      setTimeout(() => card.remove(), 6000);
    }
  }
}
async function loadMonsters() {
  const r = await fetch(`/api/content/monsters?c=${cid}&key=${encodeURIComponent(gmKey)}`);
  if (r.ok) { app.content.monsters = await r.json(); if (['bestiary', 'encounters'].includes(app.tab)) renderPanel(true); }
}

// ------------------------------------------------------------------------------ boot
async function boot() {
  const pub = await fetch('/api/content/public').then((r) => r.json());
  Object.assign(app.content, pub);
  initKeywords(pub.glossary, pub.spells);
  installTooltips((term, isSpell) => app.openRule(term, isSpell));
  const info = await fetch(`/api/campaigns/${cid}/info?key=${encodeURIComponent(gmKey)}`).then((r) => (r.ok ? r.json() : null));
  if (!info) { root.innerHTML = '<div class="empty big"><h2>Campaign not found</h2><p><a href="/">Back to start</a></p></div>'; return; }
  document.title = `${info.name} · Nimble VTT`;
  const known = localStorage.getItem(`nimble:pid:${cid}`);
  if (info.gm || known) { connect(localStorage.getItem('nimble:name') || ''); return; }
  // first visit as a player: ask for a name
  const name = h('input', { placeholder: 'Your name', value: localStorage.getItem('nimble:name') || '' });
  modal(`Join “${info.name}”`, h('div', { class: 'stack' }, field('What should we call you?', name),
    h('p', { class: 'muted small' }, 'You can claim an existing hero or build a new one on the Hero tab after joining.'),
    h('p', { class: 'muted small license' }, 'Nimble VTT is an independent product published under the Nimble 3rd Party Creator License. Nimble TTRPG © Nimble Co.')), [
    { label: 'Join table', primary: true, onClick: () => { const n = name.value.trim() || 'Player'; localStorage.setItem('nimble:name', n); connect(n); } }]);
}
boot();
export { newHeroWizard };

// click-to-roll dice found in rules/ability text (e.g. "1d10+5")
document.addEventListener('click', (e) => {
  const d = e.target.closest?.('.dice-link');
  if (!d || !app.state) return;
  const label = d.closest('[data-label]')?.dataset.label || d.dataset.dice;
  const minion = !!d.closest('[data-minion]');
  const inSheet = d.closest('.panel') && app.tab === 'hero' ? app.heroId : undefined;
  app.roll({ kind: 'attack', formula: d.dataset.dice, label, minion, actorId: inSheet });
});
