import test from 'node:test';
import assert from 'node:assert/strict';
import {managerLocalRequestBody,compactCodingManagerPrompt,parseManagerJson,runBoundedManagerDecision} from '../apps/tigeriq-core/manager-json.mjs';
const prefix='You are TigerIQ Coding Manager. Decompose this repository objective into ONE safe coding job. Repository files:\n';
const tail='\n\nOBJECTIVE: Fix apps/target/manager.mjs\nCANONICAL ALLOWED PATHS (MUST NOT EXPAND):\napps/target/manager.mjs\nDependencies and backlog eligibility were already validated by Core before this objective reached Coding Lane. NO_PAID=true NO_PRODUCTION=true';
const long=prefix+Array.from({length:1300},(_,i)=>'apps/other/component-'+i+'.mjs').concat('apps/target/manager.mjs').join('\n')+tail;
const a=managerLocalRequestBody('qwen3:8b',long,{compactCodingContext:false});
const b=managerLocalRequestBody('qwen3:8b',long,{compactCodingContext:true,requiredExistingPaths:['apps/target/manager.mjs']});
test('default disabled and exact baseline',()=>{assert.equal(process.env.TIGERIQ_NV08_COMPACT_CODING_CONTEXT,undefined);assert.deepEqual(managerLocalRequestBody('qwen3:8b',long),a);assert.equal(a.prompt,long)});
test('candidate uses compacted inventory at actual request builder',()=>{assert.equal(b.prompt,compactCodingManagerPrompt(long,{requiredExistingPaths:['apps/target/manager.mjs']}).prompt);assert.ok(b.prompt.length<a.prompt.length/2);assert.ok(b.prompt.endsWith(tail))});
test('only prompt changes, same model and inference configuration',()=>{assert.deepEqual({...b,prompt:a.prompt},a)});
test('flag only accepts explicit boolean',()=>assert.deepEqual(managerLocalRequestBody('qwen3:8b',long,{compactCodingContext:'true'}),a));
test('P0 preserves full context',()=>{const p=long+'\nOWNER_P0_CODING_STEP_PACKET_REQUIRED=true';assert.equal(managerLocalRequestBody('qwen3:8b',p,{compactCodingContext:true,requiredExistingPaths:['apps/target/manager.mjs']}).prompt,p)});
test('Core manager unaffected',()=>{const p='You are TigerIQ AI Manager. '+long;assert.equal(managerLocalRequestBody('qwen3:8b',p,{compactCodingContext:true}).prompt,p)});
test('mandatory oversize stops before inference instead of passing through original',()=>{const p=long+'x'.repeat(7000);assert.throws(()=>managerLocalRequestBody('qwen3:8b',p,{compactCodingContext:true,requiredExistingPaths:['apps/target/manager.mjs']}),e=>e.kind==='policy'&&e.code==='NV08_CONTEXT_MANDATORY_CONTEXT_TOO_LARGE')});
test('general manager parser contract remains unchanged',()=>{assert.equal(parseManagerJson('{"status":"blocked","summary":"   ","jobs":[]}').summary,'   ');assert.throws(()=>parseManagerJson('{"status":"continue","summary":"bad","jobs":[]}'))});
test('NV08 strict parser rejects whitespace-only summary/title/prompt without trimming valid bytes',()=>{
  assert.throws(()=>parseManagerJson('{"status":"blocked","summary":"  ","jobs":[]}',{requireNonblank:true}),e=>e.code==='MANAGER_SCHEMA_INVALID');
  assert.throws(()=>parseManagerJson('{"status":"continue","summary":"ok","jobs":[{"title":" ","prompt":"x"}]}',{requireNonblank:true}),e=>e.code==='MANAGER_SCHEMA_INVALID');
  assert.throws(()=>parseManagerJson('{"status":"continue","summary":"ok","jobs":[{"title":"x","prompt":"  "}]}',{requireNonblank:true}),e=>e.code==='MANAGER_SCHEMA_INVALID');
  const valid=parseManagerJson('{"status":"continue","summary":" ok ","jobs":[{"title":" title ","prompt":" prompt "}]}',{requireNonblank:true});
  assert.equal(valid.summary,' ok ');assert.equal(valid.jobs[0].prompt,' prompt ');
});
test('bounded manager retries and never calls alternate provider after policy stop',async()=>{let calls=0;const r=await runBoundedManagerDecision({prompt:'p',acquire:async()=>({id:'NV08',provider:'ollama'}),invoke:async()=>{calls++;throw Object.assign(Error('lease unavailable'),{kind:'auth'})},onFailure:async()=>({stop:true}),maxProviders:1});assert.equal(calls,1);assert.equal(r.stopped,true)});
test('rollback toggle restores exact request without state',()=>{assert.deepEqual(managerLocalRequestBody('qwen3:8b',long,{compactCodingContext:false}),a)});

