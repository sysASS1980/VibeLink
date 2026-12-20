@echo off
chcp 65001 >nul
rem VibeLink server launcher (full version: HTTP server + SQLite). Author: Egor Lebedev.
rem ASCII only: cmd.exe corrupts batch files that contain multibyte characters.
title VibeLink
cd /d "%~dp0"

set "VL_RT="
where node >nul 2>nul
if %ERRORLEVEL%==0 set "VL_RT=node"
if not defined VL_RT if defined GIGATOOL_NODE set "VL_RT=%GIGATOOL_NODE%"
if not defined VL_RT if exist "%LOCALAPPDATA%\Programs\MultiTool\MultiTool.exe" set "VL_RT=%LOCALAPPDATA%\Programs\MultiTool\MultiTool.exe"
if not defined VL_RT if exist "%PROGRAMFILES%\MultiTool\MultiTool.exe" set "VL_RT=%PROGRAMFILES%\MultiTool\MultiTool.exe"

if not defined VL_RT (
  echo Node.js not found. Install Node.js 22.5 or newer from nodejs.org and run this file again.
  pause
  exit /b 1
)
if /I not "%VL_RT%"=="node" set "ELECTRON_RUN_AS_NODE=1"
"%VL_RT%" server.js %*
echo.
echo VibeLink server stopped.
pause
