"""Local end-of-day Nifty 500 swing screener. Python 3.10+, standard library only."""
import argparse
import concurrent.futures
import csv
import datetime as dt
import io
import json
import math
import pathlib
import tempfile
import statistics
import urllib.parse
import urllib.request
import webbrowser
import nse
import strategy
import backtest

ROOT = pathlib.Path(__file__).resolve().parent
CACHE = ROOT / "cache"
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
CONSTITUENTS = "https://www.niftyindices.com/IndexConstituent/ind_nifty500list.csv"
CONSTITUENTS_ARCHIVE = "https://archives.nseindia.com/content/indices/ind_nifty500list.csv"
BENCHMARK = "^NSEI"
# NSE CMTR/76941 announced the shortened Muhurat session.
SPECIAL_SESSIONS = {"2026-11-08"}


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=15) as response:
        return response.read()


def constituent_catalog(csv_path):
    if csv_path:
        return parse_constituent_catalog(csv_path.read_bytes())
    failures = []
    for name, url in (("Nifty Indices", CONSTITUENTS), ("NSE Archives", CONSTITUENTS_ARCHIVE)):
        try:
            catalog = parse_constituent_catalog(fetch(url))
        except (OSError, ValueError) as error:
            failures.append(f"{name}: {error}")
            continue
        if failures:
            print(f"Using validated constituent roster from {name}. Primary source: {failures[0]}", flush=True)
        return catalog
    raise ValueError("Official Nifty 500 roster unavailable. " + " | ".join(failures))


def parse_constituent_catalog(content):
    rows = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
    catalog = {}
    for row in rows:
        symbol = (row.get("Symbol") or "").strip()
        if symbol and all(c.isalnum() or c in "-&_" for c in symbol):
            catalog[symbol] = {
                "name": (row.get("Company Name") or symbol).strip() or symbol,
                "industry": (row.get("Industry") or "").strip(),
            }
    if len(catalog) != 500:
        raise ValueError(f"Expected 500 unique Nifty 500 symbols, found {len(catalog)}.")
    return catalog


