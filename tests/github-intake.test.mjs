import test, { beforeEach } from 'node:test';
import { resetGithubSharedClientForTests } from '../apps/tigeriq-core/github-shared-client.mjs';

// A simulated rate-limit in one fixture must not affect another fixture.
beforeEach(() => resetGithubSharedClientForTests());
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { processGitHubIssue, classifyRisk, isZeroCost } from '../apps/tigeriq-coding-lane/github-intake.mjs';
import { GITHUB_MATERIALIZE_BATCH_DEFAULT, GITHUB_RECONCILE_INTERVAL_MS, MAX_SAME_REVISION_FALLBACK_REARMS, buildGithubPcOperatorPrompt, cleanupTerminalObjectiveJobs, declaredBlockedBySpec, materializeGithubIssues, parseExecutableIssue, parsePcOperatorDirectAction, reconcileSatisfiedDeclaredBlockers, reconcileSupersededActiveGithubObjective, githubObjectiveEncodedSourceRevision, githubActiveObjectiveSourceIsSuperseded, reusableAcceptedSiblingMetadata, safeAutoWorkAdmission, activeGithubObjectiveSourceExclusion, scopedReadOnlyStepIssue, sameRevisionFallbackRearmDecision, syncGithubOutcomes, workOrderDedupIdentity } from '../apps/tigeriq-core/github-intake.mjs';
import { parseOpenWorkIssue } from '../api/live-status.mjs';

test('isZeroCost checks label correctly', () => {
  assert.strictEqual(isZeroCost([{ name: 'zero-cost-reversible' }]), true);
  assert.strictEqual(isZeroCost(['other', 'zero-cost-reversible']), true);
  assert.strictEqual(isZeroCost(['bug']), false);
  assert.strictEqual(isZeroCost([]), false);
});

test('classifyRisk detects high and low risk keywords', () => {
  assert.strictEqual(classifyRisk('Fix typo', 'just a doc update'), 'low');
  assert.strictEqual(classifyRisk('Delete production database', 'urgent'), 'high');
  assert.strictEqual(classifyRisk('Update credential configuration', ''), 'high');
});

test('successful intake of a valid zero-cost issue', () => {
  const result = processGitHubIssue({issue:{number:42,title:'Add a helpful helper',body:'No risk changes',labels:[{name:'zero-cost-reversible'}]}});
  assert.strictEqual(result.phase, 'plan');
  assert.strictEqual(result.status, 'ready');
  assert.strictEqual(result.owner, 'autonomous-manager');
  assert.strictEqual(result.authorizationNeeded, false);
  assert.strictEqual(result.issueNumber, 42);
});

test('rejection of missing label', () => {
  const result = processGitHubIssue({issue:{number:43,title:'Missing label issue',body:'No labels',labels:[{name:'bug'}]}});
  assert.deepStrictEqual(result,{phase:'rejected',status:'blocked'});
});

test('high-risk detection sets authorizationNeeded and awaiting-review', () => {
  const result = processGitHubIssue({issue:{number:44,title:'Delete production deployment',body:'Dangerous operation',labels:['zero-cost-reversible']}});
  assert.strictEqual(result.phase, 'intake');
  assert.strictEqual(result.status, 'awaiting-review');
  assert.strictEqual(result.authorizationNeeded, true);
  assert.strictEqual(result.owner, null);
});

test('persistence verification through injected evidence sink', () => {
  const evidence=[];
  processGitHubIssue({issue:{number:45,title:'Test persistence',body:'Evidence check',labels:['zero-cost-reversible']}},{storeEvidence:r=>evidence.push(r)});
  assert.strictEqual(evidence.length,1);
  assert.strictEqual(evidence[0].gate,'github-intake');
  assert.strictEqual(evidence[0].status,'pass');
});


function response(data,ok=true,status=200,headerValues={}){
  const raw=status===204?'':JSON.stringify(data);
  const normalized=Object.fromEntries(Object.entries(headerValues||{}).map(([key,value])=>[String(key).toLowerCase(),String(value)]));
  return {ok,status,headers:{get:(name)=>normalized[String(name||'').toLowerCase()]||null},json:async()=>data,text:async()=>raw};
}

function coreBacklogPool(options={}){
  const objectives=[]; const events=[]; const jobs=[]; const queries=[];
  let routingFaultInsertFailures=Math.max(0,Number(options.routingFaultInsertFailures||0));
  let routingFaultTerminalQueryFailures=Math.max(0,Number(options.routingFaultTerminalQueryFailures||0));
  return {objectives,events,jobs,queries,async query(q,params=[]){
    queries.push(q);
    if(q.includes("metadata->>'source'='github' and status='active'")){
      const active=objectives.filter(o=>o.metadata?.source==='github'&&o.status==='active');
      return {rowCount:active.length,rows:active.map(o=>({id:o.id,status:o.status,metadata:o.metadata}))};
    }
    if(q.includes("update tigeriq_objectives o")&&q.includes("SUPERSEDED_BY_NEW_GITHUB_SOURCE_REVISION")){
      const row=objectives.find(o=>o.id===params[0]&&o.status==='active');
      if(!row)return {rowCount:0,rows:[]};
      options.beforeSupersedeUpdate?.(row);
      if(String(row.metadata?.sourceRevision||'')!==params[1]||
         String(row.metadata?.managerAwaitingAcceptanceRevision||'')!==params[3]||
         row.metadata?.source!=='github'||String(row.metadata?.issueNumber||'')!==params[4])return {rowCount:0,rows:[]};
      const liveJob=jobs.some(j=>j.objective_id===row.id&&!['done','failed','cancelled'].includes(j.status));
      const currentJob=jobs.some(j=>j.objective_id===row.id&&j.current_resource===true);
      const activeLease=jobs.some(j=>j.objective_id===row.id&&j.active_shared_lease===true);
      if(liveJob||currentJob||activeLease)return {rowCount:0,rows:[]};
      row.status='blocked';
      row.summary='SUPERSEDED_BY_NEW_GITHUB_SOURCE_REVISION';
      row.metadata={...row.metadata,...JSON.parse(params[2])};
      return {rowCount:1,rows:[{id:row.id}]};
    }
    if(/select id,status,summary,metadata from tigeriq_objectives\s+where metadata->>'source'='github'/.test(q)){
      const rows=objectives.filter(o=>o.metadata?.source==='github'&&(!Array.isArray(params[0])||params[0].includes(String(o.metadata?.issueNumber)))).map(o=>({id:o.id,status:o.status,summary:o.summary||'',metadata:{...o.metadata}}));
      return {rowCount:rows.length,rows};
    }
    if(q.startsWith('update tigeriq_objectives set status=$2,summary=$3,metadata=metadata||$4::jsonb')){
      const row=objectives.find(o=>o.id===params[0]);
      if(row){row.status=params[1];row.summary=params[2];row.metadata={...row.metadata,...JSON.parse(params[3])};}
      return {rowCount:row?1:0,rows:[]};
    }
    if(q.startsWith('update tigeriq_objectives set metadata=metadata||$2::jsonb')){
      const row=objectives.find(o=>o.id===params[0]);
      if(row)row.metadata={...row.metadata,...JSON.parse(params[1])};
      return {rowCount:row?1:0,rows:[]};
    }
    if(q.startsWith('update tigeriq_jobs j')){
      const terminal=new Set(objectives.filter(o=>['completed','blocked'].includes(o.status)).map(o=>o.id));
      const changed=[];
      for(const j of jobs){if(terminal.has(j.objective_id)&&['queued','waiting_resource'].includes(j.status)){j.status='failed';j.failure=JSON.parse(params[0]);changed.push({id:j.id,objective_id:j.objective_id});}}
      return {rowCount:changed.length,rows:changed};
    }
    if(q.includes("metadata->>'source'='github'")&&q.includes("metadata->>'issueNumber'=$1")){
      const matches=objectives.filter(o=>o.metadata?.source==='github'&&String(o.metadata?.issueNumber)===String(params[0]));
      const found=matches.at(-1);
      return {rowCount:found?1:0,rows:found?[{id:found.id,status:found.status,metadata:found.metadata}]:[]};
    }
    if(q.includes('select 1 from tigeriq_objectives where id=$1')){
      const found=objectives.some(o=>o.id===params[0]);
      return {rowCount:found?1:0,rows:found?[{id:params[0]}]:[]};
    }
    if(q.includes('insert into tigeriq_objectives')){
      objectives.push({id:params[0],objective:params[1],priority:params[2],metadata:JSON.parse(params[3]),status:'active'});
      return {rowCount:1,rows:[]};
    }
    if(q.includes('insert into tigeriq_jobs')){
      const apiAutowork=q.includes("'reasoning','github_api_autowork'");
      jobs.push({id:params[0],objective_id:params[1],title:params[2],prompt:params[3],capability:apiAutowork?'reasoning':'pc_operator',kind:apiAutowork?'github_api_autowork':'pc_operator',status:'queued',max_attempts:2});
      return {rowCount:1,rows:[]};
    }
    if(q.includes("select type,data from tigeriq_events")&&q.includes("ROUTING_FAULT_CLEAR")){
      if(routingFaultTerminalQueryFailures>0){
        routingFaultTerminalQueryFailures--;
        throw new Error('SIMULATED_TERMINAL_ROUTING_QUERY_FAILURE');
      }
      const reason=String(params[0]||'');
      const rows=events
        .filter((e)=>String(e.data?.reason||'')===reason
          &&((e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true)||e.type==='ROUTING_FAULT_CLEAR'))
        .map((e)=>({type:e.type,data:e.data}));
      return {rowCount:rows.length,rows};
    }
    if(q.includes("from tigeriq_events where type='ROUTING_FAULT'")){
      const ownerVisibleOnly=q.includes("data->>'ownerVisible'='true'");
      const terminalBlockedOnly=q.includes("data->>'terminalBlocked'='true'");
      const sourceRevision=String(params[2]||'');
      const found=events.some((e)=>e.type==='ROUTING_FAULT'
        &&String(e.data?.issueNumber)===String(params[0])
        &&String(e.data?.reason)===String(params[1])
        &&(!sourceRevision||String(e.data?.sourceRevision||'')===sourceRevision)
        &&(!ownerVisibleOnly||e.data?.ownerVisible===true)
        &&(!terminalBlockedOnly||e.data?.terminalBlocked===true));
      return {rowCount:found?1:0,rows:found?[{ok:1}]:[]};
    }
    if(q.includes("insert into tigeriq_events")){
      if(q.includes("'ROUTING_FAULT_CLEAR'")){
        events.push({type:'ROUTING_FAULT_CLEAR',data:JSON.parse(params[0])});
      }else if(q.includes("'ROUTING_FAULT'")){
        if(routingFaultInsertFailures>0){
          routingFaultInsertFailures--;
          throw new Error('SIMULATED_ROUTING_FAULT_INSERT_FAILURE');
        }
        events.push({type:'ROUTING_FAULT',data:JSON.parse(params[0])});
      }else{
        events.push({type:q.includes('GITHUB_PC_OPERATOR_JOB_MATERIALIZED')?'GITHUB_PC_OPERATOR_JOB_MATERIALIZED':'GITHUB_OBJECTIVE_MATERIALIZED',objectiveId:params[0],jobId:params[1]||null});
      }
      return {rowCount:1,rows:[]};
    }
    return {rowCount:0,rows:[]};
  }};
}

const READ_ONLY_BASE=`TIGERIQ_EXECUTABLE=true
OWNER_POLICY=AUTO
NO_CODE_CHANGE=true
NO_PC01_SHELL=true
CAPABILITY=reasoning`;

const SAFE_AUTO_POLICY_BASE=`PRIORITY=P1
TIGERIQ_EXECUTABLE=true
ZERO_COST=true
NO_PC01_SHELL=true
NO_PAID_COST=true
NO_CREDENTIAL_CHANGE=true
NO_SECURITY_BOUNDARY_CHANGE=true
NO_PRODUCTION_RELEASE=true
NO_DESTRUCTIVE=true
NO_DIRECT_MAIN=true
RESOURCE_SCOPE=SAFE_AUTO_TEST
CAPABILITY=coding
EXECUTION_SURFACE=CODING`;

test('new GitHub source revision supersedes only an orphan active objective for the same issue and scope',async()=>{
  const pool=coreBacklogPool();
  const issue={number:5144,state:'open',title:'[P1] autonomous diagnosis current revision',labels:[],html_url:'https://example/5144',body:[
    'PRIORITY=P1','OWNER_POLICY=AUTO','OWNER_HOLD=false','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'CAPABILITY=reasoning','EXECUTION_SURFACE=CORE_REASONING','RESOURCE_SCOPE=TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144',
    'MUTATION_OWNER=CORE_DYNAMIC_LEASE','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true',
    'NO_CREDENTIAL_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true',
    'NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true','CURRENT_STATE=READY_NATIVE_R04_OWNER_REARM'
  ].join('\n')};
  const spec=parseExecutableIssue(issue);
  assert.ok(spec);
  pool.objectives.push({id:'OBJ-GH-5144-Rold',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:'old-revision',
    resourceScope:spec.resourceScope,workOrderDedupeKey:'legacy-key'
  }});
  const decision=await reconcileSupersededActiveGithubObjective({pool,spec,activeRows:pool.objectives});
  assert.deepStrictEqual(decision,{released:true,reason:'SUPERSEDED_ACTIVE_WITHOUT_LIVE_WORK',objectiveId:'OBJ-GH-5144-Rold'});
  assert.equal(pool.objectives[0].status,'blocked');

  // Recreate from scratch to prove the normal materializer can now insert the new revision.
  const pool2=coreBacklogPool();
  pool2.objectives.push({id:'OBJ-GH-5144-Rold',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:'old-revision',
    resourceScope:spec.resourceScope,workOrderDedupeKey:'legacy-key'
  }});
  const out=await materializeGithubIssues({pool:pool2,openIssues:[issue],token:'fake'});
  assert.equal(out.created,1);
  assert.equal(pool2.objectives.filter(o=>o.status==='active').length,1);
  assert.equal(pool2.objectives.find(o=>o.id==='OBJ-GH-5144-Rold').status,'blocked');
  assert.equal(pool2.jobs.length,1);
  assert.equal(pool2.jobs[0].status,'queued');
});

