# Local Windows 10/11 OCR. Only sees raster derivatives in the private cwd.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Wait-LocalRecognition($Operation, [Type]$ResultType) {
    $task = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    $task.GetAwaiter().GetResult()
}

$lang = [Windows.Globalization.Language]::new('zh-Hans-CN')
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
if ($null -eq $engine) { throw 'Local zh-Hans OCR language pack unavailable' }
$encoding = [Text.UTF8Encoding]::new($false)
foreach ($image in Get-ChildItem -File -Filter 'page-*.png' | Sort-Object Name) {
    $file = Wait-LocalRecognition ([Windows.Storage.StorageFile]::GetFileFromPathAsync($image.FullName)) ([Windows.Storage.StorageFile])
    $stream = Wait-LocalRecognition ($file.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $bitmap = $null
    try {
        $decoder = Wait-LocalRecognition ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Wait-LocalRecognition ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Wait-LocalRecognition ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $lines = foreach ($line in $result.Lines) {
            $words = foreach ($word in $line.Words) {
                $r = $word.BoundingRect
                @{text=$word.Text; box=@($r.X, $r.Y, $r.Width, $r.Height)}
            }
            @{words=@($words); text=$line.Text}
        }
        $json = ConvertTo-Json -InputObject @{lines=@($lines); lang=$engine.RecognizerLanguage.LanguageTag} -Depth 7 -Compress
        [IO.File]::WriteAllText([IO.Path]::ChangeExtension($image.FullName, 'json'), $json, $encoding)
    }
    finally {
        if ($null -ne $bitmap) { $bitmap.Dispose() }
        $stream.Dispose()
    }
}
