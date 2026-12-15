# W2 CRM desktop wallpaper
# Fetches the latest summary from the CRM and draws it as the desktop wallpaper.
# Installed by setup.bat into %LOCALAPPDATA%\W2CRM and run at login and every 5 minutes.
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

# Keep the wallpaper fresh every 5 minutes with a small hidden loop that starts at sign-in.
# (No Task Scheduler: many office PCs block it.) The loop stops if this script is removed.
try {
    $ps1 = Join-Path $Dir 'wallpaper.ps1'
    $loop = Join-Path $Dir 'loop.vbs'
    $loopText = @"
' W2 CRM wallpaper: redraw every 5 minutes. Started at sign-in from the Startup folder.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
Set wmi = GetObject("winmgmts:\\.\root\cimv2")
Set mine = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name='wscript.exe' AND CommandLine LIKE '%W2CRM%loop.vbs%'")
If mine.Count > 1 Then WScript.Quit
Do
  If Not fso.FileExists("$ps1") Then WScript.Quit
  sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$ps1""", 0, True
  WScript.Sleep 300000
Loop
"@
    if (-not (Test-Path $loop) -or (Get-Content $loop -Raw) -ne $loopText) { Set-Content -Path $loop -Value $loopText -NoNewline -Encoding ASCII }
    # sign-in launcher (replaces the old one that only ran once)
    $startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'W2 CRM Wallpaper.vbs'
    $launch = 'CreateObject("WScript.Shell").Run "wscript.exe ""' + $loop + '""", 0, False'
    if (-not (Test-Path $startup) -or (Get-Content $startup -Raw).Trim() -ne $launch) { Set-Content -Path $startup -Value $launch -Encoding ASCII }
    # start the loop now if it isn't running yet
    $running = @(Get-CimInstance Win32_Process -Filter "Name='wscript.exe'" | Where-Object { $_.CommandLine -like '*W2CRM*loop.vbs*' })
    if ($running.Count -eq 0) {
        Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + $loop + '"') -WindowStyle Hidden
        Write-Log 'Started the 5-minute refresh.'
    }
} catch {
    Write-Log ('Could not start the 5-minute refresh: ' + $_.Exception.Message)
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
# navy behind the desktop icons, light grey behind the dashboard (same look as the CRM)
$g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(15, 23, 42))), $bgRect)

$k = [Math]::Min($W / 1920.0, $H / 1080.0)
$g.TranslateTransform([single]($W - 1920 * $k), [single](($H - 1080 * $k) / 2))
$g.ScaleTransform([single]$k, [single]$k)

