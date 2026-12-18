const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const STAR = '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>';
const POD_SHELL = '<path d="M2.5 12c3.5-6.5 15.5-6.5 19 0-3.5 6.5-15.5 6.5-19 0z" fill="none" stroke="currentColor" stroke-width="1.8"/>';
const POD = {
  loading: `<svg class="pod loading" viewBox="0 0 24 24" aria-hidden="true">${POD_SHELL}<circle class="b1" cx="8" cy="12" r="2" fill="currentColor"/><circle class="b2" cx="12" cy="12" r="2" fill="currentColor"/><circle class="b3" cx="16" cy="12" r="2" fill="currentColor"/></svg>`,
  error: `<svg class="pod err" viewBox="0 0 24 24" aria-hidden="true">${POD_SHELL}<path d="M12 8.8v3.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="15.2" r="1" fill="currentColor"/></svg>`
};
const ICONS = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  forward: svg('<path d="M9 5l7 7-7 7"/>'),
  reload: svg('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>'),
  star: svg(STAR),
  starFilled: svg(STAR.replace('<path', '<path fill="currentColor"')),
  split: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>'),
  home: svg('<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'),
  downloads: svg('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'),
  incognito: svg('<path d="M3 8h18l-2 4H5z"/><circle cx="8" cy="16" r="3"/><circle cx="16" cy="16" r="3"/><path d="M11 16h2"/>'),
  settings: svg('<path d="M12 2.8l1.2 1.9 2.2.4 1.7-1.4 2 2-1.4 1.7.4 2.2 1.9 1.2v2.8l-1.9 1.2-.4 2.2 1.4 1.7-2 2-1.7-1.4-2.2.4L12 21.2l-1.2-1.9-2.2-.4-1.7 1.4-2-2 1.4-1.7-.4-2.2L4 13.2v-2.8l1.9-1.2.4-2.2-1.4-1.7 2-2 1.7 1.4 2.2-.4z"/><circle cx="12" cy="12" r="3"/>')
};

const $ = id => document.getElementById(id);
const isSide = location.search === '?side';
document.body.classList.toggle('side', isSide);
let state = { tabs: [], bookmarks: [], url: '', tabsPosition: 'top', showBookmarks: false, toolbarButtons: ['downloads'], trafficLightsInTabs: false, macHeaderSpacer: false };
let draggedTabId = null;
let draggedBookmarkUrl = null;
let tabMenuOpen = false;
let tabMenuOwner = null;

for (const k of ['plus', 'back', 'forward', 'reload', 'home', 'downloads', 'incognito', 'settings']) $(k).innerHTML = ICONS[k];
$('sideplus').innerHTML = ICONS.plus + ' new tab';

edamame.onState(s => { state = s || state; const liveTabs=Array.isArray(state.tabs)?state.tabs:[]; const liveBookmarks=Array.isArray(state.bookmarks)?state.bookmarks:[]; if(tabMenuOpen&&tabMenuOwner&&tabMenuOwner.type==='tab'&&!liveTabs.some(t=>t.id===tabMenuOwner.id))closeTabMenu(); if(tabMenuOpen&&tabMenuOwner&&tabMenuOwner.type==='bookmark'&&!liveBookmarks.some(b=>b.url===tabMenuOwner.url))closeTabMenu(); if(tabMenuOpen&&tabMenuOwner&&tabMenuOwner.tabId!=null&&!liveTabs.some(t=>t.id===tabMenuOwner.tabId))closeTabMenu(); render(); });
edamame.onFocusAddress(() => { $('address').focus(); $('address').select(); });
edamame.onFill(text => { $('address').value = text; });

function addFavicon(parent, src, fallback = '') {
  if (!state.showFavicons || !src) return false;
  const img = document.createElement('img');
  img.className = 'favicon';
  img.alt = '';
  img.src = src;
  img.onerror = () => img.remove();
  parent.append(img);
  return true;
}

