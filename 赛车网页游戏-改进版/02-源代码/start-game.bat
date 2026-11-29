@echo off
cd /d "%~dp0"
title Race Game Server

rem Default: use the built-in PowerShell server (works on any Windows 10/11,
rem nothing to install -- no Python, no Node.js needed).
rem Optional: run "start-game.bat python" to use serve.py instead.

if not exist "%~dp0index.html" (
  echo ============================================================
  echo   ERROR: index.html not found in this folder
  echo   Folder: %~dp0
  echo.
  echo   You probably double-clicked this file INSIDE the ZIP
  echo   archive. Please EXTRACT the whole archive to a folder
  echo   first, then double-click start-game.bat there.
  echo.
  echo   Or open the single-file HTML directly - no server needed.
  echo ============================================================
  echo.
  pause
  exit /b 1
)

if /i "%~1"=="python" (
  python serve.py
  exit /b
)

echo ==========================================
echo   RACE GAME  -  local server starting...
echo   (built-in PowerShell, no install needed)
echo ==========================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if errorlevel 1 (
  echo.
  echo Server stopped unexpectedly.
  echo   * Close any other black server windows, then run this again.
  echo   * Or run "start-game.bat python" if Python is installed.
  echo   * Or open the single-file HTML directly in the browser.
  echo.
  pause
)
