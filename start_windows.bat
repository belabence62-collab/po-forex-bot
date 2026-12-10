@echo off
chcp 65001 >nul
title POCKET OPTION AI SIGNAL PRO
cd /d "%~dp0"

echo ==================================================
echo    POCKET OPTION AI SIGNAL PRO - inditas
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [HIBA] A Node.js nincs telepitve.
  echo Telepitsd a Node.js LTS verziot ^(22.13 vagy ujabb^): https://nodejs.org
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split(\".\").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo [HIBA] Tul regi Node.js verzio. Szukseges: 22.13 vagy ujabb ^(LTS^).
  node -v
  pause
  exit /b 1
)

if not exist ".env" (
  echo [INFO] .env letrehozasa a .env.example alapjan...
  copy /y ".env.example" ".env" >nul
)

if not exist "node_modules" (
  echo [INFO] Fuggosegek telepitese ^(elso inditas, par perc^)...
  call npm install
  if errorlevel 1 (
    echo [HIBA] Az npm install nem sikerult.
    pause
    exit /b 1
  )
)

echo [INFO] Webes felulet forditasa...
call npm run build
if errorlevel 1 (
  echo [HIBA] A forditas nem sikerult.
  pause
  exit /b 1
)

set PORT=3000
for /f "usebackq tokens=1,* delims==" %%a in (".env") do (
  if /i "%%a"=="PORT" if not "%%b"=="" set PORT=%%b
)

echo [INFO] Szerver inditasa: http://localhost:%PORT%
echo [INFO] Leallitas: zard be ezt az ablakot vagy nyomj Ctrl+C-t.
start "" cmd /c "timeout /t 4 /nobreak >nul & start "" http://localhost:%PORT%"
call npm run start
pause
