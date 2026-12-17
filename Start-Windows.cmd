@echo off
setlocal
cd /d "%~dp0"
title BehavioGuard - Local lab
if exist ".venv\Scripts\python.exe" goto dependencies
echo Creating a local Python environment...
py -3.12 -m venv .venv 2>nul
if not errorlevel 1 goto dependencies
py -3.13 -m venv .venv 2>nul
if not errorlevel 1 goto dependencies
py -3.11 -m venv .venv 2>nul
if not errorlevel 1 goto dependencies
python -m venv .venv
if errorlevel 1 goto failed
:dependencies
if exist ".venv\bg-ready-1" goto launch
echo Installing dependencies. Internet is needed for the first setup.
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto failed
echo installed > ".venv\bg-ready-1"
:launch
".venv\Scripts\python.exe" start.py
if errorlevel 1 goto failed
exit /b 0
:failed
echo Setup or startup failed. Use 64-bit Python 3.12 and see README.md.
pause
exit /b 1
