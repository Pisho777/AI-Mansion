@echo off
rem Opens the river and waterfall test map (VIS-RIVER-01). It does not load or save the mansion.
setlocal
set "GODOT="
for /d %%d in ("%LOCALAPPDATA%\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_*") do for %%f in ("%%d\Godot_v4*_win64.exe") do set "GODOT=%%f"
if not defined GODOT (
  echo Godot 4.7 was not found.
  pause
  exit /b 1
)
start "" "%GODOT%" --path "%~dp0..\godot" res://scenes/river_map.tscn
