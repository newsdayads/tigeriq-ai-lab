import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workOrderChecklistGate,workOrderChecklistSteps} from '../apps/tigeriq-core/work-order-checklist-hard-gate.mjs';
const url='https://github.com/newsdayads/tigeriq-ai-lab/issues/4780#issuecomment-6171872076';
const card=body=>({number:4780,state:'open',body});
const legacy=['## Kế hoạch tuần tự và tiêu chí nghiệm thu',
 '- [ ] R00 — Kiểm kê',
 '- [x] R08 — jq 1.7 [Bằng chứng]('+url+')',
 '- [ ] R10 — Xây dựng ứng dụng',
 '## Phụ thuộc và thứ tự'].join('\n');
test('a checked verified partial step can be confirmed without inventing full completion',()=>{
 assert.equal(workOrderChecklistGate(card(legacy),{stepId:'R08',requireAll:false,expectedEvidenceUrl:url}).ok,true);
 assert.equal(workOrderChecklistGate(card(legacy)).reason,'STEP_UNCHECKED_ON_GITHUB');
});
test('missing checkbox or link fails closed',()=>{
 assert.equal(workOrderChecklistGate(card(legacy),{stepId:'R10',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
 assert.equal(workOrderChecklistGate(card('## STRUCTURED_PROGRESS_CHECKLIST\n- [x] M01 — stage')).reason,'CHECKED_WITHOUT_RECEIPT_LINK');
});
test('all checked linked steps read back passes, unverified content is not asserted',()=>{
 const done=card(['## STRUCTURED_PROGRESS_CHECKLIST','- [x] M01 — First [Receipt]('+url+')','- [x] M02 — Second [Receipt]('+url+')','## ACCEPTANCE'].join('\n'));
 assert.equal(workOrderChecklistGate(done).ok,true);
 assert.equal(workOrderChecklistSteps(done.body).steps.length,2);
});
test('reject missing, duplicate, wrong receipt and nonexistent IDs',()=>{
 assert.equal(workOrderChecklistGate(card('## GOAL\n- [x] R08 — Not a checklist')).reason,'CHECKLIST_MISSING');
 assert.equal(workOrderChecklistGate(card('## STRUCTURED_PROGRESS_CHECKLIST\n- [x] M01 — test [x]('+url+')\n- [x] M01 — duplicate [x]('+url+')')).reason,'DUPLICATE_STEP_ID');
 assert.equal(workOrderChecklistGate(card(legacy),{stepId:'R09',requireAll:false}).reason,'STEP_NOT_FOUND');
 assert.equal(workOrderChecklistGate(card(legacy),{stepId:'R08',requireAll:false,expectedEvidenceUrl:'https://example.com/fake'}).reason,'EXPECTED_RECEIPT_NOT_ON_CARD');
});
test('fail closed on malformed snapshots and prevent historical section counting',()=>{
 assert.equal(workOrderChecklistGate(null).reason,'GITHUB_ISSUE_READBACK_REQUIRED');
 assert.equal(workOrderChecklistGate({number:1,body:'## STRUCTURED_PROGRESS_CHECKLIST\n- [x] M01 — One [receipt]('+url+')\n## OLD\n- [ ] M02 — historical'}).ok,true);
});


test('NV07 #4783 canonical mixed-case stage IDs are included without faking S4b',()=>{
 const ids=['S1','S2','S3','S4a','S4b','S5a','S5b','S5c','S6','S7'];
 const checked=new Set(['S1','S2','S3','S4a','S5a','S5c']);
 const body=['## STRUCTURED_PROGRESS_CHECKLIST',...ids.map(id=>
  '- ['+(checked.has(id)?'x':' ')+'] '+id+' — Stage'+
  (checked.has(id)?' [Receipt]('+url+')':'')
 )].join('\n');
 const parsed=workOrderChecklistSteps(body);
 assert.equal(parsed.found,true);
 assert.deepEqual(parsed.steps.map(x=>x.id),ids);
 assert.equal(parsed.steps.filter(x=>x.checked).length,6);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S4a',requireAll:false,expectedEvidenceUrl:url}).ok,true);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'s5c',requireAll:false,expectedEvidenceUrl:url}).ok,true);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S4b',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
 assert.equal(workOrderChecklistGate(card(body)).reason,'STEP_UNCHECKED_ON_GITHUB');
});

test('NV07 canonical case-only duplicate IDs are rejected before acceptance',()=>{
 const body='## STRUCTURED_PROGRESS_CHECKLIST\n- [x] S4a — first [Receipt]('+url+')\n- [x] S4A — duplicate [Receipt]('+url+')';
 assert.equal(workOrderChecklistSteps(body).steps.length,2);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S4a',requireAll:false}).reason,'DUPLICATE_STEP_ID');
});

test('NV07 S6 cannot be completed by a forged checked checkbox inside a fenced example',()=>{
 for(const [open,close] of [['```md','```'],['~~~markdown','~~~']]){
  const body=['## STRUCTURED_PROGRESS_CHECKLIST',open,
   '- [x] S6 — illustrative only [Receipt]('+url+')',close,
   '- [ ] S6 — actual pending GitHub to Core receipt','## ACCEPTANCE'].join('\n');
  const parsed=workOrderChecklistSteps(body);
  assert.deepEqual(parsed.steps.map(x=>({id:x.id,checked:x.checked})),[{id:'S6',checked:false}]);
  assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,
   'STEP_UNCHECKED_ON_GITHUB');
 }
});
test('NV07 indented Markdown code may not impersonate canonical S6 evidence',()=>{
 const body=['## STRUCTURED_PROGRESS_CHECKLIST',
  '    - [x] S6 — code sample [Receipt]('+url+')',
  '- [ ] S6 — real protected Core step','## ACCEPTANCE'].join('\n');
 assert.deepEqual(workOrderChecklistSteps(body).steps.map(x=>x.id),['S6']);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
});
test('fenced pseudo-checklist heading before real checklist is not a Work Order',()=>{
 const body=['```md','## STRUCTURED_PROGRESS_CHECKLIST',
  '- [x] S6 — fake checked [Receipt]('+url+')','```',
  '## STRUCTURED_PROGRESS_CHECKLIST','- [ ] S6 — only authoritative row',
  '## ACCEPTANCE'].join('\n');
 const parsed=workOrderChecklistSteps(body);
 assert.equal(parsed.found,true);
 assert.deepEqual(parsed.steps.map(x=>({id:x.id,checked:x.checked})),[{id:'S6',checked:false}]);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
});
test('long tilde fenced code cannot be closed by a shorter marker',()=>{
 const body=['## STRUCTURED_PROGRESS_CHECKLIST','~~~~mjs',
  '- [x] S6 — fake code [Receipt]('+url+')','~~~',
  '- [x] S7 — still code [Receipt]('+url+')','~~~~',
  '- [ ] S6 — pending','- [ ] S7 — pending','## ACCEPTANCE'].join('\n');
 assert.deepEqual(workOrderChecklistSteps(body).steps.map(x=>x.id),['S6','S7']);
 assert.equal(workOrderChecklistGate(card(body)).reason,'STEP_UNCHECKED_ON_GITHUB');
});

test('NV07 rejects a checked S6 hidden inside a Markdown HTML comment',()=>{
 const body=['## STRUCTURED_PROGRESS_CHECKLIST','<!--',
  '- [x] S6 — hidden fake [Receipt]('+url+')','-->','## ACCEPTANCE'].join('\n');
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'CHECKLIST_MISSING');
});
test('NV07 rejects a forged checklist heading hidden inside an HTML comment',()=>{
 const body=['<!--','## STRUCTURED_PROGRESS_CHECKLIST',
  '- [x] S6 — hidden [Receipt]('+url+')','-->',
  '## STRUCTURED_PROGRESS_CHECKLIST','- [ ] S6 — actual','## ACCEPTANCE'].join('\n');
 assert.deepEqual(workOrderChecklistSteps(body).steps.map(x=>x.checked),[false]);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
});
test('NV07 ignores a fake fence marker inside an HTML comment',()=>{
 const body=['## STRUCTURED_PROGRESS_CHECKLIST','<!--','```md',
  '-->','- [ ] S6 — actual','## ACCEPTANCE'].join('\n');
 assert.deepEqual(workOrderChecklistSteps(body).steps.map(x=>x.id),['S6']);
});
test('NV07 preserves visible checked S5c with an inline HTML comment',()=>{
 const body=['## STRUCTURED_PROGRESS_CHECKLIST',
  '- [x] S5c — accepted <!-- note --> [Receipt]('+url+')',
  '- [ ] S6 — actual','## ACCEPTANCE'].join('\n');
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S5c',requireAll:false,expectedEvidenceUrl:url}).ok,true);
});

test('NV07 raw HTML script/pre/details cannot spoof checked S6',()=>{
 for(const [open,close] of [['<pre>','</pre>'],['<script>','</script>'],['<details>','</details>']]){
  const body=['## STRUCTURED_PROGRESS_CHECKLIST',open,
   '- [x] S6 — fake [Receipt]('+url+')',close,'## ACCEPTANCE'].join('\n');
  assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'CHECKLIST_MISSING');
 }
});
test('NV07 forged HTML heading and nested div cannot be accepted',()=>{
 const body=['<div>','## STRUCTURED_PROGRESS_CHECKLIST',
  '- [x] S6 — false [Receipt]('+url+')','</div>',
  '## STRUCTURED_PROGRESS_CHECKLIST','<div>','<div>','</div>',
  '- [x] S6 — false [Receipt]('+url+')','</div>',
  '- [ ] S6 — real pending','## ACCEPTANCE'].join('\n');
  assert.deepEqual(workOrderChecklistSteps(body).steps.map(x=>({id:x.id,checked:x.checked})),[{id:'S6',checked:false}]);
});

