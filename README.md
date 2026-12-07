# SwingTrading

## Swing v1 audit candidate

Run an end-of-day research scan with `python scan.py --rules swing-v1`.
This version scores regular-session setups with published point components,
separates modeled target multiples from measured overhead room, and flags
heavy selling, failed pivots, and recent volume shocks. Risk-off and unknown
regimes pause new risk. Choppy risk is halved. The November 8, 2026 NSE
Muhurat session is excluded from signal indicators. The raw record remains
available for price continuity and modeling existing exits.

For a prospective holdout, freeze the strategy before collecting future
sessions and keep the dates and rules fixed. Existing windows use the current
constituent roster unless dated membership input is supplied. These results
are historical research and keep their original assumptions. Delivery data
is sourced from the current NSE deliverable report when available. Historical
broker candles, FII/DII flows, and bulk/block coverage are separate inputs.


Swing Desk is a local Nifty 500 swing-trade research screener for Windows. It ranks end-of-day breakouts, pullbacks, and tight consolidations, then shows conditional targets, invalidation levels, and position-size scenarios.

## Run locally

Install Python 3.10 or newer and Node.js 24. Run the following once to install and build the frontend. On later runs, use `Run scan.cmd` or run the scanner directly.

```powershell
npm ci
npm run build
python scan.py
```

The scan opens `Latest scan.html`. It uses the official Nifty 500 roster and NSE cash-market bhavcopies and index closes by default. The first run downloads at least 61 sessions. Local caching speeds up subsequent runs. Coverage and exclusions appear in the report.

Use `python scan.py --help` for options. Examples:

```powershell
python scan.py --limit 10 --no-browser
python scan.py --source yahoo
python scan.py --constituents "C:\path\to\ind_nifty500list.csv"
```

## Publish a phone snapshot

Sign in to the Vercel CLI, then run `Refresh phone site.cmd`. The script rebuilds and deploys the static snapshot. It requires Node.js/npm. Vercel receives the generated dashboard, the intraday API, and its deployment configuration. The scanner, API credentials, and market-data cache stay local. Position sizing runs in the browser.

Swing Desk is for research. Targets and P&L are scenarios, and the app does not submit orders.

## Dev research mode

The production snapshot in `public/` is deliberately independent of these
experiments. Use `python refresh_dev.py` for the local dev dashboard.

- `--rules baseline` preserves existing scan classification.
- `--rules tight` tests stronger breakout, pullback and consolidation filters,
  NSE EQ-only tradeability, median turnover, flat-range warning, and Wilder ATR.
- `--rules leader-baseline` adds 200-day and relative-strength qualification
  to baseline setups. `--rules leadership` combines leadership and tightened setups.
- `--regime-gate` opts into risk sizing. Missing inputs produce an unknown
  state and block new modeled entries when this gate is enabled. Industry
  relative strength uses group constituents versus Nifty 50 as a proxy.
  Use `--sector-floor -1` to test the proposed minimum of -1 percentage point.
- Supply `--corporate-actions actions.local.csv` with columns
  `symbol,ex_date,price_factor,source` to apply independently verified split
  and bonus factors. The factor is new price basis divided by old price basis.
  Unresolved price/ISIN breaks are excluded, never heuristically adjusted.
- Supply `--risk-flags flags.local.csv` with
  `symbol,date,end_date,type,source`. Types are earnings, ex-date, ASM, GSM,
  T2T, and circuit. Use the effective date and end date for active surveillance
  flags. For earnings and ex-date, the warning window is 10 calendar days.
  `--block-flagged` enables a hard exclusion on matching flags. Missing feeds
  are indicated in the dashboard. For replays with blocking, each row must
  include `known_on`, the first session when the flag was verifiably known
  by the scan cutoff. A flag cannot affect a session before that date.
- `python refresh_dev.py --backtest-sessions 24` runs both exit variants.
  Fixed exits close at the full-position T2 or session 10, subject to stops.
  The hybrid sells half at T1, targets T2 on the remainder, and moves the remainder's stop to cover modeled
  entry costs and the flat sell charge. Its EMA signal exits at the next open.
  Single-exit trailing arms at +1.25R, uses a cost-adjusted stop and the same
  EMA exit, and closes the whole position at T2 if reached first. It times out
  after 10 sessions if unarmed and 20 sessions if armed. Stop changes based
  on an intraday high apply to later sessions in the daily-bar model.
  Next-session signals expire if unfilled; gaps, stop-first ordering,
  cash limits, and per-sell flat costs are modeled. Open positions are
  marked to market and excluded from closed-trade expectancy.
