# W2 CRM desktop wallpaper
# Fetches the latest summary from the CRM and draws it as the desktop wallpaper.
# Installed by setup.bat into %LOCALAPPDATA%\W2CRM and run at login and every hour.
# Works with Windows PowerShell 5.1 (built into Windows 10/11).
param([switch]$Restore)

$ErrorActionPreference = 'Stop'
$Dir = Join-Path $env:LOCALAPPDATA 'W2CRM'
$Log = Join-Path $Dir 'log.txt'
function Write-Log([string]$m) {
    try { Add-Content -Path $Log -Value ("{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) } catch { }
}

Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public static class W2Wall {
    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);
}
"@ -ErrorAction SilentlyContinue

function Set-Wallpaper([string]$path) {
    $key = 'HKCU:\Control Panel\Desktop'
    Set-ItemProperty -Path $key -Name WallpaperStyle -Value '10'   # Fill
    Set-ItemProperty -Path $key -Name TileWallpaper -Value '0'
    [void][W2Wall]::SystemParametersInfo(20, 0, $path, 3)          # SPI_SETDESKWALLPAPER, update + broadcast
}

$OrigFile = Join-Path $Dir 'original.txt'
if ($Restore) {
    $orig = ''
    if (Test-Path $OrigFile) { $orig = (Get-Content $OrigFile -Raw).Trim() }
    Set-Wallpaper $orig
    exit 0
}

# Remember the person's own wallpaper once, so remove.bat can put it back.
if (-not (Test-Path $OrigFile)) {
    try {
        $cur = (Get-ItemProperty 'HKCU:\Control Panel\Desktop').WallPaper
        if ($cur -notlike '*W2CRM*') { Set-Content -Path $OrigFile -Value $cur }
    } catch { }
}

# ---------- fetch ----------
try {
    $cfg = Get-Content (Join-Path $Dir 'config.json') -Raw | ConvertFrom-Json
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $url = $cfg.url.TrimEnd('/') + '/api/wallpaper?key=' + [uri]::EscapeDataString($cfg.key)
    $d = Invoke-RestMethod -Uri $url -TimeoutSec 30 -UseBasicParsing
    if (-not $d.totals) { throw 'Unexpected reply from the CRM.' }
} catch {
    Write-Log ("Could not fetch CRM data: " + $_.Exception.Message)
    exit 1
}

# ---------- size ----------
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
$W = 0; $H = 0
try {
    $vc = Get-CimInstance Win32_VideoController | Where-Object { $_.CurrentHorizontalResolution } | Select-Object -First 1
    if ($vc) { $W = [int]$vc.CurrentHorizontalResolution; $H = [int]$vc.CurrentVerticalResolution }
} catch { }
if ($W -lt 800 -or $H -lt 600) {
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $W = $b.Width; $H = $b.Height
}

# ---------- drawing helpers (design is 1920x1080, scaled to the screen) ----------
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'ClearTypeGridFit'
$g.InterpolationMode = 'HighQualityBicubic'

$bgRect = New-Object System.Drawing.Rectangle 0, 0, $W, $H
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $bgRect, ([System.Drawing.Color]::FromArgb(4, 20, 13)), ([System.Drawing.Color]::FromArgb(10, 46, 33)), 35.0
$g.FillRectangle($bg, $bgRect)

$k = [Math]::Min($W / 1920.0, $H / 1080.0)
$g.TranslateTransform([single]($W - 1920 * $k), [single](($H - 1080 * $k) / 2))
$g.ScaleTransform([single]$k, [single]$k)

function C([int]$r, [int]$gg, [int]$b, [int]$a = 255) { [System.Drawing.Color]::FromArgb($a, $r, $gg, $b) }
function Brush($c) { New-Object System.Drawing.SolidBrush $c }
function Font([float]$size, [string]$style = 'Regular') { New-Object System.Drawing.Font 'Segoe UI', $size, ([System.Drawing.FontStyle]$style), ([System.Drawing.GraphicsUnit]::Pixel) }
$white = Brush (C 236 246 241); $mute = Brush (C 147 168 159); $em = C 0 168 107
$pink = C 255 179 198; $amber = C 251 191 36
$fmt = New-Object System.Drawing.StringFormat
$fmt.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
$fmt.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap
$right = New-Object System.Drawing.StringFormat
$right.Alignment = 'Far'; $right.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap

function Text([string]$s, [float]$x, [float]$y, [float]$w, [float]$h, $font, $brush, $sf = $fmt) {
    $g.DrawString($s, $font, $brush, (New-Object System.Drawing.RectangleF $x, $y, $w, $h), $sf)
}
function RoundRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddArc($x, $y, 2 * $r, 2 * $r, 180, 90); $p.AddArc($x + $w - 2 * $r, $y, 2 * $r, 2 * $r, 270, 90)
    $p.AddArc($x + $w - 2 * $r, $y + $h - 2 * $r, 2 * $r, 2 * $r, 0, 90); $p.AddArc($x, $y + $h - 2 * $r, 2 * $r, 2 * $r, 90, 90)
    $p.CloseFigure(); return $p
}
function Panel([float]$x, [float]$y, [float]$w, [float]$h, $fill) {
    $g.FillPath((Brush $fill), (RoundRect $x $y $w $h 14))
}
function ShortDate([string]$iso) {
    if (-not $iso) { return '' }
    try { return ([datetime]::ParseExact($iso.Substring(0, 10), 'yyyy-MM-dd', $null)).ToString('dd MMM') } catch { return $iso }
}
function DaysText($n) {
    if ($null -eq $n) { return '' }
    $n = [int]$n
    if ($n -lt 0) { return ("{0}d ago" -f (-$n)) } elseif ($n -eq 0) { return 'today' } else { return ("in {0}d" -f $n) }
}
$Rupee = [string][char]0x20B9
function Inr([double]$v) {
    if ($v -ge 10000000) { return ('{0}{1:N2} Cr' -f $Rupee, ($v / 10000000)) }
    if ($v -ge 100000) { return ('{0}{1:N1} L' -f $Rupee, ($v / 100000)) }
    return ('{0}{1:N0}' -f $Rupee, $v)
}

