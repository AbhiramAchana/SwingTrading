"""Build a normalized copy of the public NSE daily cash and index reports."""
import argparse
import csv
import time
import urllib.error
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import nse


def retry_delay(value, attempt, now=None):
    seconds = int(value) if value.isdecimal() else 0
    if value and not value.isdecimal():
        try:
            timestamp = parsedate_to_datetime(value)
            seconds = (timestamp - (now or datetime.now(timezone.utc))).total_seconds()
        except (TypeError, ValueError):
            pass
    return max(2 ** (attempt+1), seconds)


def paced_fetch(path):
    for attempt in range(3):
        time.sleep(.6)
        try:
            return nse.download(path)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise
            retry_after = error.headers.get("Retry-After", "") if error.headers else ""
            delay = retry_delay(retry_after, attempt)
            if delay > 60:
                raise
            time.sleep(delay)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("start", type=date.fromisoformat)
    parser.add_argument("end", type=date.fromisoformat)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent / "cache" / "nse")
    parser.add_argument("--session-calendar", type=Path, help="Verified NSE CSV with a session column")
    args = parser.parse_args()
    if args.start > args.end or args.end > date.today():
        parser.error("Supply an ordered range ending on or before today.")

    args.output.mkdir(parents=True, exist_ok=True)
    calendar = None
    if args.session_calendar:
        with args.session_calendar.open(encoding="utf-8-sig", newline="") as stream:
            calendar = {date.fromisoformat(row["session"]) for row in csv.DictReader(stream)}
    dates = [args.end-timedelta(days=offset) for offset in range((args.end-args.start).days+1)]
    if calendar is not None:
        dates = [day for day in dates if day in calendar]
        if not dates:
            parser.error("The verified calendar has no sessions in that range")
    sessions = 0
    errors = []
    for offset, day in enumerate(dates, start=1):
        try:
            _, result = nse.session_files(day, args.output, fetch=paced_fetch)
            if result is None and calendar is not None:
                errors.append((day,"reports missing for a scheduled session"))
            sessions += result is not None
        except urllib.error.HTTPError as error:
            if error.code in (401, 403, 429):
                parser.exit(1, f"Stopped at {day}: NSE returned HTTP {error.code}. {sessions} sessions verified in this run; cached files retained.\n")
            errors.append((day,error))
        except (OSError, ValueError, KeyError) as error:
            errors.append((day,error))
        if offset % 24 == 0 or offset == len(dates):
            print(f"Checked {offset}/{len(dates)} dates. {sessions} sessions, {len(errors)} errors.", flush=True)
    for day, error in errors:
        print(f"{day}: {error}")
    if errors:
        parser.exit(1, "Archive incomplete. Cached files were retained.\n")


if __name__ == "__main__":
    main()
