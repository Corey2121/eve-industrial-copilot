# EVE Industrial Copilot v2

A planning tool for EVE Online miners and industrialists. It reads your character through EVE SSO and works out:

- **Ore & Inventory**: for every ore stack, the ISK from selling instantly, listing, reprocessing, or reprocessing and building. It also gives the refining yield at which reprocessing starts to beat selling, plus a build plan for your mineral pool that's capped by real market volume.
- **Manufacturing**: all ~750 Tech I blueprints that use only minerals, ranked live by ISK/hour per slot. Uses real material lists, your ME/TE, structure and rig bonuses, the live system cost index, the SCC surcharge, your fees and 30-day traded volume.
- **Skill Plan**: every candidate skill step is scored by re-running the mining, refining, manufacturing and PI numbers with that skill trained. The list re-ranks on every skill sync, so goals you finish drop off and the next one takes their place.
- **Mining**: asteroid ore, moon ore, ice and gas. Yield comes from real ship and module stats (ice harvesters, gas scoops/harvesters and their hull bonuses) and your skills. Shows which resource pays best within your risk tolerance. Includes an instant nearby-system finder on a local star map, with live kills and traffic, mining-ship losses from zKillboard (gank risk) and an in-game autopilot button.
- **Mining ledger**: what you actually mined over 30 days (ESI), valued at today's prices, broken down by ore, system and day. It works out your real hours per week, which the planner can use instead of a guess, and flags a better-paying ore within your risk tolerance.
- **Hub comparison**: what your ore, minerals or a build sell for at all five trade hubs after hauling cost (m³ × ISK per m³ per jump × jumps, high-sec routes preferred).
- **Research payback**: for each blueprint, the time and fees for each ME level and how many runs before the saved materials pay for it.
- **Watchlist & alerts**: star any item to get alerted on a price threshold or a build margin, with 30-day sparklines. Browser notifications cover PI extractors ending, finished skills, ready industry jobs and watchlist hits while the app is open. Installable as a PWA.
- **Market & Wallet**: your open buy and sell orders, checked against everyone else's at the same station. Shows your position, flags undercuts and outbids, suggests a valid price one tick better and raises an alert. *Realized profit* reads 30 days of wallet transactions and journal to show what each item actually earned after sales tax and broker fees. It compares that with selling, reprocessing or building at today's prices, and lists cash flow by type.
- **Skill plan export & attributes**: copy the top N planned steps as text that pastes into EVE's skill queue (`Skill Name 4` or Roman numerals). Shows the attribute remap that would train the plan fastest and how much time it saves, plus the training implants worth buying, priced per day saved.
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
3. Scopes: everything listed in Settings → *Application setup*. This version adds skill queue, blueprints, industry jobs, structure names and the mining ledger (`esi-industry.read_character_mining.v1`) to the original set. The market & wallet release adds `esi-wallet.read_character_wallet.v1`, `esi-markets.read_character_orders.v1` and `esi-clones.read_implants.v1`. If you logged in before, add the new scopes to your application and log in again.
4. Paste the Client ID in Settings and log in. Login uses PKCE (no secret). Tokens refresh automatically and stay logged in across reloads.

## Hosting on GitHub Pages

Push to a GitHub repo, then go to **Settings → Pages → Source: GitHub Actions**. `.github/workflows/deploy.yml` builds, tests and deploys on every push to `main`, and weekly to refresh the game data.

## Layout

```
scripts/build-data.mjs   SDE → compact JSON (types, blueprints, reprocessing, skills, ships, PI schematics, star map)
src/engine/              pure, tested calculations: mining, reprocess, manufacturing, inventory, pi, planner, systems, fees
src/esi/                 SSO (PKCE + refresh), ESI client (pagination, error-limit back-off), character sync
src/market/prices.ts     Fuzzwork hub aggregates (bulk, all 5 hubs on demand), ESI adjusted prices / cost indices / history, IndexedDB cache
src/market/zkill.ts      zKillboard mining-ship losses per region (cached 1h)
src/engine/activities.ts ranks ore / moon ore / ice / gas by ISK/hour (shared by Mining tab and planner)
src/engine/ledger.ts, hubs.ts, research.ts, watch.ts, alerts.ts   the features above
src/engine/orders.ts, wallet.ts, skillplan.ts   undercut checks, realized profit, plan export + remap/implant advice
public/sw.js, manifest   PWA: offline shell, notification clicks
src/store/               zustand store (persisted settings + last-synced character) and memoised selectors
src/views/               Today, Inventory, Mining, Industry, Market, Planets, Skills, Settings
src/engine/oreZones.ts   where ores spawn: game knowledge not in the SDE, edit as needed
```

## Assumptions to know about

- Prices are the hub's 5% percentile (Fuzzwork), which resists bait orders. Minerals you produce are valued at what you'd get selling them, so build profit means *extra* ISK over selling minerals.
- The base sales tax (7.5%) and broker fee (3%) are editable in Settings in case CCP changes them.
- The weekly estimate charges a blueprint you don't own its NPC price spread over a payback window (default 4 weeks, in Settings → Planner), so a build only counts if it still earns after buying the blueprint. Only your character's blueprints are read, not corp hangars. The Manufacturing tab shows how many weeks each unowned blueprint takes to pay back.
- Build plans only include items with known traded volume, capped at *market share × days of sales* (default 10% of 7 days).
- Moon ore needs access to a corp moon drill, so the planner only counts it when you tick "I can mine my corp's moon fractures" in the Mining tab. High-sec moons are treated as ubiquitous (R4) only.
- Ice fields follow faction space, and gas sites are region-specific signatures. The system finder narrows by security and region, but you still need to confirm with your scanner. Gas Cloud Harvesting is modelled as one harvester per level.
- Notifications only fire while the app is open (a background tab or the installed window is fine). There is no server to push them.
- Undercut checks compare only orders at the same station (not ranged buy orders elsewhere). ESI order books are cached for about 5 minutes.
- Realized profit spreads broker fees across items in proportion to sales value, because the journal doesn't tie relisting fees to a particular order. Build cost uses today's mineral prices.
- Remap and implant advice assumes the attributes ESI returns already include your implants. Base attributes are worked out from that.
- The planner's PI term uses your measured colony output and scales it by Command Center Upgrades level (an estimate).
