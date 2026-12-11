param(
  [Parameter(Mandatory = $true)][string]$Deck,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [int]$Width = 1600
)

$ErrorActionPreference = 'Stop'
$resultPath = Join-Path (Split-Path -Parent $OutDir) 'result.json'

function Write-Result {
  param([hashtable]$Value)
  # Windows PowerShell 5.1 `Set-Content -Encoding UTF8` adds a BOM; write plain
  # UTF-8 instead so the Host can parse the file without a special case.
  $json = $Value | ConvertTo-Json -Compress
  [System.IO.File]::WriteAllText($resultPath, $json, (New-Object System.Text.UTF8Encoding($false)))
}

$app = $null
$presentation = $null
$wasRunning = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue).Count -gt 0

try {
  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

  # CoCreateInstance attaches to a running instance when PowerPoint owns the
  # single running one; $wasRunning decides whether this script may quit it.
  $app = New-Object -ComObject PowerPoint.Application

  # ReadOnly, Untitled=false, WithWindow=false: a private read-only copy with no
  # window, so the user's editing session is never touched and no speaker window
  # opens.
  $presentation = $app.Presentations.Open($Deck, $true, $false, $false)

  $slideWidth = [double]$presentation.PageSetup.SlideWidth
  $slideHeight = [double]$presentation.PageSetup.SlideHeight
  $pixelHeight = [int][Math]::Round($Width * ($slideHeight / $slideWidth))

  $count = [int]$presentation.Slides.Count
  for ($i = 1; $i -le $count; $i++) {
    $target = Join-Path $OutDir ("slide-{0}.png" -f $i)
    $presentation.Slides.Item($i).Export($target, 'PNG', $Width, $pixelHeight)
  }

  $presentation.Close()
  $presentation = $null
  if (-not $wasRunning -and $null -ne $app) {
    $app.Quit()
  }
  $app = $null

  Write-Result @{ ok = $true; slideCount = $count; width = $Width; height = $pixelHeight }
}
catch {
  if ($null -ne $presentation) {
    try { $presentation.Close() } catch { }
  }
  # Never quit an instance the user already had running.
  if (-not $wasRunning -and $null -ne $app) {
    try { $app.Quit() } catch { }
  }
  Write-Result @{ ok = $false; error = $_.Exception.Message }
  exit 0
}
