# PriceDrop Hunter for Chrome

One Chrome extension with all 15 store tools. Press its icon on a store to open that store's tool in Chrome's sidebar.

| Path | What it is |
| --- | --- |
| `app/` | The extension. `panels/` and `stores.js` are written by the build |
| `pricedrop-hunter.zip` | The file to upload to the Chrome Web Store |
| `store/` | Listing text (`listing.md`) and pictures |
| `privacy.html` | Privacy policy, live at https://satyamraj.in/tools/extension/privacy.html |

**Update it:** after a store tool changes, raise `version` in `app/manifest.json`, run `node build.js`, then
`node test.js` (needs Playwright), and upload the new zip.

- `build.js` reads `src/deals.js` of every tool, from this repo and from the store repos next to it. It takes out
  the panels' own updater, because Chrome allows only code that is inside the package, and stops if anything
  that Chrome refuses is left.
- Telegram alerts are left out of the extension; the website versions keep them.
- Permissions are `activeTab`, `scripting` and `sidePanel`: no access to a site until the icon is pressed there.
- A tool runs in the store's tab, where prices load with the person's own session, and draws itself in a hidden
  element. `page.js` sends that drawing to the sidebar and passes clicks and typing back; `sidebar.js` shows it,
  after taking out anything that could run or lead somewhere other than the web.
- Try it without the store: open `chrome://extensions`, turn on Developer mode, press "Load unpacked" and pick `app/`.
- New store pictures: `SHOTS=<folder> node test.js && SHOTS=<folder> node store/images.js`.
