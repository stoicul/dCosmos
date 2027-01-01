param(
    [string]$OutDir = "$PSScriptRoot\..\apps\desktop\src-tauri\icons"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $OutDir)) {
    New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

function New-RoundedRectPath {
    param([float]$x, [float]$y, [float]$w, [float]$h, [float]$r)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc($x, $y, $d, $d, 180, 90)
    $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Render-DCosmosIcon {
    param([int]$Size)

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = [float]$Size
    $scale = 1.08
    $p = { param([float]$v) return ((($v - 50.0) * $scale) + 50.0) * 0.01 * $s }
    $d = { param([float]$v) return ($v * $scale) * 0.01 * $s }

    # 1. Rounded dark-navy card (#121726) with Blueprint Indigo border (#6366F1)
    $margin = & $p 6.0
    $cardSize = & $d 88.0
    $radius = & $d 22.0
    $cardPath = New-RoundedRectPath -x $margin -y $margin -w $cardSize -h $cardSize -r $radius
    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 18, 23, 38))
    $g.FillPath($bgBrush, $cardPath)
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(220, 99, 102, 241), [Math]::Max(1.5, (& $d 2.2)))
    $g.DrawPath($borderPen, $cardPath)

    # 2. Two crossed diagonal orbital discs (-35 deg Gold & +35 deg Sky) behind planet core
    $state = $g.Save()
    $g.TranslateTransform($s * 0.5, $s * 0.5)
    $g.RotateTransform(-35.0)
    $g.TranslateTransform(-$s * 0.5, -$s * 0.5)
    $ringX = & $p 12.0
    $ringY = & $p 37.5
    $ringW = & $d 76.0
    $ringH = & $d 25.0
    $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 250, 204, 21), [Math]::Max(1.8, (& $d 3.8)))
    $g.DrawEllipse($ringPen, $ringX, $ringY, $ringW, $ringH)
    $g.Restore($state)

    $state2 = $g.Save()
    $g.TranslateTransform($s * 0.5, $s * 0.5)
    $g.RotateTransform(35.0)
    $g.TranslateTransform(-$s * 0.5, -$s * 0.5)
    $ringPen2 = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(235, 56, 189, 248), [Math]::Max(1.8, (& $d 3.8)))
    $g.DrawEllipse($ringPen2, $ringX, $ringY, $ringW, $ringH)
    $g.Restore($state2)

    # 3. Planet core with radial Indigo halo + #818CF8 stroke
    $coreR = & $d 22.5
    $coreX = ($s * 0.5) - $coreR
    $coreY = ($s * 0.5) - $coreR
    $coreD = $coreR * 2.0
    $corePath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $corePath.AddEllipse($coreX, $coreY, $coreD, $coreD)
    $pgb = New-Object System.Drawing.Drawing2D.PathGradientBrush($corePath)
    $pgb.CenterPoint = New-Object System.Drawing.PointF((& $p 46.0), (& $p 42.0))
    $pgb.CenterColor = [System.Drawing.Color]::FromArgb(255, 55, 48, 163)
    $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(255, 20, 26, 41))
    $g.FillPath($pgb, $corePath)
    $corePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 129, 140, 248), [Math]::Max(2.0, (& $d 4.6)))
    $g.DrawEllipse($corePen, $coreX, $coreY, $coreD, $coreD)

    # 4. 's' glyph, the same stroked curve as BrandLogo.tsx
    $glyphPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $glyphPath.AddBezier((& $p 57.4), (& $p 43.6), (& $p 56.2), (& $p 40.4), (& $p 53.4), (& $p 39.0), (& $p 50.0), (& $p 39.0))
    $glyphPath.AddBezier((& $p 50.0), (& $p 39.0), (& $p 45.6), (& $p 39.0), (& $p 42.6), (& $p 41.2), (& $p 42.6), (& $p 44.4))
    $glyphPath.AddBezier((& $p 42.6), (& $p 44.4), (& $p 42.6), (& $p 48.0), (& $p 46.2), (& $p 49.1), (& $p 50.0), (& $p 50.0))
    $glyphPath.AddBezier((& $p 50.0), (& $p 50.0), (& $p 53.8), (& $p 50.9), (& $p 57.4), (& $p 52.0), (& $p 57.4), (& $p 55.6))
    $glyphPath.AddBezier((& $p 57.4), (& $p 55.6), (& $p 57.4), (& $p 58.8), (& $p 54.4), (& $p 61.0), (& $p 50.0), (& $p 61.0))
    $glyphPath.AddBezier((& $p 50.0), (& $p 61.0), (& $p 46.6), (& $p 61.0), (& $p 43.8), (& $p 59.6), (& $p 42.6), (& $p 56.4))
    $glyphPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 240, 249, 255), (& $d 6.2))
    $glyphPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $glyphPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $glyphPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawPath($glyphPen, $glyphPath)

    # 5. Orbital nodes on both diagonal rings
    $nodeCx = & $p 80.0
    $nodeCy = & $p 29.0
    $haloR = [Math]::Max(1.8, (& $d 4.4))
    $haloBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(72, 250, 204, 21))
    $g.FillEllipse($haloBrush, ($nodeCx - $haloR), ($nodeCy - $haloR), ($haloR * 2.0), ($haloR * 2.0))
    $nodeR = [Math]::Max(1.2, (& $d 2.5))
    $nodeBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 250, 204, 21))
    $g.FillEllipse($nodeBrush, ($nodeCx - $nodeR), ($nodeCy - $nodeR), ($nodeR * 2.0), ($nodeR * 2.0))

    $node2Cx = & $p 20.0
    $node2Cy = & $p 29.0
    $halo2Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(72, 56, 189, 248))
    $g.FillEllipse($halo2Brush, ($node2Cx - $haloR), ($node2Cy - $haloR), ($haloR * 2.0), ($haloR * 2.0))
    $node2Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 189, 248))
    $g.FillEllipse($node2Brush, ($node2Cx - $nodeR), ($node2Cy - $nodeR), ($nodeR * 2.0), ($nodeR * 2.0))

    $node2Brush.Dispose(); $halo2Brush.Dispose()
    $nodeBrush.Dispose(); $haloBrush.Dispose()
    $glyphPen.Dispose(); $glyphPath.Dispose()
    $corePen.Dispose(); $pgb.Dispose(); $corePath.Dispose()
    $ringPen2.Dispose(); $ringPen.Dispose(); $borderPen.Dispose(); $bgBrush.Dispose(); $cardPath.Dispose()
    $g.Dispose()
    return $bmp
}

