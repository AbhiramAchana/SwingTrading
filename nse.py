"""NSE cash-market bhavcopy and official Nifty 50 close history."""
import concurrent.futures
import csv
import datetime as dt
import io
import json
import math
import re
import tempfile
import urllib.error
import urllib.request
import zipfile

ARCHIVE = "https://archives.nseindia.com/content"
UDIFF_START = dt.date(2024, 7, 8)
MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()


def download(path):
    request = urllib.request.Request(ARCHIVE + path, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=10) as response:
        return response.read()


def session_files(day, cache, fetch=download):
    date = day.isoformat()
    path = cache / f"{date}.json"
    if path.exists():
        cached = json.loads(path.read_text(encoding="utf-8"))
        if cached.get("version") == 2:
            return date, cached
    legacy = day < UDIFF_START
    report_date = f"{day.day:02d}-{MONTHS[day.month-1]}-{day.year}" if legacy else date
    if legacy:
        filename = f"cm{report_date.replace('-', '')}bhav.csv.zip"
        cash_path = f"/historical/EQUITIES/{day.year}/{MONTHS[day.month-1]}/{filename}"
    else:
        cash_path = f"/cm/BhavCopy_NSE_CM_0_0_0_{day:%Y%m%d}_F_0000.csv.zip"
    index_path = f"/indices/ind_close_all_{day:%d%m%Y}.csv"
    try:
        cash = fetch(cash_path)
    except urllib.error.HTTPError as error:
        if error.code not in (404, 410):
            raise
        try:
            fetch(index_path)
        except urllib.error.HTTPError as index_error:
            if index_error.code in (404, 410):
                return date, None
            raise
        raise ValueError(f"NSE index report exists but cash bhavcopy is missing for {date}") from error
    index = fetch(index_path)
    securities = parse_cash_report(cash, date, report_date, legacy)
    index_rows = csv.DictReader(io.StringIO(index.decode("utf-8-sig")))
    index_dates = {day.strftime(pattern) for pattern in ("%d-%m-%Y", "%m-%d-%Y")}
    index_row = next((row for row in index_rows if row["Index Name"] == "Nifty 50"
                      and row["Index Date"] in index_dates), None)
    if not securities or not index_row:
        raise ValueError(f"NSE reports did not contain usable data for {date}")
    index_bar = [float(index_row[column]) for column in
                 ("High Index Value", "Low Index Value", "Closing Index Value")]
    if not all(math.isfinite(x) and x > 0 for x in index_bar):
        raise ValueError(f"Invalid Nifty 50 bar for {date}")
    context = {}
    reader = csv.DictReader(io.StringIO(index.decode("utf-8-sig")))
    for row in reader:
        if row["Index Date"] not in index_dates:
            continue
        try:
            value = float(row["Closing Index Value"])
        except (ValueError, TypeError):
            continue
        if math.isfinite(value) and value > 0:
            context[row["Index Name"].strip().casefold()] = value
    result = {"version": 2, "securities": securities, "index": index_bar, "indices": context}
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=cache,
                                     suffix=".tmp", delete=False) as stream:
        temporary = cache / stream.name
        json.dump(result, stream, separators=(",", ":"))
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return date, result


def parse_cash_report(cash, date, report_date, legacy):
    stream = io.BytesIO(cash)
    if not zipfile.is_zipfile(stream):
        raise ValueError(f"Invalid NSE cash archive for {date}")
    with zipfile.ZipFile(stream) as archive:
        members = [name for name in archive.namelist() if name.endswith(".csv")]
        if len(members) != 1:
            raise ValueError(f"Unexpected NSE archive contents for {date}")
        reader = csv.DictReader(io.StringIO(archive.read(members[0]).decode("utf-8-sig")))
        field_names = (
            ("TIMESTAMP","SYMBOL","SERIES","ISIN","HIGH","LOW","CLOSE","TOTTRDQTY","PREVCLOSE","OPEN","TOTTRDVAL")
            if legacy else
            ("TradDt","TckrSymb","SctySrs","ISIN","HghPric","LwPric","ClsPric","TtlTradgVol","PrvsClsgPric","OpnPric","TtlTrfVal")
        )
        if not set(field_names).issubset(reader.fieldnames or []):
            raise ValueError(f"Unexpected NSE cash-market columns for {date}")
        securities = {}
        for row in reader:
            timestamp, symbol, series, isin, *values = (row[field] for field in field_names)
            if not timestamp or timestamp.upper() != report_date or series not in {"EQ","BE","BZ"}:
                continue
            try:
                high, low, close, volume, previous, opening, turnover = map(float, values)
            except (TypeError, ValueError):
                continue
            if not all(math.isfinite(value) for value in (high, low, close, volume, previous, opening, turnover)):
                continue
            if not (0 < low <= close <= high and volume > 0 and previous > 0 and low <= opening <= high and turnover > 0 and isin):
                continue
            if symbol not in securities or series == "EQ":
                securities[symbol] = [high,low,close,volume,previous,isin,opening,turnover,series]
    return securities


