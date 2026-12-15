param([Parameter(Mandatory=$true)][string]$Source, [Parameter(Mandatory=$true)][string]$Destination, [switch]$PdfOnly)
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$presentation = $null
try {
    $security = $app.AutomationSecurity
    try {
        $app.AutomationSecurity = 3
        $presentation = $app.Presentations.Open($Source, -1, 0, 0)
    } finally { $app.AutomationSecurity = $security }
    $range = $presentation.PrintOptions.Ranges.Add(1, $presentation.Slides.Count)
    $presentation.ExportAsFixedFormat((Join-Path $Destination 'slides.pdf'), 2, 1, 0, 1, 1, -1, $range, 4)
    if ($PdfOnly) { return }
    $notes = foreach ($slide in $presentation.Slides) {
        $paragraphs = foreach ($shape in $slide.NotesPage.Shapes) {
            if ($shape.Type -eq 14 -and $shape.PlaceholderFormat.Type -eq 2 -and $shape.HasTextFrame) {
                $shape.TextFrame.TextRange.Text.Trim()
            }
        }
        ($paragraphs -join "`n") -replace '[\r\v]', "`n"
    }
    [IO.File]::WriteAllText((Join-Path $Destination 'notes.json'), (ConvertTo-Json -InputObject @($notes) -Compress), [Text.UTF8Encoding]::new($false))
} finally {
    if ($null -ne $presentation) { $presentation.Close() }
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
