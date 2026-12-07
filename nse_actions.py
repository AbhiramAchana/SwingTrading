"""Produce split/bonus factors from official announcements and NSE price-basis checks."""
import argparse
import bisect
import csv
import datetime as dt
import json
import nse
from strategy import corporate_actions
import re
import urllib.parse
import urllib.request
from pathlib import Path

URL = "https://www.nseindia.com/api/corporates-corporateActions"


def split_bonus_factor(subject):
    bonus = re.fullmatch(r"bonus\s+(\d+)\s*:\s*(\d+)", subject, re.I)
    if bonus:
        added, original = map(int, bonus.groups())
        return original / (original + added) if added and original else None
    split = re.fullmatch(
        r"Face Value Split \(Sub-Division\)\s*-\s*From R[es]\.?\s*(\d+(?:\.\d+)?)\s*/-\s*Per Share\s+To R[es]\.?\s*(\d+(?:\.\d+)?)\s*/-\s*Per Share",
        subject, re.I,
    )
    if split:
        old, new = map(float, split.groups())
        if 0 < new < old:
            return new / old
    return None


def fetch_actions(start, end):
    for year in range(start.year, end.year+1):
        query = urllib.parse.urlencode({
            "index":"equities",
            "from_date":max(start, dt.date(year,1,1)).strftime("%d-%m-%Y"),
            "to_date":min(end, dt.date(year,12,31)).strftime("%d-%m-%Y"),
        })
        request = urllib.request.Request(URL+"?"+query, headers={
            "User-Agent":"Mozilla/5.0", "Accept":"application/json",
        })
        with urllib.request.urlopen(request, timeout=15) as response:
            rows = json.load(response)
        if not isinstance(rows,list) or any(not isinstance(row,dict) or "subject" not in row for row in rows):
            raise ValueError(f"Unexpected NSE corporate actions response for {year}")
        yield from rows


def verified_factors(actions, directory, start, end):
    files = {dt.date.fromisoformat(path.stem):path for path in directory.glob("????-??-??.json")}
    dates = sorted(files)
    verified = []
    unverified = []
    factors = {}
    for row in actions:
        factor = split_bonus_factor(row["subject"].strip())
        if factor is None or row.get("series") != "EQ":
            continue
        ex_date = dt.datetime.strptime(row["exDate"], "%d-%b-%Y").date()
        if start <= ex_date <= end:
            factors.setdefault((row["symbol"],ex_date),set()).add(factor)
    for (symbol,day), candidates in sorted(factors.items()):
        prior = bisect.bisect_left(dates, day)-1
        if day not in files or prior<0 or (day-dates[prior]).days>7 or len(candidates)!=1:
            unverified.append((symbol,day))
            continue
        factor, = candidates
        previous=json.loads(files[dates[prior]].read_text(encoding="utf-8"))["securities"].get(symbol)
        current=json.loads(files[day].read_text(encoding="utf-8"))["securities"].get(symbol)
        if (not previous or not current or
                not nse.compatible_action_basis(previous[2],current[4],current[6],factor)):
            unverified.append((symbol,day))
            continue
        verified.append((symbol,day,factor,"NSE Corporate Actions and NSE cash bhavcopy"))
    return verified, unverified


def write_factors(stream, rows):
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(("symbol", "ex_date", "price_factor", "source"))
    writer.writerows(rows)


def merge_verified(path, verified):
    import math
    import tempfile

    existing = corporate_actions(path)
    new_rows = []
    for symbol, day, factor, source in verified:
        key = (symbol, day.isoformat())
        if key in existing:
            if not math.isclose(existing[key], factor):
                raise ValueError(f"Conflicting verified factors for {symbol} on {day}")
            continue
        existing[key] = factor
        new_rows.append((*key, factor, source))
    if not new_rows:
        return
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = [(row["symbol"], row["ex_date"], row["price_factor"], row["source"])
                for row in csv.DictReader(stream)]
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="",
                                     dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            write_factors(stream, sorted(rows + new_rows))
        except BaseException:
            stream.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("start",type=dt.date.fromisoformat)
    parser.add_argument("end",type=dt.date.fromisoformat)
    parser.add_argument("--history-dir",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--merge-existing", action="store_true",
                        help="Keep verified history and append new nonconflicting factors")
    args=parser.parse_args()
    if args.start>args.end:
        parser.error("Start must precede end")
    verified, unverified=verified_factors(fetch_actions(args.start,args.end),args.history_dir,args.start,args.end)
    if args.merge_existing:
        merge_verified(args.output, verified)
    elif not verified:
        parser.exit(1,"No factors verified. Existing output was kept.\n")
    else:
        with args.output.open("x", encoding="utf-8", newline="") as stream:
            write_factors(stream, verified)
    print(f"Checked {len(verified)} verified factors; {len(unverified)} supported announcements required review.")
    for symbol,day in unverified:
        print(f"Review: {symbol} {day}")


if __name__=="__main__":
    main()
