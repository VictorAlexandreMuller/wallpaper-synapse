<#
.SYNOPSIS
  Generates the Inno Setup wizard images (BMP, one per DPI scale) from the SYNAPSE artwork:
  art\wizard-<scale>.bmp (left panel of the Welcome / Finish pages) and art\small-<scale>.bmp (top-right
  logo of the inner pages). Uses only GDI+ (System.Drawing) — no downloads, no external tools.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File exe\packaging\windows\make-wizard-art.ps1
#>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$here = $PSScriptRoot
$exeDir = Resolve-Path (Join-Path $here '..\..')
$art = Join-Path $here 'art'
New-Item -ItemType Directory -Force $art | Out-Null

$hero = [System.Drawing.Image]::FromFile((Join-Path $exeDir 'assets\ui\hero.jpg'))
$icon = [System.Drawing.Image]::FromFile((Join-Path $exeDir 'assets\icon-256.png'))
$navy = [System.Drawing.Color]::FromArgb(255, 1, 6, 28)

function New-Canvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.CompositingQuality = 'HighQuality'
  return @($bmp, $g)
}

# Wizard panel (Inno base size 164x314 at 100 %): vertical crop of the scene where the three fibre
# bundles converge into the matrix, darkened at the top and bottom for the logo and the name.
$scales = 100, 125, 150, 175, 200, 250
foreach ($s in $scales) {
  $w = [int][Math]::Round(164 * $s / 100); $h = [int][Math]::Round(314 * $s / 100)
  $bmp, $g = New-Canvas $w $h
  $g.Clear($navy)
  $srcH = 788; $srcW = [int]($srcH * $w / $h); $srcX = 585 - [int]($srcW / 2)
  $g.DrawImage($hero, (New-Object System.Drawing.Rectangle 0, 0, $w, $h), (New-Object System.Drawing.Rectangle $srcX, 0, $srcW, $srcH), [System.Drawing.GraphicsUnit]::Pixel)
  $top = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Rectangle 0, 0, $w, ([int]($h * 0.42))), [System.Drawing.Color]::FromArgb(235, 1, 6, 28), [System.Drawing.Color]::FromArgb(0, 1, 6, 28), 90)
  $g.FillRectangle($top, 0, 0, $w, [int]($h * 0.42))
  $bottom = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Rectangle 0, ([int]($h * 0.55)), $w, ([int]($h * 0.45) + 1)), [System.Drawing.Color]::FromArgb(0, 1, 6, 28), [System.Drawing.Color]::FromArgb(245, 1, 6, 28), 90)
  $g.FillRectangle($bottom, 0, [int]($h * 0.55), $w, [int]($h * 0.45) + 1)
  $is = [int]($w * 0.42)
  $g.DrawImage($icon, [int](($w - $is) / 2), [int]($h * 0.07), $is, $is)
  # name with wide letter spacing, drawn letter by letter (GDI+ has no tracking)
  $font = New-Object System.Drawing.Font('Segoe UI Semibold', [single](15 * $s / 100), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 229, 246, 255))
  $fmt = [System.Drawing.StringFormat]::GenericTypographic
  $text = 'SYNAPSE'; $track = 5.2 * $s / 100
  $widths = foreach ($c in $text.ToCharArray()) { $g.MeasureString([string]$c, $font, 1000, $fmt).Width }
  $total = ($widths | Measure-Object -Sum).Sum + $track * ($text.Length - 1)
  $x = ($w - $total) / 2; $y = $h * 0.80
  for ($i = 0; $i -lt $text.Length; $i++) { $g.DrawString([string]$text[$i], $font, $brush, [single]$x, [single]$y, $fmt); $x += $widths[$i] + $track }
  $sub = New-Object System.Drawing.Font('Segoe UI', [single](8.6 * $s / 100), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $dim = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 143, 168, 216))
  $line = 'The Architecture of Intelligence'
  $lw = $g.MeasureString($line, $sub, 1000, $fmt).Width
  $g.DrawString($line, $sub, $dim, [single](($w - $lw) / 2), [single]($h * 0.80 + 22 * $s / 100), $fmt)
  # the three channel colours as a thin rule
  $ry = [int]($h * 0.80 - 9 * $s / 100); $rw = [int]($w * 0.5); $rx = [int](($w - $rw) / 2)
  $rule = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Rectangle $rx, $ry, $rw, 2), [System.Drawing.Color]::FromArgb(255, 25, 200, 255), [System.Drawing.Color]::FromArgb(255, 255, 182, 72), 0)
  $blend = New-Object System.Drawing.Drawing2D.ColorBlend 3
  $blend.Colors = @([System.Drawing.Color]::FromArgb(255, 25, 200, 255), [System.Drawing.Color]::FromArgb(255, 255, 59, 168), [System.Drawing.Color]::FromArgb(255, 255, 182, 72))
  $blend.Positions = @([single]0, [single]0.5, [single]1)
  $rule.InterpolationColors = $blend
  $g.FillRectangle($rule, $rx, $ry, $rw, [Math]::Max(1, [int](1.5 * $s / 100)))
  $g.Dispose()
  $bmp.Save((Join-Path $art "wizard-$s.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $bmp.Dispose()
}

# Small logo (Inno base size 55x55 at 100 %): the app icon on the wizard's white header.
foreach ($s in $scales) {
  $n = [int][Math]::Round(55 * $s / 100)
  $bmp, $g = New-Canvas $n $n
  $g.Clear([System.Drawing.Color]::White)
  $g.DrawImage($icon, 0, 0, $n, $n)
  $g.Dispose()
  $bmp.Save((Join-Path $art "small-$s.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $bmp.Dispose()
}
$hero.Dispose(); $icon.Dispose()
Get-ChildItem $art | ForEach-Object { '{0,-18} {1,8:N0} bytes' -f $_.Name, $_.Length }
