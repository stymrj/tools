# DMart Deals

PriceDrop Hunter for DMart Ready. A bookmark or userscript that opens on dmart.in, runs
searches in your own browser and shows the biggest discounts first.
Install: https://satyamraj.in/tools/dmart/

| Scan | What it does |
| --- | --- |
| Top discounts | All 99 categories in 13 departments, 2 pages each |
| Auto search | Up to 49 everyday searches from 8 lists, plus your own words |
| Deep scan | Only the categories you pick, as many pages as you choose |
| Search box | Any product or brand, at any discount |

- Categories and searches use DMart Ready's own "Discount % (High to Low)" order. Every pack size is its own
  deal, with the price per kg or litre.
- Prices belong to the shop that serves your pincode. Type the pincode in the scan options, or choose it on dmart.in.
- Scans run two searches at a time with pauses. When DMart refuses or asks for a human check, the
  scan stops and says so.
- Settings, saved items and price history stay in your browser.

Edit `src/deals.js` or `src/index.tpl.html`, raise the version in `src/deals.js`, then run `node build.js`.
Tests: `node test.js` in the folder above (needs Playwright).
