@echo off
cd /d "%~dp0"
python "%~dp0scan.py" --no-browser --publish-dir "%~dp0vercel-site\public" %*
if errorlevel 1 goto failed
if not exist "%~dp0vercel-site\api" mkdir "%~dp0vercel-site\api"
if errorlevel 1 goto failed
copy /y "%~dp0api\intraday.mjs" "%~dp0vercel-site\api\intraday.mjs" >nul
if errorlevel 1 goto failed
copy /y "%~dp0vercel.json" "%~dp0vercel-site\vercel.json" >nul
if errorlevel 1 goto failed
call npx.cmd --yes vercel deploy "%~dp0vercel-site" --prod
if errorlevel 1 goto failed
pause
exit /b 0
:failed
pause
exit /b 1
