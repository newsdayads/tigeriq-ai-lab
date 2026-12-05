import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {githubAutoworkEmployeeAllowlist} from '../apps/tigeriq-core/objective-local-routing.mjs';

const core=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const start=core.indexOf('async function claimResource(');
const end=core.indexOf('\nfunction validateRoutedOutput',start);
assert.ok(start>=0&&end>start,'claimResource source boundaries must exist');
const claimSource=core.slice(start,end);
const makeClaim=({baseline=['NV11','NV12'],queryRows=[]}={})=>{
  const pool={queryCalls:[],connectCalls:0,async query(...args){this.queryCalls.push(args);return {rows:queryRows};},async connect(){this.connectCalls++;throw new Error('UNEXPECTED_CONNECT');}};
  const claim=new Function(
    'pool','deriveRoutingProfile','githubAutoworkEmployeeAllowlist','CORE_AUTOWORK_EMPLOYEES',
    'taskPerformance','routingFunctionalEvidence','stabilityV2BatchIdentityFromJobId',
    'githubAutoworkZeroCostResource','apiDoctorResourceEligibleForCapability',
    'withFunctionalRoutingEvidence','rankCandidates','functionalReprobeCandidates',
    `${claimSource}; return claimResource;`
  )(
    pool,
    ()=> 'AUTO',
    githubAutoworkEmployeeAllowlist,
    baseline,
    async()=>new Map(),
    async()=>new Map(),
    ()=>null,
    ()=>true,
    ()=>true,
    row=>row,
    ()=>({chosen:null,candidates:[]}),
    ()=>[],
  );
  return {claim,pool};
};

test('empty/missing/malformed GitHub auto-work allowlists deny before DB or lease side effects',async()=>{
  const cases=[
    ['missing',{}],
    ['empty', {employeeAllowlist:[]}],
    ['wrong-type', {employeeAllowlist:'NV09'}],
    ['retry-NV09', {employeeAllowlist:['NV09'],preferredEmployeeId:'NV09'}],
    ['NV10', {employeeAllowlist:['NV10'],preferredEmployeeId:'NV10'}],
    ['retired-NV11-NV12', {employeeAllowlist:['NV11','NV12']}],
    ['mixed-unapproved', {employeeAllowlist:['NV09','NV10','NV11','NV12']}],
  ];
  for(const [name,options] of cases){
    const {claim,pool}=makeClaim();
    const result=await claim('coding',`JOB-${name}`,[],{taskKind:'github_api_autowork',...options});
    assert.equal(result,null,name);
    assert.equal(pool.queryCalls.length,0,`${name}: no DB read`);
    assert.equal(pool.connectCalls,0,`${name}: no transaction/lease`);
  }
});

test('a future canonical allowed employee passes the fence but still needs normal candidate selection',async()=>{
  const {claim,pool}=makeClaim({baseline:['NV09']});
  const result=await claim('coding','JOB-allowed',[],{taskKind:'github_api_autowork',employeeAllowlist:['NV09'],preferredEmployeeId:'NV09',localInferenceSlotHeld:true});
  assert.equal(result,null);
  assert.equal(pool.queryCalls.length,1,'allowed roster proceeds to normal candidate read');
  assert.equal(pool.connectCalls,0,'no resource row means no claim transaction');
});

test('non-GitHub coding retains its existing admission path',async()=>{
  const {claim,pool}=makeClaim();
  const result=await claim('coding','JOB-normal',[],{taskKind:'coding',localInferenceSlotHeld:true});
  assert.equal(result,null);
  assert.equal(pool.queryCalls.length,1,'non-autowork path is not blocked by this fence');
  assert.equal(pool.connectCalls,0);
});

test('the fail-closed guard precedes the first resource database query',()=>{
  const guard=claimSource.indexOf("if(taskKind==='github_api_autowork'){");
  const firstRead=claimSource.indexOf('const q=await pool.query');
  assert.ok(guard>=0&&firstRead>guard);
  assert.match(claimSource,/if\(!scoped\.length\)return null/);
  assert.match(claimSource,/options=\{\.\.\.options,employeeAllowlist:scoped\}/);
});
