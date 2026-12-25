// The sidebar: a list of stores, or the tool that runs in this tab, shown live.
const $ = id => document.getElementById(id), tabId = +new URLSearchParams(location.search).get('tab');
const onHost = (store, host) => store.hosts.some(h => host === h || host.endsWith('.' + h));
const hostOf = url => { try { return new URL(url).hostname; } catch (e) { return ''; } };
const view = $('tool').attachShadow({ mode: 'open' });
let port = null, current = null, waitingFor = null, base = '', toTop = false, typed = 0;

function button(className, text, onClick) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = className; b.textContent = text; b.addEventListener('click', onClick);
  return b;
}

// ── Store list ──
function showHome(here = [], notice = '') {
  if (port) { port.disconnect(); port = null; }
  current = null;
  $('home').hidden = false; $('bar').hidden = $('tool').hidden = true;
  $('notice').hidden = !notice; $('notice').textContent = notice;
  $('here').hidden = !here.length;
  $('where').textContent = here.length ? 'You are on ' + here[0].hosts[0] : 'Pick a store to start';
  $('title').textContent = here.length ? 'Or go to another store' : 'Stores';
  $('tools').replaceChildren(...here.map(s => button('open', 'Open ' + s.name + ' deals', () => openTool(s, here))));
}
for (const s of STORES) {
  const b = button('store', '', () => { waitingFor = s; showHome([], 'Opening ' + s.name + '…'); chrome.tabs.update(tabId, { url: s.url }); });
  const icon = document.createElement('span'); icon.textContent = s.icon; icon.setAttribute('aria-hidden', 'true');
  b.append(icon, s.name); b.style.setProperty('--c', s.color); $('stores').append(b);
}

// ── Starting a tool in the tab ──
// Runs in the page. True: this tool still has to be added.
function prepare(id, key, keys) {
  const host = document.getElementById('fkm-host');
  if (host && host.dataset.pdh === id && window[key]) { if (host.style.display === 'none') window[key].show(); return false; }
  for (const k of keys) try { window[k]?.destroy?.(); } catch (e) { /* already gone */ }
  document.getElementById('fkm-host')?.remove();
  return true;
}
async function openTool(store, here) {
  const target = { tabId };
  try {
    await chrome.scripting.insertCSS({ target, files: ['page.css'] });
    await chrome.scripting.executeScript({ target, files: ['page.js'] });
    const [{ result }] = await chrome.scripting.executeScript({ target, world: 'MAIN', func: prepare, args: [store.id, store.key, STORES.map(s => s.key)] });
    if (result) {
      await chrome.scripting.executeScript({ target, world: 'MAIN', files: ['panels/' + store.id + '.js'] });
      await chrome.scripting.executeScript({ target, func: id => { document.getElementById('fkm-host').dataset.pdh = id; }, args: [store.id] });
    }
  } catch (e) { showHome(here, 'Could not start on this page. Reload the store page, then try again.'); return; }
  if (port) port.disconnect();
  current = store; waitingFor = null;
  view.replaceChildren();
  const p = port = chrome.tabs.connect(tabId, { frameId: 0 });
  p.onMessage.addListener(m => { if (p === port) receive(m); });
  p.onDisconnect.addListener(() => { void chrome.runtime.lastError; if (p === port) port = null; });
  $('home').hidden = true; $('bar').hidden = $('tool').hidden = false;
  $('switch').replaceChildren(...(here.length > 1 ? here : []).map(s => { const b = button('', s.name, () => { if (s !== current) openTool(s, here); }); b.setAttribute('aria-pressed', s === store); return b; }));
}
async function start(pressed) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || (tab.status === 'loading' && !pressed)) return; // onUpdated calls again
  const host = hostOf(tab.url), here = STORES.filter(s => onHost(s, host));
  if (here.length) {
    const s = here.find(x => x === current || x === waitingFor) || (here.length === 1 && here[0]);
    if (s) openTool(s, here); else showHome(here);
  } else if (waitingFor && !host) showHome([], 'Now press the PriceDrop Hunter icon again to see ' + waitingFor.name + ' deals.');
  else showHome();
}
$('back').addEventListener('click', async () => {
  const tab = await chrome.tabs.get(tabId).catch(() => null), host = hostOf(tab?.url);
  showHome(STORES.filter(s => onHost(s, host)));
});
chrome.tabs.onUpdated.addListener((id, info) => { if (id === tabId && info.status === 'complete' && !port && (current || waitingFor || $('here').hidden === false)) start(); });
chrome.runtime.onMessage.addListener(m => { if (m && m.pressed === tabId && !port) start(true); });
start(true);

