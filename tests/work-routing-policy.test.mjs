import {test} from 'vitest';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {effectiveBacklogPriority} from '../apps/tigeriq-core/github-backlog-policy.mjs';
import {activeRoleClaim,classifyWorkOrder,roleCanPull,QUOTA_FAILOVER_CHAINS} from '../apps/tigeriq-core/work-routing-policy.mjs';

test('P0 is always Owner-only regardless of stale delegation markers',()=>{
  for(const body of [
    'PRIORITY=P0',
    'PRIORITY=P0\nOWNER_DIRECT=true',
    'PRIORITY=P0\nASSIGNED_EXECUTOR=NV03',
    'PRIORITY=P0\nPRIMARY_EMPLOYEE=NV06',
    'PRIORITY=P0\nOWNER_POLICY=AUTO\nTIGERIQ_EXECUTABLE=true',
  ]){
    const priority=effectiveBacklogPriority(body);
    assert.equal(priority.priority,'P0');assert.equal(priority.ownerControlled,true);assert.equal(priority.legacyP0Autonomous,false);
    const spec=classifyWorkOrder(body+'\nCAPABILITY=general');
    assert.equal(spec.route,'HOLD_OWNER');assert.equal(spec.workerId,null);assert.equal(spec.autonomous,false);assert.equal(spec.assignedExecutor,'');
  }
});

test('P1-P5 remain autonomous and keep their priority',()=>{
  for(const p of ['P1','P2','P3','P4','P5']){
    const spec=classifyWorkOrder('PRIORITY='+p+'\nCAPABILITY=reasoning');
    assert.equal(spec.priority,p);assert.equal(spec.route,'CORE_REASONING');assert.equal(spec.autonomous,true);
  }
});

test('specialist routing keeps NV02 external and Core-routes NV03/NV04 roles',()=>{
  let s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=general');assert.equal(s.route,'CORE_REASONING');assert.equal(s.workerId,null);
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review');assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=research');assert.equal(s.route,'UI');assert.equal(s.workerId,'NV04');assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=deep_research');assert.equal(s.route,'UI');assert.equal(s.workerId,'NV04');assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=pc_operator');assert.equal(s.route,'OPENCLAW');assert.equal(s.workerId,'NV06');
  s=classifyWorkOrder('PRIORITY=P2\nEXECUTION_SURFACE=CODING\nAUTONOMOUS_CODE=true');assert.equal(s.route,'CODING');
});

test('explicit mobile_worker capability or surface routes only to the mobile lane',()=>{
  let s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=mobile_worker');
  assert.equal(s.route,'MOBILE_WORKER');assert.equal(s.capability,'mobile_worker');assert.equal(s.surface,'MOBILE_WORKER');assert.equal(s.workerId,null);assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=general\nEXECUTION_SURFACE=MOBILE_WORKER');
  assert.equal(s.route,'MOBILE_WORKER');assert.equal(s.capability,'mobile_worker');assert.equal(s.surface,'MOBILE_WORKER');assert.equal(s.workerId,null);
  s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=mobile_worker\nASSIGNED_EXECUTOR=NV06');
  assert.equal(s.route,'MOBILE_WORKER');assert.equal(s.workerId,null);assert.equal(s.assignedExecutor,'');
});

test('explicit UI preference routes NV03/NV04 autonomously while NV02 stays external',()=>{
  let s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV03\nEXECUTION_SURFACE=CORE_READ_ONLY');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=research\nPREFERRED_REVIEWER=NV04');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV04');assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV02');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV02');assert.equal(s.autonomous,false);
  s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV17\nEXECUTION_SURFACE=CORE_READ_ONLY');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.surface,'CORE_UI_REVIEW');assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
});

test('assigned P0 remains Owner-only and never binds an employee',()=>{
  for(const body of ['ASSIGNED_EXECUTOR=NV03\nCAPABILITY=review','ASSIGNED_EXECUTOR=NV06\nCAPABILITY=pc_operator']){
    const s=classifyWorkOrder('PRIORITY=P0\n'+body);
    assert.equal(s.priority,'P0');assert.equal(s.ownerControlled,true);assert.equal(s.route,'HOLD_OWNER');assert.equal(s.workerId,null);assert.equal(s.assignedExecutor,'');
  }
});

