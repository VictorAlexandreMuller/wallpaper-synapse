<#
.SYNOPSIS
  Builds the Windows installer SYNAPSE_Setup.exe (Inno Setup) at the repository root.

.DESCRIPTION
  1. builds the app (exe\scripts\build.ps1: web build + dotnet publish) unless -SkipApp;
  2. regenerates the wizard images if missing (make-wizard-art.ps1, GDI+ only);
  3. makes sure the Microsoft WebView2 bootstrapper is in exe\packaging\.cache (downloaded from
     Microsoft once, Authenticode signature checked);
  4. compiles synapse.iss with the Inno Setup compiler (ISCC.exe 6.4+).

  ISCC.exe is looked up in: -Iscc, $env:ISCC, exe\packaging\node_modules\innosetup\bin (npm ci in
  exe\packaging), "Inno Setup 6" in Program Files / Program Files (x86) / %LOCALAPPDATA%\Programs, PATH.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File exe\packaging\windows\build-installer.ps1
  powershell -ExecutionPolicy Bypass -File exe\packaging\windows\build-installer.ps1 -SkipApp   # reuse exe\publish
#>
param(
  [switch]$SkipApp,
  [switch]$SkipWeb,
  [string]$Iscc,
  [string]$Version
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$exeDir = (Resolve-Path (Join-Path $here '..\..')).Path
$cache = Join-Path $exeDir 'packaging\.cache'
$iss = Join-Path $here 'synapse.iss'
$out = Join-Path (Split-Path -Parent $exeDir) 'SYNAPSE_Setup.exe'
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path

function Step($text) { Write-Host "`n== $text ==" -ForegroundColor Cyan }

if (-not $Version) { $Version = (Get-Content (Join-Path $exeDir 'VERSION') -Raw).Trim() }
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Invalid version '$Version' (expected MAJOR.MINOR.PATCH in exe\VERSION)" }

if (-not $SkipApp) {
  Step 'App (exe\scripts\build.ps1)'
  $buildArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $exeDir 'scripts\build.ps1'))
  if ($SkipWeb) { $buildArgs += '-SkipWeb' }
  & powershell @buildArgs
  if ($LASTEXITCODE) { throw 'app build failed' }
}
$appExe = Join-Path $exeDir 'publish\SynapseWallpaper.exe'
if (-not (Test-Path $appExe)) { throw "$appExe not found: run without -SkipApp" }
$fileVersion = (Get-Item $appExe).VersionInfo.ProductVersion.Split('+')[0]
if ($fileVersion -ne $Version) { throw "exe\publish\SynapseWallpaper.exe is version $fileVersion but exe\VERSION says ${Version}: rebuild the app (no -SkipApp)" }

Step 'Wizard images'
if (-not (Test-Path (Join-Path $here 'art\wizard-100.bmp'))) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here 'make-wizard-art.ps1')
  if ($LASTEXITCODE) { throw 'make-wizard-art.ps1 failed' }
} else { 'art\ up to date' }

Step 'WebView2 bootstrapper'
New-Item -ItemType Directory -Force $cache | Out-Null
$wv2 = Join-Path $cache 'MicrosoftEdgeWebview2Setup.exe'
if (-not (Test-Path $wv2)) {
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $wv2 -UseBasicParsing
}
$sig = Get-AuthenticodeSignature $wv2
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
  Remove-Item $wv2 -Force
  throw "WebView2 bootstrapper signature is not a valid Microsoft signature ($($sig.Status))"
}
'{0} ({1:N1} MB, signed by Microsoft)' -f (Split-Path $wv2 -Leaf), ((Get-Item $wv2).Length / 1MB)

Step 'Inno Setup compiler'
$candidates = @(
  $Iscc, $env:ISCC,
  (Join-Path $exeDir 'packaging\node_modules\innosetup\bin\ISCC.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
) | Where-Object { $_ -and (Test-Path $_) }
$compiler = $candidates | Select-Object -First 1
if (-not $compiler) { $compiler = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source }
if (-not $compiler) {
  throw "Inno Setup 6 (ISCC.exe) not found. Install it (winget install JRSoftware.InnoSetup) or run 'npm ci' in exe\packaging, then run again."
}
"ISCC: $compiler"

# ISCC reads non-ASCII scripts correctly only as UTF-8 with BOM.
$bytes = [IO.File]::ReadAllBytes($iss)
if (-not ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)) {
  [IO.File]::WriteAllText($iss, [IO.File]::ReadAllText($iss), (New-Object Text.UTF8Encoding $true))
}

Step "Installer $Version"
New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
& $compiler "/DAppVersion=$Version" $iss
if ($LASTEXITCODE) { throw "ISCC failed ($LASTEXITCODE)" }

Step 'Result'
$item = Get-Item $out
$hash = (Get-FileHash $out -Algorithm SHA256).Hash
# checksum file for the release page (format of sha256sum: "<hash> *<file>")
[IO.File]::WriteAllText("$out.sha256", "$($hash.ToLowerInvariant()) *$($item.Name)`n", (New-Object Text.UTF8Encoding $false))
'{0}  {1:N1} MB  SHA-256 {2}' -f $item.FullName, ($item.Length / 1MB), $hash
Write-Host "`nOK: $out" -ForegroundColor Green
