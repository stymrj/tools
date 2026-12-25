// Browser test for the tools kept in this repo: runs each built panel on a simulated store page.
// No request leaves the computer. Run: node test.js   (needs Playwright; SHOTS=<folder> saves screenshots)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS || '';

// Every search page has discounts of 85, 72, 55 and 10 percent, at 150, 280, 450 and 900 rupees.
const OFFS = [85, 72, 55, 10];
const get = (word, pages = 1) => (url, req) => { const u = new URL(url), q = u.searchParams.get(word); return q ? { q, page: +(u.searchParams.get('page') || pages) } : null; };
// Low-discount products that fill a page, for stores where a full page means there is another one.
const filler = n => Array.from({ length: n }, (_, i) => ['low ' + i, 990]);
const goods = (word, page, more = 0) => OFFS.map((d, i) => [`${word} item ${page}${i}`, 1000 - 10 * d]).concat(filler(more));
const code = s => s.replace(/\W/g, '');
const amazon = {
  win: '__AMZ__', url: 'https://www.amazon.in/', read: get('k'), link: /^https:\/\/www\.amazon\.in\/dp\/B0/, requests: 4, store: 'Amazon', filter: /[?&]pct-off=50-/,
  page: (word, page) => '<html><body>' + OFFS.map((d, i) => `<div data-asin="B0${(word.replace(/\W/g, '') + 'XXXXXXX').slice(0, 6).toUpperCase()}${page}${i}" data-component-type="s-search-result"><h2><span>${word} item ${page}${i}</span></h2><span class="a-price"><span class="a-offscreen">₹${1000 - 10 * d}</span></span><span class="a-price a-text-price" data-a-strike="true"><span class="a-offscreen">₹1,000</span></span></div>`).join('')
    + (page < 9 ? '<a class="s-pagination-item s-pagination-next" href="#">Next</a>' : '') + '</body></html>',
  empty: '<html><body>No results</body></html>', refused: '<html><body>Enter the characters you see below</body></html>', why: /robot check/i
};
const card = (id, title, price, mrp) => ({ productInfo: { value: { titles: { title }, pricing: { finalPrice: { value: price }, prices: [{ priceType: 'MRP', value: mrp }] }, media: { images: [] }, baseUrl: `/x/p/itm${id}?pid=PID${id}`, availability: { displayState: 'IN_STOCK' } } } });
const flipkart = {
  win: '__FKT__', url: 'https://www.flipkart.com/', read: get('q'), link: /^https:\/\/www\.flipkart\.com\/x\/p\/itm/, requests: 3, store: 'Flipkart', filter: /discount_range_v1%255B%255D%3D50%2525%2Bor%2Bmore/,
  page: (word, page) => {
    const id = word.replace(/\W/g, '') + page;
    // Odd words come as embedded data, even ones as visible cards only: both shapes are in use.
    if (word.length % 2) return `<html><body><script>window.__INITIAL_STATE__ = ${JSON.stringify({ a: { slots: OFFS.map((d, i) => card(id + i, `${word} item ${page}${i}`, 1000 - 10 * d, 1000)).concat(Array.from({ length: 8 }, (_, i) => card(id + 'x' + i, word + ' low ' + i, 990, 1000))) } })};</script></body></html>`;
    return '<html><body>' + OFFS.map((d, i) => `<div data-id="P${id}${i}"><a href="/x/p/itm${id}${i}?pid=P${id.toUpperCase()}${i}" title="${word} item ${page}${i}"><img alt="" src=""></a><div>₹${1000 - 10 * d}</div><div>₹1,000</div><span>${d}% off</span></div>`).join('') + '</body></html>';
  },
  empty: '<html><body>Sorry, no results found!</body></html>', refused: '<html><head><title>Are you a human?</title></head><body></body></html>', why: /human check/i
};

