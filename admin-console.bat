@echo off
setlocal
chcp 65001 >nul
title GOLDA RUN - ADMIN CONSOLE
mode con: cols=100 lines=34 >nul 2>&1

set "PS1=%~dp0tools\admin-console.ps1"
if not exist "%PS1%" (
    echo [ERROR] tools\admin-console.ps1 not found.
    pause
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS1%"
if errorlevel 1 pause
endlocal
