@echo off
setlocal
cd /d "%~dp0"
title FM24 Player Modifier

if "%~1"=="" (
    echo Menjalankan FM24 Modifier untuk skuad default...
    bun scripts/fm_player_modifier.mjs
) else (
    echo Menjalankan FM24 Modifier untuk UID: %*
    bun scripts/fm_player_modifier.mjs %*
)

echo.
pause