test('new GitHub source revision cannot supersede an active objective that still has live work',async()=>{
  const pool=coreBacklogPool();
  const issue={number:5144,state:'open',title:'[P1] guarded active work',labels:[],html_url:'https://example/5144',body:[
    'PRIORITY=P1','OWNER_POLICY=AUTO','OWNER_HOLD=false','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'CAPABILITY=reasoning','EXECUTION_SURFACE=CORE_REASONING','RESOURCE_SCOPE=TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144',
    'MUTATION_OWNER=CORE_DYNAMIC_LEASE','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true',
    'NO_CREDENTIAL_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true',
    'NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true','CURRENT_STATE=READY_NATIVE_R04_OWNER_REARM'
  ].join('\n')};
  const spec=parseExecutableIssue(issue);
  pool.objectives.push({id:'OBJ-GH-5144-Rold',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:'old-revision',
    resourceScope:spec.resourceScope,workOrderDedupeKey:'legacy-key'
  }});
  pool.jobs.push({id:'JOB-OLD',objective_id:'OBJ-GH-5144-Rold',status:'running'});
  const decision=await reconcileSupersededActiveGithubObjective({pool,spec,activeRows:pool.objectives});
  assert.deepStrictEqual(decision,{released:false,reason:'ACTIVE_WORK_OR_RACE'});
  assert.equal(pool.objectives[0].status,'active');
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.equal(out.created,0);
  assert.equal(pool.objectives[0].status,'active');
});

test('stale active identity survives outcome-sync metadata sourceRevision refresh',async()=>{
  const current='abcdef123456';
  const spec={number:5144,sourceRevision:current,resourceScope:'TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144',body:'PROJECT_ID=tigeriq-platform\nWORKSTREAM_ID=core-autonomous-diagnosis-evolution\nRESOURCE_SCOPE=TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144'};
  const row={id:'OBJ-GH-5144-R111111111111-20261023102543',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:current,managerAwaitingAcceptanceRevision:'111111111111',
    resourceScope:spec.resourceScope,workOrderDedupeKey:workOrderDedupIdentity(spec)
  }};
  assert.equal(githubObjectiveEncodedSourceRevision(row.id,5144),'111111111111');
  assert.equal(githubActiveObjectiveSourceIsSuperseded(row,spec),true);
  const pool=coreBacklogPool();
  pool.objectives.push(row);
  const decision=await reconcileSupersededActiveGithubObjective({pool,spec,activeRows:pool.objectives});
  assert.deepStrictEqual(decision,{released:true,reason:'SUPERSEDED_ACTIVE_WITHOUT_LIVE_WORK',objectiveId:row.id});
  assert.equal(pool.objectives[0].status,'blocked');
});

test('legacy same-issue active objective without scope metadata can rearm only when orphaned',async()=>{
  const current='abcdef123456';
  const spec={number:5144,sourceRevision:current,resourceScope:'TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144',body:'PROJECT_ID=tigeriq-platform\nWORKSTREAM_ID=core-autonomous-diagnosis-evolution\nRESOURCE_SCOPE=TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144'};
  const legacy={id:'OBJ-GH-5144-Rdd3af9354b7b-20261023102543',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:current,managerAwaitingAcceptanceRevision:'dd3af9354b7b'
  }};
  assert.equal(githubActiveObjectiveSourceIsSuperseded(legacy,spec),true);
  const pool=coreBacklogPool(); pool.objectives.push(legacy);
  const decision=await reconcileSupersededActiveGithubObjective({pool,spec,activeRows:pool.objectives});
  assert.deepStrictEqual(decision,{released:true,reason:'SUPERSEDED_ACTIVE_WITHOUT_LIVE_WORK',objectiveId:legacy.id});
  assert.equal(pool.objectives[0].status,'blocked');
});

test('current encoded revision is not falsely superseded and live stale work remains fenced',async()=>{
  const current='abcdef123456';
  const spec={number:5144,sourceRevision:current,resourceScope:'TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144',body:'PROJECT_ID=tigeriq-platform\nWORKSTREAM_ID=core-autonomous-diagnosis-evolution\nRESOURCE_SCOPE=TIGERIQ_CORE_AUTONOMOUS_SELF_DIAGNOSIS_EVOLUTION_5144'};
  const currentRow={id:'OBJ-GH-5144-Rabcdef123456-20261026160000',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:current,managerAwaitingAcceptanceRevision:current,
    resourceScope:spec.resourceScope,workOrderDedupeKey:workOrderDedupIdentity(spec)
  }};
  assert.equal(githubActiveObjectiveSourceIsSuperseded(currentRow,spec),false);
  const stale={...currentRow,id:'OBJ-GH-5144-R111111111111-20261023102543',metadata:{...currentRow.metadata,managerAwaitingAcceptanceRevision:'111111111111'}};
  const pool=coreBacklogPool(); pool.objectives.push(stale); pool.jobs.push({id:'JOB-LIVE',objective_id:stale.id,status:'running'});
  const decision=await reconcileSupersededActiveGithubObjective({pool,spec,activeRows:pool.objectives});
  assert.deepStrictEqual(decision,{released:false,reason:'ACTIVE_WORK_OR_RACE'});
  assert.equal(pool.objectives[0].status,'active');
});

test('orphan retirement rejects metadata refreshed concurrently after the stale-row read',async()=>{
  const spec={number:5144,sourceRevision:'abcdef123456'};
  const row={id:'OBJ-GH-5144-R111111111111-20261023102543',status:'active',metadata:{
    source:'github',issueNumber:5144,sourceRevision:'111111111111',managerAwaitingAcceptanceRevision:'111111111111'
  }};
  const pool=coreBacklogPool({beforeSupersedeUpdate:stored=>{
    stored.metadata={...stored.metadata,sourceRevision:spec.sourceRevision,managerAwaitingAcceptanceRevision:spec.sourceRevision};
  }});
  pool.objectives.push(row);
  const decision=await reconcileSupersededActiveGithubObjective({pool,spec,activeRows:[structuredClone(row)]});
  assert.deepStrictEqual(decision,{released:false,reason:'ACTIVE_WORK_OR_RACE'});
  assert.equal(pool.objectives[0].status,'active');
});

test('declared BLOCKED_BY references are strict and deterministic',()=>{
  assert.deepStrictEqual(declaredBlockedBySpec('BLOCKED_BY=#4462',4463),{required:true,valid:true,dependencies:[4462],raw:'#4462'});
  assert.deepStrictEqual(declaredBlockedBySpec('BLOCKED_BY=NONE',4463),{required:false,dependencies:[],raw:'NONE'});
  assert.equal(declaredBlockedBySpec('BLOCKED_BY=free-text',4463).valid,false);
});

