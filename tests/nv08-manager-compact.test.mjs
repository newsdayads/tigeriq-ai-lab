import test from 'node:test';
import assert from 'node:assert/strict';
import {compactCodingManagerPrompt as compactRaw,managerLocalRequestBody} from '../apps/tigeriq-core/manager-json.mjs';
const prefix='You are TigerIQ Coding Manager. Decompose this repository objective into ONE safe coding job. Repository files:\n';
const tail='\n\nOBJECTIVE: ';
const longTree=Array.from({length:1300},(_,i)=>'apps/unrelated/component-'+i+'.mjs');
const contract='\nCANONICAL ALLOWED PATHS (MUST NOT EXPAND):\napps/target/manager.mjs\nDependencies and backlog eligibility were already validated by Core before this objective reached Coding Lane. NO_PAID=true NO_PRODUCTION=true';
const target='apps/target/manager.mjs';
const compact=(prompt,options={})=>compactRaw(prompt,{requiredExistingPaths:[target],...options});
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
['mandatory oversize untouched',()=>assert.equal(compact(build([...longTree,target],'x'.repeat(7000))).reason,'MANDATORY_CONTEXT_TOO_LARGE')],
['unicode byte budget',()=>assert.ok(Buffer.byteLength(compact(build([...longTree,target],'Sửa '+target+' tiếng Việt')).prompt)<=6000)],
['exact paths outrank incidental names',()=>{const s=compact(build([...longTree,'apps/target/manager.mjs','tests/manager.test.mjs'],'Fix '+target+' and tests/manager.test.mjs'));assert.ok(s.prompt.split(tail)[0].includes('tests/manager.test.mjs'))}],
['duplicate inventory eliminated',()=>{const s=compact(build([...longTree,target,target]));assert.equal(s.prompt.split(tail)[0].split('\n').filter(x=>x===target).length,1)}],
['cut inventory last fragment omitted',()=>{const tree=longTree.join('\n').padEnd(45000,'x').slice(0,45000); const s=compactRaw(prefix+tree+tail+'Fix target'+contract,{requiredExistingPaths:[],inventoryTruncated:true});assert.ok(s.applied);assert.ok(s.prompt.split(tail)[0].split('\n').slice(2).every(p=>longTree.includes(p))) }],
['live behavior unchanged',()=>{const r=managerLocalRequestBody('qwen3:8b',base);assert.equal(r.prompt,base);assert.equal(r.options.num_ctx,4096);assert.equal(r.options.num_predict,256)}],
];
for(const [name,fn] of tests)test(name,fn);
const report=compact(base);console.log(JSON.stringify({fixtureInputBytes:report.inputBytes,fixtureOutputBytes:report.outputBytes,fixturePathsBefore:report.originalPaths,fixturePathsAfter:report.selectedPaths}));

test('missing typed existing-path contract fails closed',()=>{
  assert.equal(compactRaw(base).reason,'REQUIRED_EXISTING_PATHS_UNAVAILABLE');
});
test('typed existing target absent from long inventory fails closed',()=>{
  assert.equal(compactRaw(build(longTree),{requiredExistingPaths:[target]}).reason,'REQUIRED_EXISTING_PATH_MISSING');
});
test('typed existing target absent from short inventory fails closed before ALREADY_BOUNDED',()=>{
  assert.equal(compactRaw(build([]),{requiredExistingPaths:[target]}).reason,'REQUIRED_EXISTING_PATH_MISSING');
});
test('explicit new-file intent is not treated as existing',()=>{
  const newPath='apps/new/feature.mjs';
  const prompt=build([...longTree],'Create '+newPath);
  const result=compactRaw(prompt,{requiredExistingPaths:[],newFilePaths:[newPath]});
  assert.equal(result.applied,true);
  assert.ok(result.prompt.endsWith(tail+'Create '+newPath+contract));
});
test('required existing path must fit and be retained',()=>{
  const result=compactRaw(base,{requiredExistingPaths:[target]});
  assert.equal(result.applied,true);
  assert.ok(result.prompt.split(tail)[0].split('\n').includes(target));
});
test('invalid typed path fails closed',()=>{
  assert.equal(compactRaw(base,{requiredExistingPaths:['../secret']}).reason,'REQUIRED_EXISTING_PATHS_INVALID');
});

