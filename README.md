# SwingTrading

Swing Desk is a local Nifty 500 swing-trade research screener for Windows. It ranks end-of-day breakouts, pullbacks, and tight consolidations, then shows conditional targets, invalidation levels, and position-size scenarios.

## Run locally

Install Python 3.10 or newer and double-click `Run scan.cmd`, or run:

```powershell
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

Sign in to the Vercel CLI, then run `Refresh phone site.cmd`. The script rebuilds and deploys the static snapshot. It requires Node.js/npm. Vercel receives the generated dashboard only. The scanner, API credentials, and market-data cache stay local. Position sizing runs in the browser.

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
  are indicated in the dashboard. Use only point-in-time flags for a replay.
- `python refresh_dev.py --backtest-sessions 24` runs both exit variants.
  V0 fixed exits close at the full-position T2 or session 10, subject to stops.
  The hybrid tests half at T1 and a next-open EMA exit after a closing signal.
  Next-session signals expire if unfilled; gaps, stop-first ordering,
  cash limits, and per-sell flat costs are modeled. Open positions are
  marked to market and excluded from closed-trade expectancy.
- To compare V0–V4 over fixed windows run, for example,
  `python research.py --window 2026-12-04:24`. Repeat `--window` for
  disjoint evaluation periods. For longer runs, supply a verified normalized
  version-2 NSE session archive via `--history-dir`; the public UDiFF loader
  does not backfill older legacy formats. Use `--roster-dir` for official dated roster CSVs named by effective
  date (YYYY-MM-DD.csv). Current-constituent runs remain survivorship-biased.
- For a local daily refresh, run `Schedule dev refresh.ps1 -Register` in
  PowerShell. It registers a Windows task at 17:30 IST, keeps the old report
  if the current session is not available, and never pushes or deploys.

## NSE intraday lab

The opening-range lab adapts the scanner, entry, exit, sizing, risk and replay
ideas from [day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill)
by Jake Schincariol (MIT, reviewed at revision 3d0f4ef). Swing Desk implements
these calculations locally. The upstream Codex skills are optional and use
their own US-market assumptions.

Run `python refresh_dev.py` to regenerate the local dashboard, then expand
**NSE intraday lab**. Upload an export of historical five-minute NSE cash
equity bars with this header:

```csv
symbol,timestamp,open,high,low,close,volume
EXAMPLE,2026-12-04T09:15:00+05:30,100,101,99,100.50,1250
```

Timestamps must be bar-opening times in IST. Use official NSE session dates
and regular 09:15–15:30 sessions. Include the three opening bars and continuous
bars through the exit or 15:20. The parser validates OHLC, rejects duplicate
intervals, and skips unfinished bars. It does not fetch or verify a live quote,
confirm exchange membership, or schedule alerts. Opening-range confirmations
use an optional volume multiple of the opening range average. A completed
confirmation can fill on the next bar open if it remains within the chase
limit. Simulated costs and risk are in INR. Each stock-session is independent,
with no assumption about portfolio-level fills or simultaneous capital.

The existing end-of-day scan remains the watchlist and longer-horizon replay.
The lab adds a shorter-horizon replay, and links to official NSE announcements
and board meetings for manual catalyst checks. Broker execution, US political
disclosures and SEC or Alpaca integrations are outside the Swing Desk lab.
The dashboard does not transmit imported CSVs or place orders.
