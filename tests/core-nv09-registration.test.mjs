import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { periodicLocalProbeMode } from '../apps/tigeriq-core/local-work-admission.mjs';
import {
  HEALTH_STATES,
  NV09_EMPLOYEE_ID,
  NV09_MODEL,
  NV09_FALLBACK_MODEL,
  getRegisteredModels,
  nv09ModelAvailability,
  registerNv09,
  runBoundedInferenceNv09
} from '../apps/tigeriq-core/registry.mjs';

test('registers NV09 idempotently as qwen3.5:9b', () => {
  const a=registerNv09(),b=registerNv09();
  assert.strictEqual(a,b);
  assert.strictEqual(a.employee_id,NV09_EMPLOYEE_ID);
  assert.strictEqual(a.model,NV09_MODEL);
  assert.strictEqual(a.fallback_model,NV09_FALLBACK_MODEL);
  assert.strictEqual(NV09_FALLBACK_MODEL,null);
  assert.strictEqual(a.endpoint,'http://127.0.0.1:11435');
  assert.strictEqual(a.health,HEALTH_STATES.IDLE_ON_DEMAND);
  assert.strictEqual(getRegisteredModels().filter(x=>x.employee_id==='NV09').length,1);
});

test('availability verifies the exact NV09 model and digest without inference', async()=>{
  const fake=async()=>({ok:true,status:200,json:async()=>({models:[{name:'qwen3.5:9b',digest:'abc123',size:6550825550}]})});
  const out=await nv09ModelAvailability(fake);
  assert.deepStrictEqual({ok:out.ok,employeeId:out.employeeId,model:out.model,digest:out.digest,size:out.size},{ok:true,employeeId:'NV09',model:'qwen3.5:9b',digest:'abc123',size:6550825550});
});

test('bounded inference sends small deterministic Ollama request and returns telemetry', async()=>{
  let request;
  const fake=async(url,init)=>{
    request={url,init,body:JSON.parse(init.body)};
    return {ok:true,status:200,json:async()=>({model:'qwen3.5:9b',response:'NV09_CORE_CANARY_OK',done:true,load_duration:11,eval_duration:22,eval_count:3})};
  };
  const out=await runBoundedInferenceNv09('safe coding canary',{fetchImpl:fake,timeoutMs:2000,numCtx:512,numPredict:12,keepAlive:'5s'});
  assert.strictEqual(request.url,'http://127.0.0.1:11435/api/generate');
  assert.strictEqual(request.body.model,'qwen3.5:9b');
  assert.strictEqual(request.body.stream,false);
  assert.strictEqual(request.body.think,false);
  assert.strictEqual(request.body.options.num_ctx,512);
  assert.strictEqual(request.body.options.num_predict,12);
  assert.strictEqual(out.text,'NV09_CORE_CANARY_OK');
  assert.strictEqual(out.evalCount,3);
});

test('compiled bounded inference preserves larger prompt and deterministic JSON schema', async()=>{
  let request;
  const format={type:'object',required:['schema','acceptance','evidence']};
  const prompt='x'.repeat(6000);
  const fake=async(url,init)=>{
    request={url,body:JSON.parse(init.body)};
    return {ok:true,status:200,json:async()=>({model:'qwen3.5:9b',response:'{"schema":"EXECUTION_RESULT_V1"}',done:true})};
  };
  await runBoundedInferenceNv09(prompt,{fetchImpl:fake,timeoutMs:2000,numCtx:4096,numPredict:256,maxPromptChars:12000,format,keepAlive:'5s'});
  assert.strictEqual(request.body.prompt.length,6000);
  assert.strictEqual(request.body.options.num_ctx,4096);
  assert.strictEqual(request.body.options.num_predict,256);
  assert.deepStrictEqual(request.body.format,format);
});

test('structured QA has a finite expanded budget and does not relax generic canary caps',async()=>{
  let received;
  const format={type:'object',properties:{schema:{const:'EXECUTION_RESULT_V1'}}};
  const fake=async (_url,init)=>{
    received=JSON.parse(init.body);
    return {ok:true,json:async()=>({response:'{"schema":"EXECUTION_RESULT_V1"}',done:true,done_reason:'stop'})};
  };
  await runBoundedInferenceNv09('bounded QA',{fetchImpl:fake,timeoutMs:2000,numCtx:8192,numPredict:768,maxPromptChars:12000,format});
  assert.equal(received.options.num_ctx,8192);
  assert.equal(received.options.num_predict,768);
  assert.deepStrictEqual(received.format,format);
  await runBoundedInferenceNv09('bounded QA',{fetchImpl:fake,timeoutMs:2000,numCtx:999999,numPredict:999999,format});
  assert.equal(received.options.num_ctx,8192);
  assert.equal(received.options.num_predict,1024);
  await runBoundedInferenceNv09('generic',{fetchImpl:fake,timeoutMs:2000,numCtx:999999,numPredict:999999});
  assert.equal(received.options.num_ctx,4096);
  assert.equal(received.options.num_predict,256);
});

