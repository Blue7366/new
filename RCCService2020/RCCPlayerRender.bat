@echo off
:loop
echo "Starting Player Render RCC"
cd /d "%~dp0..\RCCService"
RCCService.exe -Console -Port 1621
cd /d "%~dp0"
timeout /t 1 /nobreak >nul
goto loop
