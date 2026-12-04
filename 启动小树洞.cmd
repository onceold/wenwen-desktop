@echo off
cd /d "%~dp0"
set "TEMP=%~dp0.cache\tmp"
set "TMP=%TEMP%"
set "ELECTRON_CACHE=%~dp0.cache\electron"
set "npm_config_cache=%~dp0.cache\npm"
if exist "dist\v0.28.0\LittleTreehole-win32-x64\LittleTreehole.exe" (
 start "" "dist\v0.28.0\LittleTreehole-win32-x64\LittleTreehole.exe"
 exit /b
)
if exist "dist\LittleTreehole-win32-x64\LittleTreehole.exe" (
 start "" "dist\LittleTreehole-win32-x64\LittleTreehole.exe"
 exit /b
)
node scripts\start.cjs
if errorlevel 1 pause

