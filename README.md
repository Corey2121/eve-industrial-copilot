# EVE Industrial Copilot v2

A planning tool for EVE Online miners and industrialists. It reads your character through EVE SSO and works out:

- **Ore & Inventory**: for every ore stack, the ISK from selling instantly, listing, reprocessing, or reprocessing and building. It also gives the refining yield at which reprocessing starts to beat selling, plus a build plan for your mineral pool that's capped by real market volume.
- **Manufacturing**: all ~750 Tech I blueprints that use only minerals, ranked live by ISK/hour per slot. Uses real material lists, your ME/TE, structure and rig bonuses, the live system cost index, the SCC surcharge, your fees and 30-day traded volume.
- **Skill Plan**: every candidate skill step is scored by re-running the mining, refining, manufacturing and PI numbers with that skill trained. The list re-ranks on every skill sync, so goals you finish drop off and the next one takes their place.
- **Mining**: yield from real ship and module stats and your skills; which ore pays best within your risk tolerance; an instant nearby-system finder on a local star map, with live kills and traffic and an in-game autopilot button.
- **Planets**: your colonies' real factory schematics, extractor timers, under-supplied factories, output value, which PI products are worth making, and which planet types a product chain needs.

## Running it

```bash
npm install
npm run data      # downloads the EVE static data export (Fuzzwork CSVs) → public/data/*.json
npm run dev       # http://localhost:5173
npm test          # engine tests
npm run build     # static site in dist/
```

Run `npm run data -- --fresh` after a game patch. The GitHub workflow also does this weekly.

## EVE SSO setup

1. Create an application at https://developers.eveonline.com (choose *Authentication & API Access*).
2. **Callback URL**: the exact page URL you serve the app from, e.g. `http://localhost:5173/` or `https://<you>.github.io/eve-industrial-copilot/`. The Settings tab shows it.
3. Scopes: everything listed in Settings → *Application setup*. This version adds skill queue, blueprints, industry jobs and structure names to the original set.
4. Paste the Client ID in Settings and log in. Login uses PKCE (no secret). Tokens refresh automatically and stay logged in across reloads.

## Hosting on GitHub Pages

Push to a GitHub repo, then go to **Settings → Pages → Source: GitHub Actions**. `.github/workflows/deploy.yml` builds, tests and deploys on every push to `main`, and weekly to refresh the game data.

## Layout

```
scripts/build-data.mjs   SDE → compact JSON (types, blueprints, reprocessing, skills, ships, PI schematics, star map)
src/engine/              pure, tested calculations: mining, reprocess, manufacturing, inventory, pi, planner, systems, fees
src/esi/                 SSO (PKCE + refresh), ESI client (pagination, error-limit back-off), character sync
src/market/prices.ts     Fuzzwork hub aggregates (bulk), ESI adjusted prices / cost indices / history, IndexedDB cache
src/store/               zustand store (persisted settings + last-synced character) and memoised selectors
src/views/               Today, Inventory, Mining, Industry, Planets, Skills, Settings
src/engine/oreZones.ts   where ores spawn: game knowledge not in the SDE, edit as needed
```

## Assumptions to know about

- Prices are the hub's 5% percentile (Fuzzwork), which resists bait orders. Minerals you produce are valued at what you'd get selling them, so build profit means *extra* ISK over selling minerals.
- The base sales tax (7.5%) and broker fee (3%) are editable in Settings in case CCP changes them.
- Build plans only include items with known traded volume, capped at *market share × days of sales* (default 10% of 7 days).
- The planner's PI term uses your measured colony output and scales it by Command Center Upgrades level (an estimate).
