param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
$app=New-Object -ComObject KWPP.Application
$src=$app.Presentations.Open("$Directory\play.pptx",0,0,0)
try {
  $src.Slides.Item(1).NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text='WPS roundtrip'
  $src.SaveAs("$Directory\roundtrip.pptx",24)
} finally { $src.Close() }
$doc=$app.Presentations.Open("$Directory\roundtrip.pptx",-1,0,-1)
$w=$null
try {
  if ($doc.Slides.Count -ne 5 -or $doc.Slides.Item(1).NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text.Trim() -ne 'WPS roundtrip'){throw 'Roundtrip failed'}
  foreach($slide in $doc.Slides){
    $i=$slide.SlideIndex-1
    if ($slide.TimeLine.MainSequence.Count -ne @(9,6,0,0,0)[$i] -or $slide.SlideShowTransition.EntryEffect -ne @(0,3853,3849,2819,257)[$i]){throw "Unexpected effects on slide $($i+1)"}
  }
  $settings=$doc.SlideShowSettings
  $settings.ShowType=1
  $settings.ShowWithAnimation=-1
  $w=$settings.Run()
  Start-Sleep -Seconds 3
  foreach($page in 1,1,1,1,2,2,2,3,4,5){
    if ($w.View.CurrentShowPosition -ne $page){throw "Expected slide $page"}
    if ($page -lt 5){$w.View.Next();Start-Sleep -Milliseconds 3000}
  }
  Write-Output 'WPS edit, save, reopen, effects and click order OK'
} finally {
  if ($w){$w.View.Exit()}
  if ($doc.Name -eq 'roundtrip.pptx'){$doc.Close()}
}