test('NV07 inline code, escaped link, image and HTML code cannot spoof checked S6 receipt',()=>{
 const proof='https://github.com/newsdayads/tigeriq-ai-lab/issues/4780#issuecomment-6171872076';
 const tick=String.fromCharCode(96);
 for(const fake of [
  tick+'[Receipt]('+proof+')'+tick,
  tick+tick+'[Receipt]('+proof+')'+tick+tick,
  '\\[Receipt]('+proof+')',
  '![Receipt]('+proof+')',
  '<code>[Receipt]('+proof+')</code>'
 ]){
  const body=['## STRUCTURED_PROGRESS_CHECKLIST','- [x] S6 — '+fake,'## ACCEPTANCE'].join('\n');
  assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'CHECKED_WITHOUT_RECEIPT_LINK');
 }
});
test('NV07 linked S5c after inline literal still accepted; unchecked S6 is not',()=>{
 const tick=String.fromCharCode(96);
 const body=['## STRUCTURED_PROGRESS_CHECKLIST',
  '- [x] S5c — '+tick+'example'+tick+' [Receipt]('+url+')',
  '- [ ] S6 — pending','## ACCEPTANCE'].join('\n');
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S5c',requireAll:false,expectedEvidenceUrl:url}).ok,true);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
});

test('NV07 QA #4940: unlisted iframe/figure HTML blocks cannot forge checked S6',()=>{
 for(const tag of ['iframe','figure','custom-widget']){
  const body=['## STRUCTURED_PROGRESS_CHECKLIST','<'+tag+'>',
   '- [x] S6 — forged [Receipt]('+url+')','</'+tag+'>',
   '- [ ] S6 — authoritative pending','## ACCEPTANCE'].join('\n');
  assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
 }
});
test('NV07 QA #4940: standalone void tag does not hide authorized prior receipt',()=>{
 const body=['## STRUCTURED_PROGRESS_CHECKLIST','<hr>',
  '- [x] S5c — valid [Receipt]('+url+')',
  '- [ ] S6 — real pending','## ACCEPTANCE'].join('\n');
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S5c',requireAll:false,expectedEvidenceUrl:url}).ok,true);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
});

