@echo off
:loop
echo "Starting Game Render RCC"
cd /d "%~dp0..\RCCService"
RCCService.exe -Console -Port 3621
cd /d "%~dp0"
timeout /t 1 /nobreak >nul
goto loop
