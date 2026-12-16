// The printable sheet: page 1 follows the layout of the Nimble character sheet (Core Rules p. 20),
// drawn fresh; page 2 has the full text of features, spells and the level history.
import { esc } from './ui.js';
import { STATS, SKILLS, heroDerived } from './nimble.js';
import { classResources } from './classes.js';
import { languageCount } from './hero.js';

const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
const SHIELD = 'M6 4 H94 V52 C94 80 70 96 50 104 C30 96 6 80 6 52 Z';
const svg = (inner, vb = '0 0 100 110', cls = '') => `<svg class="${cls}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;

function statShield(s, value, save, isKey) {
  const mark = save === 'adv' ? '▲' : save === 'dis' ? '▼' : '';
  return `<div class="pr-stat ${s}">${svg(`<path d="${SHIELD}" class="fill"/><path d="${SHIELD}" class="edge"/>
    <text x="50" y="58" class="big">${esc(sign(value))}</text>`)}
    <div class="pr-stat-lbl"><span class="mark">${mark}</span>${s}${isKey ? '<i>KEY</i>' : ''}</div></div>`;
}

const box = (label, value, cls = '') => `<div class="pr-box ${cls}"><div class="v">${value}</div><div class="l">${esc(label)}</div></div>`;
const line = (label, value, cls = '') => `<div class="pr-line ${cls}"><div class="v">${esc(value)}</div><div class="l">${esc(label)}</div></div>`;
const short = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).replace(/\s\S*$/, '')}…` : s; };

/** A copy of the sheet where every number really is a number, so nothing from a sheet can become markup. */
function cleanForPrint(raw) {
  const N = (v) => Number(v) || 0;
  const sh = { ...raw };
  for (const k of ['level', 'hp', 'maxHp', 'tempHp', 'wounds', 'maxWounds', 'hitDice', 'maxHitDice', 'mana', 'maxMana', 'defense', 'speed', 'gold', 'spellTier']) sh[k] = N(raw[k]);
  sh.stats = Object.fromEntries(STATS.map((k) => [k, N(raw.stats?.[k])]));
  sh.abilities = (Array.isArray(raw.abilities) ? raw.abilities : []).map((a) => ({ ...a, name: String(a?.name ?? ''), text: String(a?.text ?? ''), level: N(a?.level) }));
  sh.inventory = (Array.isArray(raw.inventory) ? raw.inventory : []).map((it) => ({ ...it, name: String(it?.name ?? ''), slots: N(it?.slots) || 1 }));
  sh.schools = (Array.isArray(raw.schools) ? raw.schools : []).map(String);
  sh.history = (Array.isArray(raw.history) ? raw.history : []).map((x) => ({
    level: N(x?.level), hp: N(x?.hp), hpMode: x?.hpMode === 'roll' ? 'roll' : 'flat', skill: x?.skill ? String(x.skill) : '',
    move: x?.move?.from ? { from: String(x.move.from), to: String(x.move.to) } : null, notes: Array.isArray(x?.notes) ? x.notes.map(String) : [] }));
  return sh;
}

