// Nimble VTT desktop app: a window onto your group's Nimble VTT server.
// The start screen (start.html) joins a table with a code or a link; the table itself is the web app.
const { app, BrowserWindow, ipcMain, shell, Menu, net, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const PROTOCOL = 'nimble-vtt';
const START = path.join(__dirname, 'start.html');
const START_URL = require('node:url').pathToFileURL(START).href;
const isStart = (url) => String(url).split(/[?#]/)[0] === START_URL;
if (process.env.NIMBLE_USER_DATA) app.setPath('userData', process.env.NIMBLE_USER_DATA); // for tests
const config = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); } catch { return {}; } })();

// ------------------------------------------------------------------ settings (in the user's app-data folder)
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { server: '', recent: [], bounds: null };
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch {}
  if (!settings.server && config.defaultServer) settings.server = cleanServer(config.defaultServer);
}
function saveSettings() {
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {}
}

/** "nimble.example.com/c/abc" → "https://nimble.example.com"; returns '' when it is not a web address. */
function cleanServer(s) {
  let t = String(s || '').trim();
  if (!t) return '';
  if (!/^https?:\/\//i.test(t)) t = (/^(localhost|127\.|\d+\.\d+\.\d+\.\d+)/.test(t) ? 'http://' : 'https://') + t;
  try {
    const u = new URL(t);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    return u.origin;
  } catch { return ''; }
}
const sameOrigin = (url, server) => { try { return !!server && new URL(url).origin === server; } catch { return false; } };

// ------------------------------------------------------------------ talking to the server (from here, so no CORS is needed)
async function request(server, pathName, opts = {}, timeoutMs = 12000) {
  const r = await net.fetch(server + pathName, { ...opts, signal: AbortSignal.timeout(timeoutMs), bypassCustomProtocolHandlers: true });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  return { status: r.status, ok: r.ok, body };
}

function remember(entry) {
  settings.recent = [entry, ...settings.recent.filter((r) => !(r.cid === entry.cid && r.server === entry.server))].slice(0, 12);
  saveSettings();
}

// ------------------------------------------------------------------ window
let win = null;
let pendingLink = null; // a nimble-vtt:// link that arrived before the window was ready

function createWindow() {
  const b = settings.bounds;
  const onScreen = b && screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width && b.x + b.width > d.bounds.x && b.y < d.bounds.y + d.bounds.height && b.y + b.height > d.bounds.y);
  win = new BrowserWindow({
    width: onScreen ? b.width : 1400, height: onScreen ? b.height : 900,
    x: onScreen ? b.x : undefined, y: onScreen ? b.y : undefined,
    minWidth: 380, minHeight: 500, backgroundColor: '#16171b', title: 'Nimble VTT',
    icon: path.join(__dirname, 'build', 'icon.png'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (b?.maximized) win.maximize();
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} NimbleVTT/${app.getVersion()}`);
  win.once('ready-to-show', () => win.show());
  const keepBounds = () => { if (!win.isMinimized()) { settings.bounds = { ...(win.isMaximized() ? settings.bounds : win.getBounds()), maximized: win.isMaximized() }; saveSettings(); } };
  win.on('resize', keepBounds);
  win.on('move', keepBounds);

  // Only the start screen and the chosen server load inside the app; every other link opens in the normal browser.
  const allowed = (url) => isStart(url) || sameOrigin(url, settings.server);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url, settings.server)) win.webContents.downloadURL(url); // same-site new tabs are downloads (backups, music); no extra windows
    else if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (allowed(url)) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
  win.webContents.on('page-title-updated', (e, title) => { e.preventDefault(); win.setTitle(title.includes('Nimble VTT') ? title : `${title} · Nimble VTT`); });
  win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || url.startsWith('file:') || code === -3) return; // -3 = cancelled (e.g. a download)
    goHome({ error: `Could not reach the server (${desc}). Check your internet connection, then try again.` });
  });

  goHome(pendingLink ? linkQuery(pendingLink) : {});
  pendingLink = null;
}

function goHome(query = {}) { win.loadFile(START, { query }); }

/** nimble-vtt://join/KQ74PX?server=https://… → the start screen joins it right away. */
function linkQuery(link) {
  try {
    const u = new URL(link);
    const code = (u.hostname === 'join' ? u.pathname : u.pathname.replace(/^\/*join/, '')).replace(/[^a-z0-9]/gi, '');
    return { join: code, server: u.searchParams.get('server') || '' };
  } catch { return {}; }
}
const findLink = (argv) => argv.find((a) => String(a).startsWith(`${PROTOCOL}://`));

// ------------------------------------------------------------------ menu
function buildMenu() {
  const inTable = () => win && !win.webContents.getURL().startsWith('file:');
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Table', submenu: [
      { label: 'Start screen (switch table)', accelerator: 'CmdOrCtrl+H', click: () => goHome() },
      { label: 'Open this table in my browser', click: () => inTable() && shell.openExternal(win.webContents.getURL()) },
      { type: 'separator' },
      { role: 'quit', label: 'Quit Nimble VTT' },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [
      { role: 'reload' }, { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
      { role: 'togglefullscreen' }, { type: 'separator' },
      { role: 'toggleDevTools', label: 'Developer tools' },
    ] },
    { label: 'Help', submenu: [
      { label: 'Nimble VTT on GitHub', click: () => shell.openExternal('https://github.com/Goomplies/nimble-vtt') },
      { label: 'Nimble RPG (buy the books)', click: () => shell.openExternal('https://nimbleRPG.com') },
    ] },
  ]));
}

