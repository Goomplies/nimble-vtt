// The bridge between the maker page and the app: print and Save PDF. Only the app's own pages get it.
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'nimble:' && location.host === 'maker') {
  contextBridge.exposeInMainWorld('nimbleMaker', {
    savePdf: (name) => ipcRenderer.invoke('maker:pdf', String(name || 'hero.pdf')),
    print: () => ipcRenderer.invoke('maker:print'),
  });
}
