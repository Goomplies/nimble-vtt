// Nimble Character Maker: the character maker from Nimble VTT as an offline Windows app.
// Pages are served from the bundled app/ folder through the private nimble://maker/ address,
// so heroes are kept in this app's own storage on this computer. No server, no internet needed.
const { app, BrowserWindow, ipcMain, shell, Menu, protocol, dialog, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const SCHEME = 'nimble';
const HOME = `${SCHEME}://maker/maker.html`;
const APP_DIR = path.join(__dirname, 'app');
if (process.env.NIMBLE_USER_DATA) app.setPath('userData', process.env.NIMBLE_USER_DATA); // for tests

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false } }]);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'maker') return new Response('Not found', { status: 404 });
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/api/content/public') rel = '/content.json';
  if (rel === '/' || rel === '/maker') rel = '/maker.html';
  const file = path.normalize(path.join(APP_DIR, rel));
  if (!file.startsWith(APP_DIR + path.sep)) return new Response('Not found', { status: 404 });
  try {
    const body = fs.readFileSync(file);
    return new Response(body, { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-security-policy': "default-src 'self' nimble:; img-src 'self' nimble: data: blob:; style-src 'self' nimble: 'unsafe-inline'; script-src 'self' nimble:; connect-src 'self' nimble:; object-src 'none'" } });
  } catch { return new Response('Not found', { status: 404 }); }
}

// ------------------------------------------------------------------ window size, remembered
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
const loadBounds = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return null; } };
const saveBounds = (b) => { try { fs.mkdirSync(path.dirname(stateFile()), { recursive: true }); fs.writeFileSync(stateFile(), JSON.stringify(b)); } catch {} };

let win = null;
function createWindow() {
  const b = loadBounds();
  const onScreen = b && screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width && b.x + b.width > d.bounds.x && b.y < d.bounds.y + d.bounds.height && b.y + b.height > d.bounds.y);
  win = new BrowserWindow({
    width: onScreen ? b.width : 1360, height: onScreen ? b.height : 900, x: onScreen ? b.x : undefined, y: onScreen ? b.y : undefined,
    minWidth: 380, minHeight: 500, backgroundColor: '#e9dfc9', title: 'Nimble Character Maker',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  win.on('close', () => saveBounds(win.getBounds()));
  // Links to other sites (like nimbleRPG.com) open in the normal browser; the window stays on the maker.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(`${SCHEME}://maker/`)) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  win.loadURL(HOME);
}

// Only the maker page may ask for these.
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!String(e.senderFrame?.url || '').startsWith(`${SCHEME}://maker/`)) throw new Error('Not allowed');
    return fn(e, ...args);
  });
}
handle('maker:pdf', async (e, name) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  const safe = String(name).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '').slice(0, 80) || 'hero.pdf';
  const { canceled, filePath } = await dialog.showSaveDialog(w, { title: 'Save the hero as a PDF', defaultPath: path.join(app.getPath('documents'), safe.endsWith('.pdf') ? safe : `${safe}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return null;
  const pdf = await e.sender.printToPDF({ preferCSSPageSize: true, printBackground: true });
  fs.writeFileSync(filePath, pdf);
  shell.openPath(filePath);
  return filePath;
});
handle('maker:print', (e) => new Promise((resolve) => {
  e.sender.print({ printBackground: true }, (ok, reason) => resolve(ok ? true : reason || false));
}));

const menu = Menu.buildFromTemplate([
  { label: 'File', submenu: [{ label: 'My heroes', accelerator: 'CmdOrCtrl+H', click: () => win?.loadURL(`${HOME}#/`) }, { label: 'New hero', accelerator: 'CmdOrCtrl+N', click: () => win?.loadURL(`${HOME}#/new`) }, { type: 'separator' }, { role: 'quit' }] },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  { label: 'Help', submenu: [{ label: 'Nimble RPG (official site)', click: () => shell.openExternal('https://nimbleRPG.com') }, { label: 'Nimble VTT on GitHub', click: () => shell.openExternal('https://github.com/Goomplies/nimble-vtt') }] },
]);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    protocol.handle(SCHEME, serve);
    Menu.setApplicationMenu(menu);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
