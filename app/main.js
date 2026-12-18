const { app, BaseWindow, WebContentsView, ipcMain, session, dialog, Menu, clipboard, net, shell, Notification, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const importer = require('./importer');
const settings = require('./settings');
const search = require('./search');
const privacy = require('./privacy');

const BAR = 46, STRIP = 38, BM = 30, SIDE = 220;
const here = n => path.join(__dirname, n);
const SETTINGS_FILE = here('settings.html');
const SETTINGS_URL = pathToFileURL(SETTINGS_FILE).href;
const SEED = (Math.random() * 4294967296) >>> 0;
const S = () => settings.get();

let win, ui, side, popup, fx;
let tabMenuExpanded = false;
let pageFullscreenTabId = null;
let shortcutCaptureActive = false;
let fxTimer = null;
let privateSession = null;
let privateSessionSerial = 0;
const certificates = new Map();
let tabs = [];
let activeId = null;
let nextId = 1;
let mru = [];
let split = null; // [idA, idB] while split view is on

const diagnosticsFile = () => path.join(app.getPath('userData'), 'runtime-diagnostics.jsonl');
function recordDiagnostic(type, details = {}) {
  try {
    const record = { time: new Date().toISOString(), type, ...details };
    fs.appendFileSync(diagnosticsFile(), JSON.stringify(record) + '\n');
    const lines = fs.readFileSync(diagnosticsFile(), 'utf8').trim().split('\n');
    if (lines.length > 200) fs.writeFileSync(diagnosticsFile(), lines.slice(-200).join('\n') + '\n');
  } catch (error) { console.warn('Could not write diagnostics:', error.message); }
}

settings.load();
if (!S().hardwareAcceleration) app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) app.quit();

app.on('child-process-gone', (_event, details = {}) => {
  recordDiagnostic('child-process-gone', {
    type: details.type || 'unknown', reason: details.reason || 'unknown',
    exitCode: Number(details.exitCode || 0), serviceName: details.serviceName || ''
  });
});
process.on('uncaughtExceptionMonitor', (error, origin) => {
  recordDiagnostic('main-process-uncaught-exception', { origin: String(origin || ''), message: String(error?.stack || error) });
});
process.on('unhandledRejection', reason => {
  recordDiagnostic('main-process-unhandled-rejection', { message: String(reason?.stack || reason) });
});

// ---------- bookmarks ----------
const bookmarksFile = () => path.join(app.getPath('userData'), 'bookmarks.json');
function readBookmarks() {
  try { return JSON.parse(fs.readFileSync(bookmarksFile(), 'utf8')); } catch { return []; }
}
function writeBookmarks(list) { fs.writeFileSync(bookmarksFile(), JSON.stringify(list, null, 2)); }

function captureCertificates(ses) {
  ses.setCertificateVerifyProc((request, callback) => {
    const c = request.certificate || {};
    certificates.set(String(request.hostname || '').toLowerCase(), {
      hostname: request.hostname || '',
      verificationResult: request.verificationResult || '',
      errorCode: Number(request.errorCode || 0),
      subject: c.subjectName || (c.subject && c.subject.commonName) || '',
      issuer: c.issuerName || (c.issuer && c.issuer.commonName) || '',
      serialNumber: c.serialNumber || '',
      validStart: c.validStart || 0,
      validExpiry: c.validExpiry || 0,
      fingerprint: c.fingerprint256 || c.fingerprint || ''
    });
    callback(-3); // keep Chromium's normal certificate verification in charge
  });
}


// ---------- visited sites (only used for suggestions, kept on this computer) ----------
const visitsFile = () => path.join(app.getPath('userData'), 'visits.json');
let visits = null;
let visitsTimer = null;
function loadVisits() {
  if (!visits) { try { visits = JSON.parse(fs.readFileSync(visitsFile(), 'utf8')); } catch { visits = {}; } }
  return visits;
}
function saveVisitsSoon() {
  clearTimeout(visitsTimer);
  visitsTimer = setTimeout(() => { try { fs.writeFileSync(visitsFile(), JSON.stringify(visits)); } catch {} }, 2000);
}
function addVisit(url, title, favicon = '') {
  if (!S().rememberVisits || !/^https?:/i.test(url)) return;
  const v = loadVisits();
  const key = url.split('#')[0];
  const e = v[key] || { url: key, title: '', count: 0 };
  e.count++;
  e.last = Date.now();
  if (title) e.title = title;
  if (favicon) e.favicon = favicon;
  v[key] = e;
  const keys = Object.keys(v);
  if (keys.length > 500) keys.sort((a, b) => v[a].last - v[b].last).slice(0, keys.length - 500).forEach(k => delete v[k]);
  saveVisitsSoon();
}
function setVisitTitle(url, title) {
  const e = loadVisits()[url.split('#')[0]];
  if (e && title) { e.title = title; saveVisitsSoon(); }
}
function clearVisits() { visits = {}; saveVisitsSoon(); }

// ---------- address bar suggestions ----------
const looksLikeUrl = t => /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/.*)?$/i.test(t);
const sugg = { q: '', items: [], index: -1, remote: [], seq: 0, rect: null, timer: null, shown: false };

function localMatches(q) {
  const needle = q.toLowerCase().trim();
  if (!needle) return [];
  const pool = new Map();
  for (const b of readBookmarks()) pool.set(b.url, { url: b.url, title: b.title, count: 5, bookmark: true, favicon: b.favicon || '' });
  for (const e of Object.values(loadVisits())) {
    const p = pool.get(e.url);
    if (p) { p.count += e.count; p.favicon ||= e.favicon || ''; } else pool.set(e.url, { ...e });
  }
  const scored = [];
  for (const e of pool.values()) {
    let host = '';
    try { host = new URL(e.url).hostname.replace(/^www\./, ''); } catch {}
    const url = e.url.toLowerCase();
    const title = (e.title || '').toLowerCase();
    let score = 0;
    if (host.startsWith(needle)) score = 100;
    else if (host.includes(needle)) score = 60;
    else if (url.includes(needle)) score = 40;
    else if (title.includes(needle)) score = 30;
    if (score) scored.push([score + Math.min(e.count, 20) + (e.bookmark ? 10 : 0), e, host]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, e, host]) => ({
    kind: 'site', title: e.title || host, sub: e.url.replace(/^https?:\/\/(www\.)?/, ''), fill: e.url, favicon: e.favicon || ''
  }));
}

function buildItems() {
  const text = sugg.q.trim();
  const items = [{ kind: looksLikeUrl(text) ? 'go' : 'search', title: text, sub: looksLikeUrl(text) ? 'open' : 'search', fill: text }];
  const active = activeTab();
  if (active && active.incognito) return items;
  const seen = new Set([text.toLowerCase()]);
  for (const it of localMatches(text)) if (!seen.has(it.fill)) { seen.add(it.fill); items.push(it); }
  for (const r of sugg.remote) if (!seen.has(r.toLowerCase())) { seen.add(r.toLowerCase()); items.push({ kind: 'search', title: r, sub: '', fill: r }); }
  return items.slice(0, 8);
}

function hideSuggestions() {
  sugg.seq++;
  clearTimeout(sugg.timer);
  if (sugg.shown && popup) popup.setVisible(false);
  sugg.shown = false;
  sugg.index = -1;
}

function renderSuggestions() {
  if (!sugg.rect) return;
  sugg.items = buildItems();
  const r = sugg.rect;
  popup.setBounds({ x: Math.round(r.left), y: Math.round(r.bottom) + 4, width: Math.round(r.width), height: sugg.items.length * 36 + 14 });
  if (!sugg.shown) { win.contentView.addChildView(popup); popup.setVisible(true); sugg.shown = true; }
  popup.webContents.send('items', { items: sugg.items, index: sugg.index, showFavicons: !!S().showFavicons });
}

