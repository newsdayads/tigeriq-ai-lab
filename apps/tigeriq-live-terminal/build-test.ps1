param([Parameter(Mandatory=$true)][string]$OutputDir,[string]$Sdk='D:\TigerIQ\Tools\Android',[string]$TestKey='D:\TigerIQ\Tools\debug.keystore')
$ErrorActionPreference='Stop'
if(Test-Path $OutputDir){throw 'Output must be a new isolated directory'}
$src=$PSScriptRoot
$bt=Join-Path $Sdk 'build-tools\35.0.0'
$android=Join-Path $Sdk 'platforms\android-35\android.jar'
New-Item -ItemType Directory -Path "$OutputDir\classes","$OutputDir\dex","$OutputDir\unit" -Force | Out-Null
function Check($step){if($LASTEXITCODE -ne 0){throw "$step failed ($LASTEXITCODE)"}}
$b=Join-Path $src 'src\ai\tigeriq\liveterminal\BatteryPolicy.java'
$t=Join-Path $src 'tests\ai\tigeriq\liveterminal\BatteryPolicyTest.java'
javac -encoding UTF-8 -d "$OutputDir\unit" $b $t "$src\src\ai\tigeriq\liveterminal\DisplayPolicy.java" "$src\tests\ai\tigeriq\liveterminal\DisplayPolicyTest.java" "$src\src\ai\tigeriq\liveterminal\UpdatePolicy.java" "$src\tests\ai\tigeriq\liveterminal\UpdatePolicyTest.java"; Check 'test compile'
java -cp "$OutputDir\unit" ai.tigeriq.liveterminal.BatteryPolicyTest; Check 'unit tests'
java -cp "$OutputDir\unit" ai.tigeriq.liveterminal.DisplayPolicyTest; Check 'display policy tests'
java -cp "$OutputDir\unit" ai.tigeriq.liveterminal.UpdatePolicyTest; Check 'update policy tests'
$g=Join-Path $src 'src\ai\tigeriq\liveterminal\SessionCookieGate.java'
$gt=Join-Path $src 'tests\ai\tigeriq\liveterminal\SessionCookieGateTest.java'
javac -encoding UTF-8 -d "$OutputDir\unit" $g $gt; Check 'session test compile'
java -cp "$OutputDir\unit" ai.tigeriq.liveterminal.SessionCookieGateTest; Check 'session unit tests'
$resourceDir="$OutputDir\res"
Copy-Item "$src\res" $resourceDir -Recurse
Remove-Item "$resourceDir\drawable\ic_launcher.xml"
$logo=[Convert]::FromBase64String((Get-Content "$src\logo-approved.png.b64" -Raw).Trim())
[IO.File]::WriteAllBytes("$resourceDir\drawable\ic_launcher.png",$logo)
$logoSha=(Get-FileHash "$resourceDir\drawable\ic_launcher.png" -Algorithm SHA256).Hash
if($logoSha -ne 'D3CA93197257D96AE6A89DC7D56318232413722D9E1DD43739F0ABD79D5DBF68'){throw 'Approved logo SHA mismatch'}
Write-Output "Approved logo SHA256=$logoSha"
$driver='D:\TigerIQ\Driver\app\public'
$assets=@(@{Name='radar-limo-owner-roof.png';Dest='driver_roof.png';Sha='3D8B2810795DE6400635527F79D565BE208FA10FE7C767AB7E877EBFE9EBBA5F'},@{Name='radar-limo-owner-driving.webp';Dest='driver_moving.webp';Sha='E783384DB28E23B744EA7AF6582702A52C5DC9D4796DA66414F01E514980A656'})
foreach($asset in $assets){
 $p=Join-Path $driver $asset.Name
 if((Get-FileHash $p -Algorithm SHA256).Hash -ne $asset.Sha){throw "Driver asset changed: $p"}
 $dest=Join-Path "$resourceDir\drawable" $asset.Dest
 Copy-Item -LiteralPath $p -Destination $dest
 if((Get-FileHash $dest -Algorithm SHA256).Hash -ne $asset.Sha){throw "Driver asset copy mismatch"}
 Write-Output "Driver asset $($asset.Name) SHA256=$($asset.Sha)"
}
& "$bt\aapt2.exe" compile --dir $resourceDir -o "$OutputDir\resources.zip"; Check 'resource compile'
& "$src\bundle-odo.ps1" -OutputDir $OutputDir
& "$bt\aapt2.exe" link -A "$OutputDir\assets" -o "$OutputDir\unsigned.apk" -I $android --manifest "$src\AndroidManifest.xml" "$OutputDir\resources.zip"; Check 'resource link'
$files=@(Get-ChildItem "$src\src" -Recurse -Filter '*.java' | ForEach-Object {$_.FullName})
javac -encoding UTF-8 -source 8 -target 8 -classpath $android -d "$OutputDir\classes" @files; Check 'javac'
jar cf "$OutputDir\classes.jar" -C "$OutputDir\classes" .; Check 'jar'
& "$bt\d8.bat" --lib $android --min-api 26 --output "$OutputDir\dex" "$OutputDir\classes.jar"; Check 'd8'
jar uf "$OutputDir\unsigned.apk" -C "$OutputDir\dex" classes.dex; Check 'insert dex'
& "$bt\zipalign.exe" -f -p 4 "$OutputDir\unsigned.apk" "$OutputDir\aligned.apk"; Check 'zipalign'
$apk="$OutputDir\TigerIQ-LiveTerminal-v1.0.14.apk"
# Standard Android DEBUG key only. Not a production signer.
& "$bt\apksigner.bat" sign --ks $TestKey --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out $apk "$OutputDir\aligned.apk"; Check 'test sign'
& "$bt\apksigner.bat" verify --verbose --print-certs $apk; Check 'verify'
& "$bt\aapt.exe" dump badging $apk | Select-Object -First 16; Check 'badging'
Get-FileHash $apk -Algorithm SHA256 | Format-List Hash,Path
Get-Item $apk | Select-Object Length
git -C $src rev-parse HEAD; Check 'source revision'
