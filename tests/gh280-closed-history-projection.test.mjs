import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalWorkOrderDisplay,HISTORY_AUDIT_URL} from '../apps/tigeriq-core/web-control-history-classification.mjs';
import {sourceCompletionDiagnostic,codingIssueCompletionGate,sourceTerminalDependencyAccepted} from '../apps/shared/work-order-acceptance-sync.mjs';
import {parseRecentClosedIssue} from '../api/live-status.mjs';
import {projectWorkOrder} from '../apps/tigeriq-core/web-control-server.mjs';
const groups={"HISTORY_SCOPED_ACCEPTED":[5820,5676,5804,5658,5772,5129,5723,5721,4709,1201,4532,5640,5613,5614,5606,5688,5687,5675,4780,5655,5652,5646,5417,5483],"HISTORY_CONSOLIDATED":[5801,5802,5803,5805,5806,5645],"HISTORY_CANCELLED":[5668,5291,2054,5365],"HISTORY_ARCHIVED":[280,1402,335,504,4426,1430,5744,5648,5602,5705,5620,5362]};
const issue=n=>({number:n,title:'[P1] historical fixture',state:'closed',state_reason:'not_planned',closed_at:'2026-11-30T00:00:00Z',created_at:'2026-10-25T00:00:00Z',html_url:'https://github.com/newsdayads/tigeriq-ai-lab/issues/'+n,body:'WORK_ORDER_LIFECYCLE=V2\nCURRENT_STATE=BLOCKED\nDONE=false'});
for(const [kind,ids] of Object.entries(groups))test(kind+' '+ids.length+' audited IDs',()=>{
 for(const n of ids){const i=issue(n);const h=historicalWorkOrderDisplay(i);assert.equal(h.kind,kind);assert.equal(h.auditUrl,HISTORY_AUDIT_URL);assert.equal(h.completionVerified,false);assert.equal(sourceCompletionDiagnostic(i).state,kind);assert.equal(sourceCompletionDiagnostic(i).completionVerified,false);assert.equal(codingIssueCompletionGate(i).canClose,false);assert.equal(sourceTerminalDependencyAccepted(i),false);const p=parseRecentClosedIssue(i,Date.parse('2026-12-04T03:00:00Z'));assert.equal(p.historyClassification.kind,kind);assert.equal(p.closureConflict,false);assert.equal(p.completionVerified,false);assert.equal(p.progressPercent,null);const w=projectWorkOrder(i);assert.equal(w.historyClassification.kind,kind);assert.equal(w.completionSyncState,kind);assert.equal(w.status,'CLOSED_UNVERIFIED');assert.equal(w.completionVerified,false);assert.equal(w.bucket,h.label);}
});
test('only audited pre-cutoff canonical closures; no override for open, reclosed, foreign, unknown or PR',()=>{
 const i=issue(5129);
 for(const bad of [{...i,state:'open'},{...i,closed_at:'2026-12-05T00:00:00Z'},{...i,closed_at:null},{...i,html_url:'https://github.com/other/repo/issues/5129'},{...i,number:999999},{...i,pull_request:{}}])assert.equal(historicalWorkOrderDisplay(bad),null);
 assert.equal(historicalWorkOrderDisplay(i,true),null);
 assert.equal(sourceCompletionDiagnostic({...i,number:999999,html_url:'https://github.com/newsdayads/tigeriq-ai-lab/issues/999999'}).state,'VERIFY_EVIDENCE_MISSING');
 assert.equal(sourceCompletionDiagnostic({...i,state:'open'}).state,'OPEN_NOT_ACCEPTED');
});

test('missing checklist and receipts remain visible even on malformed contract',()=>{
 const d=sourceCompletionDiagnostic({...issue(999999),state_reason:'completed'});
 const w=projectWorkOrder({...issue(999999),state_reason:'completed'});
 for(const item of [d.missing,w.completionMissing]){assert.ok(item.includes('CHECKLIST_INCOMPLETE'));assert.ok(item.includes('START_RECEIPT_MISSING'));assert.ok(item.includes('FINISH_RECEIPT_MISSING'));}
 assert.equal(d.completionVerified,false);
});
