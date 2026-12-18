const { contextBridge, ipcRenderer } = require('electron');
const send = new Set(['newtab', 'close', 'select', 'go', 'back', 'forward', 'reload', 'bookmark', 'split', 'split-tab', 'settings', 'tab-menu', 'home', 'suggest', 'suggest-move', 'suggest-close', 'menu', 'downloads', 'zoom-reset', 'incognito', 'tab-group', 'tab-reorder', 'certificate', 'bookmark-delete', 'bookmark-rename', 'bookmark-group', 'bookmark-group-rename', 'bookmark-create-group', 'bookmark-reorder', 'tab-group-rename']);
contextBridge.exposeInMainWorld('edamame', {
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
  onFocusAddress: cb => ipcRenderer.on('focus-address', () => cb()),
  onFill: cb => ipcRenderer.on('fill', (_e, text) => cb(text)),
  send: (channel, ...args) => { if (send.has(channel)) ipcRenderer.send('ui:' + channel, ...args); }
});
