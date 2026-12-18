// search engines and bangs (like !g or !yt). no electron needed here.
const ENGINES = {
  duckduckgo: { name: 'duckduckgo', url: 'https://duckduckgo.com/?q=%s', suggest: 'https://duckduckgo.com/ac/?q=%s&type=list' },
  google: { name: 'google', url: 'https://www.google.com/search?q=%s', suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s' },
  brave: { name: 'brave search', url: 'https://search.brave.com/search?q=%s', suggest: 'https://search.brave.com/api/suggest?q=%s' },
  bing: { name: 'bing', url: 'https://www.bing.com/search?q=%s', suggest: 'https://api.bing.com/osjson.aspx?query=%s' },
  startpage: { name: 'startpage', url: 'https://www.startpage.com/do/search?q=%s' },
  ecosia: { name: 'ecosia', url: 'https://www.ecosia.org/search?q=%s', suggest: 'https://ac.ecosia.org/autocomplete?q=%s&type=list' },
  qwant: { name: 'qwant', url: 'https://www.qwant.com/?q=%s' }
};

// a small set. duckduckgo has thousands more.
const BANGS = {
  g: 'https://www.google.com/search?q=%s',
  ddg: 'https://duckduckgo.com/?q=%s',
  b: 'https://www.bing.com/search?q=%s',
  yt: 'https://www.youtube.com/results?search_query=%s',
  w: 'https://en.wikipedia.org/wiki/Special:Search?search=%s',
  gh: 'https://github.com/search?q=%s',
  a: 'https://www.amazon.com/s?k=%s',
  maps: 'https://www.google.com/maps/search/%s',
  r: 'https://www.reddit.com/search/?q=%s',
  so: 'https://stackoverflow.com/search?q=%s',
  mdn: 'https://developer.mozilla.org/en-US/search?q=%s',
  npm: 'https://www.npmjs.com/search?q=%s',
  imdb: 'https://www.imdb.com/find?q=%s',
  tr: 'https://translate.google.com/?text=%s',
  img: 'https://duckduckgo.com/?iax=images&ia=images&q=%s'
};

function all(settings) {
  const out = { ...ENGINES };
  for (const e of settings.customEngines || []) out['custom:' + e.name] = e;
  return out;
}

function list(settings) {
  return Object.entries(all(settings)).map(([id, e]) => [id, e.name]);
}

function validEngine(name, url) {
  return typeof name === 'string' && name.trim().length > 0 && name.length < 40 &&
    typeof url === 'string' && /^https?:\/\/[^\s]+$/i.test(url) && url.includes('%s');
}

function searchUrl(text, settings) {
  const q = text.trim();
  if (settings.bangs) {
    const m1 = q.match(/^!(\w+)\s+(.+)$/);
    const m2 = q.match(/^(.+?)\s+!(\w+)$/);
    const bang = m1 ? m1[1] : m2 ? m2[2] : null;
    const term = m1 ? m1[2] : m2 ? m2[1] : null;
    if (bang && BANGS[bang.toLowerCase()]) return BANGS[bang.toLowerCase()].replace('%s', encodeURIComponent(term));
  }
  const engine = all(settings)[settings.searchEngine] || ENGINES.duckduckgo;
  return engine.url.replace('%s', encodeURIComponent(q));
}

function suggestUrl(settings) {
  const e = all(settings)[settings.searchEngine] || ENGINES.duckduckgo;
  return e.suggest || null;
}

// most suggestion apis answer with [query, [suggestion, ...]]
function parseSuggestions(json) {
  return Array.isArray(json) && Array.isArray(json[1]) ? json[1].filter(x => typeof x === 'string') : [];
}

module.exports = { suggestUrl, parseSuggestions, list, validEngine, searchUrl };
