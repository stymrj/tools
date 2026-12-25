# Chrome Web Store: what to paste where

Every box in the Developer Dashboard, in order. Images are in this folder.

## Store listing

**Title and summary** come from the package.

**Description**

```
PriceDrop Hunter looks through the shopping site you have open and shows its best deals in Chrome's sidebar, biggest discounts first. The store stays open next to it.

HOW IT WORKS
1. Open a supported Indian store.
2. Press the PriceDrop Hunter icon.
3. Scan the top discounts, or search for any product or brand.

WHAT YOU GET
• Top discounts: checks the store's categories for you
• Auto search: runs a list of everyday searches, plus your own words
• Filters for discount, price and stock
• Discounts worked out again from the two prices, not copied from a badge
• Price history on your device, with price drops and lowest prices marked
• Saved items and a shopping list you can copy

SUPPORTED STORES
Fashion and general shopping: Amazon, Flipkart, Myntra, Ajio, Meesho, Nykaa and Croma. Groceries: JioMart, DMart Ready, BigBasket, Blinkit, Zepto, Swiggy Instamart, Amazon Now and Flipkart Minutes.

PRIVATE BY DESIGN
It runs only when you press the icon, only in that tab. There is no account, no tracking and no server. Your settings and price history stay in your browser.

GOOD TO KNOW
Stores change their pages and sometimes limit many searches in a row. When that happens, the tool stops and tells you why.

PriceDrop Hunter is an independent tool. It is not run by, linked to or endorsed by any of these stores. All names belong to their owners.
```

**Category:** Shopping. **Language:** English.

**Images:** store icon `../app/icons/128.png`; screenshots `1-results.png`, `2-scan.png`, `3-search.png`, `4-stores.png`; small promo tile `promo-440x280.png`; marquee `marquee-1400x560.png`.

**Homepage and support URL:** https://satyamraj.in/tools/

## Privacy

**Single purpose**

```
Finds and lists discounted products on the supported shopping site the user has open.
```

**activeTab**

```
When the user presses the extension's icon on a supported store, the extension needs that one tab to see which store it is and to read its products. It has no access to any other tab or site.
```

**scripting**

```
Runs the deal finder for that store, which is packaged in the extension, in the tab where the user pressed the icon. No code is downloaded.
```

**sidePanel**

```
Shows the deals in Chrome's side panel, next to the store page.
```

**Remote code:** No, I am not using remote code.

**Data usage:** tick **Website content** (product names, prices and links; they stay in the browser), **Location** (the delivery location or pincode, sent only to the store that is open) and **Authentication information** (some stores need their own session details before they answer; these are sent only to that store). Then tick the three statements at the bottom; all are true of this extension.

**Privacy policy URL:** https://satyamraj.in/tools/extension/privacy.html

## Test instructions for the reviewer

```
No account is needed. Open https://www.dmart.in, press the PriceDrop Hunter icon. In the sidebar, type pincode 400053 and press "Scan top discounts". To try a search, type "atta" in the search box at the top and press Enter.
```
