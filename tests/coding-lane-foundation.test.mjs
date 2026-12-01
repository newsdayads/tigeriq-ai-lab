import { codingMicroContext, formatMicroContextTelemetry, codingIssueStatusSnapshot, codingSnapshotObjectives } from '../apps/tigeriq-coding-lane/coding-lane.mjs';
import {readFileSync} from 'node:fs';
import {test as vitestTest} from 'vitest';
const test=(name,fn)=>vitestTest(name,async()=>{const t={test:async(_name,subfn)=>subfn(t)};return fn(t)});
import assert from 'node:assert';
import {appendEligibleCodingManagerBackups,activeProviderCooldownIds,applyCompactEdits,assertGenerationContextPaths,assertSourceWorkOrderExecutable,autonomousRepairCycle,codingCiRepairMode,codingObjectiveSourcePreflightDecision,enforceR12SelfHealCanaryChanges,assertLiveGithubContextFresh,assertPrOpenState,buildLocalFileContext,canonicalCodingJobTitle,canonicalWorkTitleFromObjective,classifyAiFailure,codingManagerRankingInput,codingMergeCommitTitle,codingOutputTokenLimit,codingPathsOverlap,cooldownWaitFailure,coreResourceStateEligible,codingCoreHealthFailureKind,codingCoreHealthReadback,createCodingCoreHealthPump,extractLiveGithubContextRefs,formatAuthoritativeGithubContext,gateFailureIssues,githubApiRateLimitBackoffUntil,invokeJsonWithFailover,isRefreshableCompactPatchError,isResourceTransientError,isVietnameseWorkTitle,loadAuthoritativeGithubContext,managerResourceFailurePlan,partitionGenerationFiles,preserveGenerationPrompt,providerCooldownPollPlan,rankCodingManagerResources,reviewReworkDecision,runReviewReworkLifecycle,recoverAfterCodingRestart,recoverStaleRunningJobs,armStaleRunningRuntimeCanary,settleStaleRunningRuntimeCanary,cleanupStaleRunningRuntimeCanary,requiresLiveGithubContext,resourceWaitPlan,restartRecoveryDecision,restartWaitingResourceDecision,staleRunningRecoveryDecision,runGateWithRepair,r12SelfHealCanaryApplies,r13OneTapCanaryApplies,shouldResumeExistingPr,shrinkAiPrompt,sourceIssueNumberFromObjective,supervisorManagedCiRepair,validateCompactEdits,validateManagerJobPaths,validateManagerJobTitle} from '../apps/tigeriq-coding-lane/coding-lane.mjs';
import {isRetryableAiError,parseJsonObject} from '../apps/tigeriq-coding-lane/policy.mjs';

test('R12 self-heal canary artifact contract forces a real red initial diff and bounded green repair',()=>{
  const objective=[
    'TIGERIQ_JOB_V1',
    'WORKSTREAM_ID=gh5144-r12-ci-self-heal-canary',
    'RETRY_RESUME_TRIGGER=CI_GATES_FAILED_ON_FIRST_PR_HEAD',
    'ALLOW_PATH_PREFIX=tests/r12-ci-self-heal-canary.test.mjs,vitest.config.ts',
    '',
    '## GOAL',
    'prove one red-to-green cycle',
  ].join('\n');
  assert.strictEqual(r12SelfHealCanaryApplies(objective),true);
  const initial=enforceR12SelfHealCanaryChanges({
    objective,instruction:'initial generation',
    changes:[{path:'vitest.config.ts',content:'unchanged candidate'},{path:'tests/r12-ci-self-heal-canary.test.mjs',content:'already passing'}],
  });
  assert.deepStrictEqual(initial.map(x=>x.path),['tests/r12-ci-self-heal-canary.test.mjs']);
  assert.match(initial[0].content,/TIGERIQ_R12_EXPECTED_INITIAL_CI_FAILURE/);
  assert.match(initial[0].content,/R12_REPAIR_PENDING/);
  assert.match(initial[0].content,/expect\(true\)\.toBe\(false\)/);
  assert.doesNotMatch(initial[0].content,/R12_REPAIR_COMPLETE/);

  const repaired=enforceR12SelfHealCanaryChanges({
    objective,instruction:'AUTONOMOUS_REPAIR_CYCLE=1\nPREVIOUS_FAILURE=CI_GATES_FAILED',
    changes:[{path:'tests/r12-ci-self-heal-canary.test.mjs',content:'still failing'}],
  });
  assert.deepStrictEqual(repaired.map(x=>x.path),['tests/r12-ci-self-heal-canary.test.mjs']);
  assert.match(repaired[0].content,/TIGERIQ_R12_AUTONOMOUS_REPAIR_PASS/);
  assert.match(repaired[0].content,/R12_REPAIR_COMPLETE/);
  assert.match(repaired[0].content,/expect\(true\)\.toBe\(true\)/);
  assert.doesNotMatch(repaired[0].content,/R12_REPAIR_PENDING/);

  const ordinary=[{path:'tests/ordinary.test.mjs',content:'x'}];
  assert.deepStrictEqual(enforceR12SelfHealCanaryChanges({objective:'TIGERIQ_JOB_V1\nAUTO_QUEUE=INCLUDED',instruction:'AUTONOMOUS_REPAIR_CYCLE=1',changes:ordinary}),ordinary);
});

test('R13 one-tap canary binds deterministic initial red and repair green to the current workstream',()=>{
  const objective=[
    'TIGERIQ_JOB_V1',
    'WORKSTREAM_ID=gh5144-r13-one-tap-e2e-canary',
    'RETRY_RESUME_TRIGGER=CI_GATES_FAILED_ON_FIRST_PR_HEAD',
    'ALLOW_PATH_PREFIX=tests/r12-ci-self-heal-canary.test.mjs',
    '',
    '## GOAL',
    'prove R13 one-tap self-heal',
  ].join('\n');
  assert.strictEqual(r12SelfHealCanaryApplies(objective),false);
  assert.strictEqual(r13OneTapCanaryApplies(objective),true);

  const initial=enforceR12SelfHealCanaryChanges({
    objective,instruction:'initial generation',
    changes:[{path:'tests/r12-ci-self-heal-canary.test.mjs',content:'already passing'}],
  });
  assert.deepStrictEqual(initial.map(x=>x.path),['tests/r12-ci-self-heal-canary.test.mjs']);
  assert.match(initial[0].content,/TIGERIQ_R13_EXPECTED_INITIAL_CI_FAILURE/);
  assert.match(initial[0].content,/R13_REPAIR_PENDING/);
  assert.match(initial[0].content,/expect\(true\)\.toBe\(false\)/);
  assert.doesNotMatch(initial[0].content,/R13_REPAIR_COMPLETE/);

  const repaired=enforceR12SelfHealCanaryChanges({
    objective,instruction:'AUTONOMOUS_REPAIR_CYCLE=1\nPREVIOUS_FAILURE=CI_GATES_FAILED',
    changes:[{path:'tests/r12-ci-self-heal-canary.test.mjs',content:'still failing'}],
  });
  assert.match(repaired[0].content,/TIGERIQ_R13_AUTONOMOUS_REPAIR_PASS/);
  assert.match(repaired[0].content,/R13_REPAIR_COMPLETE/);
  assert.match(repaired[0].content,/expect\(true\)\.toBe\(true\)/);
  assert.doesNotMatch(repaired[0].content,/R13_REPAIR_PENDING/);
});

test('R12 supervisor-managed CI repair is opt-in and bounded to the current contract',()=>{
  const marked=[
    'TIGERIQ_JOB_V1',
    'RETRY_RESUME_TRIGGER=CI_GATES_FAILED_ON_FIRST_PR_HEAD',
    'AUTO_QUEUE=INCLUDED',
    '',
    '## GOAL',
    'prove supervisor repair',
  ].join('\n');
  assert.strictEqual(supervisorManagedCiRepair(marked),true);
  assert.deepStrictEqual(codingCiRepairMode(marked,'initial generation'),{managed:true,repairCycle:0,failFirst:true,repairBeforeGates:false});
  assert.deepStrictEqual(codingCiRepairMode(marked,'initial\nAUTONOMOUS_REPAIR_CYCLE=2\nPREVIOUS_FAILURE=CI_GATES_FAILED'),{managed:true,repairCycle:2,failFirst:false,repairBeforeGates:true});
  assert.strictEqual(autonomousRepairCycle('AUTONOMOUS_REPAIR_CYCLE=2'),2);
  assert.strictEqual(supervisorManagedCiRepair('TIGERIQ_JOB_V1\nAUTO_QUEUE=INCLUDED'),false);
  assert.deepStrictEqual(codingCiRepairMode('TIGERIQ_JOB_V1\nAUTO_QUEUE=INCLUDED','AUTONOMOUS_REPAIR_CYCLE=2'),{managed:false,repairCycle:0,failFirst:false,repairBeforeGates:false});
});

const nv11={id:'NV11',provider:'fake',model:'a'};
const nv19={id:'NV19',provider:'fake',model:'b'};
const nv13={id:'NV13',provider:'fake',model:'c'};

test('#280/B03 reports a stale Coding health snapshot without fabricating Core transport failure',()=>{
  const at=Date.parse('2026-10-13T01:00:00Z');
  const diagnostic={attemptedAt:at,succeededAt:at,failedAt:0,lastFailureKind:null,consecutiveFailures:0};
  const healthy=codingCoreHealthReadback({fetchedAt:at},diagnostic,{nowMs:at+9999,ttlMs:10000});
  assert.strictEqual(healthy.fresh,true);
  assert.strictEqual(healthy.lastFailureKind,null);
  const expired=codingCoreHealthReadback({fetchedAt:at},diagnostic,{nowMs:at+10001,ttlMs:10000});
  assert.strictEqual(expired.fresh,false);
  assert.strictEqual(expired.ageMs,10001);
  assert.strictEqual(expired.lastFailureAgeMs,null);
});
test('#280/B03 classifies bounded health fetch failures without leaking messages',()=>{
  assert.strictEqual(codingCoreHealthFailureKind(Object.assign(new Error('private details'),{name:'AbortError'})),'TIMEOUT');
  assert.strictEqual(codingCoreHealthFailureKind({code:'CODING_CORE_HEALTH_RESPONSE_STALE'}),'STALE_RESPONSE');
  assert.strictEqual(codingCoreHealthFailureKind({code:'CODING_CORE_HEALTH_RESOURCE_INVALID'}),'INVALID_RESPONSE');
  assert.strictEqual(codingCoreHealthFailureKind({status:503}),'CORE_HTTP_5XX');
  assert.strictEqual(codingCoreHealthFailureKind(new Error('private details')),'FETCH_OR_TRANSPORT_ERROR');
  const at=Date.parse('2026-10-13T01:00:00Z');
  const failed=codingCoreHealthReadback({fetchedAt:0},{attemptedAt:at-500,failedAt:at,lastFailureKind:'TIMEOUT',consecutiveFailures:1},{nowMs:at+100,ttlMs:10000});
  assert.strictEqual(failed.fresh,false);
  assert.strictEqual(failed.lastFailureAgeMs,100);
  assert.strictEqual(failed.consecutiveFailures,1);
});


function b03FakeHealthTimers(){
  let now=0,nextId=0;
  const timers=new Map();
  return {
    timers,
    setTimer(fn,ms){const id=++nextId;timers.set(id,{fn,at:now+ms});return id;},
    clearTimer(id){timers.delete(id);},
    async advance(ms){
      const target=now+ms;
      for(;;){
        const due=[...timers].filter(([,v])=>v.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];
        if(!due)break;
        const [id,v]=due;timers.delete(id);now=v.at;await v.fn();
      }
      now=target;
    },
  };
}
test('#280/B03 shares one in-flight Core health read between the timer and main loop',async()=>{
  const clock=b03FakeHealthTimers();
  let calls=0,release;
  const pending=new Promise(resolve=>{release=resolve;});
  const pump=createCodingCoreHealthPump(()=>{calls++;return pending;},clock);
  const started=pump.start();
  await Promise.resolve();
  const first=pump.refresh(),second=pump.refresh();
  assert.strictEqual(first,second);
  assert.strictEqual(calls,1);
  assert.strictEqual(clock.timers.size,0);
  release(true);await started;await first;
  assert.strictEqual(clock.timers.size,1);
  pump.stop();assert.strictEqual(clock.timers.size,0);
});
test('#280/B03 local Core health heartbeat continues while Manager or GitHub work is awaiting',async()=>{
  const clock=b03FakeHealthTimers();
  let healthReads=0,releaseManager,managerDone=false;
  const manager=new Promise(resolve=>{releaseManager=resolve;}).then(()=>{managerDone=true;});
  const pump=createCodingCoreHealthPump(async()=>{healthReads++;return true;},clock);
  await pump.start();await pump.start();
  await clock.advance(20000);
  assert.strictEqual(managerDone,false);
  assert.strictEqual(healthReads,9);
  assert.strictEqual(clock.timers.size,1);
  pump.stop();releaseManager();await manager;
});
test('#280/B03 a failed health read re-arms exactly one bounded timer without immediate retry',async()=>{
  const clock=b03FakeHealthTimers();
  let calls=0;
  const pump=createCodingCoreHealthPump(async()=>{
    calls++;
    if(calls===1)throw Object.assign(new Error('private transport details'),{name:'AbortError'});
    return true;
  },clock);
  await assert.rejects(pump.start(),{name:'AbortError'});
  assert.strictEqual(calls,1);
  assert.strictEqual(clock.timers.size,1);
  await clock.advance(2499);assert.strictEqual(calls,1);
  await clock.advance(1);assert.strictEqual(calls,2);
  assert.strictEqual(clock.timers.size,1);
  pump.stop();await clock.advance(20000);assert.strictEqual(calls,2);
});
test('#280/B03 stopping during an in-flight read prevents a late completion from restarting the timer',async()=>{
  const clock=b03FakeHealthTimers();
  let calls=0,release;
  const pending=new Promise(resolve=>{release=resolve;});
  const pump=createCodingCoreHealthPump(()=>{calls++;return pending;},clock);
  const started=pump.start();await Promise.resolve();
  pump.stop();release(true);await started;
  await clock.advance(20000);
  assert.strictEqual(calls,1);
  assert.strictEqual(clock.timers.size,0);
});

