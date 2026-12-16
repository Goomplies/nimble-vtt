import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const CAMPAIGN_DIR = path.join(DATA_DIR, 'campaigns');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(CAMPAIGN_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const cache = new Map();
const timers = new Map();

export const uid = (n = 8) => crypto.randomBytes(n).toString('base64url').slice(0, n + 2).replace(/[-_]/g, 'x');
const safeId = (id) => /^[A-Za-z0-9]{4,40}$/.test(String(id || ''));

export function loadCampaign(id) {
  if (!safeId(id)) return null;
  if (cache.has(id)) return cache.get(id);
  const file = path.join(CAMPAIGN_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  cache.set(id, c);
  return c;
}

let saveHook = null;
/** Called after every change (used by the Drive backup). */
export function onSave(fn) { saveHook = fn; }

// ------------------------------------------------------------ join codes (e.g. KQ7-4PX)
// Six characters without look-alikes (no 0/O, 1/I/L), so they are easy to read out loud.
const CODE_ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const codes = new Map(); // code -> campaign id
const codeOf = new Map(); // campaign id -> code
let indexed = false;
export const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const prettyCode = (s) => (s ? `${s.slice(0, 3)}-${s.slice(3)}` : '');
export function newJoinCode() {
  ensureCodeIndex();
  for (;;) {
    const bytes = crypto.randomBytes(6);
    const code = [...bytes].map((b) => CODE_ABC[b % CODE_ABC.length]).join('');
    if (!codes.has(code)) return code;
  }
}
function indexCode(c) {
  const old = codeOf.get(c.id);
  if (old === c.joinCode) return;
  if (old) codes.delete(old);
  if (c.joinCode) { codes.set(c.joinCode, c.id); codeOf.set(c.id, c.joinCode); }
}
function ensureCodeIndex() {
  if (indexed) return;
  indexed = true;
  for (const id of listCampaignIds()) {
    const c = loadCampaign(id);
    if (!c) continue;
    if (!c.joinCode || codes.has(c.joinCode)) { c.joinCode = newJoinCode(); saveCampaign(c, true); } // older tables get one
    else indexCode(c);
  }
}
/** Which table a join code belongs to (null if none). */
export function findByCode(code) {
  ensureCodeIndex();
  const id = codes.get(normCode(code));
  return id ? loadCampaign(id) : null;
}

export function saveCampaign(c, now = false) {
  cache.set(c.id, c);
  if (indexed) indexCode(c);
  saveHook?.(c.id);
  clearTimeout(timers.get(c.id));
  const write = () => {
    const file = path.join(CAMPAIGN_DIR, `${c.id}.json`);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(c));
    fs.renameSync(tmp, file);
  };
  if (now) write();
  else timers.set(c.id, setTimeout(write, 800));
}

export function listCampaignIds() {
  return fs.readdirSync(CAMPAIGN_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
}

export function flushAll() {
  for (const [id, t] of timers) { clearTimeout(t); const c = cache.get(id); if (c) saveCampaign(c, true); }
}
