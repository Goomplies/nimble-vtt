// Stand-alone character sheets (/sheet): one small JSON file each in data/sheets/.
// Anyone with the link can read a sheet; only the holder of its edit key can change it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, uid } from './store.js';

export const SHEET_DIR = path.join(DATA_DIR, 'sheets');
fs.mkdirSync(SHEET_DIR, { recursive: true });
export const MAX_SHEET_BYTES = 200 * 1024;
const okId = (id) => /^[A-Za-z0-9]{8,40}$/.test(String(id || ''));
const cache = new Map();

/** The id a sheet uses for its Drive backup and its photo folder (kept apart from table ids). */
export const backupId = (id) => `SHEET${id}`;
export const isSheetBackupId = (bid) => /^SHEET[A-Za-z0-9]{8,40}$/.test(bid);

export function loadSheet(id) {
  if (!okId(id)) return null;
  if (cache.has(id)) return cache.get(id);
  const file = path.join(SHEET_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  cache.set(id, doc);
  return doc;
}

let hook = null;
export function onSheetSave(fn) { hook = fn; }

export function saveSheet(doc, { quiet = false } = {}) {
  cache.set(doc.id, doc);
  const file = path.join(SHEET_DIR, `${doc.id}.json`);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(doc));
  fs.renameSync(`${file}.tmp`, file);
  if (!quiet) hook?.(doc.id);
}

export function createSheet(name, sheet) {
  const doc = { kind: 'sheet', id: uid(12), editKey: uid(20), name: String(name || 'New Hero').slice(0, 80), sheet, img: '', uploads: 0, createdAt: Date.now(), updatedAt: Date.now() };
  saveSheet(doc);
  return doc;
}

export const listSheetIds = () => fs.readdirSync(SHEET_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

export function keyMatches(doc, key) {
  const a = Buffer.from(String(doc?.editKey || ''));
  const b = Buffer.from(String(key || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** What anyone with the link sees: everything except the edit key and the upload counter. */
export const publicSheet = (doc) => ({ id: doc.id, name: doc.name, img: doc.img || '', sheet: doc.sheet, updatedAt: doc.updatedAt });
