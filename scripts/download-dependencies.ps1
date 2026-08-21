[CmdletBinding()]
param([switch]$Silent)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Manifest = Get-Content -Raw -LiteralPath (Join-Path $RepoRoot 'dependencies.json') | ConvertFrom-Json
$ToolRoot = Join-Path $env:LOCALAPPDATA 'CodexConfigStudio\toolchains'
$CacheRoot = Join-Path $env:LOCALAPPDATA 'CodexConfigStudio\cache'
New-Item -ItemType Directory -Force -Path $ToolRoot,$CacheRoot | Out-Null

function Invoke-Phase([string]$Name, [scriptblock]$Action) {
  $started = Get-Date
  Write-Host "[$Name] Starting..."
  & $Action
  $elapsed = (Get-Date) - $started
  Write-Host ("[$Name] Completed in {0:hh\:mm\:ss}." -f $elapsed)
}

function Get-Sha256([string]$Path) {
  (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
}

function Ensure-Node {
  $node = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($node) {
    $version = (& $node.Source --version).TrimStart('v')
    if ([version]$version -ge [version]'22.13.0') {
      Write-Host "[Node] Reusing $($node.Source) ($version)."
      return $node.Source
    }
  }
  $nodeFolder = Join-Path $ToolRoot "node-v$($Manifest.node.version)-win-x64"
  $nodeExe = Join-Path $nodeFolder 'node.exe'
  if (-not (Test-Path -LiteralPath $nodeExe -PathType Leaf)) {
    $archive = Join-Path $CacheRoot $Manifest.node.archive
    if (-not (Test-Path -LiteralPath $archive -PathType Leaf) -or (Get-Sha256 $archive) -ne $Manifest.node.sha256) {
      Write-Host "[Node] Downloading $($Manifest.node.url)."
      Invoke-WebRequest -UseBasicParsing -Uri $Manifest.node.url -OutFile $archive
    }
    if ((Get-Sha256 $archive) -ne $Manifest.node.sha256) { throw 'Node archive SHA-256 verification failed.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $ToolRoot -Force
  }
  if (-not (Test-Path -LiteralPath $nodeExe -PathType Leaf)) { throw "Node $($Manifest.node.version) could not be obtained from $($Manifest.node.url)." }
  $env:Path = "$nodeFolder;$env:Path"
  Write-Host "[Node] Using portable Node at $nodeExe."
  return $nodeExe
}

function Ensure-Rust {
  $cargo = Get-Command cargo.exe -ErrorAction SilentlyContinue
  if (-not $cargo) {
    $cargo = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe'
  } else {
    $cargo = $cargo.Source
  }
  if (-not (Test-Path -LiteralPath $cargo -PathType Leaf)) {
    $installer = Join-Path $CacheRoot 'rustup-init.exe'
    if (-not (Test-Path -LiteralPath $installer -PathType Leaf) -or (Get-Sha256 $installer) -ne $Manifest.rustup.sha256) {
      Write-Host "[Rust] Downloading $($Manifest.rustup.url)."
      Invoke-WebRequest -UseBasicParsing -Uri $Manifest.rustup.url -OutFile $installer
    }
    if ((Get-Sha256 $installer) -ne $Manifest.rustup.sha256) { throw 'rustup-init SHA-256 verification failed.' }
    & $installer -y --profile minimal --default-toolchain stable --no-modify-path | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "rustup-init exited $LASTEXITCODE." }
  }
  $cargoBin = Split-Path -Parent $cargo
  $env:Path = "$cargoBin;$env:Path"
  & (Join-Path $cargoBin 'rustup.exe') target add $Manifest.rustTarget | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "Rust target $($Manifest.rustTarget) could not be installed." }
  $bindgen = Join-Path $cargoBin 'wasm-bindgen.exe'
  $needsBindgen = -not (Test-Path -LiteralPath $bindgen -PathType Leaf)
  if (-not $needsBindgen) {
    $needsBindgen = ((& $bindgen --version) -notmatch [regex]::Escape($Manifest.wasmBindgenCli))
  }
  if ($needsBindgen) {
    & $cargo install wasm-bindgen-cli --version $Manifest.wasmBindgenCli --locked | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "wasm-bindgen-cli $($Manifest.wasmBindgenCli) could not be installed." }
  }
  Write-Host "[Rust] Reusing $cargo and wasm-bindgen $($Manifest.wasmBindgenCli)."
}

Push-Location $RepoRoot
try {
  Invoke-Phase 'Toolchain' {
    $script:NodeExe = Ensure-Node
    Ensure-Rust
    $npm = Join-Path (Split-Path -Parent $NodeExe) 'npm.cmd'
    if (-not (Test-Path -LiteralPath $npm)) { $npm = (Get-Command npm.cmd -ErrorAction Stop).Source }
    $script:NpmCommand = $npm
  }
  Invoke-Phase 'Packages' {
    & $NpmCommand ci --include=dev --no-audit --no-fund | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "npm ci exited $LASTEXITCODE." }
  }
  Invoke-Phase 'Electron payload' {
    $electronExe = Join-Path $RepoRoot 'node_modules\electron\dist\electron.exe'
    if (-not (Test-Path -LiteralPath $electronExe -PathType Leaf)) {
      & $NodeExe (Join-Path $RepoRoot 'node_modules\electron\install.js') | Out-Host
      if ($LASTEXITCODE -ne 0) { throw "The Electron installer helper exited $LASTEXITCODE." }
    }
    if (-not (Test-Path -LiteralPath $electronExe -PathType Leaf)) { throw 'electron.exe is missing after dependency bootstrap.' }
    Write-Host "[Electron payload] Verified $electronExe."
  }
  Write-Host '[Dependencies] Complete. No signing tools or credentials were installed.'
} finally {
  Pop-Location
}
