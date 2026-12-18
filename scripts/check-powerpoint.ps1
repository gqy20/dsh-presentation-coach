param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
$office = New-Object -ComObject PowerPoint.Application
$failures = 0
# Optional per-file expectations: [{"effect":"fade","code":3849,"animations":0}, ...] by slide order.
$expectPath = Join-Path $Directory 'expectations.json'
$expect = if (Test-Path -LiteralPath $expectPath) { Get-Content -Raw -LiteralPath $expectPath | ConvertFrom-Json } else { $null }
foreach ($file in Get-ChildItem -LiteralPath $Directory -Filter '*.pptx' -File) {
  $dest = Join-Path $Directory $file.BaseName
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  $doc = $office.Presentations.Open($file.FullName,-1,0,0)
  try {
    $issues = @()
    $property = if ($expect) { $expect.PSObject.Properties[$file.BaseName] } else { $null }
    $wanted = if ($property) { @($property.Value) } else { @() }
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
      # PowerPoint itself must recognize the transition and animation we wrote into the XML.
      if ($slide.SlideIndex -le $wanted.Count) {
        $row = $wanted[$slide.SlideIndex-1]
        $effect = [int]$slide.SlideShowTransition.EntryEffect
        $count = [int]$slide.TimeLine.MainSequence.Count
        if ($effect -ne [int]$row.code) { $issues += [ordered]@{page=$slide.SlideIndex;transition=$row.effect;expected=[int]$row.code;actual=$effect} }
        if ($count -ne [int]$row.animations) { $issues += [ordered]@{page=$slide.SlideIndex;animationCount=$row.effect;expected=[int]$row.animations;actual=$count} }
      }
    }
    $failures += $issues.Count
    Write-Output "$($file.BaseName) slides=$($doc.Slides.Count) issues=$($issues.Count)"
    ConvertTo-Json -InputObject $issues | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dest 'overflow.json')
  } finally { $doc.Close() }
}
if ($failures) {throw "$failures text overflow, transition or animation mismatches. See overflow.json."}
