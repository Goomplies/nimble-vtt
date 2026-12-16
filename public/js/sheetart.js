// Drawing bits for the character sheet, in the spirit of the Nimble sheet: hand-inked frames,
// a small icon for each stat, the HP cloud. All drawn here from scratch (no art from the books).

export const STAT_COLOR = { STR: '#a8322b', DEX: '#3f7a35', INT: '#3d5a8c', WIL: '#c08a17' };

// 24×24 icons, filled with currentColor
export const ICON = {
  // a clenched fist
  STR: '<path d="M5.5 9.2c0-1.3 1-2.2 2.2-2.2.4 0 .8.1 1.1.3.3-.9 1.1-1.5 2.1-1.5.6 0 1.1.2 1.5.6.4-.6 1.1-1 1.9-1 1.1 0 2 .8 2.2 1.8.3-.1.6-.2.9-.2 1.3 0 2.3 1 2.3 2.3v4.2c0 3.6-2.8 6.5-6.4 6.5H11c-3 0-5.5-2.4-5.5-5.4v-1.1c-1-.4-1.8-1.4-1.8-2.6 0-.9.5-1.7 1.8-2.1zm2.1.2c-.5 0-.9.4-.9.9v1.5c0 .5.4.9.9.9s.9-.4.9-.9v-1.5c0-.5-.4-.9-.9-.9zm3.1-1.6c-.5 0-.9.4-.9.9v2.8c0 .5.4.9.9.9s.9-.4.9-.9V8.7c0-.5-.4-.9-.9-.9zm3.4-.4c-.5 0-.9.4-.9.9v3c0 .5.4.9.9.9s.9-.4.9-.9v-3c0-.5-.4-.9-.9-.9zm3.3.8c-.5 0-.9.4-.9.9v2.4c0 .5.4.9.9.9s.9-.4.9-.9v-2.4c0-.5-.4-.9-.9-.9z"/>',
  // a lightning bolt with a speed streak
  DEX: '<path d="M14.2 1.8 5.6 13.4h5.6l-2 8.8 9.3-12.6h-5.7l1.4-7.8z"/><path d="M2.5 9.5h3.2M1.8 12.5h2.5M3 15.5h2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none"/>',
  // a rolled scroll
  INT: '<path d="M6.5 4h10.8c1.5 0 2.7 1.2 2.7 2.7S18.8 9.4 17.3 9.4H17V17c0 1.7-1.3 3-3 3H5.6c-1.5 0-2.6-1.2-2.6-2.6s1.2-2.6 2.6-2.6H7V6.5C7 5.6 6.8 4.8 6.5 4zm2.4 4v1.2h5.8V8H8.9zm0 2.8V12h5.8v-1.2H8.9zm0 2.8v1.2h4.2v-1.2H8.9z"/>',
  // a flame
  WIL: '<path d="M12.3 1.8c.6 2.6 2.3 4 3.8 5.7 1.6 1.8 3 3.7 3 6.5 0 4.3-3.2 7.8-7.2 7.8S4.8 18.3 4.8 14c0-2.7 1.3-4.6 2.9-6.2-.1 1.6.4 2.9 1.6 3.6-.3-3.6 1.1-6.6 3-9.6zM12 13c-1.4 1.4-2.5 2.5-2.5 4.1 0 1.5 1.1 2.6 2.5 2.6s2.5-1.1 2.5-2.6c0-1.6-1.1-2.7-2.5-4.1z"/>',
  // swirl (hero abilities)
  swirl: '<path d="M12.2 3.2c4.8 0 8.6 3.6 8.6 8.2 0 3.7-2.9 6.5-6.5 6.5-2.9 0-5.1-2.2-5.1-4.9 0-2.2 1.7-3.9 3.9-3.9 1.7 0 3 1.3 3 2.9 0 1.3-1 2.3-2.3 2.3-.9 0-1.6-.7-1.6-1.5h-1.6c0 1.8 1.4 3.2 3.2 3.2 2.2 0 3.9-1.7 3.9-4 0-2.6-2.1-4.6-4.6-4.6-3.1 0-5.6 2.5-5.6 5.6 0 3.7 3 6.6 6.8 6.6-1.4.9-3 1.4-4.8 1.4-4.9 0-8.8-3.7-8.8-8.6 0-5.2 4.3-9.2 9.5-9.2z"/>',
  // a cut gem (items)
  gem: '<path d="M7 3h10l4.5 5.5L12 21.5 2.5 8.5 7 3zm.9 1.6L5.2 8h3.9l1.6-3.4H7.9zm4.1 0L10.5 8h3l-1.5-3.4zm1.3 0L14.9 8h3.9l-2.7-3.4h-2.8zM4.9 9.6l5.6 7.7-2.1-7.7H4.9zm5.2 0 1.9 7.2 1.9-7.2h-3.8zm5.5 0-2.1 7.7 5.6-7.7h-3.5z"/>',
  // a heart (hit points)
  heart: '<path d="M12 20.8 4.4 13.4C2.2 11.3 2 7.9 4 5.8c2-2 5.2-1.9 7.1.2l.9 1 .9-1c1.9-2.1 5.1-2.2 7.1-.2 2 2.1 1.8 5.5-.4 7.6z"/>',
  // a shield (defense)
  shield: '<path d="M12 2.2 20 5v6.3c0 5.1-3.4 8.9-8 10.5-4.6-1.6-8-5.4-8-10.5V5z"/>',
  // a coin (gold)
  coin: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="#fff" stroke-width="1.3"/>',
  // a speech bubble (languages)
  talk: '<path d="M4 4h16c1.1 0 2 .9 2 2v9c0 1.1-.9 2-2 2h-8l-5 4v-4H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>',
  // a star burst (magic)
  spark: '<path d="M12 1.5l2.3 7.2 7.2 2.3-7.2 2.3L12 20.5l-2.3-7.2-7.2-2.3 7.2-2.3z"/>',
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${ICON[name] || ''}</svg>`;

// Small deterministic wobble so every frame looks inked by hand, but prints the same each time.
function rng(seed) { let s = seed * 9301 + 49297; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
function wobbleRect(w, h, r, seed, inset = 0) {
  const R = rng(seed);
  const j = (n = 1) => (R() - 0.5) * n;
  const x0 = inset + j(), y0 = inset + j(), x1 = w - inset + j(), y1 = h - inset + j();
  // corners slightly rounded, edges bow a little
  return `M${x0 + r},${y0} Q${w / 2 + j(2)},${y0 + j(1.4)} ${x1 - r},${y0 + j()} Q${x1},${y0} ${x1},${y0 + r}`
    + ` Q${x1 + j(1.4)},${h / 2 + j(2)} ${x1 + j()},${y1 - r} Q${x1},${y1} ${x1 - r},${y1}`
    + ` Q${w / 2 + j(2)},${y1 + j(1.4)} ${x0 + r + j()},${y1} Q${x0},${y1} ${x0},${y1 - r}`
    + ` Q${x0 + j(1.4)},${h / 2 + j(2)} ${x0},${y0 + r} Q${x0},${y0} ${x0 + r},${y0}Z`;
}

/** A hand-inked frame that stretches to fill its parent (position: relative). */
export function roughFrame(color, seed = 1, { w = 100, h = 80, r = 4, double = true, width = 2.2 } = {}) {
  const a = wobbleRect(w, h, r, seed, 2.5);
  const b = double ? wobbleRect(w, h, r, seed + 7, 4) : '';
  return `<svg class="frame" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">`
    + `<path d="${a}" fill="none" stroke="${color}" stroke-width="${width}" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`
    + (b ? `<path d="${b}" fill="none" stroke="${color}" stroke-width="${width * 0.45}" opacity=".55" vector-effect="non-scaling-stroke"/>` : '')
    + '</svg>';
}

/** Corner flourish for the page frame (drawn once, mirrored by CSS). */
export const FLOURISH = `<svg class="flourish" viewBox="0 0 60 60" aria-hidden="true"><path d="M4 56V20C4 10 10 4 20 4h36" fill="none" stroke="#8c7a5e" stroke-width="1.6"/>
  <path d="M10 50V24c0-8 6-14 14-14h26" fill="none" stroke="#8c7a5e" stroke-width=".8"/>
  <path d="M8 34c6-2 9-7 8-13-5 1-8 5-8 9 0-6 4-11 10-12M34 8c-2 6-7 9-13 8 1-5 5-8 9-8-6 0-11 4-12 10" fill="none" stroke="#8c7a5e" stroke-width="1.2" stroke-linecap="round"/>
  <circle cx="16" cy="16" r="2.2" fill="#8c7a5e"/></svg>`;
