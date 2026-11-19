$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Speech
  $info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq 'zh-CN' } | Select-Object -First 1
  if (!$info) { exit 2 }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $audio = New-Object IO.MemoryStream
  [Console]::OpenStandardInput().CopyTo($audio)
  $audio.Position = 0
  $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,16,1)
  $engine.SetInputToAudioStream($audio,$format)
  [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
  while ($result = $engine.Recognize()) {
    [Console]::Write($result.Text)
    if ($audio.Position -ge $audio.Length -and $engine.AudioState -eq 'Stopped') { break }
  }
} catch { exit 1 } finally {
  if ($engine) { $engine.Dispose() }
  if ($audio) { $audio.Dispose() }
}