function onSuggest(text, rect) {
  sugg.q = String(text);
  sugg.rect = rect && typeof rect.left === 'number' ? rect : sugg.rect;
  sugg.index = -1;
  sugg.remote = [];
  const seq = ++sugg.seq;
  clearTimeout(sugg.timer);
  if (!sugg.q.trim()) { hideSuggestions(); return; }
  renderSuggestions();
  const s = S();
  const active = activeTab();
  if (active && active.incognito) return;
  const template = search.suggestUrl(s);
  if (!s.searchSuggestions || !template || /^[a-z][a-z0-9+.-]*:\/\//i.test(sugg.q.trim())) return;
  sugg.timer = setTimeout(async () => {
    try {
      const res = await net.fetch(template.replace('%s', encodeURIComponent(sugg.q.trim())), { headers: { 'user-agent': 'Mozilla/5.0' } });
      if (!res.ok) return;
      const list = search.parseSuggestions(await res.json());
      if (seq !== sugg.seq) return; // a newer keystroke won
      sugg.remote = list.slice(0, 5);
      renderSuggestions();
    } catch {}
  }, 120);
}

function moveSuggestion(dir) {
  if (!sugg.shown) return;
  const n = sugg.items.length;
  let i = sugg.index + dir;
  if (i < -1) i = n - 1;
  if (i >= n) i = -1;
  sugg.index = i;
  ui.webContents.send('fill', i < 0 ? sugg.q : sugg.items[i].fill);
  popup.webContents.send('items', { items: sugg.items, index: i, showFavicons: !!S().showFavicons });
}

// ---------- zunda animation ----------
const ZUNDA = /zunda|zundamon|zunko/i;
function maybeZunda(text) {
  const t = String(text).trim();
  if (!S().zundaAnimation || !ZUNDA.test(t) || looksLikeUrl(t)) return;
  const s = S();
  const { width: w, height: h } = win.getContentBounds();
  const vertical = s.tabsPosition !== 'top';
  const uiH = macHeaderSpacerHeight() + BAR + (vertical ? 0 : STRIP) + (showBookmarksBar() ? BM : 0);
  const x0 = vertical && s.tabsPosition === 'left' ? SIDE : 0;
  fx.setBounds({ x: x0, y: uiH, width: w - (vertical ? SIDE : 0), height: Math.max(0, h - uiH) });
  win.contentView.addChildView(fx); // moves it to the top
  fx.setVisible(true);
  fx.webContents.executeJavaScript('play()').catch(() => {});
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => fx.setVisible(false), 2400);
}

// ---------- session (continue where you left off) ----------
const sessionFile = () => path.join(app.getPath('userData'), 'session.json');
let sessionTimer = null;
function saveSessionNow() {
  const normalTabs = tabs.filter(t => !t.incognito);
  if (!normalTabs.length) return;
  try {
    fs.writeFileSync(sessionFile(), JSON.stringify({
      urls: normalTabs.map(t => realUrl(t) || 'edamame://newtab'),
      groups: Object.fromEntries(normalTabs.map((t, i) => [String(i), t.group || '']).filter(([, group]) => group)),
      active: Math.max(0, normalTabs.findIndex(t => t.id === activeId))
    }));
  } catch {}
}
function saveSessionSoon() { clearTimeout(sessionTimer); sessionTimer = setTimeout(saveSessionNow, 1000); }

function startupTabs() {
  const s = S();
  let urls = [];
  let active = 0;
  let savedGroups = {};
  if (s.startup === 'continue') {
    try {
      const j = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
      urls = (j.urls || []).filter(u => typeof u === 'string').slice(0, 30);
      savedGroups = j.groups || {};
      active = Number(j.active) || 0;
    } catch {}
  } else if (s.startup === 'pages') {
    urls = s.startupPages.filter(Boolean).map(u => normalize(u));
  }
  const arg = urlFromArgs(process.argv);
  if (arg) urls.push(arg);
  if (!urls.length) urls = ['edamame://newtab'];
  const created = urls.map(u => createTab(u));
  created.forEach((t, i) => { t.group = String(savedGroups[i] || ''); });
  select((arg ? created[created.length - 1] : created[Math.min(active, created.length - 1)]).id);
}

// ---------- zoom, downloads, right-click menu ----------
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const baseZoom = () => Number(S().pageZoom) / 100 || 1;
const tabZoom = t => t.zoom || baseZoom();
function applyZoom(tab) {
  const wc = tab.view.webContents;
  if (!wc.isDestroyed() && wc.getURL()) wc.setZoomFactor(tabZoom(tab));
}
function zoomBy(tab, dir) {
  if (!tab) return;
  const cur = tabZoom(tab);
  let idx = 0;
  ZOOMS.forEach((z, i) => { if (Math.abs(z - cur) < Math.abs(ZOOMS[idx] - cur)) idx = i; });
  tab.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, idx + dir))];
  applyZoom(tab);
  push();
}
function zoomReset(tab) {
  if (!tab) return;
  tab.zoom = undefined;
  applyZoom(tab);
  push();
}

const downloads = [];
let nextDownload = 1;
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}
const downloadSessions = new WeakSet();
function setupDownloadsFor(ses) {
  if (downloadSessions.has(ses)) return;
  downloadSessions.add(ses);
  ses.on('will-download', (_e, item) => {
    const s = S();
    const dir = s.downloadDir || app.getPath('downloads');
    const rec = { id: nextDownload++, name: item.getFilename(), path: '', state: 'progressing', received: 0, total: item.getTotalBytes() };
    downloads.unshift(rec);
    if (downloads.length > 50) downloads.pop();
    push();
    if (s.askDownload) item.setSaveDialogOptions({ defaultPath: path.join(dir, rec.name) });
    else { rec.path = uniquePath(dir, rec.name); item.setSavePath(rec.path); }
    item.on('updated', () => { rec.received = item.getReceivedBytes(); rec.total = item.getTotalBytes(); rec.path = item.getSavePath() || rec.path; });
    item.once('done', (_ev, state) => {
      rec.state = state;
      rec.path = item.getSavePath() || rec.path;
      push();
      if (state !== 'completed') return;
      new Notification({ title: 'download finished', body: rec.name }).show();
    });
  });
}
function setupDownloads() { setupDownloadsFor(session.defaultSession); }