function fillTabs(container) {
  container.replaceChildren();
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.active ? ' active' : '') + (t.split ? ' split' : '') +
      (t.sleeping ? ' sleeping' : '') + (t.group ? ' grouped' : '') + (t.incognito ? ' private' : '') + (t.loading ? ' loading' : '') + (t.error ? ' error' : '');
    el.title = [t.group ? 'group: ' + t.group : '', t.crashed ? 'tab renderer stopped (' + (t.crashReason || 'unknown') + '); use reload to recover' : t.error ? 'this page could not load' : t.loading ? 'loading' : ''].filter(Boolean).join(' · ');
    el.draggable = !isSide;
    el.dataset.id = t.id;
    const icon = document.createElement('span');
    icon.className = 'tab-icon';
    if (t.error || t.loading) icon.innerHTML = t.error ? POD.error : POD.loading;
    else addFavicon(icon, t.favicon);
    if (icon.childNodes.length) el.append(icon);

    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = t.title;
    if (t.group) title.dataset.group = t.group;
    const x = document.createElement('button');
    x.className = 'x';
    x.innerHTML = ICONS.close;
    x.title = 'close tab';
    x.onclick = e => { e.stopPropagation(); edamame.send('close', t.id); };
    // Primary click selects a tab. Context menu actions are deliberately
    // reserved for the secondary click so ordinary navigation stays simple.
    el.onclick = e => {
      e.stopPropagation();
      edamame.send('select', t.id);
    };
    el.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      edamame.send('select', t.id);
      openTabMenu(e.clientX, e.clientY, t);
    });
    el.addEventListener('dragstart', e => {
      draggedTabId = t.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(t.id));
    });
    el.addEventListener('dragover', e => { if (draggedTabId !== null) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
    el.addEventListener('drop', e => {
      e.preventDefault();
      const from = draggedTabId;
      draggedTabId = null;
      if (from === null || from === t.id) return;
      const ids = state.tabs.map(x => x.id);
      const a = ids.indexOf(from), b = ids.indexOf(t.id);
      if (a < 0 || b < 0) return;
      ids.splice(a, 1);
      ids.splice(b, 0, from);
      edamame.send('tab-reorder', ids);
    });
    el.append(title, x);
    container.append(el);
  }
}

function fillBookmarks() {
  const bm = $('bm');
  bm.replaceChildren();
  for (const b of state.bookmarks) {
    const btn = document.createElement('button');
    btn.className = 'bookmark' + (b.group ? ' grouped' : '');
    if (state.showFavicons && b.favicon) addFavicon(btn, b.favicon);
    const label = document.createElement('span');
    label.textContent = b.title || b.url;
    if (b.group) label.dataset.group = b.group;
    btn.append(label);
    btn.title = b.url;
    // Primary click opens the bookmark; secondary click exposes bookmark actions.
    btn.onclick = () => {
      closeTabMenu();
      edamame.send('go', b.url);
    };
    btn.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      openBookmarkMenu(e.clientX, e.clientY, b);
    });
    btn.draggable = true;
    btn.addEventListener('dragstart', e => { draggedBookmarkUrl = b.url; e.dataTransfer.setData('text/plain', b.url); });
    btn.addEventListener('dragover', e => { if (draggedBookmarkUrl) e.preventDefault(); });
    btn.addEventListener('drop', e => {
      e.preventDefault();
      const from = draggedBookmarkUrl; draggedBookmarkUrl = null;
      if (!from || from === b.url) return;
      const urls = state.bookmarks.map(x => x.url);
      const a = urls.indexOf(from), z = urls.indexOf(b.url);
      if (a < 0 || z < 0) return;
      urls.splice(a, 1); urls.splice(z, 0, from);
      edamame.send('bookmark-reorder', urls);
    });
    bm.append(btn);
  }
}

function openBookmarkMenu(x, y, bookmark) {
  const menu = $('tabMenu');
  menu.replaceChildren();
  tabMenuOwner = { type: 'bookmark', url: bookmark.url, tabId: state.tabs.find(t => t.active)?.id ?? null };
  const add = (label, fn, danger = false) => {
    const action = document.createElement('button');
    action.type = 'button';
    action.textContent = label;
    if (danger) action.style.color = '#b75d55';
    action.onclick = () => { closeTabMenu(); fn(); };
    menu.append(action);
  };
  add('Open bookmark', () => edamame.send('go', bookmark.url));
  add('Rename bookmark…', () => {
    const name = prompt('Bookmark name:', bookmark.title || bookmark.url);
    if (name !== null) edamame.send('bookmark-rename', bookmark.url, name);
  });
  add('Move to bookmark group…', () => {
    const groups = [...new Set(state.bookmarks.map(b => b.group).filter(Boolean))];
    const hint = groups.length ? 'Existing groups: ' + groups.join(', ') + '\nEnter an existing or new group name (leave empty for none):' : 'Enter a group name:';
    const group = prompt(hint, bookmark.group || '');
    if (group !== null) edamame.send('bookmark-group', bookmark.url, group);
  });
  if (bookmark.group) {
    add('Rename bookmark group…', () => {
      const name = prompt('Rename bookmark group:', bookmark.group);
      if (name !== null) edamame.send('bookmark-group-rename', bookmark.group, name);
    });
    add('Remove from bookmark group', () => edamame.send('bookmark-group', bookmark.url, ''));
  }
  add('Delete bookmark', () => edamame.send('bookmark-delete', bookmark.url), true);
  const width = 220;
  const height = 220;
  menu.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, x)) + 'px';
  menu.style.top = Math.max(8, Math.min(window.innerHeight - height - 8, y + 6)) + 'px';
  menu.style.maxHeight = Math.max(110, window.innerHeight - 16) + 'px';
  menu.hidden = false;
  tabMenuOpen = true;
  if (!isSide) edamame.send('tab-menu', true);
}

