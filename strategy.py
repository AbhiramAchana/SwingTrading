"""Experimental swing rules and market context. Baseline remains in scan.py."""
import csv
import math
from collections import defaultdict
from datetime import date
from statistics import mean, median


def ema(values, length):
    level = mean(values[:length])
    alpha = 2 / (length + 1)
    for value in values[length:]:
        level += alpha * (value - level)
    return level


def wilder_atr(rows, length=14):
    ranges = [max(b[1] - b[2], abs(b[1] - a[3]), abs(b[2] - a[3]))
              for a, b in zip(rows, rows[1:])]
    level = mean(ranges[:length])
    for value in ranges[length:]:
        level += (value - level) / length
    return level


def market_context(sessions, histories, industries):
    breadth = [0, 0, 0, 0]
    sectors = defaultdict(list)
    for symbol, rows in histories.items():
        if len(rows) < 50:
            continue
        close = [r[3] for r in rows]
        breadth[0] += 1
        breadth[1] += close[-1] > ema(close, 20)
        breadth[2] += close[-1] > ema(close, 50)
        breadth[3] += int(rows[-1][1] > max(r[1] for r in rows[-21:-1])) - int(
            rows[-1][2] < min(r[2] for r in rows[-21:-1]))
        if industries[symbol]:
            sectors[industries[symbol]].append(close[-1] / close[-21] - 1)
    def series(name):
        return [data.get("indices", {}).get(name) for _, data in sessions[-60:]]
    nifty, mid, vix = (series(name) for name in ("nifty 50", "nifty midcap 150", "india vix"))
    count = breadth[0]
    result = {"coverage": count, "breadth20": breadth[1]/count if count else None,
              "breadth50": breadth[2]/count if count else None,
              "net_high_low": breadth[3]/count if count else None,
              "nifty": nifty[-1], "midcap": mid[-1], "vix": vix[-1],
              "regime": "Unknown", "risk_scale": 1,
              "sector_rs": {}, "nifty20": None, "midcap20": None,
              "nifty50": None, "midcap50": None}
    if nifty[-1] and nifty[-21]:
        benchmark = nifty[-1]/nifty[-21] - 1
        result["sector_rs"] = {name: mean(values)-benchmark for name, values in sectors.items()
                               if len(values) >= 3}
    if count < 50 or any(x is None for x in nifty + mid) or any(x is None for x in vix[-6:]):
        return result
    n20, n50 = ema(nifty, 20), ema(nifty, 50)
    m20, m50 = ema(mid, 20), ema(mid, 50)
    result.update(nifty20=n20, nifty50=n50, midcap20=m20, midcap50=m50)
    b50 = result["breadth50"]
    if (nifty[-1] < n50 and mid[-1] < m50) or b50 < .35 or (vix[-1] > 22 and vix[-1] > vix[-6]):
        result.update(regime="Risk-off", risk_scale=0)
    elif nifty[-1] > n50 and mid[-1] > m50 and nifty[-1] >= n20 and mid[-1] >= m20 and b50 >= .5 and vix[-1] < 18:
        result.update(regime="Risk-on", risk_scale=1)
    else:
        result.update(regime="Choppy", risk_scale=.5)
    return result


def leadership(rows, relative60):
    close = [row[3] for row in rows]
    base = mean(close[-200:])
    return (close[-1] > ema(close, 20) > ema(close, 50) > base > mean(close[-220:-20])
            and close[-1] >= .75 * max(row[1] for row in rows[-252:])
            and relative60 > 0)