test('inventory rejects empty or dot path components',()=>{
  for(const bad of ['apps//target.mjs','apps/./target.mjs','./target.mjs'])
    assert.equal(compactRaw(build([bad,target]),{requiredExistingPaths:[target]}).reason,'INVENTORY_INVALID',bad);
});
test('typed metadata rejects empty or dot path components',()=>{
  for(const bad of ['apps//new.mjs','apps/./new.mjs','./new.mjs'])
    assert.equal(compactRaw(build([target]),{requiredExistingPaths:[target],newFilePaths:[bad]}).reason,'REQUIRED_EXISTING_PATHS_INVALID',bad);
});
test('new-file metadata cannot relabel a visible existing file',()=>{
  for(const tree of [[target],[...longTree,target]]){
    const p=build(tree);
    assert.equal(compactRaw(p,{requiredExistingPaths:[],newFilePaths:[target]}).reason,'NEW_FILE_PATH_ALREADY_EXISTS');
    assert.throws(()=>managerLocalRequestBody('qwen3:8b',p,{compactCodingContext:true,requiredExistingPaths:[],newFilePaths:[target]}),e=>e.kind==='policy'&&e.code==='NV08_CONTEXT_NEW_FILE_PATH_ALREADY_EXISTS');
  }
});


// Exact-cap regression: 45,000 characters can mean either a complete tree or a truncated slice.
const exactCapPaths=Array.from({length:225},(_,i)=>{
  const size=i===224?200:199;
  const suffix=String(i).padStart(3,'0')+'.mjs';
  return 'apps/'+'a'.repeat(size-5-suffix.length)+suffix;
});
const exactCapInventory=exactCapPaths.join('\n');
const exactCapLast=exactCapPaths.at(-1);
const exactCapPrompt=prefix+exactCapInventory+tail+'Fix '+exactCapLast+'\nCANONICAL ALLOWED PATHS (MUST NOT EXPAND):\n'+exactCapLast+'\nDependencies and backlog eligibility were already validated by Core before this objective reached Coding Lane. NO_PAID=true NO_PRODUCTION=true';

test('exact 45k complete inventory retains final required file with explicit non-truncated attestation',()=>{
  assert.equal(exactCapInventory.length,45000);
  const result=compactRaw(exactCapPrompt,{requiredExistingPaths:[exactCapLast],inventoryTruncated:false});
  assert.equal(result.applied,true);
  assert.ok(result.prompt.split(tail)[0].split('\n').includes(exactCapLast));
});

test('exact 45k inventory without truncation attestation fails closed',()=>{
  assert.equal(compactRaw(exactCapPrompt,{requiredExistingPaths:[exactCapLast]}).reason,'INVENTORY_TRUNCATION_UNKNOWN');
  assert.throws(()=>managerLocalRequestBody('qwen3:8b',exactCapPrompt,{compactCodingContext:true,requiredExistingPaths:[exactCapLast]}),e=>e.kind==='policy'&&e.code==='NV08_CONTEXT_INVENTORY_TRUNCATION_UNKNOWN');
});

test('exact 45k truncated inventory conservatively drops its final possibly partial entry',()=>{
  const result=compactRaw(exactCapPrompt,{requiredExistingPaths:[],inventoryTruncated:true});
  assert.equal(result.applied,true);
  assert.ok(!result.prompt.split(tail)[0].split('\n').includes(exactCapLast));
});

test('truncation attestation cannot contradict a shorter inventory',()=>{
  assert.equal(compactRaw(build([target]),{requiredExistingPaths:[target],inventoryTruncated:true}).reason,'INVENTORY_TRUNCATION_METADATA_MISMATCH');
});

test('request builder forwards explicit non-truncated inventory attestation',()=>{
  const result=managerLocalRequestBody('qwen3:8b',exactCapPrompt,{compactCodingContext:true,requiredExistingPaths:[exactCapLast],inventoryTruncated:false});
  assert.ok(result.prompt.split(tail)[0].split('\n').includes(exactCapLast));
});
