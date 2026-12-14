import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A stand-in for the Apps Script web app (tools/drive-backup.gs). Like the real one, a POST is
// answered with a 302 redirect, and the answer is fetched from the redirect with a GET.
function fakeDrive(token) {
  const drive = { tables: new Map(), files: new Map(), calls: [] };
  const answers = new Map();
  let n = 0;
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && answers.has(req.url)) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(answers.get(req.url));
      answers.delete(req.url);
      return;
    }
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const r = JSON.parse(body);
      drive.calls.push(r.action);
      const key = `${r.id}/${r.name}`;
      let out;
      if (r.token !== token) out = { error: 'wrong token' };
      else if (r.action === 'save') { drive.tables.set(r.id, r.data); out = { ok: true }; }
      else if (r.action === 'list') out = { ok: true, tables: [...drive.tables.keys()].map((id) => ({ id, updated: 1 })) };
      else if (r.action === 'load') out = { ok: true, data: drive.tables.get(r.id) };
      else if (r.action === 'listFiles') out = { ok: true, files: [...drive.files.keys()].filter((k) => k.startsWith(`${r.id}/`)).map((k) => k.split('/')[1]) };
      else if (r.action === 'putFile') { drive.files.set(key, r.b64); out = { ok: true }; }
      else if (r.action === 'getFile') out = { ok: true, b64: drive.files.get(key) };
      const url = `/answer/${++n}`;
      answers.set(url, JSON.stringify(out));
      res.writeHead(302, { location: url });
      res.end();
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ drive, server, url: `http://127.0.0.1:${server.address().port}/exec` })));
}

test('tables and uploads go to Drive, and come back on a fresh server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimble-backup-'));
  process.env.DATA_DIR = dir;
  const store = await import('../server/store.js');
  const backup = await import('../server/backup.js');
  const { drive, server, url } = await fakeDrive('s3cret');
  try {
    // Wrong token: the error is reported, nothing is stored.
    backup.configureBackup({ url, token: 'nope' });
    store.saveCampaign({ id: 'Table1', name: 'Mine' }, true);
    await assert.rejects(backup.backupNow('Table1'), /wrong token/);
    assert.match(backup.backupStatus().lastError, /wrong token/);

    backup.configureBackup({ url, token: 's3cret' });
    fs.mkdirSync(path.join(store.UPLOAD_DIR, 'Table1'), { recursive: true });
    fs.writeFileSync(path.join(store.UPLOAD_DIR, 'Table1', 'map1.png'), 'PNGDATA');
    await backup.backupNow('Table1');
    assert.equal(JSON.parse(drive.tables.get('Table1')).name, 'Mine');
    assert.equal(Buffer.from(drive.files.get('Table1/map1.png'), 'base64').toString(), 'PNGDATA');
    assert.equal(backup.backupStatus().lastError, '');

    // A second backup does not upload the same file again.
    drive.calls.length = 0;
    await backup.backupNow('Table1');
    assert.deepEqual(drive.calls, ['save']);

    // A table that only exists on Drive (e.g. after the host wiped its disk) is restored on start-up.
    drive.tables.set('Lost99', JSON.stringify({ id: 'Lost99', name: 'Old table' }));
    drive.files.set('Lost99/hero.webp', Buffer.from('IMG').toString('base64'));
    drive.tables.set('Evil', JSON.stringify({ id: 'Other', name: 'mismatched id' }));
    const n = await backup.restoreFromDrive(() => {});
    assert.equal(n, 1);
    assert.equal(store.loadCampaign('Lost99').name, 'Old table');
    assert.equal(fs.readFileSync(path.join(store.UPLOAD_DIR, 'Lost99', 'hero.webp'), 'utf8'), 'IMG');
    assert.equal(store.loadCampaign('Other'), null);
    // Tables already on this disk are left alone.
    assert.equal(await backup.restoreFromDrive(() => {}), 0);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
