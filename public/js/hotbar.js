// Hotbar: 10 quick slots at the bottom of the map (keys 1–9, 0).
// Players: slots saved on their hero (follow them to any device). GM: the selected monster's
// attacks appear automatically, followed by the GM's own macros.
import { h, modal, field, toast } from './ui.js';
import { heroDerived } from './nimble.js';
import { heroAttack, currentHero } from './sheet.js';

const DICE = /(\d*d(?:4|6|8|10|12|20|44|66|88|100)(?:\s?[+−-]\s?\d+)?)/;

export function createHotbar(app, stage) {
  const bar = h('div', { class: 'hotbar' });
  stage.append(bar);

  function owner() {
    // whose hotbar is shown: the selected hero token (if yours), else your current hero
    const s = app.state?.scene;
    const sel = [...app.selected].map((id) => s?.tokens[id]).filter(Boolean);
    const selHero = sel.map((t) => app.state.actors[t.actorId]).find((a) => a?.type === 'hero' && (app.isGM() || a.owner === app.state.you.playerId));
    if (selHero) return selHero;
    if (app.isGM()) return null;
    return currentHero(app);
  }
  function monsterSlots() {
    if (!app.isGM()) return [];
    const s = app.state.scene;
    const t = [...app.selected].map((id) => s?.tokens[id]).find((x) => x && app.state.actors[x.actorId]?.stat);
    if (!t) return [];
    const a = app.state.actors[t.actorId];
    return (a.stat.abilities || []).map((ab) => {
      const m = (ab.text || '').match(DICE);
      return m ? { kind: 'macro', label: ab.name || 'Attack', formula: m[1].replace(/\s/g, '').replace('−', '-'), auto: true, who: t.name, minion: !!a.stat.minion } : null;
    }).filter(Boolean).slice(0, 6);
  }
  function slots() {
    const a = owner();
    if (a) return { list: a.sheet.hotbar || [], actor: a, editable: true };
    return { list: [...monsterSlots(), ...(app.state.gmHotbar || [])], actor: null, editable: app.isGM(), autoCount: monsterSlots().length };
  }
  function save(actor, list) {
    const trimmed = list.slice(0, 10);
    if (actor) { actor.sheet.hotbar = trimmed; return app.send('actor.update', { id: actor.id, patch: { sheet: { hotbar: trimmed } } }).catch(() => {}); }
    return app.send('hotbar.set', { slots: trimmed }).catch(() => {});
  }

  function run(slot, actor) {
    if (!slot) return;
    const sh = actor?.sheet;
    switch (slot.kind) {
      case 'attack': {
        const w = (sh?.attacks || []).find((x) => x.name === slot.ref) || { name: slot.label, formula: slot.formula };
        heroAttack(app, actor, w);
        break;
      }
      case 'spell': {
        const sp = app.content.spells.find((x) => x.id === slot.ref);
        if (!sp) return toast('Spell not found', 'bad');
        if (sp.shape?.type && sp.shape.type !== 'self') app.startTemplate(sp, actor); else app.castSpell(sp, actor, null);
        break;
      }
      case 'ability': {
        const i = (sh?.abilities || []).findIndex((x) => x.name === slot.ref);
        if (i < 0) return toast('Ability not found on this hero', 'bad');
        app.send('ability.use', { actorId: actor.id, index: i }).catch(() => {});
        break;
      }
      case 'check': {
        const total = heroDerived(sh).skill(slot.ref);
        app.roll({ kind: 'check', mod: total, label: `${slot.ref} check`, actorId: actor.id });
        break;
      }
      case 'save': {
        const mark = sh.saves?.[slot.ref] || '';
        app.adv += mark === 'adv' ? 1 : mark === 'dis' ? -1 : 0;
        app.roll({ kind: 'check', mod: sh.stats[slot.ref], label: `${slot.ref} save`, actorId: actor.id });
        break;
      }
      case 'resource':
        app.send('resource.use', { actorId: actor.id, resId: slot.ref, op: slot.text || 'spend' }).catch(() => {});
        break;
      case 'macro':
        if (slot.formula) {
          const isD20 = /^d20([+-]\d+)?$/i.test(slot.formula.replace(/\s/g, ''));
          if (isD20) app.roll({ kind: 'check', mod: Number(slot.formula.replace(/\s/g, '').slice(3) || 0), label: slot.label, actorId: actor?.id });
          else app.roll({ kind: 'attack', formula: slot.formula, label: slot.who ? `${slot.who}: ${slot.label}` : slot.label, actorId: actor?.id, minion: slot.minion });
        } else if (slot.text) app.send('chat.send', { text: slot.text }).catch(() => {});
        break;
      default: break;
    }
  }

  function editMacro(actor, list, index) {
    const cur = list[index] || {};
    const label = h('input', { value: cur.label || '', placeholder: 'e.g. Greataxe + Fury' });
    const formula = h('input', { value: cur.formula || '', placeholder: 'e.g. 2d6+STR  or  d20+3' });
    const text = h('textarea', { rows: 2, placeholder: 'or a chat message, e.g. “I raise my shield!”' });
    text.value = cur.text || '';
    modal(cur.kind ? 'Edit macro' : 'New macro', h('div', { class: 'stack' }, field('Name', label), field('Dice (STR, DEX, INT, WIL, KEY, LVL work here)', formula), field('Chat text (optional)', text),
      h('p', { class: 'muted small' }, 'Tip: you can also pin attacks, spells, abilities, skills and saves with the ☆ buttons on your sheet.')), [
      { label: 'Save', primary: true, onClick: () => {
        if (!formula.value.trim() && !text.value.trim()) { toast('Add dice or text', 'bad'); return false; }
        const next = [...list];
        while (next.length < index) next.push(null);
        next[index] = { kind: 'macro', label: label.value.trim() || formula.value.trim() || 'Macro', formula: formula.value.trim(), text: text.value.trim() };
        save(actor, next);
        return true;
      } }]);
  }

  function render() {
    bar.innerHTML = '';
    if (!app.state) return;
    const { list, actor, editable, autoCount = 0 } = slots();
    if (!actor && !app.isGM()) { bar.hidden = true; return; }
    bar.hidden = false;
    const own = actor ? list : list.slice(autoCount);
    for (let i = 0; i < 10; i++) {
      const slot = list[i];
      const isAuto = !actor && i < autoCount;
      const ownIndex = actor ? i : i - autoCount;
      const keyLabel = i === 9 ? '0' : String(i + 1);
      const b = h('button', {
        class: `slot ${slot ? slot.kind : 'empty'} ${isAuto ? 'auto' : ''}`,
        title: slot ? `${slot.label}${slot.formula ? ` · ${slot.formula}` : ''}${isAuto ? ' (selected monster)' : ''}\nClick or press ${keyLabel}${editable && !isAuto ? ' · right-click to remove' : ''}` : (editable ? 'Empty: click to add a macro, or pin things with ☆ on the sheet' : ''),
        onclick: () => (slot ? run(slot, actor) : editable && editMacro(actor, own, Math.max(0, ownIndex))),
        oncontextmenu: (e) => {
          e.preventDefault();
          if (!slot || isAuto || !editable) return;
          const next = [...own]; next[ownIndex] = null;
          save(actor, next);
        },
      }, h('span', { class: 'k' }, keyLabel), h('span', { class: 'l' }, slot ? slot.label : '+'));
      bar.append(b);
    }
    bar.append(h('span', { class: 'hb-who muted small' }, actor ? actor.name : 'GM'));
  }

  window.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,textarea,select,[contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!/^[0-9]$/.test(e.key) || !app.state || document.querySelector('.modal-wrap')) return;
    const i = e.key === '0' ? 9 : Number(e.key) - 1;
    const { list, actor } = slots();
    if (list[i]) { e.preventDefault(); run(list[i], actor); }
  });

  /** Put something in the first free slot of the current hero (or the GM bar). */
  app.pin = (slot, actorArg) => {
    const actor = actorArg || owner();
    const list = actor ? [...(actor.sheet.hotbar || [])] : [...(app.state.gmHotbar || [])];
    let i = list.findIndex((x) => !x);
    if (i < 0) i = list.length;
    if (i >= 10) { toast('Hotbar is full: right-click a slot to clear it', 'bad'); return; }
    list[i] = slot;
    save(actor, list).then(() => toast(`Pinned “${slot.label}” to slot ${i === 9 ? 0 : i + 1}`));
  };

  return { render };
}
