@echo off
chcp 65001 >nul
title SMART PRECISION AI PRO
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  A futtatashoz Node.js szukseges ^(20-as vagy ujabb verzio^).
  echo  Megnyitom a letoltesi oldalt: telepitsd az LTS verziot, majd inditsd ujra ezt a fajlt.
  echo.
  start "" "https://nodejs.org/hu/download"
  pause
  exit /b 1
)
echo  SMART PRECISION AI PRO inditasa...
node launcher.js %*
if errorlevel 1 pause