def history(cutoff, cache, count=61):
    cache.mkdir(parents=True, exist_ok=True)
    dates = [cutoff - dt.timedelta(days=offset) for offset in range(count * 2 + 20)]
    sessions = {}
    checked = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for offset in range(0, len(dates), 12):
            for date, data in pool.map(lambda day: session_files(day, cache), dates[offset:offset+12]):
                checked += 1
                if data:
                    sessions[date] = data
            print(f"NSE archives: {checked} dates checked, {len(sessions)} sessions available", flush=True)
            if len(sessions) >= count:
                break
    if len(sessions) < count:
        raise ValueError(f"Only {len(sessions)} of {count} required NSE sessions were available")
    return sorted(sessions.items())[-count:]


def compatible_action_basis(raw_close, exchange_previous, opening, factor):
    adjusted = raw_close * factor
    if math.isclose(exchange_previous, adjusted, abs_tol=.1, rel_tol=.001):
        return True
    return (math.isclose(exchange_previous, raw_close, abs_tol=.1, rel_tol=.001)
            and math.isclose(opening, adjusted, rel_tol=.12))


def stock_history(symbol, sessions, count=60, strict=False, actions=None):
    if symbol not in sessions[-1][1]["securities"]:
        return "no NSE bar", []
    bars = []
    prior_close = None
    prior_isin = None
    for date, session in sessions[-count:]:
        row = session["securities"].get(symbol)
        if row is None:
            return "short history", []
        high, low, close, volume, previous, isin, opening, turnover, series = row
        if strict and series != "EQ":
            return "non-EQ series", []
        if actions and (symbol, date) in actions and bars:
            factor = actions[symbol, date]
            if not compatible_action_basis(prior_close, previous, opening, factor):
                return "price-basis review", []
            bars = [[b[0], b[1]*factor, b[2]*factor, b[3]*factor, b[4]/factor, b[5]*factor, b[6]] for b in bars]
            prior_close = previous
            prior_isin = isin
        if prior_close is not None and (
            isin != prior_isin or not math.isclose(previous, prior_close, abs_tol=0.1, rel_tol=0.001)
        ):
            return "price-basis review", []
        bars.append([date, high, low, close, volume, opening, turnover])
        prior_close, prior_isin = close, isin
    return "screened", bars


def delivery_percentages(session, payload=None):
    day = dt.date.fromisoformat(session)
    if payload is None:
        url = f"https://archives.nseindia.com/products/content/sec_bhavdata_full_{day:%d%m%Y}.csv"
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=10) as response:
            payload = response.read()
    reader = csv.DictReader(io.StringIO(payload.decode("utf-8-sig")), skipinitialspace=True)
    if not {"SYMBOL","SERIES","DATE1","DELIV_PER"}.issubset(reader.fieldnames or ()):
        raise ValueError("Invalid NSE deliverable report header")
    result = {}
    for row in reader:
        if row["SERIES"] != "EQ":
            continue
        if dt.datetime.strptime(row["DATE1"].strip(), "%d-%b-%Y").date() != day:
            raise ValueError("NSE deliverable report is from a different session")
        try:
            value = float(row["DELIV_PER"])
        except (TypeError, ValueError):
            continue
        if 0 <= value <= 100:
            result[row["SYMBOL"].strip()] = value
    if not result:
        raise ValueError("NSE deliverable report has no usable EQ values")
    return result


BOARD_MEETINGS = "https://www.nseindia.com/api/corporate-board-meetings?index=equities"


def public_json(url):
    request = urllib.request.Request(url, headers={
        "User-Agent":"Mozilla/5.0", "Accept":"application/json",
    })
    with urllib.request.urlopen(request, timeout=12) as response:
        return json.load(response)