test('NV07 inline HTML wrapping or adjacent to receipt cannot certify S6',()=>{
 for(const fragment of [
  '<span>[Receipt]('+url+')</span>',
  '<span class="proof">[Receipt]('+url+')</span>',
  '<a href="'+url+'">[Receipt]('+url+')</a>',
  '<span>raw</span> [Receipt]('+url+')',
  '[Receipt]('+url+') <span>raw</span>'
 ]){
  const body=['## STRUCTURED_PROGRESS_CHECKLIST',
   '- [x] S6 — '+fragment,'## ACCEPTANCE'].join('\n');
  assert.equal(workOrderChecklistGate(card(body),{stepId:'S6',requireAll:false}).reason,
   'CHECKED_WITHOUT_RECEIPT_LINK');
 }
 const real=['## STRUCTURED_PROGRESS_CHECKLIST',
  '- [x] S5c — [Receipt]('+url+')',
  '- [ ] S6 — pending','## ACCEPTANCE'].join('\n');
 assert.equal(workOrderChecklistGate(card(real),{stepId:'S5c',requireAll:false,expectedEvidenceUrl:url}).ok,true);
 assert.equal(workOrderChecklistGate(card(real),{stepId:'S6',requireAll:false}).reason,'STEP_UNCHECKED_ON_GITHUB');
});

