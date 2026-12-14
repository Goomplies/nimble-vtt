// Small DOM helpers, keyword linking, tooltips, modals, toasts.

// Let el.append(a, cond ? b : null) skip null/false children instead of printing "null".
const nativeAppend = Element.prototype.append;
Element.prototype.append = function append(...kids) {
  return nativeAppend.apply(this, kids.filter((k) => k != null && k !== false));
};

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv == null) continue;
          if (sk.startsWith('--')) el.style.setProperty(sk, sv); // CSS variables need setProperty
          else el.style[sk] = sv;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v; // only ever called with escaped/linkified strings
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg, kind = '') {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3100);
}

export function modal(title, body, actions = []) {
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'modal-wrap', onmousedown: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: 'modal' },
      h('div', { class: 'modal-head' }, h('h3', null, title), h('button', { class: 'icon', onclick: close, title: 'Close' }, '×')),
      h('div', { class: 'modal-body' }, body),
      actions.length ? h('div', { class: 'modal-foot' }, actions.map((a) => h('button', { class: a.primary ? 'primary' : '', onclick: () => { if (a.onClick() !== false) close(); } }, a.label))) : null));
  document.body.append(wrap);
  const first = wrap.querySelector('input,select,textarea');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, el: wrap };
}
// Esc closes the topmost dialog, wherever the focus is
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const top = [...document.querySelectorAll('.modal-wrap')].pop();
  if (top) { e.stopPropagation(); top.remove(); }
}, true);

export function field(label, input) { return h('label', { class: 'field' }, h('span', null, label), input); }

// ------------------------------------------------------------------------- keyword linking
let kwRegex = null;
let kwMap = new Map();
let spellNames = new Map();

export function initKeywords(glossary, spells) {
  kwMap = new Map();
  for (const [term, text] of Object.entries(glossary)) {
    const names = [term];
    const base = term.replace(/ X$/, '').replace(/ \(.*\)$/, '');
    if (base !== term) names.push(base);
    if (term.includes('/')) names.push(...term.split('/').map((s) => s.trim()));
    if (term.includes(', ')) names.push(...term.split(', ').map((s) => s.trim()));
    for (const n of names) if (n.length > 2 && !kwMap.has(n)) kwMap.set(n, { term, text });
  }
  for (const extra of ['Defend', 'Interpose', 'Opportunity Attack', 'Help']) {
    if (!kwMap.has(extra)) kwMap.set(extra, { term: extra, text: '', rules: 'Heroic Reactions' });
  }
  spellNames = new Map(spells.map((s) => [s.name, s]));
  const words = [...kwMap.keys(), ...spellNames.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  kwRegex = new RegExp(`(?<![\\w-])(${words.join('|')})(?![\\w-])`, 'g');
}

const DICE_RE = /\b(\d*d(?:4|6|8|10|12|20|44|66|88|100)(?:\s?[+−-]\s?\d+)?)\b/g;

/** Escape text, then wrap known keywords and dice formulas. Returns HTML. */
export function linkify(text, { dice = false } = {}) {
  let s = esc(text).replace(/\n/g, '<br>');
  if (kwRegex) {
    s = s.replace(kwRegex, (m) => {
      if (spellNames.has(m)) return `<span class="kw spell" data-spell="${esc(m)}">${m}</span>`;
      return `<span class="kw" data-kw="${esc(m)}">${m}</span>`;
    });
  }
  if (dice) s = s.replace(DICE_RE, (m) => `<span class="dice-link" data-dice="${esc(m.replace(/\s/g, '').replace('−', '-'))}">${m}</span>`);
  return s;
}

export function keywordInfo(word) { return kwMap.get(word); }
export function spellInfo(name) { return spellNames.get(name); }

// tooltip on hover for any .kw element
export function installTooltips(onOpenRule) {
  const tip = h('div', { class: 'tip', hidden: true });
  document.body.append(tip);
  let current = null;
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('.kw');
    if (!el || el === current) { if (!el) { tip.hidden = true; current = null; } return; }
    current = el;
    let title, body;
    if (el.dataset.spell) {
      const sp = spellInfo(el.dataset.spell);
      title = `${sp.name} · ${sp.tier ? `Tier ${sp.tier}` : 'Cantrip'} ${sp.school}`;
      body = `${sp.actions ? sp.actions + '. ' : ''}${sp.text}${sp.upcast ? `\nUpcast: ${sp.upcast}` : ''}`;
    } else {
      const k = keywordInfo(el.dataset.kw);
      if (!k) return;
      title = k.term;
      body = k.text || `See ${k.rules} in the rules.`;
    }
    tip.innerHTML = `<b>${esc(title)}</b><div>${esc(body).replace(/\n/g, '<br>')}</div><small>click to open in Rules</small>`;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tw = 300;
    tip.style.left = `${Math.min(window.innerWidth - tw - 8, Math.max(8, r.left))}px`;
    const below = r.bottom + 6;
    tip.style.top = `${below}px`;
    requestAnimationFrame(() => {
      const th = tip.offsetHeight;
      if (below + th > window.innerHeight - 8) tip.style.top = `${Math.max(8, r.top - th - 6)}px`;
    });
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('.kw');
    if (!el) return;
    tip.hidden = true;
    onOpenRule(el.dataset.spell || el.dataset.kw, !!el.dataset.spell);
  });
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
