# Tools — PriceDrop Hunter

A single self-contained page listing all sixteen PriceDrop Hunter tools in one
place, served at `https://satyamraj.in/tools`. No build step: all CSS and JS
are inline in `index.html`. The one external dependency is Google Fonts
(Sora for headings, Inter for body, loaded from
`fonts.googleapis.com` with system-font fallbacks if it fails to load).

## The page

Same visual language as the PriceDrop Hunter install pages: a dark hero with
multi-colour glows and a grid texture, a floating pill nav, an oversized
headline ("Every tool. One page.") with a gradient second line, fifteen store
tiles linking straight to each tool, a colour strip with one segment per tool
and a stats strip (16 tools, 15 stores + hub, ₹0 free). Below the hero: tool
cards with a per-store colour glow and icon tile, a dark featured hub card, a
dark "How to use" block and a three-column FAQ. Light and dark themes with a
toggle in the nav; the choice is stored in `localStorage.pdh_theme`, shared
with the other PriceDrop Hunter pages. Typography is Sora (headings) over
Inter (body). Tool cards, steps and FAQ items fade in on scroll (disabled
under `prefers-reduced-motion`).

Sections, in order:

1. **Hero** — headline, one-line intro, a prominent "Open PriceDrop Hunter"
   button to `https://satyamraj.in/PriceDrop-Hunter/`, and the stats strip
   (true counts only — no invented user counts, ratings or savings).
2. **All tools** — the full grid of all 16 tools, hub first as a featured
   full-width yellow card, with the search box, category filter chips and
   "Showing X of 16 tools" count.
3. **About the Developer** — a proper first-person intro: Satyam Raj,
   Software Developer working on AI projects at Extension Technologies
   (1+ years), founder of Setuware Technologies, B.Tech CSE from DIT
   University, Dehradun (class of 2024), builder of PriceDrop Hunter
   (fifteen store deal-finders plus a Telegram deals bot sending fresh deals
   every 15 minutes), and open-source contributor (Kestra,
   terraform-aws-github-runner) — plus highlight chips. Uses only
   verified wording (no invented biographical detail, no social/GitHub
   links); the word "Telegram" appears once, in the About prose only.
4. **How to use** — 3 simple steps, plus a short FAQ (free? account?
   which stores?) whose answers are verified against the live tool pages.
5. **Footer** — one line linking back to PriceDrop Hunter.

## Tools

| Tool | Category | Live page |
|---|---|---|
| PriceDrop Hunter — All Stores | All Stores | https://satyamraj.in/PriceDrop-Hunter/ |
| Flipkart Minutes Deals | Shopping | https://satyamraj.in/Flipkart-Minute-Deals/ |
| Blinkit Deals | Grocery & Quick Commerce | https://satyamraj.in/Blinkit-Deals/ |
| Amazon Now Deals | Shopping | https://satyamraj.in/Amazon-Now-Deals/ |
| Swiggy Instamart Deals | Grocery & Quick Commerce | https://satyamraj.in/Swiggy-Instamart-Deals/ |
| BigBasket Deals | Grocery & Quick Commerce | https://satyamraj.in/BigBasket-Deals/ |
| Zepto Deals | Grocery & Quick Commerce | https://satyamraj.in/Zepto-Deals/ |
| JioMart Deals | Grocery & Quick Commerce | https://satyamraj.in/JioMart-Deals/ |
| Myntra Deals | Fashion | https://satyamraj.in/Myntra-Deals/ |
| Croma Deals | Electronics | https://satyamraj.in/Croma-Deals/ |
| Amazon Deals | Shopping | https://satyamraj.in/tools/amazon/ |
| Flipkart Deals | Shopping | https://satyamraj.in/tools/flipkart/ |
| Ajio Deals | Fashion | https://satyamraj.in/tools/ajio/ |
| Nykaa Deals | Shopping | https://satyamraj.in/tools/nykaa/ |
| Meesho Deals | Shopping | https://satyamraj.in/tools/meesho/ |
| DMart Deals | Grocery & Quick Commerce | https://satyamraj.in/tools/dmart/ |

All links use `https://`.

## How to add a new tool card

Edit the cards block in `index.html` (between the `<!-- CARDS -->` and
`<!-- /CARDS -->` markers) and copy an existing `<article class="store">`
card, keeping the hub order (hub card first, featured, then the stores).
For the new card, set:

- `data-name` — the tool's bookmark name (this is what search matches).
- `data-category` — one of the existing categories: `Grocery & Quick Commerce`,
  `Shopping`, `Fashion`, `Electronics`, `All Stores`. If the tool needs a new
  category, add a matching chip button in the `#chips` group as well.
- `style="--brand:<brand colour>"` on the `<article>` — it colours the icon
  tile, the card glow and the tag dot.
- The tag, one-line description, and two bullet facts, matching the wording
  on the hub and the tool's own page.
- The single button: class `sb` with no inline colour, label `Open tool →`,
  `aria-label="Open <Tool Name>"`, linking to the tool's live page at
  `https://satyamraj.in/<Repo>/`.
- A matching `<a class="tile">` in the hero's `.tiles` grid (same brand
  colour, icon and link).

Keep the page self-contained apart from the Google Fonts link: no other
external fonts, scripts, images, or links outside the live tool pages and
the hub link in the header and footer.

## Tools kept in this repo

`amazon/`, `flipkart/`, `ajio/`, `nykaa/`, `meesho/` and `dmart/` hold one tool each: source in `src/`,
installable files in `dist/`. After an edit, raise the version in `src/deals.js`, run `node build.js` in that folder, then
`node test.js` here (needs Playwright). The tests use simulated store pages.