// ── Showing the tool ──
function receive(m) {
  if (m.base) base = m.base;
  else if (m.html) draw(m.html);
  else if (m.copy) navigator.clipboard.writeText(m.copy).catch(() => {});
  else if (m.open && current && onHost(current, hostOf(m.open)) && /^https:/.test(m.open)) chrome.tabs.create({ url: m.open, active: false });
}
// The drawing comes from the store's page, so nothing in it may run or lead anywhere but the web.
// Addresses in it count from the store's page. Pictures are asked for over https.
const full = v => { try { const u = new URL(v, base || undefined); return /^https?:$/.test(u.protocol) ? u.href.replace(/^http:/, 'https:') : ''; } catch (e) { return ''; } };
function clean(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  for (const el of t.content.querySelectorAll('*')) {
    if (/^(script|iframe|frame|object|embed|link|meta|base|template|portal)$/i.test(el.localName)) { el.remove(); continue; }
    for (const { name, value } of [...el.attributes]) {
      if (/^on|^(action|formaction|srcdoc|srcset|ping)$/i.test(name)) el.removeAttribute(name);
      else if (/^(href|src|xlink:href)$/i.test(name) && !value.startsWith('#') && !(name === 'src' && value.startsWith('data:image/'))) {
        const url = full(value); if (url) el.setAttribute(name, url); else el.removeAttribute(name);
      } else if (name === 'style' && value.includes('url(')) {
        el.setAttribute(name, value.replace(/url\((['"]?)(.*?)\1\)/g, (all, q, v) => v.startsWith('data:image/') ? all : full(v) ? `url("${full(v)}")` : 'none'));
      }
    }
    if (el.localName === 'a') { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
  }
  return t.content;
}
// Changes only what is different, so scrolling, typing and open lists survive.
function update(from, to) {
  let a = from.firstChild, b = to.firstChild;
  while (b) {
    const next = b.nextSibling;
    if (!a) from.append(b);
    else {
      const after = a.nextSibling;
      if (a.nodeName !== b.nodeName) a.replaceWith(b);
      else if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; } else sync(a, b);
      a = after;
    }
    b = next;
  }
  while (a) { const after = a.nextSibling; a.remove(); a = after; }
}
function sync(a, b) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  update(a, b);
  const busy = view.activeElement === a && Date.now() - typed < 1000; // do not overwrite typing
  if (a.localName === 'input' && /^(checkbox|radio)$/.test(a.type)) a.checked = b.hasAttribute('checked');
  else if (/^(input|textarea)$/.test(a.localName)) { if (!busy && a.value !== a.defaultValue) a.value = a.defaultValue; }
  else if (a.localName === 'select' && !busy) { const i = [...a.options].findIndex(o => o.hasAttribute('selected')); if (i >= 0 && a.selectedIndex !== i) a.selectedIndex = i; }
}
const OWN = '<style>#app header [data-act=close]{display:none!important}</style>'; // Chrome's sidebar has its own close button
function draw(html) {
  const f = view.activeElement, was = f && f.dataset.in, at = f && f.selectionStart;
  update(view, clean(html + OWN));
  const main = view.getElementById('main');
  if (toTop && main) { main.scrollTop = 0; toTop = false; }
  if (was && !view.activeElement) { const i = view.querySelector('[data-in="' + CSS.escape(was) + '"]'); if (i) { i.focus({ preventScroll: true }); try { i.setSelectionRange(at, at); } catch (e) { /* not a text box */ } } }
}

// ── Passing actions to the tool ──
function tell(type, el, more) {
  if (!port) return;
  const path = []; for (let n = el; n.parentNode; n = n.parentNode) path.unshift([...n.parentNode.children].indexOf(n));
  const label = [el.tagName, ...[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name + '=' + a.value).sort()].join('|');
  port.postMessage({ type, path, label, ...more });
}
view.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || e.target.closest('a[href]')) return;
  e.preventDefault(); toTop = /^(tab|seeall)$/.test(el.dataset.act); tell('click', el);
});
for (const type of ['input', 'change']) view.addEventListener(type, e => { const t = e.target; typed = Date.now(); tell(type, t, /^(checkbox|radio)$/.test(t.type) ? { checked: t.checked } : { value: t.value }); });
view.addEventListener('submit', e => { e.preventDefault(); toTop = true; tell('submit', e.target); });
view.addEventListener('pointerdown', e => { const s = e.target.closest('select'); if (s) tell('pointerdown', s); });
view.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('input:not([type=checkbox])') && !e.target.form) tell('keydown', e.target, { key: 'Enter' }); });
view.addEventListener('toggle', e => { if (e.target.localName === 'details') tell('toggle', e.target, { open: e.target.open }); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && port && view.querySelector('.picker,.scrim,aside.open,.drawer.open')) port.postMessage({ type: 'escape' }); });
