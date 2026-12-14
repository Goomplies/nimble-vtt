// Shared music & ambience. The GM picks a track and ambience levels; every browser plays them in sync.
// Ambience is synthesised with the Web Audio API (no sound files, nothing to license).
import { h, toast, field } from './ui.js';
import { uploadBlob } from './photo.js';

export const AMBIENCE = [['rain', '🌧 Rain'], ['wind', '🌬 Wind'], ['fire', '🔥 Campfire'], ['cave', '💧 Cave'], ['night', '🦗 Night']];

export function createMusic(app) {
  let ctx = null, master = null, noise = null, brown = null;
  const layers = {};
  const audio = new Audio();
  audio.preload = 'auto';
  let current = null; // { id, startedAt }
  let clockSkew = 0; // serverTime - Date.now()
  let popOpen = false;
  let local = { vol: Number(localStorage.getItem('nimble:vol') ?? 0.8), mute: localStorage.getItem('nimble:mute') === '1' };
  const listeners = new Set();
  const changed = () => listeners.forEach((f) => f());

  const m = () => app.state?.music || { ambience: {}, tracks: [], playing: null, volume: 0.7, loop: true };
  const wantsSound = () => !!m().playing || Object.values(m().ambience || {}).some((v) => v > 0);
  const unlocked = () => ctx && ctx.state === 'running';

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.connect(ctx.destination);
    ctx.onstatechange = changed;
    // two seconds of white and brown noise, looped by the layers
    const len = ctx.sampleRate * 2;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const w = noise.getChannelData(0), b = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]) / 1.02;
      b[i] = last * 3.5;
    }
    applyVolume();
    return ctx;
  }
  function loopSrc(buf) { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; }
  function lfo(freq, depth, target) { const o = ctx.createOscillator(); o.frequency.value = freq; const g = ctx.createGain(); g.gain.value = depth; o.connect(g).connect(target); o.start(); return o; }
  function filter(type, freq, q = 0.7) { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; }

  // each builder returns { out: GainNode, tick?: () => void } — tick schedules random events (crackles, drips, chirps)
  const BUILD = {
    rain() {
      const out = ctx.createGain();
      loopSrc(noise).connect(filter('highpass', 900)).connect(filter('lowpass', 7000)).connect(gain(0.35)).connect(out);
      loopSrc(brown).connect(filter('lowpass', 500)).connect(gain(0.5)).connect(out);
      return { out };
    },
    wind() {
      const out = ctx.createGain();
      const bp = filter('bandpass', 450, 1.2);
      const g = gain(0.8);
      loopSrc(brown).connect(bp).connect(g).connect(out);
      lfo(0.07, 260, bp.frequency);
      lfo(0.13, 0.35, g.gain);
      return { out };
    },
    fire() {
      const out = ctx.createGain();
      loopSrc(brown).connect(filter('lowpass', 260)).connect(gain(0.9)).connect(out);
      const hp = filter('highpass', 1800);
      hp.connect(out);
      return { out, tick(t) { if (Math.random() < 0.45) burst(hp, t + Math.random() * 0.1, 0.004 + Math.random() * 0.02, 0.2 + Math.random() * 0.8); } };
    },
    cave() {
      const out = ctx.createGain();
      const drone = gain(0.12);
      for (const f of [55, 82.4]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(drone); o.start(); }
      drone.connect(filter('lowpass', 200)).connect(out);
      const delay = ctx.createDelay(1); delay.delayTime.value = 0.33;
      const fb = gain(0.38); delay.connect(fb).connect(delay); delay.connect(out);
      const dry = gain(0.6); dry.connect(out); dry.connect(delay);
      let next = 0;
      return { out, tick(t) {
        if (t < next) return;
        next = t + 1.2 + Math.random() * 3.5;
        const o = ctx.createOscillator(), g = ctx.createGain();
        const f0 = 900 + Math.random() * 900;
        o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.35, t + 0.09);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        o.connect(g).connect(dry); o.start(t); o.stop(t + 0.15);
      } };
    },
    night() {
      const out = ctx.createGain();
      loopSrc(brown).connect(filter('lowpass', 350)).connect(gain(0.25)).connect(out);
      let next = 0;
      return { out, tick(t) {
        if (t < next) return;
        next = t + 0.5 + Math.random() * 0.9;
        const f = 4300 + Math.random() * 600;
        for (let i = 0; i < 3; i++) {
          const o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * 0.06;
          o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.12, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.04);
          o.connect(g).connect(out); o.start(s); o.stop(s + 0.05);
        }
      } };
    },
  };
  function gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function burst(dest, t, dur, vol) {
    const s = ctx.createBufferSource(); s.buffer = noise;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(g).connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.01);
  }
  // random events, scheduled a little ahead
  setInterval(() => {
    if (!unlocked()) return;
    const t = ctx.currentTime + 0.05;
    for (const L of Object.values(layers)) if (L.level > 0 && L.tick) L.tick(t);
  }, 90);

  function applyAmbience() {
    if (!ctx) return;
    const amb = m().ambience || {};
    for (const [k] of AMBIENCE) {
      const level = Number(amb[k]) || 0;
      if (!layers[k] && level > 0) { const L = BUILD[k](); L.out.gain.value = 0; L.out.connect(master); layers[k] = L; }
      const L = layers[k];
      if (!L) continue;
      L.level = level;
      L.out.gain.setTargetAtTime(level * 0.6, ctx.currentTime, 0.8); // gentle fades
    }
  }
  function applyVolume() {
    const v = local.mute ? 0 : local.vol;
    if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    audio.volume = Math.max(0, Math.min(1, v * (m().volume ?? 0.7)));
  }
  function applyTrack() {
    const mm = m();
    const tr = mm.playing && mm.tracks.find((t) => t.id === mm.playing);
    if (!tr) { if (current) { audio.pause(); current = null; } return; }
    if (!current || current.id !== tr.id || current.startedAt !== mm.startedAt) {
      current = { id: tr.id, startedAt: mm.startedAt };
      audio.src = tr.url;
      audio.loop = !!mm.loop;
      const seek = () => {
        const elapsed = Math.max(0, (Date.now() + clockSkew - mm.startedAt) / 1000);
        const d = audio.duration;
        if (Number.isFinite(d) && d > 0) {
          if (!mm.loop && elapsed >= d) { audio.pause(); return; }
          audio.currentTime = mm.loop ? elapsed % d : elapsed;
        }
        if (unlocked()) audio.play().catch(() => {});
      };
      audio.onloadedmetadata = seek;
      audio.load();
    }
    audio.loop = !!mm.loop;
    if (unlocked() && audio.paused && audio.readyState > 0) audio.play().catch(() => {});
  }

  /** Browsers only allow sound after a click: this is that click. */
  function unlock() {
    ensureCtx();
    ctx?.resume().then(() => { applyAmbience(); applyTrack(); if (current) audio.play().catch(() => {}); changed(); });
  }
  // any first click on the page also unlocks
  window.addEventListener('pointerdown', () => { if (wantsSound() && !unlocked()) unlock(); }, { capture: true });

  function update(state) {
    if (state?.serverTime) clockSkew = state.serverTime - Date.now();
    if (wantsSound()) ensureCtx();
    applyVolume();
    applyAmbience();
    applyTrack();
  }

  // ---- top-bar button: unlock prompt / volume popover
  function button() {
    if (!wantsSound() && !app.isGM()) return null;
    if (wantsSound() && !unlocked()) return h('button', { class: 'btn sound pulse', title: 'Your browser needs one click before it can play sound', onclick: unlock }, '🔈 Enable sound');
    const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: local.vol, oninput: (e) => { local.vol = Number(e.target.value); localStorage.setItem('nimble:vol', local.vol); applyVolume(); } });
    const mute = h('input', { type: 'checkbox', checked: local.mute, onchange: (e) => { local.mute = e.target.checked; localStorage.setItem('nimble:mute', local.mute ? '1' : '0'); applyVolume(); changed(); } });
    const pop = h('div', { class: 'sound-pop', hidden: !popOpen },
      h('div', { class: 'muted small' }, nowPlaying() || 'Nothing playing'),
      field('My volume', vol), h('label', { class: 'chk' }, mute, 'Mute'),
      app.isGM() ? h('button', { class: 'link', onclick: () => { popOpen = false; pop.hidden = true; app.setTab('notes'); setTimeout(() => document.querySelector('.music-panel')?.scrollIntoView({ block: 'start' }), 50); } }, 'Music controls →') : null);
    const wrap = h('div', { class: 'sound-wrap' },
      h('button', { class: 'btn sound', title: 'Sound', onclick: () => { popOpen = !popOpen; pop.hidden = !popOpen; } }, local.mute ? '🔇' : wantsSound() ? '🔊' : '🔈'), pop);
    return wrap;
  }
  function nowPlaying() {
    const mm = m();
    const parts = [];
    const tr = mm.playing && mm.tracks.find((t) => t.id === mm.playing);
    if (tr) parts.push(`♪ ${tr.name}`);
    for (const [k, label] of AMBIENCE) if (mm.ambience?.[k] > 0) parts.push(label);
    return parts.join(' · ');
  }

  // ---- GM panel (Session tab)
  function gmPanel() {
    const mm = m();
    const set = (d) => app.send('music.set', d).catch(() => {});
    const el = h('div', { class: 'music-panel' }, h('h4', null, 'Music & ambience'),
      h('p', { class: 'muted small' }, 'Plays for everyone at the table. Each player sets their own volume with the 🔊 button.'));
    const amb = h('div', { class: 'amb-grid' });
    for (const [k, label] of AMBIENCE) {
      const r = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: mm.ambience?.[k] || 0, onchange: (e) => set({ ambience: { [k]: Number(e.target.value) } }) });
      amb.append(h('span', null, label), r);
    }
    el.append(amb, h('div', { class: 'row' }, h('button', { onclick: () => set({ ambience: Object.fromEntries(AMBIENCE.map(([k]) => [k, 0])) }) }, 'Silence ambience')));
    const list = h('div', { class: 'track-list' });
    for (const t of mm.tracks) {
      const on = mm.playing === t.id;
      list.append(h('div', { class: `track ${on ? 'on' : ''}` },
        h('button', { class: on ? 'primary' : '', title: on ? 'Stop' : 'Play for everyone', onclick: () => set({ play: on ? null : t.id }) }, on ? '■' : '▶'),
        h('span', { class: 'grow' }, t.name),
        h('button', { class: 'icon', title: 'Remove', onclick: () => set({ removeTrack: t.id }) }, '×')));
    }
    if (!mm.tracks.length) list.append(h('p', { class: 'muted small' }, 'No tracks yet. Upload MP3/OGG files you have the rights to, or paste a direct link to an audio file.'));
    const file = h('input', { type: 'file', accept: 'audio/*', hidden: true, onchange: async () => {
      const f = file.files[0]; if (!f) return;
      if (f.size > 25 * 1024 * 1024) { toast('Audio files must be under 25 MB.', 'bad'); return; }
      try {
        toast(`Uploading ${f.name}…`);
        const url = await uploadBlob(app, f);
        await set({ addTrack: { name: f.name.replace(/\.[^.]+$/, ''), url } });
      } catch (e) { toast(e.message, 'bad'); }
    } });
    const link = h('input', { placeholder: 'https://…/song.mp3' });
    el.append(h('h5', null, 'Tracks'), list,
      h('div', { class: 'row wrap' },
        h('button', { onclick: () => file.click() }, '⤒ Upload audio'), file,
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: mm.loop !== false, onchange: (e) => set({ loop: e.target.checked }) }), 'Loop'),
        h('label', { class: 'mini' }, 'Track volume', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: mm.volume ?? 0.7, onchange: (e) => set({ volume: Number(e.target.value) }) }))),
      h('div', { class: 'row' }, link, h('button', { onclick: () => { if (link.value.trim()) set({ addTrack: { name: decodeURIComponent(link.value.split('/').pop().replace(/\.[^.]+$/, '')) || 'Track', url: link.value.trim() } }); } }, 'Add link')));
    return el;
  }

  return { update, button, gmPanel, unlock, onChange: (f) => listeners.add(f), get unlocked() { return unlocked(); }, layers, audio };
}
