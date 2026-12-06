@echo off
cd /d "%~dp0"
if not exist "%~dp0dist\index.html" call npm.cmd run build
if errorlevel 1 goto failed
python "%~dp0scan.py" %*
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