import {normalizeManagerOllamaTimeout,invokeOllamaChat,codingOllamaBaseUrlForResource,invokeCodingOllamaResource} from '../apps/tigeriq-coding-lane/coding-lane.mjs';

test('#280 NV08 native JSON Manager and NV09 chat Worker use separate actual local transports',async()=>{
  const calls=[];
  const fetchImpl=async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body),signal:init.signal});
    return {ok:true,status:200,text:async()=>JSON.stringify({response:'{"accepted":true}',choices:[{message:{content:'{"accepted":true}'}}],message:{content:'{"accepted":true}'}})};
  };
  const options={fetchImpl,managerUrl:'http://127.0.0.1:11434',workerUrl:'http://127.0.0.1:11435',maxTokens:64};
  for(const resource of [{id:'NV08',provider:'ollama',model:'qwen3:8b'},{id:'NV09',provider:'ollama',model:'qwen3.5:9b'}]){
    assert.strictEqual(await invokeCodingOllamaResource(resource,'Return the tiny acceptance JSON.',options),'{"accepted":true}');
  }
  assert.deepStrictEqual(calls.map(x=>x.url),['http://127.0.0.1:11434/api/generate','http://127.0.0.1:11435/api/chat']);
  assert.deepStrictEqual(calls.map(x=>x.body.model),['qwen3:8b','qwen3.5:9b']);
  assert.ok(calls.every(x=>x.body.stream===false&&x.signal instanceof AbortSignal));
  assert.strictEqual(calls[0].body.think,false);
  assert.strictEqual(calls[0].body.format,'json');
  assert.deepStrictEqual(calls[0].body.options,{temperature:0,num_ctx:4096,num_predict:256});
  assert.strictEqual(calls[1].body.options.num_predict,64);
  assert.strictEqual(calls[1].body.options.num_ctx,8192);
  assert.strictEqual(calls[1].body.think,false);
  assert.strictEqual(calls[1].body.keep_alive,'0s');
  assert.ok(!Object.hasOwn(calls[1].body,'format'));
  assert.ok(!Object.hasOwn(calls[1].body,'max_tokens'));
});
test('#280 configured Manager endpoint does not redirect Worker traffic',async()=>{
  const urls=[];
  const fetchImpl=async(url)=>{urls.push(url);return {ok:true,status:200,text:async()=>JSON.stringify({response:'ok',choices:[{message:{content:'ok'}}],message:{content:'ok'}})};};
  const options={fetchImpl,managerUrl:'http://localhost:11444/custom',workerUrl:'http://127.0.0.1:11445'};
  await invokeCodingOllamaResource({id:'NV08',provider:'ollama',model:'qwen3:8b'},'test',options);
  await invokeCodingOllamaResource({id:'NV09',provider:'ollama',model:'qwen3.5:9b'},'test',options);
  assert.deepStrictEqual(urls,['http://localhost:11444/api/generate','http://127.0.0.1:11445/api/chat']);
  assert.strictEqual(codingOllamaBaseUrlForResource({id:'OTHER',provider:'ollama'},options),'http://127.0.0.1:11445');
});
test('#280 endpoint selection rejects nonlocal and wrong-provider requests before transport',()=>{
  let calls=0;
  const fetchImpl=()=>{calls++;throw new Error('must not send');};
  assert.throws(()=>invokeCodingOllamaResource({id:'NV08',provider:'ollama',model:'x'},'test',{fetchImpl,managerUrl:'https://example.com'}),/OLLAMA_LOOPBACK_ONLY/);
  assert.throws(()=>invokeCodingOllamaResource({id:'NV09',provider:'ollama',model:'x'},'test',{fetchImpl,workerUrl:'http://127.0.0.1.example.com'}),/OLLAMA_LOOPBACK_ONLY/);
  assert.throws(()=>invokeCodingOllamaResource({id:'NV08',provider:'openrouter',model:'x'},'test',{fetchImpl}),/CODING_OLLAMA_RESOURCE_REQUIRED/);
  assert.strictEqual(calls,0);
});
test('#280 separated local transport preserves provider failures and timeout propagation',async()=>{
  const resource={id:'NV08',provider:'ollama',model:'qwen3:8b'};
  const fetchImpl=async()=>({ok:false,status:422,text:async()=>JSON.stringify({error:'invalid schema'})});
  await assert.rejects(invokeCodingOllamaResource(resource,'test',{fetchImpl}),error=>error.status===422&&error.message.startsWith('HTTP_422:'));
  const timeout=Object.assign(new Error('bounded transport timeout'),{name:'AbortError'});
  await assert.rejects(invokeCodingOllamaResource(resource,'test',{fetchImpl:async()=>{throw timeout;}}),error=>error===timeout);
});

test('#280 NV08 Manager requires native final response and never accepts thinking or chat-only content',async()=>{
  const resource={id:'NV08',provider:'ollama',model:'qwen3:8b'};
  for(const data of [{thinking:'diagnostic only'},{response:' ',choices:[{message:{content:'{"accepted":true}'}}]}]){
    const fetchImpl=async()=>({ok:true,status:200,text:async()=>JSON.stringify(data)});
    await assert.rejects(invokeCodingOllamaResource(resource,'Return JSON',{fetchImpl}),/EMPTY_RESPONSE/);
  }
});

test('#280 Owner 2026-10-14: Coding Manager does not borrow NV09 programmer or NV10 API Doctor',()=>{
  const primary=[{id:'NV09',provider:'ollama'},{id:'NV10',provider:'ollama',model:'gemma3:4b'},{id:'NV11',provider:'groq'}];
  const backups=[{id:'NV10',provider:'ollama',model:'gemma3:4b'},{id:'NV08',provider:'ollama',model:'qwen3:8b'}];
  const healthByEmployee=new Map([
    ['NV10',{employee_id:'NV10',enabled:true,health_state:'READY',work_state:'IDLE',status:'READY',quota_state:{usable:true}}],
    ['NV08',{employee_id:'NV08',enabled:true,health_state:'ONLINE',work_state:'IDLE',status:'IDLE'}],
  ]);
  const run=(override={})=>appendEligibleCodingManagerBackups(primary,backups,{healthByEmployee,nowMs:Date.now(),...override}).map(x=>x.id);
  assert.deepStrictEqual(run(),['NV11','NV08']);
  assert.deepStrictEqual(run({busyIds:['NV08']}),['NV11']);
  assert.deepStrictEqual(run({excludeIds:['NV08']}),['NV11']);
  healthByEmployee.set('NV08',{health_state:'ONLINE',work_state:'BUSY',current_job_id:'CORE-REAL-LEASE'});
  assert.deepStrictEqual(run(),['NV11']);
  const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
  assert.ok(src.includes("const primary=selectableResources([...exclude,'NV09','NV10']);"),'NV09 cannot be a Coding Manager');
  assert.ok(src.includes("const primary=pickResource([...exclude,'NV09','NV10']);"),'NV09 cannot be preferred as manager');
  assert.ok(!src.includes("R('NV10','ollama','gemma3:4b',()=>true)"),'NV10 cannot be manager fallback');
  assert.ok(src.includes("R('NV08','ollama','qwen3:8b',()=>true)"),'NV08 manager fallback preserved');
  assert.ok(src.includes('resourcePool:selectableManagerResources([])'));
  assert.ok(src.includes('const available=selectableResources(exclude);'),'Worker/reviewer pool remains original separate list');
});

test('#280 Manager-only Ollama time budget has bounded safe default, leaving Worker timeout separate',()=>{
  assert.strictEqual(normalizeManagerOllamaTimeout(undefined),45000);
  assert.strictEqual(normalizeManagerOllamaTimeout(''),45000);
  assert.strictEqual(normalizeManagerOllamaTimeout(3000),15000);
  assert.strictEqual(normalizeManagerOllamaTimeout(60000),60000);
  assert.strictEqual(normalizeManagerOllamaTimeout(600000),120000);
  const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
  assert.ok(src.includes('ollamaTimeoutMs:MANAGER_OLLAMA_TIMEOUT_MS'));
  assert.ok(src.includes('maxSameResourceAttempts:1'));
  assert.ok(src.includes('timeoutMs:ollamaTimeoutMs??OLLAMA_TIMEOUT_MS'));
});

test('#280 Manager timeout fails over after one aborted provider request, without retrying it twice',async()=>{
  const first={id:'NV09',provider:'fake',model:'local-large'};
  const second={id:'NV20',provider:'fake',model:'cloud-free'};
  const calls=[];
  const result=await invokeJsonWithFailover(first,'manager instruction',{
    resourcePool:[first,second],
    maxResources:2,
    maxSameResourceAttempts:1,
    invokeFn:async(resource)=>{
      calls.push(resource.id);
      if(resource.id==='NV09'){
        const e=new Error('This local model exceeded the manager-specific budget');
        e.name='AbortError';
        throw e;
      }
      return '{"status":"blocked","summary":"sample"}';
    },
  });
  assert.deepStrictEqual(calls,['NV09','NV20']);
  assert.strictEqual(result.resource.id,'NV20');
  assert.strictEqual(result.attempts,2);
  assert.strictEqual(result.failureLedger[0].class,'timeout');
});


test('#280 Ollama HTTP deadline aborts one pending request rather than leaving inference in flight',async()=>{
  let requests=0;
  let aborted=0;
  const fetchImpl=(_url,{signal}={})=>{
    requests++;
    assert.ok(signal instanceof AbortSignal);
    return new Promise((_resolve,reject)=>{
      signal.addEventListener('abort',()=>{
        aborted++;
        const error=new Error('The manager HTTP request was aborted');
        error.name='AbortError';
        reject(error);
      },{once:true});
    });
  };
  const started=Date.now();
  await assert.rejects(
    ()=>invokeOllamaChat('local-test','manager prompt',{fetchImpl,baseUrl:'http://127.0.0.1:11435',timeoutMs:1}),
    error=>error?.name==='AbortError',
  );
  assert.ok(Date.now()-started<4000,'Ollama HTTP abort must be bounded by the supplied deadline');
  assert.strictEqual(requests,1,'one HTTP request only');
  assert.strictEqual(aborted,1,'the pending HTTP request must receive exactly one abort');
});



test('Vietnamese title guard rejects English manager titles without canonical Work Order',()=>{
  assert.strictEqual(isVietnameseWorkTitle('Sửa lỗi Core'),true);
  assert.strictEqual(isVietnameseWorkTitle('Fix Core bug'),false);
  assert.throws(()=>validateManagerJobTitle({status:'continue',job:{title:'Fix Core bug'}},'manual objective'),/MANAGER_TITLE_NOT_VI/);
  assert.doesNotThrow(()=>validateManagerJobTitle({status:'continue',job:{title:'Fix Core bug'}},'GitHub autonomous coding issue #1799: [P0][CORE] Sửa lỗi tiêu đề'));
  assert.strictEqual(canonicalCodingJobTitle('manual objective','Fix Core bug'),'Công việc Coding');
  assert.strictEqual(canonicalCodingJobTitle('manual objective','Sửa lỗi API'),'Sửa lỗi API');
  assert.strictEqual(codingMergeCommitTitle(1800,'Fix Core bug'),'PR #1800 - Công việc Coding');
  assert.strictEqual(classifyAiFailure(new Error('MANAGER_TITLE_NOT_VI')),'output_contract');
});

test('GitHub API rate-limit backoff honors reset and ignores unrelated HTTP errors',()=>{
  const now=1_790_000_000_000;
  const resetSeconds=Math.floor((now+120_000)/1000);
  const limited=Object.assign(new Error('HTTP_403:API rate limit exceeded'),{
    status:403,
    url:'https://api.github.com/repos/newsdayads/tigeriq-ai-lab/pulls/1',
    rateLimitRemaining:'0',
    rateLimitReset:String(resetSeconds),
    retryAfter:null,
  });
  assert.strictEqual(githubApiRateLimitBackoffUntil(limited,now),resetSeconds*1000+1000);
  const secondary=Object.assign(new Error('HTTP_403:You have exceeded a secondary rate limit.'),{
    status:403,
    url:'https://api.github.com/repos/newsdayads/tigeriq-ai-lab/check-runs',
    rateLimitRemaining:'42',
    retryAfter:'90',
  });
  assert.strictEqual(githubApiRateLimitBackoffUntil(secondary,now),now+91_000);
  const unrelated=Object.assign(new Error('HTTP_403:forbidden'),{
    status:403,
    url:'https://api.github.com/repos/newsdayads/tigeriq-ai-lab/issues',
    rateLimitRemaining:'42',
  });
  assert.strictEqual(githubApiRateLimitBackoffUntil(unrelated,now),0);
  const provider=Object.assign(new Error('HTTP_429:rate limit'),{
    status:429,
    url:'https://generativelanguage.googleapis.com/v1beta/models/x',
    retryAfter:'120',
  });
  assert.strictEqual(githubApiRateLimitBackoffUntil(provider,now),0);
});

test('Coding Lane loop waits during GitHub API rate-limit backoff instead of hammering every tick',()=>{
  const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
  assert.ok(src.includes("let githubApiBackoffUntil=0"));
  assert.ok(src.includes("if(githubApiBackoffUntil>nowLoop)"));
  assert.ok(src.includes("await sleep(Math.min(60_000,githubApiBackoffUntil-nowLoop))"));
  assert.ok(src.includes("event:'CODING_GITHUB_RATE_LIMIT_BACKOFF'"));
  assert.ok(src.includes("e.rateLimitReset=res.headers.get('x-ratelimit-reset')"));
  assert.ok(src.includes("e.retryAfter=res.headers.get('retry-after')"));
});

test('canonical Vietnamese title inheritance',()=>{
  const title='[P0][CORE] Tăng tốc nhận việc GitHub xuống ≤5 giây';
  assert.strictEqual(canonicalWorkTitleFromObjective(`GitHub autonomous coding issue #1796: ${title}\nhttps://example.invalid`),title);
  assert.strictEqual(canonicalWorkTitleFromObjective(`GitHub autonomous coding retry 1/2 for issue #1796: ${title}\nhttps://example.invalid`),title);
  assert.strictEqual(canonicalWorkTitleFromObjective(`GitHub autonomous coding recovery after Source of Truth or engine update for issue #1796: ${title}\nhttps://example.invalid`),title);
  assert.strictEqual(canonicalCodingJobTitle(`GitHub autonomous coding issue #1796: ${title}`,'English fallback'),title);
  assert.strictEqual(canonicalCodingJobTitle('manual objective','Tên việc thủ công'),'Tên việc thủ công');
  assert.strictEqual(codingMergeCommitTitle(1800,title),`PR #1800 - ${title}`);
});

