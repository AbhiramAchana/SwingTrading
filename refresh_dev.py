"""Refresh the dev snapshot only after a valid scan."""
import os
from datetime import datetime, timedelta, timezone
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
target = ROOT / "dev-preview"
target.mkdir(exist_ok=True)
scheduled = "--scheduled" in sys.argv
extra = [argument for argument in sys.argv[1:] if argument != "--scheduled"]
if scheduled:
    day = datetime.now(timezone(timedelta(hours=5,minutes=30))).date().isoformat()
    extra += ["--require-session", day]
subprocess.run([sys.executable, str(ROOT/"scan.py"), "--no-browser",
                "--report-name", "Dev scan.html", "--publish-dir", str(target), *extra], cwd=ROOT, check=True)
if not scheduled:
    os.startfile(target/"index.html")