test('NV02 NV03 NV04 never self-pull through Core routing',()=>{
  for(const worker of ['NV02','NV03','NV04']){
    for(const body of ['PRIORITY=P1\nCAPABILITY=general','PRIORITY=P2\nCAPABILITY=review','PRIORITY=P3\nCAPABILITY=research','PRIORITY=P0\nCAPABILITY=general']){
      assert.equal(roleCanPull(worker,classifyWorkOrder(body)),false);
    }
  }
});

test('explicit Core assignment can delegate only NV03/NV04 autonomously',()=>{
  let s=classifyWorkOrder('PRIORITY=P2\nASSIGNED_EXECUTOR=NV02\nCAPABILITY=general');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV02');assert.equal(s.autonomous,false);
  for(const worker of ['NV03','NV04']){
    s=classifyWorkOrder('PRIORITY=P2\nASSIGNED_EXECUTOR='+worker+'\nCAPABILITY='+(worker==='NV03'?'review':'research'));
    assert.equal(s.route,'UI');assert.equal(s.workerId,worker);assert.equal(s.autonomous,true);
  }
});

test('TARGET_EMPLOYEE has assignment precedence and routes explicit NV03/NV04 work to UI',()=>{
  let s=classifyWorkOrder('PRIORITY=P1\nTARGET_EMPLOYEE=NV03\nASSIGNED_EXECUTOR=NV11\nPRIMARY_EMPLOYEE=NV12\nCAPABILITY=review');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.assignedExecutor,'NV03');assert.equal(s.autonomous,true);
  s=classifyWorkOrder('PRIORITY=P1\nTARGET_EMPLOYEE=NV04\nASSIGNED_EXECUTOR=NV11\nPRIMARY_EMPLOYEE=NV12\nCAPABILITY=deep_research');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV04');assert.equal(s.assignedExecutor,'NV04');assert.equal(s.autonomous,true);
});

test('external role claim lease expires and release clears it',()=>{
  const now=Date.parse('2026-09-25T00:00:00Z');
  const comments=[{id:1,created_at:'2026-09-24T23:59:00Z',body:'[TIGERIQ_ROLE_CLAIM_V1]\nWORKER=NV02\nRESOURCE_SCOPE=ABC\nLEASE_UNTIL=2026-09-25T00:20:00Z'}];
  assert.equal(activeRoleClaim(comments,now)?.workerId,'NV02');
  assert.equal(activeRoleClaim(comments,Date.parse('2026-09-25T00:21:00Z')),null);
  const released=[...comments,{id:2,created_at:'2026-09-25T00:01:00Z',body:'[TIGERIQ_ROLE_RELEASE_V1]\nWORKER=NV02\nRESOURCE_SCOPE=ABC'}];
  assert.equal(activeRoleClaim(released,now+120000),null);
});


