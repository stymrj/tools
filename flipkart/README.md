# Flipkart Deals

PriceDrop Hunter for the main Flipkart store. A bookmark or userscript that opens on flipkart.com, runs
searches in your own browser and shows the biggest discounts first.
Install: https://satyamraj.in/tools/flipkart/

| Scan | What it does |
| --- | --- |
| Top discounts | All 10 categories (50 searches), 2 pages each |
| Auto search | Up to 56 everyday searches from 8 lists, plus your own words |
| Deep scan | Only the categories you pick, as many pages as you choose |
| Search box | Any product or brand, at any discount |

- Flipkart has no "biggest discount" order. Hunter asks for the discount and price you chose, works out
  every discount again from MRP and price, and sorts the results itself. If the store ignores or
  rejects those filters, it asks for the same words without them.
- Scans run two searches at a time with pauses. When Flipkart refuses or asks for a human check, the
  scan stops and says so.
- Settings, saved items and price history stay in your browser.

Edit `src/deals.js` or `src/index.tpl.html`, raise the version in `src/deals.js`, then run `node build.js`.
Tests: `node test.js` in the folder above (needs Playwright).