test('missing required paths stops before inference and provider failover',async()=>{
  let acquireCalls=0,invokeCalls=0;
  const r=await runBoundedManagerDecision({
    prompt:long,
    acquire:async()=>{acquireCalls++;return acquireCalls===1?{id:'NV08'}:{id:'NV09'};},
    invoke:async()=>{invokeCalls++;return managerLocalRequestBody('qwen3:8b',long,{compactCodingContext:true,requiredExistingPaths:['apps/missing/required.mjs']}).prompt;},
    onFailure:async()=>({stop:false}),
    maxProviders:3,
  });
  assert.equal(r.stopped,true);
  assert.equal(acquireCalls,1);
  assert.equal(invokeCalls,1);
  assert.equal(r.failures[0].kind,'policy');
});

test('enabled compaction without typed paths blocks before request creation',()=>{
  assert.throws(()=>managerLocalRequestBody('qwen3:8b',long,{compactCodingContext:true}),e=>e.kind==='policy'&&e.code==='NV08_CONTEXT_REQUIRED_EXISTING_PATHS_UNAVAILABLE');
});
test('strict nonblank parser is scoped to NV08 Coding Manager',async()=>{
  const invalid='{"status":"blocked","summary":"   ","jobs":[]}';
  let nv08Calls=0,nv09Calls=0;
  const nv08=await runBoundedManagerDecision({
    prompt:long,acquire:async()=>({id:'NV08'}),
    invoke:async()=>{nv08Calls++;return invalid;},onFailure:async()=>({stop:true}),maxProviders:1,
  });
  const nv09=await runBoundedManagerDecision({
    prompt:long,acquire:async()=>({id:'NV09'}),
    invoke:async()=>{nv09Calls++;return invalid;},maxProviders:1,
  });
  assert.equal(nv08.stopped,true);
  assert.equal(nv08Calls,2);
  assert.equal(nv09.decision.summary,'   ');
  assert.equal(nv09Calls,1);
});

test('NV08 normal coding decision accepts actual singular job schema without retry',async()=>{
  const valid={status:'continue',summary:'Sửa lỗi',job:{title:'Sửa mã',instruction:'Sửa tệp được phép',paths:['apps/target/manager.mjs']}};
  let calls=0;
  const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'NV08'}),invoke:async()=>{calls++;return JSON.stringify(valid);},onFailure:async()=>({stop:true}),maxProviders:1});
  assert.equal(calls,1);assert.deepEqual(r.decision,valid);
});
test('NV08 rejects wrong jobs-array schema then accepts correct singular schema',async()=>{
  const invalid={status:'continue',summary:'ok',jobs:[{title:'Sửa mã',prompt:'Sửa tệp'}]};
  const valid={status:'continue',summary:'ok',job:{title:'Sửa mã',instruction:'Sửa tệp',paths:['apps/target/manager.mjs']}};
  let calls=0;
  const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'NV08'}),invoke:async()=>JSON.stringify(++calls===1?invalid:valid),maxProviders:1});
  assert.equal(calls,2);assert.deepEqual(r.decision,valid);assert.equal(r.failures[0].kind,'invalid_response');
});
test('NV08 rejects malformed singular job paths and whitespace fields',async()=>{
  const valid={status:'continue',summary:'ok',job:{title:'Sửa mã',instruction:'Sửa tệp',paths:['apps/target/manager.mjs']}};
  for(const job of [{...valid.job,title:' '},{...valid.job,instruction:' '},{...valid.job,paths:[]},{...valid.job,paths:['apps//x.mjs']},{...valid.job,paths:[42]},{...valid.job,paths:['a','a']},{...valid.job,paths:Array.from({length:9},(_,i)=>'apps/f'+i+'.mjs')}]){
    let calls=0;
    const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'NV08'}),invoke:async()=>{calls++;return JSON.stringify({...valid,job});},onFailure:async()=>({stop:true}),maxProviders:1});
    assert.equal(calls,2);assert.equal(r.stopped,true);
  }
});
test('NV08 blocked singular response never yields executable job',async()=>{
  const v={status:'blocked',summary:'SECURITY',job:null};
  let calls=0;
  const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'NV08'}),invoke:async()=>{calls++;return JSON.stringify(v);},maxProviders:1});
  assert.equal(calls,1);assert.deepEqual(r.decision,v);
});