test('explicit NV10 target is held; preferred-reviewer-only NV10 falls back to NV03',()=>{
  const assigned=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nEXECUTION_SURFACE=CORE_REASONING\nTARGET_EMPLOYEE=NV10\nPREFERRED_REVIEWER=NV10');
  assert.equal(assigned.route,'HOLD_OWNER');
  assert.equal(assigned.workerId,null);
  assert.equal(assigned.routingReason,'EMPLOYEE_OWNER_STOPPED');

  const preferred=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV10');
  assert.equal(preferred.route,'UI');
  assert.equal(preferred.workerId,'NV03');
  assert.equal(preferred.surface,'CORE_UI_REVIEW');
  assert.equal(preferred.requestedReviewer,'NV10');
  assert.equal(preferred.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
});

test('explicit assignment to owner-stopped NV10 is held, never silently reassigned',()=>{
  const s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=general\nASSIGNED_EXECUTOR=NV10');
  assert.equal(s.route,'HOLD_OWNER');
  assert.equal(s.workerId,null);
  assert.equal(s.routingReason,'EMPLOYEE_OWNER_STOPPED');
});

test('explicit NV10 specialty and Owner assignments are held; reviewer preference alone fails closed',()=>{
  for(const suffix of [
    'REVIEW_SPECIALTY=API_DOCTOR',
    'REVIEW_SPECIALTY=SRE',
    'OWNER_REVIEWER=NV10',
  ]){
    const s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nTARGET_EMPLOYEE=NV10\nPREFERRED_REVIEWER=NV10\n'+suffix);
    assert.equal(s.route,'HOLD_OWNER');
    assert.equal(s.workerId,null);
    assert.equal(s.routingReason,'EMPLOYEE_OWNER_STOPPED');
  }
  for(const specialty of ['API_DOCTOR','SRE']){
    const s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV10\nREVIEW_SPECIALTY='+specialty);
    assert.equal(s.route,'UI');
    assert.equal(s.workerId,'NV03');
    assert.equal(s.requestedReviewer,'NV10');
    assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
  }
  assert.deepEqual(QUOTA_FAILOVER_CHAINS.api_doctor,[]);
});

test('archived API reviewer is rejected even with an old fallback grant',()=>{
  let s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV17\nREVIEW_FALLBACK_EMPLOYEE=NV17\nREVIEW_FALLBACK_REASON=NV03_UNAVAILABLE');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
  s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nPREFERRED_REVIEWER=NV17');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
});

test('generic CORE_REVIEW surface prefers NV03 UI and rejects retired API fallback',()=>{
  let s=classifyWorkOrder('PRIORITY=P1\nCAPABILITY=review\nEXECUTION_SURFACE=CORE_REVIEW');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.autonomous,true);assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review\nEXECUTION_SURFACE=CORE_REVIEW\nPREFERRED_REVIEWER=NV17');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.requestedReviewer,'NV17');
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review\nEXECUTION_SURFACE=CORE_REVIEW\nPREFERRED_REVIEWER=NV17\nREVIEW_FALLBACK_EMPLOYEE=NV17\nREVIEW_FALLBACK_REASON=NV03_UNAVAILABLE');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
});

test('read-only final review without explicit capability uses NV03 review route',()=>{
  const s=classifyWorkOrder('PRIORITY=P1\nFINAL_REVIEW_REQUIRED=true\nNO_CODE_CHANGE=true');
  assert.equal(s.capability,'review');assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.surface,'CORE_UI_REVIEW');
});


test('P0 stays Owner-held except explicit Vy read-only review dispatch to NV03/NV04',()=>{
  const base=[
    'PRIORITY=P0','CAPABILITY=review','OWNER_DIRECT=true','VY_DIRECT_REVIEW_DISPATCH=true',
    'REVIEW_ONLY=true','NO_CODE_CHANGE=true','NO_PC01_SHELL=true','NO_DIRECT_MAIN=true',
    'NO_PRODUCTION_RELEASE=true','NO_PAID_COST=true','NO_CREDENTIAL_CHANGE=true',
    'NO_SECURITY_BOUNDARY_CHANGE=true','NO_DESTRUCTIVE=true'
  ].join('\n');
  let s=classifyWorkOrder(base+'\nOWNER_REVIEWER=NV03');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV03');assert.equal(s.autonomous,true);
  assert.equal(s.reviewRoutingReason,'OWNER_VY_DIRECT_P0_REVIEW');
  s=classifyWorkOrder(base+'\nOWNER_REVIEWER=NV04');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV04');assert.equal(s.autonomous,true);
  for(const body of [
    'PRIORITY=P0\nCAPABILITY=review\nOWNER_REVIEWER=NV03',
    base+'\nOWNER_REVIEWER=NV11',
    base.replace('REVIEW_ONLY=true\n','')+'\nOWNER_REVIEWER=NV03',
    base.replace('NO_SECURITY_BOUNDARY_CHANGE=true\n','')+'\nOWNER_REVIEWER=NV03',
    'PRIORITY=P0\nCAPABILITY=coding\nOWNER_DIRECT=true\nVY_DIRECT_REVIEW_DISPATCH=true\nREVIEW_ONLY=true\nNO_CODE_CHANGE=true\nOWNER_REVIEWER=NV03'
  ]){
    const blocked=classifyWorkOrder(body);
    assert.equal(blocked.route,'HOLD_OWNER');
    assert.equal(blocked.autonomous,false);
  }
});

