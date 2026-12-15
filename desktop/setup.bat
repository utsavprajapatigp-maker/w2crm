@echo off
REM ================================================================
REM  W2 CRM desktop wallpaper - run ONCE on each PC (no admin needed)
REM  Keep this file next to wallpaper.ps1.
REM ================================================================

REM ---- EDIT THESE TWO LINES BEFORE SHARING THIS FILE ----
set "CRM_URL=https://YOUR-PROJECT.pages.dev"
set "WALLPAPER_KEY=PASTE-YOUR-WALLPAPER-KEY-HERE"
REM -------------------------------------------------------

setlocal
set "DIR=%LOCALAPPDATA%\W2CRM"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"

echo.
echo  Setting up the W2 CRM wallpaper for %USERNAME% ...
echo.

if "%WALLPAPER_KEY%"=="PASTE-YOUR-WALLPAPER-KEY-HERE" (
  echo  This file has not been set up yet: open setup.bat in Notepad and fill in CRM_URL and WALLPAPER_KEY.
  goto :fail
)
if not exist "%~dp0wallpaper.ps1" (
  echo  wallpaper.ps1 must be in the same folder as setup.bat.
  goto :fail
)

if not exist "%DIR%" mkdir "%DIR%"
copy /y "%~dp0wallpaper.ps1" "%DIR%\wallpaper.ps1" >nul || goto :fail

REM settings for the script
> "%DIR%\config.json" echo {"url":"%CRM_URL%","key":"%WALLPAPER_KEY%"}

REM hidden launcher, so no window flashes up on every refresh
> "%DIR%\run.vbs" echo CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""%DIR%\wallpaper.ps1""", 0, False

REM refresh at every login ...
copy /y "%DIR%\run.vbs" "%STARTUP%\W2 CRM Wallpaper.vbs" >nul

REM ... and every 15 minutes while the PC is on
schtasks /create /tn "W2 CRM Wallpaper" /tr "wscript.exe \"%DIR%\run.vbs\"" /sc minute /mo 15 /f >nul 2>&1
if errorlevel 1 echo  Note: the 15-minute refresh could not be scheduled (it will still refresh at every login).

REM first run now, visibly, so we can report problems
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%DIR%\wallpaper.ps1"
if errorlevel 1 (
  echo  The wallpaper could not be updated. Details:
  if exist "%DIR%\log.txt" powershell.exe -NoProfile -Command "Get-Content '%DIR%\log.txt' -Tail 3"
  goto :fail
)

echo  Done. The W2 CRM dashboard is now your desktop wallpaper.
echo  It refreshes at every login and every 15 minutes. To remove it, run remove.bat.
echo.
pause
exit /b 0

:fail
echo.
pause
exit /b 1
