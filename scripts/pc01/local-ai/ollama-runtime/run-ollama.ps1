$ErrorActionPreference = 'Stop'
function Test-OllamaEndpoint([string]$Url) {
  try { return (Invoke-WebRequest -UseBasicParsing $Url -TimeoutSec 2).StatusCode -eq 200 } catch { return $false }
}
function Start-NV10 { Start-Process powershell.exe -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "D:\TigerIQ\Runtime\ollama-runtime\run-ollama-nv10.ps1"' -WindowStyle Hidden }
function Start-NV09 {
  try {
    Start-ScheduledTask -TaskName 'TigerIQ NV09 Interactive GPU' -ErrorAction Stop
    for ($j=0;$j -lt 7;$j++) {
      Start-Sleep -Seconds 2
      if (Test-OllamaEndpoint 'http://127.0.0.1:11435/api/version') { return }
    }
    if ((Get-ScheduledTask -TaskName 'TigerIQ NV09 Interactive GPU').State -eq 'Running') { return }
  } catch {}
  Start-Process powershell.exe -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "D:\TigerIQ\Runtime\ollama-runtime\run-ollama-nv09.ps1"' -WindowStyle Hidden
}
function Try-PromoteNV09 {
  try {
    $logged=(Get-CimInstance Win32_ComputerSystem).UserName
    $task=Get-ScheduledTask -TaskName 'TigerIQ NV09 Interactive GPU'
    if (-not $logged -or ($logged.Split('\')[-1] -ne $task.Principal.UserId.Split('\')[-1])) { return }
    $listener=Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue | Select -First 1
    if (-not $listener) { return }
    $proc=Get-Process -Id $listener.OwningProcess -ErrorAction Stop
    if ($proc.ProcessName -ne 'ollama' -or $proc.SessionId -ne 0) { return }
    if ((Invoke-RestMethod 'http://127.0.0.1:11435/api/ps' -TimeoutSec 3).models) { return }
    if (Get-Process sd-cli,llama-server -ErrorAction SilentlyContinue) { return }
    if ((Get-ScheduledTask -TaskName 'TSMedia-ShortsHourly-Pilot' -ErrorAction SilentlyContinue).State -eq 'Running') { return }
    $lock=[IO.File]::Open('D:\TigerIQ\Runtime\local-ai\gpu.lock',[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::ReadWrite)
    try {
      $lock.Lock(0,1)
      if ((Invoke-RestMethod 'http://127.0.0.1:11435/api/ps' -TimeoutSec 3).models) { return }
      if (Get-Process sd-cli,llama-server -ErrorAction SilentlyContinue) { return }
      Stop-Process -Id $proc.Id -ErrorAction Stop
      Start-NV09
    } finally {
      try { $lock.Unlock(0,1) } catch {}
      $lock.Dispose()
    }
  } catch {}
}
for ($i=0; $i -lt 8640; $i++) {
  if (($i % 10) -eq 0) { Try-PromoteNV09 }
  if (-not (Test-OllamaEndpoint 'http://127.0.0.1:11434/api/version')) { Start-NV10; Start-Sleep -Seconds 3 }
  if (-not (Test-OllamaEndpoint 'http://127.0.0.1:11435/api/version')) { Start-NV09; Start-Sleep -Seconds 3 }
  Start-Sleep -Seconds 30
}
exit 1




