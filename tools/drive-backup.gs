/**
 * Nimble VTT → Google Drive backup.
 *
 * Paste this whole file into a new Apps Script project (script.google.com → New project),
 * fill in the two settings below, then Deploy → New deployment → Web app:
 *   Execute as: Me        Who has access: Anyone
 * Copy the web app link (it ends in /exec) into BACKUP_URL on your server,
 * and the same TOKEN into BACKUP_TOKEN.
 *
 * Drive layout inside the folder:
 *   table-<id>.json              latest copy of each table
 *   History/table-<id>-<date>    one copy per day, kept for 30 days
 *   Uploads/<id>/…               maps, photos and music of that table
 */
const FOLDER_ID = 'PASTE_THE_FOLDER_ID_HERE';
const TOKEN = 'PASTE_A_LONG_RANDOM_SECRET_HERE';
const KEEP_DAYS = 30;

function doGet() {
  return ContentService.createTextOutput('Nimble VTT backup is running. Your server talks to this link; nothing to do here.');
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return reply({ error: 'bad request' }); }
  if (!req || req.token !== TOKEN) return reply({ error: 'wrong token (BACKUP_TOKEN must match TOKEN in the script)' });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const root = DriveApp.getFolderById(FOLDER_ID);
    const id = String(req.id || '').replace(/[^A-Za-z0-9]/g, '');
    switch (req.action) {
      case 'ping':
        return reply({ ok: true, folder: root.getName() });
      case 'save': {
        putText(root, 'table-' + id + '.json', req.data);
        const hist = sub(root, 'History');
        putText(hist, 'table-' + id + '-' + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd') + '.json', req.data);
        prune(hist, id);
        return reply({ ok: true });
      }
      case 'list': {
        const tables = [];
        const it = root.getFiles();
        while (it.hasNext()) {
          const f = it.next();
          const m = f.getName().match(/^table-([A-Za-z0-9]+)\.json$/);
          if (m) tables.push({ id: m[1], updated: f.getLastUpdated().getTime() });
        }
        return reply({ ok: true, tables: tables });
      }
      case 'load': {
        const f = find(root, 'table-' + id + '.json');
        return reply(f ? { ok: true, data: f.getBlob().getDataAsString() } : { error: 'not found' });
      }
      case 'listFiles': {
        const files = [];
        const dir = sub(sub(root, 'Uploads'), id);
        const it = dir.getFiles();
        while (it.hasNext()) files.push(it.next().getName());
        return reply({ ok: true, files: files });
      }
      case 'putFile': {
        const name = safeName(req.name);
        const dir = sub(sub(root, 'Uploads'), id);
        if (!find(dir, name)) dir.createFile(Utilities.newBlob(Utilities.base64Decode(req.b64), req.type || 'application/octet-stream', name));
        return reply({ ok: true });
      }
      case 'getFile': {
        const f = find(sub(sub(root, 'Uploads'), id), safeName(req.name));
        return reply(f ? { ok: true, b64: Utilities.base64Encode(f.getBlob().getBytes()) } : { error: 'not found' });
      }
      default:
        return reply({ error: 'unknown action' });
    }
  } catch (err) {
    return reply({ error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function find(folder, name) {
  const it = folder.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}
function sub(folder, name) {
  const it = folder.getFoldersByName(name);
  return it.hasNext() ? it.next() : folder.createFolder(name);
}
function putText(folder, name, text) {
  const f = find(folder, name);
  if (f) f.setContent(text); else folder.createFile(name, text, 'application/json');
}
function safeName(n) {
  const s = String(n || '');
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(s)) throw new Error('bad file name');
  return s;
}
function prune(hist, id) {
  const cutoff = Date.now() - KEEP_DAYS * 86400000;
  const it = hist.searchFiles("title contains 'table-" + id + "-'");
  while (it.hasNext()) {
    const f = it.next();
    if (f.getDateCreated().getTime() < cutoff) f.setTrashed(true);
  }
}