- To compare baseline, Risk-off blocking, nonnegative industry relative
  strength, and their combined Stage-2/tight-entry variant, run
  `python research.py --history-dir cache/nse --window 2026-12-04:20`.
  Each variant runs all three exits on the same dates. The Risk-off-only gate
  also blocks unknown regimes and keeps full Choppy sizing. Repeat `--window` for
  disjoint evaluation periods. For longer runs, supply a verified normalized
  version-2 NSE session archive via `--history-dir`. For example,
  `python archive_nse.py 2023-01-01 2026-12-04` reads public legacy and UDiFF
  cash bhavcopies and index files into `cache/nse`. Check reported failures
  and verify coverage against the exchange calendar before research. The
  scanner rejects gaps longer than a week within the required date window.
  Use `--roster-dir` for official dated roster CSVs named by effective date
  (YYYY-MM-DD.csv). Current-constituent runs remain survivorship-biased.
  Replay reports use the prior close as the shared portfolio/benchmark start,
  and report realized trade P&L and open marks separately.
- For a local daily refresh, run `Schedule dev refresh.ps1 -Register` in
  PowerShell. It registers a Windows task at 17:30 IST, keeps the old report
  if the current session is not available, and never pushes or deploys.

## NSE intraday lab

The opening-range lab adapts the scanner, entry, exit, sizing, risk and replay
ideas from [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill)
by Jake Schincariol (MIT, reviewed at revision 3d0f4ef). Swing Desk implements
these calculations locally. The upstream Codex skills are optional and use
their own US-market assumptions.

On the Vercel deployment, expand **NSE intraday lab**, type a company
name or NSE ticker, choose a result from the official Nifty 500 list, and
select **Load five-minute bars**. A **Trade plan** also opens the lab
with that stock selected. The same-origin service retrieves recent Yahoo
Finance five-minute cash-equity bars. The dashboard shows the source and
last completed bar, and can refresh the selected symbol every minute while
the lab is open. The feed is for research and may be delayed or unavailable.

Locally, run `npm ci` followed by `npm run dev` (Node 24 recommended) and open
`http://127.0.0.1:8904/`. Run `python refresh_dev.py` to regenerate the local
dashboard snapshot. When opening the HTML directly from disk, use an
export from your data provider as a fallback with this header:

```csv
symbol,timestamp,open,high,low,close,volume
EXAMPLE,2026-12-04T09:15:00+05:30,100,101,99,100.50,1250
```

Timestamps must be bar-opening times in IST. Use official NSE session dates
and regular 09:15–15:30 sessions. Include the three opening bars and continuous
bars through the exit or 15:20. The parser validates OHLC, rejects duplicate
intervals, and skips unfinished bars. The feed provides completed chart bars,
with no exchange membership check or background alerts. Opening-range confirmations
use an optional volume multiple of the opening range average. A completed
confirmation can fill on the next bar open if it remains within the chase
limit. Simulated costs and risk are in INR. Each stock-session is independent,
with no assumption about portfolio-level fills or simultaneous capital.

The existing end-of-day scan remains the watchlist and longer-horizon replay.
The lab adds a shorter-horizon replay, and links to official NSE announcements
and board meetings for manual catalyst checks. Broker execution, US political
disclosures and SEC or Alpaca integrations are outside the Swing Desk lab.
The dashboard does not transmit imported CSVs or place orders.

## Automatic post-close build

The `Refresh NSE swing dashboard` workflow checks daily at 16:30, 17:00 and 17:30 IST
on GitHub's default `main` branch. Runs before the regular close preserve the last snapshot. The scanner validates the roster from Nifty Indices and falls back to the official NSE Archives URL when needed. GitHub may start scheduled
runs later. It checks for the current final NSE cash and index files, keeps
the existing dashboard when the exchange has no final file, and commits
only an updated `public/snapshot.json`. The workflow can also be started from
the Actions tab on `main`.

If automatic Vercel Git deployments do not publish bot-authored snapshot
commits, create a deploy hook for `main` in the linked Vercel project and set
it as a GitHub Actions secret named `VERCEL_DEPLOY_HOOK`. The workflow will
call it after a successful current-session refresh. The hook stays in
GitHub secrets. Deploy the repository root to include the intraday API.
The manual Windows launcher builds React, generates a fresh JSON snapshot, and stages both with the intraday API.

## Focus watchlist and research

Open Intraday Lab to see up to eight plans from the last swing scan. The
watchlist excludes known earnings flags and gates new scenarios in a Risk-off
or unknown regime. It inherits the published ruleset and does not treat
missing event coverage as verified. The stricter leadership rules remain
available via the existing scan flags.

