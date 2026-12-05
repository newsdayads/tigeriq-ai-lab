import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyWorkOrder,resolveQuotaFailoverChain} from '../apps/tigeriq-core/work-routing-policy.mjs';
import {githubAutoworkEmployeeAllowlist,githubAutoworkZeroCostResource} from '../apps/tigeriq-core/objective-local-routing.mjs';
import {isRetiredCloudApi} from '../apps/shared/legacy-cloud-api-retirement.mjs';

test('NV21 requires explicit DATA_CLASS=public-or-synthetic and coding capability',()=>{
  const r=classifyWorkOrder('PRIORITY=P1\nTARGET_EMPLOYEE=NV21\nCAPABILITY=coding');
  assert.equal(r.route,'HOLD_OWNER');assert.equal(r.autonomous,false);
  assert.equal(r.workerId,null);assert.equal(r.routingReason,'NV21_TYPED_CODING_PUBLIC_SYNTHETIC_REQUIRED');
  const ok=classifyWorkOrder('PRIORITY=P1\nTARGET_EMPLOYEE=NV21\nCAPABILITY=coding\nDATA_CLASS=public-or-synthetic');
  assert.equal(ok.route,'CODING');assert.equal(ok.autonomous,true);
  assert.equal(ok.workerId,'NV21');assert.equal(ok.typedDispatchOnly,true);
});
test('stopped and archived employee assignments require explicit reassignment',()=>{
  for(const id of ['NV01','NV05',...Array.from({length:10},(_,i)=>'NV'+(11+i))]){
    const r=classifyWorkOrder('PRIORITY=P1\nTARGET_EMPLOYEE='+id+'\nCAPABILITY=coding');
    assert.equal(r.autonomous,false,id);assert.equal(r.workerId,null,id);
    assert.equal(r.routingReason,'EMPLOYEE_ARCHIVED_REASSIGN_REQUIRED',id);
  }
});
test('old review fallback grant cannot resurrect archived API or use direct-only NV21',()=>{
  for(const id of ['NV01','NV05','NV17','NV21']){
    const r=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review\nPREFERRED_REVIEWER='+id+'\nREVIEW_FALLBACK_EMPLOYEE='+id+'\nREVIEW_FALLBACK_REASON=NV03_UNAVAILABLE');
    assert.equal(r.workerId,'NV03');assert.equal(r.route,'UI');
  }
});
test('research excludes archived or direct-only preferred resource',()=>{
  for(const id of ['NV01','NV05','NV17','NV21']){
    const r=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=research\nPREFERRED_REVIEWER='+id);
    assert.equal(r.workerId,'NV04');assert.equal(r.route,'UI');
  }
});
test('P0, mobile and current NV06/NV09 specialist routes remain unchanged',()=>{
  assert.equal(classifyWorkOrder('PRIORITY=P0\nTARGET_EMPLOYEE=NV21\nCAPABILITY=coding').route,'HOLD_OWNER');
  assert.equal(classifyWorkOrder('PRIORITY=P2\nCAPABILITY=mobile_worker').route,'MOBILE_WORKER');
  assert.equal(classifyWorkOrder('PRIORITY=P2\nCAPABILITY=pc_operator').workerId,'NV06');
  assert.equal(classifyWorkOrder('PRIORITY=P2\nCAPABILITY=coding\nTARGET_EMPLOYEE=NV09').route,'CODING');
});
test('specialist failover never borrows manager or PC operator for unrelated task',()=>{
  assert.deepEqual(resolveQuotaFailoverChain({capability:'coding',failedWorker:'NV02',workerStates:{NV09:'OFFLINE'}}).chain,['NV02','NV09','NV03']);
  assert.equal(resolveQuotaFailoverChain({capability:'coding',failedWorker:'NV02',workerStates:{NV09:'OFFLINE'}}).nextWorker,'NV03');
  assert.equal(resolveQuotaFailoverChain({capability:'api_doctor',failedWorker:'NV10'}).nextWorker,null);
  assert.deepEqual(resolveQuotaFailoverChain({capability:'research'}).chain,['NV04','NV03']);
});
test('stale API allowlist targets cannot re-admit archived or direct-only identities',()=>{
  const baseline=['nv10','NV10','NV11','NV20','NV21','NV01','NV05'];
  const j={kind:'github_api_autowork',objective_metadata:{ownerDirect:true,admissionMode:'SAFE_P1_P5_POLICY',targetWorker:'NV17'}};
  assert.deepEqual(githubAutoworkEmployeeAllowlist(j,baseline),['NV10']);
  assert.equal(githubAutoworkZeroCostResource(j,{cost_tier:'PAID'}),false);
  assert.equal(githubAutoworkZeroCostResource(j,{cost_tier:'LOCAL'}),true);
  assert.equal(isRetiredCloudApi('NV21'),false);
});


test('NV07 independent CLI QA: paused and incompatible specialist assignments hold, valid roles pass',()=>{
  const cases=[['NV07','coding','HOLD'],['NV08','coding','HOLD'],['NV06','review','HOLD'],['NV17','research','HOLD'],['NV21','coding','HOLD'],['NV09','coding','ALLOW'],['NV03','review','ALLOW'],['NV04','research','ALLOW'],['NV06','pc_operator','ALLOW'],['NV08','manager','ALLOW']];
  for(const [id,cap,expected] of cases){
    const r=classifyWorkOrder('PRIORITY=P1\nTARGET_EMPLOYEE='+id+'\nCAPABILITY='+cap);
    if(expected==='HOLD'){
      assert.equal(r.route,'HOLD_OWNER',id+':'+cap);
      assert.equal(r.workerId,null);assert.equal(r.autonomous,false);
    }else assert.equal(r.workerId,id,id+':'+cap);
  }
});
test('paused or mismatched specialists cannot be selected through review and research preferences',()=>{
  for(const id of ['NV06','NV07','NV08']){
    let r=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER='+id+'\nOWNER_REVIEWER='+id);
    assert.equal(r.workerId,'NV03',id);
    r=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=research\nPREFERRED_REVIEWER='+id);
    assert.equal(r.workerId,'NV04',id);
    r=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=reasoning\nPREFERRED_REVIEWER='+id);
    assert.equal(r.workerId,null,id);
  }
});
