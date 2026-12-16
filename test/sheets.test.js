import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('stand-alone sheets: create, read-only link, edit key, size limit, photo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimble-sheets-'));
  const port = 3300 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${port}`;
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, DATA_DIR: dir, PORT: String(port), BACKUP_URL: '' }, cwd: process.cwd(), stdio: 'ignore' });
  try {
    for (let i = 0; i < 50; i++) { try { await fetch(`${base}/healthz`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const json = { 'content-type': 'application/json' };
    const made = await (await fetch(`${base}/api/sheets`, { method: 'POST', headers: json, body: JSON.stringify({ name: 'Ash', sheet: { class: 'Mage', level: 1, stats: { STR: 0, DEX: 1, INT: 3, WIL: 1 }, secret: 'x' } }) })).json();
    assert.ok(made.id && made.editKey);
    // the page itself
    const page = await fetch(`${base}/sheet/${made.id}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<html/i);
    // anyone can read, but not edit, and the key never leaks
    const pub = await (await fetch(`${base}/api/sheets/${made.id}`)).json();
    assert.equal(pub.name, 'Ash');
    assert.equal(pub.sheet.stats.INT, 3);
    assert.equal(pub.sheet.secret, undefined, 'unknown fields are dropped');
    assert.equal(pub.canEdit, false);
    assert.equal(pub.editKey, undefined);
    const mine = await (await fetch(`${base}/api/sheets/${made.id}`, { headers: { 'x-edit-key': made.editKey } })).json();
    assert.equal(mine.canEdit, true);
    const put = (body, key) => fetch(`${base}/api/sheets/${made.id}`, { method: 'PUT', headers: { ...json, 'x-edit-key': key }, body: JSON.stringify(body) });
    assert.equal((await put({ name: 'Hacked' }, 'wrong')).status, 403);
    assert.equal((await put({ name: 'Hacked' }, '')).status, 403);
    assert.equal((await put({ name: 'Ash the Bold', sheet: { ...pub.sheet, level: 2 } }, made.editKey)).status, 200);
    const after = await (await fetch(`${base}/api/sheets/${made.id}`)).json();
    assert.equal(after.name, 'Ash the Bold');
    assert.equal(after.sheet.level, 2);
    assert.equal((await put({ sheet: { notes: 'x'.repeat(300 * 1024) } }, made.editKey)).status, 413);
    assert.equal((await put({ img: 'https://evil.example/x.png' }, made.editKey)).status, 200);
    assert.equal((await (await fetch(`${base}/api/sheets/${made.id}`)).json()).img, '', 'outside images are refused');
    // photo upload needs the key
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6b9e50000000049454e44ae426082', 'hex');
    assert.equal((await fetch(`${base}/api/sheets/${made.id}/photo`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png })).status, 403);
    const up = await (await fetch(`${base}/api/sheets/${made.id}/photo`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-edit-key': made.editKey }, body: png })).json();
    assert.match(up.url, new RegExp(`^/uploads/SHEET${made.id}/`));
    assert.equal((await fetch(`${base}${up.url}`)).status, 200);
    assert.equal((await fetch(`${base}/api/sheets/nope`)).status, 404);
    assert.equal((await fetch(`${base}/api/sheets/${'a'.repeat(12)}`)).status, 404);
    assert.ok(fs.existsSync(path.join(dir, 'sheets', `${made.id}.json`)));
  } finally {
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
