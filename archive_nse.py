"""Build a normalized copy of the public NSE daily cash and index reports."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import nse


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("start", type=date.fromisoformat)
    parser.add_argument("end", type=date.fromisoformat)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent / "cache" / "nse")
    args = parser.parse_args()
    if args.start > args.end or args.end > date.today():
        parser.error("Supply an ordered range ending on or before today.")

    args.output.mkdir(parents=True, exist_ok=True)
    dates = [args.end-timedelta(days=offset) for offset in range((args.end-args.start).days+1)]
    sessions = 0
    errors = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for offset in range(0, len(dates), 24):
            batch = dates[offset:offset+24]
            pending = [pool.submit(nse.session_files, day, args.output) for day in batch]
            for day, job in zip(batch, pending):
                try:
                    _, result = job.result()
                    sessions += result is not None
                except (OSError, ValueError, KeyError) as error:
                    errors.append((day,error))
            print(f"Checked {offset+len(batch)}/{len(dates)} dates. {sessions} sessions, {len(errors)} errors.", flush=True)
    for day, error in errors:
        print(f"{day}: {error}")
    if errors:
        parser.exit(1, "Archive incomplete. Rerun the same date range to retry failed dates.\n")


if __name__ == "__main__":
    main()
