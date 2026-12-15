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
javac -encoding UTF-8 -d "$OutputDir\unit" $b $t; Check 'test compile'
java -cp "$OutputDir\unit" ai.tigeriq.liveterminal.BatteryPolicyTest; Check 'unit tests'
& "$bt\aapt2.exe" compile --dir "$src\res" -o "$OutputDir\resources.zip"; Check 'resource compile'
& "$bt\aapt2.exe" link -o "$OutputDir\unsigned.apk" -I $android --manifest "$src\AndroidManifest.xml" "$OutputDir\resources.zip"; Check 'resource link'
$files=@(Get-ChildItem "$src\src" -Recurse -Filter '*.java' | ForEach-Object {$_.FullName})
javac -encoding UTF-8 -source 8 -target 8 -classpath $android -d "$OutputDir\classes" @files; Check 'javac'
jar cf "$OutputDir\classes.jar" -C "$OutputDir\classes" .; Check 'jar'
& "$bt\d8.bat" --lib $android --min-api 26 --output "$OutputDir\dex" "$OutputDir\classes.jar"; Check 'd8'
jar uf "$OutputDir\unsigned.apk" -C "$OutputDir\dex" classes.dex; Check 'insert dex'
& "$bt\zipalign.exe" -f -p 4 "$OutputDir\unsigned.apk" "$OutputDir\aligned.apk"; Check 'zipalign'
$apk="$OutputDir\TigerIQ_LIVE_TERMINAL_1.0.0_TEST2.apk"
# Standard Android DEBUG key only. Not a production signer.
& "$bt\apksigner.bat" sign --ks $TestKey --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out $apk "$OutputDir\aligned.apk"; Check 'test sign'
& "$bt\apksigner.bat" verify --verbose --print-certs $apk; Check 'verify'
& "$bt\aapt.exe" dump badging $apk | Select-Object -First 16; Check 'badging'
Get-FileHash $apk -Algorithm SHA256 | Format-List Hash,Path
Get-Item $apk | Select-Object Length
git -C $src rev-parse HEAD; Check 'source revision'
