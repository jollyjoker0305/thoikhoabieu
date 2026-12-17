@echo off
chcp 65001 >nul
title Lop 6A01 Sync Server - MC (Port 25565)
echo Starting Lop 6A01 Sync Server [MC - May chinh] on port 25565...
node "%~dp0server.mjs" --role mc
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited with code %errorlevel%.
  pause
)
