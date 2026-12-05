# SwingTrading

Swing Desk is a local Nifty 500 swing-trade research screener for Windows. It ranks end-of-day breakouts, pullbacks, and tight consolidations, then shows conditional targets, invalidation levels, and position-size scenarios. It can prepare compact research prompts for a local Vibe-Trading instance.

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
