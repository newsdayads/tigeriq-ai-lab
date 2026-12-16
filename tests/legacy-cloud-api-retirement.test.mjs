import test from 'node:test';
import assert from 'node:assert/strict';
import {isRetiredCloudApi,activeCloudApiRoster,retireIdleCloudApiResources,RETIRED_CLOUD_API_IDS} from '../apps/shared/legacy-cloud-api-retirement.mjs';
test('retirement covers broken/paid legacy cloud IDs and preserves live free APIs, local, UI and mobile',()=>{
 assert.deepEqual(RETIRED_CLOUD_API_IDS,['NV14','NV15','NV16','NV18','NV19']);assert.equal(isRetiredCloudApi('NV14'),true);assert.equal(isRetiredCloudApi('NV19'),true);assert.equal(isRetiredCloudApi('NV11'),false);assert.equal(isRetiredCloudApi('NV20'),false);assert.equal(isRetiredCloudApi('NV10'),false);assert.equal(isRetiredCloudApi('NV102'),false);assert.deepEqual(activeCloudApiRoster([{employee_id:'NV08'},{id:'NV11'},{id:'NV14'},{id:'NV20'},{id:'NV102'}]).map(x=>x.employee_id||x.id),['NV08','NV11','NV20','NV102']);
});
test('retire only idle unleased rows, preserve job and history',async()=>{
 const calls=[];const client={query:async(sql,args)=>{calls.push({sql,args});if(sql.startsWith('select resource_id'))return {rows:[{resource_id:'busy',current_job_id:'JOB-X'},{resource_id:'idle',current_job_id:null}]};if(sql.startsWith('update'))return {rows:[{resource_id:'idle',employee_id:'NV19'}]};return {rows:[]};},release:()=>{}};
 const rows=await retireIdleCloudApiResources({connect:async()=>client});assert.deepEqual(rows,[{resource_id:'idle',employee_id:'NV19'}]);const writes=calls.filter(x=>x.sql.startsWith('update'));assert.equal(writes.length,1);assert.match(writes[0].sql,/enabled=false/);assert.match(writes[0].sql,/lease_until>now/);assert.deepEqual(writes[0].args,['idle']);assert.ok(calls.every(x=>!/^delete/i.test(x.sql)));
});