test('foundation bounded retry and autonomous repair',async(t)=>{
  await t.test('malformed JSON retries same NV once then fails over',async()=>{
    const calls=[];
    const invokeFn=async(r,prompt)=>{
      calls.push({id:r.id,prompt});
      if(calls.length<=2)return '{bad json';
      return '{"status":"blocked","summary":"ok"}';
    };
    const out=await invokeJsonWithFailover(nv11,'x'.repeat(40000),{resourcePool:[nv11,nv19],invokeFn,maxResources:2});
    assert.strictEqual(out.resource.id,'NV19');
    assert.strictEqual(out.attempts,3);
    assert.deepStrictEqual(calls.map(x=>x.id),['NV11','NV11','NV19']);
    assert.ok(calls[1].prompt.length<calls[0].prompt.length);
  });

  await t.test('outer markdown fence is stripped without mutating source literals',()=>{
    const source="const clean=String(text||'').replace(/```json|```/gi,'').trim();";
    const payload=JSON.stringify({summary:'ok',changes:[{path:'apps/tigeriq-core/core.mjs',content:source}]});
    const out=parseJsonObject(`\n\`\`\`json\n${payload}\n\`\`\`\n`);
    assert.strictEqual(out.changes[0].content,source);
  });

  await t.test('HTTP 413 retries same NV with a shrunken prompt',async()=>{
    const calls=[];
    const invokeFn=async(r,prompt)=>{
      calls.push({id:r.id,prompt});
      if(calls.length===1){const e=new Error('HTTP_413:payload too large');e.status=413;throw e;}
      return '{"status":"blocked","summary":"ok"}';
    };
    const out=await invokeJsonWithFailover(nv11,'x'.repeat(40000),{resourcePool:[nv11,nv19],invokeFn,maxResources:2});
    assert.strictEqual(out.resource.id,'NV11');
    assert.strictEqual(out.attempts,2);
    assert.deepStrictEqual(calls.map(x=>x.id),['NV11','NV11']);
    assert.ok(calls[1].prompt.length<calls[0].prompt.length);
  });

  await t.test('post-parse invalid changes retry same NV then fail over',async()=>{
    const calls=[];
    const invokeFn=async(r,prompt)=>{
      calls.push({id:r.id,prompt});
      if(calls.length<=2)return '{"summary":"bad","changes":[]}';
      return '{"summary":"ok","changes":[{"path":"tests/example.test.mjs","content":"ok"}]}';
    };
    const validateData=data=>{if(!Array.isArray(data.changes)||data.changes.length<1||data.changes.length>8)throw new Error('CODING_CHANGES_COUNT_INVALID')};
    const out=await invokeJsonWithFailover(nv11,'x'.repeat(40000),{resourcePool:[nv11,nv19],invokeFn,maxResources:2,validateData});
    assert.strictEqual(out.resource.id,'NV19');
    assert.strictEqual(out.attempts,3);
    assert.deepStrictEqual(calls.map(x=>x.id),['NV11','NV11','NV19']);
  });

  await t.test('scope validation remains fail-closed inside validator boundary',async()=>{
    let count=0;
    await assert.rejects(()=>invokeJsonWithFailover(nv11,'x',{resourcePool:[nv11,nv19],invokeFn:async()=>{count++;return '{"summary":"x","changes":[{"path":"bad","content":"x"}]}'},validateData:()=>{throw new Error('CODING_SCOPE_VIOLATION')}}),/CODING_SCOPE_VIOLATION/);
    assert.strictEqual(count,1);
  });

  await t.test('manager out-of-scope proposal retries/fails over instead of terminal blocking',async()=>{
    const canonical=['tests/coding-lane-ai-json-transport.test.mjs'];
    const calls=[];
    const invokeFn=async r=>{
      calls.push(r.id);
      if(r.id==='NV11')return '{"status":"continue","summary":"bad scope","job":{"title":"x","instruction":"x","paths":["tests/other-critical.test.mjs"]}}';
      return '{"status":"continue","summary":"ok","job":{"title":"x","instruction":"x","paths":["tests/coding-lane-ai-json-transport.test.mjs"]}}';
    };
    const out=await invokeJsonWithFailover(nv11,'manager',{resourcePool:[nv11,nv19],maxResources:2,invokeFn,validateData:d=>validateManagerJobPaths(d,canonical)});
    assert.strictEqual(out.resource.id,'NV19');
    assert.deepStrictEqual(calls,['NV11','NV11','NV19']);
    assert.strictEqual(classifyAiFailure(new Error('MANAGER_SCOPE_MISMATCH:apps/tigeriq-core/core.mjs')),'output_contract');
    assert.strictEqual(isRetryableAiError(new Error('MANAGER_SCOPE_MISMATCH:apps/tigeriq-core/core.mjs')),true);
  });

  await t.test('manager path validation stays fail-closed for unsafe paths',()=>{
    const canonical=['tests/coding-lane-ai-json-transport.test.mjs'];
    assert.throws(()=>validateManagerJobPaths({status:'continue',job:{paths:['../escape.mjs']}},canonical),/MANAGER_PATHS_INVALID/);
    assert.deepStrictEqual(validateManagerJobPaths({status:'continue',job:{paths:canonical}},canonical),canonical);
  });

  await t.test('out-of-scope protected manager output is repaired, never granted mutation authority',async()=>{
    const protectedPath='apps/tigeriq-core/shared-resource-lease.mjs';
    const inScope='tests/cline-safe-eval.test.mjs';
    const canonical=[inScope];
    const decision=paths=>({status:'continue',job:{paths}});
    assert.throws(()=>validateManagerJobPaths(decision([protectedPath]),canonical),/MANAGER_SCOPE_MISMATCH/);
    assert.throws(()=>validateManagerJobPaths(decision([protectedPath]),[protectedPath]),/DENY_CONTROL_PLANE_MUTATION/);
    const calls=[];
    const out=await invokeJsonWithFailover(nv11,'manager',{resourcePool:[nv11,nv19],maxResources:2,
      invokeFn:async res=>{
        calls.push(res.id);
        return JSON.stringify(decision([res.id==='NV19'?inScope:protectedPath]));
      },
      validateData:value=>validateManagerJobPaths(value,canonical),
    });
    assert.strictEqual(out.resource.id,'NV19');
    assert.deepStrictEqual(calls,['NV11','NV11','NV19']);
  });

  await t.test('default failover can reach the sixth eligible coding provider',async()=>{
    const pool=Array.from({length:6},(_,i)=>({id:`NV${i+11}`,provider:'fake',model:String(i)}));
    const calls=[];
    const out=await invokeJsonWithFailover(pool[0],'x',{resourcePool:pool,invokeFn:async r=>{calls.push(r.id);if(r.id!=='NV16')return '{bad json';return '{"status":"blocked","summary":"ok"}';}});
    assert.strictEqual(out.resource.id,'NV16');
    assert.deepStrictEqual(calls.map(x=>x),['NV11','NV11','NV12','NV12','NV13','NV13','NV14','NV14','NV15','NV15','NV16']);
  });

  await t.test('HTTP 429 skips the limited provider immediately and fails over',async()=>{
    const calls=[];
    const invokeFn=async(r)=>{
      calls.push(r.id);
      if(r.id!=='NV13'){const e=new Error('HTTP_429:rate');e.status=429;throw e;}
      return '{"decision":"approve","summary":"ok","issues":[]}';
    };
    const out=await invokeJsonWithFailover(nv11,'review',{resourcePool:[nv11,nv19,nv13],invokeFn,maxResources:3});
    assert.strictEqual(out.resource.id,'NV13');
    assert.deepStrictEqual(calls,['NV11','NV19','NV13']);
    assert.deepStrictEqual(out.failureLedger.map(x=>x.class),['rate_limit','rate_limit']);
  });

  await t.test('mixed output failures and 429 become OUTPUT_CONTRACT_EXHAUSTED, not resource wait',async()=>{
    const calls=[];
    const invokeFn=async(r)=>{
      calls.push(r.id);
      if(r.id==='NV19'){const e=new Error('HTTP_429:rate');e.status=429;throw e;}
      return '{bad json';
    };
    await assert.rejects(()=>invokeJsonWithFailover(nv11,'x',{resourcePool:[nv11,nv13,nv19],invokeFn,maxResources:3}),e=>{
      assert.strictEqual(e.code,'OUTPUT_CONTRACT_EXHAUSTED');
      assert.deepStrictEqual(e.detail.failureLedger.map(x=>x.class),['output_contract','output_contract','output_contract','output_contract','rate_limit']);
      assert.strictEqual(isResourceTransientError(e),false);
      return true;
    });
    assert.deepStrictEqual(calls,['NV11','NV11','NV13','NV13','NV19']);
  });

  await t.test('all providers unavailable produce resource wait classification with cooldown evidence',async()=>{
    const invokeFn=async()=>{const e=new Error('HTTP_429:rate');e.status=429;throw e;};
    await assert.rejects(()=>invokeJsonWithFailover(nv11,'x',{resourcePool:[nv11,nv19],invokeFn,maxResources:2}),e=>{
      assert.strictEqual(e.code,'AI_RESOURCES_UNAVAILABLE');
      assert.strictEqual(isResourceTransientError(e),true);
      assert.strictEqual(e.detail.failureLedger.length,2);
      assert.ok(e.detail.failureLedger.every(x=>x.class==='rate_limit'&&Date.parse(x.cooldownUntil)>Date.now()));
      const excluded=activeProviderCooldownIds({detail:e.detail},Date.now());
      assert.deepStrictEqual(excluded.sort(),['NV11','NV19']);
      return true;
    });
  });

  await t.test('failure classifier separates output errors from provider exhaustion',()=>{
    assert.strictEqual(classifyAiFailure(Object.assign(new Error('HTTP_429:rate'),{status:429})),'rate_limit');
    assert.strictEqual(classifyAiFailure(new Error('JSON_OBJECT_INVALID:bad')),'output_contract');
    assert.strictEqual(classifyAiFailure(new Error('EMPTY_RESPONSE')),'invalid_response');
  });

  await t.test('non-retryable error does not fail over',async()=>{
    let count=0;
    await assert.rejects(()=>invokeJsonWithFailover(nv11,'x',{resourcePool:[nv11,nv19],invokeFn:async()=>{count++;throw new Error('POLICY_DENIED')}}),/POLICY_DENIED/);
    assert.strictEqual(count,1);
  });

  await t.test('excluded implementer can never become reviewer',async()=>{
    const out=await invokeJsonWithFailover(nv11,'x',{exclude:['NV11'],resourcePool:[nv11,nv19],invokeFn:async(r)=>`{"decision":"approve","summary":"${r.id}","issues":[]}`});
    assert.strictEqual(out.resource.id,'NV19');
  });

  await t.test('restart recovery classifies orphaned PR states fail closed',()=>{
    const job={status:'waiting_ci',pr_number:1105,branch:'tigeriq/nv17/job'};
    assert.deepStrictEqual(restartRecoveryDecision(job,{state:'closed',merged:false}),{action:'fail',code:'CODING_RESTART_PR_CLOSED',prNumber:1105});
    assert.deepStrictEqual(restartRecoveryDecision(job,{state:'open',merged:false}),{action:'queue',code:'CODING_RESTART_RESUME_PR_OPEN',prNumber:1105});
    assert.deepStrictEqual(restartRecoveryDecision(job,{state:'closed',merged:true,merged_at:'2026-09-20T00:00:00Z'}),{action:'done',code:'CODING_RESTART_PR_ALREADY_MERGED',prNumber:1105});
    assert.deepStrictEqual(restartRecoveryDecision({status:'running',pr_number:null,branch:null},null),{action:'queue',code:'CODING_RESTART_REQUEUE_PRE_BRANCH',prNumber:null});
    assert.strictEqual(restartRecoveryDecision({status:'running',pr_number:null,branch:'tigeriq/nv12/job'},null).code,'CODING_RESTART_RESUME_IDENTITY_INCOMPLETE');
    assert.strictEqual(restartRecoveryDecision({...job,pr_number:null},null).code,'CODING_RESTART_RESUME_IDENTITY_INCOMPLETE');
    assert.strictEqual(restartRecoveryDecision({...job,status:'done'},{state:'closed'}).action,'ignore');
  });

  await t.test('restart recovery rearms stale AI_RESOURCES_BUSY wait but preserves other resource waits',async()=>{
    assert.deepStrictEqual(restartWaitingResourceDecision({status:'waiting_resource',failure:{code:'AI_RESOURCES_BUSY'}}),{action:'queue',code:'CODING_RESTART_REQUEUE_STALE_AI_BUSY'});
    assert.deepStrictEqual(restartWaitingResourceDecision({status:'waiting_resource',failure:JSON.stringify({code:'AI_RESOURCES_BUSY'})}),{action:'queue',code:'CODING_RESTART_REQUEUE_STALE_AI_BUSY'});
    assert.deepStrictEqual(restartWaitingResourceDecision({status:'waiting_resource',failure:{code:'AI_RESOURCES_UNAVAILABLE'}}),{action:'ignore',code:'CODING_RESTART_PRESERVE_RESOURCE_WAIT'});
    assert.deepStrictEqual(restartWaitingResourceDecision({status:'waiting_resource',failure:{code:'NO_IMPLEMENTER_AVAILABLE'}}),{action:'ignore',code:'CODING_RESTART_PRESERVE_RESOURCE_WAIT'});
    const job={id:'job-busy',objective_id:'obj-busy',status:'waiting_resource',failure:{code:'AI_RESOURCES_BUSY'},next_attempt_at:'2099-01-01T00:00:00Z'};
    const calls=[];
    const db={async query(sql,params=[]){
      calls.push({sql,params});
      if(sql.startsWith('select * from tigeriq_coding_jobs'))return{rows:[job],rowCount:1};
      if(sql.includes("status='queued'"))return{rows:[],rowCount:1};
      return{rows:[],rowCount:1};
    }};
    const out=await recoverAfterCodingRestart({db,fetchPr:async()=>{throw new Error('PR_FETCH_NOT_EXPECTED')}});
    assert.deepStrictEqual(out,{requeued:1,completed:0,failed:0,deferred:0});
    assert.ok(calls.some(x=>x.sql.includes("status='queued'")&&x.sql.includes("waiting_resource")));
    assert.ok(calls.some(x=>x.sql.includes('Restart recovery')===false&&x.sql.includes("tigeriq_coding_objectives set status='active'")));
  });

  await t.test('restart recovery terminalizes a stale waiting_ci closed PR and frees the lane',async()=>{
    const job={id:'job-stale',objective_id:'obj-stale',status:'waiting_ci',pr_number:1105,branch:'tigeriq/nv17/job',created_at:'2026-09-19T00:00:00Z'};
    const calls=[];
    const db={async query(sql,params=[]){
      calls.push({sql,params});
      if(sql.startsWith('select * from tigeriq_coding_jobs'))return{rows:[job],rowCount:1};
      if(sql.startsWith("update tigeriq_coding_jobs set status='failed'"))return{rows:[],rowCount:1};
      return{rows:[],rowCount:1};
    }};
    const out=await recoverAfterCodingRestart({db,fetchPr:async number=>({number,state:'closed',merged:false})});
    assert.deepStrictEqual(out,{requeued:0,completed:0,failed:1,deferred:0});
    assert.ok(calls.some(x=>x.sql.includes("status='failed'")&&String(x.params[1]).includes('CODING_RESTART_PR_CLOSED')));
    assert.ok(calls.some(x=>x.sql.includes("tigeriq_coding_objectives set status='blocked'")));
  });

  await t.test('restart recovery requeues an open PR with preserved resume identity',async()=>{
    const job={id:'job-open',objective_id:'obj-open',status:'review',pr_number:1200,branch:'tigeriq/nv12/job-open',created_at:'2026-09-19T00:00:00Z'};
    const calls=[];
    const db={async query(sql,params=[]){
      calls.push({sql,params});
      if(sql.startsWith('select * from tigeriq_coding_jobs'))return{rows:[job],rowCount:1};
      if(sql.startsWith("update tigeriq_coding_jobs set status='queued'"))return{rows:[],rowCount:1};
      return{rows:[],rowCount:1};
    }};
    const out=await recoverAfterCodingRestart({db,fetchPr:async number=>({number,state:'open',merged:false})});
    assert.deepStrictEqual(out,{requeued:1,completed:0,failed:0,deferred:0});
    assert.ok(calls.some(x=>x.sql.includes("status='queued'")));
    assert.ok(calls.some(x=>x.sql.includes("tigeriq_coding_objectives set status='active'")));
  });

  await t.test('restart recovery requeues a running pre-branch job without terminalizing the objective',async()=>{
    const job={id:'job-prebranch',objective_id:'obj-prebranch',status:'running',pr_number:null,branch:null,created_at:'2026-09-24T03:15:00Z'};
    const calls=[];
    const db={async query(sql,params=[]){
      calls.push({sql,params});
      if(sql.startsWith('select * from tigeriq_coding_jobs'))return{rows:[job],rowCount:1};
      if(sql.startsWith("update tigeriq_coding_jobs set status='queued'"))return{rows:[],rowCount:1};
      return{rows:[],rowCount:1};
    }};
    const out=await recoverAfterCodingRestart({db,fetchPr:async()=>{throw new Error('must not fetch PR')}});
    assert.deepStrictEqual(out,{requeued:1,completed:0,failed:0,deferred:0});
    assert.ok(calls.some(x=>x.sql.includes("status='queued'")));
    assert.ok(calls.some(x=>String(x.params?.[1]||'').includes('pre-branch generation')));
    assert.ok(!calls.some(x=>x.sql.includes("status='failed'")));
  });

  await t.test('closed unmerged PR reconciles immediately',()=>{
    assert.throws(()=>assertPrOpenState({number:7,state:'closed',merged:false}),e=>e.code==='PR_CLOSED_UNMERGED'&&e.detail.number===7);
    assert.strictEqual(assertPrOpenState({number:8,state:'open',merged:false}),true);
  });

  await t.test('retry classifier covers malformed JSON and transport failures',()=>{
    assert.strictEqual(isRetryableAiError(new Error('JSON_OBJECT_INVALID:unterminated string')),true);
    assert.strictEqual(isRetryableAiError(new Error('CODING_CHANGES_COUNT_INVALID')),true);
    assert.strictEqual(isRetryableAiError(new Error('CODING_COMPACT_EDIT_INVALID')),true);
    assert.strictEqual(isRetryableAiError(new Error('CODING_COMPACT_EDIT_OLD_NOT_FOUND')),true);
    const e413=new Error('HTTP_413:payload too large');e413.status=413;
    assert.strictEqual(isRetryableAiError(e413),true);
    const e429=new Error('rate');e429.status=429;
    assert.strictEqual(isRetryableAiError(e429),true);
    assert.strictEqual(isRetryableAiError(new Error('CODING_SCOPE_VIOLATION')),false);
    assert.strictEqual(isRetryableAiError(new Error('POLICY_DENIED')),false);
  });

  await t.test('prompt shrink is deterministic and bounded',()=>{
    const p='A'.repeat(50000)+'TAIL';
    const out=shrinkAiPrompt(p,18000);
    assert.ok(out.length<19000);
    assert.ok(out.includes('MODEL_CONTEXT_REDUCED'));
    assert.ok(out.endsWith('TAIL'));
  });

  await t.test('generation retry preserves full prompt tail instead of shrinking existing-file context',async()=>{
    const prompt='CURRENT FILES:\nFILE apps/large.mjs\n'+'A'.repeat(25000)+'\nTAIL_SENTINEL\nReturn ONLY JSON {"summary":"short","changes":[{"path":"exact allowed path","content":"complete replacement UTF-8 file content"}]}.';
    const calls=[];
    const invokeFn=async(_resource,nextPrompt)=>{
      calls.push(nextPrompt);
      if(calls.length===1)throw new Error('CODING_CHANGES_COUNT_INVALID');
      return '{"summary":"ok","changes":[{"path":"tests/new.test.mjs","content":"ok"}]}';
    };
    const validateData=data=>{if(!Array.isArray(data.changes)||data.changes.length<1)throw new Error('CODING_CHANGES_COUNT_INVALID')};
    await invokeJsonWithFailover(nv11,prompt,{resourcePool:[nv11],invokeFn,maxResources:1,validateData,shrinkPrompt:preserveGenerationPrompt});
    assert.strictEqual(calls.length,2);
    assert.strictEqual(calls[1],prompt);
    assert.ok(calls[1].includes('TAIL_SENTINEL'));
    assert.ok(calls[1].length>18000);
  });

  await t.test('CI_GATES_FAILED repairs and reruns the same gate loop',async()=>{
    let waits=0;let repairs=0;const waiting=[];
    const result=await runGateWithRepair({
      waitFn:async()=>{
        waits++;
        if(waits===1){const e=new Error('CI_GATES_FAILED');e.code='CI_GATES_FAILED';e.detail={states:[{name:'CI Verify',status:'completed',conclusion:'failure'}]};throw e;}
        return {sha:'abc',state:'passed'};
      },
      repairFn:async({repairCycle,evidence})=>{repairs++;assert.strictEqual(repairCycle,1);assert.ok(evidence[0].includes('CI Verify'));},
      onWaiting:async x=>waiting.push(x.reason),
      maxRepairCycles:3,
      timeoutRetries:1,
    });
    assert.strictEqual(result.sha,'abc');
    assert.strictEqual(waits,2);
    assert.strictEqual(repairs,1);
    assert.deepStrictEqual(waiting,['failed']);
  });

  await t.test('CI_GATES_TIMEOUT retries once then blocks with evidence',async()=>{
    let waits=0;
    await assert.rejects(()=>runGateWithRepair({
      waitFn:async()=>{waits++;const e=new Error('CI_GATES_TIMEOUT');e.code='CI_GATES_TIMEOUT';throw e;},
      repairFn:async()=>{throw new Error('repair must not run for timeout');},
      maxRepairCycles:3,
      timeoutRetries:1,
    }),e=>e.code==='CI_GATES_TIMEOUT'&&e.detail.timeoutRetries===1);
    assert.strictEqual(waits,2);
  });

  await t.test('CI repair budget is finite',async()=>{
    let waits=0;let repairs=0;
    await assert.rejects(()=>runGateWithRepair({
      waitFn:async()=>{waits++;const e=new Error('CI_GATES_FAILED');e.code='CI_GATES_FAILED';e.detail={states:[{name:'CI Verify',status:'completed',conclusion:'failure'}]};throw e;},
      repairFn:async()=>{repairs++;},
      maxRepairCycles:3,
      timeoutRetries:1,
    }),e=>e.code==='CI_GATE_REPAIR_EXHAUSTED'&&e.detail.repairCycles===3);
    assert.strictEqual(repairs,3);
    assert.strictEqual(waits,4);
  });

  await t.test('non-CI failure is not converted into repair',async()=>{
    let repairs=0;
    await assert.rejects(()=>runGateWithRepair({
      waitFn:async()=>{const e=new Error('CODING_SCOPE_VIOLATION');e.code='CODING_SCOPE_VIOLATION';throw e;},
      repairFn:async()=>{repairs++;},
    }),/CODING_SCOPE_VIOLATION/);
    assert.strictEqual(repairs,0);
  });

  await t.test('retryable provider exhaustion becomes bounded WAITING_RESOURCE',()=>{
    const first=resourceWaitPlan({retryCount:0,startedAt:'2026-09-13T00:00:00.000Z',nowMs:Date.parse('2026-09-13T00:00:10.000Z')});
    assert.strictEqual(first.wait,true);
    assert.strictEqual(first.retryCount,1);
    assert.strictEqual(first.delayMs,30000);
    const exhausted=resourceWaitPlan({retryCount:6,startedAt:'2026-09-13T00:00:00.000Z',nowMs:Date.parse('2026-09-13T00:10:00.000Z')});
    assert.strictEqual(exhausted.wait,false);
  });

  await t.test('resource transient classifier stays fail-closed for policy errors',()=>{
    assert.strictEqual(isResourceTransientError(new Error('EMPTY_RESPONSE')),false);
    assert.strictEqual(isResourceTransientError(new Error('NO_INDEPENDENT_REVIEWER_AVAILABLE')),true);
    assert.strictEqual(isResourceTransientError(new Error('POLICY_DENIED')),false);
    assert.strictEqual(isResourceTransientError(new Error('CODING_SCOPE_VIOLATION')),false);
  });

  await t.test('scope leases serialize overlapping mutations but allow independent files',()=>{
    assert.strictEqual(codingPathsOverlap(['apps/a.mjs'],['apps/a.mjs']),true);
    assert.strictEqual(codingPathsOverlap(['apps/core/'],['apps/core/a.mjs']),true);
    assert.strictEqual(codingPathsOverlap(['apps/a.mjs'],['apps/b.mjs']),false);
  });

  await t.test('temporary all-provider busy is a resource wait condition',()=>{
    const e=new Error('AI_RESOURCES_BUSY');e.code='AI_RESOURCES_BUSY';
    assert.strictEqual(isResourceTransientError(e),true);
  });

  await t.test('manager provider exhaustion is deferred with bounded persistent retry',()=>{
    const e=new Error('AI_RESOURCES_UNAVAILABLE');e.code='AI_RESOURCES_UNAVAILABLE';
    const now=Date.parse('2026-09-24T04:40:00.000Z');
    const first=managerResourceFailurePlan(e,{resource_retry_count:0,resource_retry_started_at:null},now);
    assert.strictEqual(first.transient,true);
    assert.strictEqual(first.wait,true);
    assert.strictEqual(first.retryCount,1);
    assert.strictEqual(first.delayMs,30000);
    const exhausted=managerResourceFailurePlan(e,{resource_retry_count:6,resource_retry_started_at:'2026-09-24T04:30:00.000Z'},now);
    assert.strictEqual(exhausted.transient,true);
    assert.strictEqual(exhausted.wait,false);
    const hard=managerResourceFailurePlan(new Error('POLICY_DENIED'),{},now);
    assert.strictEqual(hard.transient,false);
    assert.strictEqual(hard.wait,false);
  });

  await t.test('active provider cooldown polls without consuming job retry budget',()=>{
    const now=Date.parse('2026-09-24T05:02:43.000Z');
    const failure={detail:{failureLedger:[
      {class:'rate_limit',resourceId:'NV11',cooldownUntil:'2026-09-24T05:32:43.000Z'},
      {class:'rate_limit',resourceId:'NV12',cooldownUntil:'2026-09-24T05:25:34.000Z'},
      {class:'provider_unavailable',resourceId:'NV15',cooldownUntil:'2026-09-24T05:03:00.000Z'},
    ]}};
    const plan=providerCooldownPollPlan(failure,now,120000);
    assert.strictEqual(plan.wait,true);
    assert.strictEqual(plan.delayMs,120000);
    assert.strictEqual(plan.nextAttemptAt,'2026-09-24T05:04:43.000Z');
    assert.strictEqual(plan.cooldownUntil,'2026-09-24T05:25:34.000Z');
    assert.deepStrictEqual(plan.resourceIds.sort(),['NV11','NV12']);
    assert.ok(!plan.resourceIds.includes('NV15'));
    assert.strictEqual(providerCooldownPollPlan(failure,Date.parse('2026-09-24T05:40:00.000Z')).wait,false);
  });

  await t.test('job failover keeps retry count stable while excluded provider cooldown is active',()=>{
    const src=require('node:fs').readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
    assert.ok(src.includes("providerCooldownPollPlan(current.failure)"));
    assert.ok(src.includes("WAITING_RESOURCE_COOLDOWN retry"));
    assert.ok(src.includes("preservedRetryCount:Math.max(0,Number(preservedCount)||0)"));
  });

  await t.test('cooldown wait persists valid rate-limit evidence across repeated polls',()=>{
    const prior={detail:{failureLedger:[
      {class:'rate_limit',resourceId:'NV11',cooldownUntil:'2026-09-24T05:38:48.000Z'},
      {class:'provider_unavailable',resourceId:'NV15',cooldownUntil:'2026-09-24T05:20:00.000Z'},
    ]}};
    const plan=providerCooldownPollPlan(prior,Date.parse('2026-09-24T05:10:00.000Z'),120000);
    const waiting=cooldownWaitFailure({message:'NO_IMPLEMENTER_AVAILABLE',code:null,detail:null},prior,plan,5);
    assert.deepStrictEqual(waiting.detail.failureLedger,[{class:'rate_limit',resourceId:'NV11',cooldownUntil:'2026-09-24T05:38:48.000Z'}]);
    assert.strictEqual(waiting.cooldownWait.preservedRetryCount,5);
    assert.deepStrictEqual(activeProviderCooldownIds(waiting,Date.parse('2026-09-24T05:12:00.000Z')),['NV11']);
    const again=providerCooldownPollPlan(waiting,Date.parse('2026-09-24T05:12:00.000Z'),120000);
    assert.strictEqual(again.wait,true);
    assert.strictEqual(again.nextAttemptAt,'2026-09-24T05:14:00.000Z');
  });

  await t.test('manager tick persists retry gate instead of hot-looping transient provider failure',()=>{
    const src=require('node:fs').readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
    assert.ok(src.includes("next_attempt_at is null or next_attempt_at<=now()"));
    assert.ok(src.includes("WAITING_RESOURCE_MANAGER retry"));
    assert.ok(src.includes("resource_retry_started_at=coalesce(resource_retry_started_at,now())"));
  });

  await t.test('large coding files are isolated into bounded generation batches',()=>{
    const files=[
      {path:'apps/large.mjs',content:'x'.repeat(12000)},
      {path:'apps/small.mjs',content:'a'.repeat(1000)},
      {path:'tests/small.test.mjs',content:'b'.repeat(1000)},
    ];
    const batches=partitionGenerationFiles(files,9000);
    assert.deepStrictEqual(batches.map(batch=>batch.map(x=>x.path)),[
      ['apps/large.mjs'],
      ['apps/small.mjs','tests/small.test.mjs'],
    ]);
  });

  await t.test('compact generation output is bounded at the provider request layer',()=>{
    const edits='Return ONLY compact JSON {"summary":"short","edits":[{"path":"exact allowed path","search":"old","replace":"new"}]}.';
    const changes='Return ONLY JSON {"summary":"short","changes":[{"path":"exact allowed path","content":"complete replacement UTF-8 file content"}]}.';
    assert.strictEqual(codingOutputTokenLimit(edits),2200);
    assert.strictEqual(codingOutputTokenLimit(changes),2600);
    assert.strictEqual(codingOutputTokenLimit('manager prompt'),8000);
    assert.strictEqual(codingOutputTokenLimit('manager prompt',8192),8192);
  });

  await t.test('generation context includes empty new files and fails closed on absent paths',()=>{
    const prompt='TASK: x\nCURRENT FILES:\nFILE apps/existing.mjs\nexport const x=1;\n\n---\n\nFILE tests/new.test.mjs\n\nReturn ONLY JSON {"summary":"short","changes":[{"path":"exact allowed path","content":"complete replacement UTF-8 file content"}]}.';
    assert.strictEqual(assertGenerationContextPaths(prompt,['apps/existing.mjs','tests/new.test.mjs']),true);
    assert.throws(()=>assertGenerationContextPaths(prompt,['tests/missing.test.mjs']),/CODING_GENERATION_CONTEXT_PATH_MISSING/);
  });

  await t.test('Core health gate rejects unhealthy, limited, cooled-down or busy API resources',()=>{
    const now=Date.parse('2026-09-24T02:30:00Z');
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ONLINE',work_state:'IDLE',status:'IDLE',quota_state:{usable:true}},now),true);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'READY',work_state:'ON_DEMAND',status:'ON_DEMAND',quota_state:{usable:true}},now),true);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ERROR',work_state:'ERROR',status:'ERROR'},now),false);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ONLINE',work_state:'IDLE',status:'RATE_LIMITED'},now),false);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ONLINE',work_state:'IDLE',status:'IDLE',quota_state:{usable:false}},now),false);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ONLINE',work_state:'BUSY',status:'BUSY',current_job_id:'JOB-1'},now),false);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ONLINE',work_state:'IDLE',status:'IDLE',cooldown_until:'2026-09-24T02:31:00Z'},now),false);
    assert.strictEqual(coreResourceStateEligible({enabled:true,health_state:'ONLINE',work_state:'IDLE',status:'IDLE',cooldown_until:'2026-09-24T02:29:00Z'},now),true);
  });

  await t.test('Coding Manager ranks healthy 4s resource ahead of 60s error-prone resource',()=>{
    const now=Date.parse('2026-10-07T10:00:00Z');
    const slow={
      resource_id:'res:ollama:slow',employee_id:'NV09',provider:'ollama',model:'local',
      enabled:true,credential_state:'LOCAL',health_state:'ONLINE',work_state:'IDLE',
      cost_tier:'LOCAL',capabilities:['coding'],last_latency_ms:60000,
      success_count:2,failure_count:3,quota_state:{known:true,usable:true,remainingRatio:1},
      functionalEvidence:{lastSuccessAt:'2026-10-07T09:59:00Z',lastFailureAt:'2026-10-07T09:58:00Z',failureStreak:1},
      taskStats:{coding_manager:{success:2,failure:3,avg_latency_ms:60000,retries:2,failovers:1}},
    };
    const fast={
      resource_id:'res:nvidia:fast',employee_id:'NV20',provider:'nvidia',model:'cloud',
      enabled:true,credential_state:'READY',health_state:'ONLINE',work_state:'IDLE',
      cost_tier:'FREE',capabilities:['coding'],last_latency_ms:4000,
      success_count:10,failure_count:0,quota_state:{known:true,usable:true,remainingRatio:1},
      functionalEvidence:{lastSuccessAt:'2026-10-07T09:59:30Z',lastFailureAt:null,failureStreak:0},
      taskStats:{coding_manager:{success:10,failure:0,avg_latency_ms:4000,retries:0,failovers:0}},
    };
    const ranked=rankCodingManagerResources([slow,fast],{nowMs:now});
    assert.strictEqual(ranked.chosen.employeeId,'NV20');
    const slowScore=ranked.candidates.find(x=>x.employeeId==='NV09')?.score;
    const fastScore=ranked.candidates.find(x=>x.employeeId==='NV20')?.score;
    assert.ok(Number(slowScore)>Number(fastScore));
  });

  await t.test('Coding Manager consumes Core task performance and recent functional evidence',()=>{
    const now=Date.parse('2026-10-07T10:00:00Z');
    const health={
      byEmployee:new Map([['NV09',{
        resource_id:'res:ollama:nv09',employee_id:'NV09',provider:'ollama',model:'local',
        health_state:'ONLINE',work_state:'IDLE',credential_state:'LOCAL',capabilities:['coding'],
        quota_state:{known:true,usable:true,remainingRatio:0.8},last_latency_ms:12000,
      }]]),
      performanceByResourceTask:new Map([['res:ollama:nv09:coding',{success:7,failure:1,avg_latency_ms:9000,retries:1,failovers:0}]]),
      functionalByEmployee:new Map([['NV09',{lastSuccessAt:'2026-10-07T09:59:30Z',lastFailureAt:'2026-10-07T09:55:00Z',failureStreak:0}]]),
    };
    const input=codingManagerRankingInput({id:'NV09',provider:'ollama',model:'local'},{nowMs:now,health});
    assert.strictEqual(input.taskStats.coding_manager.avg_latency_ms,9000);
    assert.strictEqual(input.functionalEvidence.lastSuccessAt,'2026-10-07T09:59:30Z');
    assert.ok(input.capabilities.includes('coding'));
    assert.ok(input.capabilities.includes('general'));
  });

  await t.test('Coding Manager keeps live Core general/review resources eligible for coding-manager role',()=>{
    const now=Date.parse('2026-10-07T14:20:00Z');
    const health={
      byEmployee:new Map([
        ['NV20',{
          resource_id:'res:nvidia:nv20',employee_id:'NV20',provider:'nvidia',model:'cloud',
          enabled:true,health_state:'ONLINE',work_state:'IDLE',credential_state:'READY',
          capabilities:['general','reasoning','review'],cost_tier:'FREE',last_latency_ms:1200,
          success_count:100,failure_count:0,quota_state:{known:false,usable:true}
        }],
        ['NV09',{
          resource_id:'res:ollama:nv09',employee_id:'NV09',provider:'ollama',model:'local',
          enabled:true,health_state:'ONLINE',work_state:'ON_DEMAND',credential_state:'LOCAL',
          capabilities:['coding_local'],cost_tier:'LOCAL',last_latency_ms:41000,
          success_count:16,failure_count:7,quota_state:{known:false,usable:true}
        }]
      ]),
      performanceByResourceTask:new Map(),
      functionalByEmployee:new Map(),
    };
    const nv20=codingManagerRankingInput({id:'NV20',provider:'nvidia',model:'cloud'},{nowMs:now,health});
    const nv09=codingManagerRankingInput({id:'NV09',provider:'ollama',model:'local'},{nowMs:now,health});
    assert.ok(nv20.capabilities.includes('coding'));
    assert.ok(nv20.capabilities.includes('general'));
    assert.ok(nv09.capabilities.includes('coding'));
    assert.ok(nv09.capabilities.includes('general'));
    const ranked=rankCodingManagerResources([nv09,nv20],{nowMs:now});
    assert.strictEqual(ranked.chosen.employeeId,'NV20');
  });

  await t.test('Coding Manager selection no longer contains blind round-robin',()=>{
    const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
    assert.ok(src.includes('rankCodingManagerResources(inputs,{nowMs})'));
    assert.ok(!src.includes('available[rr%available.length]'));
    assert.ok(!src.includes('let rr=0'));
    assert.ok(src.includes("process.env.TIGERIQ_CORE_HOST?.trim()||'127.0.0.1'"));
    assert.ok(!src.includes("process.env.TIGERIQ_CORE_HOST?.trim()||HOST"));
  });

  await t.test('production runJob persists implementer before long generation',()=>{
    const src=require('node:fs').readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
    assert.ok(src.includes("set employee_id=$2,status='running'"));
    assert.ok(src.indexOf("set employee_id=$2,status='running'")<src.indexOf('generated=await generateChanges'));
  });

  await t.test('existing branch and PR are resumable identity',()=>{
    assert.strictEqual(shouldResumeExistingPr({branch:'tigeriq/nv12/job',pr_number:722}),true);
    assert.strictEqual(shouldResumeExistingPr({branch:'',pr_number:722}),false);
    assert.strictEqual(shouldResumeExistingPr({branch:'tigeriq/nv12/job',pr_number:null}),false);
  });
  await t.test('stale compact patch errors are refreshable on the same PR',()=>{
    assert.strictEqual(isRefreshableCompactPatchError(new Error('CODING_COMPACT_EDIT_OLD_NOT_FOUND')),true);
    assert.strictEqual(isRefreshableCompactPatchError(new Error('CODING_COMPACT_EDIT_OLD_NOT_UNIQUE')),true);
    assert.strictEqual(isRefreshableCompactPatchError(new Error('CODING_SCOPE_VIOLATION')),false);
  });

  await t.test('compact repair applies one exact unique snippet only',()=>{
    const path='apps/tigeriq-core/core.mjs';
    const edits=[{path,old:'JSON.stringify(stateData)',new:'stateData'}];
    assert.strictEqual(validateCompactEdits(edits,[path]),true);
    assert.strictEqual(applyCompactEdits('before JSON.stringify(stateData) after',edits),'before stateData after');
    assert.throws(()=>applyCompactEdits('JSON.stringify(stateData) + JSON.stringify(stateData)',edits),/CODING_COMPACT_EDIT_OLD_NOT_UNIQUE/);
  });

  await t.test('local generation context preserves the full existing file tail for safe compact expansion',()=>{
    const content='HEAD\n'+'.'.repeat(60000)+'\nTAIL';
    const context=buildLocalFileContext([{path:'apps/large.mjs',content}]);
    assert.ok(context.includes('FILE apps/large.mjs'));
    assert.ok(context.includes('TAIL'));
    assert.ok(context.length>60000);
  });

  await t.test('model path placeholder is retryable output-contract noise, not a real scope violation',()=>{
    const error=()=>validateCompactEdits([{path:'exact allowed path',old:'a',new:'b'}],['apps/tigeriq-core/core.mjs']);
    assert.throws(error,/CODING_COMPACT_EDIT_PATH_PLACEHOLDER/);
    assert.strictEqual(isRetryableAiError(new Error('CODING_COMPACT_EDIT_PATH_PLACEHOLDER')),true);
  });

  await t.test('compact repair remains fail-closed outside allowed scope',()=>{
    assert.throws(()=>validateCompactEdits([{path:'docs/SECURITY.md',old:'a',new:'b'}],['apps/tigeriq-core/core.mjs']),/CODING_SCOPE_VIOLATION/);
    assert.throws(()=>validateCompactEdits([{path:'apps/tigeriq-core/core.mjs',old:'same',new:'same'}],['apps/tigeriq-core/core.mjs']),/CODING_COMPACT_EDIT_INVALID/);
  });

  await t.test('multiple compact edits on one file are order-independent and reject overlap',()=>{
    const path='apps/tigeriq-core/core.mjs';
    const edits=[{path,old:'alpha',new:'A-LONG'},{path,old:'gamma',new:'G'}];
    assert.strictEqual(validateCompactEdits(edits,[path]),true);
    assert.strictEqual(applyCompactEdits('alpha beta gamma',edits),'A-LONG beta G');
    assert.strictEqual(applyCompactEdits('alpha beta gamma',[...edits].reverse()),'A-LONG beta G');
    assert.throws(()=>applyCompactEdits('abcdef',[{path,old:'abc',new:'x'},{path,old:'bcd',new:'y'}]),/CODING_COMPACT_EDIT_OVERLAP/);
    assert.throws(()=>validateCompactEdits([{path,old:'alpha',new:'A'},{path,old:'alpha',new:'B'}],[path]),/CODING_COMPACT_EDIT_DUPLICATE/);
    assert.strictEqual(validateCompactEdits([{path,old:'alpha',new:'A'},{path:'tests/other.mjs',old:'beta',new:'B'}],[path,'tests/other.mjs']),true);
  });
  await t.test('gate evidence is concise and machine-usable',()=>{
    const issues=gateFailureIssues({message:'CI_GATES_FAILED',detail:{states:[{name:'CI Verify',status:'completed',conclusion:'failure'},{name:'Queue Hygiene Verify',status:'completed',conclusion:'success'}]}});
    assert.ok(Array.isArray(issues));
    assert.ok(issues.includes('CI Verify: failure (completed)'));
  });
});
test('manager preflight retires stale terminal source objectives before AI scheduling',()=>{
  let completedError=null;
  try{assertSourceWorkOrderExecutable({number:2796,state:'closed',state_reason:'completed',body:'TIGERIQ_EXECUTABLE=true'},2796)}
  catch(error){completedError=error}
  assert.ok(completedError);
  assert.strictEqual(completedError.detail.stateReason,'completed');
  assert.deepStrictEqual(codingObjectiveSourcePreflightDecision(completedError),{action:'complete',code:'SOURCE_WORK_ORDER_COMPLETED'});

  let cancelledError=null;
  try{assertSourceWorkOrderExecutable({number:2800,state:'closed',state_reason:'not_planned',body:'TIGERIQ_EXECUTABLE=true'},2800)}
  catch(error){cancelledError=error}
  assert.deepStrictEqual(codingObjectiveSourcePreflightDecision(cancelledError),{action:'block',code:'SOURCE_WORK_ORDER_NO_LONGER_EXECUTABLE'});

  assert.deepStrictEqual(
    codingObjectiveSourcePreflightDecision(Object.assign(new Error('SOURCE_WORK_ORDER_LOOKUP_FAILED'),{code:'SOURCE_WORK_ORDER_LOOKUP_FAILED'})),
    {action:'defer',code:'SOURCE_WORK_ORDER_LOOKUP_FAILED'},
  );

  const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
  const selectAt=src.indexOf("const o=q.rows[0];if(!o)return;");
  const preflightAt=src.indexOf('await assertCanonicalSourceWorkOrderExecutable(o.objective);',selectAt);
  const managerAt=src.indexOf('let manager=pickManagerResource();if(!manager)return',selectAt);
  assert.ok(selectAt>=0&&preflightAt>selectAt&&managerAt>preflightAt);
  assert.ok(src.includes("status='completed',summary=$2,next_attempt_at=null"));
  assert.ok(src.includes("status='blocked',summary=$2,next_attempt_at=null"));
  assert.ok(src.includes("next_attempt_at=now()+interval '30 seconds'"));
});

