import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { loadCampaign, saveCampaign, uid, UPLOAD_DIR, flushAll, onSave, findByCode, normCode } from './store.js';
import { scheduleBackup, backupNow, restoreFromDrive, flushBackups, backupStatus } from './backup.js';
import { applyOp, newCampaign, ensureCombat, sanitizeSheet } from './ops.js';
import { loadSheet, saveSheet, createSheet, keyMatches, publicSheet, onSheetSave, backupId, MAX_SHEET_BYTES } from './sheets.js';
import { viewFor } from './visibility.js';
import { seedDemo } from './demo.js';

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind Render's / Fly's proxy: req.ip is the visitor, for the join-code rate limit
const smallJson = express.json({ limit: '2mb' });
app.use((req, res, next) => (req.path.endsWith('/restore') ? next() : smallJson(req, res, next)));

// ---------------------------------------------------------------- content
const content = {};
for (const f of ['spells', 'glossary', 'monsters', 'rules', 'options']) {
  const p = path.join(ROOT, 'content', `${f}.json`);
  content[f] = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : (f === 'glossary' || f === 'options' ? {} : []);
}
const publicRules = content.rules.filter((r) => !r.gm);

function isGM(req) {
  const c = loadCampaign(req.query.c || req.params.cid);
  const k = req.get('x-gm-key') || req.query.key;
  return !!(c && k && k === c.gmKey);
}

app.get('/api/content/public', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ spells: content.spells, glossary: content.glossary, options: content.options });
});
app.get('/api/content/rules', (req, res) => {
  res.json(isGM(req) ? content.rules : publicRules);
});
app.get('/api/content/monsters', (req, res) => {
  if (!isGM(req)) return res.status(403).json({ error: 'GM only' });
  res.json(content.monsters);
});

app.get('/healthz', (req, res) => res.json({ ok: true, backup: backupStatus().enabled }));

// ---------------------------------------------------------------- campaigns
app.post('/api/campaigns', (req, res) => {
  const name = String(req.body?.name || 'New Campaign').slice(0, 80);
  const c = newCampaign(uid(10), uid(18), name);
  if (req.body?.demo) { seedDemo(c, content); c.demo = true; } // demo tables are not backed up to Drive
  saveCampaign(c, true);
  res.json({ id: c.id, gmKey: c.gmKey });
});

// Join with a short code (from the desktop app or the start page). Rate-limited so codes can't be guessed.
const joinTries = new Map(); // ip -> { n, since }
app.get('/api/join/:code', (req, res) => {
  const ip = req.ip || 'x';
  const now = Date.now();
  const t = joinTries.get(ip);
  const cur = t && now - t.since < 60_000 ? t : { n: 0, since: now };
  cur.n++;
  joinTries.set(ip, cur);
  if (joinTries.size > 5000) for (const [k, v] of joinTries) if (now - v.since > 60_000) joinTries.delete(k);
  if (cur.n > 20) return res.status(429).json({ error: 'Too many tries. Wait a minute and check the code with your GM.' });
  const code = normCode(req.params.code);
  const c = code.length === 6 ? findByCode(code) : null;
  if (!c) return res.status(404).json({ error: 'No table with that code. Check it with your GM (it looks like KQ7-4PX).' });
  res.json({ cid: c.id, name: c.name });
});

app.get('/api/campaigns/:cid/info', (req, res) => {
  const c = loadCampaign(req.params.cid);
  if (!c) return res.status(404).json({ error: 'No such campaign' });
  const heroes = Object.values(c.actors).filter((a) => a.type === 'hero')
    .map((a) => ({ id: a.id, name: a.name, owner: a.owner, ownerName: c.players[a.owner]?.name || '' }));
  res.json({ name: c.name, heroes, gm: isGM(req) });
});

