# edamame

a plain green browser, with a little zunda in it (the pod, the green, and -noda). built with electron, so it runs on chromium.
it follows a minimal-browser approach: no google services, focused controls,
and import from other browsers.

## run it
    npm install
    npm start

run these inside the folder that has package.json.

## package it
    npm run dist

## settings (edamame://settings)
- appearance: theme, tabs on top or on the left or right, macOS traffic-light
  placement, bookmarks bar, favicons, toolbar buttons and their order, new-tab background image,
  optional title/bookmarks/clock, custom HTML and split-view button placement.
- search: default engine, add your own, bangs like !yt and !w.
- privacy: fingerprint noise, third-party cookie blocking, do not track,
  global privacy control, fewer language details, webrtc ip protection,
  secure dns, site permissions, clear data.
- network: proxy, default browser.
- behavior: most recently used tab cycling, copy page address shortcut,
  sleeping idle tabs, editable keyboard shortcuts.
- bookmarks: import from chrome, chromium, edge, brave, vivaldi and helium,
  or from a bookmarks html file.
- tabs: drag to reorder, right-click for split/group/close actions, and use the toolbar
  private-tab button for an isolated, temporary session.
- bookmarks: click a new-tab bookmark to open it; right-click for rename, delete and group actions;
  drag bookmarks to reorder them. The bookmarks settings page can import
  bookmarks from another browser or HTML file.
- split view: available from the settings menu.
- address bar suggestions: your bookmarks and visited sites first, then
  search suggestions from your engine (duckduckgo, google, brave, bing,
  ecosia). turn them off in search settings. visited sites stay on this
  computer and can be forgotten in privacy settings.
- error page: lowercase and short. each sentence rolls its own dice, so main
  sentences end with -nanoda about 30% of the time and small ones with -noda
  about 25% of the time.
- zunda animation: search for zunda, zundamon or zunko and a bean rain
  animation appears. switch it off in appearance settings.
- about: click the "we love" value three times to switch to the orange
  zundarei theme; three more clicks switch back. The click sequence resets
  after two seconds.
- tab marker: a small pod. its beans pulse while a page loads, and it turns
  red when a page could not load.

## the top bar
back, forward, reload, the address bar, configurable toolbar actions and settings.
- the settings button opens a menu on left click, like chrome's
  three dot menu. it has new tab, history, downloads, bookmarks,
  zoom, print, save page as, find in page, split view,
  copy page address, developer tools, view page source, clear browsing data,
  every settings section, and exit. shortcuts show next to each item.
- find in page: ctrl+f opens a small bar with the match count.
- history: a page in settings with search and remove. it is kept on this
  computer only and can be turned off.
- downloads opens your recent downloads. a small dot shows while one is running.
- zoom: ctrl and + or - or 0, or ctrl and the scroll wheel (pinch on a mac).
  a small badge shows next to the address bar when the zoom is not 100%.
- right click on a page for links, images, spelling, search, bookmark, split
  view, zoom, view source and inspect.
- shortcuts: ctrl+d bookmarks the page, ctrl+j opens downloads, and F11 toggles
  webpage fullscreen. The macOS green traffic-light button toggles native window
  fullscreen and keeps Edamame tabs and browser controls visible.
- macOS: shortcut fields capture Command-based key combinations directly. The
  app package config builds a DMG and ZIP with `npm run dist` on a Mac.
- address bar: ordinary URLs use the normal theme text color; only an actual navigation error is red, and loading has its own subtle tint.
- tab strip: left-click a tab to select it; right-click a tab to create or move it
  into a named group, rename its group, split it, or close it. Right-click empty
  strip space to create a group with the current tab.
- bookmarks bar: left-click a bookmark to open it; right-click to rename, delete,
  move it between bookmark groups, or rename its group. Right-click empty bar
  space to create a bookmark group containing the current page.
- new-tab custom HTML: use `{{edm-time}}`, `{{edm-bookmarks}}`, or a repeated
  `{{#edm-bookmarks}}...{{/edm-bookmarks}}` block with
  `{{edm-bookmark.name}}`, `{{edm-bookmark.url}}` and
  `{{edm-bookmark.favicon}}`. Scripts can read `window.edmTime` and
  `window.edmBookmarks`.

## more settings (like chrome)
- on startup: new tab page, continue where you left off, or specific pages.
- appearance: home button and home page, page zoom, font size.
- downloads: choose the folder, ask each time, and a list of recent files.
- site settings: javascript, images, pop-ups and permissions for all sites.
- privacy: always use secure connections, block all cookies, clear site
  data when edamame closes.
