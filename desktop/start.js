// Start screen of the desktop app: join with a code or link, reopen a recent table, or create one.
/* global nimbleApp */
const $ = (id) => document.getElementById(id);
let state = { server: '', recent: [] };

function status(text, bad = false) {
  const el = $('status');
  el.hidden = !text;
  el.textContent = text || '';
  el.className = `status${bad ? ' bad' : ''}`;
}
function busy(on) { for (const b of document.querySelectorAll('button')) b.disabled = on; }
const pretty = (s) => s.replace(/^https?:\/\//, '');

function render() {
  $('serverName').textContent = state.server ? pretty(state.server) : 'not set';
  $('serverInput').value = state.server || '';
  const box = $('recent');
  box.textContent = '';
  $('recentBox').hidden = !state.recent.length;
  for (const r of state.recent) {
    const open = document.createElement('button');
    open.className = 'open';
    const name = document.createElement('span');
    name.textContent = r.name;
    if (r.gm) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'GM'; name.append(t); }
    const where = document.createElement('small');
    where.textContent = pretty(r.server);
    open.append(name, where);
    open.onclick = () => run(async () => { await wake(r.server); await nimbleApp.open({ server: r.server, cid: r.cid, name: r.name }); });
    const x = document.createElement('button');
    x.className = 'x';
    x.title = 'Remove from this list';
    x.textContent = '✕';
    x.onclick = async () => { await nimbleApp.forget(r.cid, r.server); await refresh(); };
    const item = document.createElement('div');
    item.className = 'item';
    item.append(open, x);
    box.append(item);
  }
}
async function refresh() { state = await nimbleApp.settings(); render(); }

/** Free servers sleep when nobody plays; the first visit wakes them up, which can take up to a minute. */
async function wake(server) {
  status(`Connecting to ${pretty(server)}…`);
  for (let i = 0; i < 6; i++) {
    const r = await nimbleApp.check(server);
    if (r.ok) { status(''); return; }
    if (r.status && r.status !== 502 && r.status !== 503) throw new Error(`${pretty(server)} does not look like a Nimble VTT site (it answered ${r.status}). Check the address under Server.`);
    status(`Waking the server up… Free servers sleep when nobody is playing; this can take up to a minute. (${i + 1}/6)`);
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  throw new Error(`Could not reach ${pretty(server)}. Check your internet connection and the server address, then try again.`);
}

async function run(fn) {
  busy(true);
  try { await fn(); } catch (e) { status(e.message || String(e), true); } finally { busy(false); }
}

/** A code (KQ7-4PX), a player link (…/c/abc) or a GM link (…/c/abc?gm=…). */
function parse(text) {
  const t = text.trim();
  if (/\/c\/[A-Za-z0-9]+/.test(t)) {
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
      const cid = u.pathname.match(/\/c\/([A-Za-z0-9]{4,40})/)?.[1];
      if (cid) return { server: u.origin, cid, gmKey: u.searchParams.get('gm') || '' };
    } catch {}
  }
  const code = t.replace(/[^a-z0-9]/gi, '').toUpperCase();
  if (code.length === 6) return { code };
  return null;
}

async function join(text) {
  const p = parse(text);
  if (!p) throw new Error('That is not a join code or a table link. A code has 6 letters and numbers, like KQ7-4PX.');
  if (p.cid) {
    state.server = await nimbleApp.setServer(p.server);
    render();
    await wake(p.server);
    const info = await nimbleApp.info(p.server, p.cid);
    if (!info.ok) throw new Error(info.error);
    await nimbleApp.open({ server: p.server, cid: p.cid, gmKey: p.gmKey, name: info.name });
    return;
  }
  if (!state.server) {
    $('serverBox').open = true;
    $('serverInput').focus();
    throw new Error('First tell the app where your group plays: paste the invite link from your GM once (or the site address under Server below). After that, the code is enough.');
  }
  await wake(state.server);
  const r = await nimbleApp.join(state.server, p.code);
  if (!r.ok) throw new Error(r.error);
  await nimbleApp.open({ server: state.server, cid: r.cid, name: r.name });
}

$('join').onsubmit = (e) => { e.preventDefault(); run(() => join($('code').value)); };
$('server').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const v = await nimbleApp.setServer($('serverInput').value);
    if (!v) throw new Error('That does not look like a web address. It should look like https://your-site.onrender.com');
    state.server = v;
    render();
    await wake(v);
    status(`Saved. ${pretty(v)} is online.`);
  });
};
$('create').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    if (!state.server) { $('serverBox').open = true; throw new Error('Set the server address first (under Server below).'); }
    await wake(state.server);
    const name = $('cname').value.trim() || 'New Campaign';
    const r = await nimbleApp.create(state.server, name);
    if (!r.ok) throw new Error(r.error);
    await nimbleApp.open({ server: state.server, cid: r.id, gmKey: r.gmKey, name });
  });
};

(async () => {
  await refresh();
  $('ver').textContent = `App version ${state.version}.`;
  const q = new URLSearchParams(location.search);
  if (q.get('error')) { $('banner').textContent = q.get('error'); $('banner').hidden = false; }
  if (!state.server && !state.recent.length) $('serverBox').open = false;
  // Opened from a nimble-vtt://join/… link
  if (q.get('join')) {
    if (q.get('server')) { const v = await nimbleApp.setServer(q.get('server')); if (v) { state.server = v; render(); } }
    $('code').value = q.get('join');
    run(() => join(q.get('join')));
  }
})();

$('sheet').onclick = () => run(async () => {
  if (!state.server) { status('Set the server first (bottom of this page).', true); $('serverBox').open = true; return; }
  await wake(state.server);
  await nimbleApp.sheet(state.server);
});