test('phase continuity rearms an existing safe successor exactly once after blocker closes completed',async()=>{
  const successorBody=[
    SAFE_AUTO_POLICY_BASE,
    'OWNER_POLICY=AUTO',
    'TIGERIQ_EXECUTABLE=true',
    'AUTO_QUEUE=INCLUDED',
    'MUTATION_OWNER=CORE_DYNAMIC_LEASE',
    'BLOCKED_BY=#4462',
    'DEPENDENCY_STATUS=WAIT',
  ].join('\n');
  const successor={number:4463,state:'open',title:'[P1][CORE vNext][D] Implement next stage',body:successorBody,labels:[],html_url:'https://example/4463'};
  const blocker={number:4462,state:'closed',state_reason:'completed',title:'continuity bridge',body:'DONE=true'};
  let patches=0;
  const fetchImpl=async(url,init={})=>{
    if(url.endsWith('/issues/4462'))return response(blocker);
    if(url.endsWith('/issues/4463')&&init.method==='PATCH'){
      patches++;
      const payload=JSON.parse(init.body);
      assert.match(payload.body,/^BLOCKED_BY=NONE$/m);
      assert.match(payload.body,/^DEPENDENCY_STATUS=SATISFIED$/m);
      assert.match(payload.body,/^DEPENDENCY_RECONCILED_FROM=#4462$/m);
      return response({...successor,body:payload.body});
    }
    return response({});
  };
  const first=await reconcileSatisfiedDeclaredBlockers({fetchImpl,token:'fake',issues:[successor]});
  assert.equal(first.changed,1);
  assert.deepStrictEqual(first.changedIssueNumbers,[4463]);
  assert.equal(safeAutoWorkAdmission(first.issues[0]).eligible,true);
  const second=await reconcileSatisfiedDeclaredBlockers({fetchImpl,token:'fake',issues:first.issues});
  assert.equal(second.changed,0);
  assert.equal(patches,1);
});

test('phase continuity fails closed while blocker is open or not accepted',async()=>{
  const body=[
    SAFE_AUTO_POLICY_BASE,
    'OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'MUTATION_OWNER=CORE_DYNAMIC_LEASE','BLOCKED_BY=#700','DEPENDENCY_STATUS=WAIT'
  ].join('\n');
  const successor={number:701,state:'open',title:'safe successor',body,labels:[]};
  for(const blocker of [
    {number:700,state:'open',state_reason:null},
    {number:700,state:'closed',state_reason:'not_planned'},
  ]){
    let patches=0;
    const fetchImpl=async(url,init={})=>{
      if(url.endsWith('/issues/700'))return response(blocker);
      if(init.method==='PATCH')patches++;
      return response({});
    };
    const out=await reconcileSatisfiedDeclaredBlockers({fetchImpl,token:'fake',issues:[successor]});
    assert.equal(out.changed,0);
    assert.equal(patches,0);
    assert.equal(out.issues[0].body,body);
  }
});

test('safe P1-P5 admission ignores owner-facing DISPLAY_STATE when execution state is ready',()=>{
  const body=[
    SAFE_AUTO_POLICY_BASE,
    'OWNER_POLICY=AUTO',
    'TIGERIQ_EXECUTABLE=true',
    'AUTO_QUEUE=INCLUDED',
    'CURRENT_STATE=READY',
    'DISPLAY_STATE=WAITING'
  ].join('\n');
  const issue={number:4384,state:'open',title:'[P1][CORE] display state separation',body,labels:[],html_url:'https://example/4384'};
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual({eligible:admission.eligible,reason:admission.reason},{eligible:true,reason:'SAFE_P1_P5_POLICY'});
  assert.ok(parseExecutableIssue(issue));
});

test('parked or resource-blocked work does not stop the next compatible P1-P5 claim',async()=>{
  const pool=coreBacklogPool();
  const parkedBody=[
    SAFE_AUTO_POLICY_BASE.replace('RESOURCE_SCOPE=SAFE_AUTO_TEST','RESOURCE_SCOPE=PARKED_SCOPE').replace('TIGERIQ_EXECUTABLE=true','TIGERIQ_EXECUTABLE=false'),
    'OWNER_POLICY=AUTO',
    'TIGERIQ_EXECUTABLE=false',
    'AUTO_QUEUE=EXCLUDED_REVIEW_WAIT',
    'CURRENT_STATE=BLOCKED_REVIEW_RESOURCE',
    'BLOCKER=NO_AI_RESOURCE_AVAILABLE',
    'REARM_ONLY=RESOURCE_STATE_CHANGE|NEW_EVIDENCE'
  ].join('\n');
  const readyBody=[
    SAFE_AUTO_POLICY_BASE.replace('RESOURCE_SCOPE=SAFE_AUTO_TEST','RESOURCE_SCOPE=NEXT_COMPATIBLE_SCOPE'),
    'OWNER_POLICY=AUTO',
    'TIGERIQ_EXECUTABLE=true',
    'AUTO_QUEUE=INCLUDED',
    'CURRENT_STATE=READY'
  ].join('\n');
  const parked={number:43840,state:'open',title:'[P1][CORE] parked resource wait',body:parkedBody,labels:[],comments:0,html_url:'https://example/43840'};
  const ready={number:43841,state:'open',title:'[P1][CORE] next compatible',body:readyBody,labels:[],comments:0,html_url:'https://example/43841'};
  assert.strictEqual(parseExecutableIssue(parked),null);
  const out=await materializeGithubIssues({pool,openIssues:[parked,ready],token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(out.issueNumber,43841);
  assert.strictEqual(pool.objectives.length,1);
  assert.strictEqual(pool.objectives[0].metadata.issueNumber,43841);
});

test('resource fallback rearm is bounded and cannot become an infinite same-revision loop',()=>{
  const prior={status:'blocked',metadata:{coreFallbackReleased:true,admissionMode:'SAFE_P1_P5_POLICY',dispatchLane:'CORE_REASONING',sourceRevision:'rev-4384'}};
  const spec={sourceRevision:'rev-4384'};
  assert.deepStrictEqual(
    sameRevisionFallbackRearmDecision({prior,spec,rearmCount:0}),
    {eligible:true,reason:'TRANSIENT_FALLBACK_RELEASED',count:0,ordinal:1}
  );
  assert.deepStrictEqual(
    sameRevisionFallbackRearmDecision({prior,spec,rearmCount:1}),
    {eligible:true,reason:'TRANSIENT_FALLBACK_RELEASED',count:1,ordinal:2}
  );
  assert.deepStrictEqual(
    sameRevisionFallbackRearmDecision({prior,spec,rearmCount:MAX_SAME_REVISION_FALLBACK_REARMS}),
    {eligible:false,reason:'REARM_BUDGET_EXHAUSTED',count:MAX_SAME_REVISION_FALLBACK_REARMS}
  );
});

test('source revision rearm allocates a distinct real autowork job ID despite the completed original ID',async()=>{
  const pool=coreBacklogPool();
  pool.objectives.push({
    id:'OBJ-GH-5235',status:'blocked',
    metadata:{source:'github',issueNumber:5235,sourceRevision:'old-revision',resourceScope:'REARM_SCOPE'},
  });
  pool.jobs.push({id:'JOB-GH-5235-API-AUTOWORK',objective_id:'OBJ-GH-5235',kind:'github_api_autowork',status:'done'});
  const body=[
    SAFE_AUTO_POLICY_BASE
      .replace('CAPABILITY=coding','CAPABILITY=reasoning')
      .replace('EXECUTION_SURFACE=CODING','EXECUTION_SURFACE=CORE_REASONING')
      .replace('RESOURCE_SCOPE=SAFE_AUTO_TEST','RESOURCE_SCOPE=REARM_SCOPE'),
    'OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED','MUTATION_OWNER=CORE_DYNAMIC_LEASE',
    'NEXT_ACTION=Complete Q01-Q14 native report with current GitHub evidence',
  ].join('\n');
  const issue={number:5235,state:'open',title:'[P1][CORE] revived Q01-Q14 report',body,labels:[],comments:0,html_url:'https://example/5235'};
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.equal(out.created,1);
  assert.equal(pool.objectives.length,2);
  assert.equal(pool.jobs.length,2);
  const second=pool.jobs[1];
  assert.notEqual(second.id,pool.jobs[0].id);
  assert.equal(second.objective_id,pool.objectives[1].id);
  assert.equal(second.id,`JOB-${second.objective_id}-API-AUTOWORK`);
  assert.match(second.id,/^JOB-OBJ-GH-5235-R/);
  assert.match(second.prompt,/NEXT_ACTION=Complete Q01-Q14 native report/);
});

test('active writer blocks only its scope while queue continues to another compatible scope',async()=>{
  const pool=coreBacklogPool();
  pool.objectives.push({id:'OBJ-ACTIVE-4384',status:'active',metadata:{source:'github',issueNumber:43842,resourceScope:'SCOPE_HELD'}});
  const held={number:43843,state:'open',title:'[P1][CORE] same scope',body:SAFE_AUTO_POLICY_BASE.replace('RESOURCE_SCOPE=SAFE_AUTO_TEST','RESOURCE_SCOPE=SCOPE_HELD'),labels:[],comments:0,html_url:'https://example/43843'};
  const next={number:43844,state:'open',title:'[P1][CORE] independent scope',body:SAFE_AUTO_POLICY_BASE.replace('RESOURCE_SCOPE=SAFE_AUTO_TEST','RESOURCE_SCOPE=SCOPE_FREE'),labels:[],comments:0,html_url:'https://example/43844'};
  const out=await materializeGithubIssues({pool,openIssues:[held,next],token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(out.issueNumber,43844);
  assert.strictEqual(pool.objectives.filter(x=>x.status==='active'&&x.metadata?.resourceScope==='SCOPE_HELD').length,1);
  assert.strictEqual(pool.objectives.filter(x=>x.status==='active'&&x.metadata?.resourceScope==='SCOPE_FREE').length,1);
});

test('GitHub intake fails closed on Android product work even with legacy auto flags',()=>{
  const body=[
    'PRIORITY=P1','OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'ZERO_COST=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true','NO_CREDENTIAL_CHANGE=true',
    'NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true','NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true',
    'RESOURCE_SCOPE=NV102_V025_E2E_ACCEPTANCE_20261005','CAPABILITY=mobile_worker','EXECUTION_SURFACE=MOBILE_WORKER'
  ].join('\n');
  const issue={number:4240,state:'open',title:'[P1][MOBILE-WORKER] NV102 v0.25 end-to-end acceptance',body,labels:[],html_url:'https://example/4240'};
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual({eligible:admission.eligible,reason:admission.reason},{eligible:false,reason:'ANDROID_PRODUCT_OWNER_DIRECT'});
  assert.strictEqual(parseExecutableIssue(issue),null);
});

test('GitHub intake keeps unrelated real work executed by NV102 eligible',()=>{
  const body=[
    'PRIORITY=P1','OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'ZERO_COST=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true','NO_CREDENTIAL_CHANGE=true',
    'NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true','NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true',
    'RESOURCE_SCOPE=NV102_REAL_WORK_3956_ACCEPTANCE_GAP_20261005','CAPABILITY=mobile_worker','EXECUTION_SURFACE=MOBILE_WORKER'
  ].join('\n');
  const issue={number:4243,state:'open',title:'[P1][MOBILE-WORKER] Phân tích khoảng trống acceptance #3956 trên NV102',body,labels:[],html_url:'https://example/4243'};
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual({eligible:admission.eligible,reason:admission.reason},{eligible:true,reason:'SAFE_P1_P5_POLICY'});
  const spec=parseExecutableIssue(issue);
  assert.ok(spec);
  assert.strictEqual(spec.capability,'mobile_worker');
  assert.strictEqual(spec.dispatchLane,'MOBILE_WORKER');
  assert.strictEqual(spec.route,'MOBILE_WORKER');
});

test('mobile unavailable routing fault uses the checked-out client and releases a max=1 pool',async()=>{
  const base=coreBacklogPool();
  let held=false;
  let released=false;
  let poolQueryWhileHeld=0;
  const clientEvents=[];
  const client={
    async query(q,params=[]){
      if(q==='begin'||q==='rollback'||q.includes('pg_advisory_xact_lock'))return {rowCount:0,rows:[]};
      if(q.includes('from tigeriq_mobile_tasks'))return {rowCount:0,rows:[]};
      if(q.includes('from tigeriq_mobile_devices'))return {rowCount:0,rows:[]};
      if(q.includes("insert into tigeriq_events(type,data) values('ROUTING_FAULT'")){
        clientEvents.push(JSON.parse(params[0]));
        return {rowCount:1,rows:[]};
      }
      throw new Error('UNEXPECTED_MOBILE_CLIENT_QUERY:'+q);
    },
    release(){held=false;released=true;},
  };
  const pool={
    ...base,
    async query(q,params=[]){
      if(held){poolQueryWhileHeld++;throw new Error('POOL_QUERY_WHILE_CLIENT_HELD');}
      return base.query(q,params);
    },
    async connect(){
      assert.strictEqual(held,false);
      held=true;
      return client;
    },
  };
  const body=[
    'PRIORITY=P1','OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'ZERO_COST=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true',
    'NO_CREDENTIAL_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true',
    'NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true','MUTATION_OWNER=CORE_DYNAMIC_LEASE',
    'RESOURCE_SCOPE=MOBILE_UNAVAILABLE_DEADLOCK_REGRESSION','CAPABILITY=mobile_worker',
    'EXECUTION_SURFACE=MOBILE_WORKER'
  ].join('\n');
  const issue={number:3853,state:'open',title:'[P1][MOBILE-WORKER] unavailable mobile regression',body,labels:[],comments:0,html_url:'https://example/3853'};
  const out=await materializeGithubIssues({
    pool,
    openIssues:[issue],
    token:'fake',
    fetchImpl:async()=>{throw new Error('UNEXPECTED_FETCH');},
  });
  assert.strictEqual(out.created,0);
  assert.strictEqual(out.skipped,1);
  assert.strictEqual(poolQueryWhileHeld,0,'must not query max=1 pool while its only client is checked out');
  assert.strictEqual(released,true);
  assert.strictEqual(held,false);
  assert.strictEqual(clientEvents.length,1);
  assert.strictEqual(clientEvents[0].reason,'MOBILE_LIVE_WORKER_UNAVAILABLE');
  assert.strictEqual(clientEvents[0].issueNumber,3853);
});

test('mobile objectives are excluded from the generic Core manager lane',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(core,/not in \('CORE_OPENCLAW_BOUNDED','PC_OPERATOR_DIRECT_LOCAL','CORE_UI','MOBILE_WORKER'\)/);
});

test('safe P1-P5 admission uses the authoritative top TIGERIQ_EXECUTABLE marker',()=>{
  const body=[
    'TIGERIQ_EXECUTABLE=true',
    'AUTO_QUEUE=INCLUDED',
    SAFE_AUTO_POLICY_BASE,
    'TIGERIQ_EXECUTABLE=false',
    'AUTO_QUEUE=EXCLUDED_EXTERNAL_WAIT',
  ].join('\n');
  const issue={number:4275,state:'open',title:'[P1][PC01][READONLY] authoritative rearm',body,labels:[],html_url:'https://example/4275'};
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual({eligible:admission.eligible,reason:admission.reason},{eligible:true,reason:'SAFE_P1_P5_POLICY'});
  assert.ok(parseExecutableIssue(issue));
});

test('GitHub intake fails closed when PUBLIC_EVIDENCE_KEYS contains unsupported keys',()=>{
  const body=[
    'PRIORITY=P2','OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'ZERO_COST=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true',
    'NO_CREDENTIAL_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true',
    'NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true','MUTATION_OWNER=NONE',
    'RESOURCE_SCOPE=PUBLIC_EVIDENCE_UNSUPPORTED_PREFLIGHT_TEST','CAPABILITY=reasoning',
    'PUBLIC_EVIDENCE_KEYS=installedSha,candidateSha,changedPaths'
  ].join('\n');
  const issue={number:4300,state:'open',title:'[P2][CORE][EVIDENCE] unsupported key preflight',body,labels:[],html_url:'https://example/4300'};
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual(
    {eligible:admission.eligible,reason:admission.reason,unsupported:admission.unsupportedPublicEvidenceKeys},
    {eligible:false,reason:'PUBLIC_EVIDENCE_KEYS_UNSUPPORTED',unsupported:['candidateSha']}
  );
  assert.strictEqual(parseExecutableIssue(issue),null);
});

test('GitHub intake preserves supported PUBLIC_EVIDENCE_KEYS',()=>{
  const body=[
    'PRIORITY=P2','OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED',
    'ZERO_COST=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_PAID_COST=true',
    'NO_CREDENTIAL_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true',
    'NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true','MUTATION_OWNER=NONE',
    'RESOURCE_SCOPE=PUBLIC_EVIDENCE_SUPPORTED_PREFLIGHT_TEST','CAPABILITY=reasoning',
    'PUBLIC_EVIDENCE_KEYS=installedSha,changedPaths'
  ].join('\n');
  const issue={number:4301,state:'open',title:'[P2][CORE][EVIDENCE] supported key preflight',body,labels:[],html_url:'https://example/4301'};
  const admission=safeAutoWorkAdmission(issue);
  assert.strictEqual(admission.eligible,true);
  const spec=parseExecutableIssue(issue);
  assert.ok(spec);
  assert.deepStrictEqual(spec.publicEvidenceKeys,['installedSha','changedPaths']);
});

test('safe P1-P5 requires current execution authorization but not legacy NO_CODE_CHANGE',()=>{
  const issue={number:2474,state:'open',title:'[P1][CORE] safe coding coordination',body:SAFE_AUTO_POLICY_BASE,labels:[],html_url:'https://example/2474'};
  assert.deepStrictEqual(safeAutoWorkAdmission({...issue,body:issue.body.replace('TIGERIQ_EXECUTABLE=true\n','')}),{eligible:false,reason:'EXECUTION_FLAG_REQUIRED'});
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual({eligible:admission.eligible,reason:admission.reason,requiresCodingHandoff:admission.requiresCodingHandoff},{eligible:true,reason:'SAFE_P1_P5_POLICY',requiresCodingHandoff:true});
  const spec=parseExecutableIssue(issue);
  assert.ok(spec);
  assert.strictEqual(spec.admissionMode,'SAFE_P1_P5_POLICY');
  assert.strictEqual(spec.requestedCapability,'coding');
  assert.strictEqual(spec.capability,'reasoning');
  assert.strictEqual(spec.dispatchLane,'CORE_REASONING');
  assert.strictEqual(spec.requiresCodingHandoff,true);
  assert.strictEqual(spec.keepOpenOnStepComplete,true);
  assert.strictEqual(spec.targetWorker,null);
});

test('stability v2 safe intake creates objective without generic API auto-work helper job',async()=>{
  const pool=coreBacklogPool();
  const body=SAFE_AUTO_POLICY_BASE
    .replace('RESOURCE_SCOPE=SAFE_AUTO_TEST','RESOURCE_SCOPE=API_WORKFORCE_FUNCTIONAL_STABILITY_V2')
    .replace('CAPABILITY=coding','CAPABILITY=reasoning')
    .replace('EXECUTION_SURFACE=CODING','EXECUTION_SURFACE=CORE_REASONING')
    +'\nMUTATION_OWNER=CORE_DYNAMIC_LEASE';
  const issue={number:2891,state:'open',title:'[P1][API WORKFORCE][STABILITY V2] deterministic',body,labels:[],comments:0,html_url:'https://example/2891'};
  const spec=parseExecutableIssue(issue);
  assert.ok(spec);
  assert.strictEqual(spec.resourceScope,'API_WORKFORCE_FUNCTIONAL_STABILITY_V2');
  assert.strictEqual(spec.dispatchLane,'CORE_REASONING');
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(pool.objectives.length,1);
  assert.strictEqual(pool.jobs.length,0,'deterministic stability planner must own job materialization; no generic helper auto-work');
});

test('active contract is not blocked by superseded owner holds, dependency, or terminal history',()=>{
  const active=[
    SAFE_AUTO_POLICY_BASE,
    'TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED','OWNER_POLICY=AUTO',
    'CURRENT_STATE=READY_AUTO_EXECUTION','MUTATION_OWNER=CORE_DYNAMIC_LEASE'
  ].join('\n');
  const archived=[
    '---',
    '## HISTORICAL ONLY',
    'OWNER_HOLD=true','OWNER_CONTROLLED=true','OWNER_ACCEPTANCE_REQUIRED=true',
    'OWNER_REVIEW_REQUIRED=true','MANUAL_GATE=true',
    'BLOCKED_BY=#9999','DEPENDENCY_STATUS=WAIT',
    'CURRENT_STATE=BLOCKED_HISTORY','SUPERSEDED_BY=#9998',
    'PRIORITY=P0'
  ].join('\n');
  const issue={number:4800,state:'open',title:'[P1][CORE] valid current authorization',
    body:active+'\n'+archived,labels:[],html_url:'https://example/4800'};
  const admission=safeAutoWorkAdmission(issue);
  assert.deepStrictEqual({eligible:admission.eligible,reason:admission.reason},
    {eligible:true,reason:'SAFE_P1_P5_POLICY'});
  assert.ok(parseExecutableIssue(issue),'the real Core intake path must also accept current authorization');

  const currentHold={...issue,body:active+'\nOWNER_HOLD=true\n'+archived};
  assert.deepStrictEqual(
    {eligible:safeAutoWorkAdmission(currentHold).eligible,reason:safeAutoWorkAdmission(currentHold).reason},
    {eligible:false,reason:'OWNER_OR_HOLD_GATE'});
  assert.strictEqual(parseExecutableIssue(currentHold),null);

  const currentDependency={...issue,body:active+'\nBLOCKED_BY=#9999\n'+archived};
  assert.deepStrictEqual(
    {eligible:safeAutoWorkAdmission(currentDependency).eligible,reason:safeAutoWorkAdmission(currentDependency).reason},
    {eligible:false,reason:'DEPENDENCY_BLOCKED'});

  const currentP0={...issue,title:'[P0][CORE] owner-only'};
  assert.deepStrictEqual(
    {eligible:safeAutoWorkAdmission(currentP0).eligible,reason:safeAutoWorkAdmission(currentP0).reason},
    {eligible:false,reason:'P0_OR_INVALID_PRIORITY'});
});

test('safe P1-P5 policy fails closed on P0, Owner/HOLD, dependency, App Chrome, UI owner, hard gate, active owner, and terminal-blocked',()=>{
  const base={number:2500,state:'open',title:'[P1][CORE] candidate',body:SAFE_AUTO_POLICY_BASE,labels:[]};
  const cases=[
    [{...base,title:'[P0][CORE] p0',body:SAFE_AUTO_POLICY_BASE.replace('PRIORITY=P1','PRIORITY=P0')},'P0_OR_INVALID_PRIORITY'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nOWNER_HOLD=true'},'OWNER_OR_HOLD_GATE'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nOWNER_POLICY=MANUAL'},'OWNER_POLICY_NOT_AUTO'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nCURRENT_STATE=WAITING_PARENT_GATE'},'DEPENDENCY_BLOCKED'],
    [{...base,title:'[P1][APP-CHROME] excluded'},'APP_CHROME_EXCLUDED'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nASSIGNED_EXECUTOR=NV02'},'OWNER_OR_UI_ROUTE'],
    [{...base,body:SAFE_AUTO_POLICY_BASE.replace('NO_SECURITY_BOUNDARY_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=false')},'EXPLICIT_SAFETY_FLAG_DISABLED'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nMUTATION_OWNER=NV12'},'MUTATION_OWNER_CONFLICT'],
    [{...base,body:SAFE_AUTO_POLICY_BASE.replace('TIGERIQ_EXECUTABLE=true','TIGERIQ_EXECUTABLE=false')},'EXPLICIT_EXECUTION_DISABLED'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nAUTO_QUEUE=EXCLUDED'},'AUTO_QUEUE_EXCLUDED'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nAUTO_QUEUE=EXCLUDED_PARENT_COORDINATION'},'AUTO_QUEUE_EXCLUDED'],
    [{...base,body:SAFE_AUTO_POLICY_BASE+'\nAUTO_QUEUE=EXCLUDED_UNTIL_DEPENDENCY'},'AUTO_QUEUE_EXCLUDED'],
    [{...base,labels:[{name:'tigeriq:terminal-blocked'}]},'TERMINAL_BLOCKED'],
  ];
  for(const [issue,reason] of cases)assert.deepStrictEqual({eligible:safeAutoWorkAdmission(issue).eligible,reason:safeAutoWorkAdmission(issue).reason},{eligible:false,reason});
});

test('scoped read-only source step is excluded when its NV08 packet fails current routing admission',()=>{
  const issue={
    number:5943,
    state:'open',
    title:'[P1][CORE] scoped source analysis',
    labels:[],
    body:[
      'PRIORITY=P1',
      'OWNER_DIRECT=true',
      'OWNER_HOLD=false',
      'OWNER_CONTROLLED=false',
      'OWNER_POLICY=AUTO',
      'TIGERIQ_EXECUTABLE=true',
      'RESOURCE_SCOPE=CORE_NV10_PAUSE',
      'PROJECT_ID=TIGERIQ',
      'WORKSTREAM_ID=CORE',
      'STEP_AUTHORITY=OWNER_READ_ONLY',
      'STEP_AUTO_DISPATCH=true',
      'STEP_STATUS=READY',
      'STEP_ROLE=SOURCE_ANALYSIS',
      'STEP_WORKER=NV08',
      'STEP_ACTION=GITHUB_SOURCE_READ_ONLY',
      'STEP_INDEPENDENT_OF_BLOCKER=true',
      'STEP_ID=R01',
      'STEP_TASK=Read the canonical source evidence for this bounded step',
      'MUTATION_OWNER=NONE',
      'NO_PAID_COST=true',
      'NO_CREDENTIAL_CHANGE=true',
      'NO_SECURITY_BOUNDARY_CHANGE=true',
      'NO_DESTRUCTIVE=true',
      'NO_DIRECT_MAIN=true',
      'NO_PRODUCTION_RELEASE=true',
      'CURRENT_STATE=READY',
      '## STRUCTURED_PROGRESS_CHECKLIST',
      '- [ ] R01 — Read canonical source evidence',
      '- [ ] R02 — Preserve the parent gate',
    ].join('\n'),
  };
  const scoped=scopedReadOnlyStepIssue(issue);
  assert.ok(scoped,'the explicitly authorized read-only step should be recognized');
  assert.equal(safeAutoWorkAdmission(scoped).reason,'OWNER_OR_UI_ROUTE',
    'NV08_MANAGER_ONLY must remain a dispatch denial, not gain reasoning authority');
  assert.equal(activeGithubObjectiveSourceExclusion(issue),
    'SCOPED_STEP_ADMISSION_DENIED:OWNER_OR_UI_ROUTE',
    'an active objective must not remain active after its scoped step is denied');

  const waiting={...issue,body:issue.body.replace('CURRENT_STATE=READY','CURRENT_STATE=WAITING_PARENT_GATE')};
  assert.equal(scopedReadOnlyStepIssue(waiting),null);
  assert.equal(activeGithubObjectiveSourceExclusion(waiting),'',
    'transient dependency waits retain the existing rearm policy');
});

test('generic API intake does not intercept explicit NV03/NV04 UI targets',()=>{
  const common=['PRIORITY=P1','TIGERIQ_EXECUTABLE=true','ZERO_COST=true','OWNER_POLICY=AUTO','NO_PC01_SHELL=true','NO_PAID_COST=true','NO_CREDENTIAL_CHANGE=true','NO_SECURITY_BOUNDARY_CHANGE=true','NO_PRODUCTION_RELEASE=true','NO_DESTRUCTIVE=true','NO_DIRECT_MAIN=true','RESOURCE_SCOPE=UI_TARGET_TEST'];
  const review={number:2678,state:'open',title:'[P1][REVIEW] explicit NV03',body:[...common,'CAPABILITY=review','TARGET_EMPLOYEE=NV03'].join('\n'),labels:[]};
  const research={number:2679,state:'open',title:'[P1][RESEARCH] explicit NV04',body:[...common,'CAPABILITY=deep_research','TARGET_EMPLOYEE=NV04'].join('\n'),labels:[]};
  for(const issue of [review,research]){
    assert.deepStrictEqual({eligible:safeAutoWorkAdmission(issue).eligible,reason:safeAutoWorkAdmission(issue).reason},{eligible:false,reason:'OWNER_OR_UI_ROUTE'});
    assert.strictEqual(parseExecutableIssue(issue),null);
  }
});

test('safe coding Work Order materializes one API coordination job without taking coding ownership',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2474,state:'open',title:'[P1][CORE] safe coding coordination',body:SAFE_AUTO_POLICY_BASE,labels:[],comments:0,html_url:'https://example/2474'};
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(out.issueNumber,2474);
  assert.strictEqual(pool.objectives.length,1);
  assert.strictEqual(pool.objectives[0].metadata.admissionMode,'SAFE_P1_P5_POLICY');
  assert.strictEqual(pool.objectives[0].metadata.requestedCapability,'coding');
  assert.strictEqual(pool.objectives[0].metadata.capability,'reasoning');
  assert.strictEqual(pool.objectives[0].metadata.executionSurface,'CORE_REASONING_COORDINATION');
  assert.strictEqual(pool.objectives[0].metadata.keepOpenOnStepComplete,true);
  assert.match(pool.objectives[0].objective,/must not mutate source or claim coding\/review ownership/);
  assert.strictEqual(pool.jobs.length,1);
  assert.strictEqual(pool.jobs[0].kind,'github_api_autowork');
  assert.strictEqual(pool.jobs[0].capability,'reasoning');
  assert.match(pool.jobs[0].prompt,/without repository mutation/);
  assert.match(pool.jobs[0].prompt,/SOURCE WORK ORDER CONTEXT:/);
  assert.match(pool.jobs[0].prompt,/SOURCE ISSUE #2474:/);
  assert.match(pool.jobs[0].prompt,/RESOURCE_SCOPE=SAFE_AUTO_TEST/);
});

test('safe read-only Core autowork job includes source NEXT_ACTION and does not invent a complete result',async()=>{
  const pool=coreBacklogPool();
  const task='Answer Q01 through Q14 using source evidence and mark missing receipts UNKNOWN';
  const body=[
    SAFE_AUTO_POLICY_BASE.replace('CAPABILITY=coding','CAPABILITY=reasoning').replace('EXECUTION_SURFACE=CODING','EXECUTION_SURFACE=CORE_REASONING'),
    'NEXT_ACTION='+task,
    'OWNER_POLICY=AUTO','TIGERIQ_EXECUTABLE=true','AUTO_QUEUE=INCLUDED','MUTATION_OWNER=CORE_DYNAMIC_LEASE',
  ].join('\n');
  const issue={number:5235,state:'open',title:'[P1][CORE][R04] Native Q01–Q14 report',body,labels:[],comments:0,html_url:'https://example/5235'};
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.equal(out.created,1);
  assert.equal(pool.jobs.length,1);
  assert.equal(pool.jobs[0].kind,'github_api_autowork');
  assert.match(pool.jobs[0].prompt,/SOURCE WORK ORDER CONTEXT:/);
  assert.ok(pool.jobs[0].prompt.includes(task),'actual native prompt includes source-specific acceptance task');
  assert.match(pool.jobs[0].prompt,/Do not mutate source, use PC01 shell/);
  assert.ok(pool.jobs[0].prompt.indexOf('Do not mutate source')<pool.jobs[0].prompt.indexOf('SOURCE WORK ORDER CONTEXT:'));
});

test('blocked Core coordination for coding handoff clears terminal label and leaves source Work Order non-terminal',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2474,state:'open',state_reason:null,title:'[P1][CORE] coding handoff blocked coordination',body:SAFE_AUTO_POLICY_BASE,labels:[{name:'tigeriq:terminal-blocked'}],comments:0,html_url:'https://example/2474'};
  const spec=parseExecutableIssue({...issue,labels:[]});
  assert.ok(spec?.requiresCodingHandoff);
  pool.objectives.push({
    id:'OBJ-GH-2474',
    status:'blocked',
    summary:'coordination reviewer unavailable',
    metadata:{
      source:'github',issueNumber:2474,resourceScope:'SAFE_AUTO_TEST',sourceRevision:spec.sourceRevision,
      requiresCodingHandoff:true,githubClaimReported:true,githubResultReported:true,githubTerminalLabelSynced:false,
    },
  });
  let labelAdds=0,labelClears=0;
  const fetchImpl=async(url,init={})=>{
    const method=String(init.method||'GET').toUpperCase();
    if(method==='POST'&&url.endsWith('/issues/2474/labels')){labelAdds++;return response([]);}
    if(method==='DELETE'&&url.includes('/issues/2474/labels/')){labelClears++;return response({},true,204);}
    return response({});
  };
  await syncGithubOutcomes({pool,fetchImpl,token:'fake',openIssues:[issue],issueNumbers:[2474]});
  assert.strictEqual(labelAdds,0);
  assert.strictEqual(labelClears,1);
});

test('safe P1-P5 duplicate event does not create a second objective or job',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2474,state:'open',title:'[P1][CORE] dedupe',body:SAFE_AUTO_POLICY_BASE,labels:[],comments:0,html_url:'https://example/2474'};
  const first=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  const second=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(first.created,1);
  assert.strictEqual(second.created,0);
  assert.strictEqual(pool.objectives.length,1);
  assert.strictEqual(pool.jobs.length,1);
});

