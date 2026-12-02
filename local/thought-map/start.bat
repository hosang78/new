@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PY=python
where py >nul 2>nul && set PY=py -3
%PY% -c "import numpy, qrcode" 2>nul || %PY% -m pip install --quiet numpy qrcode
%PY% engine.py %*
pause
