@echo off
title LankaPOS Dialog Dongle SMS Bridge
echo Starting LankaPOS Dialog Dongle SMS Bridge on http://localhost:8787 ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sms_bridge.ps1"
pause
