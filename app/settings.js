const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const defaults = {
  theme: 'system',
  tabsPosition: 'top',
  trafficLightsInTabs: false,
  bookmarksBar: 'ntp',
  searchEngine: 'duckduckgo',
  customEngines: [],
  bangs: true,
  zundaAnimation: true,
  showFavicons: true,
  toolbarButtons: ['downloads'],
  newTabBackground: '',
  newTabShowTitle: true,
  newTabShowBookmarks: true,
  newTabShowTime: false,
  newTabShowLilZunda: false,
  newTabUseCustomHtml: false,
  newTabHtml: '',
  newTabLayout: [],
  splitViewButton: 'hidden',
  menuButtonPlacement: 'toolbar',
  showCertificateDetails: false,
  reiTheme: false,
  homeButton: false,
  homePage: '',
  startup: 'newtab',
  startupPages: [],
  pageZoom: 100,
  fontSize: 16,
  askDownload: false,
  downloadDir: '',
  javascript: 'allow',
  images: 'allow',
  popups: 'allow',
  blockAllCookies: false,
  clearOnExit: false,
  httpsFirst: false,
  spellcheck: true,
  spellLanguage: 'en-US',
  hardwareAcceleration: true,
  reduceMotion: false,
  searchSuggestions: true,
  rememberVisits: true,
  fingerprint: true,
  blockThirdPartyCookies: true,
  gpc: true,
  reduceLanguage: true,
  webrtcProtect: true,
  secureDns: 'off',
  secureDnsCustom: '',
  permissions: { media: 'ask', geolocation: 'block', notifications: 'block', other: 'block' },
  proxyMode: 'system',
  proxyRules: '',
  mruCycling: true,
  copyUrlShortcut: true,
  sleepMinutes: 0,
  shortcuts: {
    newTab: 'CmdOrCtrl+T',
    closeTab: 'CmdOrCtrl+W',
    address: 'CmdOrCtrl+L',
    reload: 'CmdOrCtrl+R',
    split: 'CmdOrCtrl+Shift+S',
    copyUrl: 'CmdOrCtrl+Shift+C',
    settings: 'CmdOrCtrl+,',
    downloads: 'CmdOrCtrl+J',
    bookmark: 'CmdOrCtrl+D',
    history: 'CmdOrCtrl+H',
    find: 'CmdOrCtrl+F',
    print: 'CmdOrCtrl+P',
    savePage: 'CmdOrCtrl+S',
    pageFullscreen: 'F11',
    clearData: 'CmdOrCtrl+Shift+Delete',
    home: 'Alt+Home',
    devtools: 'F12'
  }
};

let data = null;
const listeners = [];
const file = () => path.join(app.getPath('userData'), 'settings.json');

function merge(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b || {})) {
    if (k === '__proto__' || !(k in a)) continue;
    const plain = v => v && typeof v === 'object' && !Array.isArray(v);
    out[k] = plain(a[k]) && plain(b[k]) ? merge(a[k], b[k]) : b[k];
  }
  return out;
}

function load() {
  try { data = merge(defaults, JSON.parse(fs.readFileSync(file(), 'utf8'))); }
  catch { data = merge(defaults, {}); }
  if (data.shortcuts && data.shortcuts.pageFullscreen === 'CmdOrCtrl+Shift+F') data.shortcuts.pageFullscreen = 'F11';
  return data;
}

const get = () => data || load();

// key looks like "theme" or "permissions.media"; unknown keys are ignored
function set(key, value) {
  const parts = String(key).split('.');
  let d = get();
  let ref = defaults;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!ref || typeof ref[parts[i]] !== 'object') return get();
    ref = ref[parts[i]];
    d = d[parts[i]];
  }
  const last = parts[parts.length - 1];
  if (!ref || !(last in ref) || last === '__proto__') return get();
  d[last] = value;
  fs.writeFileSync(file(), JSON.stringify(get(), null, 2));
  listeners.forEach(f => f(key, get()));
  return get();
}

function reset() {
  data = merge(defaults, {});
  fs.writeFileSync(file(), JSON.stringify(data, null, 2));
  listeners.forEach(f => f('reset', data));
  return data;
}

const onChange = f => listeners.push(f);

module.exports = { defaults, load, get, set, reset, onChange };