const BLOCK_PAGE = '<html><head><title>Access Denied</title></head></html>';
const ajio = {
  win: '__AJO__', url: 'https://www.ajio.com/', store: 'Ajio', filter: /discount-desc/, link: /^https:\/\/www\.ajio\.com\/x\/p\//, requests: 4,
  read: url => { const u = new URL(url); return u.pathname === '/api/search' ? { q: u.searchParams.get('text'), page: +u.searchParams.get('currentPage') + 1 } : null; },
  page: (word, page) => JSON.stringify({ products: goods(word, page).map(([name, value]) => ({ code: code(name), name, url: '/x/p/' + code(name), fnlColorVariantData: { brandName: 'Brand' }, images: [], price: { value }, wasPriceData: { value: 1000 } })), pagination: { currentPage: page - 1, totalPages: 9 } }),
  empty: '{"products":[],"pagination":{"currentPage":0,"totalPages":0}}', refused: BLOCK_PAGE, why: /sent a web page instead/i
};
const nykaa = {
  win: '__NYK__', url: 'https://www.nykaa.com/', store: 'Nykaa', filter: /sort=discount/, link: /^https:\/\/www\.nykaa\.com\/x\/p\/\d+$/, requests: 4,
  read: url => { const u = new URL(url); return u.pathname === '/search/result/' ? { q: u.searchParams.get('q'), page: +(u.searchParams.get('page_no') || 1) } : null; },
  page: (word, page) => { const list = goods(word, page, 8).map(([name, price]) => { const id = [...(name + page)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1e9, 7); return { productId: String(id), name, brandName: ['Brand'], price, mrp: 1000, slug: 'x/p/' + id, inStock: true }; });
    return `<html><body><script>window.__PRELOADED_STATE__ = ${JSON.stringify({ searchListingPage: { listingData: { products: list } } })}</script></body></html>`; },
  empty: '<html><body><script>window.__PRELOADED_STATE__ = {"searchListingPage":{"listingData":{"products":[]}}}</script></body></html>', refused: BLOCK_PAGE, why: /Nykaa refused the search/i
};
const meesho = {
  win: '__MSO__', url: 'https://www.meesho.com/', store: 'Meesho', filter: null, link: /^https:\/\/www\.meesho\.com\/x\/p\/[a-z0-9]+$/, requests: 4, low: true,
  read: (url, req) => { if (!/\/api\/v1\/products\/search$/.test(url) || req.method() !== 'POST') return null; const b = req.postDataJSON(); return { q: b.query, page: b.page, cursor: b.cursor }; },
  page: (word, page) => JSON.stringify({ cursor: 'c' + page, catalogs: goods(word, page, 8).map(([name, v]) => ({ hero_pid: 1e8 + [...(name + page)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1e8, 7), name, slug: 'x', min_product_price: v, original_price: v > 800 ? undefined : 1000 })) }),
  empty: '{"catalogs":[]}', refused: BLOCK_PAGE, why: /sent a web page instead/i
};
const dmart = {
  win: '__DMT__', url: 'https://www.dmart.in/', store: 'DMart', filter: /sortBy=6/, link: /^https:\/\/www\.dmart\.in\/product\/x$/, requests: 2, pin: '400053',
  read: url => { const u = new URL(url), m = u.pathname.match(/\/v3\/(?:search|plp)\/(.+)$/); return m ? { q: decodeURIComponent(m[1]), page: +u.searchParams.get('page'), shop: u.searchParams.get('storeId') } : null; },
  other: url => { const pin = (url.match(/pincodes\/search\/(\d+)/) || [])[1]; return pin ? JSON.stringify({ StorePincodeDetails: pin === '400053' ? [{ Area: 'Andheri (W)', StoreId: '10151', Pincode: pin }] : [] }) : null; },
  page: (word, page) => JSON.stringify({ products: goods(word, page).map(([name, v]) => ({ name, manufacturer: 'Brand', seo_token_ntk: 'x', sKUs: [{ skuUniqueID: code(name), name: name + ' : 1 kg', priceSALE: v + '.00', priceMRP: '1000.00', invStatus: '2', buyable: 'true' }] })) }),
  empty: '{"products":[]}', refused: BLOCK_PAGE, why: /sent a web page instead/i
};
const STORES = { amazon, flipkart, ajio, nykaa, meesho, dmart };
const ONLY = process.argv.slice(2); // node test.js dmart ajio: only these