test('compiled QA refuses prompt truncation before any Ollama call',async()=>{
  let called=false;
  await assert.rejects(
    ()=>runBoundedInferenceNv09('x'.repeat(12001),{
      fetchImpl:async()=>{called=true;throw new Error('must not call provider');},
      timeoutMs:2000,maxPromptChars:12000,
      format:{type:'object',required:['schema']}
    }),
    error=>error?.message==='NV09_COMPILED_PROMPT_BUDGET_EXCEEDED'&&error?.kind==='job_contract'
  );
  assert.equal(called,false);
});

test('NV09 rejects incomplete/length-limited structured QA without crediting success',async()=>{
  for(const response of [
    {response:'{"schema":',done:false,done_reason:'length'},
    {response:'{"schema":',done:true,done_reason:'length'},
  ]){
    await assert.rejects(
      ()=>runBoundedInferenceNv09('QA',{
        fetchImpl:async()=>({ok:true,json:async()=>response}),timeoutMs:2000,
        format:{type:'object',required:['schema']}
      }),
      error=>error?.message==='NV09_INFERENCE_INCOMPLETE'&&error?.kind==='invalid_response'
    );
  }
});

test('bounded inference preserves real Ollama 5xx evidence', async()=>{
  const fake=async()=>({ok:false,status:500,text:async()=>JSON.stringify({error:'llama-server binary not found'})});
  await assert.rejects(
    ()=>runBoundedInferenceNv09('safe',{fetchImpl:fake,timeoutMs:2000}),
    /NV09_INFERENCE_HTTP_500:llama-server binary not found/
  );
});


test('bounded inference settles Ollama before releasing timeout ownership', async()=>{
  const calls=[];
  const fake=async(url,init)=>{
    const body=JSON.parse(init.body);
    calls.push({url,body});
    if(body.keep_alive===0)return {ok:true,status:200,json:async()=>({done:true})};
    return await new Promise((resolve,reject)=>{
      init.signal.addEventListener('abort',()=>{
        const error=new Error('aborted'); error.name='AbortError'; reject(error);
      },{once:true});
    });
  };
  await assert.rejects(
    ()=>runBoundedInferenceNv09('timeout canary',{fetchImpl:fake,timeoutMs:10,settleTimeoutMs:2000}),
    error=>error?.kind==='timeout'&&error?.settled===true
  );
  assert.strictEqual(calls.length,2);
  assert.strictEqual(calls[1].body.model,'qwen3.5:9b');
  assert.strictEqual(calls[1].body.keep_alive,0);
  assert.strictEqual(getRegisteredModels().find(x=>x.employee_id==='NV09').health,HEALTH_STATES.IDLE_ON_DEMAND);
});

test('bounded inference exposes ERROR when timeout settle cannot be confirmed', async()=>{
  let calls=0;
  const fake=async(url,init)=>{
    calls++;
    const body=JSON.parse(init.body);
    if(body.keep_alive===0)return {ok:false,status:500,json:async()=>({})};
    return await new Promise((resolve,reject)=>{
      init.signal.addEventListener('abort',()=>{
        const error=new Error('aborted'); error.name='AbortError'; reject(error);
      },{once:true});
    });
  };
  await assert.rejects(
    ()=>runBoundedInferenceNv09('timeout canary',{fetchImpl:fake,timeoutMs:10,settleTimeoutMs:2000}),
    error=>error?.kind==='timeout'&&error?.settled===false&&/SETTLE_FAILED/.test(error.message)
  );
  assert.strictEqual(calls,2);
  assert.strictEqual(getRegisteredModels().find(x=>x.employee_id==='NV09').health,HEALTH_STATES.ERROR);
});

test('Core keeps NV09 isolated and preserves the NV10 Owner pause',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8');
  assert.match(core,/const NV09_TIMEOUT_MS/);
  assert.match(core,/R\(NV09_EMPLOYEE_ID,'Core AI Coder · Ollama Qwen3.5 9B','ollama',NV09_MODEL/);
  assert.match(core,/nv09Resource\.capabilities = \['coding_local','review'\]/);
  assert.match(core,/nv09Resource\.runtimeBinding = 'ollama_on_demand'/);
  assert.match(core,/const resources = \[\s*nv08Resource,\s*nv09Resource,\s*nv10Resource,/);
  assert.match(core,/employee_id not in \(\$1,\$2,\$3\)/);
  assert.match(core,/if\(isOwnerStoppedEmployee\(row\.employee_id\)\|\|periodicLocalProbeMode\(row\)==='metadata_only'\)continue/);
  assert.equal(periodicLocalProbeMode({runtime_binding:'ollama_on_demand'}),'metadata_only');
  assert.equal(periodicLocalProbeMode({employee_id:'NV09',provider:'ollama',runtime_binding:'ollama_on_demand'}),'metadata_only');
  assert.match(core,/url\.pathname==='\/api\/nv09\/canary'/);
  assert.match(core,/event\('NV09_CANARY_PASS'/);
  assert.match(core,/if\(r\.work_state==='ON_DEMAND'\) return 'ON_DEMAND'/);
  assert.match(core,/const nv10Resource = R\(OLLAMA_EMPLOYEE_ID,'Core API Doctor · Ollama Qwen3 4B','ollama'/);
  assert.match(core,/nv10Resource\.capabilities = \[\]/);
  assert.match(core,/nv10Resource\.enabled = false/);
});
