@echo off
title FM24 Tactical Workbench (Tauri v2 + Native Rust Core)
echo =======================================================================
echo   FM24 TACTICAL WORKBENCH (TAURI v2 + HIGH-PERFORMANCE RUST CORE)
echo =======================================================================
echo Starting native desktop application...
set "PATH=C:\llvm-mingw\llvm-mingw-20261006-msvcrt-x86_64\bin;%PATH%"
cd /d "D:\FM\to windows\fm-tools-desktop"
bun run tauri:dev
