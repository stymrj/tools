// Packs every PriceDrop Hunter panel into the Chrome extension in app/, then zips it for the Chrome Web Store.
// Usage: node build.js   (needs the store repos next to this one; set STORES_DIR to use another folder)
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const APP = path.join(__dirname, 'app'), PANELS = path.join(APP, 'panels'), REPOS = process.env.STORES_DIR || path.join(__dirname, '../..');
const S = (id, key, name, icon, color, url, hosts, src) => ({ id, key, name, icon, color, url, hosts, src }); // key: the panel's name on the page
const STORES = [
  S('amazon', '__AMZ__', 'Amazon', '🛒', '#ff9900', 'https://www.amazon.in/', ['amazon.in'], '../amazon'),
  S('amazon-now', '__ANR__', 'Amazon Now', '📦', '#ff9900', 'https://www.amazon.in/', ['amazon.in'], 'Amazon-Now-Deals'),
  S('flipkart', '__FKT__', 'Flipkart', '🛍️', '#2874f0', 'https://www.flipkart.com/', ['flipkart.com'], '../flipkart'),
  S('flipkart-minutes', '__FKM__', 'Flipkart Minutes', '⚡', '#2874f0', 'https://www.flipkart.com/', ['flipkart.com'], 'Flipkart-Minute-Deals'),
  S('myntra', '__MYN__', 'Myntra', '👚', '#d6204e', 'https://www.myntra.com/', ['myntra.com'], 'Myntra-Deals'),
  S('ajio', '__AJO__', 'Ajio', '👗', '#2c4152', 'https://www.ajio.com/', ['ajio.com'], '../ajio'),
  S('meesho', '__MSO__', 'Meesho', '🧵', '#9f2089', 'https://www.meesho.com/', ['meesho.com'], '../meesho'),
  S('nykaa', '__NYK__', 'Nykaa', '💄', '#e80071', 'https://www.nykaa.com/', ['nykaa.com'], '../nykaa'),
  S('croma', '__CRM__', 'Croma', '📺', '#12daa8', 'https://www.croma.com/', ['croma.com'], 'Croma-Deals'),
  S('jiomart', '__JMQ__', 'JioMart', '🏪', '#0078ad', 'https://www.jiomart.com/', ['jiomart.com'], 'JioMart-Deals'),
  S('dmart', '__DMT__', 'DMart Ready', '🧺', '#0b7a3b', 'https://www.dmart.in/', ['dmart.in'], '../dmart'),
  S('bigbasket', '__BBD__', 'BigBasket', '🥬', '#4a7c14', 'https://www.bigbasket.com/', ['bigbasket.com'], 'BigBasket-Deals'),
  S('blinkit', '__BDS__', 'Blinkit', '🥦', '#0c831f', 'https://blinkit.com/', ['blinkit.com'], 'Blinkit-Deals'),
  S('zepto', '__ZPT__', 'Zepto', '🚀', '#ff3269', 'https://www.zepto.com/', ['zepto.com', 'zeptonow.com'], 'Zepto-Deals'),
  S('instamart', '__IMS__', 'Swiggy Instamart', '🛵', '#e8650a', 'https://www.swiggy.com/instamart', ['swiggy.com', 'instamart.in'], 'Swiggy-Instamart-Deals')
];