function closeTabMenu() {
  if (!tabMenuOpen) return;
  tabMenuOpen = false;
  tabMenuOwner = null;
  $('tabMenu').hidden = true;
  if (!isSide) edamame.send('tab-menu', false);
}

function openTabMenu(x, y, tab) {
  const menu = $('tabMenu');
  menu.replaceChildren();
  tabMenuOwner = tab ? { type: 'tab', id: tab.id } : { type: 'tabs-empty' };
  const add = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => { closeTabMenu(); fn(); };
    menu.append(b);
  };
  const sep = () => { const d = document.createElement('div'); d.className = 'menu-separator'; menu.append(d); };
  if (tab) {
    add('Split view with this tab', () => edamame.send('split-tab', tab.id));
    add('Create or move to tab group…', () => {
      const groups = [...new Set(state.tabs.map(t => t.group).filter(Boolean))];
      const hint = groups.length ? 'Existing groups: ' + groups.join(', ') + '\nEnter a group name (a new name creates a group; leave empty to ungroup):' : 'Enter a name for the new tab group:';
      const group = prompt(hint, tab.group || '');
      if (group !== null) edamame.send('tab-group', tab.id, group);
    });
    if (tab.group) {
      add('Rename tab group…', () => {
        const name = prompt('Rename tab group:', tab.group);
        if (name !== null) edamame.send('tab-group-rename', tab.group, name);
      });
      add('Remove from tab group', () => edamame.send('tab-group', tab.id, ''));
    }
    sep();
    add('Close tab', () => edamame.send('close', tab.id));
  } else {
    add('New tab', () => edamame.send('newtab'));
    add('Split view', () => edamame.send('split'));
    const active = state.tabs.find(t => t.active);
    if (active) add('Create tab group with current tab…', () => {
      const groups = [...new Set(state.tabs.map(t => t.group).filter(Boolean))];
      const group = prompt(groups.length ? 'Existing groups: ' + groups.join(', ') + '\nEnter an existing or new group name:' : 'Name the new tab group:', active.group || '');
      if (group !== null) edamame.send('tab-group', active.id, group);
    });
  }
  const width = isSide ? 200 : 220;
  const height = tab ? 220 : 140;
  menu.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, x)) + 'px';
  menu.style.top = Math.max(8, Math.min(window.innerHeight - height - 8, y + 6)) + 'px';
  menu.style.maxHeight = Math.max(110, window.innerHeight - 16) + 'px';
  menu.hidden = false;
  tabMenuOpen = true;
  if (!isSide) edamame.send('tab-menu', true);
}


function openBookmarkBarMenu(x, y) {
  const menu = $('tabMenu');
  menu.replaceChildren();
  tabMenuOwner = { type: 'bookmark-bar-empty', tabId: state.tabs.find(t => t.active)?.id ?? null };
  const add = (label, fn) => {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = label;
    button.onclick = () => { closeTabMenu(); fn(); };
    menu.append(button);
  };
  add('Bookmark this page', () => edamame.send('bookmark'));
  add('Create bookmark group with current page…', () => {
    const group = prompt('Name the new bookmark group:');
    if (group !== null) edamame.send('bookmark-create-group', group);
  });
  add('Manage bookmarks', () => edamame.send('settings'));
  const width=210, height=112;
  menu.style.left=Math.max(8,Math.min(window.innerWidth-width-8,x))+'px';
  menu.style.top=Math.max(8,Math.min(window.innerHeight-height-8,y+6))+'px';
  menu.hidden=false;tabMenuOpen=true;
  if(!isSide)edamame.send('tab-menu',true);
}

