// Installs the extension in a real Chromium, presses its icon on simulated store pages and uses the sidebar.
// Run: node test.js [store ids…]   (needs Playwright). Without ids it checks all stores, three at a time. No request leaves the computer.
const fs = require('fs'), os = require('os'), path = require('path'), { chromium } = require('playwright');
const APP = path.join(__dirname, 'app'), SHOTS = process.env.SHOTS;
const STORES = new Function(fs.readFileSync(path.join(APP, 'stores.js'), 'utf8') + '; return STORES;')();
const { goods, pic } = require('./store/samples.js'), wait = ms => new Promise(f => setTimeout(f, ms));
const only = process.argv.slice(2);
if (!only.length) {
  const { spawn } = require('child_process'), parts = [0, 1, 2].map(n => STORES.filter((s, i) => i % 3 === n).map(s => s.id));
  let good = 0, all = 0;
  Promise.all(parts.map(ids => new Promise(done => { let out = ''; const k = spawn(process.execPath, [__filename, ...ids]); k.stdout.on('data', d => { out += d; }); k.stderr.on('data', d => { out += d; }); k.on('close', code => { const m = out.match(/(\d+) of (\d+) checks pass/); good += m ? +m[1] : 0; all += m ? +m[2] : 1; if (code) process.exitCode = 1; console.log(out.replace(/\n\d+ of .*\n/, '')); done(); }); }))).then(() => console.log(`${good} of ${all} checks pass`));
} else (async () => {
  const lines = [], say = (n, ok, x) => lines.push((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' :: ' + JSON.stringify(x || '').slice(0, 300)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdh-')), called = new Set(), pics = new Set();
  const c = await chromium.launchPersistentContext(dir, { channel: 'chromium', viewport: null, ignoreDefaultArgs: ['--disable-extensions'], args: ['--window-size=1280,860', '--proxy-server=127.0.0.1:9', // nothing reaches the network
      '--enable-unsafe-extension-debugging', '--disable-extensions-except=' + APP, '--load-extension=' + APP] });
  try {
    await c.route('**/*', r => {
      const q = r.request(), u = new URL(q.url()), k = { headers: { 'access-control-allow-origin': '*' } };
      if (u.protocol === 'chrome-extension:') return r.continue();
      called.add(u.hostname);
      // As strict as a store can be: the page may run no text as code and accept no added styles.
      if (q.isNavigationRequest()) return r.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src *; connect-src https://digital.dmart.in 'self'" }, body: '<!doctype html><title>Store</title><h1>Store page</h1><input id="own">' });
      const img = u.pathname.match(/products\/(\w+)-(\d+)_/); if (img) return r.fulfill({ contentType: 'image/svg+xml', body: pic(img[1], +img[2]) });
      const s = u.pathname.match(/search\/(.+)/); if (u.hostname === 'digital.dmart.in') return r.fulfill({ ...k, contentType: 'application/json', body: s || /masala/.test(u.pathname) ? goods(s && decodeURIComponent(s[1])) : '{"products":[]}' });
      return r.fulfill({ status: 404, ...k, body: '' });
    });
    const cdp = await c.browser().newBrowserCDPSession(), id = (await cdp.send('Extensions.getExtensions')).extensions.find(e => /PriceDrop/.test(e.name)).id;
    const press = async page => {
      await page.bringToFront();
      const tab = (await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos.find(t => t.url === page.url());
      await cdp.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    };
    // The sidebar is not a normal page for Playwright: speak to it directly.
    const seen = new Set();
    const sidebar = async () => {
      for (let i = 0; i < 40; i++, await wait(100)) {
        const t = (await cdp.send('Target.getTargets')).targetInfos.find(x => x.url.includes('/sidebar.html') && !seen.has(x.targetId));
        if (!t) continue;
        seen.add(t.targetId);
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: false }), open = new Map(); let n = 0;
        cdp.on('Target.receivedMessageFromTarget', m => { if (m.sessionId !== sessionId) return; const d = JSON.parse(m.message);
          // Pictures in the sidebar come from the made-up store too.
          if (d.method === 'Fetch.requestPaused') { const { requestId, request } = d.params, img = request.url.match(/products\/(\w+)-(\d+)_/); if (img) pics.add(request.url); void (img ? send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }], body: Buffer.from(pic(img[1], +img[2])).toString('base64') }) : send('Fetch.failRequest', { requestId, errorReason: 'Failed' })); }
          if (open.has(d.id)) { open.get(d.id)(d); open.delete(d.id); } });
        const send = (method, params = {}) => new Promise((res, rej) => { const k = ++n; open.set(k, d => d.error ? rej(new Error(d.error.message)) : res(d.result)); cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: k, method, params }) }).catch(rej); });
        await send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
        const run = async code => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
        const shoot = async () => send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: await run('innerWidth'), height: await run('innerHeight'), scale: 2 } });
        const until = async (code, ms = 6000) => { const end = Date.now() + ms; let v; while (!(v = await run(code).catch(e => { if (!/not defined/.test(e)) throw e; })) && Date.now() < end) await wait(80); return v; };
        return { run, until, send, shot: async name => { if (!SHOTS) return; await shoot(); await wait(250); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from((await shoot()).data, 'base64')); } };
      }
      return null;
    };
    const title = `(view.querySelector('#app header .logo b, #app header b')||{}).textContent`;
    say('installed', !!id);
    for (const s of STORES.filter(x => only.includes(x.id))) {
      const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(s.url);
      if (s.id === 'dmart') await p.evaluate(() => localStorage.setItem('apiPincodeDetails', JSON.stringify({ pincode: '400053', storePincodeDetails: { storeId: '1' } })));
      await press(p);
      const side = await sidebar(); if (!side) { say(s.id + ': the icon opens the sidebar', false, 'no sidebar'); await p.close(); continue; }
      const tools = STORES.filter(x => x.hosts[0] === s.hosts[0]);
      if (tools.length > 1) { const both = await side.until(`[...document.querySelectorAll('.open')].map(b=>b.textContent).join('|')`); say(s.id + ': the sidebar offers both tools', both === tools.map(x => 'Open ' + x.name + ' deals').join('|'), both); await side.run(`[...document.querySelectorAll('.open')][${tools.indexOf(s)}].click()`); }
      const got = await side.until(`innerWidth>300&&${title}`), hidden = await p.evaluate(() => { const h = document.getElementById('fkm-host'); return h && getComputedStyle(h).display === 'none' && document.documentElement.style.overflow !== 'hidden'; });
      const wide = await side.run(`(()=>{const a=view.getElementById('app');if(!a)return [];const edge=Math.max(...[...a.querySelectorAll('header:not(.drawer header) *,#main,.picker,.picker .pf *')].filter(e=>e.getClientRects().length&&!e.closest('.drawer')).map(e=>Math.round(e.getBoundingClientRect().right)));return [innerWidth,edge,a.clientHeight]})()`);
      say(`${s.id}: its tool runs in the sidebar (${wide[0]} px)`, /Deals|Hunter|Radar/i.test(got || '') && !errs.length && wide[1] <= wide[0] && wide[2] > 300, [got, errs, wide, await side.run(`document.getElementById('home').hidden?'':document.getElementById('home').innerText.slice(0,120)`)]);
      say(s.id + ': the store page stays usable', hidden, hidden);
      say(s.id + ': no Telegram', !(await side.run(`/telegram/i.test(view.innerHTML)`)));
      await side.shot('side-' + s.id);
      if (tools.length > 1 && s === tools[0]) { await side.run(`document.querySelectorAll('#switch button')[1].click()`); const t2 = await side.until(`current&&current.id==='${tools[1].id}'&&${title}`); say(s.id + ': switches to ' + tools[1].name, t2 && t2 !== got && await p.evaluate(() => document.querySelectorAll('#fkm-host').length) === 1, t2); }
      if (s.id === 'dmart') {
        await side.until(`!!view.querySelector('.picker')`); await wait(500); await side.shot('side-picker');
        const box = `view.querySelector('header [data-in=q]')`;
        await side.run(`view.querySelector('.picker [data-act=pclose]').click()`); say('dialogs open and close', await side.until(`!view.querySelector('.picker')`));
        // Real key presses, while the tool redraws.
        await side.run(`${box}.focus()`); for (const ch of 'basmati rice') await side.send('Input.insertText', { text: ch });
        say('typing works', await side.run(`${box}.value`) === 'basmati rice'); await side.run(`${box}.form.requestSubmit()`);
        const cards = await side.until(`(()=>{const n=view.querySelectorAll('.card').length;return n===6&&!view.querySelector('[data-act=stop]')&&n})()`, 15000); say('search shows its products', cards === 6, await side.run(`view.querySelector('main').innerText.slice(0,200)`));
        await wait(500); say('product pictures load', pics.size >= 6, [...pics]); await side.shot('side-search');
        const links = await side.run(`[...view.querySelectorAll('.card a[href]')].every(a=>/^https:\\/\\/www\\.dmart\\.in\\//.test(a.href)&&a.target==='_blank')`); say('product links open the store in a new tab', links);
        const first = await side.run(`view.querySelector('.card .ti').textContent`); await side.run(`(()=>{const s=view.querySelector('.fbar [data-in=sort],[data-in=sort]');s.value=[...s.options].find(o=>/low/i.test(o.text)).value;s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
        say('sorting works', await side.until(`view.querySelector('.card .ti').textContent!==${JSON.stringify(first)}`), first);
        await side.run(`(()=>{const s=view.querySelector('[data-in=sort]');s.value=[...s.options].find(o=>/highest disc/i.test(o.text)).value;s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await side.until(`view.querySelector('.card .ti').textContent===${JSON.stringify(first)}`);
        await side.run(`view.querySelector('.card [data-act=add],.card .btn[data-act],.card button.btn').click()`); await side.until(`!!view.querySelector('header [data-act=panel] .n')`); await side.run(`view.querySelector('header [data-act=panel]').click()`); await side.until(`!!view.querySelector('.drawer.open')`); await wait(300); await side.shot('side-list');
        const tabs = c.pages().length; await side.run(`view.querySelector('[data-act=openlinks]').click()`); for (let i = 0; i < 40 && c.pages().length === tabs; i++) await wait(100); say('"Open all" opens the products', c.pages().length === tabs + 1, 'opened ' + (c.pages().length - tabs)); for (const q of c.pages().slice(tabs)) await q.close(); await p.bringToFront();
        await p.evaluate(() => { document.getElementById('fkm-host').dispatchEvent(new CustomEvent('pdh', { detail: '{"type":"open","value":"https://www.dmart.in/x"}' })); }); await wait(2300);
        const t3 = c.pages().length; await p.evaluate(() => { document.getElementById('fkm-host').dispatchEvent(new CustomEvent('pdh', { detail: '{"type":"open","value":"https://www.dmart.in/x"}' })); }); await wait(500); say('a store cannot open tabs by itself', c.pages().length === t3); for (const q of c.pages().slice(tabs)) await q.close(); await p.bringToFront();
        await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = '<iframe src="https://example.com/"></iframe><img src="x" onerror="window.__bad=1"><a id="t1" href="javascript:alert(1)">x</a>'; d.id = 'evil'; document.getElementById('fkm-host').shadowRoot.append(d); });
        const safe = await side.until(`(()=>{const e=view.getElementById('evil');return e?JSON.stringify([e.querySelectorAll('iframe').length,e.innerHTML.includes('onerror'),e.querySelector('a').hasAttribute('href')]):''})()`); say('nothing from the page can run in the sidebar', safe === '[0,false,false]', safe);
        await p.evaluate(() => document.getElementById('fkm-host').shadowRoot.getElementById('evil').remove());
        await side.run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); say('Escape closes the list', await side.until(`!view.querySelector('.drawer.open')`));
        await side.run(`view.querySelector('header [data-act=scan]').click()`); await side.until(`!!view.querySelector('.picker [data-act=pstart]')`); await wait(500); await side.shot('side-scan');
        // The box still holds the last search: empty it, as a person would, to scan the categories.
        await side.run(`(()=>{const i=view.querySelector('.picker [data-in=kw]');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}))})()`); say('the scan button follows the search box', await side.until(`view.getElementById('pgo').textContent==='Scan top discounts'`)); await side.run(`view.querySelector('.picker [data-act=pstart]').click()`);
        say('a scan shows its progress', await side.until(`!!view.querySelector('header [data-act=stop]')`)); say('a scan finishes with deals', await side.until(`!view.querySelector('header [data-act=stop]')&&view.querySelectorAll('.card').length>=10`, 40000)); await wait(1300);
        say('the search box empties when a scan starts', await side.run(`${box}.value`) === '', await side.run(`${box}.value`));
        await side.run(`view.getElementById('main').scrollTop=0`); await side.shot('side-results');
        await p.reload(); say('comes back after a reload', /DMart/.test(await side.until(`port&&${title}`) || ''));
        await side.run(`document.getElementById('back').click()`); say('"All stores" goes back', await side.until(`!document.getElementById('home').hidden&&document.querySelector('.open').textContent==='Open DMart Ready deals'`));
        await side.run(`[...document.querySelectorAll('.store')].find(b=>/Myntra/.test(b.textContent)).click()`); await p.waitForURL('https://www.myntra.com/');
        const note = await side.until(`(()=>{const t=document.getElementById('notice').textContent;return /icon again/.test(t)&&t})()`); say('a store button goes there and says what to do', /Myntra/.test(note || ''), note); await side.shot('side-notice');
        await press(p); say('the second press starts that store', /Myntra/.test(await side.until(`port&&${title}`) || ''));
      }
      await p.close();
    }
    const p = await c.newPage(); await p.goto('https://example.com/'); await press(p); const side = await sidebar();
    say('elsewhere it lists all stores', await side.until(`document.querySelectorAll('.store').length`) === STORES.length && await side.run(`document.getElementById('here').hidden`)); await side.shot('side-home');
    say('no tool contacts the developer or Telegram', ![...called].some(h => /telegram|satyamraj/.test(h)), [...called]);
  } catch (e) { say('test ran', false, e.stack); } finally { await c.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  const bad = lines.filter(l => l.startsWith('FAIL')); console.log(lines.join('\n') + `\n${lines.length - bad.length} of ${lines.length} checks pass`); if (bad.length) process.exitCode = 1;
})();
