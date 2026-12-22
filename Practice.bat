@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto python
py -3 -c "import sys,sqlite3; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if errorlevel 1 goto python
py -3 app.py --demo
goto result
:python
python -c "import sys,sqlite3; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if errorlevel 1 goto missing
python app.py --demo
:result
if errorlevel 1 pause
exit /b
:missing
echo This app needs Python 3.10 or later with SQLite.
echo Install Python from https://www.python.org/downloads/ and enable Add Python to PATH.
pause