# ---------- content (right-hand area; the left stays clear for desktop icons) ----------
$X0 = 640; $X1 = 1860; $CW = $X1 - $X0
$t = $d.totals

# header
$g.FillPath((Brush $em), (RoundRect $X0 60 54 54 12))
Text 'W2' ($X0 + 6) 72 44 32 (Font 22 'Bold') (Brush (C 255 255 255))
Text 'W2 Informatics CRM' ($X0 + 72) 58 900 46 (Font 36 'Bold') $white
$when = (Get-Date).ToString('dddd, dd MMM yyyy  h:mm tt')
Text ("Install base & renewals  -  updated $when") ($X0 + 74) 100 1000 26 (Font 17) $mute

# KPI tiles
$tiles = @(
    @('SIDs', $t.sids, 'em'), @('LIVE', $t.live, ''), @('Under AMC', $t.underAmc, ''),
    @('Due in 90 days', $t.due90, ''), @('Lapsed (LIVE)', $t.lapsedLive, 'pink'),
    @('Open follow-ups', $t.openFollowUps, '')
)
$gap = 14; $tw = ($CW - $gap * 5) / 6; $ty = 150
for ($i = 0; $i -lt $tiles.Count; $i++) {
    $x = $X0 + $i * ($tw + $gap); $kind = $tiles[$i][2]
    $fill = C 255 255 255 18; $num = $white; $lab = $mute
    if ($kind -eq 'em') { $fill = $em; $lab = Brush (C 230 255 244) }
    if ($kind -eq 'pink') { $fill = C 58 29 38; $num = Brush $pink; $lab = Brush $pink }
    Panel $x $ty $tw 128 $fill
    Text ([string]$tiles[$i][1]) ($x + 18) ($ty + 14) ($tw - 30) 60 (Font 48 'Bold') $num
    Text $tiles[$i][0] ($x + 18) ($ty + 84) ($tw - 26) 26 (Font 16) $lab
}
if ([int]$t.overdueFollowUps -gt 0) {
    $x = $X0 + 5 * ($tw + $gap)
    Text ("{0} overdue" -f $t.overdueFollowUps) ($x + 18) ($ty + 104) ($tw - 26) 22 (Font 14 'Bold') (Brush $amber)
}

$y = 300
if ($d.money) {
    $m = $d.money
    Text ("FY26-27 target  -  {0}% achieved  ({3}{1} of {2} Cr)" -f $m.pct, $m.achievedCr, $m.targetCr, $Rupee) $X0 $y 900 28 (Font 19 'Bold') $white
    Text ("Receivables outstanding: " + (Inr $m.receivables)) ($X0 + 900) $y ($CW - 900) 28 (Font 19 'Bold') $white $right
    Panel $X0 ($y + 34) $CW 14 (C 255 255 255 25)
    $pw = [Math]::Max(14, [Math]::Min(1.0, $m.pct / 100.0) * $CW)
    Panel $X0 ($y + 34) $pw 14 $em
    $y += 74
}

