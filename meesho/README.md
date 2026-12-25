# Meesho Deals

PriceDrop Hunter for Meesho. A bookmark or userscript that opens on meesho.com, runs
searches in your own browser and shows the lowest prices first.
Install: https://satyamraj.in/tools/meesho/

| Scan | What it does |
| --- | --- |
| Lowest prices | All 10 categories (53 searches), 2 pages each |
| Auto search | Up to 50 everyday searches from 8 lists, plus your own words |
| Deep scan | Only the categories you pick, as many pages as you choose |
| Search box | Any product or brand, at any discount |

- Meesho often shows no old price, or one only a few percent higher. Hunter therefore leads with the lowest
  prices, never invents a discount, and marks price drops it has seen itself.
- Scans run two searches at a time with pauses. When Meesho refuses or asks for a human check, the
  scan stops and says so.
- Settings, saved items and price history stay in your browser.

Edit `src/deals.js` or `src/index.tpl.html`, raise the version in `src/deals.js`, then run `node build.js`.
Tests: `node test.js` in the folder above (needs Playwright).
