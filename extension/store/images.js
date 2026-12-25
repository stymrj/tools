// Makes the store pictures from screenshots that the test takes of the real sidebar (made-up products).
// Usage: SHOTS=<folder> node test.js && SHOTS=<folder> node store/images.js
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const data = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64'), side = n => data(path.join(process.env.SHOTS, 'side-' + n + '.png'));
(async () => {
  const b = await chromium.launch(), icon = data(path.join(__dirname, '../app/icons/128.png'));
  const card = async (n, w, h, body) => { const p = await b.newPage({ viewport: { width: w, height: h } }); await p.setContent(`<style>*{box-sizing:border-box}body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#101218;color:#fff;font-family:Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}h1{margin:0;letter-spacing:-.03em;line-height:1.05;font-weight:800}</style>${body}`); await p.waitForTimeout(200); await p.screenshot({ path: path.join(__dirname, n + '.png') }); await p.close(); };
  const shot = (n, a, z, text, img) => card(n, 1280, 800, `<div style="display:flex;align-items:center;gap:80px;height:100%;padding:0 90px 0 100px"><div style="flex:1"><h1 style="font-size:66px">${a}<br><span style="color:#ffd43b">${z}</span></h1><p style="font-size:25px;line-height:1.45;color:#c4cad6;margin:28px 0 0;max-width:22em">${text}</p></div><img src="${side(img)}" height="736" style="border-radius:16px;outline:1px solid #ffffff2e"></div>`);
  await Promise.all([
    shot('1-results', 'The best deals,', 'next to the store.', 'Scan a store’s categories and see the biggest discounts first, in Chrome’s sidebar.', 'results'),
    shot('2-scan', 'Set your budget.', 'Then scan.', 'Choose the discount and price you want. Save the lists you search for often.', 'picker'),
    shot('3-search', 'Search anything,', 'sort by saving.', 'Discounts are worked out from the two prices, with price per kg where the pack size is known.', 'search'),
    shot('4-stores', '15 stores,', 'one icon.', 'Open a store and press the icon. It runs only then, and only in that tab.', 'home'),
    card('promo-440x280', 440, 280, `<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px"><img src="${icon}" width="104"><h1 style="font-size:38px">PriceDrop Hunter</h1></div>`),
    card('marquee-1400x560', 1400, 560, `<div style="height:100%;display:flex;align-items:center;gap:56px;padding:0 120px"><img src="${icon}" width="250"><div><h1 style="font-size:88px">PriceDrop Hunter</h1><p style="margin:22px 0 0;font-size:34px;color:#ffd43b;font-weight:600">The best deals, next to the store you have open</p></div></div>`)
  ]);
  await b.close();
})();
