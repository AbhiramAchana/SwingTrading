"""Local end-of-day Nifty 500 swing screener. Python 3.10+, standard library only."""
import argparse
import concurrent.futures
import csv
import datetime as dt
import io
import json
import math
import pathlib
import statistics
import urllib.parse
import urllib.request
import webbrowser
import nse

ROOT = pathlib.Path(__file__).resolve().parent
CACHE = ROOT / "cache"
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
CONSTITUENTS = "https://www.niftyindices.com/IndexConstituent/ind_nifty500list.csv"
BENCHMARK = "^NSEI"


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=15) as response:
        return response.read()


def constituents(csv_path):
    content = csv_path.read_bytes() if csv_path else fetch(CONSTITUENTS)
    rows = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
    roster = {}
    for row in rows:
        symbol = (row.get("Symbol") or "").strip()
        if symbol and all(c.isalnum() or c in "-&_" for c in symbol):
            roster[symbol] = (row.get("Industry") or "").strip()
    if len(roster) != 500:
        raise ValueError(f"Expected 500 unique Nifty 500 symbols, found {len(roster)}.")
    return roster


def bars(symbol, cutoff):
    encoded = urllib.parse.quote(symbol, safe="")
    path = CACHE / (encoded + ".json")
    if path.exists():
        previous = json.loads(path.read_text(encoding="utf-8"))
        if previous and previous[-1][0] == cutoff:
            return previous
    for host in ("query1", "query2"):
        try:
            url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{encoded}?range=6mo&interval=1d"
            chart = json.loads(fetch(url))["chart"]["result"][0]
            quote = chart["indicators"]["quote"][0]
            rows = []
            for stamp, high, low, close, volume in zip(
                chart["timestamp"], quote["high"], quote["low"],
                quote["close"], quote["volume"]
            ):
                day = dt.datetime.fromtimestamp(stamp, IST).date().isoformat()
                if day <= cutoff and all(
                    isinstance(x, (int, float)) and math.isfinite(x)
                    for x in (high, low, close, volume)
                ) and 0 < low <= close <= high and volume >= 0:
                    rows.append([day, high, low, close, volume])
            if rows:
                path.write_text(json.dumps(rows), encoding="utf-8")
            return rows
        except (OSError, ValueError, KeyError, TypeError, IndexError):
            continue
    raise RuntimeError("Yahoo price history unavailable")


def assess(symbol, industry, rows, benchmark, min_turnover):
    latest = benchmark[-1][0]
    if not rows or rows[-1][0] != latest:
        return "stale", None
    prior_date = benchmark[-21][0]
    prior = next((row[3] for row in rows if row[0] == prior_date), None)
    if len(rows) < 60 or prior is None:
        return "short history", None
    close = rows[-1][3]
    avg20 = statistics.mean(row[3] for row in rows[-20:])
    avg50 = statistics.mean(row[3] for row in rows[-50:])
    turnover = statistics.mean(row[3] * row[4] for row in rows[-21:-1])
    rel = close / prior - benchmark[-1][3] / benchmark[-21][3]
    prev_high = max(row[1] for row in rows[-21:-1])
    avg_volume = statistics.mean(row[4] for row in rows[-21:-1])
    vol_ratio = rows[-1][4] / avg_volume if avg_volume else 0
    if not (close > avg20 > avg50 and rel > 0 and turnover >= min_turnover):
        return "screened", None
    if close > prev_high and vol_ratio >= 1.25:
        setup, trigger, invalidation = "Breakout", prev_high, min(r[2] for r in rows[-5:])
    elif 0 <= (close - avg20) / avg20 <= .03:
        setup = "Pullback"
        trigger, invalidation = max(r[1] for r in rows[-3:]), min(r[2] for r in rows[-5:])
    elif (max(r[1] for r in rows[-5:]) - min(r[2] for r in rows[-5:])) / close <= .045:
        setup = "Tight consolidation"
        trigger, invalidation = max(r[1] for r in rows[-5:]), min(r[2] for r in rows[-5:])
    else:
        return "screened", None
    if trigger <= invalidation:
        return "screened", None
    status = "Extended" if close > trigger * 1.03 else ("Triggered" if close > trigger else "Watch")
    entry = max(close, trigger)
    overhead = [rows[i][1] for i in range(max(2, len(rows) - 60), len(rows) - 2)
                if rows[i][1] > entry and
                rows[i][1] == max(r[1] for r in rows[i-2:i+3])]
    resistance = min(overhead) if overhead else None
    atr = statistics.mean(max(row[1] - row[2], abs(row[1] - prev[3]), abs(row[2] - prev[3]))
                          for prev, row in zip(rows[-15:-1], rows[-14:]))
    risk = entry - invalidation
    target1 = min(entry + 1.5 * risk, resistance) if resistance else entry + 1.5 * risk
    target2 = entry + 2.5 * risk
    rr = (target1 - entry) / risk
    quality = "Wait for room" if rr < 1.25 else "Plan ready"
    if status == "Extended":
        quality = "Extended"
    return "screened", {
        "ticker": symbol, "industry": industry, "close": close, "setup": setup,
        "status": status, "trigger": trigger, "stop": invalidation,
        "entry": entry, "target": target1, "target2": target2, "resistance": resistance,
        "rr": rr, "risk": risk, "atr": atr, "quality": quality,
        "rs": rel * 100, "volume": vol_ratio, "turnover": turnover,
        "score": (status != "Extended", quality == "Plan ready", rr, rel, vol_ratio),
    }


