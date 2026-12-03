import test from 'node:test';
import assert from 'node:assert/strict';
import {compactCodingManagerPrompt as compact,managerLocalRequestBody} from '../apps/tigeriq-core/manager-json.mjs';
const prefix='You are TigerIQ Coding Manager. Decompose this repository objective into ONE safe coding job. Repository files:\n';
const tail='\n\nOBJECTIVE: ';
const longTree=Array.from({length:1300},(_,i)=>'apps/unrelated/component-'+i+'.mjs');
const contract='\nCANONICAL ALLOWED PATHS (MUST NOT EXPAND):\napps/target/manager.mjs\nDependencies and backlog eligibility were already validated by Core before this objective reached Coding Lane. NO_PAID=true NO_PRODUCTION=true';
const target='apps/target/manager.mjs';
const build=(tree,objective='Fix '+target)=>prefix+tree.join('\n')+tail+objective+contract;
const base=build([...longTree,target]);
const tests=[
['non-manager unchanged',()=>assert.equal(compact('ordinary job').prompt,'ordinary job')],
['Core manager unchanged',()=>assert.equal(compact('You are TigerIQ AI Manager.').applied,false)],
['short coding prompt unchanged',()=>assert.equal(compact(build([target])).applied,false)],
['long inventory compacts',()=>assert.equal(compact(base).applied,true)],
['byte budget respected',()=>assert.ok(Buffer.byteLength(compact(base).prompt)<=6000)],
['objective and safety preserved',()=>assert.ok(compact(base).prompt.endsWith(tail+'Fix '+target+contract))],
['target retained',()=>assert.ok(compact(base).prompt.split(tail)[0].split('\n').includes(target))],
['reduction at least 50 percent fixture',()=>assert.ok(compact(base).outputBytes<compact(base).inputBytes/2)],
['deterministic',()=>assert.deepEqual(compact(base),compact(base))],
['no synthesized path',()=>{for(const p of compact(base).prompt.split(tail)[0].split('\n').slice(2))assert.ok([...longTree,target].includes(p))}],
['P0 untouched',()=>assert.equal(compact(base+'\nOWNER_P0_CODING_STEP_PACKET_REQUIRED=true').prompt,base+'\nOWNER_P0_CODING_STEP_PACKET_REQUIRED=true')],
['missing boundary untouched',()=>assert.equal(compact(prefix+longTree.join('\n')).reason,'BOUNDARY_MISSING')],
['invalid path fails closed',()=>assert.equal(compact(build(['../secret',...longTree])).reason,'INVENTORY_INVALID')],
['backslash path fails closed',()=>assert.equal(compact(build(['a\\b.mjs',...longTree])).reason,'INVENTORY_INVALID')],
['mandatory oversize untouched',()=>assert.equal(compact(build(longTree,'x'.repeat(7000))).reason,'MANDATORY_CONTEXT_TOO_LARGE')],
['unicode byte budget',()=>assert.ok(Buffer.byteLength(compact(build([...longTree,target],'Sửa '+target+' tiếng Việt')).prompt)<=6000)],
['exact paths outrank incidental names',()=>{const s=compact(build([...longTree,'apps/target/manager.mjs','tests/manager.test.mjs'],'Fix '+target+' and tests/manager.test.mjs'));assert.ok(s.prompt.split(tail)[0].includes('tests/manager.test.mjs'))}],
['duplicate inventory eliminated',()=>{const s=compact(build([...longTree,target,target]));assert.equal(s.prompt.split(tail)[0].split('\n').filter(x=>x===target).length,1)}],
['cut inventory last fragment omitted',()=>{const tree=longTree.join('\n').padEnd(45000,'x').slice(0,45000); const s=compact(prefix+tree+tail+'Fix target'+contract);assert.ok(s.applied);assert.ok(s.prompt.split(tail)[0].split('\n').slice(2).every(p=>longTree.includes(p))) }],
['live behavior unchanged',()=>{const r=managerLocalRequestBody('qwen3:8b',base);assert.equal(r.prompt,base);assert.equal(r.options.num_ctx,4096);assert.equal(r.options.num_predict,256)}],
];
for(const [name,fn] of tests)test(name,fn);
const report=compact(base);console.log(JSON.stringify({fixtureInputBytes:report.inputBytes,fixtureOutputBytes:report.outputBytes,fixturePathsBefore:report.originalPaths,fixturePathsAfter:report.selectedPaths}));
