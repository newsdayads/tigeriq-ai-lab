param([Parameter(Mandatory=$true)][string]$OutputDir)
$ErrorActionPreference='Stop'
$driver='D:\TigerIQ\Driver\app'
$stage=Join-Path $OutputDir 'odo-source'
$assets=Join-Path $OutputDir 'assets'
New-Item -ItemType Directory -Force -Path "$stage\components","$stage\services",$assets | Out-Null
$files=[ordered]@{
'components\RadarOdoPanel.tsx'='1B61A61624E85A88918DDE48EB20647DC0D4F4FB9ABC6D93C3E5B1B9464351CD'
'components\RadarVehicle3D.tsx'='418B3570184FF1020D77D8A627439C56E313068BE32DEAED293973EFA48624C5'
'radar-unified.css'='BF5D5536DD204B47EEB82E32A777CCEE22A8AD35A9D09874B658DABA27DEE02B'
'radar-odo-svg.css'='8E1BCE5EB9C728A10C90BEC4023C084883EB5D0DB7561E1D9243AFC3FB749D05'
'radar-hud-live-metrics.css'='78BC124EA15BF1096F9F0D1782C37DC75F51FA4B16309713EAB976F74D0CB91F'
'services\radarHeadingFusion.ts'='7C6902307D267413D46CEEA3905C8342687E759DF9B071BF78EF2FF18CF176D3'
'services\odoEnergyPolicy.ts'='7C1A5E6F32CFD864414D02D2923645B6BA335BB7FC7D6F31A9C1CA4565E86A9D'
'services\driverDiagnostics.ts'='FDA13243F0D6AF65E05D2A58C0C3910024B665C433B90B56E947554793C98AA4'
}
foreach($n in $files.Keys){$p=Join-Path "$driver\src" $n;if((Get-FileHash $p -Algorithm SHA256).Hash -ne $files[$n]){throw "Driver source changed: $n"};Copy-Item -LiteralPath $p -Destination (Join-Path $stage $n);Write-Output "Driver original: $n $($files[$n])"}
# Only requested JSX deletion. All Driver gauge, vehicle, CSS and sensor logic otherwise unchanged.
$p=Join-Path $stage 'components\RadarOdoPanel.tsx'
$src=[IO.File]::ReadAllText($p)
if(!$src.Contains("import {OdoBatteryPower} from './OdoBatteryPower';") -or !$src.Contains('<OdoBatteryPower/>')){throw 'Battery anchors changed'}
$src=$src.Replace("import {OdoBatteryPower} from './OdoBatteryPower';",'').Replace('<OdoBatteryPower/>','')
[IO.File]::WriteAllText($p,$src,[Text.UTF8Encoding]::new($false))
Copy-Item "$PSScriptRoot\odo-entry.tsx" "$stage\entry.tsx"
Copy-Item "$PSScriptRoot\odo-host.html" "$assets\odo.html"
foreach($a in @('radar-limo-owner-roof.png','radar-limo-owner-driving.webp')){Copy-Item "$driver\public\$a" "$assets\$a"}
$env:NODE_PATH="$driver\node_modules"
# Use installed dependency, no network installation. Resolve React through NODE_PATH.
& "$driver\node_modules\.bin\esbuild.cmd" "$stage\entry.tsx" --bundle --minify --jsx=automatic --platform=browser --target=chrome100 --outfile="$assets\odo.js" --loader:.css=css
if($LASTEXITCODE -ne 0){throw 'ODO bundle failed'}
if(!(Test-Path "$assets\odo.js") -or !(Test-Path "$assets\odo.css")){throw 'ODO output missing'}
Get-FileHash "$assets\odo.js","$assets\odo.css" -Algorithm SHA256 | Format-List Hash,Path
