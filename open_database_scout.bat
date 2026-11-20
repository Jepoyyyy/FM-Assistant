@echo off
title FM24 Global Database & Potential Scout (62,000+ Players)
echo =======================================================================
echo   FM24 GLOBAL DATABASE & POTENTIAL SCOUT (64-BIT NATIVE REPLICATOR)
echo =======================================================================
echo Starting desktop application in Full Database Explorer mode...
set "PATH=C:\llvm-mingw\llvm-mingw-20261006-msvcrt-x86_64\bin;%PATH%"
cd /d "D:\FM\to windows\fm-tools-desktop"
set FM_START_ROUTE=/database
if exist "src-tauri\target\release\app.exe" (
    start "" "src-tauri\target\release\app.exe"
) else if exist "src-tauri\target\debug\app.exe" (
    start "" "src-tauri\target\debug\app.exe"
) else (
    bun run tauri dev
)
