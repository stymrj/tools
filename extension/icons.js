// Draws the icons from favicon.svg. The 128 px one has the empty border the Chrome Web Store asks for.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '../ajio/favicon.svg'), 'utf8').replace(/#2c4152/gi, '#101218').replace(/#e2b45a/gi, '#ffd43b'), b = await chromium.launch(), out = path.join(__dirname, 'app/icons');
  fs.mkdirSync(out, { recursive: true });
  for (const n of [16, 32, 48, 128]) {
    const p = await b.newPage({ viewport: { width: n, height: n } }), pad = n === 128 ? 16 : 0;
    await p.setContent(`<style>body{margin:${pad}px;line-height:0}svg{width:${n - 2 * pad}px;height:${n - 2 * pad}px}</style>${svg}`);
    await p.screenshot({ path: path.join(out, n + '.png'), omitBackground: true }); await p.close();
  }
  await b.close();
})();
