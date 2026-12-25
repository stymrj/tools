/*!
 * PriceDrop Hunter for Flipkart
 * Runs in your own browser session as a bookmarklet or userscript.
 */
(function () {
  'use strict';
  const BUILD = { version: '1.0.1' };
  const RELEASE_URL = 'https://satyamraj.in/tools/flipkart/';
  function isNewerVersion(candidate, current) {
    const valid = /^\d+\.\d+\.\d+$/;
    if (typeof candidate !== 'string' || typeof current !== 'string' || !valid.test(candidate) || !valid.test(current)) return false;
    const incoming = candidate.split('.').map(Number), running = current.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (incoming[i] !== running[i]) return incoming[i] > running[i];
    return false;
  }
  const previous = window.__FKT__;
  if (previous) {
    const running = previous.build && previous.build.version;
    if (running === BUILD.version || isNewerVersion(running, BUILD.version)) { previous.toggle(); return; }
    // Older panel in this tab: replace it with this release.
    previous.destroy();
  }
  let retired = false;
  // The page's own window (a userscript sandbox wraps `window`).
  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ───────────────────────── Utils ─────────────────────────
  const $inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };

  // Prices arrive as numbers, formatted strings ("₹1,999"), or objects
  // ({discountedPrice}, {value}, {min,max} ranges). An object used to
  // stringify to "[object Object]", match no digits, and parse as ₹0, so
  // the item was dropped in normalise() — exactly the shape the deepest
  // discounts come in. price() takes the selling (lowest) value of a
  // range; priceHi() takes the highest value and is for MRP only.
  const price = v => { if (v == null) return 0; if (typeof v === 'number') return v; if (typeof v === 'object') { for (const k of ['discountedPrice', 'value', 'amount', 'min', 'max', 'text', 'defaultValue']) { const p = price(v[k]); if (p > 0) return p; } return 0; } const m = String(v).replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? +m[0] : 0; };
  const priceHi = v => { if (v == null) return 0; if (typeof v === 'number') return v; if (typeof v === 'object') { for (const k of ['value', 'amount', 'max', 'mrp', 'discountedPrice', 'min', 'text', 'defaultValue']) { const p = priceHi(v[k]); if (p > 0) return p; } return 0; } const m = String(v).replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? +m[0] : 0; };
  const guessBrand = t => (String(t).trim().split(/\s+/)[0] || '').replace(/[^\w&'-]/g, '');
  const EXCLUDED = [];
  const allowed = p => { const t = p.title.toLowerCase(); return !EXCLUDED.some(k => t.includes(k)); };
  const KWG = (id, name, kws) => ({ id, name, subs: kws.map(k => [k, k[0].toUpperCase() + k.slice(1)]) });

  // ───────────────────────── Catalogue ─────────────────────────
  // Each category is a search on Flipkart.
  const GROUPS = [
    KWG('phones', 'Mobiles & accessories', ['mobile phones', 'power bank', 'mobile charger', 'mobile cover', 'screen guard']),
    KWG('audio', 'Audio & wearables', ['true wireless earbuds', 'headphones', 'bluetooth speaker', 'smartwatch', 'soundbar']),
    KWG('computers', 'Computers', ['laptop', 'keyboard', 'pendrive', 'monitor', 'router']),
    KWG('appliances', 'TV & appliances', ['smart tv', 'mixer grinder', 'electric kettle', 'iron', 'ceiling fan']),
    KWG('home', 'Home & kitchen', ['bedsheet', 'curtain', 'cookware set', 'water bottle', 'wall clock']),
    KWG('men', 'Men’s fashion', ['men tshirt', 'men shirt', 'men jeans', 'men shoes', 'men watch']),
    KWG('women', 'Women’s fashion', ['kurti', 'saree', 'women dress', 'women footwear', 'handbag']),
    KWG('beauty', 'Beauty & grooming', ['face wash', 'shampoo', 'perfume', 'trimmer', 'lipstick']),
    KWG('kids', 'Kids & toys', ['toys', 'kids dress', 'school bag', 'kids shoes', 'diapers']),
    KWG('sports', 'Sports & bags', ['backpack', 'trolley bag', 'yoga mat', 'dumbbells', 'cricket bat'])
  ];
  // ───────────────────────── Reader ─────────────────────────
  // Flipkart has no "biggest discount" order either. Its search takes "50% or more" style filters and a top
  // price; every discount is worked out again here, and the panel filters by it. When the filters give
  // nothing, askStore() asks for the same words without them.
  function searchUrl(job, page) {
    const u = new URLSearchParams({ q: job.q });
    if (job.sorted) {
      const least = Math.min(80, Math.floor(store.minDisc / 10) * 10);
      if (least >= 10) u.append('p[]', 'facets.discount_range_v1%5B%5D=' + least + '%25+or+more');
      if (store.maxPrice) { u.append('p[]', 'facets.price_range.from=Min'); u.append('p[]', 'facets.price_range.to=' + store.maxPrice); }
    }
    if (page > 1) u.set('page', page);
    return 'https://www.flipkart.com/search?' + u;
  }
  const pctOf = v => { if (v == null) return 0; if (typeof v === 'number') return v; if (typeof v === 'object') return pctOf(v.value != null ? v.value : v.text); const m = String(v).match(/(\d+(?:\.\d+)?)\s*%/); return m ? +m[1] : 0; };
  const cleanImg = u => String(u || '').replace('{@width}', '312').replace('{@height}', '312').replace('{@quality}', '70').replace(/^http:/, 'https:');
  // Prices, link and discount are finished the same way for both page shapes.
  function product(title, brand, sell, mrp, pct, img, link, inStock, cat) {
    const path = String(link || '').replace(/^https?:\/\/[^/]+/, ''), itm = path.match(/\/p\/(itm[a-z0-9]+)/i)?.[1], pid = path.match(/[?&]pid=([A-Z0-9]+)/i)?.[1];
    title = String(title || '').trim().replace(/\s+/g, ' ');
    if (!title || !sell || !itm) return null;
    let disc = 0;
    if (mrp > sell) disc = Math.round((mrp - sell) / mrp * 100);
    else if (pct > 0 && pct < 100) { disc = Math.round(pct); mrp = Math.round(sell / (1 - disc / 100)); }
    else mrp = sell;
    return { id: pid || itm, title, brand: String(brand || guessBrand(title)), price: sell, mrp, disc, save: mrp - sell, img: cleanImg(img), url: 'https://www.flipkart.com' + path.split('?')[0] + (pid ? '?pid=' + pid : ''), inStock, cat };
  }
  // Shape 1: the data Flipkart embeds in the page.
  function fromState(v, cat) {
    const t = v.titles || {}, pr = v.pricing || {}, list = Array.isArray(pr.prices) ? pr.prices : [];
    // Clothing pages leave out finalPrice and MRP: there the crossed-out price is the old one and the rest is what you pay.
    const paid = list.filter(x => x && !x.strikeOff && x.priceType !== 'MRP').map(x => price(x.value)).filter(Boolean), old = list.filter(x => x && x.strikeOff).map(x => priceHi(x.value));
    const mrp = priceHi((list.find(x => x && x.priceType === 'MRP') || {}).value) || priceHi(pr.mrp) || Math.max(0, ...old);
    const brand = v.productBrand || t.superTitle || '', name = String(t.title || t.newTitle || '');
    return product(brand && !name.toLowerCase().includes(brand.toLowerCase()) ? brand + ' ' + name : name, brand, price(pr.finalPrice) || (paid.length ? Math.min(...paid) : 0), mrp, pctOf(pr.totalDiscount), v.media?.images?.[0]?.url, v.baseUrl || v.smartUrl,
      !/OUT_OF_STOCK/.test(v.availability?.displayState || ''), cat);
  }
  // Shape 2: the visible cards. Class names change with every Flipkart release, so only the text is used.
  function fromCard(card, cat) {
    const links = [...card.querySelectorAll('a[href*="/p/itm"]')]; if (!links.length) return null;
    const leaves = [...card.querySelectorAll('*')].filter(e => !e.children.length).map(e => e.textContent.trim()).filter(Boolean);
    const whole = [...card.querySelectorAll('div, span')].map(e => e.textContent.trim()).filter(s => /^₹\s?[\d,]+$/.test(s)).map(price);
    const sell = whole[0] || 0, mrp = whole.find(n => n > sell) || 0;
    const img = card.querySelector('img');
    const title = links.map(a => a.getAttribute('title')).find(Boolean) || img?.getAttribute('alt') || links.map(a => a.textContent.trim()).find(s => s && !/₹|%/.test(s));
    return product(title, '', sell, mrp, pctOf(leaves.find(s => /^\d{1,2}% off$/i.test(s))), img?.getAttribute('src'), links[0].getAttribute('href'), !/currently unavailable|sold out|out of stock/i.test(card.textContent), cat);
  }
  // Balanced-brace scan: the JSON object that starts at `from`, or null.
  function jsonAt(str, from) {
    let depth = 0, inStr = false;
    for (let i = from; i < str.length; i++) {
      const c = str[i];
      if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; }
      else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && !--depth) { try { return JSON.parse(str.slice(from, i + 1)); } catch (e) { return null; } }
    }
    return null;
  }
  function readPage(html, cat) {
    const items = [], seen = new Set(), add = p => { if (p && !seen.has(p.id)) { seen.add(p.id); items.push(p); } };
    const at = html.indexOf('window.__INITIAL_STATE__'), state = at < 0 ? null : jsonAt(html, html.indexOf('{', at));
    (function walk(o, d) {
      if (!o || typeof o !== 'object' || d > 24) return;
      if (o.titles && o.pricing) { add(fromState(o, cat)); return; }
      for (const k in o) walk(o[k], d + 1);
    })(state, 0);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!items.length) doc.querySelectorAll('div[data-id]').forEach(c => add(fromCard(c, cat)));
    items.more = items.length >= 10;
    if (!items.length && /are you a human|recaptcha|access denied|unusual traffic/i.test(doc.body.textContent + doc.title)) items.error = 'Flipkart refused the search and asked for a human check. Open flipkart.com in this tab, finish the check, then try again.';
    return items;
  }
  async function getPage(url, ctl) {
    for (let a = 0; ; a++) {
      if (ctl.stop) throw new Error('stopped');
      let r;
      try { r = await W.fetch(url, { credentials: 'include', headers: { accept: 'text/html' } }); }
      catch (e) { if (a < 2) { await sleep(900 * Math.pow(2, a)); continue; } throw new Error('Could not reach Flipkart. Check your connection'); }
      if (a < 2 && (r.status === 429 || r.status >= 500)) { await sleep(2500 * (a + 1)); continue; }
      if (r.status === 429) return { diag: 'rate' };
      if (r.status === 401 || r.status === 403) return { diag: 'auth' };
      if (!r.ok) return { error: r.status === 503 || r.status === 529 ? 'Flipkart refused the request (HTTP ' + r.status + '). Wait a few minutes, reload the store page, then try again.' : 'HTTP ' + r.status };
      return { html: await r.text() };
    }
  }
  async function fetchPage(job, page, ctl) {
    const got = await getPage(searchUrl(job, page), ctl);
    return got.html == null ? Object.assign([], { more: false }, got) : readPage(got.html, job.g.name + ' › ' + job.name);
  }
  const P = {
    key: 'fkt_v1', hostRe: /(^|\.)flipkart\.com$/,
    defaults: { groups: ['phones', 'audio', 'home'], depth: 3 },
    workers: 2, sweep: false, // a category here is a search too, so checking them after an empty search finds nothing new
    // Every category is a search for the biggest discounts, so it gets the same pauses and the same early stop as Auto search.
    jobs: st => { const jobs = []; for (const g of GROUPS) if (st.groups.includes(g.id)) for (const [q, n] of g.subs) jobs.push({ g, name: n, kind: 'search', search: true, auto: true, sorted: true, q }); return jobs; },
    fetchPage,
    noLocation: () => false, noLocMsg: '',
    locCheck: () => true,
    locUI: () => '',
    locInput: () => false
  };
  // Live data can only be read from the store's own site, inside your logged-in tab.
  const OFFSITE = !P.hostRe.test(location.hostname);

  const KEY = P.key;
  const defaults = Object.assign({
    theme: 'auto', view: 'grid', sort: 'score', minDisc: 30, maxPrice: 0, depth: 3,
    stockOnly: true, favs: [], hidden: [], list: {}, prices: {}, lastScan: 0, pin: ''
  }, P.defaults);
  let store;
  try { store = Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { store = Object.assign({}, defaults); }
  // A panel that has been replaced must not write its stale copy over the new panel's settings.
  const save = () => { if (retired) return; try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* quota/private mode */ } };
  store.groups = (store.groups || []).filter(id => GROUPS.some(g => g.id === id));
  if (!store.groups.length) store.groups = defaults.groups.slice();
  delete store.auto; // every scan is started by hand
  // v3: Hunter scans every category by itself and leads with the biggest discounts.
  if (store.v !== 3) { store.groups = GROUPS.map(g => g.id); store.sort = 'disc'; store.depth = (typeof P !== 'undefined' && P.defaults && P.defaults.depth) || 2; store.v = 3; save(); }

  // ───────────────────────── State ─────────────────────────
  const S = { products: new Map(), scanning: false, done: 0, total: 0, errors: 0, ctl: { stop: false },
    q: '', brand: '', cat: '', preset: '', pick: false, tgm: false, favOnly: false, newOnly: false, shown: 60, tab: 'best', panel: false, startedAt: 0, scannedOnce: false, diag: null, selfTest: null };

  // ───────────────────────── Scanner ─────────────────────────
  // Scan modes. Top discounts sweeps every category a couple of pages deep; Deep scan checks only the
  // picked categories at the chosen depth. Both run through this store's own jobs and fetchPage.
  const TOP_PAGES = 2;
  const allGroups = () => GROUPS.map(g => g.id);
  if (!['top', 'auto', 'deep'].includes(store.scanMode)) store.scanMode = store.lastScan ? 'deep' : 'top'; // people who already scan keep their categories and depth
  S.kw = '';
  // Typed search. A term sent to the store shows every match at any discount; the discount filter
  // is back as soon as it is changed, or on the next scan.
  const SEARCH_PAGES = 3;
  Object.assign(S, { searchTerm: '', sweep: false, anyDisc: false, anyPrice: false, keepFilters: false, draft: null });
  const minDiscNow = () => S.anyDisc ? 0 : store.minDisc;
  const maxPriceNow = () => S.anyPrice ? 0 : store.maxPrice;
  const searchActive = () => !!S.searchTerm && S.q.trim() === S.searchTerm;
  // Commas separate alternatives, spaces mean "and". A plural also matches its singular.
  const searchTerms = term => String(term || '').split(',').map(t => t.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 5);
  function matchesSearch(p, term) {
    const text = (p.title + ' ' + (p.brand || '')).toLowerCase(); // not the category: "Atta, Rice & Dals" would match everything in it
    return searchTerms(term).some(t => t.toLowerCase().split(' ').every(w => text.includes(w) || (w.length > 3 && w.endsWith('s') && text.includes(w.slice(0, -1)))));
  }
  const searchJobs = term => searchTerms(term).map(q => ({ g: { id: 'search', name: 'Search results' }, name: 'Search: ' + q, kind: 'search', search: true, q }));
  // A new scan drops the filters left over from the last search, and a new search drops every filter that could hide its results.
  function beginScan(keyword) {
    if (!keyword && searchActive() && !S.kw.trim()) S.q = '';
    S.searchTerm = keyword; S.sweep = false; S.anyDisc = S.anyPrice = !!keyword && !S.keepFilters; S.keepFilters = false;
    if (!keyword) return;
    S.q = keyword; S.tab = 'all';
    for (const k of ['brand', 'cat', 'drillCat', 'pack', 'unit', 'unitBase', 'priceBand', 'dealSignal', 'preset']) if (k in S) S[k] = '';
    S.favOnly = false; S.newOnly = false;
  }
  function searchStore(term) {
    const keyword = searchTerms(term).join(', ');
    if (!keyword) { toast('Type a product or brand to search'); return; }
    if (OFFSITE) { toast('Open ' + PLATFORM + ' to search live prices.'); return; }
    if (S.scanning) { toast('A scan is running. Stop it first, then search.'); return; }
    S.pick = false; S.tgm = false; sideOpen = false;
    return scan(keyword);
  }
  function scanPlan(keyword) {
    if (keyword) return { mode: 'search', depth: SEARCH_PAGES, st: store };
    if (store.scanMode === 'auto') return { mode: 'auto', depth: AUTO_PAGES, st: store };
    const top = store.scanMode === 'top';
    return { mode: store.scanMode, depth: top ? TOP_PAGES : store.depth, st: top ? Object.assign({}, store, { groups: allGroups() }) : store };
  }
  // Auto search: Hunter runs a list of everyday searches by itself, biggest discounts first.
  const AUTO_PAGES = 2, OWN_WORDS_MAX = 20;
  const AUTO_LISTS = [
    ['gadgets', 'Gadgets', ['earbuds', 'power bank', 'smartwatch', 'bluetooth speaker', 'charging cable', 'memory card', 'keyboard mouse combo']],
    ['kitchen', 'Kitchen', ['mixer grinder', 'pressure cooker', 'non stick tawa', 'lunch box', 'water bottle', 'knife set', 'storage containers']],
    ['home', 'Home', ['bedsheet', 'pillow', 'blanket', 'curtains', 'door mat', 'led bulb', 'extension board']],
    ['fashion', 'Clothing', ['tshirt', 'shirt', 'jeans', 'track pants', 'kurta', 'saree', 'jacket']],
    ['shoes', 'Shoes & bags', ['running shoes', 'sneakers', 'sandals', 'slippers', 'backpack', 'handbag', 'wallet']],
    ['care', 'Beauty & care', ['face wash', 'sunscreen', 'shampoo', 'body lotion', 'perfume', 'trimmer', 'hair dryer']],
    ['family', 'Kids & fitness', ['toys', 'diapers', 'school bag', 'yoga mat', 'dumbbells', 'skipping rope', 'cricket bat']],
    ['brands', 'Popular brands', ['boat', 'noise', 'puma', 'philips', 'prestige', 'milton', 'wildcraft']]
  ];
  if (!Array.isArray(store.autoLists)) store.autoLists = AUTO_LISTS.map(l => l[0]);
  if (typeof store.autoWords !== 'string') store.autoWords = '';
  const ownWords = () => store.autoWords.split(',').map(w => w.trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, OWN_WORDS_MAX);
  function autoJobs() {
    const jobs = [], seen = new Set();
    const add = (id, name, words) => {
      for (const q of words) {
        const key = q.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
        jobs.push({ g: { id, name }, name: q, kind: 'search', search: true, auto: true, sorted: true, q });
      }
    };
    add('own', 'Your searches', ownWords());
    for (const [id, name, words] of AUTO_LISTS) if (store.autoLists.includes(id)) add(id, name, words);
    return jobs;
  }
  // Refused, or no location set: every other search would end the same way, so stop asking.
  const EMPTY_LIMIT = 8;
  const blocks = error => /HTTP 4(01|03|29)|blocked|refused|rate-limited|No delivery|Sign in/i.test(error || '');
  // A bare status code says nothing to most people.
  const plainWhy = why => !/^(Search )?HTTP \d+$|^blocked$/.test(why) ? why : /429/.test(why) ? PLATFORM + ' is limiting requests. Wait a few minutes, then try again.'
    : PLATFORM + ' refused the request' + (/\d/.test(why) ? ' (' + why.replace('Search ', '') + ')' : '') + '. Reload the store page, sign in if it asks, then try again.';
  function stopAuto(queue, why) { queue.length = 0; if (scanInfo && !scanInfo.blocked) scanInfo.blocked = plainWhy(why); }
  // One page of a job. An auto search asks for the biggest discounts first, and in the store's own order if that gives nothing.
  async function askStore(job, page, ctl, ...rest) {
    if (job.auto) await sleep(250 + Math.random() * 350); // many searches in a row: leave a gap between them
    if (job.auto && ctl.stop) return Object.assign([], { more: false });
    const got = await loggedFetch(job, page, ctl, ...rest);
    if (!job.auto || !job.sorted || page > 1 || got.length || got.error || got.diag) return got;
    job.sorted = false;
    return loggedFetch(job, page, ctl, ...rest);
  }
  // After each page of an auto search: true when the next page is not worth asking for.
  function autoPageDone(job, items, queue) {
    if (items.length) scanInfo.any = job.found = true;
    const why = items.diag === 'auth' ? PLATFORM + ' refused the request. Reload the store page, sign in if it asks, then try again.'
      : items.diag === 'rate' ? PLATFORM + ' is limiting requests. Wait a few minutes, then try again.' : blocks(items.error) ? items.error : '';
    if (why) stopAuto(queue, why);
    return !!why || (job.sorted && items.length > 0 && Math.max(...items.map(p => p.disc)) < store.minDisc); // sorted by discount: the next page is lower still
  }
  function autoJobDone(job, queue) {
    if (job.found || scanInfo.any) return;
    scanInfo.empty = (scanInfo.empty || 0) + 1;
    if (scanInfo.empty >= EMPTY_LIMIT) stopAuto(queue, 'The first ' + EMPTY_LIMIT + ' searches returned nothing. Check your delivery location on ' + PLATFORM + ', then try again.');
  }
  // Scan options are a draft until Scan is pressed.
  const SCAN_PRESETS = [
    ['steals', 'Budget steals', '70%+ under ₹500', 70, 500, 'bag'],
    ['high', 'Biggest discounts', '80%+ off', 80, 0, 'tag'],
    ['wide', 'Wider search', '50%+ · any price', 50, 0, 'scan']
  ];
  const scanDraft = () => S.draft || (S.draft = { minDisc: store.minDisc, price: store.maxPrice, sort: store.sort, touched: false });
  function commitDraft() {
    const d = scanDraft();
    if (d.sort !== store.sort) S.tab = 'all'; // the Best deals tab has its own order
    Object.assign(store, { minDisc: d.minDisc, maxPrice: d.price, sort: d.sort });
    S.anyDisc = S.anyPrice = false; S.draft = null; save();
    return d.touched;
  }
  // Scan details: one row per category for the last scan.
  const scanLog = [];
  let scanRows = new Map();
  let scanInfo = null;
  async function loggedFetch(job, page, ...rest) {
    const name = String(job && job.name || 'Category');
    let row = scanRows.get(job);
    if (!row) { scanLog.push(row = { name, pages: 0, items: 0, error: '' }); scanRows.set(job, row); }
    try {
      const items = await P.fetchPage(job, page, ...rest);
      row.pages = Math.max(row.pages, page); row.items += (items && items.length) || 0;
      if (items && items.error) row.error = String(items.error);
      else if (items && items.diag === 'auth') row.error = 'Blocked or signed out (HTTP 401/403)';
      else if (items && items.diag === 'rate') row.error = 'Rate limited (HTTP 429)';
      return items;
    } catch (e) { row.error = String((e && e.message) || e); throw e; }
  }
  function scanDetailsUI() {
    if (!scanInfo) return '';
    const bad = scanLog.filter(r => r.error).length;
    return `<div><h4>${ic('info', 15)}Scan details</h4>
  <p class="note">${scanInfo.mode === 'search' ? 'Search' : scanInfo.mode === 'auto' ? 'Auto search' : scanInfo.mode === 'top' ? 'Top discounts' : 'Deep scan'} · up to ${scanInfo.depth} page${scanInfo.depth === 1 ? '' : 's'} each · ${scanLog.length} of ${scanInfo.jobs} ${scanInfo.mode === 'search' ? 'requests' : scanInfo.mode === 'auto' ? 'searches' : 'categories'} checked${bad ? ' · ' + bad + ' with problems' : ''}</p>
  <details class="scan-log"><summary>Pages and products per ${scanInfo.mode === 'auto' ? 'search' : 'category'}</summary>${scanLog.map(r => `<div class="${r.error ? 'bad' : ''}"><span>${esc(r.name)}</span><b>${r.pages} pg · ${r.items}</b>${r.error ? `<small>${esc(r.error)}</small>` : ''}</div>`).join('') || '<p class="note">Nothing fetched yet.</p>'}</details></div>`;
  }
  function debugReport() {
    return JSON.stringify({
      tool: 'Flipkart Deals', version: BUILD.version, page: location.origin + location.pathname, userAgent: navigator.userAgent,
      userscript: typeof GM_xmlhttpRequest === 'function', offsite: OFFSITE, time: new Date().toISOString(),
      scan: scanInfo ? Object.assign({ scanning: S.scanning, done: S.done, total: S.total, errors: S.errors }, scanInfo) : null,
      categories: scanLog,
      settings: { scanMode: store.scanMode, autoLists: store.autoLists, groups: store.groups, depth: store.depth, minDisc: store.minDisc, maxPrice: store.maxPrice, sort: store.sort, stockOnly: !!store.stockOnly },
      results: { products: S.products.size, shown: S.products.size ? filtered().length : 0, search: S.q, tab: S.tab }
    }, null, 2);
  }
  async function scan(keyword = '') {
    if (S.scanning) return;
    if (OFFSITE) { toast('Open ' + PLATFORM + ' to fetch live deals.'); return; }
    if (typeof captureUI === 'function') { autoScroll(); return; }
    const plan = scanPlan(keyword), jobs = keyword ? searchJobs(keyword) : plan.mode === 'auto' ? autoJobs() : P.jobs(plan.st);
    if (!jobs.length) { toast(plan.mode === 'auto' ? 'Pick a list or type your own searches' : 'Pick at least one category'); return; }
    scanLog.length = 0; scanRows = new Map(); scanInfo = { mode: plan.mode, depth: plan.depth, jobs: jobs.length, started: new Date().toISOString() };
    S.scanning = true; S.ctl = { stop: false }; S.done = 0; S.errors = 0; S.total = jobs.length; S.startedAt = Date.now();
    S.diag = { errors: [], emptyJobs: 0, totalJobs: jobs.length, rateLimited: false, auth: false }; S.scannedOnce = true;
    beginScan(keyword);
    S.products.clear(); S.shown = 60; render();
    const ctl = S.ctl, queue = jobs.slice();
    const runJob = async job => {
      let jobEmpty = true;
      try {
        for (let page = 1; page <= plan.depth && !ctl.stop; page++) {
          const items = await askStore(job, page, ctl);
          if (items.length) jobEmpty = false;
          if (items.diag === 'auth') S.diag.auth = true;
          if (items.diag === 'rate') S.diag.rateLimited = true;
          const fresh = ingest(items);
          scheduleRender();
          if (job.auto && autoPageDone(job, items, queue)) break;
          // Stop on the last page, or when a page adds nothing and does not promise more.
          if (items.more === false || (!fresh && items.more !== true)) break;
        }
      } catch (e) {
        if (job.auto && blocks(String((e && e.message) || e))) stopAuto(queue, String((e && e.message) || e));
        if (!ctl.stop) {
          S.errors++;
          const m = String((e && e.message) || e);
          S.diag.errors.push(job.name + ': ' + m);
          if (/429|rate limit/i.test(m)) S.diag.rateLimited = true;
          if (/401|403|signed out|session/i.test(m)) S.diag.auth = true;
        }
      }
      if (jobEmpty) S.diag.emptyJobs++;
      if (job.auto && !ctl.stop) autoJobDone(job, queue);
      S.done++; scheduleRender();
    };
    // The first request finds the right data centre; then the workers run in parallel.
    if (queue.length) await runJob(queue.shift());
    const worker = async () => { while (queue.length && !ctl.stop) await runJob(queue.shift()); };
    await Promise.all(Array.from({ length: (typeof P !== 'undefined' && P.workers) || 4 }, worker));
    // The store's own search gave nothing: look for the words in every category instead.
    if (keyword && P.sweep !== false && !S.products.size && !ctl.stop && !(P.locCheck && P.locCheck() === false) && !scanLog.some(r => /429/i.test(r.error))) {
      const more = P.jobs(Object.assign({}, store, { groups: allGroups() }));
      S.sweep = true; plan.depth = TOP_PAGES; ctl.depth = TOP_PAGES;
      S.total += more.length; scanInfo.jobs += more.length; scanInfo.checkedCategories = true;
      queue.push(...more); render();
      await Promise.all(Array.from({ length: P.workers || 4 }, worker));
    }
    S.scanning = false;
    recordPrices();
    store.lastScan = Date.now(); save(); render();
    notify();
    if (keyword) {
      const found = S.products.size;
      toast(ctl.stop && !(P.noLocation && P.noLocation()) ? 'Search stopped' : found ? found + (found === 1 ? ' result' : ' results') + ' for “' + keyword + '”' : 'Nothing found for “' + keyword + '”');
      return;
    }
    if (scanInfo.blocked) { toast((plan.mode === 'auto' ? 'Auto search' : 'Scan') + ' stopped. ' + scanInfo.blocked); return; }
    if (P.noLocation() && !S.products.size) { toast(P.noLocMsg); return; }
    if (!S.products.size && !ctl.stop) { toast('No deals found — reload flipkart.com and scan again, or lower Min discount.'); return; }
    toast(ctl.stop ? 'Scan stopped' : `Scan complete · ${S.products.size} products` + (S.errors ? ` · ${S.errors} failed` : ''));
  }

  // ── v2 diagnostics + self-test ────────────────────────────────────
  // Pure: why did a scan return 0 results? diag = {errors, emptyJobs,
  // totalJobs, rateLimited, auth}; opts = {platform, pincodeSaved}.
  function diagnoseEmpty(diag, opts) {
    opts = opts || {};
    const out = [];
    if (!diag) return out;
    if (diag.auth) out.push('The store refused the request (signed out or session expired) — reload ' + (opts.platform || 'the store') + ' and scan again.');
    if (diag.rateLimited) out.push('Rate-limited by the store (too many requests) — wait a few minutes before scanning again.');
    if (diag.errors && diag.errors.length) out.push(diag.errors.length + ' categor' + (diag.errors.length === 1 ? 'y' : 'ies') + ' failed to load: ' + diag.errors.slice(0, 3).join('; ') + (diag.errors.length > 3 ? '…' : ''));
    if (diag.emptyJobs && diag.emptyJobs === diag.totalJobs) out.push('Every category came back empty — the categories may genuinely have no deals at this discount, or the store is showing a different location.');
    if (opts.pincodeSaved === false) out.push('No pincode is saved on the store — set your delivery pincode on the store first, then scan again.');
    if (!out.length) out.push('No deals matched at the current minimum discount — lower the discount filter or pick more categories.');
    return out;
  }
  function diagView() {
    const reasons = diagnoseEmpty(S.diag, { platform: PLATFORM, pincodeSaved: typeof cromaPinSaved === 'function' ? cromaPinSaved() : undefined });
    const st = S.selfTest;
    return `<div class="check"><h3>No deals found — here is why</h3>${reasons.map(r => `<div class="ck no"><span>${ic('info', 15)}</span><div><b>${esc(r)}</b></div></div>`).join('')}${st ? `<div class="ck ${st.pass ? 'ok' : 'no'}"><span>${ic(st.pass ? 'check' : 'x', 15)}</span><div><b>Self-test: ${st.pass ? 'PASS' : 'FAIL'} — ${esc(st.summary)}</b><p>${esc(st.detail)}</p></div></div>` : ''}</div>`;
  }
  // Built-in self-test: runs the parser on small inline samples (no
  // network) and reports PASS/FAIL. Same checks run offline as
  // node test-results-tab.js.
  function runSelfTest() {
    const lines = [];
    let pass = 0, total = 0;
    const check = (name, ok) => { total++; if (ok) pass++; lines.push((ok ? '✓ ' : '✗ ') + name); };
    try {
      const item = (id, title, sell, mrp, off) => ({ productInfo: { value: { titles: { title }, pricing: { finalPrice: { value: sell }, prices: mrp ? [{ priceType: 'FSP', value: sell }, { priceType: 'MRP', value: mrp }] : [], totalDiscount: off }, media: { images: [] }, baseUrl: '/x/p/itm' + id + '?pid=PID' + id + '&lid=1' } } });
      const got = readPage('<script>window.__INITIAL_STATE__ = ' + JSON.stringify({ page: { slots: [item('a1', 'Self-Test Earbuds {black}', 499, 1999), item('a2', 'Test Shirt "Slim"', 300, 0, 70), item('a1', 'Self-Test Earbuds', 499, 1999)] } }) + ';</' + 'script>', 'Self-test');
      const cards = readPage('<div data-id="PID9"><a href="/y/p/itm9b?pid=PID9"><img alt="Test Bottle" src="https://example.com/b.jpg"></a><a href="/y/p/itm9b?pid=PID9"><div><div>₹150</div><div>₹<!-- -->600</div><div><span>75% off</span></div></div></a></div>', 'Self-test');
      const cloth = readPage('<script>window.__INITIAL_STATE__ = ' + JSON.stringify({ a: { titles: { superTitle: 'TESTWEAR', newTitle: 'Men Slim Fit Shirt' }, pricing: { prices: [{ priceType: 'FSP', value: 2000, strikeOff: true }, { priceType: 'SPECIAL_PRICE', value: 500, strikeOff: false }], totalDiscount: 75 }, media: { images: [{ url: 'http://example.com/a.jpg' }] }, baseUrl: '/z/p/itmc1?pid=PIDc1' } }) + ';</' + 'script>', 'Self-test');
      check('clothing prices and brand', cloth[0]?.price === 500 && cloth[0].mrp === 2000 && cloth[0].title === 'TESTWEAR Men Slim Fit Shirt' && cloth[0].img === 'https://example.com/a.jpg');
      check('page data parses (' + got.length + '/2)', got.length === 2);
      check('discount worked out from MRP (75%)', got[0]?.disc === 75);
      check('missing MRP uses the printed discount (70%)', got[1]?.disc === 70);
      check('product link built', got[0]?.url === 'https://www.flipkart.com/x/p/itma1?pid=PIDa1');
      check('visible cards parse when the page has no data', cards.length === 1 && cards[0].price === 150 && cards[0].mrp === 600 && cards[0].title === 'Test Bottle');
      check('human check is reported', /human check/.test(readPage('<title>Are you a human?</title>', '').error || ''));
    } catch (e) { lines.push('✗ self-test threw: ' + e.message); }
    S.selfTest = { pass: pass === total, summary: pass + '/' + total + ' checks passed', detail: lines.join(' · ') };
    render();
    toast(S.selfTest.pass ? 'Self-test PASS: ' + S.selfTest.summary : 'Self-test FAIL: ' + S.selfTest.summary);
    return S.selfTest;
  }

  // ───────────────────────── Filtering ─────────────────────────
  // Unit price: rupees per kg, litre or piece, read from the pack size in the title.
  const UNITS = { kg: ['kg', 1], kgs: ['kg', 1], g: ['kg', .001], gm: ['kg', .001], gms: ['kg', .001], gram: ['kg', .001], grams: ['kg', .001], l: ['L', 1], ltr: ['L', 1], litre: ['L', 1], liter: ['L', 1], ml: ['L', .001], pc: ['pc', 1], pcs: ['pc', 1], piece: ['pc', 1], pieces: ['pc', 1], unit: ['pc', 1], units: ['pc', 1] };
  function unitOf(t) {
    const m = String(t).toLowerCase().match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kgs?|gms?|grams?|g|ltr|litre|liter|l|ml|pcs?|pieces?|units?)\b/);
    if (!m || !UNITS[m[3]]) return null;
    const u = UNITS[m[3]], qty = (m[1] ? +m[1] : 1) * +m[2] * u[1];
    return qty > 0 ? { base: u[0], qty } : null;
  }
  const r1 = n => n < 10 ? '₹' + n.toFixed(1) : $inr(n);
  function unitLabel(p) {
    if (!p.unit) return '';
    const per = p.price / p.unit.qty;
    if (p.unit.base === 'pc') return r1(per) + ' per piece';
    return p.unit.qty < 1 ? r1(per / 10) + ' per 100' + (p.unit.base === 'kg' ? ' g' : ' ml') : r1(per) + ' per ' + p.unit.base;
  }
  const unitVal = p => p.unit ? p.price / p.unit.qty : 1e12;
  const PRESETS = {
    under99: ['Under ₹99', p => p.price <= 99],
    half: ['50% off or more', p => p.disc >= 50],
    big: ['Save ₹100+', p => p.save >= 100],
    drops: ['Price drops', p => !!p.was],
    lowest: ['Lowest ever', p => !!p.lowEver],
    value: ['Best value per kg / L', p => !!p.unit]
  };
  // Price history: a few points per product, kept only in this browser.
  store.hist = store.hist || {};
  store.favAt = store.favAt || {};
  function recordPrices() {
    const now = Date.now(), h = store.hist;
    S.products.forEach(p => {
      store.prices[p.id] = p.price;
      const a = h[p.id] || (h[p.id] = []), last = a[a.length - 1];
      if (!last || last[1] !== p.price || now - last[0] > 864e5) { a.push([now, p.price]); if (a.length > 10) a.shift(); }
    });
    const ks = Object.keys(h); if (ks.length > 2500) ks.slice(0, ks.length - 2500).forEach(k => delete h[k]);
    const ps = Object.keys(store.prices); if (ps.length > 6000) ps.slice(0, ps.length - 6000).forEach(k => delete store.prices[k]);
  }
  const score = p => p.disc + Math.min(30, p.save / 8);
  const SORTS = {
    score: ['Best deal', (a, b) => score(b) - score(a)],
    disc: ['Highest discount', (a, b) => b.disc - a.disc || b.save - a.save],
    save: ['Biggest saving ₹', (a, b) => b.save - a.save],
    pasc: ['Price: low → high', (a, b) => a.price - b.price],
    pdesc: ['Price: high → low', (a, b) => b.price - a.price],
    unit: ['Unit price: low → high', (a, b) => unitVal(a) - unitVal(b)],
    name: ['Name A–Z', (a, b) => a.title.localeCompare(b.title)]
  };
  function filtered() {
    const q = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const fav = new Set(store.favs), hid = new Set(store.hidden);
    const out = [];
    S.products.forEach(p => {
      if (hid.has(p.id)) return;
      if (store.stockOnly && !p.inStock) return;
      if (p.disc < minDiscNow()) return;
      if (maxPriceNow() && p.price > maxPriceNow()) return;
      if (S.brand && p.brand !== S.brand) return;
      if (S.tab === 'all' && S.cat && p.cat.split(' › ')[0] !== S.cat) return;
      if ((S.favOnly || S.tab === 'saved') && !fav.has(p.id)) return;
      if (S.newOnly && !p.isNew && !p.was) return;
      if (S.preset && !PRESETS[S.preset][1](p)) return;
      if (q.length && !searchActive()) { const t = (p.title + ' ' + (p.brand || '') + ' ' + p.cat).toLowerCase(); if (!q.every(w => t.includes(w))) return; }
      out.push(p);
    });
    return out.sort(S.preset === 'value' ? SORTS.unit[1] : SORTS[store.sort][1]);
  }

  // ───────────────────────── UI ─────────────────────────
  const PLATFORM = 'Flipkart';
  const STORE_URL = 'https://www.flipkart.com/';
  const host = document.createElement('div');
  host.id = 'fkm-host';
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;display:none';
  const root = host.attachShadow({ mode: 'open' });
  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    bag: '<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    eyeoff: '<path d="M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a17 17 0 0 1-2.2 3.2M6.6 6.6C3.6 8.6 2 12 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="m2 2 20 20"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
    send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
    scan: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    ext: '<path d="M14 3h7v7M10 14 21 3M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
    arrowdown: '<path d="M12 4v13M6.5 11.5 12 17l5.5-5.5"/><path d="M6 21h12"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'
  };
  const ic = (n, s) => `<svg class="i" viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
  const CSS = `
