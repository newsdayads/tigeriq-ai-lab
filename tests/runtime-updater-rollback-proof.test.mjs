import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
const file=fileURLToPath(new URL('../scripts/tigeriq-core/update-core-runtime.ps1',import.meta.url));
const source=readFileSync(file,'utf8');
const ps=process.platform==='win32'?'powershell.exe':'pwsh';
const available=spawnSync(ps,['-NoProfile','-NonInteractive','-Command','$true'],{encoding:'utf8'}).status===0;
const harness=String.raw`
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile($env:TIGERIQ_TEST_UPDATER,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'UPDATER_PARSE_ERROR'}
$def=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Invoke-RuntimeRollback'},$true)
if(-not $def){throw 'ROLLBACK_FUNCTION_MISSING'}
. ([scriptblock]::Create($def.Extent.Text))
$scenario=$env:TIGERIQ_TEST_CASE
$runtimeRepo='fixture-only';$runtimeSourceState='fixture-state'
$previous='1111111111111111111111111111111111111111'
$remote='2222222222222222222222222222222222222222'
$webTask='web';$codingTask='coding';$openclawTask='openclaw'
$webPath='fixture-web';$codingPath='fixture-coding';$legacyCodingPath='fixture-legacy'
$mcpViewTouched=$false
function git {$global:LASTEXITCODE=0}
function Head {if($scenario -eq 'head'){return $remote};return $previous}
function Save-RuntimeSourceState {}
function Sync-Launchers {}
function Sync-LiveStatusBridgeRuntime {}
function Invoke-LiveStatusBridgeReconcile {}
function Sync-McpFunnelGatewayRuntime {if($scenario -eq 'sync'){return @{action='blocked'}};return @{action='none'}}
function Restart-Core {if($scenario -eq 'core'){return $null};return @{ok=$true}}
function Task-Exists($name){return ($scenario -ne ($name+'-missing'))}
function Sync-WebRuntime {}
function Restart-ServiceTask($name){if($scenario -eq $name){return $null};return @{health=@{ok=$true}}}
function Restart-OpenClawGateway {if($scenario -eq 'openclaw'){return $null};return @{healthy=$true}}
function OpenClaw-TreeSha {return 'fixture-tree'}
function Save-OpenClawAppliedState {}
function Reconcile-McpFunnelGatewayRuntime {if($scenario -eq 'reconcile'){return @{action='blocked'}};return @{action='none'}}
function Test-Path {return $true}
try {
  $receipt=Invoke-RuntimeRollback $previous $remote @{core=$true;web=$true;coding=$true;openclaw=$true;updater=$false}
  [Console]::WriteLine('RESULT=OK:'+ $receipt.restoredHead)
} catch {[Console]::WriteLine('RESULT=ERROR:'+ $_.Exception.Message)}
`;
const cases={
  head:'RUNTIME_ROLLBACK_HEAD_MISMATCH',
  sync:'RUNTIME_ROLLBACK_MCP_SYNC_FAILED',
  core:'RUNTIME_ROLLBACK_CORE_HEALTH_FAILED',
  'web-missing':'RUNTIME_ROLLBACK_WEB_TASK_MISSING',
  web:'RUNTIME_ROLLBACK_WEB_HEALTH_FAILED',
  'coding-missing':'RUNTIME_ROLLBACK_CODING_TASK_MISSING',
  coding:'RUNTIME_ROLLBACK_CODING_HEALTH_FAILED',
  'openclaw-missing':'RUNTIME_ROLLBACK_OPENCLAW_TASK_MISSING',
  openclaw:'RUNTIME_ROLLBACK_OPENCLAW_HEALTH_FAILED',
  reconcile:'RUNTIME_ROLLBACK_MCP_RECONCILE_FAILED'
};
function run(scenario){
  const p=spawnSync(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(harness,'utf16le').toString('base64')],{encoding:'utf8',timeout:20000,env:{...process.env,TIGERIQ_TEST_UPDATER:file,TIGERIQ_TEST_CASE:scenario}});
  assert.equal(p.status,0,p.stderr||p.stdout);
  return p.stdout.trim();
}
for(const [scenario,error] of Object.entries(cases)){
  test('rollback fails closed: '+scenario,{skip:!available},()=>assert.equal(run(scenario),'RESULT=ERROR:'+error));
}
test('successful isolated rollback returns previous HEAD',{skip:!available},()=>assert.equal(run('ok'),'RESULT=OK:'+'1'.repeat(40)));
test('unverified rollback preserves STARTED journal and surfaces explicit diagnostic',()=>{
  assert.match(source,/try\{\s*\$null=Invoke-RuntimeRollback \$previousRuntimeSha \$remote \$impact\s*Save-ReleaseAttempt \$releaseApproval\.requestId \$remote \$previousRuntimeSha 'ROLLED_BACK'\s*\}catch\{throw \('RECOVERY_REQUIRED:ROLLBACK_UNVERIFIED:/);
  assert.match(source,/StartsWith\('RECOVERY_REQUIRED:'\)\)\{'RECOVERY_REQUIRED'\}/);
});
