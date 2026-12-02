import test from 'node:test';
import assert from 'node:assert/strict';
import {compileTaskPrompt,compactLocalExecutionPrompt,executionPacketFromPrompt,executionResultGate} from '../apps/tigeriq-core/task-prompt-compiler.mjs';
const input={taskId:'T1',objectiveId:'O1',sourceRevision:'r1',capability:'reasoning',goal:'verify a bounded step',steps:['inspect'],acceptance:['evidence'],evidenceRequired:['receipt']};
for(const mode of ['full','compact']){
 test(mode+' prompt yields after one bounded attempt',()=>{
   const {packet,prompt}=compileTaskPrompt(input);
   const result=mode==='compact'?compactLocalExecutionPrompt(prompt,packet):prompt;
   assert.match(result,/Return control to Core after this task/);
   assert.match(result,/Do not self-claim or execute another task/);
   assert.match(result,/exact blocker, evidence, and condition for resuming/);
   assert.deepEqual(executionPacketFromPrompt(result),packet);
 });
}
test('blocked result remains unaccepted and no evidence is fabricated',()=>{
 const {packet}=compileTaskPrompt(input);
 const result={schema:'EXECUTION_RESULT_V1',status:'blocked',summary:'source missing',acceptance:[{criterion:'evidence',passed:false,evidence_refs:[]}],evidence:[],block_reason:'source missing; resume when authorized source arrives'};
 assert.equal(executionResultGate(result,packet).pass,false);
});
