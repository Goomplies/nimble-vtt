// A short first-visit tour: a few coach marks that point at the parts of the screen that matter.
// Shown once per browser (localStorage "nimble:tour"); the ? button in the top bar replays it.
import { h } from './ui.js';

const KEY = 'nimble:tour';

const PLAYER = [
  { sel: '#board', title: 'Welcome to the table!', text: 'This is the map. Drag your hero’s round puck to move. Right-drag (or two fingers) to look around, and scroll or pinch to zoom. Parts you have not seen yet stay dark.' },
  { sel: '.tabs', title: 'Your hero and the rules', text: 'Open the Hero tab for your sheet. Click any attack, skill or save to roll it, and use ▲ Level up when your GM says so. Spells lets you preview an area on the map before you cast, and Rules searches the whole book.' },
  { sel: '.adv-bar', title: 'Advantage in one click', text: 'Set advantage or disadvantage here before you roll. It goes back to normal after each roll.' },
  { sel: '.hotbar', title: 'Your hotbar', text: 'Press the ☆ next to anything on your sheet to pin it here. Then the number keys 1–0 roll it, even when the sheet is closed.' },
  { sel: '.rail', title: 'Tools', text: 'Select, measure distance, and draw or write notes on the map (✎). Alt+click (or a long press) pings a spot so everyone looks there.' },
  { sel: '.sound-wrap, .sound', title: 'Sound', text: 'When your GM plays music or rain, it comes through here. Set your own volume, or mute it.' },
  { sel: '.tour-btn', title: 'That’s it!', text: 'Click ? any time to see this again. Have a great game.' },
];

const GM = [
  { sel: '#board', title: 'Welcome, Game Master!', text: 'This is your map. You see everything; players only see what their heroes can see. Turn on “View as players” in the top bar to check.' },
  { sel: '.tabs', title: 'Your prep tabs', text: 'Gold tabs are only for you. Session has the checklist, recap, music and backups. Scenes builds maps, Bestiary places monsters (hidden if you like), Encounters saves fights.' },
  { sel: '.rail', title: 'Map tools', text: 'Paint rooms (P), draw walls and doors (W), brush fog (F), and draw notes (D). ✸ (A) drops a spell area, rolls everyone’s saves and applies damage in one go.' },
  { sel: '.hotbar', title: 'Monster hotbar', text: 'Select a monster and its attacks appear here. Keys 1–0 roll them.' },
  { sel: '.invite-btn', title: 'Invite your players', text: 'Send the player link. Keep the GM link (this page’s address) private. You can also add a voice-call link here.' },
  { sel: '.tour-btn', title: 'Ready to play', text: 'Start with the Session tab when your group arrives. Click ? any time to see this again.' },
];

export const tourSeen = () => localStorage.getItem(KEY) === 'done';

export function startTour(isGM) {
  document.querySelector('.tour')?.remove();
  const steps = (isGM ? GM : PLAYER).filter((s, i, all) => i === 0 || i === all.length - 1 || visible(s.sel));
  let i = 0;
  const spot = h('div', { class: 'tour-spot' });
  const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-live': 'polite' });
  const wrap = h('div', { class: 'tour' }, spot, card);
  document.body.append(wrap);
  const finish = () => { localStorage.setItem(KEY, 'done'); wrap.remove(); removeEventListener('resize', show); removeEventListener('keydown', key, true); };
  const key = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); finish(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' && i > 0) { e.stopPropagation(); i--; show(); }
  };
  const next = () => { if (++i >= steps.length) finish(); else show(); };
  function show() {
    const s = steps[i];
    const el = target(s.sel);
    const r = el?.getBoundingClientRect();
    const pad = 6;
    if (r && s.sel !== '#board') {
      Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`, display: 'block' });
    } else spot.style.display = 'none';
    card.innerHTML = '';
    card.append(
      h('div', { class: 'tour-step muted small' }, `${i + 1} / ${steps.length}`),
      h('h3', null, s.title), h('p', null, s.text),
      h('div', { class: 'row' },
        h('button', { class: 'link small', onclick: finish }, 'Skip tour'), h('div', { class: 'grow' }),
        i > 0 ? h('button', { onclick: () => { i--; show(); } }, 'Back') : null,
        h('button', { class: 'primary', onclick: next }, i === steps.length - 1 ? 'Let’s play' : 'Next')));
    place(card, r && s.sel !== '#board' ? r : null);
    card.querySelector('.primary').focus();
  }
  addEventListener('resize', show);
  addEventListener('keydown', key, true);
  show();
}

function target(sel) {
  for (const one of sel.split(',')) { const el = document.querySelector(one.trim()); if (el && el.getBoundingClientRect().width > 0) return el; }
  return null;
}
const visible = (sel) => !!target(sel);

/** Put the card next to the highlighted box, on whichever side has room. */
function place(card, r) {
  const W = innerWidth, H = innerHeight, cw = Math.min(320, W - 24);
  card.style.width = `${cw}px`;
  const ch = card.offsetHeight || 180;
  let x, y;
  if (!r) { x = (W - cw) / 2; y = (H - ch) / 2; }
  else if (r.right + cw + 24 < W) { x = r.right + 16; y = r.top; }
  else if (r.left - cw - 24 > 0) { x = r.left - cw - 16; y = r.top; }
  else if (r.bottom + ch + 24 < H) { x = r.left; y = r.bottom + 16; }
  else { x = r.left; y = r.top - ch - 16; }
  card.style.left = `${Math.max(12, Math.min(W - cw - 12, x))}px`;
  card.style.top = `${Math.max(12, Math.min(H - ch - 12, y))}px`;
}