def constituents(csv_path):
    return {symbol: company["industry"] for symbol, company in constituent_catalog(csv_path).items()}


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
    entry = max(close, trigger)
    overhead = [rows[i][1] for i in range(max(2, len(rows) - 60), len(rows) - 2)
                if rows[i][1] > entry and
                rows[i][1] == max(r[1] for r in rows[i-2:i+3])]
    resistance = min(overhead) if overhead else None
    atr = statistics.mean(max(row[1] - row[2], abs(row[1] - prev[3]), abs(row[2] - prev[3]))
                          for prev, row in zip(rows[-15:-1], rows[-14:]))
    status = "Extended" if close > trigger + .35 * atr else ("Triggered" if close > trigger else "Watch")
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
    roster_archive = []
    if args.roster_dir:
        for file in sorted(args.roster_dir.glob("????-??-??.csv")):
            effective = dt.date.fromisoformat(file.stem).isoformat()
            roster_archive.append((effective, constituent_catalog(file)))
        if not roster_archive:
            raise ValueError("No dated constituent files in --roster-dir")
    else:
        catalog = constituent_catalog(args.constituents)

    def catalog_on(date):
        if not roster_archive:
            return catalog
        match = next((members for effective, members in reversed(roster_archive)
                      if effective <= date), None)
        if match is None:
            raise ValueError(f"No point-in-time roster available on {date}")
        return match

    def roster_on(date):
        return {symbol: stock["industry"] for symbol, stock in catalog_on(date).items()}
    today = dt.datetime.now(IST)
    cutoff = args.live_session or args.backtest_end or today.date()
    if not (args.backtest_end or args.live_session) and today.time() < dt.time(16, 0):
        cutoff -= dt.timedelta(days=1)
    while args.source == "yahoo" and cutoff.weekday() >= 5:
        cutoff -= dt.timedelta(days=1)
    sessions = None
    extended_history_available = None
    stage2 = args.rules == "stage2-contraction"
    revised = args.rules == "swing-v1"
    diagnostics = revised or stage2
    model_rules = "leadership" if stage2 else args.rules
    if args.source == "nse":
        required = (253 if model_rules in ("leadership","leadership-wide","leader-baseline") else 61) + args.backtest_sessions
        if diagnostics:
            required = 253 + args.backtest_sessions + 1
        if args.history_dir:
            sessions = nse.read_history(cutoff, args.history_dir, required, args.session_calendar)
        elif diagnostics:
            cache = CACHE / "nse"
            short_count = 62 + args.backtest_sessions
            for count in (required, short_count):
                try:
                    cached = nse.read_history(cutoff, cache, count)
                except ValueError:
                    continue
                if cached[-1][0] == cutoff.isoformat():
                    sessions = cached
                    break
            if stage2 and (sessions is None or len(sessions) < required):
                try:
                    sessions = nse.history(cutoff, cache, required)
                except (OSError, ValueError) as error:
                    print(f"Stage-2 archive warm-up unavailable: {error}", flush=True)
            if sessions is None:
                sessions = nse.history(cutoff, cache, short_count)
            if len(sessions) < required:
                print("Extended NSE history unavailable. Longer-horizon diagnostics may be missing.", flush=True)
        else:
            sessions = nse.history(cutoff, CACHE / "nse", required)
        if diagnostics:
            extended_history_available = len(sessions) >= required
        benchmark = [[day, *data["index"], 0] for day, data in sessions]
    else:
        benchmark = bars(BENCHMARK, cutoff.isoformat())
    if len(benchmark) < 60:
        raise ValueError("Nifty 50 benchmark has fewer than 60 usable daily bars.")
    session = benchmark[-1][0]
    if args.require_session and session != args.require_session:
        raise ValueError(f"Latest official session is {session}, expected {args.require_session}")
    current_roster = roster_on(session)
    watchlist = list(current_roster)[:args.limit] if args.limit else list(current_roster)

    flags = strategy.risk_flags(args.risk_flags)
    earnings = {}
    earnings_loaded = False
    if args.nse_earnings:
        try:
            earnings = nse.board_earnings(session)
            earnings_loaded = True
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f"NSE board meetings unavailable: {error}. Publishing without earnings coverage.", flush=True)
    surveillance = {}
    if args.nse_surveillance:
        for kind in ("ASM","GSM"):
            try:
                surveillance[kind] = nse.surveillance_flags(session,kind)
            except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
                print(f"NSE {kind} report unavailable: {error}. Publishing without that coverage.", flush=True)
    undated_flags = sum(not flag.get("known_on") for rows in flags.values() for flag in rows)
    if args.backtest_sessions and args.block_flagged and undated_flags:
        raise ValueError("Every risk flag needs known_on for a replay with event blocking")
    try:
        adjustments = strategy.corporate_actions(args.corporate_actions)
    except (OSError, ValueError, TypeError, KeyError, csv.Error) as error:
        if not args.allow_missing_actions:
            raise
        print(f"Corporate-action factors unavailable: {error}. Continuing with price-basis checks.", flush=True)
        adjustments = {}
    strict = model_rules in ("tight","leadership","leadership-wide")
    history_size = 253 if diagnostics else 252 if model_rules in ("leadership","leadership-wide","leader-baseline") else 60
    amount = args.min_turnover * 10_000_000
    exclusions = {}
    screening_flags = {}

    def screening(window, index):
        current = roster_on(index[-1][0])
        if diagnostics:
            if index[-1][0] in SPECIAL_SESSIONS:
                return [], None
            index = [bar for bar in index if bar[0] not in SPECIAL_SESSIONS]
        members = list(current)[:args.limit] if args.limit else list(current)
        def evaluate(symbol):
            if window:
                status, rows = nse.stock_history(symbol, window, history_size, strict, adjustments)
                if revised and status != "screened":
                    status, rows = nse.stock_history(symbol, window, 61, strict, adjustments)
                if status != "screened":
                    return status, []
                if diagnostics:
                    rows = [bar for bar in rows if bar[0] not in SPECIAL_SESSIONS]
                return status, rows[-252:] if stage2 else rows
            try:
                return "screened", bars(symbol + ".NS", session)
            except RuntimeError:
                return "unavailable", []
        if window:
            entries = {symbol: evaluate(symbol) for symbol in members}
        else:
            with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                entries = dict(zip(members, pool.map(evaluate, members)))
        histories = {s: rows for s,(status,rows) in entries.items() if status == "screened"}
        context_window = [record for record in window if not diagnostics or record[0] not in SPECIAL_SESSIONS] if window else None
        context = strategy.market_context(context_window, histories, current) if context_window else None
        screen_date = index[-1][0]
        screened = []
        for symbol, (status, rows) in entries.items():
            data = None
            applicable = strategy.applicable_flags(flags[symbol], screen_date, historical=screen_date != session)
            if screen_date == session and args.nse_earnings:
                applicable.extend(earnings.get(symbol, ()))
            if screen_date == session:
                applicable.extend(report[symbol] for report in surveillance.values() if symbol in report)
            if window and args.nse_earnings and screen_date == session:
                security = window[-1][1]["securities"].get(symbol)
                if security and security[8] in {"BE", "BZ"}:
                    applicable.append({"type":"T2T","date":session,"source":"NSE cash bhavcopy"})
            if screen_date == session and applicable:
                screening_flags[symbol] = applicable
            if status == "screened":
                if (args.block_flagged or ((args.nse_earnings or args.nse_surveillance) and screen_date == session)) and applicable:
                    status = "event or surveillance"
                elif model_rules in ("tight","leadership","leadership-wide"):
                    relative = context["sector_rs"].get(current[symbol])
                    status, data = strategy.experimental(symbol, current[symbol], rows, index,
                        amount, model_rules, relative)
                else:
                    status, data = assess(symbol, current[symbol], rows, index, amount)
                    if data and args.rules == "leader-baseline":
                        prices = [row[3] for row in rows]
                        rs60 = prices[-1]/prices[-61] - index[-1][3]/index[-61][3]
                        if not strategy.leadership(rows, rs60):
                            data = None
                    if data and context:
                        data["sector_rs"] = context["sector_rs"].get(current[symbol])
            if data and stage2 and (not extended_history_available or context["regime"] != "Risk-on" or data["setup"] not in ("Pullback", "Tight consolidation")):
                data = None
            if data and stage2 and screen_date == session:
                review = strategy.review_plan(dict(data, turnover_floor=amount), rows, preserve_stop=True)
                for field in ("grade", "rank_points", "points", "warnings", "diagnostics", "resistance_r", "resistance_net_r", "resistance_source", "resistance_cost_assumptions"):
                    data[field] = review[field]
                if data["quality"] == "Plan ready" and data["warnings"]:
                    data["quality"] = "Review"
            if data and revised:
                data["turnover_floor"] = amount
                data = strategy.review_plan(data, rows)
            if data and args.sector_floor is not None:
                sector_strength = data.get("sector_rs")
                if sector_strength is None or sector_strength*100 < args.sector_floor:
                    status, data = "sector leadership", None
            if data:
                if index[-1][0] == session and window:
                    data["daily_chart"] = [
                        {"date":day,"high":round(high,2),"low":round(low,2),"close":close,
                         "volume":round(volume),"open":round(opening,2)}
                        for day,high,low,close,volume,opening,_ in rows[-60:]
                    ]
                data["max_chase"] = data["trigger"] + .35*data["atr"]
                data["flags"] = applicable
                data["regime"] = context["regime"] if context else "Unknown"
                gated = args.regime_gate or diagnostics
                data["risk_scale"] = context["risk_scale"] if gated and context and context["regime"] != "Unknown" else (0 if gated else 1)
                if args.risk_off_only and data["regime"] in ("Risk-off", "Unknown"):
                    data["risk_scale"] = 0
                data["slots"] = 3 if data["risk_scale"] == .5 else 6
            screened.append((symbol,status,data))
        return screened, context

    screened, context = screening(sessions, benchmark)
    deliveries = {}
    if diagnostics and not args.history_dir:
        try:
            deliveries = nse.delivery_percentages(session)
        except (OSError, ValueError, csv.Error) as error:
            print(f"NSE deliverable report unavailable: {error}", flush=True)
    coverage = dict.fromkeys(("screened","stale","short history","unavailable","no NSE bar",
        "price-basis review","non-EQ series","tradeability filter","event or surveillance","sector leadership"),0)
    candidates = []
    for symbol, status, data in screened:
        coverage[status] += 1
        if status != "screened":
            exclusions.setdefault(status, []).append(symbol)
        if data:
            candidates.append(data)
    experiments = None
    replay_error = None
    replay_plans = None
    if stage2 and not extended_history_available:
        replay_error = "Stage-2 archive warm-up is incomplete."
    if args.backtest_sessions and not replay_error:
        start = len(sessions) - args.backtest_sessions
        signals = {}
        for i in range(start-1,len(sessions)-1):
            eligible, _ = screening(sessions[:i+1],benchmark[:i+1])
            signals[sessions[i][0]] = sorted((r for _,_,r in eligible
                if r and r["quality"] == "Plan ready" and r["risk_scale"] > 0),
                key=lambda r:(r["score"],r["ticker"]),reverse=True)
        if args.replay_plans:
            replay_plans = [dict(row, session=day) for day, entries in signals.items() for row in entries]
        try:
            def simulate(mode, selected_signals, **sizing):
                return backtest.simulate(sessions[start-1:], selected_signals, mode,
                    args.backtest_capital, args.round_trip_cost/100, args.dp_fee, adjustments,
                    warmup=sessions[max(0,start-60):start-1], **sizing)

            modes = ("fixed", "hybrid", "single-trail", "close-ema20") if stage2 else ("fixed", "hybrid", "single-trail")
            if args.replay_diagnostics:
                modes += ("uncapped-trail",)
            experiments = {mode: simulate(mode, signals) for mode in modes}
            if args.replay_diagnostics:
                for name, choppy_risk in (("risk-on-contraction", 0), ("half-choppy-contraction", .5)):
                    contraction = {
                        day: [dict(row, risk_scale=(choppy_risk if row["regime"] == "Choppy" else 1),
                                   slots=(3 if row["regime"] == "Choppy" else 6))
                              for row in entries
                              if row["setup"] in ("Pullback", "Tight consolidation")
                              and (row["regime"] == "Risk-on" or (choppy_risk and row["regime"] == "Choppy"))]
                        for day, entries in signals.items()
                    }
                    for mode in ("fixed", "uncapped-trail", "close-ema20"):
                        experiments[f"{name}/{mode}"] = simulate(mode, contraction)
                    if name == "risk-on-contraction" and args.rules == "leadership-wide":
                        experiments[f"{name}/close-ema20-higher-risk"] = simulate(
                            "close-ema20", contraction, risk_rate=.0075, heat_limit=.05)
        except ValueError as error:
            if not args.allow_replay_failure:
                raise
            replay_error = str(error)
            print(f"Historical replay unavailable: {error}", flush=True)
    candidates.sort(key=lambda row: (-int(row["score"][0]), -int(row["score"][1]),
                                     *(-round(part, 2) for part in row["score"][2:]), row["ticker"]))
    if diagnostics and sessions:
        regular_index = [bar for bar in benchmark if bar[0] not in SPECIAL_SESSIONS]
        rank_metrics = {}
        for span in (63,126,252):
            if len(regular_index) <= span:
                continue
            reference = regular_index[-span-1]
            closes = next(data["securities"] for day,data in sessions if day == reference[0])
            benchmark_return = regular_index[-1][3]/reference[3]-1
            ranked = []
            for symbol in current_roster:
                status, series = nse.stock_history(symbol, sessions, min(len(sessions), span+4), False, adjustments)
                if status != "screened" or symbol not in closes:
                    continue
                prior = next((bar[3] for bar in series if bar[0] == reference[0]), None)
                if prior:
                    ranked.append((series[-1][3]/prior-1-benchmark_return,symbol))
            ranked.sort()
            lower = 0
            while lower < len(ranked):
                upper = lower+1
                while upper < len(ranked) and ranked[upper][0] == ranked[lower][0]:
                    upper += 1
                for relative, symbol in ranked[lower:upper]:
                    percentile = 100*(lower+upper-1)/2/max(1,len(ranked)-1)
                    rank_metrics.setdefault(symbol,{})[str(span)] = {
                        "relative_pp": round(100*relative,2), "percentile": round(percentile,1), "coverage": len(ranked)}
                lower = upper
    else:
        rank_metrics = {}
    for candidate in candidates:
        if diagnostics:
            candidate["diagnostics"]["delivery_pct"] = deliveries.get(candidate["ticker"])
            candidate["diagnostics"] = {
                field: round(value,2) if isinstance(value,float) else value
                for field,value in candidate["diagnostics"].items()
            }
            candidate["relative_strength_windows"] = rank_metrics.get(candidate["ticker"], {})
        candidate["rs_pp"] = candidate["rs"]
        candidate["industry_rs_pp"] = None if candidate.get("sector_rs") is None else candidate["sector_rs"] * 100
        for field in ("entry","stop","trigger","target","target2","close","risk","atr","max_chase","resistance","rr",
                      "rs_pp","industry_rs_pp","resistance_r","resistance_net_r","volume"):
            if isinstance(candidate.get(field), (int, float)):
                candidate[field] = round(candidate[field], 2)
    return {
        **({"replay_plans": replay_plans} if replay_plans is not None else {}),
        "schema_version": 2, "extended_history_available": extended_history_available, "delivery_loaded": bool(deliveries), "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "session": session, "expected_date": cutoff.isoformat(),
        "universe": len(current_roster), "attempted": len(watchlist), "coverage": coverage,
        "min_turnover": args.min_turnover, "candidates": candidates,
        "exclusions": exclusions, "screening_flags": screening_flags, "context": context, "rules": args.rules,
        "flags_loaded": bool(args.risk_flags), "risk_flags_csv_loaded": bool(args.risk_flags), "nse_earnings_loaded": earnings_loaded, "nse_t2t_loaded": args.nse_earnings, "nse_surveillance_loaded": sorted(surveillance), "backtest": experiments, "replay_error": replay_error,
        "regime_gate": args.regime_gate or args.risk_off_only or diagnostics, "risk_off_only": args.risk_off_only, "adjustments_loaded": bool(adjustments),
        "adjustments_latest_ex_date": max((day for _,day in adjustments if day <= session), default=None),
        "constituents": "Dated constituent archive" if args.roster_dir else "User-supplied CSV" if args.constituents else "Nifty Indices",
        "point_in_time_roster": bool(args.roster_dir),
        "ticker_catalog": [[symbol, stock["name"]] for symbol, stock in catalog_on(session).items()],
        "closing_marks": nse.closing_marks(sessions, current_roster) if sessions else {},
        "price_source": "NSE official cash bhavcopy and index closes" if sessions else "Yahoo Finance daily OHLCV",
    }


