param([Parameter(Mandatory=$true)][string]$OutputDir,[string]$Sdk='D:\TigerIQ\Tools\Android',[string]$ShizukuDir='D:\TigerIQ\QA\GH6009-P0-Shizuku-13.1.5')
$ErrorActionPreference='Stop'
if(Test-Path $OutputDir){throw 'Output must be a new isolated directory'}
$src=$PSScriptRoot
$bt=Join-Path $Sdk 'build-tools\35.0.0'
$android=Join-Path $Sdk 'platforms\android-35\android.jar'
New-Item -ItemType Directory -Path "$OutputDir\classes","$OutputDir\dex","$OutputDir\unit" -Force | Out-Null
function Check($step){if($LASTEXITCODE -ne 0){throw "$step failed ($LASTEXITCODE)"}}
# Pinned official Maven artifacts; no download, signing, device or publication in this script.
$deps=[ordered]@{
'api.aar'='4DEF9BDE498EF8626614C2FC5DB9AF4749C86F16F6C33E3F5658D35E70BAB59B'
'provider.aar'='B0F18CD9812464EC171C53CAC93A819FE411718A3965C311F01EB4DE265381B3'
'shared.aar'='4659642C9339BE0A26E9C65BB8648F7AD6D8F4A465F557993CCBC78802381635'
'aidl.aar'='33FE7191CDD69FCB66D649264F3B0C47ACB2F3D6343AFC05B98DBBFF6F221963'
'api\classes.jar'='4315FCD853F487321548BE5A997749FE43105FA29AAAA6F6E7A8CDC958A38357'
'shared\classes.jar'='8557B8C715D374F8DA18E148CA5B971D1C7435E91447E6D4F7664403C7328760'
'aidl\classes.jar'='584945C98F21B0C4E3CCDB74B51528F89852174C30BB2A4786C43A8CA456E496'
'provider\classes.jar'='35AEE86B938CB8D06B315C9D73C30F41EC7CFDC10009A5DE83733BC5C4DB5051'
'annotation-1.3.0.jar'='97DC45AFEFE3A1E421DA42B8B6E9F90491477C45FC6178203E3A5E8A05EE8553'
}
foreach($n in $deps.Keys){$p=Join-Path $ShizukuDir $n;if((Get-FileHash $p -Algorithm SHA256).Hash -ne $deps[$n]){throw "Dependency SHA mismatch: $n"};Write-Output "Pinned: $n"}
$jars=@($deps.Keys | Where-Object {$_ -like '*.jar'} | ForEach-Object {Join-Path $ShizukuDir $_})
$cp=(@($android)+$jars)-join ';'
$files=@(Get-ChildItem "$src\src" -Recurse -Filter '*.java' | ForEach-Object {$_.FullName})
javac -encoding UTF-8 -source 8 -target 8 -classpath $cp -d "$OutputDir\classes" @files; Check 'javac app'
$tests=@(Get-ChildItem "$src\tests" -Recurse -Filter '*Test.java')
$testFiles=@($tests | ForEach-Object {$_.FullName})
javac -encoding UTF-8 -classpath "$OutputDir\classes;$cp" -d "$OutputDir\unit" @testFiles; Check 'javac tests'
foreach($t in $tests){$name='ai.tigeriq.liveterminal.'+$t.BaseName;java -cp "$OutputDir\unit;$OutputDir\classes;$cp" $name; Check $name}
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

jar cf "$OutputDir\classes.jar" -C "$OutputDir\classes" .; Check 'jar'
& "$bt\d8.bat" --lib $android --min-api 26 --output "$OutputDir\dex" "$OutputDir\classes.jar" @jars; Check 'd8'
foreach($d in (Get-ChildItem "$OutputDir\dex" -Filter 'classes*.dex')){jar uf "$OutputDir\unsigned.apk" -C "$OutputDir\dex" $d.Name; Check 'insert dex'}
$apk="$OutputDir\TigerIQ-LiveTerminal-v1.0.17-unsigned.apk"
& "$bt\zipalign.exe" -f -p 4 "$OutputDir\unsigned.apk" $apk; Check 'zipalign'
& "$bt\zipalign.exe" -c -p 4 $apk; Check 'alignment check'
& "$bt\aapt.exe" dump badging $apk | Select-Object -First 18; Check 'badging'
Get-FileHash $apk -Algorithm SHA256 | Format-List Hash,Path
Get-Item $apk | Select-Object Length
git -C $src rev-parse HEAD; Check 'source revision'
Write-Output 'UNSIGNED ONLY — no signing or release gate invoked.'