function C([int]$r, [int]$gg, [int]$b, [int]$a = 255) { [System.Drawing.Color]::FromArgb($a, $r, $gg, $b) }
function Brush($c) { New-Object System.Drawing.SolidBrush $c }
function Font([float]$size, [string]$style = 'Regular') { New-Object System.Drawing.Font 'Segoe UI', $size, ([System.Drawing.FontStyle]$style), ([System.Drawing.GraphicsUnit]::Pixel) }
$cBg = C 244 246 249; $cCard = C 255 255 255; $cLine = C 229 231 235; $cSoft = C 243 244 246
$cBlue = C 37 99 235; $cRed = C 220 38 38; $cAmberLine = C 245 158 11; $cAmber = C 180 83 9
$ink = Brush (C 31 41 55); $mute = Brush (C 107 114 128); $white = Brush (C 255 255 255)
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
function Card([float]$x, [float]$y, [float]$w, [float]$h) {
    $path = RoundRect $x $y $w $h 12
    $g.FillPath((Brush $cCard), $path)
    $g.DrawPath((New-Object System.Drawing.Pen $cLine, 1.5), $path)
}
function Bar([float]$x, [float]$y, [float]$w, [float]$h, [double]$frac, $color) {
    $g.FillPath((Brush $cSoft), (RoundRect $x $y $w $h ($h / 2)))
    $fw = [Math]::Max($h, [Math]::Min(1.0, [Math]::Max(0.0, $frac)) * $w)
    if ($frac -gt 0) { $g.FillPath((Brush $color), (RoundRect $x $y $fw $h ($h / 2))) }
}
function ShortDate([string]$iso) {
    if (-not $iso) { return '' }
    try { return ([datetime]::ParseExact($iso.Substring(0, 10), 'yyyy-MM-dd', $null)).ToString('dd MMM yyyy') } catch { return $iso }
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

# ---------- content (right-hand area; the navy strip on the left stays clear for desktop icons) ----------
$g.FillRectangle((Brush $cBg), (New-Object System.Drawing.RectangleF 600, -3000, 4000, 8000))
$X0 = 640; $X1 = 1880; $CW = $X1 - $X0
$t = $d.totals

# header
$g.FillPath((Brush $cBlue), (RoundRect $X0 44 52 52 12))
Text 'W2' ($X0 + 6) 56 42 30 (Font 21 'Bold') $white
Text 'What needs attention' ($X0 + 70) 40 900 44 (Font 34 'Bold') $ink
$when = (Get-Date).ToString('dddd, dd MMM yyyy  h:mm tt')
Text ("W2 Informatics CRM  -  {0} SIDs, {1} LIVE  -  updated {2}" -f $t.sids, $t.live, $when) ($X0 + 72) 84 1100 26 (Font 17) $mute

# attention tiles: new customer calls, then the same four as the CRM Home page
$due30n = $t.due30; if ($null -eq $due30n) { $due30n = @($d.due30).Count }
$od = [int]$t.overdueFollowUps
$nc = [int]$t.newCalls; $oc = [int]$t.openCalls
$tiles = @(
    @([string]$nc, 'New customer calls', $(if ($oc -gt 0) { "$oc open in total" } else { 'From the support portal' }), $(if ($nc -gt 0) { $cRed } else { $cLine }), $(if ($nc -gt 0) { Brush $cRed } else { $ink })),
    @([string]$t.lapsedLive, 'Lapsed, still LIVE', 'Chase the renewal', $(if ([int]$t.lapsedLive -gt 0) { $cRed } else { $cLine }), $(if ([int]$t.lapsedLive -gt 0) { Brush $cRed } else { $ink })),
    @([string]$due30n, 'Due in 30 days', 'AMC or warranty ending', $(if ([int]$due30n -gt 0) { $cAmberLine } else { $cLine }), $(if ([int]$due30n -gt 0) { Brush $cAmber } else { $ink })),
    @([string]$t.due90, 'Due in 90 days', 'Plan these renewals', $cBlue, $ink),
    @([string]$t.openFollowUps, 'Open follow-ups', $(if ($od -gt 0) { "$od overdue" } else { 'Nothing overdue' }), $(if ($od -gt 0) { $cRed } else { $cLine }), $ink)
)
$gap = 18; $tw = ($CW - $gap * 4) / 5; $ty = 132; $th = 132
for ($i = 0; $i -lt 5; $i++) {
    $x = $X0 + $i * ($tw + $gap)
    Card $x $ty $tw $th
    $g.FillPath((Brush $tiles[$i][3]), (RoundRect $x $ty 7 $th 3))
    Text $tiles[$i][0] ($x + 24) ($ty + 10) ($tw - 40) 60 (Font 48 'Bold') $tiles[$i][4]
    Text $tiles[$i][1] ($x + 24) ($ty + 72) ($tw - 40) 26 (Font 18 'Bold') $ink
    Text $tiles[$i][2] ($x + 24) ($ty + 98) ($tw - 40) 24 (Font 14) $mute
}

$y = $ty + $th + 20
$half = ($CW - $gap) / 2
# target and receivables
if ($d.money) {
    $m = $d.money
    $regs = @($m.regions)
    $ch = 150 + [Math]::Max(0, $regs.Count) * 30
    Card $X0 $y $half $ch
    Text 'Target vs achievement  (FY26-27)' ($X0 + 22) ($y + 16) ($half - 40) 26 (Font 18 'Bold') $ink
    Text ("{0}%" -f $m.pct) ($X0 + 22) ($y + 46) 200 48 (Font 40 'Bold') $ink
    Text ("{0}{1} Cr of {0}{2} Cr achieved" -f $Rupee, $m.achievedCr, $m.targetCr) ($X0 + 170) ($y + 62) ($half - 200) 26 (Font 16) $mute
    Bar ($X0 + 22) ($y + 104) ($half - 44) 12 ($m.pct / 100.0) $cBlue
    $ry = $y + 132
    foreach ($r in $regs) {
        Text $r.region ($X0 + 22) $ry 150 24 (Font 15) $ink
        Bar ($X0 + 180) ($ry + 7) ($half - 290) 10 ($r.pct / 100.0) $cBlue
        Text ("{0}%" -f $r.pct) ($X0 + $half - 100) $ry 78 24 (Font 15 'Bold') $ink $right
        $ry += 30
    }
    $x2 = $X0 + $half + $gap
    Card $x2 $y $half $ch
    Text 'Receivables outstanding' ($x2 + 22) ($y + 16) ($half - 40) 26 (Font 18 'Bold') $ink
    Text (Inr $m.receivables) ($x2 + 22) ($y + 46) ($half - 40) 48 (Font 40 'Bold') $ink
    Text 'Install base' ($x2 + 22) ($y + 112) ($half - 40) 24 (Font 15 'Bold') $mute
    $mini = @(@('SIDs', $t.sids), @('LIVE', $t.live), @('AMC', $t.underAmc), @('AMC Renewal', $t.amcRenewal))
    $mw = ($half - 44 - 3 * 12) / 4
    for ($i = 0; $i -lt 4; $i++) {
        $mx = $x2 + 22 + $i * ($mw + 12)
        $g.FillPath((Brush $cSoft), (RoundRect $mx ($y + 142) $mw 76 10))
        Text ([string]$mini[$i][1]) ($mx + 14) ($y + 148) ($mw - 20) 36 (Font 28 'Bold') $ink
        Text $mini[$i][0] ($mx + 14) ($y + 186) ($mw - 20) 24 (Font 14) $mute
    }
    $y += $ch + 20
} else {
    $mini = @(@('SIDs', $t.sids), @('LIVE', $t.live), @('AMC', $t.underAmc), @('AMC Renewal', $t.amcRenewal))
    $mw = ($CW - 3 * $gap) / 4
    for ($i = 0; $i -lt 4; $i++) {
        $mx = $X0 + $i * ($mw + $gap)
        Card $mx $y $mw 80
        Text ([string]$mini[$i][1]) ($mx + 20) ($y + 8) ($mw - 30) 40 (Font 30 'Bold') $ink
        Text $mini[$i][0] ($mx + 20) ($y + 48) ($mw - 30) 24 (Font 15) $mute
    }
    $y += 100
}

# lists
function ListCard([float]$x, [float]$y, [float]$w, [string]$title, $items, [int]$max, [scriptblock]$row, [string]$empty) {
    $items = @(@($items) | Where-Object { $_ } | Select-Object -First $max)
    $h = 58 + [Math]::Max(1, $items.Count) * 36
    Card $x $y $w $h
    Text $title ($x + 22) ($y + 16) ($w - 44) 26 (Font 18 'Bold') $ink
    if ($items.Count -eq 0) { Text $empty ($x + 22) ($y + 54) ($w - 44) 26 (Font 15) $mute; return $h }
    $ry = $y + 52
    foreach ($it in $items) { & $row $it $x $ry $w; $ry += 36 }
    return $h
}
$room = 1060 - $y
$nRows = [Math]::Max(1, [Math]::Min(8, [int](($room - 58) / 36)))
$dueRow = {
    param($it, $x, $ry, $w)
    $c = $mute; if ([int]$it.days -le 7) { $c = Brush $cAmber }
    Text $it.account ($x + 22) $ry ($w - 330) 26 (Font 16 'Bold') $ink
    Text $it.sid ($x + $w - 300) ($ry + 2) 130 24 (Font 14) $mute
    Text (DaysText $it.days) ($x + $w - 150) ($ry + 2) 128 24 (Font 14 'Bold') $c $right
}
$lapRow = {
    param($it, $x, $ry, $w)
    Text $it.account ($x + 22) $ry ($w - 290) 26 (Font 16 'Bold') $ink
    Text $it.sid ($x + $w - 260) ($ry + 2) 130 24 (Font 14) $mute
    Text (DaysText $it.days) ($x + $w - 130) ($ry + 2) 108 24 (Font 14 'Bold') (Brush $cRed) $right
}
$callRow = {
    param($it, $x, $ry, $w)
    # who has taken the call, so nobody else goes; until then its status (Received ...)
    if ($it.engineer) { $txt = 'Taken: ' + $it.engineer; $c = Brush $cBlue } else { $txt = $it.status; $c = Brush $cAmber }
    if ($it.isNew -and -not $it.engineer) { $txt = 'NEW - ' + $txt; $c = Brush $cRed }
    if ($it.urgency -eq 'System down' -and -not $it.engineer) { $c = Brush $cRed }
    Text $it.account ($x + 22) $ry ($w - 380) 26 (Font 16 'Bold') $ink
    Text $it.id ($x + $w - 350) ($ry + 2) 110 24 (Font 14) $mute
    Text $txt ($x + $w - 236) ($ry + 2) 214 24 (Font 14 'Bold') $c $right
}
$fuRow = {
    param($it, $x, $ry, $w)
    $c = $mute; if ($null -ne $it.days -and [int]$it.days -lt 0) { $c = Brush $cRed }
    Text ("{0} - {1}" -f $it.account, $it.type) ($x + 22) $ry ($w - 180) 26 (Font 16 'Bold') $ink
    $dueTxt = ''; if ($it.due) { $dueTxt = 'due ' + (ShortDate $it.due) }
    Text $dueTxt ($x + $w - 170) ($ry + 2) 148 24 (Font 14 'Bold') $c $right
}
# left: customer calls; right: renewals due, then lapsed if there is room
[void](ListCard $X0 $y $half ("Customer calls  ({0} new, {1} open)" -f $nc, $oc) $d.calls $nRows $callRow 'No open customer calls.')
$dueN = [Math]::Max(1, [Math]::Min(5, $nRows - 3))
$hr1 = ListCard ($X0 + $half + $gap) $y $half ("Renewals due in the next 30 days  ({0})" -f $due30n) $d.due30 $dueN $dueRow 'Nothing due in the next 30 days.'
$lapRoom = [int]((1060 - ($y + $hr1 + 16) - 58) / 36)
if ($lapRoom -ge 1) {
    [void](ListCard ($X0 + $half + $gap) ($y + $hr1 + 16) $half ("Lapsed, still LIVE  ({0})" -f $t.lapsedLive) $d.lapsed ([Math]::Min(4, $lapRoom)) $lapRow 'None - every LIVE site is covered.')
}

# ---------- save & apply ----------
# Alternate between two file names so Windows notices the change.
$a = Join-Path $Dir 'wallpaper-a.png'; $b2 = Join-Path $Dir 'wallpaper-b.png'
$cur = (Get-ItemProperty 'HKCU:\Control Panel\Desktop').WallPaper
$out = $a; if ($cur -eq $a) { $out = $b2 }
try {
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    Set-Wallpaper $out
    Write-Log ("Wallpaper updated: {0} SIDs, {1} due in 30 days, {2} new customer calls" -f $t.sids, @($d.due30).Count, $nc)
} catch {
    Write-Log ("Could not set wallpaper: " + $_.Exception.Message)
    exit 2
} finally {
    $g.Dispose(); $bmp.Dispose()
}
exit 0