// Image uploads, stored under data/uploads/<campaign>/ with unguessable names.
// The GM can upload maps and art (25 MB); a player can upload small portraits for their own puck.
const PLAYER_UPLOAD_MAX = 2 * 1024 * 1024;
const PLAYER_UPLOAD_QUOTA = 30;
function playerOf(req, c) {
  const pid = req.get('x-player-id');
  const p = pid && c?.players[pid];
  return p && p.secret && req.get('x-player-secret') === p.secret ? p : null;
}
const AUDIO = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm' };
app.post('/api/campaigns/:cid/upload', express.raw({ type: (r) => /^(image|audio)\//.test(r.headers['content-type'] || ''), limit: '25mb' }), (req, res) => {
  const c = loadCampaign(req.params.cid);
  if (!c) return res.status(404).json({ error: 'No such campaign' });
  const gm = isGM(req);
  const player = gm ? null : playerOf(req, c);
  if (!gm && !player) return res.status(403).json({ error: 'Join the table first' });
  const type = req.get('content-type');
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' })[type] || (gm ? AUDIO[type] : null);
  if (!ext || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: gm ? 'Images (PNG, JPEG, WebP, GIF) or audio (MP3, OGG, M4A, WAV) only' : 'PNG, JPEG, WebP or GIF only' });
  if (player) {
    if (req.body.length > PLAYER_UPLOAD_MAX) return res.status(413).json({ error: 'Photos must be under 2 MB' });
    if ((player.uploads || 0) >= PLAYER_UPLOAD_QUOTA) return res.status(429).json({ error: 'Upload limit reached — ask your GM' });
    player.uploads = (player.uploads || 0) + 1;
    saveCampaign(c);
  }
  const dir = path.join(UPLOAD_DIR, c.id);
  fs.mkdirSync(dir, { recursive: true });
  const file = `${uid(16)}.${ext}`;
  fs.writeFileSync(path.join(dir, file), req.body);
  if (!c.demo) scheduleBackup(c.id);
  res.json({ url: `/uploads/${c.id}/${file}` });
});