function Write-Ico {
    param([string]$Path, [int[]]$Sizes)
    $images = @()
    foreach ($sz in $Sizes) {
        $bmp = Render-DCosmosIcon -Size $sz
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $images += [pscustomobject]@{ Size = $sz; Bytes = $ms.ToArray() }
        $ms.Dispose()
        $bmp.Dispose()
    }
    $fs = [System.IO.File]::Create($Path)
    $bw = New-Object System.IO.BinaryWriter($fs)
    $bw.Write([uint16]0) # reserved
    $bw.Write([uint16]1) # icon type
    $bw.Write([uint16]$images.Count)
    $offset = 6 + (16 * $images.Count)
    foreach ($img in $images) {
        $dim = if ($img.Size -ge 256) { [byte]0 } else { [byte]$img.Size }
        $bw.Write($dim)
        $bw.Write($dim)
        $bw.Write([byte]0)
        $bw.Write([byte]0)
        $bw.Write([uint16]1)
        $bw.Write([uint16]32)
        $bw.Write([uint32]$img.Bytes.Length)
        $bw.Write([uint32]$offset)
        $offset += $img.Bytes.Length
    }
    foreach ($img in $images) {
        $bw.Write($img.Bytes)
    }
    $bw.Flush()
    $bw.Dispose()
    $fs.Dispose()
}

foreach ($sz in @(32, 128, 256)) {
    $bmp = Render-DCosmosIcon -Size $sz
    $name = if ($sz -eq 256) { "128x128@2x.png" } else { "${sz}x${sz}.png" }
    $bmp.Save((Join-Path $OutDir $name), [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}
Write-Ico -Path (Join-Path $OutDir "icon.ico") -Sizes @(16, 32, 48, 64, 128, 256)
Write-Host "Generated sCosmos icons in $OutDir"
