// The printable sheet: page 1 follows the layout of the Nimble character sheet (Core Rules p. 20),
// drawn fresh; page 2 has the full text of features, spells and the level history.
import { esc } from './ui.js';
import { STATS, SKILLS, heroDerived } from './nimble.js';
import { classResources } from './classes.js';
import { languageCount } from './hero.js';
import { STAT_COLOR, icon, roughFrame, FLOURISH } from './sheetart.js';

const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
const SKILL_STAT = Object.fromEntries(SKILLS);

/** A stat box like the Nimble sheet: inked square, ▲ diamond above for an advantaged save, ▼ below for disadvantaged. */
function statBox(s, value, save, isKey, seed) {
  const c = STAT_COLOR[s];
  return `<div class="pr-stat ${s}" style="--c:${c}">
    <div class="dia up ${save === 'adv' ? 'on' : ''}" title="advantaged save"></div>
    <div class="sq">${roughFrame(c, seed)}<span class="big">${esc(sign(value))}</span>${isKey ? '<span class="key">KEY</span>' : ''}</div>
    <div class="tag">${icon(s)}<b>${s}</b></div>
    <div class="dia down ${save === 'dis' ? 'on' : ''}" title="disadvantaged save"></div>
  </div>`;
}
/** A labelled inked box (Resource, Initiative, Hit Dice, Wounds). */
function infoBox(label, value, color, seed, iconName, extra = '', cls = '') {
  return `<div class="pr-info ${cls}" style="--c:${color}">
    ${iconName ? `<span class="badge">${icon(iconName)}</span>` : ''}${extra}
    <div class="sq">${roughFrame(color, seed)}<span class="v">${value}</span></div>
    <div class="l">${esc(label)}</div></div>`;
}
const head = (label, value, cls = '') => `<div class="pr-head ${cls}"><div class="l">${esc(label)}</div><div class="v">${esc(value)}</div></div>`;
const short = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).replace(/\s\S*$/, '')}…` : s; };
const title = (iconName, text, extra = '') => `<h4 class="pr-title">${icon(iconName)}<span>${esc(text)}</span>${extra}</h4>`;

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
  const resource = sh.maxMana ? `<span class="blank"></span><i>/</i>${sh.maxMana}` : res[0] ? (res[0].max != null ? `<span class="blank"></span><i>/</i>${res[0].max}` : esc(res[0].formula || (res[0].die ? `d${res[0].die}` : ''))) : '';
  const resourceLabel = sh.maxMana ? 'Mana' : res[0] ? res[0].label.split(' (')[0] : 'Resource';
  const ini = sh.initiativeBonus === '' || sh.initiativeBonus == null ? sh.stats.DEX : Number(sh.initiativeBonus);
  const license = 'Nimble VTT is an independent product published under the Nimble 3rd Party Creator License. Nimble TTRPG © Nimble Co. Support the game at nimbleRPG.com.';

  const ink = '#3b3a36';
  const room = Math.max(140, Math.min(600, Math.floor(2000 / Math.max(1, ab.length)))); // characters per ability on page 1
  const blank = '<span class="blank"></span>';
  const page1 = `<section class="pr-page pr-land">
    <div class="pr-frame">${FLOURISH}${FLOURISH}${FLOURISH}${FLOURISH}</div>
    <div class="pr-top">
      <div class="pr-left">
        <div class="pr-heads">${head('Hero name', doc.name, 'wide')}${head('Ancestry & class', `${sh.ancestry} ${sh.class}`, 'wide')}</div>
        ${sh.subclass ? `<div class="pr-subclass">${esc(sh.subclass)}</div>` : ''}
        <div class="pr-stats">${STATS.map((s, i) => statBox(s, sh.stats[s], sh.saves?.[s], (sh.keyStats || []).includes(s), 11 + i)).join('')}</div>
      </div>
      <div class="pr-hp">
        ${infoBox('Hit points (current / max)', `${blank}<i>/</i>${sh.maxHp}`, STAT_COLOR.STR, 31, 'heart', '', 'hp')}
        <div class="pr-hp-sub">
          ${infoBox('Temp HP', '', ink, 32, 'heart')}
          ${infoBox('Defense', String(sh.defense), ink, 33, 'shield')}
        </div>
      </div>
      <div class="pr-right">
        <div class="pr-heads">${head('Level', sh.level, 'num')}${head('Speed', sh.speed, 'num')}${head('Size', String(sh.size || 'medium').replace(/^./, (c) => c.toUpperCase()))}</div>
        <div class="pr-infos">
          ${infoBox(resourceLabel, resource, ink, 21, '', `<span class="lvl-ring">${sh.level}</span>`)}
          ${infoBox('Initiative', esc(sign(ini)), STAT_COLOR.DEX, 22, 'DEX')}
          ${infoBox('Hit Dice', `${blank}<i>/</i>${sh.maxHitDice}<small>${esc(sh.hitDie)}</small>`, STAT_COLOR.STR, 23, 'STR')}
          ${infoBox('Wounds', `${blank}<i>/</i>${sh.maxWounds}`, STAT_COLOR.STR, 24, 'STR')}
        </div>
      </div>
    </div>
    <div class="pr-skills">${SKILLS.map(([n, st], i) => `<div class="pr-skill" style="--c:${STAT_COLOR[st]}">
      <span class="badge">${icon(st)}</span>
      <div class="sq">${roughFrame(STAT_COLOR[SKILL_STAT[n]], 40 + i)}<span class="v">${esc(sign(d.skill(n)))}</span>${Number(sh.skills?.[n] || 0) ? `<span class="pts">${esc(sign(sh.skills[n]))}</span>` : ''}</div>
      <div class="l">${n}</div></div>`).join('')}</div>
    <div class="pr-bottom">
      <div class="pr-panel pr-abil">${title('swirl', 'Hero abilities')}
        <div class="cols">${ab.map((a) => `<p><b>${esc(a.name)}${a.level ? ` <span class="lv">${a.level}</span>` : ''}.</b> ${esc(short(a.text, room))}</p>`).join('')}
        <p class="pr-more">Full text on page 2.</p></div>
      </div>
      <div class="pr-panel pr-items">${title('gem', 'Items & equipment')}
        <table class="pr-attacks"><tr><th>Attack</th><th>Damage</th><th>Notes</th></tr>
          ${(sh.attacks || []).map((a) => `<tr><td>${esc(a.name)}</td><td class="dmg">${esc(a.formula)}</td><td>${esc(short(a.notes, 60))}</td></tr>`).join('')}</table>
        <ul class="pr-inv">${(sh.inventory || []).map((it) => `<li>${esc(it.name)}${Number(it.slots) > 1 ? ` <small>(${it.slots} slots)</small>` : ''}</li>`).join('')}<li class="blank-li"></li><li class="blank-li"></li><li class="blank-li"></li></ul>
        <div class="pr-armor">${sh.armor ? `Armor: ${esc(sh.armor)}. ` : ''}${sh.shield ? `Shield: ${esc(sh.shield)}.` : ''}</div>
      </div>
      <div class="pr-side">
        <div class="pr-slots"><div class="l">Equipment slots<br><small>(10 + STR)</small></div><div class="ring">${used}<small>/${d.slots}</small></div></div>
        <div class="pr-mini">${title('coin', 'Gold')}<p class="gold">${sh.gold || ''}</p></div>
        <div class="pr-mini">${title('talk', 'Languages', ` <small>(${languageCount(sh)})</small>`)}<p>${esc(sh.languages || 'Common')}</p></div>
        ${sh.maxMana || sh.spellTier ? `<div class="pr-mini">${title('spark', 'Magic')}<p>${sh.maxMana ? `Mana ${sh.maxMana}. ` : ''}${sh.spellTier ? `Spells up to tier ${sh.spellTier}. ` : ''}${known.size ? `${esc([...known].join(', '))}. ` : ''}Save DC ${d.saveDC}.</p></div>` : ''}
        ${res.length ? `<div class="pr-mini">${title('swirl', 'Class')}<p>${res.map((r) => esc(`${r.label}${r.max != null ? `: ${r.max}` : ''}${r.die ? ` (d${r.die})` : ''}${r.formula ? ` ${r.formula}` : ''}`)).join('<br>')}</p></div>` : ''}
      </div>
    </div>
    <div class="pr-license">${esc(license)}</div>
  </section>`;

  const tiers = {};
  for (const s of spells) (tiers[s.tier || 0] = tiers[s.tier || 0] || []).push(s);
  const spellHtml = (s) => `<p><b>${esc(s.name)}</b> <span class="lv">${esc(s.school === 'Utility' ? `${s.element || ''} utility` : s.school)} · ${esc(s.actions || '')}</span> ${esc(s.text)}${s.upcast ? ` <i>Upcast:</i> ${esc(s.upcast)}` : ''}${s.highLevels ? ` <i>High levels:</i> ${esc(s.highLevels)}` : ''}</p>`;
  const page2 = `<section class="pr-page pr-port">
    <div class="pr-frame">${FLOURISH}${FLOURISH}${FLOURISH}${FLOURISH}</div>
    <h2>${esc(doc.name)} <small>Level ${sh.level} ${esc(sh.ancestry)} ${esc(sh.class)}${sh.subclass ? ` · ${esc(sh.subclass)}` : ''}</small></h2>
    <div class="pr-cols">
      <h3>${icon('swirl')}Abilities</h3>
      ${ab.map((a) => `<p><b>${esc(a.name)}</b>${a.level ? ` <span class="lv">Level ${a.level}${a.from ? ` · ${esc(a.from)}` : ''}</span>` : ''}. ${esc(a.text)}</p>`).join('')}
      ${spells.length || utility.length ? `<h3>${icon('spark')}Spells</h3>` : ''}
      ${Object.keys(tiers).sort((a, b) => a - b).map((t) => `<h4>${Number(t) ? `Tier ${t}` : 'Cantrips'}</h4>${tiers[t].map(spellHtml).join('')}`).join('')}
      ${utility.length ? `<h4>Utility spells</h4>${utility.map(spellHtml).join('')}` : ''}
      ${(sh.history || []).length ? `<h3>${icon('DEX')}Level history</h3>${sh.history.map((x) => `<p>Level ${x.level}: +${x.hp} HP (${x.hpMode === 'roll' ? 'rolled' : 'flat'})${x.skill ? `, +1 ${esc(x.skill)}` : ''}${x.move ? `, moved 1 point ${esc(x.move.from)} → ${esc(x.move.to)}` : ''}${x.notes?.length ? `; ${esc(x.notes.join('; '))}` : ''}.</p>`).join('')}` : ''}
      ${sh.notes ? `<h3>${icon('INT')}Notes</h3><p class="pre">${esc(sh.notes)}</p>` : ''}
    </div>
    <div class="pr-lines">${title('INT', sh.notes ? 'More notes' : 'Notes')}</div>
    <div class="pr-license">${esc(license)}</div>
  </section>`;
  el.innerHTML = page1 + page2;
  return el;
}

