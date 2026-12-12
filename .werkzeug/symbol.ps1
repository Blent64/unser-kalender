# Erzeugt die App-Symbole (PNG) für iPhone und Android: Kalenderblatt mit Herz.
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent

function Rund($g, $brush, $x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure(); $g.FillPath($brush, $p)
}
function Herz($g, $brush, $cx, $cy, $r) {
  $g.FillEllipse($brush, [float]($cx - 2 * $r + 0.08 * $r), [float]($cy - 1.6 * $r), [float](2 * $r), [float](2 * $r))
  $g.FillEllipse($brush, [float]($cx - 0.08 * $r), [float]($cy - 1.6 * $r), [float](2 * $r), [float](2 * $r))
  $pts = @(
    (New-Object System.Drawing.PointF ([float]($cx - 1.86 * $r)), ([float]($cy - 0.3 * $r))),
    (New-Object System.Drawing.PointF ([float]($cx + 1.86 * $r)), ([float]($cy - 0.3 * $r))),
    (New-Object System.Drawing.PointF ([float]$cx), ([float]($cy + 1.75 * $r)))
  )
  $g.FillPolygon($brush, $pts)
}

foreach ($groesse in 180, 512) {
  $bmp = New-Object System.Drawing.Bitmap $groesse, $groesse
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::White)
  $s = $groesse / 180
  $rot = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 59, 48))
  $grau = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(229, 229, 234))
  $dunkel = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200, 40, 32))

  # rotes Band oben mit zwei Ringen
  $g.FillRectangle($rot, 0, 0, $groesse, [int](50 * $s))
  foreach ($x in 55, 113) {
    Rund $g $dunkel ([float]($x * $s)) ([float](30 * $s)) ([float](12 * $s)) ([float](12 * $s)) ([float](6 * $s))
    Rund $g ([System.Drawing.Brushes]::White) ([float](($x + 3) * $s)) ([float](10 * $s)) ([float](6 * $s)) ([float](28 * $s)) ([float](3 * $s))
  }

  # Kästchen wie ein Monat (4 Spalten x 3 Reihen), eines davon ist ein Herz
  $spalten = 4; $reihen = 3; $k = 28; $abst = 10
  $x0 = (180 - ($spalten * $k + ($spalten - 1) * $abst)) / 2
  $y0 = 66
  for ($r = 0; $r -lt $reihen; $r++) {
    for ($c = 0; $c -lt $spalten; $c++) {
      $x = $x0 + $c * ($k + $abst); $y = $y0 + $r * ($k + $abst)
      if ($r -eq 1 -and $c -eq 2) {
        Herz $g $rot (($x + $k / 2) * $s) (($y + $k / 2 + 1) * $s) (8.5 * $s)
      } else {
        Rund $g $grau ([float]($x * $s)) ([float]($y * $s)) ([float]($k * $s)) ([float]($k * $s)) ([float](6 * $s))
      }
    }
  }
  $bmp.Save((Join-Path $root "symbol-$groesse.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
"ok"