def report(result, name="Latest scan.html"):
    built = ROOT / "dist" / "index.html"
    if not built.is_file():
        raise RuntimeError("Build the React dashboard with npm ci and npm run build before exporting HTML")
    template = built.read_text(encoding="utf-8")
    marker = '<script type="application/json" id="scan-snapshot">null</script>'
    if marker not in template:
        raise RuntimeError("The React build does not contain the standalone snapshot marker")
    data = json.dumps(result, ensure_ascii=False).replace("<", "\\u003c")
    path = ROOT / name
    path.write_text(template.replace(marker, marker.replace(">null<", f">{data}<"), 1), encoding="utf-8")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    universe = parser.add_mutually_exclusive_group()
    universe.add_argument("--constituents", type=pathlib.Path, help="Official CSV downloaded manually")
    universe.add_argument("--roster-dir", type=pathlib.Path, help="Point-in-time constituent CSVs named by effective YYYY-MM-DD")
    parser.add_argument("--min-turnover", type=float, default=10, help="20-day average daily turnover, in crore INR")
    parser.add_argument("--limit", type=int, choices=range(1, 501), metavar="1-500", help="Smaller diagnostic scan")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--source", choices=("nse", "yahoo"), default="nse")
    parser.add_argument("--result-json", type=pathlib.Path, help="Save machine-readable scan and replay results")
    parser.add_argument("--json-only", action="store_true", help="Skip HTML generation; requires --result-json")
    parser.add_argument("--report-name", default="Latest scan.html", help="Local HTML output filename")
    parser.add_argument("--publish-dir", type=pathlib.Path, help="Write an index.html snapshot for static hosting")
    parser.add_argument("--rules", choices=("baseline","swing-v1","stage2-contraction","tight","leader-baseline","leadership","leadership-wide"), default="baseline")
    parser.add_argument("--sector-floor", type=float, help="Optional minimum industry-proxy 20-day RS versus Nifty 50, in percentage points")
    parser.add_argument("--risk-off-only", action="store_true", help="Block Risk-off or unknown regimes without reducing Choppy sizing")
    parser.add_argument("--regime-gate", action="store_true", help="Apply experimental market-regime sizing")
    parser.add_argument("--risk-flags", type=pathlib.Path, help="Verified event and surveillance CSV")
    parser.add_argument("--nse-surveillance", action="store_true", help="Screen against same-session NSE ASM and GSM reports")
    parser.add_argument("--nse-earnings", action="store_true", help="Screen the current NSE session for known results and BE/BZ trade-for-trade")
    parser.add_argument("--block-flagged", action="store_true")
    parser.add_argument("--allow-missing-actions", action="store_true", help="Continue with price-basis checks if the adjustment file fails validation")
    parser.add_argument("--corporate-actions", type=pathlib.Path, help="Verified split and bonus factors CSV")
    parser.add_argument("--require-session", help="Keep prior report if latest session differs (YYYY-MM-DD)")
    parser.add_argument("--session-calendar", type=pathlib.Path, help="Verified session CSV for exact offline archive checks")
    parser.add_argument("--history-dir", type=pathlib.Path, help="Read a complete normalized NSE archive without downloading")
    parser.add_argument("--live-session", type=dt.date.fromisoformat, help="Publish this completed online NSE session with date-checked exchange flags")
    parser.add_argument("--backtest-end", type=dt.date.fromisoformat, help="Replay cutoff, YYYY-MM-DD")
    parser.add_argument("--allow-replay-failure", action="store_true", help="Publish the screen if the optional replay has a data error")
    parser.add_argument("--replay-plans", action="store_true", help="Include dated entries in research JSON for Focus replay")
    parser.add_argument("--replay-diagnostics", action="store_true", help="Add uncapped EMA and contraction-only comparisons")
    parser.add_argument("--backtest-sessions", type=int, default=0)
    parser.add_argument("--backtest-capital", type=float, default=100000)
    parser.add_argument("--round-trip-cost", type=float, default=.35, help="Percent including slippage")
    parser.add_argument("--dp-fee", type=float, default=20)
    args = parser.parse_args()
    if args.source != "nse" and (args.rules != "baseline" or args.regime_gate or args.risk_off_only or args.backtest_sessions or args.corporate_actions or args.sector_floor is not None):
        parser.error("Experimental rules, regime gating, adjustments and backtests require NSE data")
    if args.sector_floor is not None and not math.isfinite(args.sector_floor):
        parser.error("--sector-floor must be finite")
    if args.live_session and (args.source != "nse" or args.backtest_end or args.history_dir or
                             args.require_session != args.live_session.isoformat()):
        parser.error("--live-session requires online NSE data and a matching --require-session")
    if (args.nse_earnings or args.nse_surveillance) and (args.source != "nse" or args.backtest_end or args.history_dir):
        parser.error("--nse-earnings and --nse-surveillance are for current online NSE scans only")
    if args.block_flagged and not args.risk_flags:
        parser.error("--block-flagged requires --risk-flags")
    if args.session_calendar and (not args.history_dir or args.source != "nse"):
        parser.error("--session-calendar requires an offline NSE --history-dir")
    if args.backtest_sessions < 0 or (not args.history_dir and args.backtest_sessions > 450):
        parser.error("Use 0–450 online replay sessions, or supply --history-dir for a longer replay")
    if not all(math.isfinite(v) and v >= 0 for v in (args.backtest_capital,args.round_trip_cost,args.dp_fee)) or args.backtest_capital <= 0 or args.round_trip_cost >= 100:
        parser.error("Invalid backtest cost or capital assumptions")

    if not math.isfinite(args.min_turnover) or args.min_turnover < 0:
        parser.error("--min-turnover must be finite and non-negative")
    if args.replay_plans and (not args.json_only or not args.backtest_sessions):
        parser.error("--replay-plans requires --json-only and a replay window")
    if args.json_only and (not args.result_json or args.publish_dir):
        parser.error("--json-only requires --result-json and cannot publish HTML")
    if pathlib.Path(args.report_name).name != args.report_name or not args.report_name.endswith(".html"):
        parser.error("--report-name must be a local HTML filename")
    try:
        result = scan(args)
        path = None if args.json_only else report(result, args.report_name)
        if args.result_json:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.result_json.parent,
                                             suffix=".tmp", delete=False) as stream:
                snapshot = pathlib.Path(stream.name)
                try:
                    json.dump(result, stream, ensure_ascii=False)
                except (OSError, ValueError):
                    stream.close()
                    snapshot.unlink(missing_ok=True)
                    raise
            try:
                snapshot.replace(args.result_json)
            finally:
                snapshot.unlink(missing_ok=True)
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f"Scan failed: {error}\nAny previous report was kept.\n")
    print(f"Saved {path or args.result_json}", flush=True)
    if args.json_only:
        return
    if args.publish_dir:
        args.publish_dir.mkdir(parents=True, exist_ok=True)
        (args.publish_dir / "index.html").write_bytes(path.read_bytes())
    if not args.no_browser:
        webbrowser.open(path.as_uri())


if __name__ == "__main__":
    main()
