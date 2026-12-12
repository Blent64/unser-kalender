# Neue Version veröffentlichen: Versionsnummer setzen, committen, pushen.
# Aufruf: powershell -File .werkzeug\veroeffentlichen.ps1 -Nachricht "Was sich geändert hat"
param([Parameter(Mandatory = $true)][string]$Nachricht)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$git = 'C:\Program Files\Git\cmd\git.exe'
$v = Get-Date -Format 'yyyyMMdd-HHmmss'

$f = Join-Path $root 'index.html'
$html = [IO.File]::ReadAllText($f)
$html = [regex]::Replace($html, 'name="app-version" content="[^"]*"', ('name="app-version" content="' + $v + '"'))
# Nur lokale Dateien (ohne / im Namen) bekommen ?v=..., CDN-Links bleiben unverändert
$html = [regex]::Replace($html, '(src|href)="([\w-]+\.(js|css))(\?v=[^"]*)?"', ('$1="$2?v=' + $v + '"'))
[IO.File]::WriteAllText($f, $html, (New-Object Text.UTF8Encoding $false))

Set-Location $root
& $git add -A
& $git commit -q -m $Nachricht
& $git push -q
"Version $v veroeffentlicht"
