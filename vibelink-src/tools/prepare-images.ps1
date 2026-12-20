$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
$srcPath = Join-Path $assets 'owner.jpg'
$src = [System.Drawing.Image]::FromFile($srcPath)

$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }

function New-Canvas([int]$w, [int]$h, [double]$brightness, [double]$contrast, [int]$cx, [int]$cy, [int]$cw, [int]$ch) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $attrs = New-Object System.Drawing.Imaging.ImageAttributes
  $cm = New-Object System.Drawing.Imaging.ColorMatrix
  $cm.Matrix00 = $contrast; $cm.Matrix11 = $contrast; $cm.Matrix22 = $contrast
  $cm.Matrix40 = $brightness; $cm.Matrix41 = $brightness; $cm.Matrix42 = $brightness
  $attrs.SetColorMatrix($cm)
  $dest = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
  $g.DrawImage($src, $dest, $cx, $cy, $cw, $ch, [System.Drawing.GraphicsUnit]::Pixel, $attrs)
  $g.Dispose()
  return $bmp
}

function Save-Jpeg($bmp, [string]$path, [long]$quality = 86) {
  $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, $quality)
  $bmp.Save($path, $codec, $ep)
}

$sw = $src.Width
$sh = $src.Height

# 1. Profile portrait, 448x676 (ratio 0.663): centred crop that keeps the full
#    height for wide/square sources, or the upper part for tall photos.
$ratio = 448.0 / 676.0
$pw = $sw
$ph = [int][Math]::Round($sw / $ratio)
if ($ph -gt $sh) { $ph = $sh; $pw = [int][Math]::Round($sh * $ratio) }
$px = [int](($sw - $pw) / 2)
$py = 0
if ($sh -gt $ph) { $py = [int](($sh - $ph) * 0.16) }
$portrait = New-Canvas 448 676 0.03 1.04 $px $py $pw $ph
Save-Jpeg $portrait (Join-Path $assets 'portrait.jpg') 88
$portrait.Dispose()

# 2. Square avatar crop for thumbnails (friends grid, lists, wall, photos)
$side = [Math]::Min($sw, $sh)
$tx = [int](($sw - $side) / 2)
$ty = [int](($sh - $side) / 2)
$thumb = New-Canvas 240 240 0.03 1.04 $tx $ty $side $side
Save-Jpeg $thumb (Join-Path $assets 'thumb.jpg') 88
$thumb.Dispose()

# 3. index.html references portrait.jpg and thumb.jpg from its <template id="vl-assets">;
#    the websites bundler embeds them as data URLs into vibelink.html.
$src.Dispose()
Get-ChildItem -LiteralPath $assets -File | Select-Object Name, Length | Format-Table -AutoSize | Out-String
