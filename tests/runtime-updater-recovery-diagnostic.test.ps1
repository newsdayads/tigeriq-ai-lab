param([string]$UpdaterPath=(Join-Path $PSScriptRoot '..\scripts\tigeriq-core\update-core-runtime.ps1'))
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path -LiteralPath $UpdaterPath).Path,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'UPDATER_PARSE_FAILED'}
$defs=@($ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Save-State'},$true))
if($defs.Count -ne 1){throw 'SAVE_STATE_FUNCTION_MISSING_OR_DUPLICATE'}
. ([scriptblock]::Create($defs[0].Extent.Text))
$ErrorActionPreference='Stop';Set-StrictMode -Version Latest
$root=Join-Path ([System.IO.Path]::GetTempPath()) ('nv02-release-diagnostic-test-'+[guid]::NewGuid().ToString('N'));New-Item -ItemType Directory -Path $root|Out-Null
$state=Join-Path $root 'state.json'
function Assert-Case($name,$expected){$v=Get-Content -Raw $state|ConvertFrom-Json;$actual=if($v.PSObject.Properties['releaseRecoveryDiagnostic']){[string]$v.releaseRecoveryDiagnostic}else{''};if($actual -cne $expected){Write-Output "FAIL $name";$script:fail++}else{Write-Output "PASS $name"}}
function Wait-State {Save-State @{result='WAIT_RELEASE_APPROVAL';releaseGateReason='OWNER_PROJECT_INFLIGHT_ATTEMPT';candidateSha='candidate'}}
$fail=0
try{
 Save-State @{result='RECOVERY_REQUIRED';error='RECOVERY_REQUIRED:ROLLBACK_UNVERIFIED:RUNTIME_ROLLBACK_CORE_HEALTH_FAILED'};Wait-State;Assert-Case 'preserve rollback code' 'RUNTIME_ROLLBACK_CORE_HEALTH_FAILED'
 Wait-State;Assert-Case 'preserve across polling' 'RUNTIME_ROLLBACK_CORE_HEALTH_FAILED'
 Save-State @{result='RECOVERY_REQUIRED';error='RECOVERY_REQUIRED:ROLLBACK_UNVERIFIED:private details'};Wait-State;Assert-Case 'redact unknown error' 'ROLLBACK_UNVERIFIED'
 Save-State @{result='RECOVERY_REQUIRED';error='RECOVERY_REQUIRED:ROLLBACK_UNVERIFIED:RUNTIME_ROLLBACK_UNRECOGNIZED'};Wait-State;Assert-Case 'reject unlisted code' 'ROLLBACK_UNVERIFIED'
 Save-State @{result='RECOVERY_REQUIRED';error='UNRELATED'};Wait-State;Assert-Case 'unrelated recovery not carried' ''
 Save-State @{result='UPDATED'};Wait-State;Assert-Case 'clear on success' ''
 Save-State @{result='RECOVERY_REQUIRED';error='RECOVERY_REQUIRED:ROLLBACK_UNVERIFIED:RUNTIME_ROLLBACK_CORE_HEALTH_FAILED'};Save-State @{result='WAIT_RELEASE_APPROVAL';releaseGateReason='OTHER'};Assert-Case 'unrelated gate unaffected' ''
 Set-Content -LiteralPath $state -Value 'invalid json';Wait-State;Assert-Case 'malformed state safe' ''
}finally{Remove-Item -LiteralPath $root -Recurse -Force}
if($fail){exit 1}
