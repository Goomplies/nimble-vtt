// GM area resolver: everyone inside a spell/ability area rolls their save, then damage is applied
// in one click (full on a failed save, half or none on a success).
import { h, modal, field, toast } from './ui.js';
import { templateCells, tokensInCells } from './geometry.js';

/**
 * opts: { label, template, amount?, formula?, stat?, dc?, halfOnSave?, excludeTokenId?, crit? }
 */
export function openAreaResolver(app, opts) {
  const s = app.state.scene;
  if (!s) return;
  const inside = tokensInCells(s, templateCells(opts.template, s).hit)
    .filter((t) => !t.dead && t.id !== opts.excludeTokenId);
  if (!inside.length) { toast('Nobody is inside that area.', 'bad'); return; }

  const amount = h('input', { type: 'number', min: 0, value: opts.amount ?? '', placeholder: 'damage', style: { width: '80px' } });
  const formula = h('input', { value: opts.formula || '', placeholder: 'e.g. 2d6+4', style: { width: '110px' } });
  const rollBtn = h('button', { title: 'Roll this formula in chat and use the total', onclick: async () => {
    if (!formula.value.trim()) return;
    try {
      const r = await app.send('roll', { kind: 'plain', formula: formula.value.trim(), label: `${opts.label} damage`, wantTotal: true });
      amount.value = r.total;
    } catch { /* toast shown by send */ }
  } }, 'Roll');
  const stat = h('select', null, ...['STR', 'DEX', 'INT', 'WIL', 'none'].map((x) => h('option', { value: x, selected: (opts.stat || 'none') === x }, x === 'none' ? 'No save' : `${x} save`)));
  const dc = h('input', { type: 'number', value: opts.dc ?? 12, style: { width: '64px' } });
  const onSave = h('select', null,
    h('option', { value: 'half', selected: opts.halfOnSave !== false }, 'Half damage on a save'),
    h('option', { value: 'none', selected: opts.halfOnSave === false }, 'No damage on a save'));

  const rows = inside.map((t) => {
    const on = h('input', { type: 'checkbox', checked: true });
    const result = h('span', { class: 'muted small area-res' }, '—');
    const outcome = h('select', { class: 'area-out' },
      h('option', { value: 'full' }, 'Full'), h('option', { value: 'half' }, 'Half'), h('option', { value: 'none' }, 'None'));
    const row = h('div', { class: 'area-row' }, h('label', { class: 'chk grow' }, on, t.name, t.hidden ? h('span', { class: 'tag' }, 'hidden') : null), result, outcome);
    return { t, on, result, outcome, row };
  });
  const list = h('div', { class: 'area-list' }, ...rows.map((r) => r.row));
  const summary = h('div', { class: 'muted small' });

  const setDefaults = (results) => {
    for (const r of rows) {
      const res = results?.find((x) => x.tokenId === r.t.id);
      if (res) {
        r.result.className = `small area-res ${res.success ? 'ok' : 'bad'}`;
        r.result.textContent = `${res.total} ${res.success ? '✓ saved' : '✗ failed'}`;
      }
      r.outcome.value = stat.value === 'none' || !res || !res.success ? 'full' : onSave.value;
    }
  };
  onSave.onchange = () => setDefaults(lastResults);
  stat.onchange = () => setDefaults(lastResults);
  let lastResults = null;

  const rollSaves = h('button', { onclick: async () => {
    if (stat.value === 'none') { toast('Pick which save first.', 'bad'); return; }
    const ids = rows.filter((r) => r.on.checked).map((r) => r.t.id);
    if (!ids.length) return;
    try {
      lastResults = await app.send('saves.roll', { sceneId: s.id, ids, stat: stat.value, dc: Number(dc.value), label: opts.label });
      setDefaults(lastResults);
      const ok = lastResults.filter((x) => x.success).length;
      summary.textContent = `${ok} saved, ${lastResults.length - ok} failed. Change any row before applying.`;
    } catch { /* shown */ }
  } }, '🎲 Roll saves');

  modal(`Resolve: ${opts.label}`, h('div', { class: 'stack' },
    h('div', { class: 'row wrap' }, field('Damage', amount), field('or roll', h('div', { class: 'row' }, formula, rollBtn))),
    h('div', { class: 'row wrap' }, field('Save', stat), field('DC', dc), field('On a save', onSave)),
    h('div', { class: 'row' }, h('b', { class: 'grow' }, `${inside.length} inside the area`), rollSaves),
    list, summary), [
    { label: 'Cancel', onClick: () => {} },
    { label: 'Apply damage', primary: true, onClick: () => {
      const n = Number(amount.value);
      if (!(n > 0)) { toast('Enter or roll the damage first.', 'bad'); return false; }
      const groups = { full: [], half: [] };
      for (const r of rows) if (r.on.checked && groups[r.outcome.value]) groups[r.outcome.value].push(r.t.id);
      const secret = [...groups.full, ...groups.half].some((id) => s.tokens[id]?.hidden); // don't reveal an ambush in chat
      if (groups.full.length) app.send('token.damage', { sceneId: s.id, ids: groups.full, amount: n, crit: !!opts.crit, secret }).catch(() => {});
      if (groups.half.length) app.send('token.damage', { sceneId: s.id, ids: groups.half, amount: Math.floor(n / 2), secret }).catch(() => {});
      return undefined;
    } },
  ]);
  setDefaults(null);
}
