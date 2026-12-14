import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { loadCampaign, saveCampaign, uid, UPLOAD_DIR, flushAll } from './store.js';
import { applyOp, newCampaign, ensureCombat } from './ops.js';
import { viewFor } from './visibility.js';
import { seedDemo } from './demo.js';

const ROOT = process.cwd();
const PORT = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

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

// ---------------------------------------------------------------- campaigns
app.post('/api/campaigns', (req, res) => {
  const name = String(req.body?.name || 'New Campaign').slice(0, 80);
  const c = newCampaign(uid(10), uid(18), name);
  if (req.body?.demo) seedDemo(c, content);
  saveCampaign(c, true);
  res.json({ id: c.id, gmKey: c.gmKey });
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
app.post('/api/campaigns/:cid/upload', express.raw({ type: 'image/*', limit: '25mb' }), (req, res) => {
  const c = loadCampaign(req.params.cid);
  if (!c) return res.status(404).json({ error: 'No such campaign' });
  const gm = isGM(req);
  const player = gm ? null : playerOf(req, c);
  if (!gm && !player) return res.status(403).json({ error: 'Join the table first' });
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' })[req.get('content-type')];
  if (!ext || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'PNG, JPEG, WebP or GIF only' });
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
  res.json({ url: `/uploads/${c.id}/${file}` });
});

// Export / import the whole campaign (GM only) for backups or moving hosts.
app.get('/api/campaigns/:cid/export', (req, res) => {
  if (!isGM(req)) return res.status(403).json({ error: 'GM only' });
  res.set('Content-Disposition', `attachment; filename="nimble-${req.params.cid}.json"`);
  res.json(loadCampaign(req.params.cid));
});

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: false }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.get('/c/:cid', (req, res) => res.sendFile(path.join(ROOT, 'public', 'table.html')));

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

process.on('SIGINT', () => { flushAll(); process.exit(0); });
process.on('SIGTERM', () => { flushAll(); process.exit(0); });

server.listen(PORT, () => console.log(`Nimble VTT on http://localhost:${PORT}`));