function contextMenu(wc, p) {
  const ownerTab = tabs.find(t => t.view.webContents === wc);
  const openInOwningMode = url => createTab(url, !!(ownerTab && ownerTab.incognito));
  const items = [];
  const add = (label, click) => items.push({ label, click });
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };
  if (p.misspelledWord) {
    for (const w of (p.dictionarySuggestions || []).slice(0, 5)) add(w, () => wc.replaceMisspelling(w));
    add('add to dictionary', () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord));
    sep();
  }
  if (p.linkURL) {
    add('open link in new tab', () => openInOwningMode(p.linkURL));
    add('copy link address', () => clipboard.writeText(p.linkURL));
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    add('open image in new tab', () => openInOwningMode(p.srcURL));
    add('copy image', () => wc.copyImageAt(p.x, p.y));
    sep();
  }
  if (p.isEditable) { add('cut', () => wc.cut()); add('copy', () => wc.copy()); add('paste', () => wc.paste()); add('select all', () => wc.selectAll()); sep(); }
  else if (p.selectionText) {
    add('copy', () => wc.copy());
    const q = p.selectionText.trim().slice(0, 100);
    add('search for "' + (q.length > 24 ? q.slice(0, 24) + '...' : q) + '"', () => openInOwningMode(search.searchUrl(q, S())));
    sep();
  }
  if (!p.isEditable) {
    items.push({ label: 'back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
    items.push({ label: 'forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() });
    add('reload', () => wc.reload());
    sep();
    const tab = tabs.find(x => x.view.webContents === wc);
    add('bookmark this page', toggleBookmark);
    add('split view', toggleSplit);
    add('zoom in', () => zoomBy(tab, 1));
    add('zoom out', () => zoomBy(tab, -1));
    add('reset zoom', () => zoomReset(tab));
    sep();
  }
  if (/^https?:/i.test(wc.getURL())) add('view page source', () => createTab('view-source:' + wc.getURL()));
  add('inspect', () => wc.inspectElement(p.x, p.y));
  const menu = Menu.buildFromTemplate(items);
  try { menu.popup({ window: win }); } catch { menu.popup(); }
}

// ---------- tabs ----------
const activeTab = () => tabs.find(t => t.id === activeId);
const isLocal = (tab, name) => {
  const u = tab.view.webContents.getURL();
  return u.startsWith('file:') && u.includes(name);
};

function normalize(input) {
  const text = input.trim();
  if (!text) return 'edamame://newtab';
  if (/^edamame:\/\/(newtab|easynewtabeditor|settings(#\w+)?|downloads)$/.test(text)) return text;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  if (/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/.*)?$/i.test(text)) return 'https://' + text;
  return search.searchUrl(text, S());
}

function load(tab, url) {
  const wc = tab.view.webContents;
  tab.sleeping = false;
  tab.error = false;
  tab.pendingUrl = url;
  push();
  if (url === 'edamame://easynewtabeditor') {
    wc.loadFile(here('easy-newtab-editor.html'));
  } else if (url === 'edamame://newtab') {
    const background = S().newTabBackground ? pathToFileURL(S().newTabBackground).href : '';
    const s = S();
    const ntp = {
      bookmarks: readBookmarks(), background, showFavicons: !!s.showFavicons,
      incognito: !!tab.incognito, reiTheme: !!s.reiTheme,
      showTitle: s.newTabShowTitle !== false,
      showBookmarks: s.newTabShowBookmarks !== false,
      showTime: !!s.newTabShowTime,
      useCustomHtml: !!s.newTabUseCustomHtml,
      customHtml: String(s.newTabHtml || ''),
      layout: Array.isArray(s.newTabLayout) ? s.newTabLayout : []
    };
    wc.loadFile(here('newtab.html'), { hash: encodeURIComponent(JSON.stringify(ntp)) });
  } else if (/^edamame:\/\/(settings(#\w+)?|downloads)$/.test(url)) {
    const page = url.slice('edamame://'.length);
    wc.loadFile(SETTINGS_FILE, { hash: page.startsWith('settings') ? (page.split('#')[1] || '') : page });
  } else {
    wc.loadURL(url).catch(() => {}); // failures are handled by did-fail-load
  }
}

function showError(tab, desc, url) {
  const { nativeTheme } = require('electron');
  tab.view.webContents.loadFile(here('error.html'), {
    query: { code: String(desc || 'unknown').toLowerCase(), url, theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light' }
  });
}

function realUrl(tab) {
  const url = tab.view.webContents.getURL();
  if (url.startsWith('file:')) {
    if (url.includes('newtab.html')) return 'edamame://newtab';
    if (url.includes('easy-newtab-editor.html')) return 'edamame://easynewtabeditor';
    if (url.includes('settings.html')) return 'edamame://settings';
    if (url.includes('error.html')) {
      try { return new URL(url).searchParams.get('url') || ''; } catch { return ''; }
    }
  }
  return url === 'about:blank' && tab.sleepUrl ? tab.sleepUrl : url;
}

const tabTitle = t => { try { return t.sleeping ? (t.sleepTitle || 'sleeping tab') : (t.view.webContents.getTitle() || 'new tab'); } catch { return t.sleepTitle || 'tab needs to reload'; } };
const addressBarUrl = t => { const u = t ? (t.pendingUrl || realUrl(t)) : ''; return u === 'edamame://newtab' || (t && isLocal(t, 'newtab.html')) ? '' : u; };

function showBookmarksBar() {
  const m = S().bookmarksBar;
  if (m === 'always') return true;
  if (m === 'never') return false;
  const t = activeTab();
  return !!t && isLocal(t, 'newtab.html');
}

function macHeaderSpacerHeight() {
  return process.platform === 'darwin' && !(S().trafficLightsInTabs && S().tabsPosition === 'top') ? 28 : 0;
}

function updateMacTrafficLightPosition() {
  if (process.platform !== 'darwin' || !isWindowAlive() || typeof win.setWindowButtonPosition !== 'function') return;
  const inTabs = !!S().trafficLightsInTabs && S().tabsPosition === 'top';
  try { win.setWindowButtonPosition({ x: 12, y: inTabs ? 12 : 7 }); }
  catch (error) { console.warn('Could not position macOS traffic lights:', error.message); }
}

function visibleIds() {
  if (split && split.includes(activeId) && split.every(id => tabs.some(t => t.id === id))) return split;
  return [activeId];
}

function isWindowAlive() {
  try { return !!win && !win.isDestroyed(); } catch { return false; }
}

function isWebContentsAlive(webContents) {
  try { return !!webContents && !webContents.isDestroyed(); } catch { return false; }
}

function layout() {
  // A queued WebContents event can arrive after the native window has closed.
  // Keep the stale BaseWindow reference from being used during shutdown.
  if (!isWindowAlive() || !isWebContentsAlive(ui && ui.webContents)) return;
  const hasSide = isWebContentsAlive(side && side.webContents);
  const { width: w, height: h } = win.getContentBounds();
  const s = S();
  const vertical = s.tabsPosition !== 'top';
  // Native macOS window fullscreen (green traffic-light button) keeps browser chrome visible.
  // Only a website's own fullscreen request hides Edamame's tabs and toolbars.
  const chromeHidden = pageFullscreenTabId === activeId;
  const uiH = chromeHidden ? 0 : macHeaderSpacerHeight() + BAR + (vertical ? 0 : STRIP) + (showBookmarksBar() ? BM : 0);
  const menuExtra = tabMenuExpanded ? Math.min(440, Math.max(0, h - uiH)) : 0;
  ui.setBounds({ x: 0, y: 0, width: w, height: chromeHidden ? 0 : uiH + menuExtra });
  ui.setVisible(!chromeHidden);
  if (hasSide) side.setVisible(vertical && !chromeHidden);
  const x0 = !chromeHidden && vertical && s.tabsPosition === 'left' ? SIDE : 0;
  const cw = w - (!chromeHidden && vertical ? SIDE : 0);
  const ch = Math.max(0, h - uiH);
  if (vertical && !chromeHidden && hasSide) side.setBounds({ x: s.tabsPosition === 'left' ? 0 : w - SIDE, y: uiH, width: SIDE, height: ch });
  const vis = visibleIds();
  for (const t of tabs) {
    const i = vis.indexOf(t.id);
    t.view.setVisible(i >= 0);
    if (i < 0) continue;
    const half = Math.floor(cw / vis.length);
    const x = x0 + i * half + (i ? 1 : 0);
    const width = (i === vis.length - 1 ? cw - half * i : half) - (i ? 1 : 0);
    t.view.setBounds({ x, y: uiH, width, height: ch });
  }
}

function setTabMenuExpanded(open) {
  tabMenuExpanded = !!open;
  if (!win || !ui) return;
  if (tabMenuExpanded) {
    hideSuggestions(); hideMenu(); hideFind();
    try {
      win.contentView.removeChildView(ui);
      win.contentView.addChildView(ui);
    } catch (e) { console.warn('could not raise tab menu', e.message); }
  }
  layout();
}

function push() {
  // WebContents events may already be queued when the app window is closing.
  if (!isWindowAlive() || !isWebContentsAlive(ui && ui.webContents)) return;
  layout();
  const s = S();
  const liveTabs = tabs.filter(x => isWebContentsAlive(x && x.view && x.view.webContents));
  const t = liveTabs.find(x => x.id === activeId) || null;
  const wc = t ? t.view.webContents : null;
  const url = t ? realUrl(t) : '';
  const state = {
    tabs: liveTabs.map(x => ({
      id: x.id, title: tabTitle(x), active: x.id === activeId, split: !!split && split.includes(x.id),
      loading: !x.sleeping && !x.error && !x.crashed && !x.view.webContents.isLoading(), error: !!x.error, crashed: !!x.crashed, crashReason: x.crashReason || '', sleeping: !!x.sleeping,
      favicon: x.favicon || '', group: x.group || '', incognito: !!x.incognito
    })),
    url: t ? addressBarUrl(t) : '',
    loading: !!wc && wc.isLoading(),
    error: !!t && !!t.error,
    incognito: !!t && !!t.incognito,
    toolbarButtons: Array.isArray(s.toolbarButtons) ? s.toolbarButtons.filter(x => ['downloads', 'incognito'].includes(x)) : ['downloads'],
    splitViewButton: s.splitViewButton || 'hidden',
    menuButtonPlacement: s.menuButtonPlacement || 'toolbar',
    showFavicons: !!s.showFavicons,
    reiTheme: !!s.reiTheme,
    reduceMotion: !!s.reduceMotion,
    canBack: !!wc && wc.navigationHistory.canGoBack(),
    canForward: !!wc && wc.navigationHistory.canGoForward(),
    starred: !!url && readBookmarks().some(b => b.url === url),
    split: !!split,
    homeButton: !!s.homeButton,
    zoom: t ? Math.round(tabZoom(t) * 100) : 100,
    downloading: downloads.some(d => d.state === 'progressing'),
    tabsPosition: s.tabsPosition,
    trafficLightsInTabs: process.platform === 'darwin' && !!s.trafficLightsInTabs && s.tabsPosition === 'top',
    macHeaderSpacer: process.platform === 'darwin' && macHeaderSpacerHeight() > 0,
    showBookmarks: showBookmarksBar(),
    bookmarks: readBookmarks().slice(0, 60)
  };
  if (!isWindowAlive() || !isWebContentsAlive(ui && ui.webContents)) return;
  ui.webContents.send('state', state);
  if (isWebContentsAlive(side && side.webContents)) side.webContents.send('state', state);
  saveSessionSoon();
}

function wake(tab) {
  if (!tab || !tab.sleeping) return;
  tab.sleeping = false;
  tab.view.webContents.loadURL(tab.sleepUrl).catch(() => {});
}

function select(id) {
  if (!tabs.some(t => t.id === id)) return;
  if (pageFullscreenTabId !== null && pageFullscreenTabId !== id) {
    const previous = tabs.find(t => t.id === pageFullscreenTabId);
    pageFullscreenTabId = null;
    if (previous && !previous.view.webContents.isDestroyed()) previous.view.webContents.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen()').catch(() => {});
  }
  if (tabMenuExpanded) setTabMenuExpanded(false);
  hideSuggestions();
  hideFind();
  activeId = id;
  if (split && !split.includes(id)) split = null;
  mru = [id, ...mru.filter(x => x !== id)];
  for (const vid of visibleIds()) {
    const t = tabs.find(x => x.id === vid);
    if (t) { t.lastActive = Date.now(); wake(t); }
  }
  push();
  const t = activeTab();
  if (t) t.view.webContents.focus();
}

function createTab(url, incognito = false) {
  if (incognito && !privateSession) {
    privateSession = session.fromPartition('edamame-incognito-' + (++privateSessionSerial), { cache: false });
    privacy.setupSession(privateSession, S, () => win);
    privacy.applySpell(privateSession, S());
    captureCertificates(privateSession);
    setupDownloadsFor(privateSession);
    privateSession.setUserAgent(session.defaultSession.getUserAgent());
    privacy.applyProxy(privateSession, S()).catch(() => {});
  }
  const tabSession = incognito ? privateSession : session.defaultSession;
  const view = new WebContentsView({ webPreferences: { session: tabSession, sandbox: true, contextIsolation: true, backgroundThrottling: true, preload: here('tab-preload.js'), defaultFontSize: Number(S().fontSize) || 16 } });
  const tab = { id: nextId++, view, lastActive: Date.now(), sleeping: false, incognito, favicon: '', group: '' };
  tabs.push(tab);
  win.contentView.addChildView(view);
  const wc = view.webContents;
  privacy.applyWebrtc(wc, S());

  wc.on('enter-html-full-screen', () => {
    pageFullscreenTabId = tab.id;
    if (split && split.includes(tab.id)) split = null;
    hideSuggestions(); hideMenu(); hideFind();
    if (tabMenuExpanded) setTabMenuExpanded(false);
    layout();
  });
  wc.on('leave-html-full-screen', () => {
    if (pageFullscreenTabId === tab.id) pageFullscreenTabId = null;
    layout();
  });

  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (S().popups === 'block' && disposition === 'new-window') return { action: 'deny' };
    createTab(url, !!tab.incognito);
    return { action: 'deny' };
  });
  wc.on('found-in-page', (_e, r) => {
    if (findShown && tab.id === activeId && !findView.webContents.isDestroyed()) findView.webContents.send('result', { active: r.activeMatchOrdinal, total: r.matches });
  });
  wc.on('dom-ready', () => applyZoom(tab));
  // ctrl and + / - / 0 zoom the page
  wc.on('before-input-event', (event, input) => {
    if (shortcutCaptureActive) return;
    if (input.type !== 'keyDown' || input.alt) return;
    if (!(process.platform === 'darwin' ? input.meta : input.control)) return;
    if (input.key === '=' || input.key === '+') zoomBy(tab, 1);
    else if (input.key === '-' || input.key === '_') zoomBy(tab, -1);
    else if (input.key === '0') zoomReset(tab);
    else return;
    event.preventDefault();
  });
  wc.on('context-menu', (_e, p) => contextMenu(wc, p));
  for (const ev of ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) wc.on(ev, push);
  wc.on('did-start-navigation', (_e, url, _inPlace, isMain) => {
    if (isMain) {
      // Keep the failed-navigation state while the local error document loads.
      // A real subsequent navigation clears it as soon as that navigation starts.
      const isErrorDocument = url.startsWith('file:') && url.includes('error.html');
      if (!isErrorDocument) { tab.error = false; tab.crashed = false; tab.crashReason = ''; }
      if (!url.startsWith('file:')) tab.pendingUrl = url;
      push();
    }
  });
  wc.on('did-navigate', (_e, url) => {
    tab.pendingUrl = '';
    if (!tab.incognito) addVisit(url, wc.getTitle(), tab.favicon);
    push();
  });
  wc.on('page-favicon-updated', (_e, urls) => {
    const icon = Array.isArray(urls) ? urls.find(u => /^(https?:\/\/|data:image\/)/i.test(u)) : '';
    if (icon) {
      tab.favicon = icon;
      if (!tab.incognito && /^https?:/i.test(wc.getURL())) {
        const entry = loadVisits()[wc.getURL().split('#')[0]];
        if (entry) { entry.favicon = icon; saveVisitsSoon(); }
        const bms = readBookmarks();
        const bm = bms.find(b => b.url === wc.getURL());
        if (bm) { bm.favicon = icon; writeBookmarks(bms); }
      }
      push();
    }
  });
  wc.on('page-title-updated', (_e, title) => { if (!tab.incognito) setVisitTitle(wc.getURL(), title); });
  wc.on('render-process-gone', (_event, details = {}) => {
    tab.crashed = true;
    tab.crashUrl = tab.pendingUrl || realUrl(tab) || 'edamame://newtab';
    tab.crashReason = String(details.reason || 'unknown');
    tab.crashExitCode = Number(details.exitCode || 0);
    tab.error = true;
    recordDiagnostic('renderer-gone', { tabId: tab.id, url: tab.crashUrl, reason: tab.crashReason, exitCode: tab.crashExitCode });
    push();
  });
  wc.on('unresponsive', () => {
    recordDiagnostic('renderer-unresponsive', { tabId: tab.id, url: tab.pendingUrl || realUrl(tab) || '' });
  });
  wc.on('responsive', () => {
    recordDiagnostic('renderer-responsive', { tabId: tab.id });
  });
  wc.on('did-fail-load', (_e, code, desc, failedUrl, isMain) => {
    if (!isMain || code === -3 || failedUrl.startsWith('file:')) return;
    const original = privacy.upgraded.get(failedUrl);
    if (original) { privacy.upgraded.delete(failedUrl); wc.loadURL(original).catch(() => {}); return; }
    tab.error = true;
    showError(tab, desc, failedUrl);
  });

  select(tab.id);
  load(tab, url || 'edamame://newtab');
  return tab;
}

function closeTab(id) {
  const i = tabs.findIndex(t => t.id === id);
  if (i < 0) return;
  const [tab] = tabs.splice(i, 1);
  if (pageFullscreenTabId === id) pageFullscreenTabId = null;
  mru = mru.filter(x => x !== id);
  if (split && split.includes(id)) split = null;
  win.contentView.removeChildView(tab.view);
  tab.view.webContents.close();
  if (tab.incognito && !tabs.some(t => t.incognito) && privateSession) {
    const endedSession = privateSession;
    privateSession = null;
    Promise.all([endedSession.clearStorageData(), endedSession.clearCache()]).catch(() => {});
  }
  if (!tabs.length) {
    if (isLocal(tab, 'newtab.html')) { app.quit(); return; }
    createTab('edamame://newtab');
    return;
  }
  if (activeId === id) select(mru[0] || tabs[Math.min(i, tabs.length - 1)].id);
  else push();
}

// an error page reloads the address that failed, not the error page itself
function reloadTab(tab) {
  if (!tab) return;
  if (tab.crashed) {
    const recoveryUrl = tab.crashUrl || tab.pendingUrl || realUrl(tab) || 'edamame://newtab';
    tab.crashed = false;
    tab.error = false;
    load(tab, recoveryUrl);
    return;
  }
  if (tab.error && realUrl(tab)) { tab.error = false; load(tab, realUrl(tab)); }
  else if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
}

function cycle(direction) {
  if (tabs.length < 2) return;
  if (S().mruCycling) {
    const order = mru.filter(id => tabs.some(t => t.id === id));
    select(direction > 0 ? order[1] : order[order.length - 1]);
  } else {
    const i = tabs.findIndex(t => t.id === activeId);
    select(tabs[(i + direction + tabs.length) % tabs.length].id);
  }
}

function toggleBookmark() {
  const t = activeTab(); if (!t || t.incognito) return;
  const url = realUrl(t); if (!url || url.startsWith('edamame://')) return;
  let list = readBookmarks();
  list = list.some(b => b.url === url) ? list.filter(b => b.url !== url) : list.concat({ title: tabTitle(t), url, favicon: t.favicon || '', group: '' });
  writeBookmarks(list);
  push();
}

// the settings menu: opens from the settings button, left or right click
let menuView = null;
let menuShown = false;
let menuHiddenAt = 0;
const MENU_W = 310;
const formatHint = acc => acc ? String(acc).replace(/CmdOrCtrl/g, process.platform === 'darwin' ? 'cmd' : 'ctrl').toLowerCase() : '';

function showCertificateDetails() {
  const t = activeTab();
  const url = t ? realUrl(t) : '';
  if (!S().showCertificateDetails) {
    dialog.showMessageBox(win, {
      type: 'warning',
      message: 'certificate details are hidden',
      detail: 'Turn on “show site certificate details” in privacy and security settings to inspect the certificate information recorded by Chromium.'
    });
    return;
  }
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch {}
  if (!host || !/^https:/i.test(url)) {
    dialog.showMessageBox(win, { type: 'warning', message: 'this page is not using HTTPS', detail: 'There is no HTTPS site certificate to show for this address.' });
    return;
  }
  const c = certificates.get(host);
  if (!c) {
    dialog.showMessageBox(win, { type: 'warning', message: 'certificate details are not available yet', detail: 'Chromium handles certificate validation. Reload the page and try again.' });
    return;
  }
  const date = n => n ? new Date(n > 1e12 ? n : n * 1000).toLocaleString() : 'not provided';
  const verified = c.errorCode === 0;
  dialog.showMessageBox(win, {
    type: verified ? 'info' : 'warning',
    message: verified ? 'HTTPS certificate details' : 'certificate verification warning',
    detail: [
      'host: ' + c.hostname,
      'subject: ' + (c.subject || 'not provided'),
      'issuer: ' + (c.issuer || 'not provided'),
      'serial: ' + (c.serialNumber || 'not provided'),
      'valid from: ' + date(c.validStart),
      'expires: ' + date(c.validExpiry),
      'fingerprint: ' + (c.fingerprint || 'not provided'),
      'verification: ' + (c.verificationResult || (verified ? 'no reported error' : 'verification error'))
    ].join('\n')
  });
}

function menuState() {
  const t = activeTab();
  const url = t ? realUrl(t) : '';
  const sc = S().shortcuts;
  return {
    split: !!split,
    starred: !!url && readBookmarks().some(b => b.url === url),
    zoom: t ? Math.round(tabZoom(t) * 100) : 100,
    barOn: S().bookmarksBar === 'always',
    reiTheme: !!S().reiTheme,
    hints: {
      newtab: formatHint(sc.newTab), history: formatHint(sc.history), downloads: formatHint(sc.downloads),
      bookmark: formatHint(sc.bookmark), print: formatHint(sc.print), savePage: formatHint(sc.savePage),
      find: formatHint(sc.find), split: formatHint(sc.split), copyUrl: formatHint(sc.copyUrl),
      devtools: formatHint(sc.devtools), clearData: formatHint(sc.clearData), pageFullscreen: formatHint(sc.pageFullscreen)
    }
  };
}
function hideMenu() {
  if (!menuShown) return;
  menuShown = false;
  menuHiddenAt = Date.now();
  menuView.setVisible(false);
}
function showMenu(rect) {
  if (menuShown) { hideMenu(); return; }
  if (Date.now() - menuHiddenAt < 250) return; // the click that closed it
  hideSuggestions();
  const { width: w, height: h } = win.getContentBounds();
  const x = Math.max(8, Math.min(Math.round(rect.right) - MENU_W, w - MENU_W - 8));
  const y = Math.round(rect.bottom) + 6;
  menuView.setBounds({ x, y, width: MENU_W, height: Math.max(220, Math.min(600, h - y - 10)) });
  win.contentView.addChildView(menuView); // moves it to the top
  menuView.setVisible(true);
  menuShown = true;
  menuView.webContents.send('menu-state', menuState());
  menuView.webContents.focus();
}
function menuAct(id) {
  const t = activeTab();
  if (id === 'zoomIn' || id === 'zoomOut' || id === 'zoomReset') {
    if (id === 'zoomIn') zoomBy(t, 1); else if (id === 'zoomOut') zoomBy(t, -1); else zoomReset(t);
    menuView.webContents.send('menu-state', menuState()); // stays open so you can click again
    return;
  }
  hideMenu();
  const wc = t && t.view.webContents;
  const url = t ? realUrl(t) : '';
  switch (id) {
    case 'newtab': createTab(); break;
    case 'newPrivate': createTab('edamame://newtab', true); break;
    case 'history': openInTab('edamame://settings#history'); break;
    case 'downloads': openInTab('edamame://downloads'); break;
    case 'bookmark': toggleBookmark(); break;
    case 'barToggle': settings.set('bookmarksBar', S().bookmarksBar === 'always' ? 'never' : 'always'); break;
    case 'pageFullscreen': togglePageFullscreen(); break;
    case 'print': printPage(); break;
    case 'savePage': savePageAs(); break;
    case 'find': showFind(); break;
    case 'split': toggleSplit(); break;
    case 'copyUrl': if (url) clipboard.writeText(url); break;
    case 'devtools': if (wc) wc.toggleDevTools(); break;
    case 'certificate': showCertificateDetails(); break;
    case 'viewSource': if (/^https?:/i.test(url)) createTab('view-source:' + url); break;
    case 'clearData': openInTab('edamame://settings#privacy'); break;
    case 'exit': app.quit(); break;
    default: if (/^section:\w+$/.test(id)) openInTab('edamame://settings#' + id.slice(8));
  }
}

// ---------- print, save, full screen, find in page ----------
function printPage() { const t = activeTab(); if (t) t.view.webContents.print(); }
async function savePageAs() {
  const t = activeTab(); if (!t) return;
  const wc = t.view.webContents;
  const name = (tabTitle(t) || 'page').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'page';
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(S().downloadDir || app.getPath('downloads'), name + '.html'), filters: [{ name: 'web page', extensions: ['html'] }] });
  if (r.canceled || !r.filePath) return;
  try { await wc.savePage(r.filePath, 'HTMLComplete'); } catch (e) { dialog.showErrorBox('could not save the page', String(e.message || e)); }
}
function togglePageFullscreen() {
  const tab = activeTab();
  if (!tab) return;
  const wc = tab.view.webContents;
  wc.executeJavaScript(`(async () => {
    if (document.fullscreenElement) { await document.exitFullscreen(); return 'exited'; }
    if (!document.documentElement.requestFullscreen) return 'unsupported';
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    return 'entered';
  })()`, true).then(result => {
    if (result === 'unsupported') console.warn('This page does not support fullscreen mode.');
  }).catch(error => console.warn('Could not toggle page fullscreen:', error.message));
}

let findView = null;
let findShown = false;
function showFind() {
  const t = activeTab(); if (!t) return;
  hideMenu();
  hideSuggestions();
  const { width: w } = win.getContentBounds();
  const s = S();
  const vertical = s.tabsPosition !== 'top';
  const uiH = macHeaderSpacerHeight() + BAR + (vertical ? 0 : STRIP) + (showBookmarksBar() ? BM : 0);
  const right = vertical && s.tabsPosition === 'right' ? w - SIDE : w;
  findView.setBounds({ x: Math.max(8, right - 374), y: uiH + 8, width: 366, height: 48 });
  win.contentView.addChildView(findView); // moves it to the top
  findView.setVisible(true);
  findShown = true;
  findView.webContents.focus();
  findView.webContents.send('open');
}
function hideFind() {
  if (!findShown) return;
  findShown = false;
  findView.setVisible(false);
  const t = activeTab();
  if (t) { t.view.webContents.stopFindInPage('clearSelection'); t.view.webContents.focus(); }
}

function goHome() {
  const t = activeTab();
  if (t) load(t, normalize(S().homePage || ''));
}

function toggleSplit() {
  if (split) { split = null; push(); return; }
  const a = activeId;
  let partner;
  if (tabs.length > 1) {
    const i = tabs.findIndex(t => t.id === a);
    partner = tabs[(i + 1) % tabs.length].id;
  } else {
    const current = activeTab();
    partner = createTab('edamame://newtab', !!(current && current.incognito)).id;
  }
  split = [a, partner];
  select(a);
}

function splitTab(id) {
  const target = tabs.find(t => t.id === Number(id));
  if (!target) return;
  if (split && split.includes(target.id)) { split = null; select(target.id); push(); return; }
  let partner = activeId !== target.id && tabs.some(t => t.id === activeId) ? activeId : null;
  if (!partner && tabs.length > 1) partner = tabs.find(t => t.id !== target.id).id;
  if (!partner) partner = createTab('edamame://newtab', !!target.incognito).id;
  split = [target.id, partner];
  select(target.id);
}

function openInTab(url) {
  const existing = tabs.find(t => t.view.webContents.getURL().split('#')[0] === SETTINGS_URL);
  if (existing && url.startsWith('edamame://')) { select(existing.id); load(existing, url); return; }
  const t = createTab(url);
  return t;
}

// ---------- import ----------
async function runImport(mode) {
  let incoming = [];
  try {
    if (mode === 'browsers') {
      for (const f of importer.chromiumFiles()) incoming = incoming.concat(importer.fromChromium(f));
    } else {
      const r = await dialog.showOpenDialog(win, { filters: [{ name: 'bookmarks', extensions: ['html', 'htm'] }], properties: ['openFile'] });
      if (r.canceled) return { canceled: true };
      incoming = importer.fromHtml(r.filePaths[0]);
    }
  } catch (e) { return { error: String(e.message || e) }; }
  const { list, added } = importer.merge(readBookmarks(), incoming);
  writeBookmarks(list);
  push();
  return { added };
}

// ---------- menu ----------
function buildMenu() {
  const sc = S().shortcuts;
  const accelerator = value => shortcutCaptureActive ? undefined : value;
  const act = fn => () => { const t = activeTab(); if (t) fn(t.view.webContents, t); };
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'tab', submenu: [
      { label: 'new tab', accelerator: accelerator(sc.newTab), click: () => createTab() },
      { label: 'new private tab', click: () => createTab('edamame://newtab', true) },
      { label: 'close tab', accelerator: accelerator(sc.closeTab), click: () => closeTab(activeId) },
      { label: 'split view', accelerator: accelerator(sc.split), click: toggleSplit },
      { label: 'address bar', accelerator: accelerator(sc.address), click: () => ui.webContents.send('focus-address') },
      { label: 'next tab', accelerator: accelerator('Ctrl+Tab'), click: () => cycle(1) },
      { label: 'previous tab', accelerator: accelerator('Ctrl+Shift+Tab'), click: () => cycle(-1) }
    ] },
    { label: 'page', submenu: [
      { label: 'reload', accelerator: accelerator(sc.reload), click: act((wc, t) => reloadTab(t)) },
      { label: 'back', accelerator: accelerator('Alt+Left'), click: act(wc => wc.navigationHistory.goBack()) },
      { label: 'forward', accelerator: accelerator('Alt+Right'), click: act(wc => wc.navigationHistory.goForward()) },
      ...(S().copyUrlShortcut ? [{ label: 'copy page address', accelerator: accelerator(sc.copyUrl), click: act((wc, t) => clipboard.writeText(realUrl(t))) }] : []),
      { label: 'home', accelerator: accelerator(sc.home), click: goHome },
      { label: 'bookmark this page', accelerator: accelerator(sc.bookmark), click: toggleBookmark },
      { label: 'downloads', accelerator: accelerator(sc.downloads), click: () => openInTab('edamame://downloads') },
      { label: 'history', accelerator: accelerator(sc.history), click: () => openInTab('edamame://settings#history') },
      { label: 'find in page', accelerator: accelerator(sc.find), click: showFind },
      { label: 'print', accelerator: accelerator(sc.print), click: printPage },
      { label: 'save page as', accelerator: accelerator(sc.savePage), click: savePageAs },
      { label: 'page full screen', accelerator: accelerator(sc.pageFullscreen), click: togglePageFullscreen },
      { label: 'site certificate details', click: showCertificateDetails },
      { label: 'clear browsing data', accelerator: accelerator(sc.clearData), click: () => openInTab('edamame://settings#privacy') },
      { label: 'settings', accelerator: accelerator(sc.settings), click: () => openInTab('edamame://settings') },
      { label: 'developer tools', accelerator: accelerator(sc.devtools), click: act(wc => wc.toggleDevTools()) }
    ] },
    { role: 'editMenu' }
  ];
  try { Menu.setApplicationMenu(Menu.buildFromTemplate(template)); }
  catch (e) { console.error('bad shortcut, keeping the old menu:', e.message); }
}

// ---------- ipc ----------
function fromUi(e) { return e.sender === ui.webContents || e.sender === side.webContents; }
function onUi(channel, fn) { ipcMain.on('ui:' + channel, (e, ...a) => { if (fromUi(e)) fn(...a); }); }

function onSettings(name, fn) {
  ipcMain.handle('settings:' + name, async (e, ...args) => {
    const url = (e.senderFrame && e.senderFrame.url || '').split('#')[0].split('?')[0];
    if (url !== SETTINGS_URL) throw new Error('not allowed');
    try { return await fn(...args); } catch (err) { return { error: String(err.message || err) }; }
  });
}

function setupIpc() {
  onUi('newtab', () => createTab());
  onUi('close', id => closeTab(id));
  onUi('select', id => select(id));
  onUi('go', text => { hideSuggestions(); maybeZunda(text); const t = activeTab(); if (t) load(t, normalize(String(text))); });
  onUi('suggest', onSuggest);
  onUi('suggest-move', moveSuggestion);
  onUi('suggest-close', hideSuggestions);
  ipcMain.on('popup:pick', (e, index) => {
    if (e.sender !== popup.webContents) return;
    const it = sugg.items[index];
    hideSuggestions();
    const t = activeTab();
    if (it && t) { maybeZunda(it.fill); load(t, normalize(it.fill)); }
  });
  onUi('back', () => { const t = activeTab(); if (t) t.view.webContents.navigationHistory.goBack(); });
  onUi('forward', () => { const t = activeTab(); if (t) t.view.webContents.navigationHistory.goForward(); });
  onUi('reload', () => { const t = activeTab(); if (!t) return; const wc = t.view.webContents; if (wc.isLoading()) wc.stop(); else reloadTab(t); });
  onUi('split', toggleSplit);
  onUi('split-tab', id => splitTab(id));
  onUi('home', goHome);
  onUi('settings', () => openInTab('edamame://settings'));
  onUi('bookmark', toggleBookmark);
  onUi('bookmark-delete', url => {
    const list = readBookmarks().filter(b => b.url !== String(url));
    writeBookmarks(list);
    push();
  });
  onUi('bookmark-rename', (url, title) => {
    const list = readBookmarks();
    const b = list.find(x => x.url === String(url));
    if (!b) return;
    b.title = String(title || '').trim().slice(0, 120) || b.url;
    writeBookmarks(list);
    push();
  });
  onUi('bookmark-group', (url, group) => {
    const list = readBookmarks();
    const b = list.find(x => x.url === String(url));
    if (!b) return;
    b.group = String(group || '').trim().slice(0, 32);
    writeBookmarks(list);
    push();
  });
  onUi('bookmark-group-rename', (oldName, newName) => {
    const from = String(oldName || '').trim().slice(0, 32);
    const to = String(newName || '').trim().slice(0, 32);
    if (!from || !to) return;
    const list = readBookmarks();
    list.forEach(b => { if (b.group === from) b.group = to; });
    writeBookmarks(list);
    push();
  });
  onUi('bookmark-create-group', group => {
    const name = String(group || '').trim().slice(0, 32);
    const t = activeTab();
    if (!name || !t || t.incognito) return;
    const url = realUrl(t);
    if (!/^https?:\/\//i.test(url)) return;
    const list = readBookmarks();
    const existing = list.find(b => b.url === url);
    if (existing) existing.group = name;
    else list.push({ title: tabTitle(t), url, favicon: t.favicon || '', group: name });
    writeBookmarks(list);
    push();
  });
  onUi('bookmark-reorder', urls => {
    if (!Array.isArray(urls)) return;
    const list = readBookmarks();
    const byUrl = new Map(list.map(b => [b.url, b]));
    const ordered = urls.filter(u => typeof u === 'string' && byUrl.has(u)).map(u => byUrl.get(u));
    const seen = new Set(ordered.map(b => b.url));
    writeBookmarks(ordered.concat(list.filter(b => !seen.has(b.url))));
    push();
  });
  onUi('tab-group', (id, group) => {
    const t = tabs.find(x => x.id === Number(id));
    if (!t) return;
    t.group = String(group || '').trim().slice(0, 32);
    push();
  });
  onUi('tab-group-rename', (oldName, newName) => {
    const from = String(oldName || '').trim().slice(0, 32);
    const to = String(newName || '').trim().slice(0, 32);
    if (!from || !to) return;
    tabs.forEach(t => { if (t.group === from) t.group = to; });
    push();
  });
  onUi('tab-reorder', ids => {
    if (!Array.isArray(ids) || ids.length !== tabs.length) return;
    const ordered = ids.map(Number).map(id => tabs.find(t => t.id === id));
    if (ordered.some(t => !t)) return;
    tabs = ordered;
    push();
  });
  onUi('certificate', showCertificateDetails);
  onUi('menu', rect => { if (rect && typeof rect.right === 'number' && typeof rect.bottom === 'number') showMenu(rect); });
  ipcMain.on('menu:act', (e, id) => { if (e.sender === menuView.webContents) menuAct(String(id)); });
  ipcMain.on('find:query', (e, text, forward, next) => {
    if (e.sender !== findView.webContents) return;
    const t = activeTab(); if (!t) return;
    const wc = t.view.webContents;
    if (!text) { wc.stopFindInPage('clearSelection'); findView.webContents.send('result', { active: 0, total: 0 }); return; }
    wc.findInPage(String(text), { forward: !!forward, findNext: !!next });
  });
  ipcMain.on('find:close', e => { if (e.sender === findView.webContents) hideFind(); });
  ipcMain.on('tab:zoom', (e, dir) => { const t = tabs.find(x => x.view.webContents === e.sender); if (t) zoomBy(t, dir > 0 ? 1 : -1); });

  ipcMain.on('ntp:action', (e, action) => {
    const tab = tabs.find(t => t.view.webContents === e.sender);
    const frameUrl = String(e.senderFrame && e.senderFrame.url || '');
    if (!tab || !frameUrl.startsWith('file:') || !frameUrl.includes('newtab.html') || !action || typeof action !== 'object') return;
    const list = readBookmarks();
    if (action.type === 'remove' && typeof action.url === 'string') {
      writeBookmarks(list.filter(b => b.url !== action.url));
    } else if (action.type === 'rename' && typeof action.url === 'string') {
      const b = list.find(x => x.url === action.url);
      if (b) b.title = String(action.title || '').trim().slice(0, 120) || b.url;
      writeBookmarks(list);
    } else if (action.type === 'group' && typeof action.url === 'string') {
      const b = list.find(x => x.url === action.url);
      if (b) b.group = String(action.group || '').trim().slice(0, 32);
      writeBookmarks(list);
    } else if (action.type === 'group-rename') {
      const from = String(action.oldGroup || '').trim().slice(0, 32);
      const to = String(action.group || '').trim().slice(0, 32);
      if (from && to) list.forEach(b => { if (b.group === from) b.group = to; });
      writeBookmarks(list);
    } else if (action.type === 'reorder' && Array.isArray(action.urls)) {
      const byUrl = new Map(list.map(b => [b.url, b]));
      const ordered = action.urls.filter(u => typeof u === 'string' && byUrl.has(u)).map(u => byUrl.get(u));
      const seen = new Set(ordered.map(b => b.url));
      writeBookmarks(ordered.concat(list.filter(b => !seen.has(b.url))));
    }
    e.sender.send('ntp:update', readBookmarks());
    push();
  });

  ipcMain.on('tab:flags', e => { e.returnValue = { fingerprint: S().fingerprint, seed: SEED }; });

  onSettings('get', () => S());
  onSettings('set', (key, value) => settings.set(key, value));
  onSettings('openNewTabEditor', () => { openInTab('edamame://easynewtabeditor'); return { ok: true }; });
  onSettings('engines', () => search.list(S()));
  onSettings('addEngine', (name, url) => {
    if (!search.validEngine(name, url)) return { error: 'give a name and an address that has %s in it.' };
    const list = S().customEngines.filter(e => e.name !== name.trim()).concat({ name: name.trim(), url: url.trim() });
    settings.set('customEngines', list);
    return { ok: true };
  });
  onSettings('removeEngine', name => {
    settings.set('customEngines', S().customEngines.filter(e => e.name !== name));
    if (S().searchEngine === 'custom:' + name) settings.set('searchEngine', 'duckduckgo');
    return { ok: true };
  });
  onSettings('clearData', async kind => {
    const ses = session.defaultSession;
    if (kind === 'cache') await ses.clearCache();
    else if (kind === 'visits') clearVisits();
    else await ses.clearStorageData();
    return { ok: true };
  });
  onSettings('setDefault', () => { app.setAsDefaultProtocolClient('http'); app.setAsDefaultProtocolClient('https'); return { ok: true }; });
  onSettings('isDefault', () => app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https'));
  onSettings('importBookmarks', mode => runImport(mode));
  onSettings('listImportProfiles', () => importer.chromiumProfiles().map(({ id, browser, profile, folder, label }) => ({ id, browser, profile, folder, label })));
  onSettings('importSelectedProfiles', ids => {
    const result = importer.fromSelectedProfiles(ids);
    const merged = importer.merge(readBookmarks(), result.bookmarks);
    writeBookmarks(merged.list);
    push();
    return { added: merged.added, profilesRead: result.profiles.length, errors: result.errors };
  });
  onSettings('bookmarkCount', () => readBookmarks().length);
  onSettings('bookmarksList', () => readBookmarks());
  onSettings('bookmarkRemove', url => { writeBookmarks(readBookmarks().filter(b => b.url !== url)); push(); return { ok: true }; });
  onSettings('historyList', () => Object.values(loadVisits()).sort((a, b) => b.last - a.last).slice(0, 300).map(e => ({ title: e.title, url: e.url, last: e.last })));
  onSettings('historyRemove', url => { delete loadVisits()[String(url)]; saveVisitsSoon(); return { ok: true }; });
  onSettings('historyClear', () => { clearVisits(); return { ok: true }; });
  onSettings('downloadsList', () => downloads.map(d => ({ id: d.id, name: d.name, state: d.state, received: d.received, total: d.total, exists: !!d.path && fs.existsSync(d.path) })));
  onSettings('downloadOpen', async id => { const d = downloads.find(x => x.id === id); if (d && d.path) await shell.openPath(d.path); return { ok: true }; });
  onSettings('downloadShow', id => { const d = downloads.find(x => x.id === id); if (d && d.path) shell.showItemInFolder(d.path); return { ok: true }; });
  onSettings('downloadsClear', () => { downloads.length = 0; return { ok: true }; });
  onSettings('chooseDownloadDir', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return { canceled: true };
    settings.set('downloadDir', r.filePaths[0]);
    return { path: r.filePaths[0] };
  });
  onSettings('chooseNewTabBackground', async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], properties: ['openFile'] });
    if (r.canceled) return { canceled: true };
    settings.set('newTabBackground', r.filePaths[0]);
    return { path: r.filePaths[0] };
  });
  onSettings('shortcutCapture', enabled => {
    shortcutCaptureActive = !!enabled;
    buildMenu();
    return { ok: true };
  });
  onSettings('resetShortcuts', () => settings.set('shortcuts', { ...settings.defaults.shortcuts }));
  const isNewTabEditor = e => {
    const frame = String(e.senderFrame && e.senderFrame.url || '');
    return frame.startsWith('file:') && frame.includes('easy-newtab-editor.html');
  };
  ipcMain.handle('ntp-editor:get', e => {
    if (!isNewTabEditor(e)) throw new Error('not allowed');
    return {
      layout: Array.isArray(S().newTabLayout) ? S().newTabLayout : [],
      html: String(S().newTabHtml || ''),
      mode: S().newTabUseCustomHtml ? 'html' : 'visual',
      bookmarks: readBookmarks(),
      showFavicons: !!S().showFavicons,
      reiTheme: !!S().reiTheme
    };
  });
  ipcMain.handle('ntp-editor:save', (e, payload) => {
    if (!isNewTabEditor(e)) throw new Error('not allowed');
    if (!payload || typeof payload !== 'object') throw new Error('invalid editor data');
    const mode = payload.mode === 'html' ? 'html' : 'visual';
    const html = String(payload.html || '').slice(0, 1024 * 1024);
    const rawLayout = Array.isArray(payload.layout) ? payload.layout.slice(0, 80) : [];
    const layout = rawLayout.map((b, i) => {
      const type = ['text', 'time', 'bookmarks', 'image', 'sticker', 'spacer'].includes(b && b.type) ? b.type : 'text';
      return {
        id: String(b && b.id || `block-${i}`).slice(0, 80), type,
        text: String(b && b.text || '').slice(0, 4000),
        src: String(b && b.src || '').slice(0, 4096),
        layout: ['wrap', 'grid', 'list'].includes(b && b.layout) ? b.layout : 'wrap',
        columns: Math.max(1, Math.min(8, Number(b && b.columns) || 3)),
        gap: Math.max(0, Math.min(48, Number(b && b.gap) || 12)),
        height: Math.max(8, Math.min(800, Number(b && b.height) || 32)),
        size: Math.max(10, Math.min(120, Number(b && b.size) || 18)),
        maxWidth: Math.max(120, Math.min(1600, Number(b && b.maxWidth) || 760)),
        align: ['left', 'center', 'right'].includes(b && b.align) ? b.align : 'left',
        format: b && b.format === '24' ? '24' : '12',
        fit: b && b.fit === 'contain' ? 'contain' : 'cover',
        showFavicons: b && b.showFavicons !== false,
        showNames: b && b.showNames !== false,
        showGroups: b && b.showGroups !== false,
        width: ['auto', 'wide', 'full'].includes(b && b.width) ? b.width : 'auto'
      };
    });
    settings.set('newTabUseCustomHtml', mode === 'html');
    settings.set('newTabHtml', html);
    settings.set('newTabLayout', layout);
    return { ok: true };
  });
  ipcMain.handle('ntp-editor:chooseImage', async e => {
    if (!isNewTabEditor(e)) throw new Error('not allowed');
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }], properties: ['openFile'] });
    if (r.canceled) return { canceled: true };
    return { path: r.filePaths[0], url: pathToFileURL(r.filePaths[0]).href };
  });
  ipcMain.on('ntp-editor:open-newtab', e => {
    if (!isNewTabEditor({ senderFrame: e.senderFrame })) return;
    openInTab('edamame://newtab');
  });
  onSettings('spellLanguages', () => session.defaultSession.availableSpellCheckerLanguages || ['en-US']);
  onSettings('aboutInfo', () => ({ version: app.getVersion(), chrome: process.versions.chrome, electron: process.versions.electron, node: process.versions.node, data: app.getPath('userData') }));
  onSettings('performanceInfo', () => {
    const metrics = app.getAppMetrics();
    const workingSet = metrics.reduce((sum, item) => sum + Number(item.memory?.workingSetSize || 0), 0);
    return { processCount: metrics.length, workingSetMB: Math.round(workingSet / 1024), tabs: tabs.length, sleepingTabs: tabs.filter(t => t.sleeping).length };
  });
  onSettings('diagnosticsInfo', () => {
    try {
      const lines = fs.readFileSync(diagnosticsFile(), 'utf8').trim().split('\n').filter(Boolean);
      const latest = lines.slice(-12).map(line => { try { return JSON.parse(line); } catch { return { type: 'unparsed-log-entry', time: '' }; } });
      return { count: lines.length, latest, path: diagnosticsFile() };
    } catch { return { count: 0, latest: [], path: diagnosticsFile() }; }
  });
  onSettings('openDiagnosticsFolder', () => { shell.showItemInFolder(diagnosticsFile()); return { ok: true }; });
  onSettings('resetSettings', () => settings.reset());
  onSettings('relaunch', () => { app.relaunch(); app.exit(0); });
}