export function renderPrint(el, doc, content) {
  const sh = cleanForPrint(doc.sheet || {});
  const d = heroDerived(sh);
  const vars = { ...sh.stats, KEY: d.KEY, LVL: d.LVL };
  const res = classResources(sh, vars);
  const used = (sh.inventory || []).reduce((n, it) => n + (Number(it.slots) || 1), 0);
  const ab = sh.abilities || [];
  const known = new Set(sh.schools || []);
  const spells = (content.spells || []).filter((s) => known.has(s.school) && (s.tier || 0) <= (sh.spellTier || 0));
  const utility = (sh.spells || []).map((x) => (content.spells || []).find((s) => s.name === x.name)).filter(Boolean);
  const resource = sh.maxMana ? `<span class="blank"></span>/${sh.maxMana}` : res[0] ? (res[0].max != null ? `<span class="blank"></span>/${res[0].max}` : esc(res[0].formula || (res[0].die ? `d${res[0].die}` : ''))) : '';
  const resourceLabel = sh.maxMana ? 'Mana' : res[0] ? res[0].label.split(' (')[0] : 'Resource';
  const ini = sh.initiativeBonus === '' || sh.initiativeBonus == null ? sh.stats.DEX : Number(sh.initiativeBonus);
  const license = 'Nimble VTT is an independent product published under the Nimble 3rd Party Creator License. Nimble TTRPG © Nimble Co. Support the game at nimbleRPG.com.';

  const page1 = `<section class="pr-page pr-land">
    <div class="pr-top">
      <div class="pr-left">
        <div class="pr-names">${line('Hero name', doc.name, 'wide')}${line('Ancestry & class', `${sh.ancestry} ${sh.class}${sh.subclass ? ` · ${sh.subclass}` : ''}`, 'wide')}</div>
        <div class="pr-stats">${STATS.map((s) => statShield(s, sh.stats[s], sh.saves?.[s], (sh.keyStats || []).includes(s))).join('')}</div>
      </div>
      <div class="pr-hp">
        <div class="pr-hp-main">${svg('<circle cx="50" cy="50" r="46" class="edge"/>', '0 0 100 100')}
          <div class="pr-hp-in"><div class="l">HP <small>(current/max)</small></div><div class="v"><span class="blank"></span> / ${sh.maxHp}</div></div></div>
        <div class="pr-hp-sub">
          <div class="pr-temp">${svg('<circle cx="50" cy="50" r="44" class="edge"/>', '0 0 100 100')}<div class="pr-in"><div class="v">${sh.tempHp || ''}</div><div class="l">Temp HP</div></div></div>
          <div class="pr-def">${svg(`<path d="${SHIELD}" class="edge"/>`)}<div class="pr-in"><div class="v">${sh.defense}</div><div class="l">Defense</div></div></div>
        </div>
      </div>
      <div class="pr-right">
        <div class="pr-names">${line('Level', sh.level)}${line('Speed', sh.speed)}${line('Size', String(sh.size || 'medium').replace(/^./, (c) => c.toUpperCase()))}</div>
        <div class="pr-boxes">${box(resourceLabel, resource)}${box('Initiative', esc(sign(ini)))}${box('Hit Dice', `<span class="blank"></span>/${sh.maxHitDice} <small>${esc(sh.hitDie)}</small>`, 'red')}${box('Wounds', `<span class="blank"></span>/${sh.maxWounds}`, 'red')}</div>
      </div>
    </div>
    <div class="pr-skills">${SKILLS.map(([n, s]) => `<div class="pr-skill ${s}"><div class="v">${esc(sign(d.skill(n)))}</div><div class="pts">${Number(sh.skills?.[n] || 0) ? `${sign(sh.skills[n])} pts` : ''}</div><div class="l">${n}</div></div>`).join('')}</div>
    <div class="pr-bottom">
      <div class="pr-panel pr-abil"><h4>Hero abilities</h4>
        ${ab.map((a) => `<p><b>${esc(a.name)}${a.level ? ` <span class="lv">L${a.level}</span>` : ''}.</b> ${esc(short(a.text, a.name.startsWith('Ancestry') || a.name.startsWith('Background') ? 110 : 150))}</p>`).join('')}
        <p class="pr-more">Full text on page 2.</p>
      </div>
      <div class="pr-panel pr-items"><h4>Items & equipment</h4>
        <table class="pr-attacks"><tr><th>Attack</th><th>Damage</th><th>Notes</th></tr>
          ${(sh.attacks || []).map((a) => `<tr><td>${esc(a.name)}</td><td>${esc(a.formula)}</td><td>${esc(short(a.notes, 60))}</td></tr>`).join('')}</table>
        <ul class="pr-inv">${(sh.inventory || []).map((it) => `<li>${esc(it.name)}${Number(it.slots) > 1 ? ` <small>(${it.slots})</small>` : ''}</li>`).join('')}<li class="blank-li"></li><li class="blank-li"></li></ul>
        <div class="pr-armor">${sh.armor ? `Armor: ${esc(sh.armor)}. ` : ''}${sh.shield ? `Shield: ${esc(sh.shield)}.` : ''}</div>
      </div>
      <div class="pr-panel pr-side">
        ${box('Inventory slots', `${used} / ${d.slots}`)}
        ${box('Gold', sh.gold || '<span class="blank"></span>')}
        <div class="pr-mini"><h4>Languages <small>(${languageCount(sh)})</small></h4><p>${esc(sh.languages || 'Common')}</p></div>
        ${sh.maxMana || sh.spellTier ? `<div class="pr-mini"><h4>Magic</h4><p>${sh.maxMana ? `Mana ${sh.maxMana}. ` : ''}${sh.spellTier ? `Spells up to tier ${sh.spellTier}. ` : ''}${known.size ? `${esc([...known].join(', '))}. ` : ''}Save DC ${d.saveDC}.</p></div>` : ''}
        ${res.length ? `<div class="pr-mini"><h4>Class</h4><p>${res.map((r) => esc(`${r.label}${r.max != null ? `: ${r.max}` : ''}${r.die ? ` (d${r.die})` : ''}${r.formula ? ` ${r.formula}` : ''}`)).join('<br>')}</p></div>` : ''}
      </div>
    </div>
    <div class="pr-license">${esc(license)}</div>
  </section>`;

  const tiers = {};
  for (const s of spells) (tiers[s.tier || 0] = tiers[s.tier || 0] || []).push(s);
  const spellHtml = (s) => `<p><b>${esc(s.name)}</b> <span class="lv">${esc(s.school === 'Utility' ? `${s.element || ''} utility` : s.school)} · ${esc(s.actions || '')}</span> ${esc(s.text)}${s.upcast ? ` <i>Upcast:</i> ${esc(s.upcast)}` : ''}${s.highLevels ? ` <i>High levels:</i> ${esc(s.highLevels)}` : ''}</p>`;
  const page2 = `<section class="pr-page pr-port">
    <h2>${esc(doc.name)} <small>Level ${sh.level} ${esc(sh.ancestry)} ${esc(sh.class)}${sh.subclass ? ` · ${esc(sh.subclass)}` : ''}</small></h2>
    <div class="pr-cols">
      <h3>Abilities</h3>
      ${ab.map((a) => `<p><b>${esc(a.name)}</b>${a.level ? ` <span class="lv">Level ${a.level}${a.from ? ` · ${esc(a.from)}` : ''}</span>` : ''}. ${esc(a.text)}</p>`).join('')}
      ${spells.length || utility.length ? '<h3>Spells</h3>' : ''}
      ${Object.keys(tiers).sort((a, b) => a - b).map((t) => `<h4>${Number(t) ? `Tier ${t}` : 'Cantrips'}</h4>${tiers[t].map(spellHtml).join('')}`).join('')}
      ${utility.length ? `<h4>Utility spells</h4>${utility.map(spellHtml).join('')}` : ''}
      ${(sh.history || []).length ? `<h3>Level history</h3>${sh.history.map((x) => `<p>Level ${x.level}: +${x.hp} HP (${x.hpMode === 'roll' ? 'rolled' : 'flat'})${x.skill ? `, +1 ${esc(x.skill)}` : ''}${x.move ? `, moved 1 point ${esc(x.move.from)} → ${esc(x.move.to)}` : ''}${x.notes?.length ? `; ${esc(x.notes.join('; '))}` : ''}.</p>`).join('')}` : ''}
      ${sh.notes ? `<h3>Notes</h3><p class="pre">${esc(sh.notes)}</p>` : ''}
    </div>
    <div class="pr-license">${esc(license)}</div>
  </section>`;
  el.innerHTML = page1 + page2;
  return el;
}

