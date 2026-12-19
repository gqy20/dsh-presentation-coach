param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
# PowerPoint can expand rows before reporting cell bounds. Compare to the authored height.
function Get-TableRowHeights($filePath,$page,$ordinal) {
  $archive = [IO.Compression.ZipFile]::OpenRead($filePath)
  try {
    $part = $archive.GetEntry("ppt/slides/slide$page.xml")
    $stream = $part.Open()
    try {
      $xml = New-Object System.Xml.XmlDocument
      $xml.XmlResolver = $null
      $xml.Load($stream)
    } finally { $stream.Dispose() }
    $frame = $xml.SelectSingleNode("(//*[local-name()='graphicFrame'][.//*[local-name()='tbl']])[$ordinal]")
    if (!$frame) {throw "Missing table $ordinal on slide $page"}
    foreach ($row in $frame.SelectNodes(".//*[local-name()='tbl']/*[local-name()='tr']")) {
      [double]$row.GetAttribute('h') / 12700
    }
  } finally { $archive.Dispose() }
}
$office = New-Object -ComObject PowerPoint.Application
$failures = 0
# Optional per-file expectations: [{"effect":"fade","code":3849,"animations":0}, ...] by slide order.
$expectPath = Join-Path $Directory 'expectations.json'
$expect = if (Test-Path -LiteralPath $expectPath) { Get-Content -Raw -LiteralPath $expectPath | ConvertFrom-Json } else { $null }
$files = @(Get-ChildItem -LiteralPath $Directory -Filter '*.pptx' -File)
if (!$files.Count) {throw 'No PPTX files to check'}
foreach ($file in $files) {
  $dest = Join-Path $Directory $file.BaseName
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  $doc = $office.Presentations.Open($file.FullName,-1,0,0)
  try {
    $issues = @()
    $property = if ($expect) { $expect.PSObject.Properties[$file.BaseName] } else { $null }
    $wanted = if ($property) { @($property.Value) } else { @() }
    foreach ($slide in $doc.Slides) {
      $slide.Export((Join-Path $dest "$($slide.SlideIndex).png"),'PNG',1280,720)
      $ordinal = 0
      foreach ($shape in $slide.Shapes) {
        if ($shape.HasTable -eq -1) {
          $table = $shape.Table
          $ordinal++
          $heights = @(Get-TableRowHeights $file.FullName $slide.SlideIndex $ordinal)
          if ($heights.Count -ne $table.Rows.Count) {throw "Unexpected table row count"}
          if ($shape.Top + $shape.Height -gt $doc.PageSetup.SlideHeight + 2) {
            $issues += [ordered]@{page=$slide.SlideIndex;shape=$shape.Name;id=$shape.Id;tableBelowSlidePt=[Math]::Round($shape.Top+$shape.Height-$doc.PageSetup.SlideHeight,2)}
          }
          for ($r=1; $r -le $table.Rows.Count; $r++) {
            for ($c=1; $c -le $table.Columns.Count; $c++) {
              $cell = $table.Cell($r,$c).Shape
              $frame = $cell.TextFrame2
              if (!$frame.HasText) {continue}
              $dx = [Math]::Round($frame.TextRange.BoundWidth + $frame.MarginLeft + $frame.MarginRight - $cell.Width,2)
              $dy = [Math]::Round($frame.TextRange.BoundHeight + $frame.MarginTop + $frame.MarginBottom - [Math]::Min([double]$cell.Height,$heights[$r-1]),2)
              if ($dx -gt 2 -or $dy -gt 2) {
                $issues += [ordered]@{page=$slide.SlideIndex;shape=$shape.Name;id=$shape.Id;row=$r;column=$c;extraWidthPt=[Math]::Max(0.0,$dx);extraHeightPt=[Math]::Max(0.0,$dy)}
              }
            }
          }
          continue
        }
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
