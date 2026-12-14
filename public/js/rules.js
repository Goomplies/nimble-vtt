// Rules reference: search across the glossary, spells and every page of the books.
import { h, esc, linkify, debounce } from './ui.js';

function score(text, words) {
  const t = text.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (!t.includes(w)) return 0;
    s += t.split(w).length - 1;
  }
  return s;
}

function snippet(text, words) {
  const t = text.replace(/\s+/g, ' ');
  const i = t.toLowerCase().indexOf(words[0]);
  const start = Math.max(0, i - 60);
  let s = esc(t.slice(start, start + 200));
  for (const w of words) s = s.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
  return (start > 0 ? '…' : '') + s + '…';
}

export function openRule(app, panel, term, isSpell) {
  app.ruleQuery = term;
  app.rulePage = null;
  app.ruleFocus = isSpell ? `spell:${term}` : `kw:${term}`;
  app.rerender();
}

export function renderRules(app, el) {
  const rules = app.content.rules || [];
  if (app.rulePage) {
    const p = rules.find((r) => r.id === app.rulePage);
    if (p) {
      const words = (app.ruleQuery || '').toLowerCase().split(/\s+/).filter((w) => w.length > 1);
      let html = linkify(p.text.replace(/([a-z])-\n([a-z])/g, '$1$2').replace(/([^\n])\n(?=[a-z(])/g, '$1 '), { dice: true });
      for (const w of words) html = html.replace(new RegExp(`(?![^<]*>)(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
      const idx = rules.indexOf(p);
      const prev = rules[idx - 1]?.book === p.book ? rules[idx - 1] : null;
      const next = rules[idx + 1]?.book === p.book ? rules[idx + 1] : null;
      el.append(h('div', { class: 'row rule-nav' },
        h('button', { onclick: () => { app.rulePage = null; app.rerender(); } }, '← Results'),
        prev ? h('button', { onclick: () => { app.rulePage = prev.id; app.rerender(); } }, `‹ p.${prev.page}`) : null,
        next ? h('button', { onclick: () => { app.rulePage = next.id; app.rerender(); } }, `p.${next.page} ›`) : null),
        h('div', { class: 'rule-page' }, h('div', { class: 'muted small' }, `${p.book} · page ${p.page}${p.gm ? ' · GM only' : ''}`), h('h3', null, p.title), h('div', { class: 'rule-text', html })));
      return;
    }
  }
  const input = h('input', { class: 'rule-search', placeholder: 'Search rules, keywords, spells… (e.g. Hampered, grapple, rest)', value: app.ruleQuery || '' });
  input.addEventListener('input', debounce(() => { app.ruleQuery = input.value; app.ruleFocus = null; draw(); }, 200));
  const out = h('div', { class: 'rule-results' });
  el.append(input, out);
  setTimeout(() => { if (!app.ruleFocus) input.focus(); }, 0);

  function draw() {
    out.innerHTML = '';
    const q = (app.ruleQuery || '').trim();
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return browse(out);
    const gl = Object.entries(app.content.glossary).map(([k, v]) => ({ k, v, s: (k.toLowerCase() === q.toLowerCase() ? 100 : 0) + score(k, words) * 10 + score(v, words) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 8);
    const sp = app.content.spells.map((s) => ({ s, sc: (s.name.toLowerCase() === q.toLowerCase() ? 100 : 0) + score(s.name, words) * 10 + score(s.text, words) }))
      .filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 6);
    const pg = rules.map((r) => ({ r, sc: score(r.title, words) * 5 + score(r.text, words) })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, 25);
    if (gl.length) {
      out.append(h('h4', null, 'Keywords'));
      for (const g of gl) out.append(h('div', { class: `gloss ${app.ruleFocus === `kw:${g.k}` || g.k.toLowerCase() === q.toLowerCase() ? 'focus' : ''}` }, h('b', null, g.k), h('div', { html: linkify(g.v) })));
    }
    if (sp.length) {
      out.append(h('h4', null, 'Spells'));
      for (const { s } of sp) out.append(h('div', { class: `gloss ${app.ruleFocus === `spell:${s.name}` ? 'focus' : ''}` },
        h('b', null, s.name), h('span', { class: 'muted small' }, ` ${s.tier ? `Tier ${s.tier}` : 'Cantrip'} ${s.school}${s.aoe ? ', AoE' : ''} · ${s.actions}`),
        h('div', { html: linkify(s.text) }), s.upcast ? h('div', { class: 'small', html: `<i>Upcast:</i> ${linkify(s.upcast)}` }) : null));
    }
    out.append(h('h4', null, `Book pages (${pg.length})`));
    if (!pg.length) out.append(h('p', { class: 'muted' }, 'Nothing found.'));
    for (const { r } of pg) {
      out.append(h('div', { class: 'page-hit', onclick: () => { app.rulePage = r.id; app.rerender(); } },
        h('div', null, h('b', null, r.title), h('span', { class: 'muted small' }, ` · ${r.book} p.${r.page}${r.gm ? ' · GM' : ''}`)),
        h('div', { class: 'small', html: snippet(r.text, words) })));
    }
    if (app.ruleFocus) setTimeout(() => out.querySelector('.focus')?.scrollIntoView({ block: 'nearest' }), 0);
  }

  function browse(box) {
    const books = new Map();
    for (const r of rules) { if (!books.has(r.book)) books.set(r.book, []); books.get(r.book).push(r); }
    box.append(h('p', { class: 'muted small' }, 'Hover any underlined keyword anywhere in the app for its definition; click it to jump here.'));
    const order = [...books.keys()].sort((a, b) => (a === 'Core Rules' ? -1 : b === 'Core Rules' ? 1 : a.startsWith('Class') - b.startsWith('Class') || a.localeCompare(b)));
    for (const b of order) {
      const pages = books.get(b);
      const det = h('details', { open: b === 'Core Rules' }, h('summary', null, b, h('span', { class: 'muted small' }, ` ${pages.length} pages`)));
      const seen = new Set();
      for (const r of pages) {
        const t = r.title.replace(/ \(cont\.\)$/, '');
        if (seen.has(t) && b !== 'Core Rules') continue;
        seen.add(t);
        det.append(h('div', { class: 'toc', onclick: () => { app.rulePage = r.id; app.rerender(); } }, h('span', null, r.title), h('span', { class: 'muted small' }, `p.${r.page}`)));
      }
      box.append(det);
    }
  }
  draw();
}
