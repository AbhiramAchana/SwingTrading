@echo off
cd /d "%~dp0"
python "%~dp0scan.py" --no-browser --publish-dir "%~dp0vercel-site"
if errorlevel 1 goto failed
call npx.cmd --yes vercel deploy "%~dp0vercel-site" --prod
if errorlevel 1 goto failed
pause
exit /b 0
:failed
pause
exit /b 1