// ---------------------------------------------------------------- stand-alone character sheets
// POST creates one and returns its private edit key; GET is open to anyone with the link (read-only);
// PUT and photo uploads need the edit key in the x-edit-key header.
onSheetSave((id) => scheduleBackup(backupId(id)));
const sheetMade = new Map(); // ip -> { n, since }: at most 30 new sheets an hour from one address
function cleanName(v) { return String(v ?? '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 80) || 'New Hero'; }
app.post('/api/sheets', (req, res) => {
  const ip = req.ip || 'x';
  const now = Date.now();
  const t = sheetMade.get(ip) || { n: 0, since: now };
  if (now - t.since > 3_600_000) { t.n = 0; t.since = now; }
  if (++t.n > 30) return res.status(429).json({ error: 'Too many new sheets from here — try again later' });
  sheetMade.set(ip, t);
  const body = req.body || {};
  if (JSON.stringify(body).length > MAX_SHEET_BYTES) return res.status(413).json({ error: 'That sheet is too big' });
  const doc = createSheet(cleanName(body.name), sanitizeSheet(body.sheet && typeof body.sheet === 'object' ? body.sheet : {}));
  res.json({ id: doc.id, editKey: doc.editKey });
});
app.get('/api/sheets/:id', (req, res) => {
  const doc = loadSheet(req.params.id);
  if (!doc) return res.status(404).json({ error: 'No such sheet' });
  res.set('Cache-Control', 'no-store');
  res.json({ ...publicSheet(doc), canEdit: keyMatches(doc, req.get('x-edit-key')) });
});
app.put('/api/sheets/:id', (req, res) => {
  const doc = loadSheet(req.params.id);
  if (!doc) return res.status(404).json({ error: 'No such sheet' });
  if (!keyMatches(doc, req.get('x-edit-key'))) return res.status(403).json({ error: 'This link is read-only' });
  const body = req.body || {};
  if (JSON.stringify(body).length > MAX_SHEET_BYTES) return res.status(413).json({ error: 'That sheet is too big' });
  if ('name' in body) doc.name = cleanName(body.name);
  if (body.sheet && typeof body.sheet === 'object') doc.sheet = sanitizeSheet(body.sheet);
  if ('img' in body) doc.img = (body.img === '' || String(body.img).startsWith(`/uploads/${backupId(doc.id)}/`)) ? String(body.img).slice(0, 200) : doc.img;
  doc.updatedAt = Date.now();
  saveSheet(doc);
  res.json({ ok: true, updatedAt: doc.updatedAt });
});
app.post('/api/sheets/:id/photo', express.raw({ type: (r) => /^image\//.test(r.headers['content-type'] || ''), limit: '3mb' }), (req, res) => {
  const doc = loadSheet(req.params.id);
  if (!doc) return res.status(404).json({ error: 'No such sheet' });
  if (!keyMatches(doc, req.get('x-edit-key'))) return res.status(403).json({ error: 'This link is read-only' });
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' })[req.get('content-type')];
  if (!ext || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'PNG, JPEG, WebP or GIF only' });
  if (req.body.length > PLAYER_UPLOAD_MAX) return res.status(413).json({ error: 'Photos must be under 2 MB' });
  if ((doc.uploads || 0) >= 20) return res.status(429).json({ error: 'Photo limit reached for this sheet' });
  const dir = path.join(UPLOAD_DIR, backupId(doc.id));
  fs.mkdirSync(dir, { recursive: true });
  const file = `${uid(16)}.${ext}`;
  fs.writeFileSync(path.join(dir, file), req.body);
  doc.uploads = (doc.uploads || 0) + 1;
  doc.img = `/uploads/${backupId(doc.id)}/${file}`;
  doc.updatedAt = Date.now();
  saveSheet(doc);
  res.json({ url: doc.img });
});

// Export / import the whole campaign (GM only) for backups or moving hosts.
app.get('/api/campaigns/:cid/export', (req, res) => {
  if (!isGM(req)) return res.status(403).json({ error: 'GM only' });
  res.set('Content-Disposition', `attachment; filename="nimble-${req.params.cid}.json"`);
  res.json(loadCampaign(req.params.cid));
});

// Restore a downloaded backup (or a daily copy from Drive's History folder) into this table (GM only).
// The table keeps its own links: id and GM key never come from the file.
app.post('/api/campaigns/:cid/restore', express.json({ limit: '25mb' }), (req, res) => {
  if (!isGM(req)) return res.status(403).json({ error: 'GM only' });
  const cur = loadCampaign(req.params.cid);
  const d = req.body;
  if (!d || typeof d !== 'object' || typeof d.actors !== 'object' || typeof d.scenes !== 'object' || !d.gmKey) {
    return res.status(400).json({ error: 'That is not a Nimble VTT table backup.' });
  }
  const c = { ...newCampaign(cur.id, cur.gmKey, cur.name), ...d, id: cur.id, gmKey: cur.gmKey, demo: cur.demo, joinCode: cur.joinCode };
  ensureCombat(c);
  saveCampaign(c, true);
  broadcast(c.id);
  res.json({ ok: true, name: c.name });
});

// Google Drive backup: status and "back up now" (GM only)
app.post('/api/campaigns/:cid/backup', async (req, res) => {
  if (!isGM(req)) return res.status(403).json({ error: 'GM only' });
  if (!backupStatus().enabled) return res.status(400).json({ error: 'Drive backup is not set up on this server (see README)' });
  try { await backupNow(req.params.cid); broadcast(req.params.cid); res.json(backupStatus()); } catch (e) { res.status(502).json({ error: e.message }); }
});

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: false }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.get('/c/:cid', (req, res) => res.sendFile(path.join(ROOT, 'public', 'table.html')));
app.get(['/sheet', '/sheet/:id'], (req, res) => res.sendFile(path.join(ROOT, 'public', 'sheet.html')));

// ---------------------------------------------------------------- realtime
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4 * 1024 * 1024 });
const rooms = new Map(); // campaignId -> Set(client)
const pending = new Set();

function broadcast(cid) {
  if (pending.has(cid)) return;
  pending.add(cid);
  setTimeout(() => {
    pending.delete(cid);
    const c = loadCampaign(cid);
    const set = rooms.get(cid);
    if (!c || !set) return;
    const online = [...set].map((cl) => cl.playerId || 'gm');
    for (const cl of set) {
      try { cl.ws.send(JSON.stringify({ t: 'state', state: viewFor(c, cl, online, content) })); } catch { /* closed */ }
    }
  }, 25);
}

