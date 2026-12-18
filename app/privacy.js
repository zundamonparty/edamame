const { app, dialog, nativeTheme } = require('electron');

const DOH = {
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  quad9: 'https://dns.quad9.net/dns-query',
  google: 'https://dns.google/dns-query'
};

// https addresses we made from http ones, so we can fall back if they fail
const upgraded = new Map();

// rough "same site" check: last two labels of the host. not a full public suffix list.
const site = u => { try { return new URL(u).hostname.split('.').slice(-2).join('.'); } catch { return ''; } };

function isThirdParty(d) {
  if (d.resourceType === 'mainFrame' || !d.webContents) return false;
  const top = d.webContents.getURL();
  if (!/^https?:/i.test(top) || !/^https?:/i.test(d.url)) return false;
  return site(top) !== site(d.url);
}

function isLocalHost(h) {
  return h === 'localhost' || !h.includes('.') || h.endsWith('.local') || h.endsWith('.localhost') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.startsWith('[');
}

function setupSession(ses, getS, getWin) {
  ses.webRequest.onBeforeRequest((d, cb) => {
    const s = getS();
    if (s.images === 'block' && d.resourceType === 'image' && /^https?:/i.test(d.url)) return cb({ cancel: true });
    if (s.httpsFirst && d.resourceType === 'mainFrame' && d.url.startsWith('http://')) {
      try {
        const u = new URL(d.url);
        if (!u.port && !isLocalHost(u.hostname)) {
          u.protocol = 'https:';
          upgraded.set(u.href, d.url);
          return cb({ redirectURL: u.href });
        }
      } catch {}
    }
    cb({});
  });

  ses.webRequest.onBeforeSendHeaders((d, cb) => {
    const s = getS();
    const h = d.requestHeaders;
    if (/^https?:/i.test(d.url)) {
      if (s.gpc) { h['Sec-GPC'] = '1'; h['DNT'] = '1'; }
      if (s.reduceLanguage && h['Accept-Language']) h['Accept-Language'] = 'en-US,en;q=0.9';
      if (s.blockAllCookies || (s.blockThirdPartyCookies && isThirdParty(d))) delete h['Cookie'];
    }
    cb({ requestHeaders: h });
  });

  ses.webRequest.onHeadersReceived((d, cb) => {
    const s = getS();
    const h = d.responseHeaders || {};
    if (/^https?:/i.test(d.url)) {
      if (s.blockAllCookies || (s.blockThirdPartyCookies && isThirdParty(d))) {
        for (const k of Object.keys(h)) if (k.toLowerCase() === 'set-cookie') delete h[k];
      }
      // turning scripts off for every site: an extra policy only ever makes a page stricter
      if (s.javascript === 'block' && (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame')) {
        const key = Object.keys(h).find(k => k.toLowerCase() === 'content-security-policy') || 'Content-Security-Policy';
        h[key] = (h[key] || []).concat("script-src 'none'");
      }
    }
    cb({ responseHeaders: h });
  });

  const group = p => p === 'media' ? 'media' : p === 'geolocation' ? 'geolocation' : p === 'notifications' ? 'notifications' : 'other';
  const safe = new Set(['clipboard-sanitized-write', 'fullscreen']);

  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (safe.has(permission)) return cb(true);
    const origin = (details && details.requestingUrl) || '';
    if (origin.startsWith('file:')) return cb(true);
    if (getS().permissions[group(permission)] === 'block') return cb(false);
    dialog.showMessageBox(getWin(), {
      message: `allow ${permission} for this site?`,
      detail: origin,
      buttons: ['allow', 'block'],
      defaultId: 1,
      cancelId: 1
    }).then(r => cb(r.response === 0)).catch(() => cb(false));
  });

  ses.setPermissionCheckHandler((wc, permission, origin) => {
    if (safe.has(permission)) return true;
    return !!origin && origin.startsWith('file:');
  });
}

async function applyProxy(ses, s) {
  if (s.proxyMode === 'off') await ses.setProxy({ mode: 'direct' });
  else if (s.proxyMode === 'custom' && s.proxyRules.trim()) await ses.setProxy({ mode: 'fixed_servers', proxyRules: s.proxyRules.trim() });
  else await ses.setProxy({ mode: 'system' });
}

function applyDns(s) {
  const server = s.secureDns === 'custom' ? s.secureDnsCustom : DOH[s.secureDns];
  if (s.secureDns === 'off' || !/^https:\/\//i.test(server || '')) {
    app.configureHostResolver({ secureDnsMode: 'off' });
  } else {
    app.configureHostResolver({ secureDnsMode: 'secure', secureDnsServers: [server] });
  }
}

function applySpell(ses, s) {
  try {
    ses.setSpellCheckerEnabled(!!s.spellcheck);
    if (s.spellcheck) ses.setSpellCheckerLanguages([s.spellLanguage]);
  } catch (e) { console.error('spellcheck:', e.message); }
}

function applyTheme(s) { nativeTheme.themeSource = s.theme; }

function applyWebrtc(wc, s) {
  wc.setWebRTCIPHandlingPolicy(s.webrtcProtect ? 'default_public_interface_only' : 'default');
}

module.exports = { setupSession, applyProxy, applyDns, applySpell, applyTheme, applyWebrtc, upgraded };