test('generic terminal-blocked exact current revision stays blocked',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2871,state:'open',title:'[P1][CORE] exact terminal',body:SAFE_AUTO_POLICY_BASE.replace('SAFE_AUTO_TEST','GENERIC_TERMINAL_EXACT'),labels:[],comments:0,html_url:'https://example/2871',updated_at:'2026-10-02T05:00:00Z'};
  let out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(pool.objectives.length,1);
  pool.objectives[0].status='blocked';
  issue.labels=[{name:'tigeriq:terminal-blocked'}];
  let labelClears=0;
  const fetchImpl=async(url,init={})=>{
    if(String(init.method||'GET').toUpperCase()==='DELETE'&&url.includes('/issues/2871/labels/')){
      labelClears++;
      issue.labels=[];
      return response({},true,204);
    }
    return response({});
  };
  out=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(labelClears,0);
  assert.strictEqual(pool.objectives.length,1);
});

test('generic stale terminal-blocked label clears once on fresh source revision and materializes exactly one rearm',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2872,state:'open',title:'[P1][CORE] stale terminal rearm',body:SAFE_AUTO_POLICY_BASE.replace('SAFE_AUTO_TEST','GENERIC_TERMINAL_REARM'),labels:[],comments:0,html_url:'https://example/2872',updated_at:'2026-10-02T05:00:00Z'};
  let out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,1);
  pool.objectives[0].status='blocked';
  issue.body+='\nREARM_GENERATION=2';
  issue.updated_at='2026-10-02T05:05:00Z';
  issue.labels=[{name:'tigeriq:terminal-blocked'}];
  let labelClears=0;
  const fetchImpl=async(url,init={})=>{
    if(String(init.method||'GET').toUpperCase()==='DELETE'&&url.includes('/issues/2872/labels/')){
      labelClears++;
      issue.labels=[];
      return response({},true,204);
    }
    return response({});
  };
  out=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(labelClears,1);
  assert.strictEqual(pool.objectives.length,2);
  assert.strictEqual(pool.jobs.length,2);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT_CLEAR'&&e.data?.reason==='STALE_TERMINAL_LABEL_REARM').length,1);
  const projected=parseOpenWorkIssue(issue);
  assert.ok(projected);
  assert.notStrictEqual(projected.status,'BLOCKED');
  assert.strictEqual(projected.status,'QUEUED');

  out=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(labelClears,1);
  assert.strictEqual(pool.objectives.length,2);
  assert.strictEqual(pool.jobs.length,2);
});

test('terminal outcome sync preserves old revision so a fresh executable source revision rearms exactly once',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2891,state:'open',title:'[P1][CORE] terminal revision rearm',body:SAFE_AUTO_POLICY_BASE.replace('SAFE_AUTO_TEST','TERMINAL_REVISION_REARM')+'\nLIVE_ACCEPTANCE_REQUIRED=true',labels:[],comments:0,html_url:'https://example/2891',updated_at:'2026-10-02T15:20:49Z'};
  let out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,1);
  const prior=pool.objectives[0];
  const priorRevision=prior.metadata.sourceRevision;
  prior.status='blocked';
  prior.metadata={...prior.metadata,githubClaimReported:false,githubResultReported:true,githubTerminalLabelSynced:true,liveAcceptanceRequired:true};
  issue.body+='\nREARMED_AT=2026-10-02T15:22:53Z';
  issue.updated_at='2026-10-02T15:22:53Z';
  const fetchImpl=async(url)=>{
    if(String(url).includes('/issues/2891/comments'))return response([]);
    if(String(url).endsWith('/issues/2891'))return response(issue);
    return response({});
  };
  await syncGithubOutcomes({pool,fetchImpl,token:'fake',openIssues:[issue],issueNumbers:[2891]});
  assert.strictEqual(prior.metadata.sourceRevision,priorRevision,'terminal objective must retain the revision it executed');
  out=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(pool.objectives.length,2);
  assert.notStrictEqual(pool.objectives[1].metadata.sourceRevision,priorRevision);
  const repeat=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(repeat.created,0);
  assert.strictEqual(pool.objectives.length,2);
});

test('generic stale terminal label is not cleared for explicit non-executable coordination work',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2873,state:'open',title:'[P1][CORE] coordination parent',body:SAFE_AUTO_POLICY_BASE.replace('SAFE_AUTO_TEST','GENERIC_TERMINAL_PARENT').replace('TIGERIQ_EXECUTABLE=true','TIGERIQ_EXECUTABLE=false')+'\nAUTO_QUEUE=EXCLUDED_PARENT_COORDINATION',labels:[],comments:0,html_url:'https://example/2873',updated_at:'2026-10-02T05:00:00Z'};
  pool.objectives.push({id:'OBJ-GH-2873',status:'blocked',metadata:{source:'github',issueNumber:2873,resourceScope:'GENERIC_TERMINAL_PARENT',sourceRevision:'older'}});
  issue.body+='\nREARM_GENERATION=2';
  issue.labels=[{name:'tigeriq:terminal-blocked'}];
  let labelClears=0;
  const fetchImpl=async(url,init={})=>{
    if(String(init.method||'GET').toUpperCase()==='DELETE'&&url.includes('/issues/2873/labels/')){
      labelClears++;
      return response({},true,204);
    }
    return response({});
  };
  const out=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(labelClears,0);
  assert.strictEqual(pool.objectives.length,1);
  assert.strictEqual(pool.jobs.length,0);
});

