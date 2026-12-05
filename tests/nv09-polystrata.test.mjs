import test from 'node:test';
import assert from 'node:assert/strict';
import {runNv09PolystrataEditCanary,invokeNv09PreferredLocal,NV09_POLYSTRATA_MODEL as model,NV09_POLYSTRATA_ORIGIN as origin} from '../apps/tigeriq-coding-lane/nv09-polystrata.mjs';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
function harness({mode='success',enabled=true,maxTokens=96,ram=28*1024**3}={}){
 const calls=[];let unloads=0;
 const fetchImpl=async(url,init)=>{
  calls.push(url);
  assert.ok(url.startsWith(origin+'/'));
  assert.equal(init.redirect,'error');
  if(url.endsWith('/v1/models')){
   if(mode==='absent')throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNREFUSED'}});
   if(mode==='wrong')return response({data:[{id:'other'}]});
   return response({data:[{id:model}]});
  }
  if(url.includes('/unload?')){
   unloads++;
   return response({status:mode==='unsettled'&&unloads===2?'busy':'unloaded'});
  }
  assert.deepEqual(JSON.parse(init.body).messages,[{role:'user',content:'source exact'}]);
  if(mode==='badContext')return response({},400);
  if(mode==='uncertain')throw new Error('timeout');
  return response({model,choices:[{message:{content:'{"summary":"ok"}'},finish_reason:mode==='length'?'length':'stop'}]});
 };
 return {calls,run:()=>invokeNv09PreferredLocal('source exact',{enabled,maxTokens,fetchImpl,freeBytes:()=>ram,fallback:async()=>{calls.push('fallback');return 'fallback';}})};
}
test('disabled does not contact PolyStrata',async()=>{const h=harness({enabled:false});assert.equal(await h.run(),'fallback');assert.deepEqual(h.calls,['fallback']);});
test('successful NV09 request unloads before releasing shared slot',async()=>{const h=harness();assert.equal(await h.run(),'{"summary":"ok"}');assert.deepEqual(h.calls,[origin+'/v1/models',origin+'/unload?wait=1',origin+'/v1/chat/completions',origin+'/unload?wait=1']);});
test('refused connection uses existing Ollama fallback only',async()=>{const h=harness({mode:'absent'});assert.equal(await h.run(),'fallback');assert.equal(h.calls.at(-1),'fallback');});
test('wrong identity is a hard failure',async()=>{const h=harness({mode:'wrong'});await assert.rejects(h.run(),/MODEL_IDENTITY_MISMATCH/);assert.equal(h.calls.length,1);});
test('context rejection and truncated output fallback only after settled unload',async()=>{for(const mode of ['badContext','length']){const h=harness({mode});assert.equal(await h.run(),'fallback');assert.deepEqual(h.calls.slice(-2),[origin+'/unload?wait=1','fallback']);}});
test('unsettled inference cannot use fallback',async()=>{const h=harness({mode:'unsettled'});await assert.rejects(h.run(),/UNLOAD_UNVERIFIED/);assert.ok(!h.calls.includes('fallback'));});
test('uncertain transport cannot silently use fallback',async()=>{const h=harness({mode:'uncertain'});await assert.rejects(h.run(),/REQUEST_UNCERTAIN/);assert.ok(!h.calls.includes('fallback'));});
test('oversized output budget or low RAM does not load GPU',async()=>{for(const args of [{maxTokens:8000},{ram:16*1024**3}]){const h=harness(args);assert.equal(await h.run(),'fallback');assert.ok(!h.calls.some(x=>x.endsWith('/v1/chat/completions')));}});


test('fixed coding canary checks real engine, exact edit, and settled unload without fallback',async()=>{
 const calls=[];
 const good={edits:[{path:'sample.js',old:'return 2+3;',new:'return 5;'}]};
 const fetchFor=({output=good,absent=false}={})=>async(url,init)=>{
  calls.push(url);
  if(url.endsWith('/v1/models')){if(absent)throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNREFUSED'}});return response({data:[{id:model}]});}
  if(url.includes('/unload?'))return response({status:'unloaded'});
  assert.equal(JSON.parse(init.body).max_tokens,128);
  return response({model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
 };
 const opts={freeBytes:()=>28*1024**3};
 const ok=await runNv09PolystrataEditCanary({...opts,fetchImpl:fetchFor()});
 assert.equal(ok.ok,true);assert.equal(ok.engine,'polystrata');assert.equal(ok.model,model);assert.equal(ok.structuredEdit,true);assert.equal(ok.unloaded,true);assert.ok(Number.isFinite(ok.latencyMs));
 await assert.rejects(runNv09PolystrataEditCanary({...opts,fetchImpl:fetchFor({output:{edits:[]}})}),/EDIT_MISMATCH/);
 await assert.rejects(runNv09PolystrataEditCanary({...opts,fetchImpl:fetchFor({absent:true})}),/FALLBACK_FORBIDDEN/);
 assert.equal(calls.at(-1),origin+'/v1/models');
});