// ------------------------------------------------------------------ calls from the start screen
// Every call must come from start.html itself, never from a web page.
const handle = (name, fn) => ipcMain.handle(name, (e, ...args) => {
  if (!isStart(e.senderFrame?.url || '')) throw new Error('Not allowed');
  return fn(e, ...args);
});
handle('settings:get', () => ({ server: settings.server, recent: settings.recent, version: app.getVersion() }));
handle('settings:server', (e, s) => { const v = cleanServer(s); if (v) { settings.server = v; saveSettings(); } return v; });
handle('recent:remove', (e, cid, server) => { settings.recent = settings.recent.filter((r) => !(r.cid === cid && r.server === server)); saveSettings(); });
handle('server:check', async (e, server) => {
  try { const r = await request(server, '/healthz', {}, 15000); return r.ok && r.body?.ok ? { ok: true } : { ok: false, status: r.status }; }
  catch (err) { return { ok: false, error: String(err.message || err) }; }
});
handle('server:join', async (e, server, code) => {
  try {
    const r = await request(server, `/api/join/${encodeURIComponent(code)}`);
    return r.ok ? { ok: true, ...r.body } : { ok: false, error: r.body?.error || `The server answered ${r.status}.` };
  } catch (err) { return { ok: false, error: `Could not reach the server: ${err.message}` }; }
});
handle('server:info', async (e, server, cid) => {
  try { const r = await request(server, `/api/campaigns/${encodeURIComponent(cid)}/info`); return r.ok ? { ok: true, ...r.body } : { ok: false, error: r.body?.error || 'No such table on that server.' }; }
  catch (err) { return { ok: false, error: `Could not reach the server: ${err.message}` }; }
});
handle('server:create', async (e, server, name) => {
  try {
    const r = await request(server, '/api/campaigns', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    return r.ok ? { ok: true, ...r.body } : { ok: false, error: r.body?.error || `The server answered ${r.status}.` };
  } catch (err) { return { ok: false, error: `Could not reach the server: ${err.message}` }; }
});
handle('table:open', (e, t) => {
  const server = cleanServer(t.server);
  if (!server || !/^[A-Za-z0-9]{4,40}$/.test(t.cid)) return false;
  settings.server = server;
  const before = settings.recent.find((r) => r.cid === t.cid && r.server === server);
  const gmKey = String(t.gmKey || before?.gmKey || '').slice(0, 80); // kept on this computer so the GM can always get back in
  remember({ cid: t.cid, server, name: String(t.name || before?.name || 'Table').slice(0, 80), gm: !!gmKey, gmKey, at: Date.now() });
  win.loadURL(`${server}/c/${t.cid}${gmKey ? `?gm=${encodeURIComponent(gmKey)}` : ''}`);
  return true;
});

handle('sheet:open', (e, s) => {
  const server = cleanServer(s);
  if (!server) return false;
  win.loadURL(`${server}/sheet`);
  return true;
});

// ------------------------------------------------------------------ start-up
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const link = findLink(argv);
    if (link) goHome(linkQuery(link));
  });
  app.on('open-url', (e, link) => { e.preventDefault(); if (win) goHome(linkQuery(link)); else pendingLink = link; });
  if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  else app.setAsDefaultProtocolClient(PROTOCOL);
  pendingLink = findLink(process.argv) || null;

  app.whenReady().then(() => {
    loadSettings();
    buildMenu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