test('outcome sync retires a stale active objective when current source becomes explicitly non-executable without mutating GitHub source',async()=>{
  const pool=coreBacklogPool();
  pool.objectives.push({
    id:'OBJ-GH-2811-R-old',
    status:'active',
    summary:'stale active coordination objective',
    metadata:{source:'github',issueNumber:2811,sourceRevision:'oldrevision',resourceScope:'API_HEALTH_PARENT',githubClaimReported:true},
  });
  pool.jobs.push({id:'JOB-2811-Q',objective_id:'OBJ-GH-2811-R-old',status:'queued'});
  pool.jobs.push({id:'JOB-2811-W',objective_id:'OBJ-GH-2811-R-old',status:'waiting_resource'});
  const issue={
    number:2811,state:'open',state_reason:null,title:'[P1][API HEALTH][UI] parent owner gate',
    body:SAFE_AUTO_POLICY_BASE.replace('SAFE_AUTO_TEST','API_HEALTH_PARENT').replace('TIGERIQ_EXECUTABLE=true','TIGERIQ_EXECUTABLE=false')+'\nAUTO_QUEUE=EXCLUDED_PARENT_COORDINATION',
    labels:[],comments:0,updated_at:'2026-10-02T05:26:46Z',html_url:'https://example/2811',
  };
  let mutations=0;
  const fetchImpl=async(url,init={})=>{
    const method=String(init.method||'GET').toUpperCase();
    if(method!=='GET')mutations++;
    if(method==='GET'&&/\/issues\/2811(?:$|\?)/.test(String(url)))return response(issue);
    return response([]);
  };
  const out=await syncGithubOutcomes({pool,fetchImpl,token:'fake',openIssues:[issue],issueNumbers:[2811]});
  assert.deepStrictEqual(out,{claims:0,results:0});
  assert.strictEqual(pool.objectives[0].status,'blocked');
  assert.strictEqual(pool.objectives[0].metadata.githubSourceExecutionExcluded,true);
  assert.strictEqual(pool.objectives[0].metadata.githubSourceExecutionExclusionReason,'EXPLICIT_EXECUTION_DISABLED');
  assert.strictEqual(pool.objectives[0].metadata.githubResultReported,true);
  assert.strictEqual(pool.objectives[0].metadata.githubTerminalLabelSynced,true);
  assert.strictEqual(pool.jobs[0].status,'failed');
  assert.strictEqual(pool.jobs[1].status,'failed');
  assert.strictEqual(mutations,0,'retiring stale Core work must not label/comment/close the still-open Owner-gated issue');
});

test('safe P1-P5 same RESOURCE_SCOPE is blocked by an active writer',async()=>{
  const pool=coreBacklogPool();
  pool.objectives.push({id:'OBJ-OTHER',status:'active',metadata:{source:'github',issueNumber:2400,resourceScope:'SAFE_AUTO_TEST'}});
  const issue={number:2474,state:'open',title:'[P1][CORE] scope conflict',body:SAFE_AUTO_POLICY_BASE,labels:[],comments:0,html_url:'https://example/2474'};
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(pool.objectives.length,1);
  assert.strictEqual(pool.jobs.length,0);
});

test('safe P1-P5 active external role lease is not claimed by Core',async()=>{
  const pool=coreBacklogPool();
  const issue={number:2474,state:'open',title:'[P1][CORE] externally claimed',body:SAFE_AUTO_POLICY_BASE,labels:[],comments:1,html_url:'https://example/2474'};
  const claim={id:1,created_at:'2026-09-30T00:00:00Z',body:'[TIGERIQ_ROLE_CLAIM_V1]\nWORKER=NV12\nRESOURCE_SCOPE=SAFE_AUTO_TEST\nLEASE_UNTIL=2999-01-01T00:00:00Z'};
  const fetchImpl=async(url,init={})=>{
    if(String(init.method||'GET').toUpperCase()==='GET'&&url.includes('/issues/2474/comments?'))return response([claim]);
    return response({});
  };
  const out=await materializeGithubIssues({pool,openIssues:[issue],fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(out.externalClaims,1);
  assert.strictEqual(pool.objectives.length,0);
  assert.strictEqual(pool.jobs.length,0);
});


test('coding_issue_status_read direct action requires bounded numeric issue',()=>{
  const parsed=parsePcOperatorDirectAction('PC_OPERATOR_DIRECT_ACTION_JSON={"action":"coding_issue_status_read","issueNumber":4190,"url":"http://evil"}',false);
  assert.strictEqual(parsed.valid,true);
  assert.deepStrictEqual(parsed.action,{action:'coding_issue_status_read',issueNumber:4190});
  const bad=parsePcOperatorDirectAction('PC_OPERATOR_DIRECT_ACTION_JSON={"action":"coding_issue_status_read","issueNumber":"evil"}',false);
  assert.strictEqual(bad.valid,false);
});

test('ollama_status_read direct action is read-only and strips caller-selected transport inputs',()=>{
  const parsed=parsePcOperatorDirectAction('PC_OPERATOR_DIRECT_ACTION_JSON={"action":"ollama_status_read","url":"http://evil","host":"evil","path":"C:/evil"}',false);
  assert.strictEqual(parsed.valid,true);
  assert.deepStrictEqual(parsed.action,{action:'ollama_status_read'});
});

test('core_status_read direct action is read-only and strips caller-selected transport inputs',()=>{
  const parsed=parsePcOperatorDirectAction('PC_OPERATOR_DIRECT_ACTION_JSON={"action":"core_status_read","url":"http://evil","host":"evil","path":"C:/evil"}',false);
  assert.strictEqual(parsed.valid,true);
  assert.deepStrictEqual(parsed.action,{action:'core_status_read'});
});

test('current CI signer direct action is Owner-only and has no caller-selected inputs',()=>{
  const raw='PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_sign_current_ci_artifact"}';
  const denied=parsePcOperatorDirectAction(raw,false);
  assert.strictEqual(denied.valid,false);
  assert.strictEqual(denied.reason,'OWNER_DIRECT_REQUIRED');
  const allowed=parsePcOperatorDirectAction(raw,true);
  assert.strictEqual(allowed.valid,true);
  assert.deepStrictEqual(allowed.action,{action:'android_worker_sign_current_ci_artifact'});
  const withInput=parsePcOperatorDirectAction('PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_sign_current_ci_artifact","artifactId":"evil"}',true);
  assert.strictEqual(withInput.valid,true);
  assert.deepStrictEqual(withInput.action,{action:'android_worker_sign_current_ci_artifact'});
});

test('pc_operator public evidence prompt is opt-in, allowlisted, and forbids raw content',()=>{
  const assigned='Use exactly tigeriq_pc action=file_read path="D:\\TigerIQ\\State\\core-runtime-updater.json".';
  const plain=buildGithubPcOperatorPrompt(assigned,[]);
  assert.match(plain,/ASSIGNED ACTION:/);
  assert.doesNotMatch(plain,/PUBLIC EVIDENCE CONTRACT/);
  const prompt=buildGithubPcOperatorPrompt(assigned,['installedSha','result','notAllowed'],{directAction:true});
  assert.match(prompt,/pre-admitted typed local PC action/);
  assert.match(prompt,/REQUESTED_PUBLIC_EVIDENCE_KEYS=installedSha,result/);
  assert.doesNotMatch(prompt,/notAllowed/);
  assert.match(prompt,/copy ONLY the requested keys/);
  assert.match(prompt,/Do not echo raw file content/);
  assert.match(prompt,/never invent a value/);
  const nearLimit='x'.repeat(5700);
  assert.ok(buildGithubPcOperatorPrompt(nearLimit,[]).length<=6000);
  assert.throws(()=>buildGithubPcOperatorPrompt(nearLimit,['installedSha']),/OPENCLAW_INSTRUCTION_INVALID/);
  assert.ok(buildGithubPcOperatorPrompt(nearLimit,['installedSha'],{directAction:true}).length>6000);
});

test('oversized pc_operator public evidence prompt is terminal-blocked per source revision and rearms only after source update',async()=>{
  const pool=coreBacklogPool();
  const assigned='x'.repeat(5700);
  const baseBody=`TIGERIQ_EXECUTABLE=true
OWNER_POLICY=AUTO
OWNER_DIRECT=true
PRIORITY=P1
CAPABILITY=pc_operator
NO_CODE_CHANGE=true
NO_PC01_SHELL=true
RESOURCE_SCOPE=OPENCLAW_OVERSIZE_TEST
PUBLIC_EVIDENCE_KEYS=installedSha
ASSIGNED_ACTION
${assigned}
ACCEPTANCE
Return requested public evidence only.`;
  let issues=[{number:1609,state:'open',title:'oversized OpenClaw canary',body:baseBody,html_url:'https://example/1609'}];
  const comments=[];
  let labelAdds=0,labelClears=0;
  const fetchImpl=async(url,init={})=>{
    if(url.includes('/issues?'))return response(issues);
    const method=String(init.method||'GET').toUpperCase();
    if(method==='POST'&&url.endsWith('/issues/1609/comments')){
      comments.push(JSON.parse(init.body).body);
      return response({id:comments.length});
    }
    if(method==='POST'&&url.endsWith('/issues/1609/labels')){
      labelAdds++;
      return response([]);
    }
    if(method==='DELETE'&&url.includes('/issues/1609/labels/')){
      labelClears++;
      return response({},true,204);
    }
    return response({});
  };
  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(pool.objectives.length,0);
  assert.strictEqual(pool.jobs.length,0);
  assert.strictEqual(comments.length,1);
  assert.match(comments[0],/OPENCLAW_INSTRUCTION_INVALID/);
  assert.match(comments[0],/before objective\/job materialization/);
  let terminalFaults=pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true);
  assert.strictEqual(terminalFaults.length,1);
  assert.ok(terminalFaults[0].data.sourceRevision);
  assert.strictEqual(labelAdds,1);
  assert.strictEqual(labelClears,0);

  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(labelAdds,1);
  assert.strictEqual(labelClears,0);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,1);

  const firstRevision=terminalFaults[0].data.sourceRevision;
  issues=[{...issues[0],body:baseBody+'\nREARM_GENERATION=2'}];
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,2);
  assert.strictEqual(labelClears,1);
  assert.strictEqual(labelAdds,2);
  terminalFaults=pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true);
  assert.strictEqual(terminalFaults.length,2);
  assert.notStrictEqual(terminalFaults[1].data.sourceRevision,firstRevision);
});

test('pc_operator intake fails closed when terminal routing state cannot be read',async()=>{
  const pool=coreBacklogPool({routingFaultTerminalQueryFailures:1});
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_TERMINAL_QUERY_FAIL_CLOSED',
    'ASSIGNED_ACTION','Use exactly tigeriq_pc action=tcp_probe host="127.0.0.1" port=8798.',
    'ACCEPTANCE','Return bounded evidence.',
  ].join('\n');
  const issues=[{number:1608,state:'open',title:'terminal state query fail closed',body,html_url:'https://example/1608'}];
  await assert.rejects(
    ()=>materializeGithubIssues({pool,openIssues:issues,token:'fake'}),
    /SIMULATED_TERMINAL_ROUTING_QUERY_FAILURE/,
  );
  assert.strictEqual(pool.objectives.length,0);
  assert.strictEqual(pool.jobs.length,0);
});

test('pc_operator rearm fails closed until stale terminal label clears',async()=>{
  const pool=coreBacklogPool();
  const assigned='x'.repeat(5700);
  const baseBody=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_REARM_CLEAR','PUBLIC_EVIDENCE_KEYS=installedSha',
    'ASSIGNED_ACTION',assigned,'ACCEPTANCE','Return requested public evidence only.',
  ].join('\n');
  let issues=[{number:1610,state:'open',title:'oversized rearm clear',body:baseBody,html_url:'https://example/1610'}];
  const comments=[];
  let labelAdds=0,labelClears=0,failNextClear=true;
  const fetchImpl=async(url,init={})=>{
    if(url.includes('/issues?'))return response(issues);
    const method=String(init.method||'GET').toUpperCase();
    if(method==='POST'&&url.endsWith('/issues/1610/comments')){
      comments.push(JSON.parse(init.body).body);
      return response({id:comments.length});
    }
    if(method==='POST'&&url.endsWith('/issues/1610/labels')){
      labelAdds++;
      return response([]);
    }
    if(method==='DELETE'&&url.includes('/issues/1610/labels/')){
      labelClears++;
      if(failNextClear){
        failNextClear=false;
        return response({message:'temporary'},false,503);
      }
      return response({},true,204);
    }
    return response({});
  };

  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(labelAdds,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,1);

  issues=[{...issues[0],body:baseBody+'\nREARM_GENERATION=2'}];
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(labelAdds,1);
  assert.strictEqual(labelClears,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,1);

  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(labelClears,2);
  assert.strictEqual(comments.length,2);
  assert.strictEqual(labelAdds,2);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,2);
});


