// The guided level-up dialog (Core Rules p. 21), used by the stand-alone sheet and the table.
import { h, toast, modal, linkify } from './ui.js';
import { STATS, SKILLS } from './nimble.js';
import { levelUp, levelPlan, utilityOptions, FLAT_HP } from './hero.js';

const sign = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Shows what the next level brings, asks only for the choices it needs, then calls onDone(newSheet). */
export function openLevelUp(sh, content, name, onDone) {
  const opts = content.options;
  const c = opts.classes[sh.class];
  if (!c) return toast('Pick a class on the sheet first', 'bad');
  const ch = { hp: { mode: 'flat' }, skill: '', move: null, subclass: '', stats: [], picks: {}, utility: {}, epicStats: [] };
  const body = h('div', { class: 'stack sp-levelup' });
  const sides = Number(String(sh.hitDie).replace('d', '')) || 8;
  const flat = FLAT_HP[sh.hitDie] ?? 4;
  const draw = () => {
    const plan = levelPlan(sh, opts, ch.subclass || undefined);
    body.innerHTML = '';
    body.append(h('p', { class: 'muted small' }, `Level ${plan.level}: what you gain (Core Rules p. 21).`));
    // features
    const feats = h('div', { class: 'sp-feats' });
    for (const f of plan.feats) feats.append(h('div', null, h('b', null, `${f.name}. `), h('span', { html: linkify(f.text) })));
    for (const f of plan.subFeats) feats.append(h('div', null, h('b', null, `${f.name}. `), h('span', { class: 'muted small' }, `(${ch.subclass || sh.subclass}) `), h('span', { html: linkify(f.text) })));
    body.append(feats);
    // HP
    const rollBtn = h('button', { type: 'button', onclick: () => {
      const a = 1 + Math.floor(Math.random() * sides); const b = 1 + Math.floor(Math.random() * sides);
      ch.hp = { mode: 'roll', value: Math.max(a, b), dice: [a, b] }; draw();
    } }, `🎲 Roll ${sh.hitDie} with advantage`);
    body.append(h('div', { class: 'sp-step' }, h('b', null, 'More HP'),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: ch.hp.mode === 'flat' ? 'on' : '', onclick: () => { ch.hp = { mode: 'flat' }; draw(); } }, `Take +${flat} HP`),
        rollBtn,
        h('span', { class: 'small' }, ch.hp.mode === 'roll' ? `Rolled ${ch.hp.dice ? ch.hp.dice.join(' & ') : ''} → +${ch.hp.value} HP` : ''),
        h('label', { class: 'small row' }, 'or my own roll:', h('input', { type: 'number', class: 'n', min: 1, max: sides, value: ch.hp.mode === 'roll' && !ch.hp.dice ? ch.hp.value : '', onchange: (e) => { ch.hp = { mode: 'roll', value: Math.max(1, Math.min(sides, num(e.target.value, 1))) }; draw(); } }))),
      h('p', { class: 'muted small' }, `Your Hit Dice go up to ${num(sh.maxHitDice) + 1}.`)));
    // skill
    const skillSel = (val, onch, blank) => h('select', { onchange: (e) => { onch(e.target.value); draw(); } }, h('option', { value: '' }, blank), ...SKILLS.map(([n]) => h('option', { value: n, selected: val === n }, n)));
    body.append(h('div', { class: 'sp-step' }, h('b', null, '+1 skill point'),
      h('div', { class: 'row wrap' }, skillSel(ch.skill, (v) => { ch.skill = v; }, '— choose a skill —')),
      h('div', { class: 'row wrap small' }, 'Optional: move 1 point from', skillSel(ch.move?.from, (v) => { ch.move = { ...(ch.move || {}), from: v }; }, '—'), 'to', skillSel(ch.move?.to, (v) => { ch.move = { ...(ch.move || {}), to: v }; }, '—'))));
    // needs
    for (const n of plan.needs) {
      if (n.kind === 'subclass') {
        body.append(h('div', { class: 'sp-step' }, h('b', null, 'Choose your subclass'),
          ...c.subclasses.map((s) => h('label', { class: `sp-opt ${ch.subclass === s.name ? 'on' : ''}` },
            h('input', { type: 'radio', name: 'sub', checked: ch.subclass === s.name, onchange: () => { ch.subclass = s.name; draw(); } }),
            h('div', null, h('b', null, s.name), s.story ? h('span', { class: 'tag small' }, 'story') : null, h('div', { class: 'small muted' }, (s.text || '').slice(0, 260)),
              h('div', { class: 'small' }, (s.levels?.[3] || []).map((f) => f.name).join(' · ') || (s.notes || '').slice(0, 200)))))));
      }
      if (n.kind === 'stat') {
        const pick = ch.stats;
        body.append(h('div', { class: 'sp-step' }, h('b', null, `${n.feature}: +1 to ${n.n === 1 ? 'one of' : `${n.n} of`} ${n.from.join(', ')}`),
          h('div', { class: 'row wrap' }, ...n.from.map((s) => h('button', { type: 'button', class: `sp-stat-mini ${s} ${pick.includes(s) ? 'on' : ''}`, onclick: () => {
            const i = pick.indexOf(s);
            if (i >= 0) pick.splice(i, 1); else { pick.push(s); while (pick.length > n.n) pick.shift(); }
            draw();
          } }, `${s} ${sign(sh.stats[s])} → ${sign(sh.stats[s] + 1)}`)))));
      }
      if (n.kind === 'pick') {
        const chosen = ch.picks[n.feature] = ch.picks[n.feature] || [];
        body.append(h('div', { class: 'sp-step' }, h('b', null, `${n.feature}: choose ${n.count}${n.optional ? ' (optional — or take the other benefit)' : ''}`),
          h('div', { class: 'sp-opts' }, ...n.options.map((o) => h('label', { class: `sp-opt ${chosen.includes(o.name) ? 'on' : ''}` },
            h('input', { type: 'checkbox', checked: chosen.includes(o.name), onchange: (e) => {
              if (e.target.checked) { chosen.push(o.name); while (chosen.length > n.count) chosen.shift(); } else chosen.splice(chosen.indexOf(o.name), 1);
              draw();
            } }),
            h('div', null, h('b', null, o.name), o.cost ? h('span', { class: 'tag small' }, o.cost) : null, h('div', { class: 'small', html: linkify(o.text || '') })))))));
        if (n.list === 'Epic Boons' && chosen.includes('Epic Stats')) {
          body.append(h('div', { class: 'row wrap small' }, 'Epic Stats: +1 to three different stats:', ...STATS.map((s) => h('button', { type: 'button', class: ch.epicStats.includes(s) ? 'on' : '', onclick: () => {
            const i = ch.epicStats.indexOf(s); if (i >= 0) ch.epicStats.splice(i, 1); else { ch.epicStats.push(s); while (ch.epicStats.length > 3) ch.epicStats.shift(); } draw();
          } }, s))));
        }
      }
      if (n.kind === 'utility') {
        const chosen = ch.utility[n.feature] = ch.utility[n.feature] || [];
        if (n.wholeSchool) {
          body.append(h('div', { class: 'sp-step' }, h('b', null, `${n.feature}: learn all the Utility Spells of one school`),
            h('div', { class: 'row wrap' }, ...(sh.schools || []).map((s) => h('button', { type: 'button', class: chosen[0] === s ? 'on' : '', onclick: () => { ch.utility[n.feature] = [s]; draw(); } }, s)))));
        } else {
          const opts2 = utilityOptions(sh, content.spells, n);
          const limit = n.count * Math.max(1, n.schools?.length || (n.each ? (sh.schools || []).length : 1));
          body.append(h('div', { class: 'sp-step' }, h('b', null, `${n.feature}: choose ${limit} Utility Spell${limit > 1 ? 's' : ''}`),
            h('div', { class: 'sp-opts' }, ...opts2.map((o) => h('label', { class: `sp-opt ${chosen.includes(o.name) ? 'on' : ''}` },
              h('input', { type: 'checkbox', checked: chosen.includes(o.name), onchange: (e) => {
                if (e.target.checked) { chosen.push(o.name); while (chosen.length > limit) chosen.shift(); } else chosen.splice(chosen.indexOf(o.name), 1);
                draw();
              } }),
              h('div', null, h('b', null, o.name), h('span', { class: 'tag small' }, o.element), h('div', { class: 'small', html: linkify(o.text) })))))));
        }
      }
    }
  };
  draw();
  modal(`Level up to ${sh.level + 1}`, body, [
    { label: 'Cancel', onClick: () => {} },
    { label: `Become level ${sh.level + 1}`, primary: true, onClick: () => {
      const plan = levelPlan(sh, opts, ch.subclass || undefined);
      if (plan.needs.some((n) => n.kind === 'subclass') && !ch.subclass) { toast('Choose a subclass first', 'bad'); return false; }
      if (!ch.skill) { toast('Choose a skill for your new skill point', 'bad'); return false; }
      for (const n of plan.needs.filter((x) => x.kind === 'stat')) {
        if (ch.stats.filter((s) => n.from.includes(s)).length < n.n) { toast(`${n.feature}: choose ${n.n === 1 ? 'a stat' : `${n.n} stats`}`, 'bad'); return false; }
      }
      for (const n of plan.needs.filter((x) => x.kind === 'pick' && !x.optional && x.options.length)) {
        if ((ch.picks[n.feature] || []).length < Math.min(n.count, n.options.length)) { toast(`${n.feature}: choose ${n.count}`, 'bad'); return false; }
      }
      try {
        // stat choices are consumed in the order the features appear
        const ordered = [];
        const pool = [...ch.stats];
        for (const n of plan.needs.filter((x) => x.kind === 'stat')) {
          const take = pool.filter((s) => n.from.includes(s)).slice(0, n.n);
          take.forEach((s) => pool.splice(pool.indexOf(s), 1));
          ordered.push(...take);
        }
        const next = levelUp(sh, opts, { ...ch, stats: ordered, move: ch.move?.from && ch.move?.to ? ch.move : null }, content.spells);
        onDone(next);
        toast(`${name} is now level ${next.level}!`);
      } catch (e) { toast(e.message, 'bad'); return false; }
    } }]);
}
