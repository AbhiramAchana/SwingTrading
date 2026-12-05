@echo off
cd /d "%~dp0"
python "%~dp0scan.py" %*
if errorlevel 1 pause