const swap = (s, a, b, id) => { const n = s.split(a).length - 1; if (n !== 1) throw new Error(`${id}: found ${n} times: ${a.slice(0, 80)}`); return s.replace(a, () => b); };
const cut = (s, from, to, by, id) => { const a = s.indexOf(from), b = s.indexOf(to, a + from.length); if (a < 0 || b < 0 || s.indexOf(from, a + 1) >= 0) throw new Error(`${id}: cannot cut from: ${from.slice(0, 80)}`); return s.slice(0, a) + by + s.slice(b + to.length); };
// Telegram alerts belong to the website versions only.
function withoutTelegram(code, id) {
  code = cut(code, '  // Telegram setup, opened from the header.\n', '\n  }\n', '', id);
  const a = code.search(/^ {2}\/\/ ─+ Telegram alerts ─+$/m), b = code.search(/^ {2}\/\/ ─+ Events ─+$/m);
  if (a < 0 || b < a) throw new Error(id + ': Telegram section not found');
  code = code.slice(0, a) + code.slice(b);
  const drop = (re, most = 1) => { const n = (code.match(re) || []).length; if (!n || n > most) throw new Error(`${id}: ${n} matches for ${re}`); code = code.replace(re, ''); };
  drop(/^ <button class="hb tgb.*\n/gm); code = code.replace(/<button class="chip" data-act="tgopen">.*?<\/button>/, ''); drop(/\$\{S\.tgm \? tgModal\(\) : ''\}/g);
  drop(/^.*'Userscript installed'.*\n/gm); drop(/^.*'Telegram connected'.*\n/gm); drop(/^ {6}case '(tgtest|tgclose|bell)'.*\n/gm, 3);
  drop(/^ *(if \(!S\.usingFallback\) )?notify\(\);\n/gm, 3); code = code.replace(/ notifySoon\(\);/, '');
  drop(/^ {4}if \(k === 'tg(Token|Chat)'.*\n/gm, 2); drop(/^ {4}if \(k === 'tgMin'\) \{(\n[\s\S]*?\n {4}\}|.*)\n/gm); drop(/^ {4}if \(k === 'tgOn'[\s\S]*?\n {4}\}\n/gm);
  drop(/ tgm: false,/g); drop(/ S\.tgm = false;/g, 4); drop(/ (\|\| |&& !)S\.tgm/g, 3);
  code = code.replace(/^ {2}let tgToken = .*\n/m, '').replace(/^ {6}tgToken = '';\n/m, '').replace(/^\.tg(card|b|t|i|s)[ .{:].*\n/gm, '').replace(/\.tgb( \.dot)?\{[^}]*\}/g, '').replace(/\.tgi\{[^}]*\}/g, '');
  code = code.replace(' Cloud servers are usually blocked — the Telegram bot needs a self-hosted runner.', '');
  // With alerts gone, a scan keeps only what the discount filter asks for.
  return code.replace(/^ {4}const alerts = store\.tg\.on.*\n/m, '').replace(/alerts \? Math\.min\(.*?\) : store\.minDisc;/, 'store.minDisc;').replace(/store\.tg\.on && tgReady\(\) \? Math\.min\(.*?\) : store\.minDisc;/, 'store.minDisc;');
}
// Chrome allows only code that is in the package: the panel's own updater goes, the Web Store updates the extension.
function forStore(code, id) {
  const from = code.indexOf("  let updateVersion = '', checkingUpdate"), to = code.indexOf('  const api = {', from);
  if (from < 0 || to < 0) throw new Error(id + ': updater not found');
  const names = [...code.slice(from, to).matchAll(/^ {2}(?:async )?(?:function|const|let) (\w+)/gm)].map(m => m[1]).join();
  if (names !== 'updateVersion,releaseFile,checkForUpdate,reloadBuild') throw new Error(id + ': unexpected code in the updater: ' + names);
  code = code.slice(0, from) + "  // Updates come from the Chrome Web Store.\n  const updateVersion = '', checkForUpdate = () => {}, reloadBuild = () => {};\n" + code.slice(to);
  code = code.replace(/^ {2}const RELEASE_URL = .*\n/m, '').replace(/^ \* Runs .*bookmarklet.*$/m, ' * Runs in your own browser session, opened by the PriceDrop Hunter extension.');
  code = withoutTelegram(code, id);
  code = code.replace(/<b>Userscript installed\?<\/b>.*?<b>Using the bookmark\?<\/b>.*?<\/p>/, 'After the store opens, press the PriceDrop Hunter icon again on that page.</p>');
  code = code.replace(/^\s*\/\/.*(userscript|bookmark).*\n/gim, '');
  code = swap(code, '.build-badge{display:inline-block', '.build-badge{display:none', id); // chrome://extensions shows the version
  // The sidebar shows the panel, so the store's page stays usable, and it opens tabs and copies text for the panel.
  if (!code.includes("document.documentElement.style.overflow = 'hidden'")) throw new Error(id + ': scroll lock not found');
  code = code.replaceAll("document.documentElement.style.overflow = 'hidden'", 'void 0');
  if (id === 'bigbasket') code = cut(code, "      const tab = window.open('about:blank', '_blank');", '      tab.location.replace(p.url);\n', "      askSidebar('open', p.url);\n", id);
  else code = swap(code, "window.open(p.url, '_blank', 'noopener')", "askSidebar('open', p.url)", id);
  code = cut(code, '  async function copy(text, msg) {\n', '\n  }\n', "  function copy(text, msg) { askSidebar('copy', text); toast(msg || 'Copied'); }\n  function askSidebar(type, value) { host.dispatchEvent(new CustomEvent('pdh', { detail: JSON.stringify({ type, value }) })); }\n", id);
  for (const bad of [/\beval\b/, /new Function/, /\bimport\(/, /createElement\('script'\)/, /satyamraj\.in/, /window\.open/, /telegram/i, /\btg[A-Z]|\.tgm|store\.(tg|sent)\b|notify\w*\(/, /bookmarklet|tampermonkey|the userscript|your bookmark/i]) if (bad.test(code)) throw new Error(id + ': not allowed in the package: ' + code.match(bad)[0]);
  return code;
}
fs.rmSync(PANELS, { recursive: true, force: true }); fs.mkdirSync(PANELS, { recursive: true });
const versions = [];
for (const s of STORES) {
  const file = path.join(s.src.startsWith('..') ? path.join(__dirname, s.src) : path.join(REPOS, s.src), 'src/deals.js');
  const code = fs.readFileSync(file, 'utf8'), v = code.match(/const BUILD = \{ version: '(\d+\.\d+\.\d+)'/)[1];
  fs.writeFileSync(path.join(PANELS, s.id + '.js'), `// PriceDrop Hunter panel for ${s.name}, v${v}\n(() => {\n${forStore(code, s.id)}})();\n`);
  versions.push(s.id + ' ' + v);
}
fs.writeFileSync(path.join(APP, 'stores.js'), '// Written by build.js\nconst STORES = ' + JSON.stringify(STORES.map(({ src, ...s }) => s), null, 1) + ';\n');
const { version } = JSON.parse(fs.readFileSync(path.join(APP, 'manifest.json'), 'utf8')), zip = path.join(__dirname, 'pricedrop-hunter.zip');
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-q', '-X', '-r', zip, '.'], { cwd: APP });
console.log(`extension ${version}: ${versions.join(', ')}\n${path.basename(zip)}: ${(fs.statSync(zip).size / 1024).toFixed(0)} KB`);
