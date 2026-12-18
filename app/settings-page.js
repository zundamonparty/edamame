const api = window.edamameSettings;
let S = {};

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
};

// icons are svg, never text characters
const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  appearance: svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
  search: svg('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'),
  startup: svg('<path d="M12 4v8"/><path d="M7 7a7 7 0 1 0 10 0"/>'),
  history: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'),
  downloads: svg('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
  privacy: svg('<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>'),
  sites: svg('<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16"/>'),
  languages: svg('<path d="M4 6h9M8.5 4v2M6 6c1 4 3 6 6 7M11 6c-1 4-3 6-6 7"/><path d="M13 20l4-9 4 9M14.5 17h5"/>'),
  behavior: svg('<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 11h.01M11 11h.01M15 11h.01M8 14h8"/>'),
  bookmarks: svg('<path d="M7 4h10v16l-5-4-5 4z"/>'),
  system: svg('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  performance: svg('<path d="M3 16l5-5 4 3 8-9"/><path d="M15 5h5v5"/>'),
  about: svg('<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.01"/>'),
  trash: svg('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'),
  open: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>'),
  folder: svg('<path d="M3 7h6l2 2h10v10H3z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  restart: svg('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>'),
  download: svg('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>')
};

const getKey = key => key.split('.').reduce((o, k) => o[k], S);
const save = async (key, value) => { S = await api.set(key, value); };

function row(label, control, hint) {
  const text = el('div', { className: 'label' }, label);
  if (hint) text.append(el('small', { textContent: hint }));
  return el('div', { className: 'row' }, text, control);
}
function select(key, options, after) {
  const s = el('select');
  for (const [v, t] of options) s.append(el('option', { value: String(v), textContent: t }));
  s.value = String(getKey(key));
  const numeric = typeof getKey(key) === 'number';
  s.onchange = async () => { await save(key, numeric ? Number(s.value) : s.value); if (after) after(); };
  return s;
}
function toggle(key, after) {
  const c = el('input', { type: 'checkbox', checked: !!getKey(key) });
  c.onchange = async () => { await save(key, c.checked); if (after) after(); };
  return c;
}
function toolbarToggle(id, label) {
  const enabled = (S.toolbarButtons || ['downloads']).includes(id);
  const c = el('input', { type: 'checkbox', checked: enabled });
  c.onchange = async () => {
    const current = [...(S.toolbarButtons || ['downloads'])].filter(x => ['downloads', 'incognito'].includes(x));
    const next = c.checked ? [...current.filter(x => x !== id), id] : current.filter(x => x !== id);
    await save('toolbarButtons', next);
  };
  return row(label, c);
}
function text(key, placeholder, width) {
  const i = el('input', { type: 'text', placeholder: placeholder || '', value: getKey(key) });
  if (width) i.style.minWidth = width;
  i.onchange = () => save(key, i.value.trim());
  return i;
}
function button(label, fn, cls = '', icon = '') {
  const b = el('button', { className: (cls + (icon ? ' ic' : '')).trim(), onclick: fn });
  b.type = 'button';
  if (icon && ICON[icon]) b.innerHTML = ICON[icon];
  b.append(document.createTextNode(label));
  return b;
}
function message() { return el('div', { className: 'msg' }); }
function say(box, t, err) { box.textContent = t; box.className = 'msg' + (err ? ' err' : ''); }
function note(t) { return el('p', { className: 'note', textContent: t }); }
const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' mb' : Math.max(1, Math.round(n / 1024)) + ' kb';

const sections = {
  appearance() {
    const zoom = [50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300].map(v => [v, v + '%']);
    const fonts = [[12, 'very small'], [14, 'small'], [16, 'medium'], [18, 'large'], [22, 'very large']];
    return [
      row('theme', select('theme', [['system', 'follow system'], ['light', 'light'], ['dark', 'dark']])),
      row('tabs', select('tabsPosition', [['top', 'on top'], ['left', 'left side'], ['right', 'right side']])),
      row('move macOS traffic lights into the tab bar', toggle('trafficLightsInTabs'), 'macOS only. Reserves space on the left so tabs do not overlap the window buttons.'),
      row('bookmarks bar', select('bookmarksBar', [['always', 'always show'], ['ntp', 'only on new tab'], ['never', 'never show']])),
      row('show home button', toggle('homeButton')),
      row('home page', text('homePage', 'empty means the new tab page', '260px'), 'opens when you press the home button.'),
      row('show favicons', toggle('showFavicons'), 'show site icons in tabs, bookmarks and address suggestions.'),
      el('h3', { textContent: 'toolbar buttons' }),
      note('turn buttons on in the order you want them to appear. downloads is on by default.'),
      toolbarToggle('downloads', 'downloads button'),
      toolbarToggle('incognito', 'private tab button'),
      el('h3', { textContent: 'new tab page' }),
      row('show edamame heading', toggle('newTabShowTitle')),
      row('show bookmarks', toggle('newTabShowBookmarks')),
      row('show clock', toggle('newTabShowTime')),
      row('show a lil zunda', toggle('newTabShowLilZunda'), 'adds one random lil zunda in the bottom-right corner of each new tab.'),
      row('background image', el('div', { className: 'stack' },
        button(S.newTabBackground ? 'change image' : 'choose image', async () => { await api.chooseNewTabBackground(); show('appearance'); }, '', 'folder'),
        ...(S.newTabBackground ? [button('remove image', async () => { await save('newTabBackground', ''); show('appearance'); }, 'danger', 'trash')] : [])),
        S.newTabBackground ? S.newTabBackground.split(/[\\/]/).pop() : 'use a picture as the new tab background.'),
      row('new tab editor', el('div', { className: 'stack' },
        button('open visual / HTML editor', async () => { await api.openNewTabEditor(); }, 'primary', 'open'),
        button('use default new tab', async () => { await save('newTabUseCustomHtml', false); await save('newTabHtml', ''); await save('newTabLayout', []); show('appearance'); }, '', 'restart')),
        'design a new tab with drag-and-drop blocks or edit a complete HTML document. saved designs are used for every new tab.'),
      row('split view button', select('splitViewButton', [['hidden', 'hidden'], ['toolbar', 'address bar'], ['tabs', 'tab strip']]), 'choose where the split-view shortcut button appears.'),
      row('browser menu button location', select('menuButtonPlacement', [['toolbar', 'address bar'], ['tabs', 'tab strip']]), 'keep the browser menu beside the address bar or place it beside the tabs. On side-tab layouts it stays in the address bar.'),
      row('page zoom', select('pageZoom', zoom)),
      row('font size', select('fontSize', fonts), 'applies to new tabs.'),
      row('zunda animation', toggle('zundaAnimation'), 'a small surprise when a search has zunda, zundamon or zunko in it.')
    ];
  },

  async search() {
    const engines = await api.engines();
    const out = [];
    const box = message();
    const rerender = () => show('search');
    out.push(row('default search engine', select('searchEngine', engines)));
    out.push(row('search suggestions', toggle('searchSuggestions'), 'sends what you type to your search engine. custom engines get nothing.'));
    out.push(row('bangs', toggle('bangs'), 'type !yt cats or cats !w to jump to a site. a short list is built in.'));
    out.push(el('h3', { textContent: 'add a search engine' }));
    const name = el('input', { type: 'text', placeholder: 'name' });
    const url = el('input', { type: 'text', placeholder: 'https://example.com/?q=%s' });
    out.push(el('div', { className: 'stack' }, name, url, button('add', async () => {
      const r = await api.addEngine(name.value, url.value);
      if (r.error) say(box, r.error, true); else rerender();
    }, 'primary', 'plus')));
    out.push(box);
    out.push(note('use %s where the search words go.'));
    for (const e of S.customEngines) {
      out.push(el('div', { className: 'item' },
        el('div', { className: 'info' }, el('b', { textContent: e.name }), el('small', { textContent: e.url })),
        button('remove', async () => { await api.removeEngine(e.name); S = await api.get(); rerender(); }, 'danger', 'trash')));
    }
    return out;
  },

  startup() {
    const out = [row('when edamame starts', select('startup', [['newtab', 'open the new tab page'], ['continue', 'continue where you left off'], ['pages', 'open specific pages']], () => show('startup')))];
    if (S.startup === 'pages') {
      const area = el('textarea', { placeholder: 'one address per line', value: S.startupPages.join('\n') });
      area.onchange = () => save('startupPages', area.value.split('\n').map(x => x.trim()).filter(Boolean));
      out.push(el('div', { className: 'row' }, area));
    }
    return out;
  },

  async history() {
    const all = await api.historyList();
    const box = el('div');
    const find = el('input', { type: 'text', placeholder: 'search history' });
    const draw = () => {
      const q = find.value.trim().toLowerCase();
      box.replaceChildren();
      const list = all.filter(h => !q || (h.title || '').toLowerCase().includes(q) || h.url.toLowerCase().includes(q));
      if (!list.length) box.append(note(all.length ? 'nothing found.' : 'no history yet.'));
      for (const h of list.slice(0, 200)) {
        const link = el('a', { href: h.url, textContent: h.title || h.url });
        link.className = 'history-title';
        const info = el('div', { className: 'info' }, link, el('small', { textContent: h.url.replace(/^https?:\/\//, '') }));
        info.style.cssText = 'min-width:0;flex:1;overflow-wrap:anywhere;word-break:break-word'; link.style.cssText += ';display:block;overflow-wrap:anywhere;word-break:break-word';
        box.append(el('div', { className: 'item' },
          info,
          button('remove', async () => { await api.historyRemove(h.url); const i = all.findIndex(x => x.url === h.url); if (i >= 0) all.splice(i, 1); draw(); }, 'danger', 'trash')));
      }
    };
    find.oninput = draw;
    draw();
    return [
      note('sites you visit are kept here, on this computer only.'),
      row('remember visited sites', toggle('rememberVisits')),
      el('div', { className: 'stack' }, find, button('clear all history', async () => { if (!confirm('Clear all browsing history? This cannot be undone.')) return; await api.historyClear(); show('history'); }, 'danger', 'trash')),
      box
    ];
  },

  async downloads() {
    const box = message();
    const out = [
      row('location', el('div', { className: 'stack' },
        button('change', async () => { const r = await api.chooseDownloadDir(); if (r.path) show('downloads'); }, '', 'folder'),
        ...(S.downloadDir ? [button('use default', async () => { await save('downloadDir', ''); show('downloads'); })] : [])), S.downloadDir || 'your system downloads folder'),
      row('ask where to save each file', toggle('askDownload')),
      el('h3', { textContent: 'recent downloads' })
    ];
    const list = await api.downloadsList();
    if (!list.length) out.push(note('nothing downloaded yet.'));
    for (const d of list) {
      const pct = d.total > 0 ? Math.min(100, Math.round(d.received / d.total * 100)) : 0;
      const info = el('div', { className: 'info' }, el('b', { textContent: d.name }),
        el('small', { textContent: d.state === 'progressing' ? size(d.received) + (d.total > 0 ? ' of ' + size(d.total) : '') : d.state }));
      if (d.state === 'progressing' && d.total > 0) info.append(el('div', { className: 'bar' }, el('i', { style: 'width:' + pct + '%' })));
      const btns = el('div', { className: 'btns' });
      if (d.state === 'completed' && d.exists) {
        btns.append(button('open', () => api.downloadOpen(d.id), '', 'open'), button('show', () => api.downloadShow(d.id), '', 'folder'));
      }
      out.push(el('div', { className: 'item' }, info, btns));
    }
    if (list.length) out.push(el('div', { className: 'stack' }, button('clear list', async () => { await api.downloadsClear(); show('downloads'); }, '', 'trash'), button('refresh', () => show('downloads'), '', 'restart')));
    out.push(box);
    return out;
  },

  privacy() {
    const box = message();
    const clear = (kind, label) => button(label, async () => { await api.clearData(kind); say(box, 'done.'); }, '', 'trash');
    return [
      note('edamame has no online services. it sends nothing to us, and there is no account or sync.'),
      row('always use secure connections', toggle('httpsFirst'), 'tries https first and falls back to http if the site has none.'),
      row('show site certificate details', toggle('showCertificateDetails'), 'adds a certificate details action to the browser menu. Chromium still performs the actual certificate checks.'),
      row('fingerprint protection', toggle('fingerprint'), 'adds small noise to canvas and audio, and hides real hardware numbers. applies after a reload.'),
      el('h3', { textContent: 'cookies' }),
      row('block third-party cookies', toggle('blockThirdPartyCookies'), 'matches sites by their last two name parts, so some country domains may be off.'),
      row('block all cookies', toggle('blockAllCookies'), 'many sites will not let you sign in.'),
      row('clear cookies and site data when edamame closes', toggle('clearOnExit')),
      el('h3', { textContent: 'tracking' }),
      row('send do not track and global privacy control', toggle('gpc')),
      row('reduce language details', toggle('reduceLanguage'), 'sites see one language instead of your full list.'),
      row('protect your ip in webrtc', toggle('webrtcProtect')),
      row('remember visited sites for suggestions', toggle('rememberVisits'), 'kept on this computer only.'),
      el('h3', { textContent: 'secure dns' }),
      row('provider', select('secureDns', [['off', 'off'], ['cloudflare', 'cloudflare'], ['quad9', 'quad9'], ['google', 'google'], ['custom', 'custom']]), 'when on, sites will not load if the dns server is down.'),
      row('custom dns address', text('secureDnsCustom', 'https://dns.example/dns-query')),
      el('h3', { textContent: 'clear data' }),
      el('div', { className: 'stack' }, clear('cache', 'clear cache'), clear('site', 'clear cookies and site data'), clear('visits', 'forget visited sites')),
      box
    ];
  },

  sites() {
    const ask = [['ask', 'ask'], ['block', 'block']];
    return [
      note('these apply to every site.'),
      row('javascript', select('javascript', [['allow', 'allowed'], ['block', 'blocked']]), 'blocking scripts breaks many sites. applies after a reload.'),
      row('images', select('images', [['allow', 'show all'], ['block', 'block all']])),
      row('pop-up windows', select('popups', [['allow', 'allowed'], ['block', 'blocked']]), 'links that open in a new tab still work.'),
      el('h3', { textContent: 'permissions' }),
      row('camera and microphone', select('permissions.media', ask)),
      row('location', select('permissions.geolocation', ask)),
      row('notifications', select('permissions.notifications', ask)),
      row('everything else', select('permissions.other', ask))
    ];
  },

  async languages() {
    const langs = await api.spellLanguages();
    return [
      row('check spelling while typing', toggle('spellcheck')),
      row('spelling language', select('spellLanguage', langs.map(l => [l, l])), 'on macos the system spell checker is used.')
    ];
  },

  behavior() {
    const out = [
      row('cycle tabs by most recently used', toggle('mruCycling'), 'ctrl+tab jumps between your latest tabs.'),
      row('copy page address shortcut', toggle('copyUrlShortcut')),
      el('h3', { textContent: 'keyboard shortcuts' }),
      note('focus a shortcut field, then press a combination such as ⌘+Shift+F. Use two or more keys; Esc cancels and Delete clears a shortcut.'),
    ];
    const names = { newTab: 'new tab', closeTab: 'close tab', address: 'address bar', reload: 'reload', split: 'split view', copyUrl: 'copy page address', home: 'home', bookmark: 'bookmark this page', history: 'history', find: 'find in page', print: 'print', savePage: 'save page as', pageFullscreen: 'page full screen', clearData: 'clear browsing data', downloads: 'downloads', settings: 'settings', devtools: 'developer tools' };
    for (const [k, label] of Object.entries(names)) {
      const i = el('input', { type: 'text', value: S.shortcuts[k], readOnly: true, placeholder: 'click and press a shortcut' });
      i.className = 'shortcut-capture';
      i.title = 'click, then press a key combination';
      i.addEventListener('focus', () => api.shortcutCapture(true));
      i.addEventListener('blur', () => api.shortcutCapture(false));
      i.addEventListener('keydown', async e => {
        if (e.key === 'Tab') return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.key === 'Escape') { i.blur(); return; }
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
        if (e.key === 'Backspace' || e.key === 'Delete') {
          i.value = '';
          await save('shortcuts.' + k, '');
          return;
        }
        const functionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(e.key);
        const hasModifier = !!(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
        if (!functionKey && !hasModifier) return;
        const parts = [];
        if (e.metaKey) parts.push('Command');
        if (e.ctrlKey) parts.push('Control');
        if (e.altKey) parts.push('Alt');
        if (e.shiftKey) parts.push('Shift');
        const keyNames = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc', ',': ',', '.': '.', '/': '/', '\\': '\\', '+': 'Plus' };
        const key = keyNames[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
        if (['Command', 'Control', 'Alt', 'Shift'].includes(key)) return;
        parts.push(key);
        const value = parts.join('+');
        i.value = value;
        await save('shortcuts.' + k, value);
      });
      out.push(row(label, i));
    }
    out.push(button('reset shortcuts to defaults', async () => {
      await api.resetShortcuts();
      await show('behavior');
    }, ''));
    return out;
  },

  async bookmarks() {
    const box = message();
    const count = await api.bookmarkCount();
    const picker = el('div', { className: 'profile-picker' });
    const goFile = async () => {
      const r = await api.importBookmarks('file');
      if (r.error) say(box, r.error, true);
      else if (!r.canceled) say(box, r.added ? 'imported ' + r.added + ' bookmarks.' : 'nothing new to import.');
    };
    const chooseProfiles = async () => {
      picker.replaceChildren();
      const profiles = await api.listImportProfiles();
      if (!profiles.length) { picker.append(note('no supported browser profiles with bookmarks were found on this computer.')); return; }
      picker.append(note('Choose exactly which browser profiles to import. Nothing is read until you press Import selected.'));
      const checks = [];
      const grouped = new Map();
      for (const profile of profiles) {
        if (!grouped.has(profile.browser)) grouped.set(profile.browser, []);
        grouped.get(profile.browser).push(profile);
      }
      for (const [browser, items] of grouped) {
        picker.append(el('h3', { textContent: browser }));
        for (const profile of items) {
          const cb = el('input', { type: 'checkbox', checked: false });
          cb.dataset.id = profile.id;
          const line = el('label', { className: 'profile-choice' }, cb, el('span', { textContent: profile.profile }));
          picker.append(line); checks.push(cb);
        }
      }
      picker.append(el('div', { className: 'stack' },
        button('select all', () => checks.forEach(c => { c.checked = true; })),
        button('clear selection', () => checks.forEach(c => { c.checked = false; })),
        button('import selected', async () => {
          const ids = checks.filter(c => c.checked).map(c => c.dataset.id);
          if (!ids.length) { say(box, 'select at least one profile first.', true); return; }
          const result = await api.importSelectedProfiles(ids);
          if (result.errors?.length) say(box, `imported ${result.added} bookmarks; ${result.errors.length} profile(s) could not be read.`, true);
          else say(box, result.added ? `imported ${result.added} bookmarks from ${result.profilesRead} profile(s).` : `no new bookmarks found in ${result.profilesRead} profile(s).`);
        }, 'primary', 'download')));
    };
    return [
      row('saved bookmarks', el('span', { textContent: String(count) })),
      el('h3', { textContent: 'import' }),
      note('Choose individual installed browser profiles, or import an exported bookmarks HTML file.'),
      el('div', { className: 'stack' },
        button('choose browser profiles', chooseProfiles, 'primary', 'download'),
        button('from a bookmarks file', goFile, '', 'folder')),
      picker,
      box,
      el('h3', { textContent: 'your bookmarks' }),
      ...(await api.bookmarksList()).map(b => {
        const link = el('a', { href: b.url, textContent: b.title || b.url });
        link.style.cssText = 'color:inherit;text-decoration:none;font-weight:600';
        return el('div', { className: 'item' },
          el('div', { className: 'info' }, link, el('small', { textContent: b.url.replace(/^https?:\/\//, '') })),
          button('remove', async () => { await api.bookmarkRemove(b.url); show('bookmarks'); }, 'danger', 'trash'));
      })
    ];
  },

  async performance() {
    const info = await api.performanceInfo();
    const diag = await api.diagnosticsInfo();
    const health = el('div', { className: 'item' }, el('div', { className: 'info' },
      el('b', { textContent: `${info.workingSetMB} MB · ${info.processCount} processes` }),
      el('small', { textContent: `${info.tabs} open tabs · ${info.sleepingTabs} sleeping tabs` })));
    const diagLines = diag.latest.slice(-5).map(d => `${d.time || ''}  ${d.type || 'event'}${d.reason ? ` — ${d.reason}` : ''}${d.url ? ` — ${d.url}` : ''}`).join('\n');
    const diagnostics = el('pre', { textContent: diagLines || 'no renderer or child-process issues have been recorded.' });
    diagnostics.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;background:var(--side);border-radius:8px;padding:10px;font:11px/1.5 ui-monospace,monospace;max-height:180px;overflow:auto';
    return [
      row('put inactive tabs to sleep', select('sleepMinutes', [[0, 'never'], [5, 'after 5 minutes'], [15, 'after 15 minutes'], [30, 'after 30 minutes'], [60, 'after 1 hour']]), 'unloads inactive web pages to reduce memory use; they reload when selected. Hidden tabs are also background-throttled by Chromium.'),
      row('use hardware acceleration', toggle('hardwareAcceleration'), 'uses the GPU for rendering where available. changing this requires a restart.'),
      row('reduce interface animations', toggle('reduceMotion'), 'reduces motion in Edamame interface pages; it does not change animations inside websites.'),
      el('div', { className: 'stack' }, button('refresh performance info', () => show('performance'), '', 'restart')),
      health,
      el('h3', { textContent: 'crash and process diagnostics' }),
      note(`${diag.count} diagnostic events recorded. A renderer crash can be reloaded from its tab.`),
      diagnostics,
      el('div', { className: 'stack' }, button('show diagnostics file', () => api.openDiagnosticsFolder(), '', 'folder'))
    ];
  },

  async system() {
    const out = [
      row('proxy', select('proxyMode', [['system', 'use system settings'], ['off', 'no proxy'], ['custom', 'custom']])),
      row('custom proxy', text('proxyRules', 'http=host:8080;https=host:8080'), 'used when the proxy is set to custom.')
    ];
    const isDefault = await api.isDefault();
    out.push(row('default browser', button(isDefault ? 'edamame is the default' : 'make default', async () => { await api.setDefault(); show('system'); }, isDefault ? '' : 'primary'), 'this works best in the packaged app.'));
    out.push(el('div', { className: 'stack' }, button('restart edamame', () => api.relaunch(), '', 'restart')));
    out.push(el('h3', { textContent: 'reset' }));
    const box = message();
    out.push(el('div', { className: 'stack' }, button('reset all settings', async () => {
      S = await api.resetSettings();
      say(box, 'settings are back to normal.');
    }, 'danger', 'restart')));
    out.push(box);
    return out;
  },

  async about() {
    const a = await api.aboutInfo();
    let clicks = 0;
    let clickTimer = null;
    let themeValue = !!S.reiTheme;
    const love = el('span', { textContent: themeValue ? 'zundarei' : 'zundamon' });
    love.setAttribute('role', 'button');
    love.setAttribute('tabindex', '0');
    love.title = 'click three times to switch the accent; click three more times to switch back';
    love.style.cursor = 'default';
    const tapLove = async () => {
      clicks++;
      clearTimeout(clickTimer);
      if (clicks >= 3) {
        clicks = 0;
        themeValue = !themeValue;
        S.reiTheme = themeValue;
        love.textContent = themeValue ? 'zundarei' : 'zundamon';
        document.documentElement.classList.toggle('rei', themeValue);
        await save('reiTheme', themeValue);
      } else {
        clickTimer = setTimeout(() => { clicks = 0; }, 2000);
      }
    };
    love.addEventListener('click', tapLove);
    love.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapLove(); }
    });
    document.documentElement.classList.toggle('rei', themeValue);
    return [
      row('edamame', el('span', { textContent: a.version })),
      row('chromium', el('span', { textContent: a.chrome })),
      row('electron', el('span', { textContent: a.electron })),
      row('node', el('span', { textContent: a.node })),
      row('data folder', el('span', { textContent: a.data })),
      row('we love', love)
    ];
  }
};

const titles = {
  appearance: 'appearance', search: 'search', startup: 'on startup', history: 'history', downloads: 'downloads',
  privacy: 'privacy and security', sites: 'site settings', languages: 'languages',
  behavior: 'behavior', performance: 'performance', bookmarks: 'import and bookmarks', system: 'system', about: 'about edamame'
};

async function show(id) {
  if (!sections[id]) id = 'appearance';
  $('#q').value = '';
  S = await api.get();
  document.documentElement.classList.toggle('rei', !!S.reiTheme);
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('on', a.dataset.id === id);
  const main = $('#main');
  main.replaceChildren(el('h2', { textContent: titles[id] }), ...(await sections[id]()));
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
}

// search every section for a setting
async function searchAll(q) {
  S = await api.get();
  document.documentElement.classList.toggle('rei', !!S.reiTheme);
  for (const a of document.querySelectorAll('nav a')) a.classList.remove('on');
  const main = $('#main');
  const found = [];
  for (const id of Object.keys(titles)) {
    const nodes = await sections[id]();
    const hits = nodes.filter(n => n.classList && (n.classList.contains('row') || n.classList.contains('item')) && n.textContent.toLowerCase().includes(q));
    if (hits.length) found.push(el('h3', { textContent: titles[id] }), ...hits);
  }
  main.replaceChildren(el('h2', { textContent: 'results' }), ...(found.length ? found : [note('nothing found.')]));
}

for (const id of Object.keys(titles)) {
  const a = el('a');
  a.innerHTML = ICON[id];
  a.append(document.createTextNode(titles[id]));
  a.dataset.id = id;
  a.onclick = () => show(id);
  $('#nav').append(a);
}
let timer;
$('#q').addEventListener('input', e => {
  clearTimeout(timer);
  const q = e.target.value.trim().toLowerCase();
  if (!q) { show(location.hash.slice(1)); return; }
  timer = setTimeout(() => searchAll(q), 150);
});
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
show(location.hash.slice(1));
