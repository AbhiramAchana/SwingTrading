@echo off
cd /d "%~dp0"
call npm.cmd run build
if errorlevel 1 goto failed
python "%~dp0scan.py" --no-browser --json-only --result-json "%~dp0dist\snapshot.json" %*
if errorlevel 1 goto failed
if not exist "%~dp0vercel-site\api" mkdir "%~dp0vercel-site\api"
if errorlevel 1 goto failed
if not exist "%~dp0vercel-site\public" mkdir "%~dp0vercel-site\public"
if errorlevel 1 goto failed
copy /y "%~dp0dist\index.html" "%~dp0vercel-site\public\index.html" >nul
if errorlevel 1 goto failed
copy /y "%~dp0dist\snapshot.json" "%~dp0vercel-site\public\snapshot.json" >nul
if errorlevel 1 goto failed
copy /y "%~dp0api\intraday.mjs" "%~dp0vercel-site\api\intraday.mjs" >nul
if errorlevel 1 goto failed
> "%~dp0vercel-site\vercel.json" echo {"framework":null,"outputDirectory":"public"}
call npx.cmd --yes vercel deploy "%~dp0vercel-site" --prod
if errorlevel 1 goto failed
pause
exit /b 0
:failed
pause
exit /b 1