test('cleared stale oversized fault is retired for the current revision and does not delete a later blocked-objective label',async()=>{
  const pool=coreBacklogPool();
  pool.events.push({type:'ROUTING_FAULT',data:{
    issueNumber:1616,reason:'OPENCLAW_INSTRUCTION_INVALID',sourceRevision:'older',ownerVisible:true,terminalBlocked:true,
  }});
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_STALE_CLEAR_RETIRE',
    'ASSIGNED_ACTION','Use exactly tigeriq_pc action=tcp_probe host="127.0.0.1" port=8798.',
    'ACCEPTANCE','Return bounded evidence.',
  ].join('\n');
  const issue={number:1616,state:'open',title:'stale terminal clear retire',body,labels:['tigeriq:terminal-blocked'],html_url:'https://example/1616'};
  let labelClears=0;
  const fetchImpl=async(url,init={})=>{
    const method=String(init.method||'GET').toUpperCase();
    if(method==='DELETE'&&url.includes('/issues/1616/labels/')){
      labelClears++;
      issue.labels=[];
      return response({},true,204);
    }
    return response({});
  };

  let out=await materializeGithubIssues({pool,fetchImpl,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(labelClears,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT_CLEAR').length,1);

  pool.objectives[0].status='blocked';
  issue.labels=['tigeriq:terminal-blocked'];
  out=await materializeGithubIssues({pool,fetchImpl,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(labelClears,1);
  assert.deepStrictEqual(issue.labels,['tigeriq:terminal-blocked']);
});

test('PC terminal label rearm denies missing proof, current fault, owner hold and existing objective',async()=>{
  const issue={number:1616,state:'open',title:'stale terminal guarded',labels:['tigeriq:terminal-blocked'],comments:0,body:[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=PC_REARM_FENCED','ASSIGNED_ACTION','Use exactly tigeriq_pc action=tcp_probe host="127.0.0.1" port=8798.',
    'ACCEPTANCE','Return bounded evidence.'
  ].join('\n')};
  const revision=parseExecutableIssue({...issue,labels:[]}).sourceRevision;
  for(const kind of ['missing','same-revision','owner-hold','existing-objective']){
    const pool=coreBacklogPool();
    if(kind!=='missing')pool.events.push({type:'ROUTING_FAULT',data:{
      issueNumber:issue.number,reason:'OPENCLAW_INSTRUCTION_INVALID',sourceRevision:kind==='same-revision'?revision:'older',
      ownerVisible:true,terminalBlocked:true,
    }});
    if(kind==='existing-objective')pool.objectives.push({id:'OBJ-GH-1616',status:'blocked',metadata:{source:'github',issueNumber:1616,sourceRevision:'different'}});
    const input=kind==='owner-hold'?{...issue,body:'OWNER_HOLD=true\n'+issue.body}:issue;
    let writes=0;
    const fetchImpl=async(url,init={})=>{if(String(init.method||'GET').toUpperCase()!=='GET')writes++;return response([]);};
    const result=await materializeGithubIssues({pool,fetchImpl,openIssues:[input],token:'fake'});
    assert.equal(result.created,0,kind);
    assert.equal(writes,0,kind);
    assert.equal(pool.jobs.length,0,kind);
  }
});

test('OpenClaw terminal routing state is loaded once per reconciliation, not once per PC issue',async()=>{
  const pool=coreBacklogPool();
  const makeIssue=(number)=>({
    number,state:'open',title:`pc ${number}`,html_url:`https://example/${number}`,
    body:[
      'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
      'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
      `RESOURCE_SCOPE=PC_STATE_LOAD_${number}`,
      'ASSIGNED_ACTION','Use exactly tigeriq_pc action=tcp_probe host="127.0.0.1" port=8798.',
      'ACCEPTANCE','Return bounded evidence.',
    ].join('\n'),
  });
  const out=await materializeGithubIssues({pool,openIssues:[makeIssue(1617),makeIssue(1618)],token:'fake'});
  assert.strictEqual(out.created,2);
  const stateLoads=pool.queries.filter((q)=>q.includes('select type,data from tigeriq_events')&&q.includes('ROUTING_FAULT_CLEAR'));
  assert.strictEqual(stateLoads.length,1);
});

test('oversized pc_operator notification retries after transient comment failure and ignores legacy unreported faults',async()=>{
  const pool=coreBacklogPool();
  pool.events.push({type:'ROUTING_FAULT',data:{issueNumber:1611,reason:'OPENCLAW_INSTRUCTION_INVALID'}});
  const assigned='x'.repeat(5700);
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_OVERSIZE_RETRY','PUBLIC_EVIDENCE_KEYS=installedSha',
    'ASSIGNED_ACTION',assigned,'ACCEPTANCE','Return requested public evidence only.',
  ].join('\n');
  const issues=[{number:1611,state:'open',title:'oversized OpenClaw retry',body,html_url:'https://example/1611'}];
  let attempts=0;
  const comments=[];
  const fetchImpl=async(url,init={})=>{
    if(url.includes('/issues?'))return response(issues);
    if(String(init.method||'GET').toUpperCase()==='POST'&&url.endsWith('/issues/1611/comments')){
      attempts++;
      if(attempts===1)return response({message:'temporary'},false,503);
      comments.push(JSON.parse(init.body).body);
      return response({id:2});
    }
    return response({});
  };
  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,0);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT').length,2);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.ownerVisible===false&&e.data?.sourceRevision).length,1);
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.ownerVisible===true&&e.data?.terminalBlocked===true).length,1);
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(comments.length,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,1);
});

test('oversized pc_operator retries terminal label sync without reposting blocked comment',async()=>{
  const pool=coreBacklogPool();
  const assigned='x'.repeat(5700);
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_LABEL_RETRY','PUBLIC_EVIDENCE_KEYS=installedSha',
    'ASSIGNED_ACTION',assigned,'ACCEPTANCE','Return requested public evidence only.',
  ].join('\n');
  const issues=[{number:1612,state:'open',title:'oversized label retry',body,html_url:'https://example/1612'}];
  const comments=[];
  let labelAttempts=0;
  const fetchImpl=async(url,init={})=>{
    if(url.includes('/issues?'))return response(issues);
    const method=String(init.method||'GET').toUpperCase();
    if(method==='POST'&&url.endsWith('/issues/1612/comments')){
      comments.push(JSON.parse(init.body).body);
      issues[0].comments=comments.length;
      return response({id:comments.length});
    }
    if(method==='POST'&&url.endsWith('/issues/1612/labels')){
      labelAttempts++;
      if(labelAttempts===1)return response({message:'temporary'},false,503);
      return response([]);
    }
    if(method==='GET'&&url.includes('/issues/1612/comments?')){
      return response(comments.map((body,index)=>({id:index+1,body})));
    }
    return response({});
  };
  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(labelAttempts,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.ownerVisible===true).length,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,0);

  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(labelAttempts,2);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,1);

  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(comments.length,1);
  assert.strictEqual(labelAttempts,2);
});

test('oversized pc_operator blocked notice propagates GitHub rate limit to scheduler',async()=>{
  const pool=coreBacklogPool();
  const assigned='x'.repeat(5700);
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_RATE_LIMIT','PUBLIC_EVIDENCE_KEYS=installedSha',
    'ASSIGNED_ACTION',assigned,'ACCEPTANCE','Return requested public evidence only.',
  ].join('\n');
  const issues=[{number:1613,state:'open',title:'oversized rate limited',body,html_url:'https://example/1613'}];
  const fetchImpl=async(url,init={})=>{
    if(url.includes('/issues?'))return response(issues);
    if(String(init.method||'GET').toUpperCase()==='POST'&&url.endsWith('/issues/1613/comments')){
      return response({message:'rate limit'},false,429,{'retry-after':'1'});
    }
    return response({});
  };
  await assert.rejects(()=>materializeGithubIssues({pool,fetchImpl,token:'fake'}),/GITHUB_HTTP_429/);
  assert.strictEqual(pool.objectives.length,0);
  assert.strictEqual(pool.jobs.length,0);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT').length,0);
});

test('oversized pc_operator recovers blocked-comment idempotency after routing marker insert failure',async()=>{
  const pool=coreBacklogPool({routingFaultInsertFailures:2});
  const assigned='x'.repeat(5700);
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=OPENCLAW_MARKER_RECOVERY','PUBLIC_EVIDENCE_KEYS=installedSha',
    'ASSIGNED_ACTION',assigned,'ACCEPTANCE','Return requested public evidence only.',
  ].join('\n');
  const issues=[{number:1614,state:'open',title:'oversized marker recovery',body,comments:0,html_url:'https://example/1614'}];
  const comments=[];
  let labelAdds=0;
  const fetchImpl=async(url,init={})=>{
    if(url.includes('/issues?'))return response(issues);
    const method=String(init.method||'GET').toUpperCase();
    if(method==='GET'&&url.includes('/issues/1614/comments?')){
      return response(comments.map((body,index)=>({id:index+1,body})));
    }
    if(method==='POST'&&url.endsWith('/issues/1614/comments')){
      comments.push(JSON.parse(init.body).body);
      issues[0].comments=comments.length;
      return response({id:comments.length});
    }
    if(method==='POST'&&url.endsWith('/issues/1614/labels')){
      labelAdds++;
      return response([]);
    }
    return response({});
  };

  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT').length,0);

  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(comments.length,1);
  assert.ok(labelAdds>=2);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.ownerVisible===true).length>=1,true);
  assert.strictEqual(pool.events.filter((e)=>e.type==='ROUTING_FAULT'&&e.data?.terminalBlocked===true).length,1);

  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(comments.length,1);
});

test('owner-direct pc_operator GitHub intake materializes bounded OpenClaw objective',async()=>{
  const pool=coreBacklogPool();
  const body=`TIGERIQ_EXECUTABLE=true
OWNER_POLICY=AUTO
OWNER_DIRECT=true
PRIORITY=P1
CAPABILITY=pc_operator
NO_CODE_CHANGE=true
NO_PC01_SHELL=true
RESOURCE_SCOPE=OPENCLAW_TEST_SCOPE
PUBLIC_EVIDENCE_KEYS=installedSha,result
ASSIGNED_ACTION
1. tigeriq_pc tcp_probe host=127.0.0.1 port=18789
2. tigeriq_pc file_write path=D:\\TigerIQ\\State\\canary.txt content=PASS
ACCEPTANCE
Return structured PASS evidence.`;
  const issues=[{number:1608,state:'open',title:'OpenClaw canary',body,html_url:'https://example/1608'}];
  const fetchImpl=async(url)=>url.includes('/issues?')?response(issues):response({});
  const out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.issueNumber,1608);
  assert.strictEqual(pool.objectives[0].metadata.capability,'pc_operator');
  assert.strictEqual(pool.objectives[0].metadata.executionSurface,'CORE_OPENCLAW_BOUNDED');
  assert.match(pool.objectives[0].objective,/Core must dispatch only the assigned pc_operator action/);
  assert.match(pool.objectives[0].objective,/NO arbitrary PC01 shell/);
  assert.strictEqual(pool.jobs.length,1);
  assert.strictEqual(pool.jobs[0].id,'JOB-GH-1608-PC');
  assert.strictEqual(pool.jobs[0].capability,'pc_operator');
  assert.match(pool.jobs[0].prompt,/tcp_probe host=127.0.0.1 port=18789/);
  assert.match(pool.jobs[0].prompt,/REQUESTED_PUBLIC_EVIDENCE_KEYS=installedSha,result/);
  assert.match(pool.jobs[0].prompt,/Do not echo raw file content/);
  assert.doesNotMatch(pool.jobs[0].prompt,/Production\/main/);
});

test('typed direct pc_operator action keeps direct prompt and public evidence contract',async()=>{
  const pool=coreBacklogPool();
  const body=[
    'TIGERIQ_EXECUTABLE=true',
    'OWNER_POLICY=AUTO',
    'PRIORITY=P1',
    'CAPABILITY=pc_operator',
    'NO_CODE_CHANGE=true',
    'NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=RDC_RECOVERY_STATE_READBACK',
    'PUBLIC_EVIDENCE_KEYS=installedSha,result',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"file_read","path":"D:\\\\TigerIQ\\\\State\\\\core-runtime-updater.json"}',
    'ASSIGNED_ACTION',
    'Use exactly tigeriq_pc action=file_read path="D:\\\\TigerIQ\\\\State\\\\core-runtime-updater.json".',
    'ACCEPTANCE',
    'Return requested public evidence only.',
  ].join('\n');
  const issues=[{number:1935,state:'open',title:'readback',body,html_url:'https://example/1935'}];
  const fetchImpl=async(url)=>url.includes('/issues?')?response(issues):response({});
  const out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.issueNumber,1935);
  assert.strictEqual(pool.jobs.length,1);
  assert.match(pool.jobs[0].prompt,/pre-admitted typed local PC action/);
  assert.match(pool.jobs[0].prompt,/REQUESTED_PUBLIC_EVIDENCE_KEYS=installedSha,result/);
  assert.match(pool.jobs[0].prompt,/Do not echo raw file content/);
});

