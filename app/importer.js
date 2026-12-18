const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

function browserRoots() {
  const home = os.homedir();
  const roots = [];
  const add = (browser, relative) => roots.push({ browser, path: path.join(relative.startsWith('~') ? home : '', relative.replace(/^~[\\/]/, '')) });
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const win = (browser, p, base = local) => roots.push({ browser, path: path.join(base, p) });
    win('Google Chrome', 'Google/Chrome/User Data');
    win('Chromium', 'Chromium/User Data');
    win('Microsoft Edge', 'Microsoft/Edge/User Data');
    win('Brave', 'BraveSoftware/Brave-Browser/User Data');
    win('Vivaldi', 'Vivaldi/User Data');
    win('Helium', 'imput/Helium/User Data');
    win('Opera', 'Opera Software/Opera Stable', roaming);
  } else if (process.platform === 'darwin') {
    const base = path.join(home, 'Library', 'Application Support');
    const mac = (browser, p) => roots.push({ browser, path: path.join(base, p) });
    mac('Google Chrome', 'Google/Chrome');
    mac('Chromium', 'Chromium');
    mac('Microsoft Edge', 'Microsoft Edge');
    mac('Brave', 'BraveSoftware/Brave-Browser');
    mac('Vivaldi', 'Vivaldi');
    mac('Helium', 'net.imput.helium');
    mac('Opera', 'com.operasoftware.Opera');
    mac('Arc', 'Arc/User Data');
  } else {
    const base = path.join(home, '.config');
    const linux = (browser, p) => roots.push({ browser, path: path.join(base, p) });
    linux('Google Chrome', 'google-chrome');
    linux('Chromium', 'chromium');
    linux('Microsoft Edge', 'microsoft-edge');
    linux('Brave', 'BraveSoftware/Brave-Browser');
    linux('Vivaldi', 'vivaldi');
    linux('Helium', 'net.imput.helium');
    linux('Opera', 'opera');
    linux('Arc', 'arc');
  }
  return roots;
}

function chromiumProfiles() {
  const out = [];
  for (const root of browserRoots()) {
    if (!fs.existsSync(root.path)) continue;
    let info = {};
    try {
      const localState = JSON.parse(fs.readFileSync(path.join(root.path, 'Local State'), 'utf8'));
      info = localState.profile?.info_cache || {};
    } catch {}
    let dirs = [];
    try {
      dirs = fs.readdirSync(root.path, { withFileTypes: true })
        .filter(d => d.isDirectory() && fs.existsSync(path.join(root.path, d.name, 'Bookmarks')))
        .map(d => d.name);
    } catch { continue; }
    for (const folder of dirs) {
      const file = path.join(root.path, folder, 'Bookmarks');
      const metadata = info[folder] || {};
      const profile = String(metadata.name || (folder === 'Default' ? 'Default' : folder));
      const id = crypto.createHash('sha256').update(path.resolve(file)).digest('hex').slice(0, 24);
      out.push({ id, browser: root.browser, profile, folder, file, label: `${root.browser} — ${profile}` });
    }
  }
  return out;
}

function chromiumFiles() { return chromiumProfiles().map(p => p.file); }

function walk(node, out) {
  if (!node) return;
  if (node.type === 'url' && /^https?:/i.test(node.url)) out.push({ title: node.name, url: node.url });
  for (const c of node.children || []) walk(c, out);
}

function fromChromium(file) {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = [];
  for (const root of Object.values(json.roots || {})) walk(root, out);
  return out;
}

function fromSelectedProfiles(ids) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string'));
  const profiles = chromiumProfiles().filter(p => wanted.has(p.id));
  const bookmarks = [];
  const errors = [];
  for (const p of profiles) {
    try { bookmarks.push(...fromChromium(p.file)); }
    catch (error) { errors.push(`${p.label}: ${error.message || error}`); }
  }
  return { profiles, bookmarks, errors };
}

function fromHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const out = [];
  const re = /<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (/^https?:/i.test(m[1])) out.push({ title: m[2].replace(/<[^>]+>/g, '').trim(), url: m[1] });
  }
  return out;
}

function merge(existing, incoming) {
  const seen = new Set(existing.map(b => b.url));
  const added = incoming.filter(b => !seen.has(b.url) && seen.add(b.url));
  return { list: existing.concat(added), added: added.length };
}

module.exports = { browserRoots, chromiumProfiles, chromiumFiles, fromChromium, fromSelectedProfiles, fromHtml, merge };