test('GH-2054 counter drift cannot validate a partial R02 checkbox',()=>{
 const steps=['R01','R02','R03','R04','R05','R06','R07','R08','R09'];
 const checked=new Set(['R01','R02','R04','R06','R08']);
 const list=steps.map(id=>'- ['+(checked.has(id)?'x':' ')+'] '+id+' — Paperclip milestone'+
  (checked.has(id)?' [Receipt]('+url+')':''));
 const base=['PROGRESS_SOURCE=STRUCTURED_PROGRESS_CHECKLIST','PROGRESS_COMPLETED=3',
  'PROGRESS_TOTAL=9','## STRUCTURED_PROGRESS_CHECKLIST',...list,'## ACCEPTANCE'].join('\n');
 assert.equal(workOrderChecklistGate(card(base),{stepId:'R02',requireAll:false}).reason,
  'CHECKLIST_PROGRESS_COUNTER_MISMATCH');
 assert.equal(workOrderChecklistGate(card(base.replace('PROGRESS_COMPLETED=3','PROGRESS_COMPLETED=5')),
  {stepId:'R02',requireAll:false}).ok,true);
 assert.equal(workOrderChecklistGate(card(base.replace('PROGRESS_TOTAL=9','PROGRESS_TOTAL=8')),
  {stepId:'R02',requireAll:false}).reason,'CHECKLIST_PROGRESS_COUNTER_MISMATCH');
});



test('read-only inventory sees legacy, unkeyed and repeated steps without relaxing strict acceptance',async()=>{
 const {workOrderChecklistInventory}=await import('../apps/tigeriq-core/work-order-checklist-hard-gate.mjs');
 const body=['## CHECKLIST','- [ ] R01 — old','- [x] R02 — previous','- [ ] unnamed stage','## STRUCTURED_PROGRESS_CHECKLIST','- [x] R01 — conflicting claim','- [ ] R03 — actual','## HISTORY','- [ ] R03 — repeated','- [ ] R04 — extra legacy','```md','- [x] R05 — hidden','```','<!--','- [x] R06 — hidden','-->','<details>','- [x] R07 — hidden','</details>'].join('\n');
 const x=workOrderChecklistInventory(body);
 assert.equal(x.rawTotal,7);assert.equal(x.rawUnchecked,5);assert.equal(x.distinctTotal,5);
 assert.equal(x.distinctUnchecked,3);assert.equal(x.distinctChecked,1);assert.equal(x.unkeyed,1);
 assert.deepEqual(x.duplicateIds,['R01','R03']);assert.deepEqual(x.conflictIds,['R01']);
 assert.equal(x.rows.find(r=>r.id==='R01').checked,null);
 assert.deepEqual(workOrderChecklistSteps(body).steps.map(s=>s.id),['R01','R03']);
 assert.equal(workOrderChecklistGate(card(body),{stepId:'R01',requireAll:false}).reason,'CHECKED_WITHOUT_RECEIPT_LINK');
 assert.equal(workOrderChecklistGate(card('## CHECKLIST\n- [x] R01 — legacy')).reason,'CHECKLIST_MISSING');
});