def scan(args):
    CACHE.mkdir(exist_ok=True)
    roster = constituents(args.constituents)
    today = dt.datetime.now(IST)
    cutoff = today.date()
    if today.time() < dt.time(16, 0):
        cutoff -= dt.timedelta(days=1)
    while args.source == "yahoo" and cutoff.weekday() >= 5:
        cutoff -= dt.timedelta(days=1)
    sessions = None
    if args.source == "nse":
        sessions = nse.history(cutoff, CACHE / "nse")
        benchmark = [[day, *data["index"], 0] for day, data in sessions]
    else:
        benchmark = bars(BENCHMARK, cutoff.isoformat())
    if len(benchmark) < 60:
        raise ValueError("Nifty 50 benchmark has fewer than 60 usable daily bars.")
    session = benchmark[-1][0]
    watchlist = list(roster)[:args.limit] if args.limit else list(roster)

    def evaluate(symbol):
        if sessions:
            status, rows = nse.stock_history(symbol, sessions)
            if status != "screened":
                return status, None
            return assess(symbol, roster[symbol], rows, benchmark, args.min_turnover * 10_000_000)
        try:
            rows = bars(symbol + ".NS", session)
        except RuntimeError:
            return "unavailable", None
        return assess(symbol, roster[symbol], rows, benchmark, args.min_turnover * 10_000_000)

    coverage = {"screened": 0, "stale": 0, "short history": 0, "unavailable": 0,
                "no NSE bar": 0, "price-basis review": 0}
    candidates = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for count, (status, data) in enumerate(pool.map(evaluate, watchlist), 1):
            coverage[status] += 1
            if data:
                candidates.append(data)
            if count % 25 == 0 or count == len(watchlist):
                print(f"Checked {count}/{len(watchlist)} symbols", flush=True)
    candidates.sort(key=lambda row: row["score"], reverse=True)
    return {
        "session": session, "expected_date": cutoff.isoformat(),
        "universe": len(roster), "attempted": len(watchlist), "coverage": coverage,
        "min_turnover": args.min_turnover, "candidates": candidates,
        "constituents": "User-supplied CSV" if args.constituents else "Nifty Indices",
        "price_source": "NSE official cash bhavcopy and index closes" if sessions else "Yahoo Finance daily OHLCV",
    }


def report(result):
    template = (ROOT / "dashboard.html").read_text(encoding="utf-8")
    data = json.dumps(result, ensure_ascii=False).replace("<", "\\u003c")
    path = ROOT / "Latest scan.html"
    path.write_text(template.replace("/*SCAN_DATA*/ null", data), encoding="utf-8")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--constituents", type=pathlib.Path, help="Official CSV downloaded manually")
    parser.add_argument("--min-turnover", type=float, default=10, help="20-day average daily turnover, in crore INR")
    parser.add_argument("--limit", type=int, choices=range(1, 501), metavar="1-500", help="Smaller diagnostic scan")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--source", choices=("nse", "yahoo"), default="nse")
    parser.add_argument("--publish-dir", type=pathlib.Path, help="Write an index.html snapshot for static hosting")
    args = parser.parse_args()
    if not math.isfinite(args.min_turnover) or args.min_turnover < 0:
        parser.error("--min-turnover must be finite and non-negative")
    try:
        path = report(scan(args))
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f"Scan failed: {error}\nAny previous report was kept.\n")
    print(f"Saved {path}", flush=True)
    if args.publish_dir:
        args.publish_dir.mkdir(parents=True, exist_ok=True)
        (args.publish_dir / "index.html").write_bytes(path.read_bytes())
    if not args.no_browser:
        webbrowser.open(path.as_uri())


if __name__ == "__main__":
    main()