test('in-process stale-running watchdog is bounded and fail-closed',async t=>{
  const stale={id:'CODE-stale',status:'running',started_at:'2026-09-27T00:00:00.000Z',branch:null,pr_number:null,stale_recovery_count:0};
  const now=Date.parse('2026-09-27T00:20:00.000Z');

  await t.test('stale pre-branch + executable source requeues exactly once',()=>{
    assert.deepStrictEqual(
      staleRunningRecoveryDecision(stale,{nowMs:now,staleMs:60000,maxRequeues:1,sourceExecutable:true}),
      {action:'queue',code:'CODING_STALE_REQUEUE_PRE_BRANCH',ageMs:1200000},
    );
    assert.deepStrictEqual(
      staleRunningRecoveryDecision({...stale,stale_recovery_count:1},{nowMs:now,staleMs:60000,maxRequeues:1,sourceExecutable:true}),
      {action:'fail',code:'CODING_STALE_RUNNING_RETRY_EXHAUSTED',ageMs:1200000},
    );
  });

  await t.test('stale pre-branch + non-executable source terminalizes',()=>{
    assert.deepStrictEqual(
      staleRunningRecoveryDecision(stale,{nowMs:now,staleMs:60000,maxRequeues:1,sourceExecutable:false}),
      {action:'fail',code:'SOURCE_WORK_ORDER_NO_LONGER_EXECUTABLE',ageMs:1200000},
    );
  });

  await t.test('healthy, non-running, and active lease are never reclaimed',()=>{
    assert.strictEqual(staleRunningRecoveryDecision({...stale,started_at:'2026-09-27T00:19:30.000Z'},{nowMs:now,staleMs:60000}).action,'ignore');
    assert.strictEqual(staleRunningRecoveryDecision({...stale,status:'waiting_ci'},{nowMs:now,staleMs:60000}).code,'CODING_STALE_NOT_RUNNING');
    assert.strictEqual(staleRunningRecoveryDecision(stale,{nowMs:now,staleMs:60000,active:true}).code,'CODING_STALE_ACTIVE_LEASE');
  });

  await t.test('existing PR delegates to restart recovery identity rules',()=>{
    const job={...stale,branch:'tigeriq/nv09/job',pr_number:42};
    const decision=staleRunningRecoveryDecision(job,{nowMs:now,staleMs:60000,pr:{state:'open',merged:false}});
    assert.strictEqual(decision.action,'queue');
    assert.strictEqual(decision.code,'CODING_RESTART_RESUME_PR_OPEN');
    assert.strictEqual(decision.prNumber,42);
  });

  await t.test('DB recovery uses CAS and never reclaims active in-memory lease',async()=>{
    const queries=[];
    const row={...stale,objective_id:'OBJ-1',objective:'GitHub autonomous coding issue #2068: test'};
    const db={query:async(sql,args=[])=>{
      queries.push({sql,args});
      if(sql.startsWith('select j.*'))return{rows:[row]};
      return{rowCount:1,rows:[]};
    }};
    const activeOut=await recoverStaleRunningJobs({db,activeIds:new Set([row.id]),nowMs:now,staleMs:60000,fetchIssue:async()=>({state:'open',body:'TIGERIQ_EXECUTABLE=true'})});
    assert.strictEqual(activeOut.requeued,0);
    assert.strictEqual(activeOut.ignored,1);
    assert.strictEqual(queries.some(q=>q.sql.startsWith("update tigeriq_coding_jobs set status='queued'")),false);

    queries.length=0;
    const recovered=await recoverStaleRunningJobs({db,activeIds:new Set(),nowMs:now,staleMs:60000,maxRequeues:1,fetchIssue:async()=>({state:'open',body:'TIGERIQ_EXECUTABLE=true'})});
    assert.strictEqual(recovered.requeued,1);
    const update=queries.find(q=>q.sql.startsWith("update tigeriq_coding_jobs set status='queued'"));
    assert.ok(update);
    assert.ok(update.sql.includes("status='running' and started_at=$2 and stale_recovery_count=$3"));
  });

  await t.test('runtime A8 canary is namespaced, same-process, and self-cleaning',async()=>{
    const queries=[];
    const emitted=[];
    const db={query:async(sql,args=[])=>{
      queries.push({sql,args});
      if(sql.startsWith('select id,status,failure from tigeriq_coding_jobs')){
        return{rows:[{id:'CODE-CANARY-A8-2068',status:'failed',failure:{code:'SOURCE_WORK_ORDER_NO_LONGER_EXECUTABLE'}}]};
      }
      return{rowCount:1,rows:[]};
    }};
    const armed=await armStaleRunningRuntimeCanary({db,nowMs:now,staleMs:60000});
    assert.strictEqual(armed.armed,true);
    assert.strictEqual(armed.sourceIssue,2068);
    assert.strictEqual(armed.jobId,'CODE-CANARY-A8-2068');
    assert.ok(Date.parse(armed.startedAt)<=now-65000);
    assert.ok(queries.some(q=>q.sql.startsWith('insert into tigeriq_coding_objectives')));
    assert.ok(queries.some(q=>q.sql.startsWith('insert into tigeriq_coding_jobs')));

    const settled=await settleStaleRunningRuntimeCanary({db,pid:4242,emit:(entry)=>emitted.push(entry)});
    assert.strictEqual(settled.pass,true);
    assert.strictEqual(settled.evidence.pid,4242);
    assert.strictEqual(settled.evidence.priorState,'running');
    assert.strictEqual(settled.evidence.terminalState,'failed');
    assert.strictEqual(settled.evidence.reason,'SOURCE_WORK_ORDER_NO_LONGER_EXECUTABLE');
    assert.strictEqual(emitted[0].event,'CODING_STALE_RUNNING_CANARY_PASS');
    assert.ok(queries.filter(q=>q.sql.startsWith('delete from tigeriq_coding_jobs')).length>=2);
    assert.ok(queries.filter(q=>q.sql.startsWith('delete from tigeriq_coding_objectives')).length>=2);

    const cleaned=await cleanupStaleRunningRuntimeCanary({db});
    assert.strictEqual(cleaned.cleaned,true);
  });

  await t.test('production loop wires bounded watchdog and A8 canary before claiming more work',()=>{
    const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
    const recoverAt=src.indexOf('recoverStaleRunningJobs({activeIds:active,nowMs})');
    const settleAt=src.indexOf('settleStaleRunningRuntimeCanary()');
    const managerAt=src.indexOf('await managerTick()');
    const claimAt=src.indexOf('const j=await claimJob()');
    assert.ok(src.includes('armStaleRunningRuntimeCanary({nowMs:staleRuntimeCanaryStartedAt})'));
    assert.ok(recoverAt>=0&&settleAt>recoverAt&&managerAt>settleAt&&claimAt>managerAt);
    assert.ok(src.includes("event:'CODING_STALE_RUNNING_CANARY_PASS'"));
    assert.ok(src.includes("event:'CODING_STALE_RUNNING_CANARY_FAIL'"));
    assert.ok(src.includes("started_at=now(),attempts=attempts+1"));
  });
});

