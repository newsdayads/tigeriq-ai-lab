param([switch]$MeasureFps)

$ErrorActionPreference = 'Stop'
$adb = 'D:\TigerIQ\Tools\ApkStart\v0.6.4\runtime\platform-tools\adb.exe'
$scrcpy = 'D:\TigerIQ\Tools\scrcpy\scrcpy.exe'
$serial = 'emulator-5562'
$listener = Get-NetTCPConnection -State Listen -LocalPort 5055 -ErrorAction SilentlyContinue
if (@($listener).Count -ne 1 -or $listener.LocalAddress -ne '127.0.0.1') {
    throw 'ApkStart ADB 5055 must already be listening on IPv4 loopback.'
}

$env:ADB = $adb
$env:ADB_SERVER_SOCKET = 'tcp:127.0.0.1:5055'
$env:ANDROID_ADB_SERVER_PORT = '5055'
$env:ADB_USB = '0'
$env:ADB_EMU = '0'
$env:ADB_MDNS = '0'
$devices = @(& $adb -H 127.0.0.1 -P 5055 devices -l | Where-Object {
    $_.Trim() -and $_ -notmatch '^List of devices attached'
})
if ($LASTEXITCODE -ne 0 -or $devices.Count -ne 1 -or $devices[0] -notmatch '^emulator-5562\s+device(?:\s|$)') {
    throw 'Expected only emulator-5562 on ADB 5055.'
}
$qemu = & $adb -H 127.0.0.1 -P 5055 -s $serial shell getprop ro.kernel.qemu
if ($LASTEXITCODE -ne 0 -or ($qemu -join '').Trim() -ne '1') {
    throw 'The ApkStart target did not identify itself as an emulator.'
}

$options = @('--serial', $serial, '--max-fps=60', '--video-buffer=0',
    '--video-bit-rate=12M', '--no-downsize-on-error', '--no-audio', '--no-clipboard-autosync')
if ($MeasureFps) { $options += '--print-fps' }
& $scrcpy @options
exit $LASTEXITCODE
