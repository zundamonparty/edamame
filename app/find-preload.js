const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('edamameFind', {
  onOpen: cb => ipcRenderer.on('open', () => cb()),
  onResult: cb => ipcRenderer.on('result', (_e, r) => cb(r)),
  query: (text, forward, next) => ipcRenderer.send('find:query', text, forward, next),
  close: () => ipcRenderer.send('find:close')
});