// ---------- settings changes ----------
function applySettings(key) {
  const s = S();
  if (['trafficLightsInTabs', 'tabsPosition', 'reset'].includes(key)) updateMacTrafficLightPosition();
  if (key === 'theme') privacy.applyTheme(s);
  if (key === 'reiTheme' || key === 'reset') {
    const enabled = !!s.reiTheme;
    for (const t of tabs) {
      if (isLocal(t, 'newtab.html')) t.view.webContents.executeJavaScript(`document.body.classList.toggle('rei', ${enabled});`).catch(() => {});
      else if (isLocal(t, 'settings.html')) t.view.webContents.executeJavaScript(`document.documentElement.classList.toggle('rei', ${enabled});`).catch(() => {});
    }
  }
  if (key.startsWith('proxy')) privacy.applyProxy(session.defaultSession, s);
  if (key.startsWith('secureDns')) privacy.applyDns(s);
  if (key === 'reset') {
    privacy.applyTheme(s); privacy.applyProxy(session.defaultSession, s); privacy.applyDns(s);
    privacy.applySpell(session.defaultSession, s); tabs.forEach(t => { privacy.applyWebrtc(t.view.webContents, s); applyZoom(t); }); buildMenu();
  }
  if (key === 'pageZoom') tabs.forEach(t => { t.zoom = undefined; applyZoom(t); });
  if (key === 'reduceMotion' || key === 'reset') {
    const enabled = !!s.reduceMotion;
    if (ui && !ui.webContents.isDestroyed()) ui.webContents.executeJavaScript(`document.body.classList.toggle('reduce-motion', ${enabled});`).catch(() => {});
    if (side && !side.webContents.isDestroyed()) side.webContents.executeJavaScript(`document.body.classList.toggle('reduce-motion', ${enabled});`).catch(() => {});
    for (const t of tabs) if (isLocal(t, 'newtab.html') || isLocal(t, 'settings.html') || isLocal(t, 'easy-newtab-editor.html')) {
      t.view.webContents.executeJavaScript(`document.documentElement.classList.toggle('reduce-motion', ${enabled}); document.body.classList.toggle('reduce-motion', ${enabled});`).catch(() => {});
    }
  }
  if (key === 'spellcheck' || key === 'spellLanguage') privacy.applySpell(session.defaultSession, s);
  if (key === 'webrtcProtect') tabs.forEach(t => privacy.applyWebrtc(t.view.webContents, s));
  if (key.startsWith('shortcuts') || key === 'copyUrlShortcut') buildMenu();
  if (key === 'theme' || key === 'reset') {
    for (const t of tabs) if (isLocal(t, 'settings.html')) t.view.webContents.executeJavaScript(`document.documentElement.classList.toggle('rei', ${!!s.reiTheme});`).catch(() => {});
  }
  if ((key === 'reiTheme' || key === 'reset') && menuShown && menuView && !menuView.webContents.isDestroyed()) {
    menuView.webContents.send('menu-state', menuState());
  }
  if (['newTabBackground', 'newTabShowTitle', 'newTabShowBookmarks', 'newTabShowTime', 'newTabShowLilZunda', 'newTabUseCustomHtml', 'newTabHtml', 'newTabLayout', 'showFavicons'].includes(key) || key === 'reset') {
    for (const t of tabs) if (isLocal(t, 'newtab.html')) load(t, 'edamame://newtab');
  }
  push();
}