test('NV08 parser uses employee identity rather than opaque resource ID',async()=>{
  const valid={status:'continue',summary:'ok',job:{title:'fix',instruction:'fix path',paths:['apps/target/manager.mjs']}};
  let calls=0;
  const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'res:ollama:qwen3-8b:nv08-manager:core',employee_id:'NV08',provider:'ollama'}),invoke:async()=>{calls++;return JSON.stringify(valid)},maxProviders:1});
  assert.deepEqual(r.decision,valid);assert.equal(calls,1);
});
test('NV08 rejects legacy jobs array even when opaque resource ID is present',async()=>{
  const invalid={status:'continue',summary:'ok',jobs:[{title:'fix',prompt:'fix path'}]};
  const valid={status:'continue',summary:'ok',job:{title:'fix',instruction:'fix path',paths:['apps/target/manager.mjs']}};
  let calls=0;
  const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'res:ollama:qwen3-8b:nv08-manager:core',employee_id:'NV08'}),invoke:async()=>JSON.stringify(++calls===1?invalid:valid),maxProviders:1});
  assert.deepEqual(r.decision,valid);assert.equal(calls,2);
});
test('explicit non-NV08 employee identity does not enter NV08 parser',async()=>{
  const valid={status:'continue',summary:'ok',jobs:[{title:'fix',prompt:'fix path'}]};
  let calls=0;
  const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'NV08',employee_id:'NV09'}),invoke:async()=>{calls++;return JSON.stringify(valid)},maxProviders:1});
  assert.deepEqual(r.decision,valid);assert.equal(calls,1);
});

test('malformed explicit employee identity stops coding manager before inference',async()=>{
  for(const employee_id of ['', '   ', '\t\n', ' NV08 ', 42]){
    let calls=0,acquires=0,failures=0;
    const r=await runBoundedManagerDecision({
      prompt:long,acquire:async()=>{acquires++;return {id:'NV08',employee_id}},
      invoke:async()=>{calls++;return '{"status":"continue","summary":"ok","jobs":[{"title":"fix","prompt":"fix path"}]}'},
      onFailure:async(_resource,error,details)=>{failures++;assert.equal(error.code,'MANAGER_EMPLOYEE_ID_INVALID');assert.equal(details.policy,true)},
      maxProviders:3
    });
    assert.equal(calls,0);assert.equal(acquires,1);assert.equal(failures,1);assert.equal(r.stopped,true);assert.equal(r.failures[0].kind,'policy');
  }
});
test('absent employee identity retains legacy NV08 coding parser',async()=>{
  const valid={status:'continue',summary:'ok',job:{title:'fix',instruction:'fix path',paths:['apps/target/manager.mjs']}};
  for(const employee_id of [undefined,null]){
    const r=await runBoundedManagerDecision({prompt:long,acquire:async()=>({id:'NV08',employee_id}),invoke:async()=>JSON.stringify(valid),maxProviders:1});
    assert.deepEqual(r.decision,valid);
  }
});
test('noncoding manager behavior is unchanged for blank identity',async()=>{
  const valid={status:'blocked',summary:'ok',jobs:[]};
  const r=await runBoundedManagerDecision({prompt:'General Core manager',acquire:async()=>({id:'NV08',employee_id:''}),invoke:async()=>JSON.stringify(valid),maxProviders:1});
  assert.deepEqual(r.decision,valid);
});
