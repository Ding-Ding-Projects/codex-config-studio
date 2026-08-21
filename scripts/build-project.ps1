[CmdletBinding()]
param([switch]$Installer, [switch]$Silent)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Started = Get-Date

function Invoke-Phase([string]$Name, [scriptblock]$Action) {
  $phaseStart = Get-Date
  Write-Host "[$Name] Starting..."
  & $Action
  Write-Host ("[$Name] Completed in {0:hh\:mm\:ss}." -f ((Get-Date) - $phaseStart))
}

Push-Location $RepoRoot
try {
  Invoke-Phase 'Dependencies' {
    & (Join-Path $RepoRoot 'download-dependencies.bat') /s
    if ($LASTEXITCODE -ne 0) { throw "download-dependencies.bat exited $LASTEXITCODE." }
  }
  Invoke-Phase 'Vocabulary lock' {
    & node.exe scripts/check-vocabulary.mjs
    if ($LASTEXITCODE -ne 0) { throw "Vocabulary lock verification exited $LASTEXITCODE." }
  }
  Invoke-Phase 'Schema' {
    & npm.cmd run schema:check | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Schema verification exited $LASTEXITCODE." }
  }
  Invoke-Phase 'Lossless engine' {
    & npm.cmd run build:wasm | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "WASM build exited $LASTEXITCODE." }
  }
  Invoke-Phase 'Shared renderer' {
    & npm.cmd run build:site | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Site build exited $LASTEXITCODE." }
  }
  Invoke-Phase 'Desktop' {
    & npm.cmd run build:desktop | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Desktop build exited $LASTEXITCODE." }
  }
  if ($Installer) {
    Invoke-Phase 'Unsigned Squirrel installer' {
      & npm.cmd run dist:squirrel | Out-Host
      if ($LASTEXITCODE -ne 0) { throw "Squirrel packaging exited $LASTEXITCODE." }
      & node.exe scripts/verify-squirrel-artifacts.mjs
      if ($LASTEXITCODE -ne 0) { throw "Installer verification exited $LASTEXITCODE." }
    }
    Write-Host '[Installer] The generated installer is intentionally unsigned and may show an unknown-publisher warning.'
  }
  Write-Host ("[Build] Complete in {0:hh\:mm\:ss}." -f ((Get-Date) - $Started))
  if (-not $Silent -and -not $Installer) {
    $answer = Read-Host 'Launch Codex Config Studio now? [y/N]'
    if ($answer -match '^(y|yes)$') { & npm.cmd run desktop:dev }
  }
} finally {
  Pop-Location
}
