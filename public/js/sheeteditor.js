// The editable character sheet (stats, saves, health, skills, attacks, abilities, magic, gear, notes),
// shared by the /sheet page and the character maker. Storage is up to the caller (ctx.changed()).
import { h, toast, modal, field, linkify } from './ui.js';
import { STATS, SKILLS, heroDerived } from './nimble.js';
import { classResources } from './classes.js';
import { pickPhoto } from './photo.js';
import { undoLevel, recompute, ARMOR, SHIELDS, armorDefense, SCHOOLS, languageCount } from './hero.js';
import { openLevelUp } from './levelup.js';
import { STAT_COLOR, icon, roughFrame } from './sheetart.js';

const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * ctx: { main: element to draw into, content, getDoc() -> { name, img, sheet }, canEdit() -> bool,
 *        changed() -> save somehow, uploadPhoto(blob) -> url, onRename?(name) }
 */
export function createSheetEditor(ctx) {
  let main = ctx.main;
  let doc = null;
  let canEdit = false;
  let content = ctx.content;
  const changed = () => ctx.changed();

  function set(path, value) {
    const sh = doc.sheet;
    const before = JSON.parse(JSON.stringify(sh));
    const keys = path.split('.');
    let o = sh;
    for (const k of keys.slice(0, -1)) o = o[k] = o[k] || {};
    o[keys.at(-1)] = value;
    if (path.startsWith('stats.') || path === 'armor' || path === 'shield') recompute(sh, content.options.classes[sh.class], before);
    changed();
    render();
  }
  const inp = (path, value, attrs = {}) => h('input', { value: value ?? '', disabled: !canEdit, onchange: (e) => set(path, attrs.type === 'number' ? num(e.target.value) : e.target.value), ...attrs });
  const nIn = (path, value, attrs = {}) => inp(path, value, { type: 'number', class: 'n', inputmode: 'numeric', ...attrs });

  function render() {
    doc = ctx.getDoc(); canEdit = ctx.canEdit(); content = ctx.content;
    const y = window.scrollY;
    const sh = doc.sheet;
    const opts = content.options;
    const c = opts.classes[sh.class];
    const d = heroDerived(sh);
    const vars = { ...sh.stats, KEY: d.KEY, LVL: d.LVL };
    main.innerHTML = '';
    if (!canEdit) main.append(h('div', { class: 'sp-ro small' }, 'Read-only view. Only the person with the private link can change this hero.'));

    // --- top
    const photo = h('button', { class: 'sp-photo', disabled: !canEdit, title: canEdit ? 'Change photo' : '', onclick: async () => {
      const url = await pickPhoto({ upload: ctx.uploadPhoto }, { title: 'Hero photo', current: doc.img, ring: '#e8c26a' });
      if (url === null) return;
      doc.img = url; changed(); render();
    } }, doc.img ? h('img', { src: doc.img, alt: '' }) : h('span', null, canEdit ? '+ photo' : (doc.name || '?')[0]));
    const nameIn = h('input', { class: 'sp-name', value: doc.name, disabled: !canEdit, maxlength: 60, onchange: (e) => { doc.name = e.target.value.trim() || 'Hero'; ctx.onRename?.(doc.name); changed(); } });
    const sub = sh.subclass ? ` · ${sh.subclass}` : '';
    main.append(h('section', { class: 'sp-card sp-top' }, photo,
      h('div', { class: 'grow' }, nameIn,
        h('div', { class: 'sp-line' }, `Level ${sh.level} ${sh.ancestry} ${sh.class}${sub}`),
        h('div', { class: 'muted small' }, sh.background ? `Background: ${sh.background}` : '')),
      canEdit ? h('div', { class: 'sp-lv' },
        h('button', { class: 'primary big', disabled: sh.level >= 20, onclick: () => openLevelUp(doc.sheet, content, doc.name, (next) => { doc.sheet = next; changed(); render(); }) }, sh.level >= 20 ? 'Level 20!' : `▲ Level up to ${sh.level + 1}`),
        (sh.history || []).length ? h('button', { class: 'link small', onclick: () => {
          if (!confirm(`Undo level ${sh.level}? Features, picks and HP gained at that level are removed.`)) return;
          doc.sheet = undoLevel(sh); changed(); render(); toast(`Back to level ${doc.sheet.level}`);
        } }, `↶ Undo level ${sh.level}`) : null) : null));

    // --- stats & saves: boxes like the Nimble sheet, ▲ diamond above for an advantaged save, ▼ below for disadvantaged
    const dia = (s, kind) => {
      const on = (sh.saves?.[s] || '') === kind;
      return h('button', { class: `sp-dia ${kind === 'adv' ? 'up' : 'down'} ${on ? 'on' : ''}`, disabled: !canEdit,
        title: kind === 'adv' ? 'Advantaged save (▲) — tap to mark' : 'Disadvantaged save (▼) — tap to mark',
        'aria-label': `${s} ${kind === 'adv' ? 'advantaged' : 'disadvantaged'} save${on ? ' (marked)' : ''}`,
        onclick: () => set(`saves.${s}`, on ? '' : kind) });
    };
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('STR')}<span>Stats &amp; saves</span>` }),
      h('div', { class: 'sp-stats' }, ...STATS.map((s, i) => h('div', { class: `sp-shield ${s}`, style: { '--c': STAT_COLOR[s] } },
        dia(s, 'adv'),
        h('div', { class: 'sq' }, h('span', { class: 'fr', html: roughFrame(STAT_COLOR[s], 11 + i) }),
          nIn(`stats.${s}`, sh.stats[s], { min: -5, max: 10, 'aria-label': s }),
          (sh.keyStats || []).includes(s) ? h('i', { class: 'key' }, 'KEY') : null),
        h('span', { class: 'lbl', html: `${icon(s)}<b>${s}</b>` }),
        dia(s, 'dis')))),
      h('p', { class: 'muted small' }, 'Tap ▲ above a stat for an advantaged save, ▼ below it for a disadvantaged one.')));

    // --- vitals
    const res = classResources(sh, vars);
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('WIL')}<span>Health &amp; defense</span>` }),
      h('div', { class: 'sp-vitals' },
        h('label', { class: 'sp-v big' }, h('span', null, 'HP'), h('div', { class: 'row' }, nIn('hp', sh.hp), h('span', null, '/'), nIn('maxHp', sh.maxHp))),
        h('label', { class: 'sp-v' }, h('span', null, 'Temp HP'), nIn('tempHp', sh.tempHp)),
        h('label', { class: 'sp-v' }, h('span', null, 'Wounds'), h('div', { class: 'row' }, nIn('wounds', sh.wounds), h('span', null, '/'), nIn('maxWounds', sh.maxWounds))),
        h('label', { class: 'sp-v' }, h('span', null, `Hit Dice (${sh.hitDie})`), h('div', { class: 'row' }, nIn('hitDice', sh.hitDice), h('span', null, '/'), nIn('maxHitDice', sh.maxHitDice))),
        h('label', { class: 'sp-v' }, h('span', null, 'Defense'), nIn('defense', sh.defense)),
        h('label', { class: 'sp-v' }, h('span', null, 'Initiative'), inp('initiativeBonus', sh.initiativeBonus === '' || sh.initiativeBonus == null ? '' : sh.initiativeBonus, { class: 'n', placeholder: sign(sh.stats.DEX), title: 'Blank = your DEX' })),
        h('label', { class: 'sp-v' }, h('span', null, 'Speed'), nIn('speed', sh.speed)),
        h('label', { class: 'sp-v' }, h('span', null, 'Size'), h('select', { disabled: !canEdit, onchange: (e) => set('size', e.target.value) }, ...['tiny', 'small', 'medium', 'large', 'huge'].map((z) => h('option', { value: z, selected: sh.size === z }, z)))),
        sh.maxMana || c?.mana ? h('label', { class: 'sp-v' }, h('span', null, 'Mana'), h('div', { class: 'row' }, nIn('mana', sh.mana), h('span', null, '/'), nIn('maxMana', sh.maxMana))) : null,
        sh.spellTier ? h('div', { class: 'sp-v' }, h('span', null, 'Spell tier'), h('b', null, sh.spellTier)) : null),
      h('div', { class: 'row wrap sp-armor' },
        field('Armor', h('select', { disabled: !canEdit, onchange: (e) => set('armor', e.target.value) }, ...Object.keys(ARMOR).map((k) => h('option', { value: k, selected: (sh.armor || '') === k }, k || 'No armor')))),
        field('Shield', h('select', { disabled: !canEdit, onchange: (e) => set('shield', e.target.value) }, ...Object.keys(SHIELDS).map((k) => h('option', { value: k, selected: (sh.shield || '') === k }, k || 'No shield')))),
        h('span', { class: 'muted small' }, `Armor + shield give ${armorDefense(sh) + (sh.defenseBonus || 0)} Defense.`)),
      res.length ? h('div', { class: 'sp-res' }, ...res.map((r) => h('span', { class: 'tag' }, `${r.label}${r.max != null ? `: ${r.max}` : ''}${r.die ? ` (d${r.die})` : ''}${r.formula ? ` ${r.formula}` : ''}`))) : null));

    // --- skills
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('INT')}<span>Skills</span>` }),
      h('p', { class: 'muted small' }, 'Total = stat + points. Points come from your ancestry, background and one each level.'),
      h('div', { class: 'sp-skills' }, ...SKILLS.map(([name, stat]) => h('div', { class: `sp-skill ${stat}`, style: { '--c': STAT_COLOR[stat] } },
        h('span', { class: 'nm' }, h('span', { class: 'badge', html: icon(stat) }), name),
        nIn(`skills.${name}`, sh.skills?.[name] || 0, { title: 'Skill points' }),
        h('b', null, sign(d.skill(name))))))));

    // --- attacks
    const listEditor = (key, cols, blank) => {
      const arr = sh[key] || [];
      return h('div', { class: 'sp-list' }, ...arr.map((it, i) => h('div', { class: 'row sp-li' },
        ...cols.map(([k, ph, cls]) => h('input', { class: cls || '', placeholder: ph, value: it[k] ?? '', disabled: !canEdit, onchange: (e) => { arr[i][k] = cls === 'n' ? num(e.target.value) : e.target.value; changed(); render(); } })),
        canEdit ? h('button', { class: 'icon', title: 'Remove', onclick: () => { arr.splice(i, 1); changed(); render(); } }, '×') : null)),
      canEdit ? h('button', { class: 'link', onclick: () => { sh[key] = [...arr, { ...blank }]; changed(); render(); } }, '+ add') : null);
    };
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('STR')}<span>Attacks</span>` }),
      listEditor('attacks', [['name', 'Weapon'], ['formula', 'Damage', 'w-formula'], ['notes', 'Notes']], { name: '', formula: '1d6+STR', notes: '' })));

    // --- abilities
    const ab = sh.abilities || [];
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('swirl')}<span>Abilities</span>` }),
      h('div', { class: 'sp-abil' }, ...ab.map((a, i) => h('details', { open: ab.length < 6 },
        h('summary', null, h('b', null, a.name), a.level ? h('span', { class: 'tag small' }, `L${a.level}`) : null, a.from ? h('span', { class: 'muted small' }, ` ${a.from}`) : null,
          canEdit ? h('button', { class: 'icon', title: 'Remove', onclick: (e) => { e.preventDefault(); if (confirm(`Remove “${a.name}”?`)) { ab.splice(i, 1); changed(); render(); } } }, '×') : null),
        h('div', { class: 'small', html: linkify(a.text || '') })))),
      canEdit ? h('button', { class: 'link', onclick: () => addAbility() }, '+ add an ability') : null));

    // --- spells
    if ((sh.schools || []).length || (sh.spells || []).length || sh.spellTier) {
      const known = new Set(sh.schools || []);
      const castable = (content.spells || []).filter((s) => known.has(s.school) && (s.tier || 0) <= (sh.spellTier || 0));
      const learned = (sh.spells || []).map((x) => (content.spells || []).find((s) => s.name === x.name) || x);
      main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('spark')}<span>Magic</span>` }),
        h('div', { class: 'row wrap' }, h('span', { class: 'muted small' }, 'Schools:'), ...SCHOOLS.map((s) => h('label', { class: `chk school ${s}` },
          h('input', { type: 'checkbox', checked: known.has(s), disabled: !canEdit, onchange: (e) => { const x = new Set(sh.schools || []); e.target.checked ? x.add(s) : x.delete(s); set('schools', [...x]); } }), s))),
        h('p', { class: 'muted small' }, `You can cast cantrips${sh.spellTier ? ` and spells up to tier ${sh.spellTier}` : ''} from your schools: ${castable.length} spells.${sh.maxMana ? ` Spell save DC ${d.saveDC}.` : ''}`),
        learned.length ? h('div', null, h('b', { class: 'small' }, 'Utility spells: '), ...learned.map((s) => h('span', { class: 'tag' }, s.name))) : null,
        h('details', null, h('summary', { class: 'small' }, 'Show the spells'), h('div', { class: 'sp-spells' }, ...castable.map((s) => h('div', { class: 'small' },
          h('b', null, s.name), h('span', { class: 'muted' }, ` ${s.school} · ${s.tier ? `tier ${s.tier}` : 'cantrip'} · ${s.actions}`), h('div', { html: linkify(s.text) })))))));
    }

    // --- gear
    const used = (sh.inventory || []).reduce((n, it) => n + num(it.slots, 1), 0);
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('gem')}<span>Items &amp; equipment</span>` }),
      h('p', { class: `small ${used > d.slots ? 'bad' : 'muted'}` }, `${used} of ${d.slots} inventory slots used (10 + STR).`),
      listEditor('inventory', [['name', 'Item'], ['slots', 'Slots', 'n']], { name: '', slots: 1 }),
      h('div', { class: 'row wrap' }, field('Gold', nIn('gold', sh.gold)),
        field(`Languages (you know ${languageCount(sh)})`, inp('languages', sh.languages, { placeholder: 'Common', class: 'grow' })))));

    // --- notes + level history
    main.append(h('section', { class: 'sp-card' }, h('h3', { html: `${icon('INT')}<span>Notes</span>` }),
      h('textarea', { rows: 5, disabled: !canEdit, placeholder: 'Looks, story, bonds, loot…', onchange: (e) => set('notes', e.target.value) }, sh.notes || ''),
      (sh.history || []).length ? h('details', null, h('summary', { class: 'small' }, 'Level history'),
        h('ul', { class: 'small' }, ...(sh.history || []).map((x) => h('li', null, `Level ${x.level}: +${x.hp} HP (${x.hpMode === 'roll' ? 'rolled' : 'flat'})${x.skill ? `, +1 ${x.skill}` : ''}${x.move ? `, moved a point ${x.move.from} → ${x.move.to}` : ''}${Array.isArray(x.notes) && x.notes.length ? `; ${x.notes.join('; ')}` : ''}`)))) : null));
    window.scrollTo(0, y);
  }

  function addAbility() {
    const n = h('input', { placeholder: 'Name' });
    const t = h('textarea', { rows: 4, placeholder: 'What it does' });
    modal('Add an ability', h('div', { class: 'stack' }, field('Name', n), field('Text', t)), [{ label: 'Add', primary: true, onClick: () => {
      if (!n.value.trim()) return false;
      doc.sheet.abilities = [...(doc.sheet.abilities || []), { name: n.value.trim(), text: t.value.trim() }];
      changed(); render();
    } }]);
  }

  return { render, mount: (el) => { main = el; } };
}