function sendEvent(cid, ev, filter) {
  const set = rooms.get(cid);
  if (!set) return;
  const msg = JSON.stringify(ev);
  for (const cl of set) if (!filter || filter(cl)) { try { cl.ws.send(msg); } catch { /* closed */ } }
}

wss.on('connection', (ws) => {
  const client = { ws, cid: null, isGM: false, playerId: null };
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.t === 'hello') {
      const c = loadCampaign(msg.campaign);
      if (!c) return ws.send(JSON.stringify({ t: 'error', error: 'Campaign not found' }));
      client.cid = c.id;
      client.isGM = !!msg.gmKey && msg.gmKey === c.gmKey;
      let secret;
      if (!client.isGM) {
        // A player id is public (everyone sees who is at the table); the secret proves it is you.
        const known = msg.playerId && c.players[msg.playerId];
        let pid = known && (!known.secret || known.secret === msg.secret) ? msg.playerId : null;
        if (!pid) {
          pid = uid(8);
          c.players[pid] = { id: pid, name: String(msg.name || 'Player').slice(0, 40), color: pickColor(c) };
        } else if (msg.name) c.players[pid].name = String(msg.name).slice(0, 40);
        if (!c.players[pid].secret) c.players[pid].secret = uid(20);
        secret = c.players[pid].secret;
        saveCampaign(c);
        client.playerId = pid;
      }
      if (!rooms.has(c.id)) rooms.set(c.id, new Set());
      rooms.get(c.id).add(client);
      ws.send(JSON.stringify({ t: 'welcome', playerId: client.playerId, secret, isGM: client.isGM }));
      broadcast(c.id);
      return;
    }
    if (!client.cid) return;
    const c = loadCampaign(client.cid);
    if (!c) return;
    if (msg.t === 'op') {
      const ctx = { isGM: client.isGM, playerId: client.playerId, content, events: [] };
      try {
        const result = applyOp(c, msg.op, msg.data || {}, ctx);
        ensureCombat(c);
        saveCampaign(c);
        if (msg.op === 'session.end' && !c.demo) backupNow(c.id).then(() => broadcast(c.id), () => broadcast(c.id));
        broadcast(c.id);
        for (const ev of ctx.events) sendEvent(c.id, ev.msg, ev.to ? (cl) => ev.to(cl) : null);
        if (msg.rid) ws.send(JSON.stringify({ t: 'ack', rid: msg.rid, result }));
      } catch (e) {
        ws.send(JSON.stringify({ t: 'error', rid: msg.rid, error: e.message }));
      }
      return;
    }
    if (msg.t === 'ping') {
      // map ping / cursor flash: broadcast to everyone on the table
      sendEvent(c.id, { t: 'ping', x: +msg.x, y: +msg.y, color: client.isGM ? '#e8c26a' : c.players[client.playerId]?.color, from: client.playerId || 'gm' });
    }
  });
  ws.on('close', () => {
    if (client.cid && rooms.has(client.cid)) { rooms.get(client.cid).delete(client); broadcast(client.cid); }
  });
});

const COLORS = ['#6fb3e0', '#e08f6f', '#8fd18a', '#c99be8', '#e6d06a', '#e87fa8', '#6fe0cf', '#b9b9b9'];
function pickColor(c) {
  const used = new Set(Object.values(c.players).map((p) => p.color));
  return COLORS.find((x) => !used.has(x)) || COLORS[Object.keys(c.players).length % COLORS.length];
}

async function shutdown() {
  flushAll();
  await flushBackups(8000).catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await restoreFromDrive();
onSave((id) => { if (!loadCampaign(id)?.demo) scheduleBackup(id); });
server.listen(PORT, () => console.log(`Nimble VTT on http://localhost:${PORT}${backupStatus().enabled ? ' (Google Drive backup on)' : ''}`));
