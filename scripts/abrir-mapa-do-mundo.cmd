@echo off
rem Opens the model of the world map (docs/arte/mapa-mundo) with a free camera.
rem It uses its own data folder, so the saved mansion is never touched.
setlocal
set "GODOT="
for /d %%d in ("%LOCALAPPDATA%\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_*") do for %%f in ("%%d\Godot_v4*_win64.exe") do set "GODOT=%%f"
if not defined GODOT if exist "D:\Godot_v4.7-stable_win64.exe\Godot_v4.7-stable_win64.exe" set "GODOT=D:\Godot_v4.7-stable_win64.exe\Godot_v4.7-stable_win64.exe"
if not defined GODOT (
  echo Godot 4.7 was not found.
  pause
  exit /b 1
)
set "APPDATA=%TEMP%\ai-mansion-mapa"
if not exist "%APPDATA%" mkdir "%APPDATA%"
start "" "%GODOT%" --path "%~dp0..\godot" --maximized -s res://tests/mockup_world_v2.gd -- --view
