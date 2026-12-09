<#
.SYNOPSIS
  Builds SYNAPSE standalone: web wallpaper (npm run build at the repository root) and then the
  Windows app (dotnet publish, Release, x64, self-contained, single file) into exe\publish\.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1
  powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1 -SkipWeb   # reuse the existing dist\
#>
param(
  [switch]$SkipWeb,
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

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
  throw '.NET SDK not found. Install the .NET 10 SDK (winget install Microsoft.DotNet.SDK.10) and run again.'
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

Step "Windows app (dotnet publish -c $Configuration)"
if (Test-Path $publish) { Get-ChildItem $publish -Force | Remove-Item -Recurse -Force }
dotnet publish $project -c $Configuration -o $publish
if ($LASTEXITCODE) { throw 'dotnet publish failed' }

Step 'Result'
$exe = Join-Path $publish 'SynapseWallpaper.exe'
if (-not (Test-Path $exe)) { throw "$exe was not produced" }
Get-ChildItem $publish | ForEach-Object {
  $hash = (Get-FileHash $_.FullName -Algorithm SHA256).Hash
  '{0,-28} {1,10:N1} MB  {2}' -f $_.Name, ($_.Length / 1MB), $hash
}
Write-Host "`nOK: $exe" -ForegroundColor Green