:host{all:initial}
*{box-sizing:border-box;margin:0}
.app{--bg:#f4f5f8;--sf:#fff;--sf2:#eef0f4;--tx:#101218;--mt:#5f6573;--bd:#e2e5eb;--pr:#d6204e;--pr2:#b81b43;--ac:#ff3f6c;--on:#111;--hd:#2162d8;--ok:#0b8a3d;--hot:#e0331f;
 position:absolute;inset:0;background:var(--bg);color:var(--tx);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",sans-serif;display:flex;flex-direction:column;-webkit-font-smoothing:antialiased}
.app.dark{--bg:#0d0f14;--sf:#161920;--sf2:#1e222b;--tx:#eef0f4;--mt:#9097a6;--bd:#2a2f3a;--pr:#ff6f8f;--pr2:#ff6f8f;--ok:#34c26b;--hot:#ff5a45}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:none}
.i{display:block;flex:none}
header{display:flex;align-items:center;gap:10px;padding:0 18px;height:68px;flex:none;background:var(--hd);color:#fff;position:relative;box-shadow:0 1px 0 rgba(0,0,0,.08)}
.logo{display:flex;align-items:center;gap:11px;white-space:nowrap;margin-right:6px}
.logo .mk{width:38px;height:38px;border-radius:11px;background:var(--ac);color:var(--on);display:grid;place-items:center;flex:none}
.logo b{display:block;font-weight:800;font-size:16px;letter-spacing:-.3px;line-height:1.15}
.logo small{display:flex;align-items:center;gap:6px;font-weight:600;font-size:12px;line-height:1.3;margin-top:2px}
.build-badge{display:inline-block;margin-left:7px;vertical-align:middle;background:var(--hib,var(--sf2));color:inherit;border-radius:99px;padding:2px 7px;font-size:10px;font-weight:700;line-height:1.3;white-space:nowrap}
.update-banner{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 14px;background:var(--sf);color:var(--tx);border-bottom:1px solid var(--bd);font-size:12px;font-weight:650}.update-banner .btn{width:auto;height:30px;padding:0 12px;font-size:12px}
.seg.modes{display:flex}.seg.modes button{flex:1;padding:0 6px;white-space:nowrap;justify-content:center;height:36px}
.scan-log summary{cursor:pointer;font-size:12px;font-weight:700;color:var(--mt);margin-top:8px}.scan-log div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 8px;padding:6px 0;border-bottom:1px solid var(--bd);font-size:12px}.scan-log div span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.scan-log div b{white-space:nowrap}.scan-log div small{flex-basis:100%;color:var(--hot)}.scan-log div.bad span{color:var(--hot)}
.plat{font-style:normal;background:#ffd43b;color:#111;font-weight:800;border-radius:6px;padding:1px 7px;font-size:11.5px;letter-spacing:.01em;white-space:nowrap}
.flag{font-size:10.5px;font-weight:800;background:rgba(255,255,255,.2);border-radius:5px;padding:0 6px;letter-spacing:.03em;text-transform:uppercase}
.search{flex:99;max-width:540px;min-width:140px;position:relative;display:flex;align-items:center}
.search .i{position:absolute;left:13px;color:#7a808c;pointer-events:none}
.search input{width:100%;height:42px;border:0;border-radius:12px;padding:0 92px 0 40px;background:#fff;color:#111;outline:0;font-size:14px;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.search input:focus{box-shadow:0 0 0 3px rgba(255,255,255,.35)}
.search input::placeholder{color:#8a8f9b}
.opt{display:block;margin-top:18px}.opt h5{font-size:12.5px;font-weight:700;color:var(--mt);margin:0 0 8px}.opt .fld{margin-top:10px}.opt h5+.fld{margin-top:0}.opt select{width:100%}
.ptiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.ptile{display:flex;align-items:center;gap:9px;text-align:left;padding:10px 12px;border:1px solid var(--bd);border-radius:14px;background:var(--sf)}.ptile .i{color:var(--pr);flex:none}.ptile b,.ptile small{display:block;line-height:1.3}.ptile b{font-size:13px}.ptile small{font-size:11.5px;color:var(--mt)}.ptile:hover,.ptile.on{border-color:var(--pr)}.ptile.on{background:var(--sel);box-shadow:inset 0 0 0 1px var(--pr)}
.setup{max-width:640px;margin:0 auto 20px;background:var(--sf);border:1px solid var(--bd);border-radius:20px;padding:22px 24px}.setup h3{margin:0 0 14px}.setup>.btn{margin-top:22px}.setup.warn{display:flex;gap:12px;align-items:flex-start}.setup.warn .i{color:var(--hot);flex:none}.setup.warn p{color:var(--mt);margin-top:3px}
.fld::placeholder{color:inherit;opacity:.75}
.search .go{position:absolute;right:4px;height:34px;padding:0 14px;border-radius:9px;background:#15181e;color:#fff;font-size:13px;font-weight:700}.search .go:hover{background:#2c313b}
.snote{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin:0 0 16px;color:var(--mt);font-size:13.5px}.snote b{color:var(--tx)}
.search kbd{position:absolute;right:10px;color:#7a808c;background:#f1f2f5;border:1px solid #e2e5eb}
.sp{flex:1}
.ib,.hb,.sb{height:42px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-weight:700;font-size:13.5px;white-space:nowrap;position:relative;transition:background .15s}
.ib{width:42px;background:rgba(255,255,255,.14);color:#fff}
.hb{padding:0 14px;background:rgba(255,255,255,.14);color:#fff}
.ib:hover,.hb:hover{background:rgba(255,255,255,.26)}
.sb{padding:0 16px;background:var(--ac);color:var(--on);font-weight:800}
.sb:hover{filter:brightness(.95)}
.sb.stop{background:#fff;color:#111}
.hb .n{background:var(--ac);color:var(--on);border-radius:99px;padding:0 7px;font-size:11px;font-weight:800;line-height:18px}
.dot{position:absolute;top:9px;right:9px;width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.45);box-shadow:0 0 0 2px var(--hd)}
.dot.on{background:#3ddc84}
.prog{position:absolute;left:0;bottom:0;height:3px;background:var(--ac);transition:width .3s}
.body{flex:1;display:flex;min-height:0}
aside{width:284px;flex:none;background:var(--sf);border-right:1px solid var(--bd);overflow:auto;padding:22px 20px 40px;display:flex;flex-direction:column;gap:28px}
aside h4{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;margin-bottom:12px}
aside h4 .i{color:var(--pr)}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--bd);background:var(--sf);border-radius:99px;padding:5px 12px;font-size:12.5px;font-weight:600;white-space:nowrap}
.chip:hover{border-color:var(--tx)}
.chip.on{background:var(--pr);border-color:var(--pr);color:#fff}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.row b{font-weight:800}
.fld{width:100%;height:38px;padding:0 12px;border:1px solid var(--bd);border-radius:10px;background:var(--bg);outline:0;font-weight:600}
.fld:focus,select:focus{border-color:var(--pr)}
.stack{display:flex;flex-direction:column;gap:8px}
input[type=range]{width:100%;accent-color:var(--pr);margin-top:4px}
input[type=checkbox]{accent-color:var(--pr);width:16px;height:16px}
.sw{display:flex;gap:10px;align-items:center;cursor:pointer;font-weight:500}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:var(--ac);color:var(--on);border-radius:12px;height:46px;font-weight:800;font-size:15px;width:100%}
.btn:hover{filter:brightness(.95)}
.btn.stop{background:var(--tx);color:var(--bg)}
.btn.ghost{background:var(--sf);color:var(--tx);border:1px solid var(--bd);height:40px;font-size:13.5px;width:auto;padding:0 16px}
.btn.ghost:hover{border-color:var(--tx);filter:none}
.btn.full{width:100%}
.note{color:var(--mt);font-size:12.5px;line-height:1.55}
.note b{color:var(--tx)}
.tgcard{border:1px solid var(--bd);border-radius:14px;padding:14px;background:var(--bg)}
.tgcard.on{border-color:var(--pr)}
main{flex:1;overflow:auto;padding:24px 28px 56px;min-width:0}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px}
.st{background:var(--sf);border:1px solid var(--bd);border-radius:14px;padding:14px 16px}
.st b{display:block;font-size:26px;font-weight:800;letter-spacing:-.8px;line-height:1.15}
.st span{color:var(--mt);font-size:12.5px;font-weight:600}
.st.hl{background:var(--pr);border-color:var(--pr);color:#fff}.st.hl span{color:rgba(255,255,255,.8)}
.tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:20px}
select{height:38px;border:1px solid var(--bd);border-radius:10px;background:var(--sf);padding:0 10px;outline:0;font-weight:600;max-width:190px}
.seg{display:inline-flex;background:var(--sf2);border-radius:10px;padding:3px}
.seg button{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;font-size:13px;font-weight:700;border-radius:8px;color:var(--mt)}
.seg button.on{background:var(--sf);color:var(--tx);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px}
.grid.list{grid-template-columns:1fr;gap:10px}
.card{background:var(--sf);border:1px solid var(--bd);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;position:relative;transition:transform .15s,box-shadow .15s}
.card:hover{transform:translateY(-3px);box-shadow:0 10px 24px rgba(16,18,24,.08)}
.card.oos .im,.card.oos .inf{opacity:.5}
.list .card{flex-direction:row}.list .card:hover{transform:none}
.list .im{width:110px;height:110px;flex:none;aspect-ratio:auto}
.im{aspect-ratio:1;background:var(--sf2) center/cover no-repeat;position:relative}
.dc{position:absolute;left:10px;top:10px;background:var(--ok);color:#fff;border-radius:8px;font-size:12px;font-weight:800;padding:3px 8px}
.dc.hot{background:var(--hot)}
.tg{position:absolute;left:10px;top:38px;display:inline-flex;align-items:center;gap:4px;background:var(--ac);color:var(--on);border-radius:6px;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.03em;padding:2px 7px}
.fv{position:absolute;top:8px;right:8px;width:34px;height:34px;border-radius:50%;background:#fff;color:#7a808c;display:grid;place-items:center;box-shadow:0 1px 4px rgba(0,0,0,.14)}
.fv:hover{color:var(--hot)}
.fv.on{color:var(--hot)}.fv.on svg{fill:currentColor}
.inf{padding:12px 14px 14px;display:flex;flex-direction:column;gap:3px;flex:1;min-width:0}
.ti{font-size:14px;font-weight:650;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--tx);text-decoration:none}
a.ti:hover{color:var(--pr)}
.ct{font-size:12px;color:var(--mt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pr{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-top:6px}
.pr b{font-size:21px;font-weight:800;letter-spacing:-.6px}
.pr s{color:var(--mt);font-size:13px}
.sv{font-size:12.5px;color:var(--ok);font-weight:700}
.sv i{font-style:normal;color:var(--hot)}
.was{font-size:12px;color:var(--mt)}
.acts{display:flex;gap:6px;margin-top:auto;padding-top:12px}
.acts button{flex:1;height:38px;border-radius:10px;font-size:13px;font-weight:800;background:var(--pr);color:#fff;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.acts button:hover{background:var(--pr2)}
.acts .add.in{background:var(--sf);color:var(--pr);box-shadow:inset 0 0 0 1.5px var(--pr)}
.acts .hide{flex:none;width:40px;background:var(--sf2);color:var(--mt)}
.acts .hide:hover{background:var(--bd);color:var(--tx)}
.empty{color:var(--mt);padding:80px 20px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:6px}
.empty .ei{width:56px;height:56px;border-radius:16px;background:var(--sf2);color:var(--pr);display:grid;place-items:center;margin-bottom:8px}
.empty b{display:block;color:var(--tx);font-size:18px;font-weight:800}
.drawer{position:absolute;top:0;right:0;bottom:0;width:min(420px,100%);background:var(--sf);display:flex;flex-direction:column;transform:translateX(105%);transition:transform .22s;z-index:5;box-shadow:-16px 0 40px rgba(0,0,0,.16)}
.drawer.open{transform:none}
.drawer header{gap:10px}
.drawer header b{flex:1;display:flex;align-items:center;gap:10px;font-size:17px;font-weight:800}
.dl{flex:1;overflow:auto;padding:6px 20px}
.li{display:flex;gap:12px;align-items:center;padding:14px 0;border-bottom:1px solid var(--bd)}
.li img{width:52px;height:52px;border-radius:10px;object-fit:cover;background:var(--sf2)}
.li div{flex:1;min-width:0;font-size:13px}.li .ti{-webkit-line-clamp:1;font-size:13.5px}
.li s{color:var(--mt);font-size:12px;margin-left:6px}
.qty{display:flex;align-items:center;gap:8px;font-weight:800}.qty button{width:30px;height:30px;border-radius:9px;background:var(--sf2);display:grid;place-items:center}
.df{padding:18px 20px;border-top:1px solid var(--bd);display:flex;flex-direction:column;gap:10px}
.df .tot{font-size:24px;font-weight:800;letter-spacing:-.6px}
.toast{position:absolute;left:50%;bottom:24px;transform:translateX(-50%) translateY(80px);background:var(--tx);color:var(--bg);padding:12px 18px;border-radius:12px;opacity:0;transition:.2s;pointer-events:none;z-index:9;max-width:90%;font-weight:600}
.toast.on{transform:translateX(-50%);opacity:1}
.menu-btn{display:none}
kbd{border:1px solid var(--bd);border-radius:5px;padding:0 5px;font-size:11px;font-weight:700}
.presets{display:flex;gap:6px;flex-wrap:wrap;margin:-4px 0 16px}
.presets .chip{padding:6px 13px}
.tg.low{background:var(--ok);color:#fff}
.up{font-size:12px;color:var(--mt);font-weight:600}
.hist{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--mt);font-weight:600;margin-top:2px}
.hist svg{flex:none}
.watch{background:var(--sf);border:1px solid var(--bd);border-radius:16px;padding:14px 16px;margin-bottom:18px}
.wh{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.wh b{display:flex;align-items:center;gap:8px;font-weight:800}.wh b .i{color:var(--hot);fill:var(--hot)}
.wh span{color:var(--mt);font-size:12.5px;font-weight:600}
.wl{display:flex;gap:10px;overflow-x:auto;padding-bottom:4px}
.mini{flex:none;width:230px;display:flex;gap:10px;align-items:center;border:1px solid var(--bd);border-radius:12px;padding:8px;text-decoration:none;color:inherit;background:var(--bg)}
.mini img{width:48px;height:48px;border-radius:9px;object-fit:cover;background:var(--sf2)}
.mini div{min-width:0;font-size:12.5px}.mini .ti{-webkit-line-clamp:1;font-size:13px}
.mini em{font-style:normal;font-weight:700;font-size:11.5px}.mini .dn{color:var(--ok)}.mini .upx{color:var(--hot)}.mini .eq{color:var(--mt)}
.check{max-width:520px;margin:40px auto;background:var(--sf);border:1px solid var(--bd);border-radius:20px;padding:24px}
.check h3{font-size:19px;font-weight:800;margin-bottom:14px;letter-spacing:-.3px}
.ck{display:flex;gap:12px;padding:10px 0;border-top:1px solid var(--bd)}
.ck>span{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;flex:none}
.ck.ok>span{background:color-mix(in srgb,var(--ok) 16%,var(--sf));color:var(--ok)}
.ck.no>span{background:color-mix(in srgb,var(--hot) 16%,var(--sf));color:var(--hot)}
.ck.q>span{background:var(--sf2);color:var(--mt)}
.ck b{font-weight:700}.ck p{color:var(--mt);font-size:12.5px;margin-top:2px}
.tabs{display:flex;align-items:center;gap:6px;margin-bottom:18px;flex-wrap:wrap}
.tabs button{height:38px;padding:0 16px;border-radius:99px;font-weight:800;font-size:13.5px;background:var(--sf);border:1px solid var(--bd);color:var(--mt)}
.tabs button.on{background:var(--tx);border-color:var(--tx);color:var(--bg)}
.live{display:inline-flex;align-items:center;gap:6px;margin-left:auto;font-size:12.5px;font-weight:700;color:var(--pr)}
.live .i{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.sec{margin-bottom:28px}
.sh{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
.sh h3{font-size:18px;font-weight:800;letter-spacing:-.3px}
.sh span{color:var(--mt);font-size:12.5px;font-weight:600}
.more{display:inline-flex;align-items:center;gap:5px;color:var(--pr);font-weight:800;font-size:13px;white-space:nowrap}
.hs{display:grid;grid-auto-flow:column;grid-auto-columns:210px;gap:14px;overflow-x:auto;padding-bottom:6px;scrollbar-width:thin}
.mob{display:none}
.picker{position:absolute;z-index:7;left:50%;top:50%;transform:translate(-50%,-50%);width:min(580px,calc(100% - 24px));max-height:calc(100% - 40px);display:flex;flex-direction:column;background:var(--sf);border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.3);overflow:hidden;animation:fade .15s}
.ph{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 20px;border-bottom:1px solid var(--bd)}
.ph b{display:block;font-size:18px;font-weight:800;letter-spacing:-.3px}.ph small{color:var(--mt);font-size:12.5px;font-weight:600}
.ib.soft{background:var(--sf2);color:var(--tx)}.ib.soft:hover{background:var(--bd)}
.pb{padding:18px 20px;overflow:auto}.pb .chip{padding:7px 13px;font-size:13px}
.pf{display:flex;gap:10px;padding:14px 20px calc(14px + env(safe-area-inset-bottom));border-top:1px solid var(--bd)}.pf .btn{flex:1;width:auto}.pf .btn.ghost{flex:0 0 auto;height:46px}
.btn[disabled]{opacity:.45;pointer-events:none}
.tgb .dot{top:7px;right:7px}
.tgt{display:flex;align-items:center;gap:12px}
.tgi{width:42px;height:42px;border-radius:12px;background:#229ed9;color:#fff;display:grid;place-items:center;flex:none}
.ph small.ok{color:var(--ok)}
.tgs{list-style:none;padding:0;margin:0 0 16px;counter-reset:t;display:flex;flex-direction:column;gap:14px}
.tgs li{counter-increment:t;position:relative;padding-left:40px;display:flex;flex-direction:column;gap:6px}
.tgs li:before{content:counter(t);position:absolute;left:0;top:-1px;width:28px;height:28px;border-radius:9px;background:var(--pr);color:#fff;font-weight:800;font-size:13px;display:grid;place-items:center}
.tgs b{font-weight:800}.tgs span{color:var(--mt);font-size:13px}
.tgs code{font:12px ui-monospace,Menlo,monospace;background:var(--sf2);border-radius:5px;padding:0 5px}
.tlink{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 13px;border-radius:99px;background:#229ed9;color:#fff;font-weight:700;font-size:12.5px;text-decoration:none}
.tlink:hover{background:#1c8bc0}
.scrim{position:absolute;inset:0;background:rgba(10,12,16,.45);z-index:4;animation:fade .2s}.scrim.side{display:none;z-index:3}@keyframes fade{from{opacity:0}}
.body{position:relative}
@media(max-width:900px){
 aside{position:absolute;z-index:4;top:0;bottom:0;left:0;transform:translateX(-105%);transition:transform .22s;width:min(320px,88%);box-shadow:16px 0 40px rgba(0,0,0,.16);padding:18px 16px 40px}
 aside.open{transform:none}.menu-btn{display:inline-flex}.mob{display:flex}.scrim.side{display:block}
 header{padding:10px 12px;gap:8px;height:auto;flex-wrap:wrap}
 .logo{margin-right:0;min-width:0;flex:1 1 0;overflow:hidden}.logo>div{min-width:0;overflow:hidden}header .sp{display:none}.logo>div>b,.logo .mk,.search kbd,.hb .lb,.sb .lb,[data-act=bell].ib,[data-act=theme].ib{display:none}.logo small{opacity:1}.plat{font-size:13px;padding:3px 9px}
 .logo b{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .ib,.hb,.sb{height:38px}.ib{width:38px}.hb,.sb{padding:0 11px}
 .search{order:9;flex-basis:100%;max-width:none;min-width:0}.search input{height:40px}
 main{padding:14px 12px 40px}
 .stats,.presets,.tools{display:flex;flex-wrap:nowrap;overflow-x:auto;margin-left:-12px;margin-right:-12px;padding:0 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
 .stats::-webkit-scrollbar,.presets::-webkit-scrollbar,.tools::-webkit-scrollbar{display:none}
 .stats{gap:8px;margin-bottom:12px}.st{flex:0 0 auto;min-width:118px;padding:10px 12px;border-radius:12px}.st b{font-size:18px}.st span{font-size:11.5px;white-space:nowrap}
 .presets{margin-top:0;margin-bottom:10px}.presets .chip{flex:0 0 auto}
 .tools{gap:6px;margin-bottom:14px}.tools select{flex:0 0 auto;height:36px;max-width:150px;font-size:13px}.tools .sp{display:none}.seg{flex:0 0 auto}
 .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 .tabs{flex-wrap:nowrap;overflow-x:auto;margin:0 -12px 14px;padding:0 12px;scrollbar-width:none}.tabs::-webkit-scrollbar{display:none}.tabs button{flex:0 0 auto;height:36px;padding:0 14px}.live{flex:0 0 auto}
 .hs{grid-auto-columns:46%;gap:10px;margin:0 -12px;padding:0 12px 6px;scrollbar-width:none}.hs::-webkit-scrollbar{display:none}
 .sh h3{font-size:16px}.sec{margin-bottom:22px}
 .card{border-radius:14px}.card:hover{transform:none;box-shadow:none}
 .inf{padding:10px 10px 12px}.ti{font-size:13px}.ct{font-size:11px}.pr b{font-size:17px}.pr s{font-size:12px}.sv,.up{font-size:11.5px}
 .acts button{height:34px;font-size:12px;gap:4px}.acts .hide{width:34px}
 .dc{font-size:11px;padding:2px 6px;left:8px;top:8px}.tg{left:8px;top:32px;font-size:9.5px}.fv{width:30px;height:30px;top:6px;right:6px}
 .list .im{width:88px;height:88px}
 .check{margin:20px 0;padding:18px}.setup{padding:18px 16px}.ptile{display:block;padding:9px}.ptile .i{display:none}.ptile b{font-size:12.5px}
 .picker{top:auto;bottom:0;left:0;transform:none;width:100%;max-height:88%;border-radius:20px 20px 0 0}
 .toast{bottom:calc(16px + env(safe-area-inset-bottom))}
}
/* store skin */
.app{--bg:#f1f3f6;--sf:#fff;--sf2:#f0f3f9;--tx:#212121;--mt:#5b6068;--bd:#dfe3ea;--pr:#2162d8;--pr2:#1a51b4;--ac:#ffe11b;--on:#111;--ok:#1a7f37;--hot:#c8420a;--sel:#e9f0fe;--hbg:#2162d8;--htx:#fff;--hmt:#dce7ff;--hib:#1a51b4;--mk:#ffe11b;--mkt:#111;--hsb:#ffe11b;--hsbt:#111}
.app.dark{--bg:#0e1218;--sf:#181d26;--sf2:#212835;--tx:#eef1f6;--mt:#a4adbb;--bd:#303a4a;--pr:#7fabff;--pr2:#a3c3ff;--ac:#ffe11b;--on:#111;--ok:#57cf7c;--hot:#ff8f5c;--sel:#1c2c4c;--hbg:#14305f;--htx:#f3f6fc;--hmt:#bccbe6;--hib:#21427a}
header{background:var(--hbg);color:var(--htx);border-bottom:0;box-shadow:0 2px 8px rgba(0,0,0,.14)}header .logo small,header .flag{color:var(--hmt)}header .flag{background:var(--hib)}header .logo .mk{background:var(--mk);color:var(--mkt)}header .ib,header .hb{background:var(--hib);color:var(--htx);border-color:transparent}header .ib:hover,header .hb:hover{background:var(--hib);filter:brightness(1.15)}header .search input{background:#fff;color:#111;border-color:transparent}header .search input:focus{background:#fff;border-color:var(--hsb)}header .sb{background:var(--hsb);color:var(--hsbt)}header .dot{box-shadow:none}
.card{border-radius:12px}
header .search input::placeholder{color:#5f6368;opacity:1}
.app.dark .dc{color:#0b0f14}
/* Tools: a pop-up, never a sidebar */
.app.dark{color-scheme:dark}
aside{position:absolute;z-index:6;inset:auto;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,calc(100% - 24px));max-height:calc(100% - 32px);padding:18px 20px 24px;gap:16px;border:0;border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.3);transition:none;visibility:hidden;scrollbar-width:thin;scrollbar-color:var(--bd) transparent}
aside.open{transform:translate(-50%,-50%);visibility:visible;box-shadow:0 24px 70px rgba(0,0,0,.3)}
aside>*{flex:none}.scrim.side{display:block;z-index:5}
aside>.toolhead,aside>.sidehead{position:sticky;top:-18px;z-index:1;margin:-18px -20px 0;padding:16px 20px 8px;background:var(--sf)}
.toolhead{display:flex;align-items:center;justify-content:space-between;gap:12px}.toolhead h3{font-size:18px}
@media(max-width:900px){aside,aside.open{left:0;top:auto;bottom:0;transform:none;width:100%;max-height:88%;border-radius:20px 20px 0 0;padding-bottom:calc(24px + env(safe-area-inset-bottom))}}
/* Filters above the deals */
.fbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 18px}.fbar select{width:auto;max-width:210px;height:38px}
.fchip{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 14px;border:1px solid var(--bd);border-radius:99px;background:var(--sf);font-size:13px;font-weight:600;white-space:nowrap;cursor:pointer;position:relative}
.fchip input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}.fchip:hover{border-color:var(--tx)}.fchip.on{border-color:var(--pr);background:var(--sel);color:var(--tx)}.fchip:focus-within{outline:2px solid var(--pr);outline-offset:2px}
@media(max-width:900px){.fbar{flex-wrap:nowrap;overflow-x:auto;margin:0 -12px 14px;padding:3px 12px;scrollbar-width:none}.fbar::-webkit-scrollbar{display:none}.fbar>*{flex:none}}
`;
  root.innerHTML = '<style>' + CSS + '</style><div class="app" id="app"></div>';
  const app = root.getElementById('app');

  let sideOpen = false;
  const groupChip = g => `<button class="chip ${store.groups.includes(g.id) ? 'on' : ''}" data-act="grp" data-id="${g.id}">${esc(g.name)}</button>`;
  function scanUI() {
    return `<div><h4>${ic('scan', 15)}Scan</h4>
  ${P.locUI(store, esc)}
  <p class="note" style="margin-top:6px">Top discounts, Auto search or a Deep scan of the categories you pick.</p></div>
 ${S.scanning ? `<button class="btn stop" data-act="stop">${ic('stop')}Stop scan</button>` : `<button class="btn" data-act="scan">${ic('scan')}Choose & scan</button><button class="btn ghost full" data-act="autosearch">${ic('search', 16)}Auto search</button>`}`;
  }
  // Asked before every scan: how to look, for what, and which deals to show. Also shown on the empty first screen.
  const optChip = (act, id, label, on) => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-id="${id}" aria-pressed="${on}">${label}</button>`;
  const wordBox = (key, label, placeholder, value, max) => `<input class="fld" data-in="${key}" type="text" enterkeyhint="search" autocomplete="off" aria-label="${label}" placeholder="${placeholder}" value="${esc(value)}" maxlength="${max}">`;
  function scanButton() {
    const mode = store.scanMode, n = mode === 'auto' ? autoJobs().length : store.groups.length;
    const label = mode === 'top' ? (S.kw.trim() ? 'Search' : 'Scan top discounts') : mode === 'auto' ? `Run ${n} ${n === 1 ? 'search' : 'searches'}` : `Scan ${n} ${n === 1 ? 'category' : 'categories'}`;
    return `<button class="btn" data-act="pstart" ${mode === 'top' || n ? '' : 'disabled'}>${ic('scan')}<span id="pgo">${label}</span></button>`;
  }
  function scanFields() {
    const mode = store.scanMode, d = scanDraft();
    const lists = AUTO_LISTS.map(([id, name]) => optChip('alist', id, esc(name), store.autoLists.includes(id))).join('');
    const pages = `<label class="row" style="margin-top:18px"><span>Pages per category</span><b>${store.depth}</b></label><input type="range" min="1" max="5" value="${store.depth}" data-in="depth">
  <p class="note" style="margin-top:4px">More pages find more deals but take longer.</p>`;
    return `<div class="seg modes" role="group" aria-label="Scan mode">${[['top', 'Top discounts'], ['auto', 'Auto search'], ['deep', 'Deep scan']].map(([id, label]) => `<button class="${mode === id ? 'on' : ''}" aria-pressed="${mode === id}" data-act="mode" data-v="${id}">${label}</button>`).join('')}</div>
  <p class="note" style="margin-top:10px">${mode === 'top' ? `Checks all ${GROUPS.length} categories, ${TOP_PAGES} pages each.` : mode === 'auto' ? `Runs these searches on ${esc(PLATFORM)} for you and collects the biggest discounts.` : 'Checks only the categories you pick, as deep as you want.'}</p>
  ${mode === 'auto' ? `<div class="opt" role="group" aria-label="Search lists"><h5>What to search</h5><div class="chips">${lists}</div>
  <div class="row" style="margin-top:8px;justify-content:flex-start;gap:6px"><button class="chip" data-act="alistall">Select all</button><button class="chip" data-act="alistnone">Clear</button></div>
  ${wordBox('autoWords', 'Your own searches, separated by commas', 'Your own, e.g. steel bottle, hdmi cable', store.autoWords, 400)}
  <p class="note" style="margin-top:4px">Separate with commas, up to ${OWN_WORDS_MAX}. Hunter remembers them.</p></div>` : ''}
  ${mode === 'deep' ? `<div class="opt" role="group" aria-label="Categories"><h5>Categories</h5><div class="chips">${GROUPS.map(groupChip).join('')}</div>
  <div class="row" style="margin-top:8px;justify-content:flex-start;gap:6px"><button class="chip" data-act="all">Select all</button><button class="chip" data-act="none">Clear</button></div>${pages}</div>` : ''}
  <div class="opt" role="group" aria-label="Presets"><h5>Presets</h5><div class="ptiles">${SCAN_PRESETS.map(([id, name, text, disc, max, icon]) => { const on = d.minDisc === disc && d.price === max; return `<button class="ptile ${on ? 'on' : ''}" data-act="spreset" data-id="${id}" aria-pressed="${on}">${ic(icon, 16)}<span><b>${name}</b><small>${text}</small></span></button>`; }).join('')}</div></div>
  <div class="opt" role="group" aria-label="Minimum discount"><h5>Discount</h5><div class="chips">${[...new Set([0, 30, 50, 60, 70, 80, d.minDisc])].sort((x, y) => x - y).map(v => optChip('sdisc', v, v ? v + '%+' : 'Any', d.minDisc === v)).join('')}</div></div>
  <div class="opt" role="group" aria-label="Maximum price"><h5>Price</h5><div class="chips">${[...new Set([0, 300, 500, 1000, 2000, d.price])].sort((x, y) => x - y).map(v => optChip('sprice', v, v ? 'Under ' + $inr(v) : 'Any price', d.price === v)).join('')}</div></div>
  <label class="opt"><h5>Sort</h5><select data-in="ssort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${d.sort === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
  ${mode === 'top' ? `<div class="opt"><h5>Looking for something?</h5>${wordBox('kw', 'Product or brand to search for', 'Product or brand, e.g. steel bottle', S.kw, 60)}
  <p class="note" style="margin-top:4px">Searches ${esc(PLATFORM)} for it, at any discount and price unless you tap one above. Leave empty to scan every category.</p></div>` : ''}`;
  }
  function pickerUI() {
    return `<div class="scrim" data-act="pclose" style="z-index:6"></div><div class="picker" role="dialog" aria-label="Choose what to scan">
 <div class="ph"><div><b>What should Hunter scan?</b><small>${esc(PLATFORM)}</small></div><button class="ib soft" data-act="pclose" title="Close">${ic('x')}</button></div>
 <div class="pb">${scanFields()}</div>
 <div class="pf"><button class="btn ghost" data-act="pclose">Cancel</button>${scanButton()}</div></div>`;
  }
  // The first screen: the same options, ready to start, and why the last scan came back empty.
  function setupUI() {
    const why = scanInfo && scanInfo.blocked ? { title: (scanInfo.mode === 'auto' ? 'Auto search' : 'Scan') + ' stopped', hint: scanInfo.blocked } : null;
    return `${why ? `<div class="setup warn" role="status">${ic('info', 20)}<div><b>${esc(why.title)}</b><p>${esc(why.hint)}</p></div></div>` : ''}${S.pick ? '' : `<section class="setup" aria-label="Scan options"><h3>Find deals</h3>${scanFields()}${scanButton()}</section>`}`;
  }
  function startScan() {
    const mode = store.scanMode;
    if (mode === 'deep' && !store.groups.length) { toast('Pick at least one category'); return; }
    if (mode === 'auto' && !autoJobs().length) { toast('Pick a list or type your own searches'); return; }
    const touched = commitDraft();
    if (mode === 'top' && S.kw.trim()) { S.keepFilters = touched; searchStore(S.kw); return; }
    if (mode !== 'deep' || searchActive()) { S.q = ''; S.kw = ''; }
    S.pick = false; render(); scan();
  }
  function openPicker() {
    if (OFFSITE) { toast('Open ' + PLATFORM + ' to fetch live deals.'); return; }
    if (typeof captureUI === 'function') { autoScroll(); return; }
    if (S.scanning) return;
    sideOpen = false; S.kw = S.q; S.draft = null; S.pick = true; render();
  }
  // Telegram setup, opened from the header.
  function tgModal() {
    const t = store.tg, ready = tgReady();
    const status = ready ? (t.on ? 'Connected · alerts on' : 'Connected · alerts off') : 'Not set up yet · about 2 minutes';
    return `<div class="scrim" data-act="tgclose" style="z-index:6"></div><div class="picker" role="dialog" aria-label="Telegram alerts">
 <div class="ph"><div class="tgt"><span class="tgi">${ic('send', 20)}</span><div><b>Telegram alerts</b><small class="${ready && t.on ? 'ok' : ''}">${status}</small></div></div><button class="ib soft" data-act="tgclose" title="Close">${ic('x')}</button></div>
 <div class="pb">
  <ol class="tgs">
   <li><b>Create a bot</b><span>Open BotFather, send <code>/newbot</code>, follow the prompts and copy the token.</span><a class="tlink" href="https://t.me/BotFather" target="_blank" rel="noopener">${ic('ext', 14)}Open @BotFather</a></li>
   <li><b>Press Start in your new bot</b><span>So it is allowed to message you.</span></li>
   <li><b>Get your chat ID</b><span>Userinfobot replies with a number: that is your chat ID.</span><a class="tlink" href="https://t.me/userinfobot" target="_blank" rel="noopener">${ic('ext', 14)}Open @userinfobot</a></li>
   <li><b>Paste both here</b>
    <input class="fld" type="password" data-in="tgToken" placeholder="Bot token" value="${esc(t.token)}" autocomplete="off">
    <input class="fld" data-in="tgChat" placeholder="Chat ID" value="${esc(t.chat)}" autocomplete="off" inputmode="numeric"></li>
  </ol>
  <div class="tgcard ${t.on ? 'on' : ''} stack">
   <label class="sw"><input type="checkbox" data-in="tgOn" ${t.on ? 'checked' : ''}> <b>Send deals to Telegram</b></label>
   <label class="row" style="margin-top:4px"><span>Alert from</span><b id="tgminv">${t.minDisc}% off</b></label><input type="range" min="20" max="90" step="5" value="${t.minDisc}" data-in="tgMin">
   <label class="sw"><input type="checkbox" data-in="tgDrops" ${t.drops ? 'checked' : ''}> Any price drop</label>
   <label class="sw"><input type="checkbox" data-in="tgWatch" ${t.watch ? 'checked' : ''}> Saved items that get cheaper</label>
  </div>
  <p class="note" style="margin-top:12px">Alerts go out after each scan. Each deal is sent once, and again only if it gets cheaper. If the test fails on this store, install the userscript. Your token stays in this browser.</p>
 </div>
 <div class="pf"><button class="btn ghost" data-act="tgtest">${ic('send', 16)}Send test</button><button class="btn" data-act="tgclose">Done</button></div></div>`;
  }
  function sidebar() {
    return `<aside class="${sideOpen ? 'open' : ''}" role="dialog" aria-label="Tools and settings">
 <div class="toolhead"><h3>Tools</h3><button class="ib soft" data-act="side" aria-label="Close tools">${ic('x', 18)}</button></div>
 <div class="mob" style="gap:8px;flex-wrap:wrap"><button class="chip" data-act="theme">${ic('moon', 14)}Theme</button><button class="chip" data-act="tgopen">${ic('send', 14)}Telegram ${store.tg.on && tgReady() ? 'on' : 'off'}</button></div>
 ${typeof captureUI === 'function' && !OFFSITE ? captureUI() : scanUI()}
 ${scanDetailsUI()}
 <div><h4>${ic('download', 15)}Export</h4><div class="chips"><button class="chip" data-act="csv">${ic('download', 14)}CSV</button><button class="chip" data-act="json">${ic('download', 14)}JSON</button><button class="chip" data-act="selftest">${ic('check', 14)}Self-test</button><button class="chip" data-act="copyall">${ic('copy', 14)}Copy top 20</button><button class="chip" data-act="debug">${ic('copy', 14)}Debug report</button><button class="chip" data-act="unhide">${ic('eyeoff', 14)}Unhide (${store.hidden.length})</button></div>
  <p class="note" style="margin-top:14px"><kbd>/</kbd> search &nbsp;<kbd>S</kbd> scan &nbsp;<kbd>Esc</kbd> close</p></div>
</aside>`;
  }
  function spark(p) {
    const pts = (store.hist[p.id] || []).map(x => x[1]);
    if (pts[pts.length - 1] !== p.price) pts.push(p.price);
    if (pts.length < 2) return '';
    const lo = Math.min(...pts), hi = Math.max(...pts), w = 64, h = 18, n = pts.length - 1;
    const xy = pts.map((v, i) => [Math.round(i / n * w), hi === lo ? h / 2 : Math.round(2 + (hi - v) / (hi - lo) * (h - 4))]);
    const last = xy[xy.length - 1];
    return `<div class="hist"><svg width="${w + 4}" height="${h}" viewBox="-2 0 ${w + 4} ${h}"><polyline points="${xy.map(a => a.join(',')).join(' ')}" fill="none" stroke="var(--pr)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="var(--pr)"/></svg>Low ${$inr(lo)} · high ${$inr(hi)}</div>`;
  }
  function offsiteCard() {
    return `<div class="check"><h3>Open ${esc(PLATFORM)} to see live deals</h3><p class="note" style="font-size:14px">PriceDrop Hunter reads live prices inside your own ${esc(PLATFORM)} tab, so it can only fetch deals there.</p><p class="note" style="font-size:14px;margin-top:8px"><b>Userscript installed?</b> Hunter opens by itself on the store. <b>Using the bookmark?</b> After the store opens, tap your PriceDrop Hunter bookmark again on that page.</p><a class="btn" href="${STORE_URL}#pricedrop" target="_blank" rel="noopener" style="margin-top:16px;text-decoration:none">${ic('ext')}Open ${esc(PLATFORM)}</a></div>`;
  }
  function checklist() {
    const capture = typeof captureUI === 'function';
    const loc = typeof fkLocCheck === 'function' ? fkLocCheck() : (typeof P !== 'undefined' && P.locCheck ? P.locCheck() : null);
    const rows = [
      [true, 'You are on ' + PLATFORM, ''],
      [loc, 'Delivery location set', loc === false ? 'Set your delivery address on ' + PLATFORM + ', then reopen Hunter.' : 'Make sure your delivery address is set on ' + PLATFORM + '.'],
      [typeof GM_xmlhttpRequest === 'function' ? true : null, 'Userscript installed', 'Optional. Recommended for reliable Telegram alerts.'],
      [tgReady() ? true : null, 'Telegram connected', 'Optional. Press Telegram in the top bar to connect your bot.']
    ];
    return `<div class="check"><h3>Before your first ${capture ? 'capture' : 'scan'}</h3>${rows.map(([ok, t, hint]) => `<div class="ck ${ok ? 'ok' : ok === false ? 'no' : 'q'}"><span>${ic(ok ? 'check' : ok === false ? 'x' : 'info', 15)}</span><div><b>${t}</b>${!ok && hint ? `<p>${hint}</p>` : ''}</div></div>`).join('')}<button class="btn" data-act="scan" style="margin-top:16px">${ic('scan')}${capture ? 'Auto-scroll page' : 'Scan deals'}</button></div>`;
  }
  function card(p, fav, qtyMap) {
    const inList = qtyMap[p.id];
    return `<article class="card ${p.inStock ? '' : 'oos'}">
 <div class="im" style="background-image:url('${esc(String(p.img).replace(/'/g, '%27'))}')">
  ${p.disc ? `<span class="dc ${p.disc >= 60 ? 'hot' : ''}">${p.disc}% OFF</span>` : ''}${p.isNew ? '<span class="tg">New</span>' : p.lowEver ? `<span class="tg low">${ic('star', 11)}Lowest ever</span>` : p.was ? `<span class="tg">${ic('arrowdown', 11)}Price drop</span>` : ''}
  <button class="fv ${fav ? 'on' : ''}" data-act="fav" data-id="${esc(p.id)}" title="${fav ? 'Saved' : 'Save'}">${ic('heart', 17)}</button></div>
 <div class="inf"><a class="ti" ${p.url ? `href="${esc(p.url)}" target="_blank" rel="noopener"` : ''}>${esc(p.title)}</a>
  <div class="ct">${esc(p.cat)}</div>
  <div class="pr"><b>${$inr(p.price)}</b>${p.save > 0 ? `<s>${$inr(p.mrp)}</s>` : ''}</div>
  <div class="sv">${[p.save > 0 ? 'Save ' + $inr(p.save) : '', p.inStock ? '' : '<i>Out of stock</i>'].filter(Boolean).join(' · ') || '&nbsp;'}</div>
  ${p.unit ? `<div class="up">${unitLabel(p)}</div>` : ''}
  ${spark(p)}
  <div class="acts"><button class="add ${inList ? 'in' : ''}" data-act="add" data-id="${esc(p.id)}">${inList ? ic('check', 16) + 'In list · ' + inList : ic('plus', 16) + 'Add to list'}</button><button class="hide" data-act="hide" data-id="${esc(p.id)}" title="Hide">${ic('eyeoff', 16)}</button></div></div></article>`;
  }
  const byDisc = (a, b) => b.disc - a.disc || b.save - a.save;
  function bestView(list) {
    if (!list.length) return '';
    const top = list.slice().sort(byDisc).slice(0, 12), fav = new Set(store.favs);
    const cats = new Map();
    for (const p of list) { const c = p.cat.split(' › ')[0]; if (!cats.has(c)) cats.set(c, []); cats.get(c).push(p); }
    const rows = [...cats.entries()].map(([c, ps]) => [c, ps.sort(byDisc)]).sort((x, y) => y[1][0].disc - x[1][0].disc);
    return `<section class="sec"><div class="sh"><h3>Biggest discounts right now</h3><span>${list.length} deals from ${cats.size} ${cats.size === 1 ? 'category' : 'categories'}</span></div>
  <div class="grid">${top.map(p => card(p, fav.has(p.id), store.list)).join('')}</div></section>
 ${rows.map(([c, ps]) => `<section class="sec"><div class="sh"><h3>${esc(c)}</h3><button class="more" data-act="seeall" data-id="${esc(c)}">See all ${ps.length}${ic('ext', 13)}</button></div>
  <div class="hs">${ps.slice(0, 10).map(p => card(p, fav.has(p.id), store.list)).join('')}</div></section>`).join('')}`;
  }
  const searchButton = q => `<button class="btn ghost" data-act="livesearch">${ic('search', 16)}Search ${esc(PLATFORM)} for “${esc(q)}”</button>`;
  // One line above the results: what they are, or how to get them.
  function searchNote(shown) {
    const q = S.q.trim();
    if (S.scanning) return S.searchTerm ? `<div class="snote" role="status"><span>${S.sweep ? `${esc(PLATFORM)} search returned nothing. Checking every category for` : `Searching ${esc(PLATFORM)} for`} <b>“${esc(S.searchTerm)}”</b>…</span></div>` : '';
    if (q && !searchActive()) return `<div class="snote">${S.products.size ? '<span>Filtering the products already loaded.</span>' : ''}${searchButton(q)}</div>`;
    if (!searchActive() || !S.products.size) return '';
    const hidden = S.products.size - shown;
    return `<div class="snote" role="status"><span>${S.products.size} result${S.products.size === 1 ? '' : 's'} for <b>“${esc(S.searchTerm)}”</b>${S.sweep ? ', found by checking every category' : ''}${hidden > 0 ? ` · ${hidden} hidden by your filters` : ''}</span></div>`;
  }
  function searchEmpty() {
    const error = (scanLog.find(r => r.error) || {}).error || '';
    const why = P.locCheck && P.locCheck() === false ? 'Set your delivery location on ' + PLATFORM + ' first, then search again.'
      : P.noLocation && P.noLocation() && P.noLocMsg ? P.noLocMsg : error ? 'Reason: ' + error : 'Check the spelling, or try a shorter word.';
    return `<div class="empty" role="status"><span class="ei">${ic('search', 26)}</span><b>Nothing found for “${esc(S.searchTerm)}”</b><span>${esc(why)}</span><div style="margin-top:12px">${searchButton(S.searchTerm)}</div></div>`;
  }
  // The filters: one row above the deals.
  function filterFields() {
    const opts = (values, now, label) => [...new Set([...values, now])].sort((a, b) => a - b).map(v => `<option value="${v}" ${v === now ? 'selected' : ''}>${label(v)}</option>`).join('');
    const tick = (key, label, on) => `<label class="fchip ${on ? 'on' : ''}"><input type="checkbox" data-in="${key}" ${on ? 'checked' : ''}>${on ? ic('check', 13) : ''}${label}</label>`;
    return `<select data-in="minDisc" aria-label="Minimum discount">${opts([0, 10, 20, 30, 40, 50, 60, 70, 80, 90], minDiscNow(), v => v ? v + '% off or more' : 'Any discount')}</select>
  <select data-in="maxPrice" aria-label="Maximum price">${opts([0, 300, 500, 1000, 2000, 5000], maxPriceNow(), v => v ? 'Up to ' + $inr(v) : 'Any price')}</select>
  ${tick('stockOnly', 'In stock', store.stockOnly)}${tick('newOnly', 'New or price dropped', S.newOnly)}${tick('favOnly', 'Saved only', S.favOnly)}`;
  }
  function mainView() {
    if (OFFSITE) return `<main id="main">${offsiteCard()}</main>`;
    if (searchActive() && !S.products.size && !S.scanning) return `<main id="main">${searchEmpty()}</main>`;
    if (!S.products.size && !S.scanning) return `<main id="main">${searchNote(0)}${S.scannedOnce && !scanInfo?.blocked && !S.ctl.stop ? diagView() : ''}${setupUI()}${store.lastScan ? '' : checklist()}</main>`;
    const list = filtered();
    const tabs = [['best', 'Best deals'], ['all', 'All deals'], ['saved', 'Saved' + (store.favs.length ? ' · ' + store.favs.length : '')]];
    const head = `<div class="tabs">${tabs.map(([k, l]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${l}</button>`).join('')}${S.scanning ? `<span class="live">${ic('scan', 14)}Scanning ${S.done}/${S.total}</span>` : ''}</div>`;
    let body, tools = '';
    if (S.tab === 'best') {
      body = bestView(list) || `<div class="empty"><span class="ei">${ic(S.scanning ? 'scan' : 'tag', 26)}</span><b>${S.scanning ? 'Finding the best deals…' : 'No deals at this discount'}</b>${S.scanning ? 'They appear here as each category comes in.' : 'Pick a lower discount above.'}</div>`;
    } else {
      const cats = [...new Set([...S.products.values()].map(p => p.cat.split(' › ')[0]))];
      const fav = new Set(store.favs);
      tools = S.tab === 'all' ? `
  <select data-in="cat"><option value="">All categories</option>${cats.map(c => `<option ${S.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
  <select data-in="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${store.sort === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>` : '';
      body = (list.length ? `<div class="grid ${store.view}">${list.slice(0, S.shown).map(p => card(p, fav.has(p.id), store.list)).join('')}</div>
   ${list.length > S.shown ? `<div style="text-align:center;margin-top:24px"><button class="btn ghost" data-act="more">Show more (${list.length - S.shown} left)</button></div>` : ''}`
        : `<div class="empty"><span class="ei">${ic(S.tab === 'saved' ? 'heart' : 'tag', 26)}</span><b>${S.tab === 'saved' ? 'Nothing saved yet' : 'Nothing matches'}</b>${S.tab === 'saved' ? 'Tap the heart on any deal to keep an eye on it.' : 'Try another category or a lower minimum discount.'}</div>`);
    }
    return `<main id="main">${head}<div class="fbar">${filterFields()}${tools}</div>${searchNote(list.length)}${body}</main>`;
  }
  function drawer() {
    const items = Object.entries(store.list).map(([id, q]) => [S.products.get(id) || store._cache && store._cache[id], q]).filter(x => x[0]);
    const tot = items.reduce((s, [p, q]) => s + p.price * q, 0), mrp = items.reduce((s, [p, q]) => s + p.mrp * q, 0);
    return `<div class="drawer ${S.panel ? 'open' : ''}"><header><b>${ic('bag', 20)}Shopping list</b><button class="hb" data-act="clearlist">Clear</button><button class="ib" data-act="closepanel" title="Close">${ic('x')}</button></header>
 <div class="dl">${items.length ? items.map(([p, q]) => `<div class="li"><img src="${esc(p.img)}" alt=""><div><a class="ti">${esc(p.title)}</a><b>${$inr(p.price * q)}</b><s>${$inr(p.mrp * q)}</s></div><div class="qty"><button data-act="dec" data-id="${esc(p.id)}">−</button>${q}<button data-act="inc" data-id="${esc(p.id)}">+</button></div></div>`).join('') : `<div class="empty"><span class="ei">${ic('bag', 26)}</span><b>Your list is empty</b>Tap “Add to list” on any deal.</div>`}</div>
 <div class="df"><div class="row"><span class="note">Total</span><span class="tot">${$inr(tot)}</span></div><div class="row"><span class="note">You save</span><b style="color:var(--ok);font-size:16px">${$inr(mrp - tot)}</b></div>
 <div class="row" style="gap:10px;margin-top:4px"><button class="btn ghost" style="flex:1" data-act="copylist">${ic('copy', 16)}Copy list</button><button class="btn" style="flex:1;height:40px;font-size:14px" data-act="openlinks">${ic('ext', 16)}Open all</button></div></div></div>`;
  }
  function render() {
    const dark = store.theme === 'dark' || (store.theme === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
    const keepScroll = (root.getElementById('main') || {}).scrollTop || 0;
    const sideScroll = (root.querySelector('aside') || {}).scrollTop || 0;
    const pbScroll = (root.querySelector('.pb') || {}).scrollTop || 0, redraw = !!root.querySelector('.picker');
    const pressed = root.activeElement && root.activeElement.matches && root.activeElement.matches('.pb [data-act],.setup [data-act]') ? Object.assign({}, root.activeElement.dataset) : null;
    const focused = root.activeElement && root.activeElement.dataset ? root.activeElement.dataset.in : null;
    const count = Object.values(store.list).reduce((a, b) => a + b, 0);
    const pct = S.total ? Math.round(S.done / S.total * 100) : 0;
    const capture = typeof captureUI === 'function' && !OFFSITE;
    app.className = 'app' + (dark ? ' dark' : '');
    app.innerHTML = `<header>
 <div class="logo"><span class="mk">${ic('arrowdown', 20)}</span><div><b>Flipkart Deals</b><span class="build-badge">v${BUILD.version}</span><small><i class="plat">${esc(PLATFORM)}</i>${OFFSITE ? '<span class="flag">Not on store</span>' : ''}</small></div></div>
 <form class="search" role="search">${ic('search', 17)}<input data-in="q" type="text" enterkeyhint="search" autocomplete="off" aria-label="Search ${esc(PLATFORM)}" placeholder="Search ${esc(PLATFORM)} for a product or brand" value="${esc(S.q)}">${OFFSITE || S.scanning ? '' : '<button type="submit" class="go">Search</button>'}</form><span class="sp"></span>
 ${capture ? '' : S.scanning ? `<button class="sb stop" data-act="stop">${ic('stop', 16)}<span class="lb">Stop</span></button>` : `<button class="sb" data-act="scan">${ic('scan', 16)}<span class="lb">Scan</span></button>`}
 <button class="hb" data-act="side" aria-label="Tools and settings" aria-expanded="${sideOpen}">${ic('sliders', 16)}<span class="lb">Tools</span></button>
 <button class="hb tgb" data-act="tgopen" title="Telegram alerts">${ic('send', 16)}<span class="lb">Telegram</span><span class="dot ${store.tg.on && tgReady() ? 'on' : ''}"></span></button>
 <button class="ib" data-act="theme" title="${dark ? 'Light' : 'Dark'} mode">${ic(dark ? 'sun' : 'moon')}</button>
 <button class="hb" data-act="panel" title="Shopping list">${ic('bag')}<span class="lb">List</span>${count ? `<span class="n">${count}</span>` : ''}</button>
 <button class="ib" data-act="close" title="Close (Esc)">${ic('x')}</button>${S.scanning ? `<div class="prog" style="width:${pct}%"></div>` : ''}</header>
 ${updateVersion ? `<div class="update-banner"><span role="status">Update available v${esc(updateVersion)}</span><button class="btn ghost" data-act="update">Reload</button></div>` : ''}
 <div class="body">${sideOpen ? '<div class="scrim side" data-act="side"></div>' : ''}${sidebar()}${mainView()}</div>${S.panel ? '<div class="scrim" data-act="closepanel"></div>' : ''}${drawer()}${S.pick ? pickerUI() : ''}${S.tgm ? tgModal() : ''}<div class="toast" id="toast"></div>`;
    const m = root.getElementById('main'); if (m) m.scrollTop = keepScroll;
    const a = root.querySelector('aside'); if (a) a.scrollTop = sideScroll;
    if (redraw) root.querySelectorAll('.picker,.scrim').forEach(el => { el.style.animation = 'none'; }); // fade in once, not on every tap
    const pb = root.querySelector('.pb'); if (pb) pb.scrollTop = pbScroll;
    if (pressed) { const el = [...root.querySelectorAll('.pb [data-act],.setup [data-act]')].find(x => x.dataset.act === pressed.act && x.dataset.id === pressed.id && x.dataset.v === pressed.v); if (el) el.focus({ preventScroll: true }); }
    if (focused === 'q') { const i = root.querySelector('[data-in=q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    else if (focused) root.querySelector('.fbar [data-in="' + focused + '"]')?.focus({ preventScroll: true });
  }
  let rq = 0;
  let choosing = 0; // a filter list is open until this time: do not redraw under it
  const scheduleRender = () => { if (rq) return; rq = setTimeout(() => { rq = 0; if (Date.now() < choosing) scheduleRender(); else render(); }, 250); };
  root.addEventListener('pointerdown', e => { choosing = e.target.closest && e.target.closest('.fbar select') ? Date.now() + 10000 : 0; });
  root.addEventListener('input', () => { choosing = 0; }, true);
  let tt;
  function toast(msg) {
    const t = root.getElementById('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3600);
  }
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg || 'Copied'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast(msg || 'Copied'); }
  }
  // JSON export of the currently filtered deals (CSV already exists).
  function jsonExport(list) {
    return JSON.stringify(list.map(p => ({ title: p.title, brand: p.brand, category: p.cat, price: p.price, mrp: p.mrp, discount: p.disc, saving: p.save, inStock: p.inStock, url: p.url })), null, 2);
  }
  function listText() {
    const lines = Object.entries(store.list).map(([id, q]) => { const p = S.products.get(id) || (store._cache && store._cache[id]); return p ? `- ${p.title} x${q}: ${$inr(p.price * q)}${p.url ? '\n  ' + p.url : ''}` : null; }).filter(Boolean);
    return lines.join('\n');
  }
  // Add products from any source (scan, passive capture) with price-history flags.
  function ingest(items) {
    let fresh = 0;
    for (const p of items) {
      if (!allowed(p) || S.products.has(p.id)) continue;
      if (S.sweep && !matchesSearch(p, S.searchTerm)) continue;
      const prev = store.prices[p.id];
      p.isNew = prev == null; p.was = prev != null && prev > p.price ? prev : 0;
      p.unit = unitOf(p.title);
      const hs = store.hist[p.id];
      if (hs && hs.length) {
        const ps = hs.map(x => x[1]), lo = Math.min(...ps), hi = Math.max(...ps);
        p.low = Math.min(lo, p.price); p.lowEver = p.price < lo || (p.price === lo && hi > lo);
      }
      S.products.set(p.id, p); fresh++;
    }
    return fresh;
  }

  // ───────────────────────── Telegram alerts ─────────────────────────
  store.tg = Object.assign({ on: false, token: '', chat: '', minDisc: 60, drops: true, watch: true }, store.tg || {});
  store.sent = store.sent || {};
  const tgReady = () => !!(store.tg.token && store.tg.chat);
  async function tgSend(text) {
    const url = 'https://api.telegram.org/bot' + store.tg.token + '/sendMessage';
    // Form encoding keeps this a simple request: a JSON body triggers a CORS preflight that Telegram does not answer.
    const data = new URLSearchParams({ chat_id: store.tg.chat, text, parse_mode: 'HTML', disable_web_page_preview: 'true' }).toString();
    // Userscript: GM_xmlhttpRequest is not limited by the shop's Content-Security-Policy.
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((res, rej) => GM_xmlhttpRequest({
        method: 'POST', url, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data,
        onload: r => { let j = {}; try { j = JSON.parse(r.responseText); } catch (e) { /* ignore */ } if (r.status === 200) res(); else rej(new Error(j.description || 'HTTP ' + r.status)); },
        onerror: () => rej(new Error('network error'))
      }));
    }
    let r;
    try { r = await W.fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: data }); }
    catch (e) { throw new Error('this site blocks direct requests to Telegram. Use the userscript version for alerts.'); }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.description || 'HTTP ' + r.status); }
  }
  const tgLine = p => `<b>${p.disc}% off</b> · ${esc(p.title.slice(0, 90))}\n${$inr(p.price)} <s>${$inr(p.mrp)}</s>${p.was ? ' · was ' + $inr(p.was) : ''}${p.url ? `\n<a href="${esc(p.url)}">Open on ${esc(PLATFORM)}</a>` : ''}`;
  async function notify() {
    if (retired) return; // a replaced panel must not send alerts it cannot record
    if (OFFSITE || !store.tg.on || !tgReady()) return;
    const fav = new Set(store.favs), out = [];
    S.products.forEach(p => {
      if (!p.inStock) return;
      const hit = p.disc >= store.tg.minDisc || (store.tg.drops && p.was) || (store.tg.watch && fav.has(p.id) && (p.was || store.favAt[p.id] > p.price));
      const last = store.sent[p.id];
      if (hit && (last == null || p.price < last)) out.push(p);
    });
    if (!out.length) return;
    out.sort(SORTS.score[1]);
    const top = out.slice(0, 12);
    const head = `<b>PriceDrop Hunter · ${esc(PLATFORM)}</b>\n${out.length} new deal${out.length > 1 ? 's' : ''}${out.length > top.length ? ', best ' + top.length + ' below' : ''}`;
    try {
      await tgSend(head + '\n\n' + top.map(tgLine).join('\n\n'));
      top.forEach(p => { store.sent[p.id] = p.price; });
      const ks = Object.keys(store.sent); if (ks.length > 4000) ks.slice(0, ks.length - 4000).forEach(k => delete store.sent[k]);
      save(); toast(`Sent ${top.length} deal${top.length > 1 ? 's' : ''} to Telegram`);
    } catch (e) { toast('Telegram: ' + e.message); }
  }
  const notifySoon = debounce(() => notify(), 4000);
  async function tgTest() {
    if (!tgReady()) { S.tgm = true; render(); toast('Paste your bot token and chat ID first'); return; }
    try { await tgSend(`<b>PriceDrop Hunter</b> is connected for ${esc(PLATFORM)}.\nDeals from ${store.tg.minDisc}% off will arrive here.`); toast('Test message sent. Check Telegram.'); }
    catch (e) { toast('Telegram: ' + e.message); }
  }
  // ───────────────────────── Events ─────────────────────────
  const reFilter = debounce(() => { S.shown = 60; render(); }, 150);
  root.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.in; if (!k) return;
    if (k === 'kw') { S.kw = e.target.value; const b = root.getElementById('pgo'); if (b) b.textContent = S.kw.trim() ? 'Search' : 'Scan top discounts'; return; }
    if (k === 'autoWords') { store.autoWords = e.target.value; save(); const b = root.getElementById('pgo'); if (b) { const n = autoJobs().length; b.textContent = `Run ${n} ${n === 1 ? 'search' : 'searches'}`; b.parentNode.disabled = !n; } return; }
    if (k === 'q') { S.q = e.target.value; reFilter(); return; }
    if (/^(minDisc|maxPrice|band|sort)$/.test(k)) S.draft = null; // the filters changed: the scan options start from them again
    if (k === 'maxPrice') S.anyPrice = false;
    if (P.locInput(k, e.target.value)) return;
    if (k === 'tgToken' || k === 'tgChat') { store.tg[k === 'tgToken' ? 'token' : 'chat'] = e.target.value.trim(); save(); return; }
    if (k === 'tgMin') { store.tg.minDisc = +e.target.value; save(); const b = root.getElementById('tgminv'); if (b) b.textContent = store.tg.minDisc + '% off'; return; }
    if (k === 'depth' || k === 'minDisc' || k === 'maxPrice') { if (k === 'minDisc') S.anyDisc = false; store[k] = +e.target.value; save(); S.shown = 60; render(); return; }
  });
  root.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.in; if (!k) return;
    if (k === 'kw' || k === 'autoWords') return;
    if (k === 'ssort') { scanDraft().sort = e.target.value; return; }
    if (k === 'sort') S.draft = null;
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'tgOn' || k === 'tgDrops' || k === 'tgWatch') {
      store.tg[{ tgOn: 'on', tgDrops: 'drops', tgWatch: 'watch' }[k]] = v; save(); render();
      if (k === 'tgOn' && v && !tgReady()) toast('Add your bot token and chat ID too');
      return;
    }
    if (k === 'stockOnly') { store.stockOnly = v; save(); }
    else if (k === 'sort') { store.sort = v; save(); }
    else if (k === 'favOnly') S.favOnly = v; else if (k === 'newOnly') S.newOnly = v;
    else if (k === 'cat') S.cat = v; else if (k === 'brand') S.brand = v;
    else return;
    S.shown = 60; render();
  });
  root.addEventListener('submit', e => {
    if (!e.target.matches('.search')) return;
    e.preventDefault();
    searchStore(S.q);
  });
  root.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.target.dataset && (e.target.dataset.in === 'kw' && S.kw.trim() || e.target.dataset.in === 'autoWords')) { e.preventDefault(); startScan(); }
  });
  root.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act, id = el.dataset.id;
    store._cache = store._cache || {};
    switch (a) {
      case 'close': api.hide(); break;
      case 'update': void reloadBuild(); break;
      case 'theme': store.theme = app.classList.contains('dark') ? 'light' : 'dark'; save(); render(); break;
      case 'side': sideOpen = !sideOpen; render(); root.querySelector(sideOpen ? 'aside [data-act=side]' : 'header [data-act=side]')?.focus({ preventScroll: true }); break;
      case 'panel': sideOpen = false; S.panel = !S.panel; render(); break;
      case 'closepanel': S.panel = false; render(); break;
      case 'grp': store.groups = store.groups.includes(id) ? store.groups.filter(x => x !== id) : store.groups.concat(id); save(); render(); break;
      case 'all': store.groups = GROUPS.map(g => g.id); save(); render(); break;
      case 'none': store.groups = []; save(); render(); break;
      case 'scan': openPicker(); break;
      case 'pstart':
        startScan(); break;
      case 'mode': if (['top', 'auto', 'deep'].includes(el.dataset.v)) store.scanMode = el.dataset.v; save(); render(); break;
      case 'autosearch': store.scanMode = 'auto'; save(); openPicker(); break;
      case 'alist': store.autoLists = store.autoLists.includes(id) ? store.autoLists.filter(x => x !== id) : store.autoLists.concat(id); save(); render(); break;
      case 'alistall': store.autoLists = AUTO_LISTS.map(l => l[0]); save(); render(); break;
      case 'alistnone': store.autoLists = []; save(); render(); break;
      case 'spreset': { const p = SCAN_PRESETS.find(x => x[0] === id); if (p) Object.assign(scanDraft(), { minDisc: p[3], price: p[4], touched: true }); render(); break; }
      case 'sdisc': Object.assign(scanDraft(), { minDisc: +id, touched: true }); render(); break;
      case 'sprice': Object.assign(scanDraft(), { price: +id, touched: true }); render(); break;
      case 'debug': copy(debugReport(), 'Debug report copied'); break;
      case 'pclose': S.pick = false; S.draft = null; render(); break;
      case 'livesearch': searchStore(S.q || S.searchTerm); break;
      case 'stop': S.ctl.stop = true; toast('Stopping…'); break;
      case 'autoscroll': if (typeof autoScroll === 'function') autoScroll(); break;
      case 'tgtest': tgTest(); break;
      case 'bell': case 'tgopen': sideOpen = false; S.pick = false; S.tgm = true; render(); break;
      case 'tgclose': S.tgm = false; render(); break;
      case 'selftest': runSelfTest(); break;
      case 'view': store.view = el.dataset.v; save(); render(); break;
      case 'more': S.shown += 60; render(); break;
      case 'fav':
        if (store.favs.includes(id)) { store.favs = store.favs.filter(x => x !== id); delete store.favAt[id]; }
        else { store.favs = store.favs.concat(id); const p = S.products.get(id); if (p) store.favAt[id] = p.price; }
        save(); render(); break;
      case 'preset': S.preset = S.preset === id ? '' : id; S.shown = 60; render(); break;
      case 'tab': S.tab = el.dataset.v; S.shown = 60; if (S.tab !== 'all') S.cat = ''; render(); { const m = root.getElementById('main'); if (m) m.scrollTop = 0; } break;
      case 'seeall': S.tab = 'all'; S.cat = id; S.shown = 60; render(); { const m = root.getElementById('main'); if (m) m.scrollTop = 0; } break;
      case 'hide': store.hidden.push(id); save(); render(); toast('Hidden — undo via Tools › Unhide'); break;
      case 'unhide': store.hidden = []; save(); render(); break;
      case 'add': store.list[id] = (store.list[id] || 0) + 1; { const p = S.products.get(id); if (p) store._cache[id] = p; } save(); render(); break;
      case 'inc': store.list[id]++; save(); render(); break;
      case 'dec': if (--store.list[id] <= 0) delete store.list[id]; save(); render(); break;
      case 'clearlist': store.list = {}; save(); render(); break;
      case 'copylist': copy(listText() || 'Empty list', 'List copied'); break;
      case 'openlinks': Object.keys(store.list).map(i => S.products.get(i)).filter(p => p && p.url).forEach(p => window.open(p.url, '_blank', 'noopener')); break;
      case 'copyall': copy(filtered().slice(0, 20).map(p => `${p.disc}% off · ${p.title} · ${$inr(p.price)} (MRP ${$inr(p.mrp)})${p.url ? '\n' + p.url : ''}`).join('\n'), 'Top 20 deals copied'); break;
      case 'csv': {
        const rows = [['Title', 'Brand', 'Category', 'Price', 'MRP', 'Discount %', 'Saving', 'In stock', 'URL']].concat(filtered().map(p => [p.title, p.brand, p.cat, p.price, p.mrp, p.disc, p.save, p.inStock, p.url]));
        const csv = rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
        const a2 = document.createElement('a'); a2.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a2.download = 'flipkart-deals.csv'; a2.click(); toast('CSV downloaded'); break;
      }
      case 'json': {
        const a3 = document.createElement('a'); a3.href = URL.createObjectURL(new Blob([jsonExport(filtered())], { type: 'application/json' })); a3.download = 'flipkart-deals.json'; a3.click(); toast('JSON downloaded'); break;
      }
    }
  });
  document.addEventListener('keydown', e => {
    if (retired) return;
    if (host.style.display === 'none') return;
    const typing = root.activeElement && /INPUT|SELECT/.test(root.activeElement.tagName);
    if (e.key === 'Escape' && S.pick) S.draft = null;
    if (e.key === 'Escape' && (S.pick || S.tgm)) { S.pick = false; S.tgm = false; render(); }
    else if (e.key === 'Escape') { if (S.panel || sideOpen) { S.panel = false; sideOpen = false; render(); } else if (typing) root.activeElement.blur(); else api.hide(); }
    else if (!typing && !e.metaKey && !e.ctrlKey) {
      if (e.key === '/') { e.preventDefault(); const i = root.querySelector('[data-in=q]'); i && i.focus(); }
      else if (e.key.toLowerCase() === 's') S.scanning ? (S.ctl.stop = true) : openPicker();
    }
    if (!typing || e.key === 'Escape') e.stopPropagation();
  }, true);

  // ───────────────────────── Public API ─────────────────────────
  let prevOverflow = '';
  // Floating button left on the store page while the panel is closed (drag it up or down).
  const HD = (CSS.match(/--hd:(#[0-9a-f]{3,8})/i) || [])[1] || '#2874f0';
  const fab = document.createElement('div');
  fab.style.cssText = 'all:initial;position:fixed;z-index:2147483646;right:14px;display:none';
  const fabRoot = fab.attachShadow({ mode: 'open' });
  fabRoot.innerHTML = `<style>
.f{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:9px;padding:7px 15px 7px 7px;border-radius:999px;background:${HD};color:#fff;font:800 15px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.28),0 0 0 2px rgba(255,255,255,.9);user-select:none;-webkit-user-select:none;touch-action:none;transition:transform .15s}
.f:hover{transform:translateY(-2px)}.f.drag{cursor:grabbing;transform:scale(1.04)}
.mk{width:34px;height:34px;border-radius:50%;background:#ffd43b;color:#111;display:grid;place-items:center}
.n{background:#ffd43b;color:#111;border-radius:99px;padding:3px 8px;font-size:12px}.n:empty{display:none}
.x{all:unset;position:absolute;top:-7px;left:-7px;width:20px;height:20px;border-radius:50%;background:#111;color:#fff;display:grid;place-items:center;font:700 12px/1 sans-serif;cursor:pointer;opacity:.85}
.x:hover{opacity:1}
</style><div style="position:relative"><button class="f" title="Open PriceDrop Hunter · drag to move"><span class="mk"><svg viewBox="0 0 16 16" width="18" height="18"><path d="M8 2.5v8M4.5 7.2 8 11l3.5-3.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 13.8h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>Deals<span class="n"></span></button><button class="x" title="Hide this button on this page" aria-label="Hide">×</button></div>`;
  const fabBtn = fabRoot.querySelector('.f');
  const placeFab = () => { fab.style.bottom = Math.max(8, Math.min(window.innerHeight - 64, +store.fabY || 88)) + 'px'; };
  let drag = null;
  fabBtn.addEventListener('pointerdown', e => { drag = { y: e.clientY, b: parseFloat(fab.style.bottom) || 24, moved: false }; try { fabBtn.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ } });
  fabBtn.addEventListener('pointermove', e => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 5) { drag.moved = true; fabBtn.classList.add('drag'); }
    if (drag.moved) { store.fabY = drag.b - dy; placeFab(); }
  });
  fabBtn.addEventListener('pointerup', () => {
    const moved = drag && drag.moved; drag = null; fabBtn.classList.remove('drag');
    if (moved) save(); else api.show();
  });
  fabRoot.querySelector('.x').addEventListener('click', () => { fab.remove(); });
  function updateFab() {
    const n = S.products.size ? filtered().length : 0;
    fabRoot.querySelector('.n').textContent = n ? String(n) : '';
  }
  let updateVersion = '', checkingUpdate = false, reloadingBuild = false;
  async function releaseFile(path) {
    const response = await fetch(RELEASE_URL + path + '?t=' + Date.now(), { cache: 'no-store' });
    if (!response.ok) throw new Error('Release unavailable');
    return response;
  }
  async function checkForUpdate() {
    if (checkingUpdate) return;
    checkingUpdate = true;
    try {
      const { version } = await (await releaseFile('version.json')).json();
      const newer = isNewerVersion(version, BUILD.version) ? version : '';
      if (!retired && newer !== updateVersion) {
        updateVersion = newer;
        if (host.style.display !== 'none') render();
      }
    } catch (e) { /* offline or blocked by the page */ }
    finally { checkingUpdate = false; }
  }
  async function reloadBuild() {
    if (reloadingBuild || !updateVersion) return;
    reloadingBuild = true;
    try {
      const code = await (await releaseFile('dist/deals.js')).text();
      if (retired) return;
      const incoming = code.match(/^\/\*! Flipkart Deals release: (\d+\.\d+\.\d+) \*\//)?.[1];
      if (!isNewerVersion(incoming, BUILD.version)) throw new Error('Release is not yet available');
      if (typeof GM_xmlhttpRequest === 'function') {
        new Function('window', 'GM_xmlhttpRequest', 'unsafeWindow', code)(window, GM_xmlhttpRequest, W);
      } else {
        (0, eval)(code);
      }
      if (!isNewerVersion(window.__FKT__?.build?.version, BUILD.version)) throw new Error('Release did not start');
    } catch (e) { if (!retired || !window.__FKT__) location.reload(); }
    finally { reloadingBuild = false; }
  }
  const api = {
    build: BUILD,
    search: q => Promise.resolve(searchStore(q)).then(() => [...S.products.values()]),
    destroy() {
      retired = true;
      try { if (S.scanning && S.ctl) { S.ctl.stop = true; if (S.ctl.abort) S.ctl.abort(); } } catch (e) { /* scan already over */ }
      clearTimeout(rq); clearTimeout(tt);
      if (typeof smartTimer !== 'undefined') clearInterval(smartTimer);
      if (host.style.display !== 'none') document.documentElement.style.overflow = prevOverflow;
      host.remove(); fab.remove(); delete window.__FKT__;
    },
    show() { void checkForUpdate(); fab.style.display = 'none'; host.style.display = 'block'; if (!OFFSITE && !S.scanning && !S.products.size && typeof captureUI !== 'function') setTimeout(openPicker, 300); prevOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden'; render(); },
    hide() { host.style.display = 'none'; document.documentElement.style.overflow = prevOverflow; updateFab(); placeFab(); fab.style.display = 'block'; },
    toggle() { host.style.display === 'none' ? api.show() : api.hide(); }
  };
  window.__FKT__ = api;
  console.log('[Flipkart Deals] v' + BUILD.version);
  document.body.appendChild(host);
  document.body.appendChild(fab);
  api.show();
  if (typeof P !== 'undefined' && P.install && !OFFSITE) P.install(ingest);
})();
