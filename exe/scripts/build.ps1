<#
.SYNOPSIS
  Builds SYNAPSE standalone: web wallpaper (npm run build at the repository root) and then the
  Windows app (dotnet publish, Release, x64, self-contained, single file) into exe\publish\.

  Without a local .NET 10 SDK (or with -Docker) the same publish runs inside the official
  mcr.microsoft.com/dotnet/sdk:10.0 container (Linux, cross-targeting win-x64 with
  EnableWindowsTargeting): the result is equivalent (same icon, version and manifest resources).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1
  powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1 -SkipWeb   # reuse the existing dist\
  powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1 -SkipWeb -Docker
#>
param(
  [switch]$SkipWeb,
  [switch]$Docker,
  [string]$Configuration = 'Release'
)
$ErrorActionPreference = 'Stop'
$exeDir = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $exeDir
$project = Join-Path $exeDir 'src\SynapseWallpaper\SynapseWallpaper.csproj'
$publish = Join-Path $exeDir 'publish'

# Tools installed after this shell was opened are only on the persisted PATH.
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'

function Step($text) { Write-Host "`n== $text ==" -ForegroundColor Cyan }

$hasSdk = (Get-Command dotnet -ErrorAction SilentlyContinue) -and ((& dotnet --list-sdks 2>$null) -match '^10\.')
if (-not $Docker -and -not $hasSdk) {
  if (Get-Command docker -ErrorAction SilentlyContinue) { Write-Host '.NET 10 SDK not installed: building in the official SDK container instead.' -ForegroundColor Yellow; $Docker = $true }
  else { throw '.NET 10 SDK not found. Install it (winget install Microsoft.DotNet.SDK.10) or Docker Desktop, and run again.' }
}

if (-not $SkipWeb) {
  Step 'Web wallpaper (npm run build)'
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'npm not found: install Node.js 20+ or use -SkipWeb with an existing dist\.' }
  Push-Location $root
  try {
    if (-not (Test-Path (Join-Path $root 'node_modules'))) { npm ci; if ($LASTEXITCODE) { throw 'npm ci failed' } }
    npm run build
    if ($LASTEXITCODE) { throw 'npm run build failed' }
  } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $root 'dist\assets\synapse.js'))) { throw "dist\assets\synapse.js not found: run without -SkipWeb." }

Step "Windows app (dotnet publish -c $Configuration$(if ($Docker) { ', container' }))"
# Publish into a staging folder first: a failed build must not leave exe\publish empty.
$staging = Join-Path $exeDir 'packaging\.cache\publish-staging'
if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Force $staging | Out-Null
if ($Docker) {
  # Sources are copied inside the container (bin/obj of the Windows build are left alone).
  $script = 'set -e; mkdir -p /w; cd /src; ' +
    'tar cf - --exclude=exe/test-results --exclude=exe/src/SynapseWallpaper/bin --exclude=exe/src/SynapseWallpaper/obj --exclude=exe/packaging --exclude=exe/publish --exclude=exe/installer exe dist src/wallpaper-engine THIRD_PARTY_LICENSES.md | tar xf - -C /w; ' +
    "cd /w; DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 dotnet publish exe/src/SynapseWallpaper/SynapseWallpaper.csproj -c $Configuration -o /out -p:EnableWindowsTargeting=true"
  docker run --rm -v "${root}:/src:ro" -v "${staging}:/out" mcr.microsoft.com/dotnet/sdk:10.0 bash -c $script
  if ($LASTEXITCODE) { throw 'dotnet publish (container) failed' }
} else {
  dotnet publish $project -c $Configuration -o $staging
  if ($LASTEXITCODE) { throw 'dotnet publish failed' }
}
if (Test-Path $publish) { Get-ChildItem $publish -Force | Remove-Item -Recurse -Force }
New-Item -ItemType Directory -Force $publish | Out-Null
Get-ChildItem $staging -Filter '*.exe' | Copy-Item -Destination $publish
Remove-Item $staging -Recurse -Force

Step 'Result'
$exe = Join-Path $publish 'SynapseWallpaper.exe'
if (-not (Test-Path $exe)) { throw "$exe was not produced" }
Get-ChildItem $publish | ForEach-Object {
  $hash = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
  '{0,-28} {1,10:N1} MB  {2}' -f $_.Name, ($_.Length / 1MB), $hash
}
Write-Host "`nOK: $exe" -ForegroundColor Green
