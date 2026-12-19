<#
  Instala as ferramentas da aba Ferramentas do AI MANSION. O aplicativo chama este arquivo.
  Uso: instalar.ps1 -Item remotion|depthflow|modelo-z-image|modelo-wan -Destino <pasta>
#>
param(
  [Parameter(Mandatory)][ValidateSet('remotion', 'depthflow', 'modelo-z-image', 'modelo-wan')][string]$Item,
  [Parameter(Mandatory)][string]$Destino,
  [string]$NodeDir = 'nenhum',
  [string]$UvDir = 'nenhum',
  [string]$FfmpegDir = 'nenhum'
)
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = "AI MANSION - instalando $Item"
$kit = $PSScriptRoot
foreach ($dir in @($NodeDir, $UvDir, $FfmpegDir)) { if ($dir -ne 'nenhum') { $env:PATH = "$dir;$env:PATH" } }

function Invoke-Checked([string]$Exe, [string[]]$Arguments) {
  & $Exe @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Exe terminou com codigo $LASTEXITCODE" }
}

function Copy-Kit([string]$Name) {
  $target = Join-Path $Destino $Name
  New-Item -ItemType Directory -Force $target | Out-Null
  Copy-Item -Path (Join-Path $kit "$Name\*") -Destination $target -Recurse -Force
  return $target
}

# Baixa em .part, continua de onde parou e so aceita o arquivo com o tamanho anunciado.
function Get-Model([string]$Repo, [string]$File) {
  $target = Join-Path $Destino ('comfyui\models\' + $File.Replace('/', '\'))
  $url = "https://huggingface.co/Comfy-Org/$Repo/resolve/main/split_files/$File"
  if (Test-Path -LiteralPath $target) { Write-Host "Ja existe: $File"; return }
  New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
  $sizes = & curl.exe -sIL --fail $url | Select-String '^content-length:\s*(\d+)' | ForEach-Object { [long]$_.Matches[0].Groups[1].Value }
  if (-not $sizes) { throw "O servidor nao respondeu: $url" }
  $size = @($sizes)[-1]
  $drive = (Get-Item $Destino).PSDrive
  $part = "$target.part"
  $have = if (Test-Path -LiteralPath $part) { (Get-Item -LiteralPath $part).Length } else { 0 }
  if ($drive.Free -lt ($size - $have + 2GB)) { throw "Espaco insuficiente na unidade $($drive.Name): para baixar $File" }
  Write-Host ("Baixando {0} ({1:N1} GB)" -f $File, ($size / 1GB))
  if ($have -lt $size) { Invoke-Checked 'curl.exe' @('-L', '--fail', '--retry', '20', '--retry-delay', '5', '-C', '-', '-o', $part, $url) }
  if ((Get-Item -LiteralPath $part).Length -ne $size) { throw "Download incompleto: $File. Rode de novo para continuar." }
  Move-Item -LiteralPath $part $target
}

try {
  New-Item -ItemType Directory -Force $Destino | Out-Null
  switch ($Item) {
    'remotion' {
      $dir = Copy-Kit 'remotion'
      $env:npm_config_cache = Join-Path $Destino '.npm-cache'
      Push-Location $dir
      Invoke-Checked 'npm.cmd' @('ci')
      Pop-Location
    }
    'depthflow' {
      $dir = Copy-Kit 'depthflow'
      $env:UV_PYTHON_INSTALL_DIR = Join-Path $Destino '.python'
      if (-not $env:UV_CACHE_DIR) { $env:UV_CACHE_DIR = Join-Path $Destino '.uv-cache' }
      Push-Location $dir
      if (-not (Test-Path '.venv')) { Invoke-Checked 'uv.exe' @('venv', '.venv', '--python', '3.13', '--managed-python') }
      Invoke-Checked 'uv.exe' @('pip', 'install', '--python', '.venv\Scripts\python.exe', '--torch-backend', 'auto', '-r', 'requirements.txt')
      Pop-Location
    }
    default {
      $null = Copy-Kit 'comfyui'
      if ($Item -eq 'modelo-z-image') {
        Get-Model 'z_image_turbo' 'diffusion_models/z_image_turbo_bf16.safetensors'
        Get-Model 'z_image_turbo' 'text_encoders/qwen_3_4b.safetensors'
        Get-Model 'z_image_turbo' 'vae/ae.safetensors'
      } else {
        $wan = 'Wan_2.2_ComfyUI_Repackaged'
        Get-Model $wan 'vae/wan_2.1_vae.safetensors'
        Get-Model $wan 'loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors'
        Get-Model $wan 'loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors'
        Get-Model $wan 'text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors'
        Get-Model $wan 'diffusion_models/wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors'
        Get-Model $wan 'diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors'
      }
      $models = (Join-Path $Destino 'comfyui\models').Replace('\', '/')
      $yaml = @('ai_mansion:', "  base_path: '$($models.Replace("'", "''"))'")
      foreach ($k in 'diffusion_models', 'text_encoders', 'loras', 'vae') { $yaml += "  ${k}: $k" }
      [IO.File]::WriteAllLines((Join-Path $Destino 'comfyui\extra_models.yaml'), $yaml)
      Write-Host "No ComfyUI, informe esta pasta de modelos: $models"
    }
  }
  Write-Host 'Pronto.' -ForegroundColor Green
  Start-Sleep -Seconds 3
  exit 0
} catch {
  Write-Host "Nao deu certo: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'Esta janela fecha em 60 segundos.'
  Start-Sleep -Seconds $(if ($env:AI_MANSION_KIT_TEST) { 0 } else { 60 })
  exit 1
}
