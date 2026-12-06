"""Run fixed historical windows and compare strategy variants with identical assumptions."""
import argparse
import csv
import json
import subprocess
import sys
from pathlib import Path

VARIANTS = (
    ("baseline", "baseline", False, None),
    ("risk-off-block", "baseline", True, None),
    ("industry-rs", "baseline", False, "0"),
    ("v2", "leadership", True, "0"),
)

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--window", action="append", required=True, metavar="END:SESSIONS")
parser.add_argument("--history-dir", type=Path)
parser.add_argument("--session-calendar", type=Path)
universe = parser.add_mutually_exclusive_group()
universe.add_argument("--constituents", type=Path)
universe.add_argument("--roster-dir", type=Path)
parser.add_argument("--corporate-actions", type=Path)
parser.add_argument("--risk-flags", type=Path)
parser.add_argument("--backtest-capital", default="100000")
parser.add_argument("--round-trip-cost", default=".35")
parser.add_argument("--dp-fee", default="20")
args = parser.parse_args()
root = Path(__file__).resolve().parent
out = root / "dev-preview" / "research"
out.mkdir(parents=True, exist_ok=True)
rows = []
for window in args.window:
    date, count = window.split(":", 1)
    if not date or int(count) < 1:
        parser.error("Each window requires an end date and positive session count")
    from datetime import date as date_type
    date_type.fromisoformat(date)
    for name, rules, block_risk_off, floor in VARIANTS:
        snapshot = out / f"{date}-{count}-{name}.json"
        command = [sys.executable, str(root/"scan.py"), "--rules",rules,
                   "--backtest-sessions",count,"--backtest-end",date,"--no-browser",
                   "--json-only","--result-json",str(snapshot),
                   "--backtest-capital",args.backtest_capital,"--round-trip-cost",args.round_trip_cost,
                   "--dp-fee",args.dp_fee]
        if block_risk_off:
            command.append("--risk-off-only")
        if floor is not None:
            command.extend(["--sector-floor",floor])
        for option in ("history_dir","session_calendar","constituents","roster_dir","corporate_actions","risk_flags"):
            if value := getattr(args,option):
                command.extend(["--"+option.replace("_","-"),str(value.resolve())])
        if args.risk_flags:
            command.append("--block-flagged")
        subprocess.run(command,check=True,cwd=root)
        data=json.loads(snapshot.read_text(encoding="utf-8"))
        for mode,result in data["backtest"].items():
            rows.append({"window":window,"variant":name,"exit":mode,
                         "first_session":result["equity"][1][0],"last_session":result["equity"][-1][0],
                         "roster":data["constituents"],
                         **{key:value for key,value in result.items() if key not in ("trades","equity","by_regime")}})
with (out/"comparison.csv").open("w",newline="",encoding="utf-8") as stream:
    writer=csv.DictWriter(stream,fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
print(out/"comparison.csv")
