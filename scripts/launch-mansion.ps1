<#
.SYNOPSIS
    Starts AI MANSION cleanly (Headless Node Backend + Godot 4.7 3D Client, or Electron GUI).
.EXAMPLE
    .\scripts\launch-mansion.ps1
    .\scripts\launch-mansion.ps1 -ElectronOnly
    .\scripts\launch-mansion.ps1 -Rebuild
#>
param(
    [switch]$Rebuild,
    [switch]$ElectronOnly,
    [string]$GodotPath = "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\GodotEngine.GodotEngine_Microsoft.Winget.Source_8wekyb3d8bbwe\Godot_v4.7.2-stable_win64_console.exe"
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Push-Location $RepoRoot

try {
    if ($Rebuild -or -not (Test-Path (Join-Path $RepoRoot 'dist\main\index.js'))) {
        Write-Host '[AI MANSION] Building main + renderer...' -ForegroundColor Cyan
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) {
            throw "Build failed with exit code $LASTEXITCODE"
        }
    }

    if ($ElectronOnly) {
        Write-Host '[AI MANSION] Launching Electron desktop client...' -ForegroundColor Green
        & npx.cmd electron dist/main/index.js
        exit $LASTEXITCODE
    }

    if (-not (Test-Path $GodotPath)) {
        $FallbackGodot = Get-Command godot, godot4 -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
        if ($FallbackGodot) {
            $GodotPath = $FallbackGodot
        } else {
            throw "Godot 4.7 binary not found at '$GodotPath'. Pass -GodotPath or use -ElectronOnly."
        }
    }

    Write-Host '[AI MANSION] Starting headless Electron runtime backend (IPC + Bridge + Agents)...' -ForegroundColor Cyan
    $BackendProc = Start-Process -FilePath 'npx.cmd' `
        -ArgumentList @('electron', 'dist/main/index.js', '--headless') `
        -WorkingDirectory $RepoRoot `
        -PassThru `
        -WindowStyle Minimized

    try {
        $BridgeInfoPath = Join-Path $env:APPDATA 'ai-mansion\local-bridge.json'
        $Ready = $false
        $Deadline = (Get-Date).AddSeconds(20)
        while ((Get-Date) -lt $Deadline) {
            if ($BackendProc.HasExited) {
                throw "Backend process exited unexpectedly with code $($BackendProc.ExitCode)."
            }
            if (Test-Path $BridgeInfoPath) {
                try {
                    $Info = Get-Content $BridgeInfoPath -Raw | ConvertFrom-Json
                    if ($Info.port -and $Info.token) {
                        $Ready = $true
                        break
                    }
                } catch {
                    # Wait for write flush
                }
            }
            Start-Sleep -Milliseconds 300
        }

        if (-not $Ready) {
            Write-Warning 'Timed out waiting for local-bridge.json; starting Godot anyway (will reconnect when ready).'
        } else {
            Write-Host "[AI MANSION] Backend ready on loopback port $($Info.port). Launching Godot 4.7..." -ForegroundColor Green
        }

        & $GodotPath --path (Join-Path $RepoRoot 'godot')
    } finally {
        if ($BackendProc -and -not $BackendProc.HasExited) {
            Write-Host '[AI MANSION] Stopping headless backend...' -ForegroundColor DarkGray
            Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
        }
    }
} finally {
    Pop-Location
}