def experimental(symbol, industry, rows, benchmark, turnover, rules, sector_rs=None):
    required = 252 if "leadership" in rules else 60
    if len(rows) < required or len(benchmark) < required:
        return "short history", None
    close = [r[3] for r in rows]
    high, low, price, volume = rows[-1][1:5]
    avg20, avg50 = ema(close, 20), ema(close, 50)
    atr = wilder_atr(rows)
    if not atr:
        return "screened", None
    rel20 = price / close[-21] - benchmark[-1][3] / benchmark[-21][3]
    rel60 = price / close[-61] - benchmark[-1][3] / benchmark[-61][3] if len(rows) >= 61 else None
    median_turnover = median(r[6] for r in rows[-21:-1])
    if median_turnover < turnover or sum(r[1] == r[2] for r in rows[-10:]) >= 2:
        return "tradeability filter", None
    if avg20 <= avg50 or price <= avg50 or rel20 <= 0:
        return "screened", None
    if "leadership" in rules and not leadership(rows, rel60):
        return "screened", None
    prior_volume = mean(r[4] for r in rows[-21:-1])
    vr = volume / prior_volume
    cr = (price - low) / (high - low) if high > low else 0
    pivot = max(r[1] for r in rows[-21:-1])
    recent_impulse = any(rows[i][1] >= max(r[1] for r in rows[i-20:i])
                         for i in range(len(rows)-13, len(rows)-4))
    range5 = max(r[1] for r in rows[-5:]) - min(r[2] for r in rows[-5:])
    range15 = max(r[1] for r in rows[-15:]) - min(r[2] for r in rows[-15:])
    if price > avg20 and price > pivot and vr >= 1.5 and cr >= .65:
        setup, trigger = "Breakout", high
    elif recent_impulse and -.5*atr <= price-avg20 <= atr and mean(r[4] for r in rows[-3:]) < .85*prior_volume and high-low <= atr and cr >= .55:
        setup, trigger = "Pullback", high
    elif price > avg20 and range5/price <= .045 and range5 < .6*range15 and mean(r[4] for r in rows[-5:]) < .8*prior_volume and price >= .95*pivot:
        setup, trigger = "Tight consolidation", max(r[1] for r in rows[-5:])
    else:
        return "screened", None
    wider = rules == "leadership-wide"
    if wider and setup == "Breakout":
        return "screened", None
    stop = min(r[2] for r in rows[-(5 if wider else 3):]) - .25*atr
    if wider:
        stop = min(stop, trigger - 1.25*atr)
    risk = trigger-stop
    if not .75*atr <= risk <= (3 if wider else 2)*atr or stop <= 0:
        return "screened", None
    overhead = [rows[i][1] for i in range(max(3,len(rows)-120),len(rows)-3)
                if rows[i][1] > trigger and rows[i][1] == max(r[1] for r in rows[i-3:i+4])]
    resistance = min(overhead, default=None)
    target = min(trigger+1.5*risk, resistance) if resistance else trigger+1.5*risk
    rr = (target-trigger)/risk
    status = "Extended" if price-avg20 > 2*atr else "Watch"
    quality = "Extended" if status == "Extended" else "Plan ready" if rr >= 1.25 else "Wait for room"
    return "screened", {"ticker":symbol,"industry":industry,"close":price,"setup":setup,"status":status,
        "trigger":trigger,"signal_pivot":pivot,"stop":stop,"entry":trigger,"target":target,"target2":trigger+2.5*risk,
        "resistance":resistance,"rr":rr,"risk":risk,"atr":atr,"quality":quality,"rs":rel20*100,
        "rs60":rel60*100 if rel60 is not None else None,"volume":vr,"turnover":median_turnover,
        "sector_rs":sector_rs,"score":(status!="Extended",quality=="Plan ready",rr,sector_rs or 0,rel20,vr)}


def corporate_actions(path):
    """Verified split/bonus input. Price factor is new price basis divided by old."""
    result = {}
    if path:
        with path.open(newline="", encoding="utf-8-sig") as stream:
            reader = csv.DictReader(stream)
            if not {"symbol","ex_date","price_factor","source"}.issubset(reader.fieldnames or ()):
                raise ValueError("Corporate action CSV is missing required columns")
            for row in reader:
                factor = float(row["price_factor"])
                key = (row["symbol"].strip(), row["ex_date"].strip())
                if not key[0] or not row["source"].strip() or not math.isfinite(factor) or factor <= 0 or key in result:
                    raise ValueError("Invalid or duplicate corporate-action adjustment")
                date.fromisoformat(key[1])
                result[key] = factor
    return result


def risk_flags(path):
    result = defaultdict(list)
    if path:
        with path.open(newline="", encoding="utf-8-sig") as stream:
            reader = csv.DictReader(stream)
            if not {"symbol","date","type","source"}.issubset(reader.fieldnames or ()):
                raise ValueError("Risk flag CSV is missing required columns")
            for row in reader:
                start = date.fromisoformat(row["date"])
                if row.get("known_on"):
                    date.fromisoformat(row["known_on"])
                if row.get("end_date") and date.fromisoformat(row["end_date"]) < start:
                    raise ValueError("Risk flag ends before its effective date")
                if not row["symbol"].strip() or not row["source"].strip() or row["type"] not in {"earnings","ex-date","ASM","GSM","T2T","circuit"}:
                    raise ValueError("Invalid or unsourced risk flag")
                result[row["symbol"].strip()].append(row)
    return result


def applicable_flags(rows, session, historical=False):
    day = date.fromisoformat(session)
    applicable = []
    for row in rows:
        known_on = row.get("known_on")
        if (historical and not known_on) or (known_on and date.fromisoformat(known_on) > day):
            continue
        start = date.fromisoformat(row["date"])
        if row["type"] in ("earnings","ex-date"):
            active = 0 <= (start-day).days <= 10
        else:
            active = start <= day <= date.fromisoformat(row.get("end_date") or row["date"])
        if active:
            applicable.append(row)
    return applicable