test('Gemini internal 429 exhaustion still fails over to next provider',async()=>{
  const gemini={id:'NV12',provider:'gemini',model:'gemini-test'};
  const backup={id:'NV13',provider:'fake',model:'backup'};
  const calls=[];
  const invokeFn=async r=>{
    calls.push(r.id);
    if(r.id==='NV12'){const e=new Error('HTTP_429 RESOURCE_EXHAUSTED');e.status=429;e.geminiRetryExhausted=true;throw e;}
    return '{"status":"blocked","summary":"backup-ok"}';
  };
  const out=await invokeJsonWithFailover(gemini,'x',{resourcePool:[gemini,backup],invokeFn,maxResources:2});
  assert.strictEqual(out.resource.id,'NV13');
  assert.deepStrictEqual(calls,['NV12','NV13']);
});


test('review changes execute repair then a fresh gate/review cycle before approval',async()=>{
  assert.deepStrictEqual(
    reviewReworkDecision({decision:'changes_requested',issues:['fix exact-head evidence']},0,{maxCycles:3}),
    {action:'repair',issues:['fix exact-head evidence'],nextStatus:'waiting_ci'},
  );
  const events=[];
  const reviews=[
    {decision:'changes_requested',issues:['fix exact-head evidence']},
    {decision:'approve',issues:[]},
  ];
  const result=await runReviewReworkLifecycle({
    maxCycles:3,
    waitGatesFn:async({reviewCycle})=>{
      events.push('gates:'+reviewCycle);
      return {sha:'head-'+reviewCycle};
    },
    onGatesPassed:async({reviewCycle,gates})=>events.push('gates_passed:'+reviewCycle+':'+gates.sha),
    reviewFn:async({reviewCycle,gates})=>{
      events.push('review:'+reviewCycle+':'+gates.sha);
      return reviews[reviewCycle];
    },
    repairFn:async({reviewCycle,gates,issues})=>{
      events.push('repair:'+reviewCycle+':'+gates.sha+':'+issues.join(','));
    },
    onWaitingCi:async({reviewCycle})=>events.push('waiting_ci:'+reviewCycle),
  });
  assert.strictEqual(result.review.decision,'approve');
  assert.strictEqual(result.gates.sha,'head-1');
  assert.deepStrictEqual(events,[
    'gates:0',
    'gates_passed:0:head-0',
    'review:0:head-0',
    'repair:0:head-0:fix exact-head evidence',
    'waiting_ci:0',
    'gates:1',
    'gates_passed:1:head-1',
    'review:1:head-1',
  ]);

  await assert.rejects(
    ()=>runReviewReworkLifecycle({
      maxCycles:1,
      waitGatesFn:async()=>({sha:'head-final'}),
      reviewFn:async()=>({decision:'changes_requested',issues:['still wrong']}),
      repairFn:async()=>{throw new Error('repair must not run after final unresolved review');},
    }),
    /REVIEW_CHANGES_UNRESOLVED/,
  );
});

