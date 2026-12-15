@echo off
REM Removes the W2 CRM wallpaper from this PC and puts the previous wallpaper back.
setlocal
set "DIR=%LOCALAPPDATA%\W2CRM"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"

schtasks /delete /tn "W2 CRM Wallpaper" /f >nul 2>&1
REM stop the hidden 5-minute refresh loop
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='wscript.exe'\" | Where-Object { $_.CommandLine -like '*W2CRM*loop.vbs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" >nul 2>&1
if exist "%STARTUP%\W2 CRM Wallpaper.vbs" del /q "%STARTUP%\W2 CRM Wallpaper.vbs"
if exist "%DIR%\wallpaper.ps1" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%DIR%\wallpaper.ps1" -Restore
if exist "%DIR%" rmdir /s /q "%DIR%"

echo.
echo  The W2 CRM wallpaper has been removed and your previous wallpaper restored.
echo.
pause
