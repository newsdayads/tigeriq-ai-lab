# Apply the reviewed profile while the research AVD is stopped.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)]
    [string]$BackupDirectory
)

$ErrorActionPreference = 'Stop'
$avdHome = 'D:\TigerIQ\Tools\ApkStart\v0.6.4\qa-avd'
$backupRoot = 'D:\TigerIQ\Backups\ApkStart'
$backup = (Resolve-Path -LiteralPath $BackupDirectory).ProviderPath
if ((Split-Path -Parent $backup) -ne $backupRoot -or
    (Get-Item -LiteralPath $backup).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw "Specify a verified research AVD backup directly beneath $backupRoot."
}

$ports = 5562, 5563, 5586
if (Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -In $ports) {
    throw 'Stop the research emulator before updating its configuration.'
}

$profile = [ordered]@{
    'hw.cpu.ncore' = '8'
    'hw.ramSize' = '12288'
    'hw.gpu.enabled' = 'yes'
    'hw.gpu.mode' = 'host'
    'hw.lcd.width' = '2560'
    'hw.lcd.height' = '1440'
    'hw.lcd.density' = '240'
}
$avdDirectory = Join-Path $avdHome 'apkstart_clean.avd'
$config = Join-Path $avdDirectory 'config.ini'
$locator = Get-Content -LiteralPath (Join-Path $avdHome 'apkstart_clean.ini') -Raw -Encoding utf8
$avdPath = [regex]::Match($locator, '(?m)^path=(.+)$').Groups[1].Value.Trim().Replace('/', '\')
if ($avdPath -ne $avdDirectory) {
    throw 'The research AVD locator does not point to apkstart_clean.avd.'
}
foreach ($folder in $avdHome, $avdDirectory, (Join-Path $backup 'apkstart_clean.avd')) {
    if ((Get-Item -LiteralPath $folder).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected linked AVD directory: $folder"
    }
}

$original = [IO.File]::ReadAllText($config)
$updated = $original
foreach ($setting in $profile.GetEnumerator()) {
    $matcher = [regex]::new('(?m)^' + [regex]::Escape($setting.Key) + '=[^\r\n]*')
    if ($matcher.Matches($updated).Count -ne 1) {
        throw "Expected one $($setting.Key) entry in the research AVD."
    }
    $updated = $matcher.Replace($updated, "$($setting.Key)=$($setting.Value)", 1)
}
if ($updated -ceq $original) {
    Write-Output 'The research AVD already has the requested profile.'
    return
}

$manifest = Get-Content -LiteralPath (Join-Path $backup 'SHA256.json') -Raw -Encoding utf8 | ConvertFrom-Json
$restoreFiles = @(
    'apkstart_clean.ini',
    'apkstart_clean.avd\config.ini',
    'apkstart_clean.avd\userdata-qemu.img',
    'apkstart_clean.avd\userdata-qemu.img.qcow2',
    'apkstart_clean.avd\encryptionkey.img',
    'apkstart_clean.avd\encryptionkey.img.qcow2'
)
foreach ($relative in $restoreFiles) {
    $record = @($manifest | Where-Object Path -EQ $relative)
    if ($record.Count -ne 1 -or $record[0].SHA256 -notmatch '^[a-fA-F0-9]{64}$') {
        throw "Missing or invalid checksum for $relative."
    }
    foreach ($root in $backup, $avdHome) {
        $file = Get-Item -LiteralPath (Join-Path $root $relative)
        if ($file.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
            $file.Length -ne $record[0].Bytes -or
            (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash -ne $record[0].SHA256) {
            throw "Backup validation failed for $($file.FullName)."
        }
    }
}

if ($PSCmdlet.ShouldProcess($config, 'Apply the reviewed ApkStart hardware profile')) {
    if ((Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -In $ports) -or
        [IO.File]::ReadAllText($config) -cne $original) {
        throw 'The research AVD changed during preparation. Verify the stopped AVD and retry.'
    }
    $temporary = "$config.$([guid]::NewGuid()).tmp"
    try {
        [IO.File]::WriteAllText($temporary, $updated, [Text.UTF8Encoding]::new($false, $true))
        [IO.File]::Replace($temporary, $config, [NullString]::Value)
    } finally {
        if (Test-Path -LiteralPath $temporary) {
            Remove-Item -LiteralPath $temporary
        }
    }
    Get-FileHash -Algorithm SHA256 -LiteralPath $config
}