(async () => {
  const browser = await chromium.launch(), lines = [];
  const say = (name, ok, extra) => lines.push((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' :: ' + String(extra === undefined ? '' : extra).slice(0, 260)));
  const open = async (id, T, mode, viewport) => {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1280, height: 860 } }), p = await ctx.newPage(), seen = [], errs = [];
    p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
    await p.route('**/*', r => {
      const u = r.request().url(), html = body => r.fulfill({ contentType: body[0] === '{' ? 'application/json' : 'text/html', headers: { 'access-control-allow-origin': new URL(T.url).origin }, body });
      if (r.request().isNavigationRequest()) return html('<!doctype html><meta name="viewport" content="width=device-width"><title>store</title>store');
      const ask = T.read(u, r.request()), extra = !ask && T.other && T.other(u);
      if (extra) return html(extra);
      if (!ask) return r.fulfill({ status: 404, body: '' });
      seen.push(Object.assign({ u }, ask));
      if (mode === '403') return r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: '' });
      if (mode === 'refused') return html(T.refused);
      if (mode === 'empty' || (mode === 'nofilter' && T.filter.test(u))) return html(T.empty);
      return html(T.page(ask.q, ask.page));
    });
    // Pauses between searches run 30 times faster here.
    await p.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms > 100 && ms < 20000 ? ms / 30 : ms, ...a); });
    await p.goto(T.url);
    await p.evaluate(fs.readFileSync(path.join(__dirname, id, 'dist/deals.js'), 'utf8'));
    await p.waitForTimeout(500);
    if (T.pin && mode !== 'nopin') await p.locator('.picker [data-in=pin]').first().fill(T.pin);
    const t = { p, ctx, seen, errs, act: (a, x = '') => p.locator(`.picker [data-act=${a}]${x}, header [data-act=${a}]${x}`).first().click(),
      wide: () => p.locator('.picker [data-act=spreset]').nth(T.low ? 1 : 2).click(), // 50% or more at any price; for Meesho anything under 199 rupees
      done: async () => { await p.waitForTimeout(250); await p.waitForFunction(() => !document.querySelector('#fkm-host').shadowRoot.querySelector('[data-act=stop]'), null, { timeout: 45000 }); await p.waitForTimeout(300); },
      text: async () => (await p.locator('#fkm-host').evaluate(h => h.shadowRoot.querySelector('.app').innerText)).replace(/\s+/g, ' '),
      cards: () => p.locator('.card').count(), shot: async n => { if (SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, id + '-' + n + '.png') }); } } };
    return t;
  };
  const guard = (name, f) => f().catch(e => say(name + ' ran', false, e.message));
  const modes = '[data-v=auto]';

  await Promise.all(Object.entries(STORES).filter(([id]) => !ONLY.length || ONLY.includes(id)).map(([id, T]) => Promise.all([
    guard(id + ' scans', async () => {
      const t = await open(id, T, 'ok'), start = () => t.p.locator('.picker [data-act=pstart]').first();
      await t.shot('first');
      await t.act('mode', modes); await t.shot('auto');
      say(id + ': all lists are on', /[45]\d searches/i.test(await start().innerText()), await start().innerText());
      await t.act('alistnone'); await t.p.locator('.picker [data-in=autoWords]').first().fill('nutella, atta, Nutella');
      await t.wide();
      say(id + ': own words, each once', /2 searches/i.test(await start().innerText()), await start().innerText());
      await start().click(); await t.done(); await t.shot('results');
      const words = [...new Set(t.seen.map(s => s.q))], x = await t.text();
      say(id + ': Auto search asks for the words, 2 pages at most', words.join() === 'nutella,atta' && t.seen.length === T.requests, JSON.stringify(t.seen.map(s => s.q + s.page)));
      say(id + ': the store is asked for the chosen discount', !T.filter || t.seen.every(s => T.filter.test(s.u)), t.seen[0] && t.seen[0].u);
      say(id + ': only deals at the chosen discount', /nutella item 10/i.test(x) && /atta item 10/i.test(x) && !/item 13/.test(x), x);
      // Typed search: any discount, no filters sent.
      t.seen.length = 0; await t.p.locator('header [data-in=q]').fill('rice cooker'); await t.p.locator('header [data-in=q]').press('Enter'); await t.done(); await t.shot('search');
      say(id + ': typed search shows every discount', t.seen.every(s => s.q === 'rice cooker' && !(T.filter && T.filter.test(s.u))) && /item 13/.test(await t.text()), JSON.stringify(t.seen));
      // Top discounts: every category, once.
      t.seen.length = 0; await t.p.evaluate(w => { window[w].hide(); window[w].show(); }, T.win);
      await t.p.locator('header [data-act=scan]').first().click(); await t.p.waitForTimeout(200);
      await t.act('mode', '[data-v=top]'); await t.shot('dialog'); await t.p.locator('.picker [data-in=kw]').fill(''); await start().click(); await t.done(); await t.shot('top');
      const all = new Set(t.seen.map(s => s.q)).size;
      say(id + ': the full scan covers every category, 2 pages at most', all >= 48 && t.seen.every(s => s.page <= 2) && await t.cards() > 10, all + ' / ' + t.seen.length);
      const self = await t.p.evaluate(() => { const b = document.querySelector('#fkm-host').shadowRoot; b.querySelector('[data-act=side]').click(); b.querySelector('[data-act=selftest]').click(); return new Promise(r => setTimeout(() => r(b.querySelector('.toast').textContent), 100)); });
      say(id + ': self-test passes', /PASS/.test(self), self); await t.shot('tools');
      const link = await t.p.locator('.card a[href^="https"]').first().getAttribute('href');
      say(id + ': product link', T.link.test(link), link);
      say(id + ': no page errors', !t.errs.length, t.errs.join()); await t.ctx.close();
    }),
    T.filter && guard(id + ' without filters', async () => {
      const t = await open(id, T, 'nofilter');
      await t.wide(); await t.act('mode', modes); await t.act('alistnone'); await t.p.locator('.picker [data-in=autoWords]').first().fill('atta'); await t.act('pstart'); await t.done();
      const x = await t.text(); say(id + ': filters give nothing, so it asks without them', t.seen.length >= 2 && !T.filter.test(t.seen[1].u) && /atta item 10/.test(x), x); await t.ctx.close();
    }),
    ...['refused', '403', 'empty'].map(mode => guard(id + ' ' + mode, async () => {
      const t = await open(id, T, mode); await t.act('pstart'); await t.done(); const x = await t.text(), n = new Set(t.seen.map(s => s.q)).size;
      say(id + ': ' + mode + ': stops early and says why', n <= 10 && (mode === 'empty' ? /returned nothing/i : mode === '403' ? /refused the request/i : T.why).test(x) && !/Auto search stopped/.test(x), n + ' ' + x); await t.shot(mode); await t.ctx.close();
      if (mode !== 'refused') return;
      const s = await open(id, T, mode); await s.p.locator('header [data-in=q]').fill('atta'); await s.p.locator('header [data-in=q]').press('Enter'); await s.done(); const y = await s.text();
      say(id + ': refused typed search says why and does not repeat itself', T.why.test(y) && s.seen.length <= 2, s.seen.length + ' ' + y); await s.ctx.close();
    })),
    T.pin && guard(id + ' pincode', async () => {
      const t = await open(id, T, 'nopin'); await t.act('pstart'); await t.done(); let x = await t.text();
      say(id + ': without a pincode it asks for one and sends nothing', /Type your 6-digit pincode/.test(x) && !t.seen.length, t.seen.length + ' ' + x); await t.shot('nopin');
      await t.p.locator('.setup [data-in=pin]').fill('110001'); await t.p.locator('.setup [data-act=pstart]').click(); await t.done(); x = await t.text();
      say(id + ': an unserved pincode is named', /does not serve this pincode/.test(x) && /110001/.test(x) && !t.seen.length, x);
      await t.p.evaluate(() => localStorage.setItem('apiPincodeDetails', JSON.stringify({ pincode: '421201', storePincodeDetails: { storeId: '10777' } })));
      await t.p.locator('.setup [data-in=pin]').fill(''); await t.p.locator('.setup [data-in=pin]').press('Enter'); await t.done();
      say(id + ': the pincode chosen on the site is used', t.seen.length > 20 && t.seen.every(s => s.shop === '10777'), JSON.stringify(t.seen[0])); await t.ctx.close();
      const s = await open(id, T, 'ok'); await s.act('pstart'); await s.done();
      say(id + ': the typed pincode picks the shop', s.seen.length > 20 && s.seen.every(r => r.shop === '10151'), JSON.stringify(s.seen[0])); await s.ctx.close();
    }),
    guard(id + ' phone', async () => {
      const t = await open(id, T, 'ok', { width: 390, height: 800 }); await t.shot('phone-first'); await t.act('mode', modes); await t.act('alistnone'); await t.p.locator('.picker [data-in=autoWords]').first().fill('atta'); await t.wide(); await t.act('pstart'); await t.done(); await t.shot('phone-results');
      say(id + ': phone shows deals and nothing sticks out', await t.cards() > 0 && await t.p.locator('#main').evaluate(e => e.scrollWidth <= e.clientWidth + 1)); await t.ctx.close();
    })
  ])));
  await browser.close();
  const bad = lines.filter(l => l.startsWith('FAIL'));
  console.log(lines.join('\n') + `\n${lines.length - bad.length} of ${lines.length} checks pass`);
  if (bad.length) process.exitCode = 1;
})();