test('runJob wires authoritative GitHub context into generation, review, and repairs',()=>{
  const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
  const run=src.slice(src.indexOf('async function runJob'),src.indexOf('async function failJob'));
  assert.ok(run.includes("generateChanges(worker,j,'main',[],cooldownExcludes,canonicalObjective,generatedGithubContext)"));
  assert.ok(run.includes("generateAndWriteRepair(worker,j,branch,[\`CI gate failure on same PR #\${pr.number}\`,...evidence],cooldownExcludes,mutationAuth,canonicalObjective,freshContext)"));
  assert.ok(run.includes("reviewPr(reviewer,j,diff,worker.id,cooldownExcludes,canonicalObjective,reviewGithubContext)"));
  assert.ok(run.includes("generateAndWriteRepair(worker,j,branch,issues,cooldownExcludes,mutationAuth,canonicalObjective,repairGithubContext)"));
});

test('bounded authoritative GitHub context is opt-in and fail-closed',async t=>{
  const objective=[
    'GitHub autonomous coding issue #1954: [P1][CODING-LANE] Live GitHub context',
    'REQUIRES_LIVE_GITHUB_CONTEXT=true',
    'PARENT=#1947',
    'DEPENDS_ON=#1959',
    'Review PR #1964 before merge.',
  ].join('\n');

  await t.test('marker parses bounded refs, excludes source issue, and materializes issue/PR facts',async()=>{
    assert.strictEqual(requiresLiveGithubContext(objective),true);
    assert.strictEqual(sourceIssueNumberFromObjective(objective),1954);
    assert.deepStrictEqual(extractLiveGithubContextRefs(objective),[1947,1959,1964]);
    const calls=[];
    const issues={
      1947:{number:1947,title:'Parent',state:'open',state_reason:null,updated_at:'2026-09-26T01:00:00Z'},
      1959:{number:1959,title:'Dependency',state:'closed',state_reason:'completed',updated_at:'2026-09-26T02:00:00Z'},
      1964:{number:1964,title:'PR issue facade',state:'closed',state_reason:null,updated_at:'2026-09-26T03:00:00Z',pull_request:{url:'x'}},
    };
    const context=await loadAuthoritativeGithubContext(objective,{
      fetchIssue:async number=>{calls.push(`issue:${number}`);return issues[number]},
      fetchPr:async number=>{calls.push(`pr:${number}`);return {number,head:{sha:'abc123'}}},
    });
    assert.deepStrictEqual(calls,['issue:1947','issue:1959','issue:1964','pr:1964']);
    assert.strictEqual(context.entries.length,3);
    assert.deepStrictEqual(context.entries[2],{
      number:1964,kind:'pr',title:'PR issue facade',state:'closed',state_reason:null,
      updated_at:'2026-09-26T03:00:00Z',head_sha:'abc123',
    });
    assert.match(context.fingerprint,/^[0-9a-f]{64}$/);
    const block=formatAuthoritativeGithubContext(context);
    assert.ok(block.includes('AUTHORITATIVE_GITHUB_CONTEXT'));
    assert.ok(block.includes('FINGERPRINT='));
    assert.ok(block.includes('"number":1964'));
  });

  await t.test('missing required ref fails closed before any mutation path can use it',async()=>{
    await assert.rejects(
      ()=>loadAuthoritativeGithubContext(objective,{
        fetchIssue:async number=>number===1959?null:{number,title:'x',state:'open',updated_at:'x'},
        fetchPr:async number=>({number,head:{sha:'abc'}}),
      }),
      error=>error?.code==='LIVE_GITHUB_CONTEXT_UNAVAILABLE',
    );
  });

  await t.test('state change invalidates generation-time context',async()=>{
    const base={entries:[{number:1947,kind:'issue',title:'Parent',state:'open',state_reason:null,updated_at:'2026-09-26T01:00:00Z',head_sha:null}]};
    const changed={entries:[{number:1947,kind:'issue',title:'Parent',state:'closed',state_reason:'completed',updated_at:'2026-09-26T02:00:00Z',head_sha:null}]};
    assert.strictEqual(assertLiveGithubContextFresh(base,base),true);
    assert.throws(()=>assertLiveGithubContextFresh(base,changed),/LIVE_GITHUB_CONTEXT_STALE/);
  });

  await t.test('no marker preserves legacy behavior and performs zero GitHub fetches',async()=>{
    let calls=0;
    const legacy='GitHub autonomous coding issue #2000: legacy task\nPARENT=#1947';
    assert.strictEqual(requiresLiveGithubContext(legacy),false);
    assert.deepStrictEqual(extractLiveGithubContextRefs(legacy),[]);
    const context=await loadAuthoritativeGithubContext(legacy,{
      fetchIssue:async()=>{calls++;throw new Error('must not call')},
      fetchPr:async()=>{calls++;throw new Error('must not call')},
    });
    assert.strictEqual(context,null);
    assert.strictEqual(calls,0);
  });

  await t.test('reference extraction is deterministic and capped at sixteen',()=>{
    const refs=Array.from({length:20},(_,i)=>`#${3000+i}`).join(' ');
    const many=`GitHub autonomous coding issue #2999: cap test\nREQUIRES_LIVE_GITHUB_CONTEXT=true\n${refs}`;
    const out=extractLiveGithubContextRefs(many);
    assert.strictEqual(out.length,16);
    assert.deepStrictEqual(out,[3000,3001,3002,3003,3004,3005,3006,3007,3008,3009,3010,3011,3012,3013,3014,3015]);
  });
});


