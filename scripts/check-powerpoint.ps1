param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
$office = New-Object -ComObject PowerPoint.Application
$failures = 0
foreach ($file in Get-ChildItem -LiteralPath $Directory -Filter '*.pptx' -File) {
  $dest = Join-Path $Directory $file.BaseName
  New-Item -ItemType Directory -Path $dest | Out-Null
  $doc = $office.Presentations.Open($file.FullName,-1,0,0)
  try {
    $issues = @()
    foreach ($slide in $doc.Slides) {
      $slide.Export((Join-Path $dest "$($slide.SlideIndex).png"),'PNG',1280,720)
      foreach ($shape in $slide.Shapes) {
        if (!$shape.HasTextFrame -or !$shape.TextFrame.HasText) {continue}
        $range = $shape.TextFrame2.TextRange
        $dx = [Math]::Round($range.BoundWidth - $shape.Width,2)
        $dy = [Math]::Round($range.BoundHeight - $shape.Height,2)
        if ($dx -gt 2 -or $dy -gt 2) {
          $issues += [ordered]@{page=$slide.SlideIndex;shape=$shape.Name;id=$shape.Id;extraWidthPt=[Math]::Max(0.0,$dx);extraHeightPt=[Math]::Max(0.0,$dy)}
        }
      }
    }
    $failures += $issues.Count
    Write-Output "$($file.BaseName) slides=$($doc.Slides.Count) overflow=$($issues.Count)"
    ConvertTo-Json -InputObject $issues | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dest 'overflow.json')
  } finally { $doc.Close() }
}
if ($failures) {throw "$failures overflowing text shapes. See overflow.json."}
