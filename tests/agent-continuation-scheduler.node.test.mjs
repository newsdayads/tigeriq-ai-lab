import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileSchedulerEvent,selectDispatch,releaseBlockedStepLease,workStealPlan} from '../apps/tigeriq-core/continuous-scheduler.mjs';
const now=Date.parse('2026-12-02T04:00:00Z');
const task=(id,scope,capability='reasoning',extra={})=>({id,objective_id:'OBJ',state:'ready',priority:'P1',resource_scope:scope,capability,...extra});
const resource=(id,capability)=>({id,health:'ready',capability:[capability]});
const workers=[resource('NV04','research'),resource('NV03','review'),resource('NV06','pc_operator'),resource('NV08','manager'),resource('NV09','coding'),resource('NV10','api_doctor')];
for(const w of workers){
 test(w.id+' synthetic rotation after done/blocked',()=>{
   const a=task('A','scope-A',w.capability[0]);
   const b=task('B','scope-B',w.capability[0]);
   const initial=selectDispatch({tasks:[a,b],resources:[w],nowMs:now});
   assert.equal(initial.candidate.taskId,'A');
   assert.equal(reconcileSchedulerEvent({type:'task_done'}).reconcile,true);
   assert.equal(selectDispatch({tasks:[{...a,state:'done'},b],resources:[w],nowMs:now}).candidate.taskId,'B');
   const blocked=releaseBlockedStepLease({...a,state:'blocked',blocked_reason:'external gate',lease_id:'L',lease_until:'2026-12-02T05:00:00Z',assigned_resource:w.id});
   assert.equal(blocked.released,true);
   assert.equal(reconcileSchedulerEvent({type:'task_blocked'}).reconcile,true);
   assert.equal(selectDispatch({tasks:[blocked.task,b],resources:[w],nowMs:now}).candidate.taskId,'B');
 });
}
test('owner hold, P0, hard gate, and wrong capability stay excluded',()=>{
 const r=resource('NV09','coding');
 const t=[task('H','H','coding',{owner_hold:true}),task('P0','P0','coding',{priority:'P0'}),task('G','G','coding',{hard_gate:true}),task('C','C','research')];
 assert.equal(selectDispatch({tasks:t,resources:[r],nowMs:now}).action,'idle');
});
test('same resource scope is never proposed twice in one batch',()=>{
 const r=[resource('R1','coding'),resource('R2','coding')];
 const plan=workStealPlan({tasks:[task('A','S','coding'),task('B','S','coding'),task('C','T','coding')],resources:r,nowMs:now,maxDispatches:2});
 assert.deepEqual(plan.dispatches.map(x=>x.taskId),['A','C']);
});
test('unreleased lease on another task fences the scope, not independent work',()=>{
 const active=task('A','S','coding',{state:'blocked',lease_id:'L',lease_until:'2026-12-02T05:00:00Z'});
 const plan=selectDispatch({tasks:[active,task('B','S','coding'),task('C','T','coding')],resources:[resource('R','coding')],nowMs:now});
 assert.equal(plan.candidate.taskId,'C');
});
test('active dispatch identity fences its scope across sibling tasks',()=>{
 const plan=selectDispatch({tasks:[task('B','S','coding'),task('C','T','coding')],resources:[resource('R','coding')],activeDispatchKeys:['OTHER|A|S'],nowMs:now});
 assert.equal(plan.candidate.taskId,'C');
});