def surveillance_flags(session, kind, payload=None):
    """Use a same-session official report for current ASM or GSM membership."""
    reports = {"ASM":("reportASM","asmTime"),"GSM":("reportGSM","gsmTime")}
    endpoint, date_field = reports[kind]
    if payload is None:
        payload = public_json("https://www.nseindia.com/api/"+endpoint)
    if kind=="ASM":
        payload = payload["longterm"]["data"] + payload["shortterm"]["data"]
    if not isinstance(payload,list) or not payload:
        raise ValueError(f"Unexpected or empty NSE {kind} report")
    cutoff = dt.date.fromisoformat(session)
    flags = {}
    for row in payload:
        row_date = dt.datetime.strptime(row[date_field].split()[0], "%d-%b-%Y").date()
        symbol = row["symbol"]
        if row_date != cutoff or not isinstance(symbol,str) or not re.fullmatch(r"[A-Z0-9&_-]{1,25}",symbol):
            raise ValueError(f"NSE {kind} report contains a different session or an invalid symbol")
        flags[symbol] = {"type":kind,"date":session,"known_on":session,"source":"NSE "+kind+" report"}
    return flags


def board_earnings(session, payload=None):
    """Return recent official result announcements known at the scan cutoff."""
    if payload is None:
        payload = public_json(BOARD_MEETINGS)
    if not isinstance(payload, list) or not payload or not isinstance(payload[0], dict) or "bm_symbol" not in payload[0]:
        raise ValueError("Unexpected NSE board meeting response")
    cutoff = dt.date.fromisoformat(session)
    flags = {}
    for row in payload:
        if not isinstance(row, dict) or not isinstance(row.get("bm_symbol"), str) or not row["bm_symbol"]:
            raise ValueError("Unexpected NSE board meeting row")
        exchange_text = " ".join((row.get("bm_purpose") or "", row.get("bm_desc") or ""))
        if not re.search(r"\b(?:financial|quarterly|audited|unaudited)\s+(?:financial\s+)?results?\b", exchange_text, re.I):
            continue
        event = dt.datetime.strptime(row["bm_date"], "%d-%b-%Y").date()
        published = dt.datetime.strptime(row["bm_timestamp"], "%d-%b-%Y %H:%M:%S").date()
        symbol = row["bm_symbol"]
        if published <= cutoff and 0 <= (event-cutoff).days <= 10:
            flags.setdefault(symbol, {})[event] = {"type":"earnings","date":event.isoformat(),
                "known_on":published.isoformat(),"source":"NSE board meetings"}
    return {symbol:list(rows.values()) for symbol,rows in flags.items()}


def closing_marks(sessions, symbols):
    """Latest EQ closes with the earliest compatible session in the loaded window."""
    dates = sessions[-60:]
    marks = {}
    for symbol in symbols:
        latest = dates[-1][1]["securities"].get(symbol)
        if not latest or latest[8] != "EQ":
            continue
        basis_start, next_bar = dates[-1][0], latest
        for day, session in reversed(dates[:-1]):
            bar = session["securities"].get(symbol)
            if (not bar or bar[8] != "EQ" or bar[5] != next_bar[5] or
                    not math.isclose(bar[2], next_bar[4], abs_tol=.1, rel_tol=.001)):
                break
            basis_start, next_bar = day, bar
        marks[symbol] = [latest[2], basis_start]
    return marks


def read_history(cutoff, directory, count, calendar=None):
    if calendar:
        with calendar.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream)
            if "session" not in (reader.fieldnames or ()):
                raise ValueError("Session calendar needs a session column")
            dates = [dt.date.fromisoformat(row["session"]) for row in reader]
        if dates != sorted(set(dates)):
            raise ValueError("Session calendar must be sorted with unique dates")
        dates = [day for day in dates if day <= cutoff][-count:]
        if len(dates) != count:
            raise ValueError(f"Session calendar supplies {len(dates)} of {count} required dates")
        missing = [day.isoformat() for day in dates if not (directory / f"{day}.json").is_file()]
        if missing:
            raise ValueError(f"Archive lacks {len(missing)} scheduled sessions: {', '.join(missing[:8])}")
        paths = [directory / f"{day}.json" for day in reversed(dates)]
    else:
        paths = sorted(directory.glob("????-??-??.json"), reverse=True)
    chosen = []
    newer_date = None
    for path in paths:
        day = dt.date.fromisoformat(path.stem)
        if day > cutoff:
            continue
        if not calendar and newer_date and (newer_date-day).days > 7:
            raise ValueError(f"Normalized NSE series has a gap from {day} to {newer_date}")
        newer_date = day
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("version") != 2 or not data.get("indices") or not data.get("securities"):
            raise ValueError(f"Incompatible normalized NSE snapshot: {path.name}")
        chosen.append((path.stem, data))
        if len(chosen) == count:
            return list(reversed(chosen))
    raise ValueError(f"Normalized NSE directory has {len(chosen)} of {count} required sessions")
