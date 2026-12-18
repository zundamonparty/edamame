const { contextBridge, ipcRenderer, webFrame } = require('electron');

// canvas, audio and hardware noise. this text runs inside the page.
function noise(seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const jitter = d => { for (let i = 0; i < d.length; i += 4) if (rnd() < 0.1) d[i] = (d[i] + (rnd() < 0.5 ? 1 : -1)) & 255; };
  const ctx = CanvasRenderingContext2D.prototype;
  const getImageData = ctx.getImageData;
  ctx.getImageData = function (...a) { const r = getImageData.apply(this, a); jitter(r.data); return r; };
  const proto = HTMLCanvasElement.prototype;
  for (const name of ['toDataURL', 'toBlob']) {
    const orig = proto[name];
    proto[name] = function (...a) {
      try {
        const c = document.createElement('canvas');
        c.width = this.width; c.height = this.height;
        const x = c.getContext('2d');
        x.drawImage(this, 0, 0);
        const img = getImageData.call(x, 0, 0, c.width, c.height);
        jitter(img.data);
        x.putImageData(img, 0, 0);
        return orig.apply(c, a);
      } catch (e) { return orig.apply(this, a); }
    };
  }
  if (window.AudioBuffer) {
    const done = new WeakSet();
    const g = AudioBuffer.prototype.getChannelData;
    AudioBuffer.prototype.getChannelData = function (...a) {
      const d = g.apply(this, a);
      if (!done.has(d)) { done.add(d); for (let i = 0; i < d.length; i += 100) d[i] += (rnd() - 0.5) * 1e-7; }
      return d;
    };
  }
  Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 4 });
  Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8 });
}

// ctrl + scroll wheel zooms the page. on a mac, pinching sends the same event.
window.addEventListener('wheel', e => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  ipcRenderer.send('tab:zoom', e.deltaY < 0 ? 1 : -1);
}, { passive: false });

if (location.protocol === 'file:' && location.pathname.endsWith('/easy-newtab-editor.html')) {
  const call = name => (...args) => ipcRenderer.invoke('ntp-editor:' + name, ...args);
  contextBridge.exposeInMainWorld('edamameNtpEditor', {
    get: call('get'),
    save: call('save'),
    chooseImage: call('chooseImage'),
    openNewTab: () => ipcRenderer.send('ntp-editor:open-newtab')
  });
} else if (location.protocol === 'file:' && location.pathname.endsWith('/settings.html')) {
  const call = name => (...args) => ipcRenderer.invoke('settings:' + name, ...args);
  const names = ['get', 'set', 'engines', 'addEngine', 'removeEngine', 'clearData', 'setDefault', 'isDefault', 'importBookmarks', 'bookmarkCount',
    'downloadsList', 'downloadOpen', 'downloadShow', 'downloadsClear', 'chooseDownloadDir', 'spellLanguages', 'aboutInfo', 'resetSettings', 'relaunch',
    'historyList', 'historyRemove', 'historyClear', 'bookmarksList', 'bookmarkRemove', 'chooseNewTabBackground', 'shortcutCapture', 'resetShortcuts', 'openNewTabEditor', 'listImportProfiles', 'importSelectedProfiles', 'performanceInfo', 'diagnosticsInfo', 'openDiagnosticsFolder'];
  const exposed = {};
  for (const n of names) exposed[n] = call(n);
  contextBridge.exposeInMainWorld('edamameSettings', exposed);
} else if (location.protocol === 'http:' || location.protocol === 'https:') {
  const flags = ipcRenderer.sendSync('tab:flags');
  if (flags && flags.fingerprint) webFrame.executeJavaScript(`(${noise.toString()})(${flags.seed})`);
}


// Narrow controls for the local new-tab page. Main-process checks also verify
// that the sender is actually displaying newtab.html before changing bookmarks.
contextBridge.exposeInMainWorld('edamameNtp', {
  action: payload => ipcRenderer.send('ntp:action', payload),
  onUpdate: callback => ipcRenderer.on('ntp:update', (_event, bookmarks) => callback(bookmarks))
});