test('Owner-direct v0.20 CI artifact signer is admitted only as an owner-direct local action',async()=>{
  const pool=coreBacklogPool();
  const body=[
    'TIGERIQ_EXECUTABLE=true',
    'OWNER_POLICY=AUTO',
    'OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true',
    'PRIORITY=P3',
    'CAPABILITY=pc_operator',
    'NO_CODE_CHANGE=true',
    'NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=ANDROID_V020_SIGNER_ADMISSION_TEST',
    'PUBLIC_EVIDENCE_KEYS=result',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_sign_v020_ci_artifact"}',
    'ASSIGNED_ACTION',
    'Execute exactly the pre-admitted typed v0.20 CI artifact signer.',
    'ACCEPTANCE',
    'Return sanitized result evidence only.',
  ].join('\n');
  const issues=[{number:3219,state:'open',title:'v0.20 signer',body,html_url:'https://example/3219'}];
  assert.strictEqual(parseExecutableIssue({...issues[0],body:body.replace('OWNER_APPROVED_AUTONOMOUS_ANDROID=true','')}),null,'legacy owner-direct alone cannot bypass current Android fence');
  const out=await materializeGithubIssues({pool,openIssues:issues,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(out.issueNumber,3219);
  assert.strictEqual(pool.objectives[0].metadata.executionSurface,'PC_OPERATOR_DIRECT_LOCAL');
  assert.deepStrictEqual(pool.objectives[0].metadata.pcOperatorDirectAction,{action:'android_worker_sign_v020_ci_artifact'});
  assert.strictEqual(pool.objectives[0].metadata.ownerDirect,true);
  assert.strictEqual(pool.jobs[0].capability,'pc_operator');

  const noOwnerPool=coreBacklogPool();
  const noOwnerBody=body.replace('OWNER_DIRECT=true\n','');
  const blocked=await materializeGithubIssues({pool:noOwnerPool,openIssues:[{number:3220,state:'open',title:'v0.20 signer no owner',body:noOwnerBody,html_url:'https://example/3220'}],token:'fake'});
  assert.strictEqual(blocked.created,0);
  assert.strictEqual(noOwnerPool.jobs.length,0);

  const coreSource=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(coreSource,/PC_OPERATOR_DIRECT_MUTATING_ACTIONS=new Set\(\['task_start','task_stop','android_worker_sign_v020_ci_artifact'/);
  const intakeSource=readFileSync(new URL('../apps/tigeriq-core/github-intake.mjs',import.meta.url),'utf8');
  const operatorSource=readFileSync(new URL('../apps/openclaw-tigeriq-runtime/operator.mjs',import.meta.url),'utf8');
  assert.match(intakeSource,/PC_OPERATOR_DIRECT_READ_ONLY_ACTIONS=new Set\([^\n]*'android_worker_gate_c_v021_status'/);
  assert.match(intakeSource,/PC_OPERATOR_DIRECT_MUTATING_ACTIONS=new Set\([^\n]*'android_worker_gate_c_v021_enqueue_10'/);
  assert.match(operatorSource,/action === 'android_worker_gate_c_v021_status'/);
  assert.match(operatorSource,/action === 'android_worker_gate_c_v021_enqueue_10'/);
});

test('Owner-direct v0.20 signer ACL bootstrap is admitted only with owner authorization',async()=>{
  const pool=coreBacklogPool();
  const body=[
    'TIGERIQ_EXECUTABLE=true',
    'OWNER_POLICY=AUTO',
    'OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true',
    'PRIORITY=P1',
    'CAPABILITY=pc_operator',
    'NO_CODE_CHANGE=true',
    'NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=ANDROID_V020_SIGNER_ACL_TEST',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_grant_v020_signer_read_acl"}',
    'ASSIGNED_ACTION',
    'Execute exactly the fixed v0.20 signer read ACL bootstrap.',
    'ACCEPTANCE',
    'Return sanitized ACL receipt only.',
  ].join('\n');
  const issues=[{number:3301,state:'open',title:'v0.20 signer ACL',body,html_url:'https://example/3301'}];
  const out=await materializeGithubIssues({pool,openIssues:issues,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.deepStrictEqual(pool.objectives[0].metadata.pcOperatorDirectAction,{action:'android_worker_grant_v020_signer_read_acl'});
  assert.strictEqual(pool.objectives[0].metadata.ownerDirect,true);

  const noOwnerPool=coreBacklogPool();
  const blocked=await materializeGithubIssues({
    pool:noOwnerPool,
    openIssues:[{number:3302,state:'open',title:'v0.20 signer ACL no owner',body:body.replace('OWNER_DIRECT=true\n',''),html_url:'https://example/3302'}],
    token:'fake',
  });
  assert.strictEqual(blocked.created,0);
  assert.strictEqual(noOwnerPool.jobs.length,0);

  const coreSource=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(coreSource,/android_worker_sign_v020_user_context/);
  assert.match(coreSource,/android_worker_grant_v020_signer_read_acl/);
});

test('Owner-direct v0.20 signed APK chunk export is fixed and validates chunk index',async()=>{
  const pool=coreBacklogPool();
  const body=[
    'TIGERIQ_EXECUTABLE=true',
    'OWNER_POLICY=AUTO',
    'OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true',
    'PRIORITY=P1',
    'CAPABILITY=pc_operator',
    'NO_CODE_CHANGE=true',
    'NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=ANDROID_V020_EXPORT_TEST',
    'PUBLIC_EVIDENCE_KEYS=status,apkSha256,totalBytes,chunkIndex,chunkCount,chunkBytes,chunkSha256,chunkBase64',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_export_v020_signed_apk_chunk","chunkIndex":2}',
    'ASSIGNED_ACTION',
    'Export exactly one fixed signed APK chunk.',
    'ACCEPTANCE',
    'Return bounded chunk evidence only.',
  ].join('\n');
  const issues=[{number:3330,state:'open',title:'v0.20 export chunk',body,html_url:'https://example/3330'}];
  const out=await materializeGithubIssues({pool,openIssues:issues,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.deepStrictEqual(pool.objectives[0].metadata.pcOperatorDirectAction,{
    action:'android_worker_export_v020_signed_apk_chunk',chunkIndex:2,
  });
  assert.strictEqual(pool.objectives[0].metadata.ownerDirect,true);

  const highValidPool=coreBacklogPool();
  const highValid=await materializeGithubIssues({
    pool:highValidPool,
    openIssues:[{...issues[0],number:3331,body:body.replace('"chunkIndex":2','"chunkIndex":20')}],
    token:'fake',
  });
  assert.strictEqual(highValid.created,1);
  assert.deepStrictEqual(highValidPool.objectives[0].metadata.pcOperatorDirectAction,{
    action:'android_worker_export_v020_signed_apk_chunk',chunkIndex:20,
  });

  const badPool=coreBacklogPool();
  const bad=await materializeGithubIssues({
    pool:badPool,
    openIssues:[{...issues[0],number:3332,body:body.replace('"chunkIndex":2','"chunkIndex":32')}],
    token:'fake',
  });
  assert.strictEqual(bad.created,0);
  assert.strictEqual(badPool.jobs.length,0);

  const noOwnerPool=coreBacklogPool();
  const noOwner=await materializeGithubIssues({
    pool:noOwnerPool,
    openIssues:[{...issues[0],number:3333,body:body.replace('OWNER_DIRECT=true\n','')}],
    token:'fake',
  });
  assert.strictEqual(noOwner.created,0);
  assert.strictEqual(noOwnerPool.jobs.length,0);
});

test('Owner-direct v0.21 CI artifact signer is admitted only as fixed local action',async()=>{
  const pool=coreBacklogPool();
  const body=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true','PRIORITY=P1',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=ANDROID_V021_CI_SIGN_TEST',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_sign_v021_ci_artifact"}',
    'ASSIGNED_ACTION','Sign exactly the pinned v0.21 CI artifact with the existing canonical signer.','ACCEPTANCE','Return bounded receipt only.',
  ].join('\n');
  const issues=[{number:35710,state:'open',title:'v021 ci sign',body,html_url:'https://example/35710'}];
  const out=await materializeGithubIssues({pool,openIssues:issues,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.deepStrictEqual(pool.objectives[0].metadata.pcOperatorDirectAction,{action:'android_worker_sign_v021_ci_artifact'});
  assert.strictEqual(pool.objectives[0].metadata.ownerDirect,true);

  const noOwnerPool=coreBacklogPool();
  const blocked=await materializeGithubIssues({
    pool:noOwnerPool,
    openIssues:[{...issues[0],number:35711,body:body.replace('OWNER_DIRECT=true\n','')}],
    token:'fake',
  });
  assert.strictEqual(blocked.created,0);
  assert.strictEqual(noOwnerPool.jobs.length,0);
});

test('Owner-direct v0.21 release export and manifest publish validate bounded inputs',async()=>{
  const exportPool=coreBacklogPool();
  const exportBody=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true','PRIORITY=P3',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=ANDROID_V021_EXPORT_TEST',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_export_v021_signed_apk_chunk","chunkIndex":3}',
    'ASSIGNED_ACTION','Export one v0.21 signed APK chunk.','ACCEPTANCE','Return bounded evidence.',
  ].join('\n');
  const exportOut=await materializeGithubIssues({pool:exportPool,openIssues:[{number:35420,state:'open',title:'v021 export',body:exportBody,html_url:'https://example/35420'}],token:'fake'});
  assert.strictEqual(exportOut.created,1);
  assert.deepStrictEqual(exportPool.objectives[0].metadata.pcOperatorDirectAction,{action:'android_worker_export_v021_signed_apk_chunk',chunkIndex:3});

  const publishPool=coreBacklogPool();
  const publishBody=[
    'TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true','PRIORITY=P3',
    'CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=ANDROID_V021_MANIFEST_TEST',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"android_worker_publish_v021_manifest","driveFileId":"1AbCdEfGhIjKlMnOpQrStUv"}',
    'ASSIGNED_ACTION','Publish v0.21 runtime manifest.','ACCEPTANCE','Use canonical Drive id only.',
  ].join('\n');
  const publishOut=await materializeGithubIssues({pool:publishPool,openIssues:[{number:35421,state:'open',title:'v021 manifest',body:publishBody,html_url:'https://example/35421'}],token:'fake'});
  assert.strictEqual(publishOut.created,1);
  assert.deepStrictEqual(publishPool.objectives[0].metadata.pcOperatorDirectAction,{action:'android_worker_publish_v021_manifest',driveFileId:'1AbCdEfGhIjKlMnOpQrStUv'});

  const badIdPool=coreBacklogPool();
  const bad=await materializeGithubIssues({pool:badIdPool,openIssues:[{number:35422,state:'open',title:'bad drive id',body:publishBody.replace('1AbCdEfGhIjKlMnOpQrStUv','https://evil.example/x'),html_url:'https://example/35422'}],token:'fake'});
  assert.strictEqual(bad.created,0);
  assert.strictEqual(badIdPool.jobs.length,0);

  const noOwnerPool=coreBacklogPool();
  const noOwner=await materializeGithubIssues({pool:noOwnerPool,openIssues:[{number:35423,state:'open',title:'no owner',body:exportBody.replace('OWNER_DIRECT=true\n',''),html_url:'https://example/35423'}],token:'fake'});
  assert.strictEqual(noOwner.created,0);
  assert.strictEqual(noOwnerPool.jobs.length,0);
});
test('typed direct pc_operator action remains executable when explanatory prompt exceeds OpenClaw limit',async()=>{
  const pool=coreBacklogPool();
  const assigned='x'.repeat(6500);
  const body=[
    'TIGERIQ_EXECUTABLE=true',
    'OWNER_POLICY=AUTO',
    'OWNER_DIRECT=true','OWNER_APPROVED_AUTONOMOUS_ANDROID=true',
    'PRIORITY=P1',
    'CAPABILITY=pc_operator',
    'NO_CODE_CHANGE=true',
    'NO_PC01_SHELL=true',
    'RESOURCE_SCOPE=DIRECT_OVERSIZE_TEST',
    'PUBLIC_EVIDENCE_KEYS=installedSha',
    'PC_OPERATOR_DIRECT_ACTION_JSON={"action":"file_read","path":"D:\\\\TigerIQ\\\\State\\\\core-runtime-updater.json"}',
    'ASSIGNED_ACTION',
    assigned,
    'ACCEPTANCE',
    'Return requested public evidence only.',
  ].join('\n');
  const issues=[{number:1610,state:'open',title:'direct oversized explanation',body,html_url:'https://example/1610'}];
  const out=await materializeGithubIssues({pool,openIssues:issues,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(out.issueNumber,1610);
  assert.strictEqual(pool.objectives[0].metadata.executionSurface,'PC_OPERATOR_DIRECT_LOCAL');
  assert.strictEqual(pool.jobs.length,1);
  assert.ok(pool.jobs[0].prompt.length>6000);
});

test('Core manager excludes deterministic pc_operator execution surfaces',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(core,/not in \('CORE_OPENCLAW_BOUNDED','PC_OPERATOR_DIRECT_LOCAL','CORE_UI','MOBILE_WORKER'\)/);
  assert.match(core,/reconcileCoreDirectPcOperatorObjectives/);
  assert.match(core,/PC_OPERATOR_DIRECT_OBJECTIVE_RECONCILED/);
});

test('P0 is excluded while system-routed P1-P5 materialize in priority order',async()=>{
  const pool=coreBacklogPool();
  const issues=[
    {number:30,state:'open',title:'Owner-only P0',body:`${READ_ONLY_BASE}\nPRIORITY=P0\nRESOURCE_SCOPE=S30`,html_url:'https://example/30'},
    {number:20,state:'open',title:'P2',body:`${READ_ONLY_BASE}\nOWNER_DIRECT=true\nPRIORITY=P2\nRESOURCE_SCOPE=S20`,html_url:'https://example/20'},
    {number:10,state:'open',title:'P1',body:`${READ_ONLY_BASE}\nOWNER_DIRECT=true\nPRIORITY=P1\nRESOURCE_SCOPE=S10`,html_url:'https://example/10'},
  ];
  const fetchImpl=async(url)=>url.includes('/issues?')?response(issues):response({});
  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,2);
  assert.deepStrictEqual(out.createdItems.map(item=>item.issueNumber),[10,20]);
  assert.deepStrictEqual(pool.objectives.map(item=>item.priority),['P1','P2']);
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(pool.objectives.filter(o=>o.status==='active').length,2);
});

test('same-revision reopen marker does not rematerialize; explicit source revision rearm does',async()=>{
  const pool=coreBacklogPool();
  const baseBody=`${READ_ONLY_BASE}\nOWNER_DIRECT=true\nPRIORITY=P1`;
  let issues=[{number:50,state:'open',state_reason:null,updated_at:'2026-09-23T01:00:00Z',title:'Rearm me',body:baseBody,html_url:'https://example/50'}];
  const fetchImpl=async(url)=>url.includes('/issues?')?response(issues):response({});
  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.issueNumber,50);
  assert.strictEqual(pool.objectives.length,1);

  pool.objectives[0].status='completed';
  pool.objectives[0].metadata.githubClosed=true;

  // Reopened/stale OPEN snapshot with the exact same title/body must not create
  // a second objective for the same source revision.
  issues=[{...issues[0],state_reason:'reopened',updated_at:'2026-09-23T02:00:00Z'}];
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(pool.objectives.length,1);

  // A legitimate rearm changes canonical source content and therefore sourceRevision.
  issues=[{...issues[0],body:`${baseBody}\nREARMED_AT=2026-09-23T02:05:00Z`,updated_at:'2026-09-23T02:05:00Z'}];
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.issueNumber,50);
  assert.strictEqual(pool.objectives.length,2);
  assert.match(pool.objectives[1].id,/^OBJ-GH-50-R/);
  assert.strictEqual(pool.objectives[1].metadata.rearmedFromObjectiveId,'OBJ-GH-50');
});

test('different GitHub dispatch lanes do not starve each other',async()=>{
  const pool=coreBacklogPool();
  const reasoningBody=['TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1','CAPABILITY=reasoning','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','RESOURCE_SCOPE=REASONING_ACTIVE'].join('\n');
  const pcBody=['TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1','CAPABILITY=pc_operator','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','RESOURCE_SCOPE=PC_STATE','ASSIGNED_ACTION','tigeriq_pc file_write path=D:\\TigerIQ\\State\\lane-canary.txt content=PASS','ACCEPTANCE','PASS'].join('\n');
  let issues=[{number:91,state:'open',title:'reasoning active',body:reasoningBody,html_url:'https://example/91'}];
  const fetchImpl=async(url)=>url.includes('/issues?')?response(issues):response({});
  let out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.issueNumber,91);
  assert.strictEqual(pool.objectives.at(-1).metadata.dispatchLane,'CORE_REASONING');
  issues=[
    {number:92,state:'open',title:'pc operator P0',body:pcBody,html_url:'https://example/92'},
    {number:91,state:'open',title:'reasoning active',body:reasoningBody,html_url:'https://example/91'},
  ];
  out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.issueNumber,92);
  assert.strictEqual(pool.objectives.at(-1).metadata.dispatchLane,'PC_OPERATOR');
  assert.strictEqual(pool.objectives.filter(o=>o.status==='active').length,2);
});

test('App Chrome deploy-request State work is excluded from Core after LOCAL-only migration',async()=>{
  const pool=coreBacklogPool();
  const body=['TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','OWNER_DIRECT=true','PRIORITY=P1','CAPABILITY=pc_operator','APP_CHROME_REQUEST_ONLY=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','RESOURCE_SCOPE=APP_CHROME_DEPLOY_REQUEST_STATE','ASSIGNED_ACTION','Use tigeriq_pc file_write only:','path=D:\\TigerIQ\\State\\appchrome-install-request.json','Then use tigeriq_pc file_read on the same path.','ACCEPTANCE','PASS'].join('\n');
  const issue={number:1881,state:'open',title:'[P0][OPENCLAW] request state',body,html_url:'https://example/1881'};
  assert.strictEqual(parseExecutableIssue(issue),null);
  const out=await materializeGithubIssues({pool,openIssues:[issue],token:'fake'});
  assert.strictEqual(out.created,0);
  assert.strictEqual(pool.objectives.length,0);
  assert.strictEqual(pool.jobs.length,0);
});

test('preferred and default NV03 review are excluded from generic Core intake to avoid duplicate review',async()=>{
  for(const preferred of [true,false]){
    const pool=coreBacklogPool();
    const lines=['TIGERIQ_EXECUTABLE=true','OWNER_POLICY=AUTO','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','CAPABILITY=review','PRIORITY=P1','EXECUTION_SURFACE=CORE_READ_ONLY','RESOURCE_SCOPE=REVIEW_PR_X'];
    if(preferred)lines.push('PREFERRED_REVIEWER=NV03');
    const issues=[{number:preferred?1874:1875,state:'open',title:'UI review',body:lines.join('\n'),html_url:'https://example/review'}];
    const fetchImpl=async(url)=>url.includes('/issues?')?response(issues):response({});
    const out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
    assert.strictEqual(out.created,0);assert.strictEqual(pool.objectives.length,0);
  }
});
test('terminal objective orphan queued and waiting_resource jobs are failed closed',async()=>{
  const pool=coreBacklogPool();
  pool.objectives.push({id:'OBJ-OLD',status:'blocked',metadata:{source:'api'}});
  pool.jobs.push({id:'JOB-Q',objective_id:'OBJ-OLD',status:'queued'},{id:'JOB-W',objective_id:'OBJ-OLD',status:'waiting_resource'},{id:'JOB-D',objective_id:'OBJ-OLD',status:'done'});
  const out=await cleanupTerminalObjectiveJobs({pool});
  assert.strictEqual(out.cleaned,2);
  assert.strictEqual(pool.jobs.find(j=>j.id==='JOB-Q').status,'failed');
  assert.strictEqual(pool.jobs.find(j=>j.id==='JOB-W').status,'failed');
  assert.strictEqual(pool.jobs.find(j=>j.id==='JOB-D').status,'done');
});



test('accepted sibling reuse is exact-revision and exact-scope gated',()=>{
  const current={sourceRevision:'rev-1',resourceScope:'scope-a'};
  const accepted={
    sourceRevision:'rev-1',
    resourceScope:'scope-a',
    liveAcceptancePass:true,
    liveAcceptanceRevision:'rev-1',
    liveAcceptanceEvidenceCommentId:123,
    finalReviewPass:true,
    finalReviewRevision:'rev-1',
    finalReviewJobId:'JOB-REVIEW',
    finalReviewerEmployeeId:'NV18',
  };
  const patch=reusableAcceptedSiblingMetadata(current,accepted,{liveRequired:true,finalReviewRequired:true});
  assert.strictEqual(patch.liveAcceptancePass,true);
  assert.strictEqual(patch.finalReviewPass,true);
  assert.strictEqual(patch.finalReviewJobId,'JOB-REVIEW');
  assert.strictEqual(reusableAcceptedSiblingMetadata({...current,sourceRevision:'rev-2'},accepted,{liveRequired:true,finalReviewRequired:true}),null);
  assert.strictEqual(reusableAcceptedSiblingMetadata({...current,resourceScope:'scope-b'},accepted,{liveRequired:true,finalReviewRequired:true}),null);
  assert.strictEqual(reusableAcceptedSiblingMetadata(current,{...accepted,finalReviewRevision:'old'}, {liveRequired:true,finalReviewRequired:true}),null);
  assert.strictEqual(reusableAcceptedSiblingMetadata(current,{...accepted,liveAcceptancePass:false}, {liveRequired:true,finalReviewRequired:true}),null);
});

test('closed accepted sibling inheritance runs before new live/final review orchestration',()=>{
  const source=readFileSync(new URL('../apps/tigeriq-core/github-intake.mjs',import.meta.url),'utf8');
  const sync=source.slice(source.indexOf('export async function syncGithubOutcomes'));
  const inheritAt=sync.indexOf('const inheritedAcceptedSibling=dependencyGate.allow?await inheritClosedAcceptedSiblingCompletion');
  const acceptanceAt=sync.indexOf('if(!inheritedAcceptedSibling&&(row.metadata?.liveAcceptanceRequired===true||row.metadata?.finalReviewRequired===true))');
  const ensureAt=sync.indexOf('ensureFinalLiveReviewJob');
  assert.ok(inheritAt>0);
  assert.ok(acceptanceAt>inheritAt);
  assert.ok(ensureAt>acceptanceAt);
});

test('closed source issue terminalizes stale active GitHub objective and releases intake lock',async()=>{
  const pool=coreBacklogPool();
  pool.objectives.push({
    id:'OBJ-GH-1620-Rstale',
    status:'active',
    summary:'',
    metadata:{
      source:'github',
      issueNumber:1620,
      executionSurface:'CORE_OPENCLAW_BOUNDED',
      githubClaimReported:true,
      githubResultReported:true,
      sourceRevision:'old',
    },
  });
  const closed={number:1620,state:'closed',state_reason:'not_planned',closed_at:'2026-09-23T10:43:42Z',title:'stale canary',body:''};
  const nextIssue={number:60,state:'open',state_reason:null,updated_at:'2026-09-23T10:44:00Z',title:'next read-only work',body:READ_ONLY_BASE+'\nOWNER_DIRECT=true\nPRIORITY=P1\nRESOURCE_SCOPE=NEXT_READ_ONLY',html_url:'https://example/60'};
  const fetchImpl=async(url)=>{
    if(url.endsWith('/issues/1620'))return response(closed);
    if(url.includes('/issues?'))return response([nextIssue]);
    return response({});
  };
  const sync=await syncGithubOutcomes({pool,fetchImpl,token:'fake'});
  assert.deepStrictEqual(sync,{claims:0,results:0});
  assert.strictEqual(pool.objectives[0].status,'blocked');
  assert.strictEqual(pool.objectives[0].metadata.githubSourceState,'closed');
  assert.strictEqual(pool.objectives[0].metadata.githubSourceStateReason,'not_planned');

  const out=await materializeGithubIssues({pool,fetchImpl,token:'fake'});
  assert.strictEqual(out.created,1);
  assert.strictEqual(out.issueNumber,60);
  assert.strictEqual(pool.objectives.at(-1).metadata.issueNumber,60);
});

test('CORE_REVIEW GitHub objectives bypass generic manager and queue one direct review job',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const helperAt=core.indexOf('async function reconcileGithubCoreReviewObjective(o)');
  const managerAt=core.indexOf('async function managerTick()');
  const managerSlice=core.slice(managerAt,managerAt+4000);
  assert.ok(helperAt>0&&helperAt<managerAt);
  assert.match(core,/dispatchLane!=='CORE_REVIEW'/);
  assert.match(core,/values\(\$1,\$2,\$3,\$4,'review','github_review','queued',2\)/);
  assert.match(core,/\[TIGERIQ_INDEPENDENT_REVIEW_V1\]/);
  assert.match(core,/REVIEW=PASS\|CHANGES_REQUIRED/);
  assert.match(managerSlice,/if\(await reconcileGithubCoreReviewObjective\(o\)\) return;/);
  assert.ok(core.indexOf('reconcileGithubCoreReviewObjective(o)',managerAt)<core.indexOf('callManagerDecision(',managerAt));
  assert.ok(core.indexOf('callManagerDecision(',managerAt)>managerAt);
});

test('CORE_REVIEW direct path preserves strict targetWorker routing and terminal evidence',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(core,/preferredEmployeeId:j\.objective_metadata\?\.targetWorker\|\|null/);
  assert.ok(core.includes("CORE_REVIEW ${changesRequired?'changes required':'completed'} by ${reviewer}/${provider}"));
  assert.match(core,/GITHUB_CORE_REVIEW_COMPLETED/);
  assert.match(core,/GITHUB_CORE_REVIEW_BLOCKED/);
});


test('CORE_REVIEW evidence parser enforces exact reviewed head and structured decision',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const start=core.indexOf('export function parseGithubCoreReviewEvidence');
  const end=core.indexOf('\n}\n\nasync function reconcileGithubCoreReviewObjective',start)+2;
  assert.ok(start>0&&end>start);
  const source=core.slice(start,end).replace(/^export\s+/,'');
  const parse=(new Function(`${source}; return parseGithubCoreReviewEvidence;`))();
  const prompt='TARGET_HEAD=abcdef1234567890\nReview this exact head.';
  const valid=[
    '[TIGERIQ_INDEPENDENT_REVIEW_V1]',
    'REVIEW=PASS',
    'TARGET_HEAD=abcdef1234567890',
    'SUMMARY=checks and diff match',
    'FINDINGS=NONE',
  ].join('\n');
  assert.deepStrictEqual(parse(valid,prompt),{
    schema:'TIGERIQ_INDEPENDENT_REVIEW_V1',
    decision:'PASS',
    targetHead:'abcdef1234567890',
    summary:'checks and diff match',
    findings:'NONE',
  });
  assert.throws(()=>parse(valid.replace('abcdef1234567890','deadbeef'),prompt),/CORE_REVIEW_EVIDENCE_INVALID/);
  assert.throws(()=>parse(valid.replace('REVIEW=PASS','REVIEW=MAYBE'),prompt),/CORE_REVIEW_EVIDENCE_INVALID/);
});

test('github_review job validates reviewer evidence before terminal done write',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const run=core.slice(core.indexOf('async function claimJob()'),core.indexOf('async function callManagerDecision'));
  assert.match(run,/if\(j\.kind==='github_review'\)[\s\S]{0,300}reviewEvidence=parseGithubCoreReviewEvidence\(routed\.text,j\.prompt\)/);
  assert.match(run,/reviewEvidence/);
});

test('github_api_autowork excludes archived FREE API roster while preserving explicit LOCAL',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(core,/const CORE_AUTOWORK_EMPLOYEES = Object\.freeze\(\['NV11','NV12'\]\.filter\(id=>!isRetiredCloudApi\(id\)\)\)/);
  assert.match(core,/const employeeAllowlist=j\.kind==='github_api_autowork'\?githubAutoworkEmployeeAllowlist\(j,CORE_AUTOWORK_EMPLOYEES\):stabilityAllowlist/);
  assert.match(core,/profile:effectiveCoreJobRoutingProfile\(j\)/);
  assert.match(core,/taskKind==='github_api_autowork'\s*\? new Set\(githubAutoworkEmployeeAllowlist\(job,CORE_AUTOWORK_EMPLOYEES\)\)/);
  assert.match(core,/employeeAllowlist\.size/);
  assert.match(core,/employeeAllowlist\.has\(String\(x\.employee_id\|\|''\)\.toUpperCase\(\)\)/);
});


