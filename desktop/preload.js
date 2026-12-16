// The only bridge between the start screen and the app. Table pages from the server get nothing extra.
const { contextBridge, ipcRenderer } = require('electron');

// Only the app's own start screen (start.html) gets the bridge.
if (location.protocol === 'file:' && /\/start\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('nimbleApp', {
    settings: () => ipcRenderer.invoke('settings:get'),
    setServer: (s) => ipcRenderer.invoke('settings:server', s),
    forget: (cid, server) => ipcRenderer.invoke('recent:remove', cid, server),
    check: (server) => ipcRenderer.invoke('server:check', server),
    join: (server, code) => ipcRenderer.invoke('server:join', server, code),
    info: (server, cid) => ipcRenderer.invoke('server:info', server, cid),
    create: (server, name) => ipcRenderer.invoke('server:create', server, name),
    open: (t) => ipcRenderer.invoke('table:open', t),
    sheet: (server) => ipcRenderer.invoke('sheet:open', server),
  });
}
