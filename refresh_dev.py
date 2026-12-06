"""Refresh the dev snapshot only after a valid scan."""
import os
import shutil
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
if scheduled:
    subprocess.run([sys.executable, str(ROOT/"scan.py"), "--json-only",
                    "--result-json", str(target/"snapshot.json"), *extra], cwd=ROOT, check=True)
else:
    if not (ROOT/"dist"/"index.html").is_file():
        npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
        if not npm:
            raise SystemExit("Install Node.js and run npm ci before exporting HTML.")
        subprocess.run([npm, "run", "build"], cwd=ROOT, check=True)
    subprocess.run([sys.executable, str(ROOT/"scan.py"), "--no-browser",
                    "--report-name", "Dev scan.html", "--publish-dir", str(target),
                    "--result-json", str(target/"snapshot.json"), *extra], cwd=ROOT, check=True)
    import webbrowser
    webbrowser.open((target/"index.html").as_uri())