The lab uses next-session completed bars, the larger of the daily trigger
and opening-range high, a daily ATR chase limit, a buffered structure stop,
same-slot RVOL, candle closing strength, and stock and Nifty BeES VWAP.
Nifty BeES is a traded ETF proxy; the Nifty 50 index itself has no traded
stock volume. A qualified delivery carry shows its next-step plan. Later
daily bars are required to measure the partial exit and EMA trail outcome.
The single-symbol replay is retained as the original ORB baseline.

Fees are modeled using the published Zerodha NSE equity schedule with an
editable delivery DP fee and 0.05% per-side focus slippage. They are estimates,
and the paper journal uses observed fill prices entered locally. It stores data
only in your browser. It does not connect to a brokerage account.

For archive testing, run:

```text
node focus_research.mjs FIVE_MIN_CSV_DIR DATED_PLANS.json DAILY_BARS.json REPORT.json
```

The CSV directory takes the same schema as the lab, including NIFTYBEES.
Use disjoint files to avoid duplicate symbol/sessions and include at least
20 sessions of RVOL warmup. The plans JSON is an array of point-in-time
candidate records, each with `session,ticker,industry,regime,quality,trigger,
stop,atr,max_chase,resistance`. Daily bars are a JSON object keyed by symbol,
with exchange-session bars sorted by date and fields `date,open,high,low,close`.
The output compares both exit modes, cash and portfolio risk constraints,
closed-trade expectancy, and realized drawdown. Open positions are held at
cost in that curve. Historical archive validation and a mark-to-market curve
require complete point-in-time market and membership data.


### Paper account checks

Trade plan shows available paper cash, open stop risk, and drawdown for confirmed
paper positions. Paper exit proceeds are held until explicitly marked settled in
the journal. With incomplete manual marks, drawdown uses realized P&L. At 4%
drawdown, new paper risk is halved. At 8%, new paper entries pause, while exits
are available. The order ticket is a review of the NSE cash delivery scenario.

Export the paper account JSON from Intraday lab to move both positions and
journal to another device. Restoring that backup replaces both. This is a manual
transfer. Live prices and broker settlement are separate integrations.

For exact offline archive checks, supply `--session-calendar path/to/calendar.csv`
along with `--history-dir`. Use one sorted `session` column with verified NSE
session dates covering the replay and indicator warm-up through the cutoff.


The daily snapshot consumes the last verified `data/verified-nse-actions.csv`
from main. Missing or invalid factors do not block publication. Unresolved
price-basis changes still go to review. The market coverage panel reports
the latest loaded split or bonus ex-date separately from the NSE session.

The independent `Refresh verified NSE corporate actions` workflow runs at
20:10 IST. It checks a rolling window against official announcements and
cash bhavcopies, then appends only verified factors. The optional
`NSE_VERIFIED_ACTION_CSV_URL` secret supplies a verified HTTPS feed to this
workflow. Download, validation, or factor-conflict failures preserve the
last good factor file, while the stock scan continues independently.

The stock scan still accepts a verified calendar of events from
`NSE_VERIFIED_EVENT_CSV_URL`. Its rows need point-in-time `known_on`
information to apply historical blackouts.

The Leading contractions shortlist filters baseline plans to pullbacks and
tight consolidations with nonnegative industry relative strength. In Trade
plan, the uncapped EMA20 option saves the exit policy with the paper position.
The paper book still records exits manually. Delivery Focus pullback sizing
uses the lower of the reversal candle low and the daily plan stop before
applying the existing ATR buffer.

The paper book uses a newer compatible NSE daily close when available, including
for Nifty 500 holdings that dropped out of the shortlist. The price basis
must reach the entry or the last manually reconciled mark. The book shows the
price date and source. A manual mark can cover holdings outside that daily feed.


### React frontend

Vite builds the React views in `frontend` and copies the versioned
`public/snapshot.json` into `dist`. The browser reads that JSON on hosted
deployments. The Vercel intraday function stays under `api`. Local Vite
serves the same endpoint and prefers `dev-preview/snapshot.json` when present.
Use the URL printed by Vite if the default port is occupied.

The scheduled scan generates JSON with Python alone. To export an offline
HTML report, run the Vite build first and then `python scan.py`. Python embeds
the new scan snapshot into the inlined React build. Existing browser
paper-account storage keys and backup formats carry forward. The offline
file supports CSV import, while live bar downloads need the app server.

Historical replay includes frozen research comparisons through December 4, 2026.
The 1,000-session and July 2023 to July 2024 windows compare baseline and strict
Stage-2. The 600-session view also includes Stage-2 with half
risk in Choppy and no hard industry floor. Use the 150-session view for more
detailed tests of the regime and industry filters. The daily snapshot refresh
updates the active replay cards independently of these comparisons.

