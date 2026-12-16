import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimble-join-'));
process.env.DATA_DIR = dir;
const store = await import('../server/store.js');
const { newCampaign, applyOp } = await import('../server/ops.js');
const { viewFor } = await import('../server/visibility.js');

test('join codes: readable, unique, looked up loosely, replaceable, GM-only', () => {
  const a = newCampaign('TableA1', 'k1', 'A');
  const b = newCampaign('TableB1', 'k2', 'B');
  store.saveCampaign(a, true);
  store.saveCampaign(b, true);
  assert.match(a.joinCode, /^[2-9A-HJKMNP-Z]{6}$/, 'no 0/O/1/I/L');
  assert.notEqual(a.joinCode, b.joinCode);
  const pretty = `${a.joinCode.slice(0, 3)}-${a.joinCode.slice(3)}`.toLowerCase();
  assert.equal(store.findByCode(pretty).id, 'TableA1', 'dash and lower case are fine');
  assert.equal(store.findByCode(` ${a.joinCode} `).id, 'TableA1');

  const old = a.joinCode;
  const fresh = applyOp(a, 'settings.joinCode', {}, { isGM: true });
  store.saveCampaign(a, true);
  assert.equal(store.findByCode(old), null, 'the old code stops working');
  assert.equal(store.findByCode(fresh).id, 'TableA1');
  assert.throws(() => applyOp(a, 'settings.joinCode', {}, { isGM: false, playerId: 'p' }), /GM only/);

  const gmView = viewFor(a, { isGM: true }, [], {});
  assert.equal(gmView.joinCode.replace('-', ''), fresh);
  a.players.p1 = { id: 'p1', name: 'Ann', secret: 's' };
  const playerView = JSON.stringify(viewFor(a, { isGM: false, playerId: 'p1' }, [], {}));
  assert.ok(!playerView.includes(fresh), 'players never receive the code');
});

test('older tables get a code when the index is built', () => {
  const c = newCampaign('OldOne1', 'k', 'Old');
  delete c.joinCode;
  fs.writeFileSync(path.join(dir, 'campaigns', 'OldOne1.json'), JSON.stringify(c));
  // a fresh process sees it on its first look-up
  return new Promise((ok, fail) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e',
      "const s = await import('./server/store.js'); s.findByCode('XXXXXX'); console.log(s.loadCampaign('OldOne1').joinCode)"],
    { env: { ...process.env, DATA_DIR: dir }, cwd: process.cwd() });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => { try { assert.match(out.trim(), /^[2-9A-HJKMNP-Z]{6}$/); ok(); } catch (e) { fail(e); } });
  });
});

test('GET /api/join/:code finds the table and is rate-limited', async () => {
  const port = 39000 + Math.floor(Math.random() * 900);
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(port), BACKUP_URL: '' }, cwd: process.cwd() });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 50; i++) { try { await fetch(`${base}/healthz`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const made = await (await fetch(`${base}/api/campaigns`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Crag"}' })).json();
    const code = JSON.parse(fs.readFileSync(path.join(dir, 'campaigns', `${made.id}.json`), 'utf8')).joinCode;
    const ok = await fetch(`${base}/api/join/${code.slice(0, 3)}-${code.slice(3)}`);
    assert.deepEqual(await ok.json(), { cid: made.id, name: 'Crag' });
    assert.equal((await fetch(`${base}/api/join/ZZZZZZ`)).status, 404);
    let last;
    for (let i = 0; i < 25; i++) last = await fetch(`${base}/api/join/ZZZZZZ`);
    assert.equal(last.status, 429, 'guessing many codes gets blocked');
  } finally {
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
