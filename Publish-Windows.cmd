@echo off
setlocal
cd /d "%~dp0"
title BehavioGuard - Publish to GitHub
where py >nul 2>nul
if errorlevel 1 goto fallback
py -3 publish.py
goto finish
:fallback
python publish.py
:finish
pause