test('NV04 second-opinion policy routes review validation work without stealing generic NV03 review',()=>{
  let s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=second_opinion');
  assert.equal(s.route,'UI');assert.equal(s.workerId,'NV04');assert.equal(s.autonomous,true);assert.equal(s.capability,'second_opinion');assert.equal(s.reviewRoutingReason,'NV04_SECOND_OPINION');
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review\nSECOND_OPINION=true');
  assert.equal(s.workerId,'NV04');assert.equal(s.capability,'second_opinion');
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review\nREVIEW_MODE=SECOND_OPINION');
  assert.equal(s.workerId,'NV04');
  for(const specialty of ['FACT_CHECK','EVIDENCE_REVIEW','RESEARCH_VALIDATION']){
    s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review\nREVIEW_SPECIALTY='+specialty);
    assert.equal(s.workerId,'NV04');assert.equal(s.reviewRoutingReason,'NV04_SECOND_OPINION');
  }
  s=classifyWorkOrder('PRIORITY=P2\nCAPABILITY=review');
  assert.equal(s.workerId,'NV03');assert.equal(s.reviewRoutingReason,'NV03_PRIMARY_GENERIC_REVIEW');
});

test('NV02 local GitHub lease projects active work and matching release, never stale releases',()=>{
  const now=Date.parse('2026-10-15T03:00:00Z');
  const claim=(id,at)=>({id,created_at:at,body:'[TIGERIQ_NV02_LEASE_V1]\nWORK_ORDER=#5010\nWORKER=NV02\nRESOURCE_SCOPE=NV02_LIVE_PROJECTION\nLEASE_ID=NV02-5010-'+id+'\nEXPIRES_AT=2026-10-15T04:00:00Z'});
  const release=(id,at,lease)=>({id,created_at:at,body:'[TIGERIQ_NV02_RELEASE_V1]\nWORK_ORDER=#5010\nWORKER=NV02\nRESOURCE_SCOPE=NV02_LIVE_PROJECTION\nLEASE_ID=NV02-5010-'+lease+'\nSTATE=DONE'});
  const first=claim(1,'2026-10-15T02:10:00Z');
  assert.equal(activeRoleClaim([first],now)?.workerId,'NV02');
  assert.equal(activeRoleClaim([first],now)?.leaseId,'NV02-5010-1');
  const second=claim(2,'2026-10-15T02:20:00Z');
  assert.equal(activeRoleClaim([first,second,release(3,'2026-10-15T02:30:00Z',1)],now)?.leaseId,'NV02-5010-2');
  assert.equal(activeRoleClaim([first,second,release(4,'2026-10-15T02:40:00Z',2)],now),null);
  assert.equal(activeRoleClaim([first],Date.parse('2026-10-15T04:01:00Z')),null);
  assert.equal(activeRoleClaim([{id:5,body:'[TIGERIQ_NV02_LEASE_V1]\nWORKER=NV02\nRESOURCE_SCOPE=NV02_LIVE_PROJECTION\nEXPIRES_AT=2026-10-15T04:00:00Z'}],now),null);
});


test('phase-aware lease gate policy regression: R02 read-only does not require R05 writer lease',()=>{
  const loader=readFileSync(new URL('../bootstrap/00_TIGERIQ_LOADER.md',import.meta.url),'utf8');
  const skill=readFileSync(new URL('../docs/skills/vy-owner-collaboration/SKILL.md',import.meta.url),'utf8');
  assert.match(loader,/KHÓA GHI THEO BƯỚC THỰC THI/);
  assert.match(loader,/R02 nghiên cứu REA 6\.4\.0.*chỉ đọc/);
  assert.match(loader,/R05 xác minh quyền\/lease/);
  assert.match(loader,/R06 mới cần cổng cài đặt PC01/);
  assert.match(loader,/không đòi.*Core writer lease/);
  assert.match(loader,/MUTATION.*đòi lease/);
  assert.match(skill,/Gate by action, not by parent task/);
  assert.match(skill,/Missing.*MUTATION_OWNER.*must not freeze independent R02 read-only work/);
});
