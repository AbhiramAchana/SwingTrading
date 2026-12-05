"""NSE cash-market bhavcopy and official Nifty 50 close history."""
import concurrent.futures
import csv
import datetime as dt
import io
import json
import math
import urllib.error
import urllib.request
import zipfile

ARCHIVE = "https://archives.nseindia.com/content"


def download(path):
    request = urllib.request.Request(ARCHIVE + path, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=10) as response:
        return response.read()


def session_files(day, cache):
    date = day.isoformat()
    path = cache / f"{date}.json"
    if path.exists():
        return date, json.loads(path.read_text(encoding="utf-8"))
    try:
        cash = download(f"/cm/BhavCopy_NSE_CM_0_0_0_{day:%Y%m%d}_F_0000.csv.zip")
        index = download(f"/indices/ind_close_all_{day:%d%m%Y}.csv")
    except urllib.error.HTTPError as error:
        if error.code in (404, 410):
            return date, None
        raise
    with zipfile.ZipFile(io.BytesIO(cash)) as archive:
        members = [name for name in archive.namelist() if name.endswith(".csv")]
        if len(members) != 1:
            raise ValueError(f"Unexpected NSE archive contents for {date}")
        reader = csv.DictReader(io.StringIO(archive.read(members[0]).decode("utf-8-sig")))
        if not {"TradDt", "TckrSymb", "SctySrs", "ISIN", "PrvsClsgPric"}.issubset(reader.fieldnames or []):
            raise ValueError(f"Unexpected NSE cash-market columns for {date}")
        securities = {}
        for row in reader:
            if row["TradDt"] != date or row["SctySrs"] not in {"EQ", "BE", "BZ"}:
                continue
            try:
                high, low, close, volume, previous = map(float, (
                    row["HghPric"], row["LwPric"], row["ClsPric"],
                    row["TtlTradgVol"], row["PrvsClsgPric"],
                ))
            except (TypeError, ValueError):
                continue
            if not all(math.isfinite(value) for value in (high, low, close, volume, previous)):
                continue
            if not (0 < low <= close <= high and volume > 0 and previous > 0 and row["ISIN"]):
                continue
            symbol = row["TckrSymb"]
            if symbol not in securities or row["SctySrs"] == "EQ":
                securities[symbol] = [high, low, close, volume, previous, row["ISIN"]]
    index_rows = csv.DictReader(io.StringIO(index.decode("utf-8-sig")))
    index_row = next((row for row in index_rows if row["Index Name"] == "Nifty 50"
                      and row["Index Date"] == day.strftime("%d-%m-%Y")), None)
    if not securities or not index_row:
        raise ValueError(f"NSE reports did not contain usable data for {date}")
    index_bar = [float(index_row[column]) for column in
                 ("High Index Value", "Low Index Value", "Closing Index Value")]
    if not all(math.isfinite(x) and x > 0 for x in index_bar):
        raise ValueError(f"Invalid Nifty 50 bar for {date}")
    result = {"securities": securities, "index": index_bar}
    path.write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    return date, result


def history(cutoff, cache):
    cache.mkdir(parents=True, exist_ok=True)
    dates = [cutoff - dt.timedelta(days=offset) for offset in range(115)]
    sessions = {}
    checked = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for offset in range(0, len(dates), 12):
            for date, data in pool.map(lambda day: session_files(day, cache), dates[offset:offset+12]):
                checked += 1
                if data:
                    sessions[date] = data
            print(f"NSE archives: {checked} dates checked, {len(sessions)} sessions available", flush=True)
            if len(sessions) >= 61:
                break
    if len(sessions) < 61:
        raise ValueError(f"Only {len(sessions)} of 61 required NSE sessions were available")
    return sorted(sessions.items())[-61:]


def stock_history(symbol, sessions):
    if symbol not in sessions[-1][1]["securities"]:
        return "no NSE bar", []
    bars = []
    prior_close = None
    prior_isin = None
    for date, session in sessions[-60:]:
        row = session["securities"].get(symbol)
        if row is None:
            return "short history", []
        high, low, close, volume, previous, isin = row
        if prior_close is not None and (
            isin != prior_isin or not math.isclose(previous, prior_close, abs_tol=0.1, rel_tol=0.001)
        ):
            return "price-basis review", []
        bars.append([date, high, low, close, volume])
        prior_close, prior_isin = close, isin
    return "screened", bars