Replay diagnostics attribute closed trades to their entry setup and final exit
reason. The P&L of a partial exit is included in the closed trade's total. Open
positions are excluded from these breakdowns. Add `--replay-diagnostics` to
`scan.py` when running a backtest, or use `research.py` to include the additional
scenarios automatically. The uncapped mode arms a fee-adjusted breakeven stop at
+1.25R, exits at the next open after a close below the 10-day EMA, and caps the
hold at 40 sessions after arming, measured from entry. Unarmed positions retain
the 10-session time stop. The contraction scenarios restrict entries to
pullbacks and tight consolidations, then compare Risk-on only with half risk in
Choppy. These experiments leave the daily scan's active rules unchanged.

### Intraday and NSE event sources

The optional DhanHQ candle adapter is selected on the server with
`INTRADAY_PROVIDER=dhan`. Configure `DHAN_ACCESS_TOKEN` and
`DHAN_NSE_SECURITY_IDS`, a JSON object mapping NSE tickers (including
`NIFTYBEES`) to verified Dhan security IDs. Protect the deployment before
enabling broker-backed data and confirm that the account's data terms allow
your deployment. The public demo uses Yahoo when no provider is selected.
Dhan mode returns its own errors and never substitutes Yahoo.

The scheduled current-session scan uses `--nse-earnings` to check official
board announcements for results within ten calendar days and cash bhavcopy
series BE/BZ for trade-for-trade. The official board feed is current only.
Historical replay still needs dated event sources. Scheduled scans check
the official same-session NSE ASM and GSM reports.

### ICICI Direct Breeze candles

For an authorized private deployment, set `INTRADAY_PROVIDER=breeze` and
configure the server variables `BREEZE_API_KEY`, `BREEZE_SESSION_TOKEN` and
`BREEZE_NSE_STOCK_CODES`. The last value maps NSE tickers, including
`NIFTYBEES`, to verified ICICI Direct stock codes from the Breeze
instrument list. The adapter uses the authenticated historical candle
endpoint and divides longer relative-volume windows into requests below
the documented candle limit. It exposes the selected provider in the
response header. Confirm the account's data terms before enabling it.


For a local broker connection, put the selected provider and its server-only
credentials in `.env.local` in the project directory. Restart Vite and use its
loopback URL. If running a separate private deployment, use its server-side
environment settings and protect access before enabling broker data.

For archive recovery, `archive_nse.py` uses one paced request stream and honors
transient rate limits. An access refusal stops retrieval and preserves the cache.
Use a verified session calendar to distinguish missing sessions from holidays.
The factor utility reads NSE corporate-action announcements and checks their
price basis against cached cash bhavcopies. It reports unresolved cases for
review. Supply its output with `--corporate-actions` after inspecting it.

```powershell
python nse_actions.py 2021-01-01 2026-12-04 --history-dir cache/nse --output actions.local.csv
python research.py --history-dir cache/nse --window 2026-12-04:20 --variant v2-soft-sector --variant v2-sector-minus-2
```

The hosted refresh can publish EOD prices and cash-series flags if the board
meeting endpoint is unavailable. The snapshot labels earnings coverage as
unavailable in that case. ASM/GSM are checked independently and unavailable
coverage is displayed by report. Current memberships are excluded from past signals.

### Swing and Focus validation

The daily research option `--rules leadership-wide --risk-off-only --sector-floor 0
--replay-diagnostics` excludes breakout entries from the wide-stop trial. Its
stop uses the five-session low minus 0.25 ATR, with a minimum distance of 1.25
ATR from the trigger and a maximum distance of 3 ATR. The new runner arms its
fee-adjusted breakeven stop only after a daily close at +1.25R. It exits at the
next open after a close below the 20-day EMA, with a 60-session armed cap
measured from entry. An unarmed trade still expires after 10 sessions.
The separate sizing trial uses 0.75% initial risk and 5% portfolio heat.
Replay assumes zero return on idle cash. Historical event exclusions require
verified dated inputs with `known_on`. The public scan reports live feed
coverage and filters known events independently of these experiments.

The Focus watchlist models the intraday target or the 15:20 exit, and filters
known event flags and fee-heavy trades. Delivery exits on a completed close
below VWAP at the next available bar open. Qualifying contraction entries can
carry with an uncapped daily EMA20 trail. To prepare historical Focus plans,
run the daily replay with `--replay-plans --json-only --result-json` and pass
that JSON directly to `focus_research.mjs`. Supply authorized five-minute NSE
stock and Nifty BeES bars and split-compatible daily bars for carry. The Focus
report includes the benchmark's tested date range and modeled fee/event
exclusions. Use the private Breeze or Dhan setup above for authorized data.
