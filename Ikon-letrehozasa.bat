@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nincs telepitve: https://nodejs.org/hu/download
  start "" "https://nodejs.org/hu/download"
  pause
  exit /b 1
)
node tools\install-shortcut.js
pause