- languages: spell check and its language.
- system: hardware acceleration, restart, reset all settings.
- about: versions and the data folder.
- a search box at the top of settings finds any setting.
- right click menu: links, images, spelling, search for the selection,
  view source and inspect.

## not included
helium patches chromium itself. electron cannot, so these are left out:
native Chromium tab-group UI, new browser windows, web apps, cast, translate,
password manager, and the full duckduckgo bang list. Edamame's tab groups are
simple labels and its private mode is a private tab, not a separate window.

## keep in mind
- browser extensions are not included in this build.
- fingerprint noise only covers top-level pages, not iframes.
- private tabs keep cookies, cache and local browsing suggestions in a
  temporary in-memory Electron session. Closing the last private tab clears
  that session, and private visits are not added to Edamame's local history.
  Search terms still go to the selected search provider, and sites/network
  operators can still observe the connection.
- site certificate details are informational; Chromium remains responsible
  for validating TLS certificates.
- the browser removes the Electron token from its user-agent and identifies
  itself as Edamame.

On macOS, the browser menu button can be kept beside the address bar or moved
into the tab strip from Settings → Appearance. The same Appearance section has
a switch to move the native traffic-light controls into the left side of the tab
strip; the tabs reserve space so they do not overlap the controls. The menu and the
settings page both follow the Zundarei orange theme. A Mac app icon is included;
with dependencies installed, build a DMG and ZIP using `npm run dist:mac`.
## Application icon

The Edamame app icon source is `app/icon.png`. The macOS build now gives that PNG directly to electron-builder so its icon pipeline generates the app-bundle ICNS rather than passing through the previous prebuilt ICNS. `app/icon.icns` is also regenerated from the same PNG and includes ICNS PNG representations at 16, 32, 64, 128, 256, 512, and 1024 pixels. Windows and Linux icon assets remain in `app/icon.ico` and `app/icons/`.


## macOS DMG design integration status

The repository uses `electron-builder` with the existing `dist:mac` command.
The declared dependency is `electron-builder` `^26.0.0`, matching the requested 26.x
contract. The Dmgly settings are merged into `package.json` while preserving the
existing app ID, platform targets, category, and icon settings. The exported
background is stored at `build/dmgly/assets/dmg-background.png`, and the mounted
DMG volume icon is stored at `build/dmgly/assets/volume-icon.icns`.

The app icon has been refreshed using the browser's existing loading-pod symbol,
rotated 90 degrees. Existing app ID, targets, category, and platform packaging
settings are preserved.


## Latest navigation, performance, import, icon, and DMG updates

- The new-tab page now leaves the address field empty so its search/address placeholder is visible instead of showing the internal `edamame://newtab` route.
- Bookmark import now lists individual installed Chromium-family browser profiles and requires explicit profile selection before reading them.
- Settings has a dedicated Performance section with inactive-tab sleeping, hardware acceleration, reduced app-interface motion, process/memory reporting, and a diagnostics log viewer/reveal action.
- Renderer exits, unresponsive renderers, and child-process exits are recorded to `runtime-diagnostics.jsonl`; crashed tabs retain a recovery URL and can be reloaded.
- The app icon uses a simplified diagonal edamame pod with three beans. PNG, ICNS, and ICO assets are regenerated from the same artwork.
- The Dmgly background from the latest user upload is installed at `build/dmgly/assets/dmg-background.png`; the optional icon reference is at `build/dmgly/assets/app-icon.png`. The Dmgly `dmg` settings are merged into `package.json` without replacing other build settings.

Build command on macOS: `npm run dist:mac`. A native DMG was not built in this Linux environment.

The latest exported Dmgly background supplied in chat (including its baked-in arrow and instruction text) is installed at `build/dmgly/assets/dmg-background.png`. The original upload was 680×406 and was proportionally resized to 642×406 to match the configured logical DMG window. The normalized icon reference is available at `assets/app-icon.png`.


## DMG volume icon

The mounted DMG volume icon is explicitly set through `dmg.icon`, and the mounted Finder badge/header icon is explicitly set through `dmg.badgeIcon`; both use the regenerated `build/dmgly/assets/volume-icon.icns`. This is separate from the application icon inside the DMG.


## Latest stability fix

The main-window layout and UI-state publisher now check that the Electron `BaseWindow` and relevant `WebContents` are still alive before accessing them. This avoids a queued tab navigation/loading event calling `getContentBounds()` after the native window has been destroyed. The layout also tolerates an already-destroyed side view.
