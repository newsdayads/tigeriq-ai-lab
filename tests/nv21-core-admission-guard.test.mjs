import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';

const codingLane=readFileSync(new URL('../apps/tigeriq-coding-lane/coding-lane.mjs',import.meta.url),'utf8');
const routingPolicy=readFileSync(new URL('../apps/tigeriq-core/work-routing-policy.mjs',import.meta.url),'utf8');
const objectiveRouting=readFileSync(new URL('../apps/tigeriq-core/objective-local-routing.mjs',import.meta.url),'utf8');
const adapterPath=new URL('../apps/tigeriq-coding-lane/nv21-opencode-adapter.mjs',import.meta.url);

test('NV21 stays excluded until native Core admission and lease binding exist',()=>{
  assert.doesNotMatch(codingLane,/\/api\/nv21\/(?:canary|execute)/);
  assert.doesNotMatch(codingLane,/nv21-opencode-adapter/);
  assert.equal(existsSync(adapterPath),false);
  assert.match(routingPolicy,/directOnlyEmployee=id=>id==='NV21'/);
  assert.match(objectiveRouting,/\['NV01','NV05','NV21'\]\.includes\(id\)/);
});
