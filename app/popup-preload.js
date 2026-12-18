const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('edamamePopup', {
  onItems: cb => ipcRenderer.on('items', (_e, data) => cb(data)),
  pick: index => ipcRenderer.send('popup:pick', index)
});
