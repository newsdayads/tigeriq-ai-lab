import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {apiDoctorResourceEligibleForCapability,API_DOCTOR_CAPABILITY} from '../apps/tigeriq-core/api-doctor.mjs';
const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8');
const doctor=readFileSync(new URL('../apps/tigeriq-core/api-doctor.mjs',import.meta.url),'utf8');
test('Registry V63 NV10 pause is default-deny and preserves the canonical identity',()=>{
  assert.match(core,/OWNER_STOPPED_EMPLOYEE_IDS = new Set\(\['NV10'\]\)/);
  assert.match(core,/nv10Resource\.capabilities = \[\]/);
  assert.match(core,/nv10Resource\.enabled = false/);
  assert.match(core,/CORE_AUTOWORK_EMPLOYEES = Object\.freeze\(\['NV11','NV12'\]/);
  assert.equal(apiDoctorResourceEligibleForCapability({employeeId:'NV10',capability:API_DOCTOR_CAPABILITY}),false);
  assert.equal(apiDoctorResourceEligibleForCapability({employeeId:'NV10',capability:'general'}),false);
});
test('refresh disables NV10 without clearing an in-flight job or probing Ollama',()=>{
  assert.match(core,/if\(isOwnerStoppedEmployee\(r\.id\)\)\{credential='BLOCKED';health='OFFLINE';\}/);
  assert.match(core,/set enabled=false,credential_state='BLOCKED',health_state='OFFLINE',work_state=case when current_job_id is null then 'PAUSED' else 'BUSY' end/);
  assert.match(core,/if\(isOwnerStoppedEmployee\(row\.employee_id\)\|\|periodicLocalProbeMode\(row\)==='metadata_only'\)continue/);
});
test('direct probe, routed inference, and research summary fail closed for NV10',()=>{
  const probe=core.slice(core.indexOf('async function probeResource('),core.indexOf('async function probeReadyResources'));
  const providerStart=core.indexOf('async function invokeProvider(');
  const providerEnd=core.indexOf('async function initDb()',providerStart);
  assert.ok(providerStart>=0,'invokeProvider must exist');
  assert.ok(providerEnd>providerStart,'invokeProvider must have a following top-level boundary');
  const provider=core.slice(providerStart,providerEnd);
  const research=core.slice(core.indexOf('async function summarizeSurfSense('),core.indexOf('async function invokeLocalManager('));
  assert.match(probe,/isOwnerStoppedEmployee\(r\.id\)/);
  assert.match(provider,/isOwnerStoppedEmployee\(r\?\.id\)/);
  assert.match(research,/isOwnerStoppedEmployee\(OLLAMA_EMPLOYEE_ID\)/);
});
test('API Doctor scan and scheduler do not run while NV10 is owner-stopped',()=>{
  const scan=core.slice(core.indexOf('async function runApiDoctorScan(){'),core.indexOf('async function apiDoctorTelemetry(){'));
  assert.match(scan,/if\(isOwnerStoppedEmployee\(OLLAMA_EMPLOYEE_ID\)\)return/);
  assert.match(core,/async function runApiDoctorAnalysisJob\(items,scanSignature\)\{\s*if\(isOwnerStoppedEmployee/);
  assert.match(core,/async function runApiDoctorAnalysisJobInSlot\(items,scanSignature\)\{\s*if\(isOwnerStoppedEmployee/);
  const validation=core.slice(core.indexOf('async function runApiDoctorPostRepairValidation('),core.indexOf('function apiDoctorGithubHeaders('));
  assert.match(validation,/if\(isOwnerStoppedEmployee\(r\.id\)\)return/);
  assert.match(core,/if\(!isOwnerStoppedEmployee\(OLLAMA_EMPLOYEE_ID\)&&!apiDoctorScanRunning/);
  assert.match(doctor,/return String\(employeeId\|\|''\)\.trim\(\)\.toUpperCase\(\)!=='NV10'/);
});
