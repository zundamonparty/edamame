const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('edamameMenu', {
  onState: cb => ipcRenderer.on('menu-state', (_e, s) => cb(s)),
  act: id => ipcRenderer.send('menu:act', id)
});
