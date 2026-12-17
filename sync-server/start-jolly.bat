@echo off
chcp 65001 >nul
title Lop 6A01 Sync Server - Jolly (Port 3323)
echo Starting Lop 6A01 Sync Server [Jolly - May du phong] on port 3323...
node "%~dp0server.mjs" --role jolly
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited with code %errorlevel%.
  pause
)
