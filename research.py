"""Run fixed historical windows and compare strategy variants with identical assumptions."""
import argparse
import csv
import json
import subprocess
import sys
from pathlib import Path

VARIANTS = (
    ("baseline", "baseline", None, None),
    ("swing-v1", "swing-v1", None, None),
    ("risk-off-block", "baseline", "--risk-off-only", None),
    ("industry-rs", "baseline", None, "0"),
    ("v2", "leadership", "--risk-off-only", "0"),
    ("choppy-half", "baseline", "--regime-gate", None),
    ("v2-soft-sector-risk-off", "leadership", "--risk-off-only", None),
    ("v2-soft-sector", "leadership", "--regime-gate", None),
    ("v2-sector-minus-2", "leadership", "--regime-gate", "-2"),
)

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--window", action="append", required=True, metavar="END:SESSIONS")
parser.add_argument("--variant", action="append", choices=[row[0] for row in VARIANTS],
                    help="Run only the selected comparison variants")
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
    for name, rules, gate, floor in VARIANTS:
        if args.variant and name not in args.variant:
            continue
        snapshot = out / f"{date}-{count}-{name}.json"
        command = [sys.executable, str(root/"scan.py"), "--rules",rules,
                   "--backtest-sessions",count,"--backtest-end",date,"--no-browser",
                   "--json-only","--replay-diagnostics","--result-json",str(snapshot),
                   "--backtest-capital",args.backtest_capital,"--round-trip-cost",args.round_trip_cost,
                   "--dp-fee",args.dp_fee]
        if gate:
            command.append(gate)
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
                         **{key:value for key,value in result.items() if key not in ("trades","equity","by_regime","by_setup","by_reason")}})
with (out/"comparison.csv").open("w",newline="",encoding="utf-8") as stream:
    writer=csv.DictWriter(stream,fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
print(out/"comparison.csv")
