// Automatic backups to Google Drive through a small Apps Script web app (tools/drive-backup.gs).
// Set BACKUP_URL (the web app's /exec link) and BACKUP_TOKEN (the same secret as in the script).
//
// - Every table is saved to Drive shortly after it changes (and at most every few minutes while busy).
// - Uploaded maps, photos and music are copied once each (their names never change).
// - On start-up, any table that is on Drive but missing here is restored, uploads included.
//   That is what makes hosts that wipe their disk on restart (like Render's free plan) safe to use.
import fs from 'node:fs';
import path from 'node:path';
import { loadCampaign, listCampaignIds, saveCampaign, UPLOAD_DIR, DATA_DIR } from './store.js';
import { loadSheet, saveSheet, listSheetIds, isSheetBackupId, backupId } from './sheets.js';

// Tables are saved under their own id; stand-alone character sheets under SHEET<id>.
const loadAny = (bid) => (isSheetBackupId(bid) ? loadSheet(bid.slice(5)) : loadCampaign(bid));

let cfg = { url: process.env.BACKUP_URL || '', token: process.env.BACKUP_TOKEN || '' };
const QUIET_MS = Number(process.env.BACKUP_QUIET_MS || 30_000); // wait for changes to settle…
const MAX_WAIT_MS = Number(process.env.BACKUP_MAX_WAIT_MS || 180_000); // …but never longer than this
const status = { enabled: false, lastOk: 0, lastError: '', lastErrorAt: 0, restored: 0 };
const pending = new Map(); // cid -> { timer, since }
const synced = new Map(); // cid -> Set(upload file names known to be on Drive)
let chain = Promise.resolve(); // one backup at a time

export function configureBackup(c) { cfg = { ...cfg, ...c }; status.enabled = !!(cfg.url && cfg.token); }
configureBackup({});
export const backupStatus = () => ({ ...status, pending: pending.size });

async function call(action, body = {}, timeoutMs = 90_000) {
  const r = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' }, // Apps Script reads the raw body
    body: JSON.stringify({ token: cfg.token, action, ...body }),
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error(`Drive backup answered with something unexpected (HTTP ${r.status}). Check BACKUP_URL is the web app's /exec link and access is “Anyone”.`); }
  if (j.error) throw new Error(`Drive backup: ${j.error}`);
  return j;
}

/** Note that a table changed; it is saved to Drive once things are quiet. */
export function scheduleBackup(cid) {
  if (!status.enabled) return;
  const p = pending.get(cid) || { since: Date.now() };
  clearTimeout(p.timer);
  const wait = Math.max(0, Math.min(QUIET_MS, p.since + MAX_WAIT_MS - Date.now()));
  p.timer = setTimeout(() => { pending.delete(cid); backupNow(cid).catch(() => {}); }, wait);
  pending.set(cid, p);
}

/** Save one table (and any uploads not yet on Drive) right away. */
export function backupNow(cid) {
  if (!status.enabled) return Promise.resolve();
  const job = chain.then(async () => {
    const c = loadAny(cid);
    if (!c) return;
    try {
      await call('save', { id: cid, data: JSON.stringify(c) });
      await syncUploads(cid);
      status.lastOk = Date.now();
      status.lastError = '';
    } catch (e) {
      status.lastError = e.message;
      status.lastErrorAt = Date.now();
      console.error('[backup]', cid, e.message);
      throw e;
    }
  });
  chain = job.catch(() => {});
  return job;
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm' };
async function syncUploads(cid) {
  const dir = path.join(UPLOAD_DIR, cid);
  if (!fs.existsSync(dir)) return;
  if (!synced.has(cid)) synced.set(cid, new Set((await call('listFiles', { id: cid })).files || []));
  const known = synced.get(cid);
  for (const name of fs.readdirSync(dir)) {
    if (known.has(name) || !/^[A-Za-z0-9_-]+\.\w+$/.test(name)) continue;
    const buf = fs.readFileSync(path.join(dir, name));
    await call('putFile', { id: cid, name, type: MIME[name.split('.').pop()] || 'application/octet-stream', b64: buf.toString('base64') }, 180_000);
    known.add(name);
  }
}

/** Before the server starts: bring back every table that is on Drive but not on this disk. */
export async function restoreFromDrive(log = console.log) {
  if (!status.enabled) return 0;
  try {
    const { tables = [] } = await call('list');
    const have = new Set([...listCampaignIds(), ...listSheetIds().map(backupId)]);
    let n = 0;
    for (const t of tables) {
      if (!/^[A-Za-z0-9]{4,40}$/.test(t.id) || have.has(t.id)) continue;
      const { data } = await call('load', { id: t.id });
      const c = JSON.parse(data);
      if (isSheetBackupId(t.id)) {
        if (c.kind !== 'sheet' || backupId(c.id) !== t.id) continue;
        saveSheet(c, { quiet: true });
      } else {
        if (c.id !== t.id) continue;
        saveCampaign(c, true);
      }
      const { files = [] } = await call('listFiles', { id: t.id });
      const dir = path.join(UPLOAD_DIR, t.id);
      fs.mkdirSync(dir, { recursive: true });
      for (const name of files) {
        if (!/^[A-Za-z0-9_-]+\.\w+$/.test(name) || fs.existsSync(path.join(dir, name))) continue;
        const { b64 } = await call('getFile', { id: t.id, name }, 180_000);
        fs.writeFileSync(path.join(dir, name), Buffer.from(b64, 'base64'));
      }
      synced.set(t.id, new Set(files));
      n++;
    }
    status.restored = n;
    status.lastOk = Date.now();
    if (n) log(`[backup] restored ${n} table(s) from Google Drive into ${DATA_DIR}`);
    return n;
  } catch (e) {
    status.lastError = e.message;
    status.lastErrorAt = Date.now();
    log(`[backup] could not restore from Google Drive: ${e.message}`);
    return 0;
  }
}

/** On shutdown: push whatever is still waiting (hosts give a few seconds before stopping us). */
export async function flushBackups(maxMs = 8000) {
  const ids = [...pending.keys()];
  for (const id of ids) { clearTimeout(pending.get(id).timer); pending.delete(id); }
  await Promise.race([Promise.allSettled(ids.map((id) => backupNow(id))), new Promise((r) => setTimeout(r, maxMs))]);
}
