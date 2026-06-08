@echo off
:loop
echo "Starting Catalog Render RCC"
cd /d "%~dp0..\RCCService"
RCCService.exe -Console -Port 4621
cd /d "%~dp0"
timeout /t 1 /nobreak >nul
goto loop