function startSleepTimer() {
  setInterval(() => {
    const minutes = Number(S().sleepMinutes);
    if (!minutes) return;
    const vis = visibleIds();
    for (const t of tabs) {
      const wc = t.view.webContents;
      if (vis.includes(t.id) || t.sleeping || Date.now() - t.lastActive < minutes * 60000) continue;
      if (!/^https?:/i.test(wc.getURL())) continue;
      t.sleepUrl = wc.getURL();
      t.sleepTitle = wc.getTitle();
      t.sleeping = true;
      wc.loadURL('about:blank').catch(() => {});
    }
    push();
  }, 60000);
}

// ---------- start ----------
const urlFromArgs = argv => argv.find(a => /^https?:\/\//i.test(a));

app.on('second-instance', (_e, argv) => {
  if (!win) return;
  const u = urlFromArgs(argv);
  if (u) createTab(u);
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.on('open-url', (e, u) => { e.preventDefault(); if (win) createTab(u); });

app.whenReady().then(async () => {
  // Packaged macOS builds use app/icon.icns from electron-builder; avoid overriding it at runtime.
  app.setName('Edamame');
  privacy.applyTheme(S());
  privacy.setupSession(session.defaultSession, S, () => win);
  captureCertificates(session.defaultSession);
  const defaultUA = session.defaultSession.getUserAgent();
  const platformToken = (defaultUA.match(/Mozilla\/5\.0\s*(\([^)]*\))/i) || [])[1] || '(X11; Linux x86_64)';
  // Keep the WebKit compatibility tokens, but publish Edamame as the browser
  // product instead of leaving Chrome/130 as the first detectable browser.
  const ua = `Mozilla/5.0 ${platformToken} AppleWebKit/537.36 (KHTML, like Gecko) Edamame/${app.getVersion()}`;
  session.defaultSession.setUserAgent(ua);
  privacy.applySpell(session.defaultSession, S());
  setupDownloads();
  await privacy.applyProxy(session.defaultSession, S());
  privacy.applyDns(S());

  const macWindowOptions = process.platform === 'darwin' ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 12, y: S().trafficLightsInTabs && S().tabsPosition === 'top' ? 12 : 7 } } : {};
  win = new BaseWindow({ width: 1050, height: 700, minWidth: 520, minHeight: 360, maxWidth: 1600, maxHeight: 1000, title: 'edamame', icon: here('icon.png'), backgroundColor: '#eaf4d9', ...macWindowOptions });
  win.setMenuBarVisibility(false);
  updateMacTrafficLightPosition();
  const uiPrefs = { preload: here('preload.js'), sandbox: true, contextIsolation: true };
  ui = new WebContentsView({ webPreferences: uiPrefs });
  ui.setBackgroundColor('#00000000');
  side = new WebContentsView({ webPreferences: uiPrefs });
  win.contentView.addChildView(side);
  win.contentView.addChildView(ui);
  popup = new WebContentsView({ webPreferences: { preload: here('popup-preload.js'), sandbox: true, contextIsolation: true } });
  popup.setBackgroundColor('#00000000');
  popup.setVisible(false);
  win.contentView.addChildView(popup);
  popup.webContents.loadFile(here('popup.html'));
  fx = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } });
  fx.setBackgroundColor('#00000000');
  fx.setVisible(false);
  win.contentView.addChildView(fx);
  fx.webContents.loadFile(here('fx.html'));
  menuView = new WebContentsView({ webPreferences: { preload: here('menu-preload.js'), sandbox: true, contextIsolation: true } });
  menuView.setBackgroundColor('#00000000');
  menuView.setVisible(false);
  win.contentView.addChildView(menuView);
  menuView.webContents.loadFile(here('menu.html'));
  menuView.webContents.on('blur', hideMenu);
  findView = new WebContentsView({ webPreferences: { preload: here('find-preload.js'), sandbox: true, contextIsolation: true } });
  findView.setBackgroundColor('#00000000');
  findView.setVisible(false);
  win.contentView.addChildView(findView);
  findView.webContents.loadFile(here('find.html'));
  ui.webContents.loadFile(here('ui.html'));
  side.webContents.loadFile(here('ui.html'), { search: 'side' });
  win.on('resize', () => { if (!isWindowAlive()) return; hideSuggestions(); hideMenu(); hideFind(); if (tabMenuExpanded) setTabMenuExpanded(false); layout(); });
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  win.on('closed', () => {
    // Drop references so late tab events cannot operate on destroyed views.
    win = null;
    ui = null;
    side = null;
    popup = null;
    fx = null;
    menuView = null;
    findView = null;
  });

  buildMenu();
  setupIpc();
  settings.onChange(applySettings);
  startSleepTimer();

  ui.webContents.once('did-finish-load', startupTabs);
});

let exiting = false;
app.on('before-quit', e => {
  saveSessionNow();
  if (S().clearOnExit && !exiting) {
    e.preventDefault();
    exiting = true;
    session.defaultSession.clearStorageData().finally(() => app.quit());
  }
});
app.on('window-all-closed', () => app.quit());
