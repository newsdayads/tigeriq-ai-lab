import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {assertNv21CoreTargetNotAdmitted,isNv21CoreTarget} from '../apps/tigeriq-coding-lane/nv21-core-admission-guard.mjs';

const codingLane=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
const bridge=readFileSync(new URL('../apps/tigeriq-coding-lane/nv21-local-bridge.mjs',import.meta.url),'utf8');
const routingPolicy=readFileSync(new URL('../apps/tigeriq-core/work-routing-policy.mjs',import.meta.url),'utf8');
const objectiveRouting=readFileSync(new URL('../apps/tigeriq-core/objective-local-routing.mjs',import.meta.url),'utf8');
const adapterPath=new URL('../apps/tigeriq-coding-lane/nv21-opencode-adapter.mjs',import.meta.url);

test('NV21 is denied by Core/Coding Lane until native admission is implemented',()=>{
  for (const value of ['NV21','nv21',' NV21 ']) {
    assert.equal(isNv21CoreTarget(value),true);
    assert.throws(()=>assertNv21CoreTargetNotAdmitted(value),{code:'NV21_NATIVE_CORE_ADMISSION_REQUIRED'});
  }
  for (const value of ['NV03','NV09','']) {
    assert.doesNotThrow(()=>assertNv21CoreTargetNotAdmitted(value));
  }
  assert.match(codingLane,/assertNv21CoreTargetNotAdmitted\(targetEmployee\)/);
  assert.match(codingLane,/isNv21CoreTarget\(o\.target_employee\)/);
  assert.match(codingLane,/assertNv21CoreTargetNotAdmitted\(j\.target_employee_id\)/);
  assert.doesNotMatch(codingLane,/\/api\/nv21\/(?:canary|execute)/);
  assert.doesNotMatch(codingLane,/nv21-opencode-adapter/);
  assert.equal(existsSync(adapterPath),false);
  assert.doesNotMatch(bridge,/nv21-opencode-adapter|\/execute/);
  assert.match(routingPolicy,/directOnlyEmployee=id=>id==='NV21'/);
  assert.match(objectiveRouting,/\['NV01','NV05','NV21'\]\.includes\(id\)/);
});

test('stale NV21 objective is blocked before manager model invocation',()=>{
  const guard=codingLane.indexOf('isNv21CoreTarget(o.target_employee)');
  const invoke=codingLane.indexOf('invokeJsonWithFailover(manager,prompt');
  assert.ok(guard>=0 && invoke>guard);
});

test('existing NV21 job is fenced before resource refresh or worker selection',()=>{
  const guard=codingLane.indexOf('assertNv21CoreTargetNotAdmitted(j.target_employee_id)');
  const refresh=codingLane.indexOf('await refreshCoreResourceHealth();',codingLane.indexOf('async function runJob(j)'));
  assert.ok(guard>=0 && refresh>guard);
});