# lists
function ListPanel([float]$x, [float]$y, [float]$w, [string]$title, $items, [int]$max, [scriptblock]$row, [string]$empty) {
    $items = @(@($items) | Where-Object { $_ } | Select-Object -First $max)
    $h = 58 + [Math]::Max(1, $items.Count) * 40
    Panel $x $y $w $h (C 255 255 255 14)
    Text $title ($x + 20) ($y + 14) ($w - 40) 30 (Font 20 'Bold') $white
    if ($items.Count -eq 0) { Text $empty ($x + 20) ($y + 56) ($w - 40) 28 (Font 17) $mute; return $h }
    $ry = $y + 54
    foreach ($it in $items) { & $row $it $x $ry $w; $ry += 40 }
    return $h
}
$colW = ($CW - 20) / 2
$dueRow = {
    param($it, $x, $ry, $w)
    $n = [int]$it.days; $c = $white; if ($n -le 7) { $c = Brush $amber }
    Text $it.account ($x + 20) $ry ($w - 330) 30 (Font 17 'Bold') $white
    Text $it.sid ($x + $w - 310) ($ry + 2) 130 28 (Font 15) $mute
    Text (ShortDate $it.date) ($x + $w - 175) ($ry + 2) 80 28 (Font 15) $white
    Text (DaysText $it.days) ($x + $w - 95) ($ry + 2) 78 28 (Font 15 'Bold') $c $right
}
$lapRow = {
    param($it, $x, $ry, $w)
    Text $it.account ($x + 20) $ry ($w - 290) 30 (Font 17 'Bold') $white
    Text $it.sid ($x + $w - 270) ($ry + 2) 130 28 (Font 15) $mute
    Text (DaysText $it.days) ($x + $w - 130) ($ry + 2) 112 28 (Font 15 'Bold') (Brush $pink) $right
}
$fuRow = {
    param($it, $x, $ry, $w)
    $c = $mute; if ($null -ne $it.days -and [int]$it.days -lt 0) { $c = Brush $pink }
    Text ("{0} - {1}" -f $it.account, $it.type) ($x + 20) $ry ($w - 170) 30 (Font 17 'Bold') $white
    $dueTxt = ''; if ($it.due) { $dueTxt = 'due ' + (ShortDate $it.due) }
    Text $dueTxt ($x + $w - 150) ($ry + 2) 132 28 (Font 15 'Bold') $c $right
}
$hl = ListPanel $X0 $y $colW ("Renewals due in the next 30 days  ({0})" -f @($d.due30).Count) $d.due30 8 $dueRow 'Nothing due in the next 30 days.'
$hr1 = ListPanel ($X0 + $colW + 20) $y $colW 'Lapsed contracts, site still LIVE' $d.lapsed 5 $lapRow 'None - every LIVE site is covered.'
$hr2 = ListPanel ($X0 + $colW + 20) ($y + $hr1 + 16) $colW 'Open follow-ups' $d.followUps 4 $fuRow 'No open follow-ups.'
$y = $y + [Math]::Max($hl, $hr1 + 16 + $hr2) + 20

# region table
$regs = @($d.regions)
if ($regs.Count -gt 0 -and $y -lt 960) {
    $rh = 34; $th = 50 + $regs.Count * $rh
    if ($y + $th -gt 1050) { $regs = @($regs | Select-Object -First ([Math]::Max(1, [int]((1050 - $y - 50) / $rh)))); $th = 50 + $regs.Count * $rh }
    Panel $X0 $y $CW $th (C 255 255 255 10)
    $cols = @(@('Region', 20, 300), @('SIDs', 360, 140), @('LIVE', 520, 140), @('Due in 90 days', 700, 200), @('Lapsed (LIVE)', 940, 200))
    foreach ($c in $cols) { Text $c[0] ($X0 + $c[1]) ($y + 12) $c[2] 26 (Font 15 'Bold') $mute }
    $ry = $y + 44
    foreach ($r in $regs) {
        Text $r.region ($X0 + 20) $ry 300 28 (Font 16 'Bold') $white
        Text ([string]$r.sids) ($X0 + 360) $ry 140 28 (Font 16) $white
        Text ([string]$r.live) ($X0 + 520) $ry 140 28 (Font 16) $white
        Text ([string]$r.due90) ($X0 + 700) $ry 200 28 (Font 16) $white
        $lb = $white; if ([int]$r.lapsed -gt 0) { $lb = Brush $pink }
        Text ([string]$r.lapsed) ($X0 + 940) $ry 200 28 (Font 16) $lb
        $ry += $rh
    }
}

# ---------- save & apply ----------
# Alternate between two file names so Windows notices the change.
$a = Join-Path $Dir 'wallpaper-a.png'; $b2 = Join-Path $Dir 'wallpaper-b.png'
$cur = (Get-ItemProperty 'HKCU:\Control Panel\Desktop').WallPaper
$out = $a; if ($cur -eq $a) { $out = $b2 }
try {
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    Set-Wallpaper $out
    Write-Log ("Wallpaper updated: {0} SIDs, {1} due in 30 days" -f $t.sids, @($d.due30).Count)
} catch {
    Write-Log ("Could not set wallpaper: " + $_.Exception.Message)
    exit 2
} finally {
    $g.Dispose(); $bmp.Dispose()
}
exit 0
