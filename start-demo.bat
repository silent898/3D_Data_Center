@echo off
cd /d "%~dp0"
set "DCIM_DB=%~dp0data.sqlite3"
set "DCIM_DEMO_SEED=1"
set "DCIM_HOST=127.0.0.1"
set "DCIM_PORT=8018"
set "DCIM_TLS_CERT="
set "DCIM_TLS_KEY="
echo Digital Data Center Demo
echo Open: http://127.0.0.1:8018/
echo Default first-login account: admin / admin
echo Keep this window open. Press Ctrl+C to stop the server.
echo.
python server.py
echo.
echo Server stopped. If Python is not installed, install Python 3.11 or newer.
pause
