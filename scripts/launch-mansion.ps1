<#
.SYNOPSIS
    Starts AI MANSION from the repository (developer convenience).
    Electron runs the backend and supervises the Godot 4.7 client (same flow as the installed app).
.EXAMPLE
    .\scripts\launch-mansion.ps1              # Electron backend + Godot 3D client
    .\scripts\launch-mansion.ps1 -ElectronOnly # React/Phaser window only
    .\scripts\launch-mansion.ps1 -Rebuild      # rebuild main/renderer first
    .\scripts\launch-mansion.ps1 -ExportGodot  # re-export the Godot pack (godot/build) first
#>
param(
    [switch]$Rebuild,
    [switch]$ElectronOnly,
    [switch]$ExportGodot,
    [string]$GodotPath = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Push-Location $RepoRoot

try {
    if ($Rebuild -or -not (Test-Path (Join-Path $RepoRoot 'dist\main\index.js'))) {
        Write-Host '[AI MANSION] Building main + renderer...' -ForegroundColor Cyan
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw "Build failed with exit code $LASTEXITCODE" }
    }
    if ($ExportGodot) {
        if ($GodotPath) { $env:GODOT_BIN = $GodotPath }
        & node scripts/build-godot.mjs
        if ($LASTEXITCODE -ne 0) { throw "Godot export failed with exit code $LASTEXITCODE" }
    }
    if ($GodotPath) { $env:AI_MANSION_GODOT_PATH = $GodotPath }

    if ($ElectronOnly) {
        Write-Host '[AI MANSION] Launching Electron desktop client...' -ForegroundColor Green
        & npx.cmd electron dist/main/index.js --electron-ui
    } else {
        Write-Host '[AI MANSION] Launching backend + Godot 3D client (supervised by Electron)...' -ForegroundColor Green
        & npx.cmd electron dist/main/index.js --godot
    }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