test('GitHub backlog fallback cadence stays fast and bounded',()=>{
  assert.equal(GITHUB_RECONCILE_INTERVAL_MS,30000);
  assert.equal(GITHUB_MATERIALIZE_BATCH_DEFAULT,12);
  const launcher=readFileSync(new URL('../scripts/tigeriq-core/run-core.ps1',import.meta.url),'utf8');
  assert.match(launcher,/TIGERIQ_GITHUB_RECONCILE_MS='30000'/);
  assert.doesNotMatch(launcher,/TIGERIQ_GITHUB_RECONCILE_MS='300000'/);
});


test('CORE_REVIEW CHANGES_REQUIRED blocks objective instead of closing review as completed',()=>{
  const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.match(core,/decision==='CHANGES_REQUIRED'/);
  assert.match(core,/changesRequired\?'blocked':'completed'/);
  assert.match(core,/GITHUB_CORE_REVIEW_CHANGES_REQUIRED/);
});

test('GH-5290 native Owner triage may not publish completed status before dual acceptance',async()=>{
  const checked=bool=>bool?'x':' ';
  for(const checklistAccepted of [false,true]){
    const evidence='[receipt](https://github.com/newsdayads/tigeriq-ai-lab/issues/5290#issuecomment-6381574751)';
    const body=[
      'TIGERIQ_JOB_V1','SOURCE=AUTHENTICATED_OWNER_WORK_CARD',
      'PARENT_ISSUE=#5252','OWNER_REQUEST_ID=3d1c32c4-9fe1-4157-b362-923aef2bb64f',
      'OWNER_REQUEST_RECEIPT=https://github.com/newsdayads/tigeriq-ai-lab/issues/5252#issuecomment-6379870823',
      'PRIORITY=P1','RESOURCE_SCOPE=TIGERIQ_OWNER_DIRECTIVE_TRIAGE_5252',
      '## STRUCTURED_PROGRESS_CHECKLIST',
      '- ['+checked(checklistAccepted)+'] R01 — read source '+(checklistAccepted?evidence:''),
      '- ['+checked(checklistAccepted)+'] R02 — Core worker result '+(checklistAccepted?evidence:'')
    ].join('\n');
    const ghIssue={number:5290,state:'open',body,title:'[P1] Owner Core intake',labels:[],comments:0,updated_at:'2026-10-24T08:00:00Z'};
    const pool=coreBacklogPool();
    pool.objectives.push({
      id:'OBJ-GH-5290',status:'completed',summary:'Source planning complete, not yet Owner accepted',
      metadata:{source:'github',issueNumber:5290,resourceScope:'TIGERIQ_OWNER_DIRECTIVE_TRIAGE_5252',
        githubClaimReported:true,githubResultReported:false,githubCompletionPending:false},
    });
    let commentsPosted=0;
    const fetchImpl=async(url,options={})=>{
      if(String(options.method||'GET').toUpperCase()==='POST'&&url.includes('/comments')){
        commentsPosted++;return response({id:99});
      }
      if(url.endsWith('/issues/5290'))return response(ghIssue);
      return response({});
    };
    await syncGithubOutcomes({pool,fetchImpl,token:'fake',openIssues:[ghIssue],issueNumbers:[5290]});
    assert.strictEqual(commentsPosted,0,'unaccepted Owner result may not be posted');
    assert.equal(pool.objectives[0].status,'completed','preserve genuine source output');
    assert.notEqual(pool.objectives[0].metadata.githubResultReported,true);
    assert.equal(pool.objectives[0].metadata.githubOwnerTriagePendingReason,
      checklistAccepted?'NATIVE_CORE_JOB_NOT_VERIFIED':'GITHUB_CHECKLIST_PENDING');
  }
});

test('explicit AUTO_QUEUE=EXCLUDED* and TIGERIQ_EXECUTABLE=false remain denied under optOut=true',()=>{
  const base={number:5943,state:'open',title:'[P1][CORE] NV10 pause',labels:[],html_url:'https://example/5943'};
  for(const extra of [
    'AUTO_QUEUE=EXCLUDED',
    'AUTO_QUEUE=EXCLUDED_OWNER_RUNTIME_PAUSE_PENDING',
    'TIGERIQ_EXECUTABLE=false',
  ]){
    const body=[
      'PRIORITY=P1',
      'OWNER_POLICY=AUTO',
      'RESOURCE_SCOPE=CORE_NV10_PAUSE',
      'NO_PAID_COST=true',
      'NO_CREDENTIAL_CHANGE=true',
      'NO_SECURITY_BOUNDARY_CHANGE=true',
      'NO_DESTRUCTIVE=true',
      extra,
    ].join('\n');
    const admission=safeAutoWorkAdmission({...base,body},{optOut:true});
    assert.strictEqual(admission.eligible,false);
  }
});