function render() {
  document.body.classList.toggle('reduce-motion', !!state.reduceMotion);
  document.body.classList.toggle('vertical', state.tabsPosition !== 'top');
  document.body.classList.toggle('nobm', !state.showBookmarks);
  document.body.classList.toggle('incognito', !!state.incognito);
  document.body.classList.toggle('rei', !!state.reiTheme);
  document.body.classList.toggle('traffic-lights-in-tabs', !!state.trafficLightsInTabs);
  document.body.classList.toggle('mac-header-spacer', !!state.macHeaderSpacer);
  if (isSide) {
    fillTabs($('sidetabs'));
    $('sidesplit').innerHTML = ICONS.split + ' split view';
    $('sidesplit').style.display = state.splitViewButton === 'tabs' ? '' : 'none';
    return;
  }
  fillTabs($('tabs'));
  $('back').disabled = !state.canBack;
  $('forward').disabled = !state.canForward;
  $('reload').innerHTML = state.loading ? ICONS.close : ICONS.reload;
  $('downloads').classList.toggle('busy', !!state.downloading);
  $('zoom').style.display = state.zoom && state.zoom !== 100 ? '' : 'none';
  $('zoom').textContent = state.zoom + '%';
  $('home').style.display = state.homeButton ? '' : 'none';
  $('split').style.display = state.splitViewButton === 'tabs' ? '' : 'none';
  $('splitbar').style.display = state.splitViewButton === 'toolbar' ? '' : 'none';
  $('split').innerHTML = $('splitbar').innerHTML = ICONS.split;
  $('split').classList.toggle('on', !!state.split);
  $('splitbar').classList.toggle('on', !!state.split);
  const address = $('address');
  address.classList.toggle('loading', !!state.loading);
  address.classList.toggle('error', !!state.error);
  // Ordinary HTTP(S) addresses use the normal text color; red is reserved for actual errors.
  address.classList.remove('site-url');
  if (document.activeElement !== address) address.value = state.url;
  fillBookmarks();

  const order = (Array.isArray(state.toolbarButtons) ? state.toolbarButtons : ['downloads'])
    .filter((x, i, a) => ['downloads', 'incognito'].includes(x) && a.indexOf(x) === i);
  const bar = $('bar');
  for (const id of ['downloads', 'incognito']) {
    $(id).style.display = order.includes(id) ? '' : 'none';
  }
  let anchor = $('zoom');
  for (const id of order) {
    const button = $(id);
    anchor.after(button);
    anchor = button;
  }
  const menuInTabs = state.tabsPosition === 'top' && state.menuButtonPlacement === 'tabs';
  document.body.classList.toggle('menu-in-tabs', menuInTabs);
  if (menuInTabs) $('strip').append($('settings'));
  else $('bar').append($('settings'));
  $('incognito').classList.toggle('on', !!state.incognito);
}

$('plus').onclick = $('sideplus').onclick = () => edamame.send('newtab');
$('back').onclick = () => edamame.send('back');
$('forward').onclick = () => edamame.send('forward');
$('reload').onclick = () => edamame.send('reload');
$('home').onclick = () => edamame.send('home');
$('downloads').onclick = () => edamame.send('downloads');
$('incognito').onclick = () => edamame.send('incognito');
$('tabMenu').addEventListener('mousedown', e => e.stopPropagation());
// Empty-space menus also use the secondary click, matching item context menus.
$('strip').addEventListener('contextmenu', e => {
  if (e.target === $('strip') || e.target === $('tabs')) {
    e.preventDefault();
    e.stopPropagation();
    openTabMenu(e.clientX, e.clientY, null);
  }
});
$('bm').addEventListener('contextmenu', e => {
  if (e.target === $('bm')) {
    e.preventDefault();
    e.stopPropagation();
    openBookmarkBarMenu(e.clientX, e.clientY);
  }
});
$('settings').onclick = e => {
  e.preventDefault();
  const r = $('settings').getBoundingClientRect();
  edamame.send('menu', { right: r.right, bottom: r.bottom });
};
$('settings').addEventListener('contextmenu', e => {
  // The settings control is a normal button, not a secondary-click menu target.
  e.preventDefault();
});
document.addEventListener('pointerdown', e => {
  if (!tabMenuOpen) return;
  if (e.target.closest('#tabMenu')) return;
  closeTabMenu();
});
window.addEventListener('resize', () => { if (tabMenuOpen) closeTabMenu(); });
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeTabMenu(); });
$('zoom').onclick = () => edamame.send('zoom-reset');
$('split').onclick = $('splitbar').onclick = () => edamame.send('split');
$('sidesplit').onclick = () => edamame.send('split');
$('sidetabs').addEventListener('contextmenu', e => {
  if (e.target === $('sidetabs')) {
    e.preventDefault();
    e.stopPropagation();
    openTabMenu(e.clientX, e.clientY, null);
  }
});
$('side').addEventListener('contextmenu', e => {
  if (e.target === $('side')) {
    e.preventDefault();
    e.stopPropagation();
    openTabMenu(e.clientX, e.clientY, null);
  }
});

const address = $('address');
address.addEventListener('input', () => {
  const r = address.getBoundingClientRect();
  edamame.send('suggest', address.value, { left: r.left, bottom: r.bottom, width: r.width });
});
address.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); edamame.send('suggest-move', 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); edamame.send('suggest-move', -1); }
  else if (e.key === 'Enter') { edamame.send('go', address.value); address.blur(); }
  else if (e.key === 'Escape') { address.value = state.url; edamame.send('suggest-close'); address.blur(); }
});
address.addEventListener('focus', e => e.target.select());
address.addEventListener('blur', () => setTimeout(() => edamame.send('suggest-close'), 150));