test('AST Micro-Context selects referenced JS symbols and preserves file markers',()=>{
  const fillerA=Array.from({length:120},(_,i)=>`export const unrelatedA${i} = ${i};`).join('\n');
  const fillerB=Array.from({length:120},(_,i)=>`export const unrelatedB${i} = ${i};`).join('\n');
  const files=[
    {path:'apps/a.mjs',content:`export function targetThing(x){\n  return helperThing(x)+1;\n}\n\n${fillerA}`},
    {path:'apps/b.mjs',content:`export function helperThing(x){\n  return x*2;\n}\n\n${fillerB}`}
  ];
  const out=codingMicroContext(files,'Change targetThing and helperThing safely',12000);
  assert.strictEqual(out.telemetry.fallbackReason,null);
  assert.ok(out.context.includes('FILE apps/a.mjs'));
  assert.ok(out.context.includes('FILE apps/b.mjs'));
  assert.ok(out.context.includes('targetThing'));
  assert.ok(out.context.includes('helperThing'));
  assert.ok(out.telemetry.charsAfter<out.telemetry.charsBefore);
  assert.ok(out.telemetry.symbolsSelected.includes('targetThing'));
  assert.ok(out.telemetry.dependencyEdges.some(x=>x.symbol==='helperThing'));
});

test('AST Micro-Context fails safe to full source for unsupported language or no target symbol',()=>{
  const md=[{path:'docs/a.md',content:'alpha\nbeta\ngamma'}];
  const unsupported=codingMicroContext(md,'change alpha',1000);
  assert.strictEqual(unsupported.telemetry.fallbackReason,'UNSUPPORTED_LANGUAGE');
  assert.strictEqual(unsupported.context, 'FILE docs/a.md\nalpha\nbeta\ngamma');

  const js=[{path:'apps/a.mjs',content:'export const x=1;\n// tail must remain'}];
  const noSymbol=codingMicroContext(js,'',1000);
  assert.strictEqual(noSymbol.telemetry.fallbackReason,'NO_TARGET_SYMBOL');
  assert.ok(noSymbol.context.includes('// tail must remain'));
});


test('Micro-Context telemetry summary is bounded and does not expose source text',()=>{
  const reduced=formatMicroContextTelemetry({
    fallbackReason:null,
    charsBefore:12000,
    charsAfter:2400,
    symbolsSelected:['targetThing','helperThing'],
    dependencyEdges:[{path:'apps/a.mjs',symbol:'targetThing',reason:'request-symbol'}],
  });
  assert.strictEqual(reduced,'MICRO_CONTEXT charsBefore=12000 charsAfter=2400 fallback=NONE symbols=2 edges=1');
  assert.ok(!reduced.includes('targetThing'));
  assert.ok(!reduced.includes('apps/a.mjs'));

  const fallback=formatMicroContextTelemetry({
    fallbackReason:'UNSUPPORTED_LANGUAGE',
    charsBefore:300,
    charsAfter:300,
    symbolsSelected:[],
    dependencyEdges:[],
  });
  assert.strictEqual(fallback,'MICRO_CONTEXT charsBefore=300 charsAfter=300 fallback=UNSUPPORTED_LANGUAGE symbols=0 edges=0');
});


test('coding issue status snapshot returns one bounded objective and latest job',async()=>{
  const db={async query(sql,params){
    if(sql.includes('from tigeriq_coding_objectives'))return {rows:[{id:'CODEOBJ-1',status:'active',summary:'MICRO_CONTEXT charsBefore=100 charsAfter=40 fallback=NONE symbols=1 edges=0',current_pr:123,target_head:'a'.repeat(40),updated_at:'2026-10-05T00:00:00Z'}]};
    if(sql.includes('from tigeriq_coding_jobs'))return {rows:[{id:'CODE-1',status:'blocked',employee_id:'NV17',reviewer_employee_id:'NV11',branch:'tigeriq/nv17/code-x',pr_number:123,head_sha:'b'.repeat(40),result:{summary:'MICRO_CONTEXT charsBefore=100 charsAfter=40 fallback=NONE symbols=1 edges=0'},failure:{message:'NO_AI_RESOURCE_AVAILABLE'},completed_at:'2026-10-05T00:01:00Z'}]};
    throw new Error('unexpected query');
  }};
  const out=await codingIssueStatusSnapshot(db,4190);
  assert.equal(out.issueNumber,4190);
  assert.equal(out.objective.id,'CODEOBJ-1');
  assert.match(out.objective.summary,/MICRO_CONTEXT/);
  assert.equal(out.job.reviewer,'NV11');
  assert.equal(out.job.prNumber,123);
  assert.equal(out.job.failureMessage,'NO_AI_RESOURCE_AVAILABLE');
});


import {validateJobScope,assertIndependentReviewApproval,codingOwnerReviewWaiver,formatCodingOwnerReviewPolicy,formatOwnerReviewWaiverArtifact,runOwnerWaivedAcceptance,assertCodingReviewAcceptance} from '../apps/tigeriq-coding-lane/coding-lane.mjs';
const waiverRepo={owner:'newsdayads',repo:'tigeriq-ai-lab',fullName:'newsdayads/tigeriq-ai-lab',isSource:true};
const waiverSha='a'.repeat(40);
const waiverReceiptUrl='https://github.com/newsdayads/tigeriq-ai-lab/pull/9001#issuecomment-123';
const waiverReceipt=({gates})=>({id:123,url:waiverReceiptUrl,targetHead:gates.sha});

test('Owner review waiver is trusted source policy for canonical TigerIQ only, not a job text flag',()=>{
  const waiver=codingOwnerReviewWaiver(waiverRepo,{mode:'owner_waiver'});
  assert.strictEqual(waiver.kind,'owner_waiver');
  assert.strictEqual(codingOwnerReviewWaiver({...waiverRepo,fullName:'newsdayads/tigeriq-media',isSource:false},{mode:'owner_waiver'}),null);
  assert.strictEqual(codingOwnerReviewWaiver({...waiverRepo,isSource:false},{mode:'owner_waiver'}),null);
  for(const mode of ['required','approve','OWNER_WAIVER=true','untrusted']){
    assert.strictEqual(codingOwnerReviewWaiver(waiverRepo,{mode,objective:'OWNER_WAIVER=true'}),null);
  }
  assert.ok(formatCodingOwnerReviewPolicy(waiver).includes('absence of a reviewer is not a blocker'));
  assert.strictEqual(formatCodingOwnerReviewPolicy(null),'');
});

test('Owner waiver acceptance waits exact-head CI and persists a real-shaped receipt without fabricating approval',async()=>{
  const events=[];
  const waiver=codingOwnerReviewWaiver(waiverRepo,{mode:'owner_waiver'});
  const result=await runOwnerWaivedAcceptance({
    waiver,
    waitGatesFn:async()=>{events.push('ci');return {state:'passed',sha:waiverSha};},
    onGatesPassed:async()=>events.push('ci_passed'),
    recordWaiverFn:async({gates})=>{events.push('receipt');return waiverReceipt({gates});},
    reviewFn:()=>{throw Error('independent review must not be invoked');},
  });
  assert.deepStrictEqual(events,['ci','ci_passed','receipt']);
  assert.strictEqual(result.review.kind,'owner_waiver');
  assert.strictEqual(result.review.decision,undefined);
  assert.strictEqual(result.review.targetHead,waiverSha);
  assert.strictEqual(result.review.receiptUrl,waiverReceiptUrl);
});

test('Owner waiver cannot turn CI failure, pending gates or an invalid head into acceptance',async()=>{
  const waiver=codingOwnerReviewWaiver(waiverRepo,{mode:'owner_waiver'});
  let recorded=0;
  for(const gates of [{state:'waiting',sha:waiverSha},{state:'failed',sha:waiverSha},{state:'passed',sha:'not-a-commit'}]){
    await assert.rejects(runOwnerWaivedAcceptance({waiver,waitGatesFn:async()=>gates,recordWaiverFn:async()=>{recorded++;return {};}}),/CI_REQUIRED/);
  }
  await assert.rejects(runOwnerWaivedAcceptance({waiver,waitGatesFn:async()=>{throw Error('CI_ACTUAL_FAILED');},recordWaiverFn:async()=>{recorded++;return {};}}),/CI_ACTUAL_FAILED/);
  assert.strictEqual(recorded,0);
});

test('Owner waiver requires an exact-head same-repository comment receipt and authentic authority',async()=>{
  const waiver=codingOwnerReviewWaiver(waiverRepo,{mode:'owner_waiver'});
  for(const receipt of [null,{}, {id:123,url:waiverReceiptUrl,targetHead:'b'.repeat(40)}, {id:123,url:'https://github.com/foreign/repo/pull/1#issuecomment-123',targetHead:waiverSha}]){
    await assert.rejects(runOwnerWaivedAcceptance({waiver,waitGatesFn:async()=>({state:'passed',sha:waiverSha}),recordWaiverFn:async()=>receipt}),/RECEIPT_REQUIRED/);
  }
  await assert.rejects(runOwnerWaivedAcceptance({waiver:{...waiver,authority:'WORKER_PROMPT'},waitGatesFn:async()=>({state:'passed',sha:waiverSha}),recordWaiverFn:waiverReceipt}),/WAIVER_INVALID/);
});

test('Owner waiver artifact says waived, never independent approve, and rejects a forged scope',()=>{
  const waiver=codingOwnerReviewWaiver(waiverRepo,{mode:'owner_waiver'});
  const artifact=formatOwnerReviewWaiverArtifact({implementerId:'NV09',targetHead:waiverSha,waiver});
  assert.ok(artifact.includes('REVIEW_MODE=OWNER_WAIVER'));
  assert.ok(artifact.includes('INDEPENDENT_REVIEW=NOT_PERFORMED_OWNER_WAIVED'));
  assert.ok(!artifact.includes('DECISION=approve')&&!artifact.includes('INDEPENDENT_REVIEW=PASS'));
  assert.throws(()=>formatOwnerReviewWaiverArtifact({implementerId:'NV09',targetHead:waiverSha,waiver:{...waiver,repository:'foreign/repo'}}),/WAIVER_INVALID/);
});

test('Owner waiver merge fence rejects stale head and revocation; independent mode keeps reviewer identity',()=>{
  const prior=process.env.TIGERIQ_CODING_REVIEW_POLICY;
  try{
    process.env.TIGERIQ_CODING_REVIEW_POLICY='owner_waiver';
    const waiver=codingOwnerReviewWaiver(waiverRepo);
    const review={kind:'owner_waiver',authority:waiver.authority,reference:waiver.reference,targetHead:waiverSha,receiptUrl:waiverReceiptUrl};
    const args={repository:waiverRepo,implementerId:'NV09',reviewerId:null,targetHead:waiverSha,expectedHead:waiverSha,review};
    assert.strictEqual(assertCodingReviewAcceptance(args),true);
    assert.throws(()=>assertCodingReviewAcceptance({...args,expectedHead:'b'.repeat(40)}),/HEAD_STALE/);
    assert.throws(()=>assertCodingReviewAcceptance({...args,repository:{...waiverRepo,fullName:'foreign/repo'}}),/REVOKED_OR_INVALID/);
    process.env.TIGERIQ_CODING_REVIEW_POLICY='required';
    assert.throws(()=>assertCodingReviewAcceptance(args),/REVOKED_OR_INVALID/);
    assert.throws(()=>assertCodingReviewAcceptance({...args,review:{decision:'approve'},reviewerId:'NV09'}),/REVIEWER_IMPLEMENTER_COLLISION/);
    assert.strictEqual(assertCodingReviewAcceptance({...args,review:{decision:'approve'},reviewerId:'NV11'}),true);
  }finally{if(prior===undefined)delete process.env.TIGERIQ_CODING_REVIEW_POLICY;else process.env.TIGERIQ_CODING_REVIEW_POLICY=prior;}
});

// Execute the actual runJob source with controlled external boundaries. This
// tests the production wiring, not a second implementation of its state flow.
async function runOwnerWaiverWiringCase({foreign=false,ciError=false,staleHead=false,revoke=false,resume=false}={}){
  const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
  const actual=src.slice(src.indexOf('async function runJob(j)'),src.indexOf('async function failJob'));
  const calls=[];
  const worker={id:'NV09',provider:'ollama'};
  const repo=foreign?{...waiverRepo,fullName:'newsdayads/tigeriq-media',repo:'tigeriq-media',isSource:false}:waiverRepo;
  const path='apps/revenue-lab/apify-website-audit/README.md';
  const job={id:'CODE-UNIT',objective_id:'CODEOBJ-UNIT',paths:[path],target_employee_id:'NV09',...(resume?{pr_number:9001,branch:'unit/owner-waiver',head_sha:waiverSha}:{})};
  const deps={
    pool:{query:async(sql,params)=>{calls.push({kind:'db',sql,params});return {rows:sql.includes('select objective')?[{objective:'issue #2293: bounded source-only documentation'}]:[]};}},
    refreshCoreResourceHealth:async()=>{},
    codingCiRepairMode,
    codingP0CanaryApplies:()=>false,codingStepPacketFromInstruction:()=>null,
    resolveCodingRepository:()=>repo,targetRepositoryFromObjective:()=>'',codingOwnerReviewWaiver,
    controlPlaneRepairIntent:()=>({}),loadAuthoritativeGithubContext:async()=>null,
    requiresLiveGithubContext:()=>false,shouldResumeExistingPr:()=>resume,
    assertLiveGithubContextFresh:()=>{},assertExecutionPlaneMutationPaths:()=>{},
    activeProviderCooldownIds:()=>[],selectableResources:()=>[worker],
    selectCodingWorker:(available)=>available[0],
    pickResource:()=>{calls.push({kind:'pickReviewer'});return null;},
    generateChanges:async()=>{calls.push({kind:'generate'});return {resource:worker,payload:{summary:'source-only change',changes:[{path,content:'bounded documentation'}]}};},
    validateJobScope,assertCanonicalSourceWorkOrderExecutable:async()=>calls.push({kind:'sourcePreflight'}),
    mainSha:async()=>waiverSha,branchName:()=> 'unit/owner-waiver',
    createBranch:async()=>calls.push({kind:'branch'}),writeFile:async()=>calls.push({kind:'write'}),
    openPr:async()=>({number:9001}),
    runGateWithRepair,waitGates:async()=>{calls.push({kind:'ci'});if(ciError)throw Error('CI_ACTUAL_FAILED');return {state:'passed',sha:waiverSha};},
    generateAndWriteRepair:async()=>{throw Error('unexpected repair');},
    runOwnerWaivedAcceptance,persistOwnerReviewWaiverArtifact:async(_number,data)=>{calls.push({kind:'waiver',artifact:formatOwnerReviewWaiverArtifact(data)});return {id:123,url:waiverReceiptUrl,targetHead:data.targetHead};},
    runReviewReworkLifecycle,ghRepo:async()=>({state:'open',draft:false,merged:false}),assertPrOpenState,
    ghTextRepo:async()=>'',reviewPr:async()=>{throw Error('independent review called');},
    persistIndependentReviewArtifact:async()=>{throw Error('independent artifact called');},
    assertCodingReviewAcceptance,assertIndependentReviewApproval,headSha:async()=>{if(revoke)process.env.TIGERIQ_CODING_REVIEW_POLICY='required';return staleHead?'b'.repeat(40):waiverSha;},
    AUTO_MERGE:true,mergePr:async(_n,sha)=>{calls.push({kind:'merge',sha});return {merged:true};},
    reconcileExistingPrBranch:async()=>({branch:'unit/owner-waiver',number:9001,headSha:waiverSha}),contextFor:async()=>[],
  };
  const run=Function(...Object.keys(deps),actual+';return runJob;')(...Object.values(deps));
  try{return {result:await run(job),calls};}catch(error){return {error,calls};}
}

test('Actual runJob with only NV09 skips reviewer selection and merges after CI plus Owner waiver receipt',async()=>{
  const prior=process.env.TIGERIQ_CODING_REVIEW_POLICY;
  try{
    process.env.TIGERIQ_CODING_REVIEW_POLICY='owner_waiver';
    const out=await runOwnerWaiverWiringCase();
    assert.ifError(out.error);
    assert.strictEqual(out.result.merge.merged,true);
    assert.ok(!out.calls.some(x=>x.kind==='pickReviewer'));
    const kinds=out.calls.map(x=>x.kind);
    assert.ok(kinds.indexOf('ci')<kinds.indexOf('waiver')&&kinds.indexOf('waiver')<kinds.indexOf('merge'));
    const terminal=out.calls.find(x=>x.kind==='db'&&x.sql.includes('result=$4'));
    assert.strictEqual(terminal.params[1],'done');
    assert.strictEqual(JSON.parse(terminal.params[3]).review.kind,'owner_waiver');
    assert.strictEqual(JSON.parse(terminal.params[3]).review.decision,undefined);
  }finally{if(prior===undefined)delete process.env.TIGERIQ_CODING_REVIEW_POLICY;else process.env.TIGERIQ_CODING_REVIEW_POLICY=prior;}
});

test('Actual runJob does not waive foreign-repository review and cannot merge on CI failure or stale head',async()=>{
  const prior=process.env.TIGERIQ_CODING_REVIEW_POLICY;
  try{
    process.env.TIGERIQ_CODING_REVIEW_POLICY='owner_waiver';
    for(const options of [{foreign:true},{ciError:true},{staleHead:true},{revoke:true}]){
      process.env.TIGERIQ_CODING_REVIEW_POLICY='owner_waiver';
      const out=await runOwnerWaiverWiringCase(options);
      assert.ok(out.error);
      assert.ok(!out.calls.some(x=>x.kind==='merge'));
      assert.ok(!out.calls.some(x=>x.kind==='db'&&x.sql.includes('result=$4')&&x.params?.[1]==='done'));
    }
  }finally{if(prior===undefined)delete process.env.TIGERIQ_CODING_REVIEW_POLICY;else process.env.TIGERIQ_CODING_REVIEW_POLICY=prior;}
});

test('Actual runJob resumes an existing open PR without requiring a reviewer or regenerating its source',async()=>{
  const prior=process.env.TIGERIQ_CODING_REVIEW_POLICY;
  try{
    process.env.TIGERIQ_CODING_REVIEW_POLICY='owner_waiver';
    const out=await runOwnerWaiverWiringCase({resume:true});
    assert.ifError(out.error);
    assert.strictEqual(out.result.merge.merged,true);
    assert.ok(!out.calls.some(x=>['pickReviewer','generate','branch','write'].includes(x.kind)));
    assert.ok(out.calls.some(x=>x.kind==='waiver'));
  }finally{if(prior===undefined)delete process.env.TIGERIQ_CODING_REVIEW_POLICY;else process.env.TIGERIQ_CODING_REVIEW_POLICY=prior;}
});

test('snapshot retains canonical unfinished objectives older than the recent history',async()=>{
  const recent=Array.from({length:20},(_,i)=>({id:'recent-'+i,status:'blocked',created_at:new Date(200000-i*1000).toISOString()}));
  const archived={id:'canonical-old',status:'blocked',summary:'OUTPUT_CONTRACT_EXHAUSTED',created_at:new Date(1000).toISOString()};
  const statements=[];
  const db={query:async(sql)=>{
    statements.push(sql);
    return {rows:sql.includes('limit 20')?recent:[archived]};
  }};
  const snapshot=await codingSnapshotObjectives(db);
  assert.equal(snapshot.length,21);
  assert.deepStrictEqual(snapshot.at(-1),archived);
  assert.equal(statements.length,2);
  assert.ok(statements.every(sql=>!/^\s*(insert|update|delete)/i.test(sql)));
  assert.match(statements[1],/distinct on \(data->>'issueNumber'\)/);
  assert.match(statements[1],/e\.data->>'codingObjectiveId'=o\.id/);
  assert.match(statements[1],/e\.data->>'issueNumber'=d\.data->>'issueNumber'/);
});

test('snapshot deduplicates retained current objectives and preserves recent row truth',async()=>{
  const recent={id:'current',status:'blocked',summary:'fresh reason',created_at:'2026-10-14T23:40:00Z'};
  const retained={...recent,summary:'earlier read'};
  const db={query:async(sql)=>({rows:sql.includes('limit 20')?[recent]:[retained]})};
  assert.deepStrictEqual(await codingSnapshotObjectives(db),[recent]);
});

test('snapshot keeps active ownership even outside recent history without a dispatch marker',async()=>{
  const active={id:'owner-direct-active',status:'active',created_at:'2026-10-12T01:00:00Z'};
  const db={query:async(sql)=>{
    if(sql.includes('limit 20'))return {rows:[]};
    assert.match(sql,/union select \* from tigeriq_coding_objectives where status='active'/);
    return {rows:[active]};
  }};
  assert.deepStrictEqual(await codingSnapshotObjectives(db),[active]);
});

test('snapshot preserves real blocked reasons and never rewrites them into success',async()=>{
  const hard={id:'hard-canonical',status:'blocked',summary:'SECURITY POLICY_BLOCK',created_at:'2026-10-12T01:00:00Z'};
  const db={query:async(sql)=>({rows:sql.includes('limit 20')?[]:[hard]})};
  const snapshot=await codingSnapshotObjectives(db);
  assert.deepStrictEqual(snapshot,[hard]);
  assert.equal(snapshot[0].status,'blocked');
});

test('snapshot fails closed if the canonical dispatch read is unavailable',async()=>{
  const db={query:async(sql)=>{
    if(sql.includes('limit 20'))return {rows:[{id:'recent'}]};
    throw new Error('canonical query failed');
  }};
  await assert.rejects(()=>codingSnapshotObjectives(db),/canonical query failed/);
});


test('scoped manager context filters before the tree cap and preserves exact path boundaries',async()=>{
 const {managerScopedRepoPaths}=await import('../apps/tigeriq-coding-lane/coding-lane.mjs');
 const unrelated=Array.from({length:3100},(_,i)=>'projects/other/file'+i+'.md');
 const scoped=['projects/tigeriq-auto-business/project.yaml','projects/tigeriq-auto-business/README.md','projects/portfolio.yaml'];
 const tree=[...unrelated,'projects/tigeriq-auto-business-other/README.md','projects/portfolio.yaml.bak',...scoped];
 assert.deepStrictEqual(managerScopedRepoPaths(tree,['projects/tigeriq-auto-business/','projects/portfolio.yaml']),scoped);
 assert.strictEqual(managerScopedRepoPaths(tree,[]).length,3000);
 assert.deepStrictEqual(managerScopedRepoPaths(tree,['projects/portfolio.yaml']),['projects/portfolio.yaml']);
 assert.throws(()=>managerScopedRepoPaths(tree,['../secrets/']),/CODING_CANONICAL_SCOPE_INVALID/);
 const src=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
 assert.ok(src.includes('repoTree(targetRepository,canonical)'));
 assert.ok(src.includes('validateManagerJobPaths(d,canonical,mutationAuth)'));
});


test('Manager preserves bounded provider causes and excludes raw request data from visible failure evidence',async()=>{
 const {managerFailureSummary}=await import('../apps/tigeriq-coding-lane/coding-lane.mjs');
 const e=Object.assign(new Error('AI_RESOURCES_UNAVAILABLE'),{code:'AI_RESOURCES_UNAVAILABLE',detail:{attempts:2,leaseBusy:1,failureLedger:[{resourceId:'NV08',class:'timeout',message:'secret-url'},{resourceId:'NV19',class:'rate_limit',message:'secret-token'},{resourceId:'bad',class:'timeout'},{resourceId:'NV10',class:'raw-secret'}]}});
 assert.equal(managerFailureSummary(e),'AI_RESOURCES_UNAVAILABLE | attempts=2 | leaseBusy=1 | causes=NV08:timeout,NV19:rate_limit');
 assert.equal(managerFailureSummary(new Error('CODING_STEP_SOURCE_HEAD_CHANGED_DURING_PLANNING')),'CODING_STEP_SOURCE_HEAD_CHANGED_DURING_PLANNING | attempts=0 | leaseBusy=0');
 assert.equal(managerFailureSummary(new Error('https://example.test/private')),'MANAGER_FAILURE | attempts=0 | leaseBusy=0');
 assert.equal(managerResourceFailurePlan(e,{resource_retry_count:6}).wait,false);
});
