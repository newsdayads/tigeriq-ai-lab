import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createNativePipeAdapter} from './native-pipe.mjs';
import {readFile} from 'node:fs/promises';

const sdk=process.env.BOXPHONE_QA_DOTNET,dll=process.env.BOXPHONE_QA_FIXTURE;
const key=Buffer.from('aa'.repeat(32),'hex');
async function setup(t){
  assert.ok(sdk&&dll,'QA fixture paths required');
  const name='TigerIQ.BoxPhone.'+crypto.randomBytes(16).toString('hex');
  const child=spawn(sdk,[dll,name],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  t.after(async()=>{if(child.exitCode===null){child.stdin.end('\n');const timer=setTimeout(()=>child.kill(),2000);await once(child,'exit').catch(()=>{});clearTimeout(timer);}});
  let out='';
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('FIXTURE_START_TIMEOUT')),5000);
    child.once('error',e=>{clearTimeout(timer);reject(e)});
    child.once('exit',()=>{clearTimeout(timer);reject(Error('FIXTURE_EXIT'))});
    child.stdout.on('data',b=>{out+=b.toString();if(out.includes('READY')){clearTimeout(timer);resolve();}});
  });
  const adapter=createNativePipeAdapter({name,capability:key,approvedDeviceId:'s7'});
  t.after(()=>adapter.close());
  return {name,adapter};
}
const sessionId='s'.repeat(43);
const capture=a=>a.capture({sessionId,deviceId:'s7',expiresAt:Date.now()+10000});
test('real C# named pipe authenticates both ways and transports typed capture',async t=>{
  const {adapter}=await setup(t);const r=await capture(adapter);
  assert.equal(r.id,'fixture');assert.deepEqual(r.png,Buffer.from([1,2,3]));assert.equal(r.count,1);
});
test('wrong capability rejects before sending request payload',async t=>{
  const {name,adapter}=await setup(t);
  const wrong=createNativePipeAdapter({name,capability:Buffer.alloc(32,7),approvedDeviceId:'s7'});
  try{await assert.rejects(capture(wrong),/PIPE_PEER_DENIED/);}finally{wrong.close();}
  await new Promise(r=>setTimeout(r,50));assert.equal((await capture(adapter)).count,1);
});
test('typed tap receives queue receipt from C# fixture',async t=>{
  const {adapter}=await setup(t);
  const r=await adapter.tap({action:'tap',sessionId,deviceIds:['s7'],frameId:'f',sequence:1,point:{x:2,y:3},expiresAt:Date.now()+500});
  assert.deepEqual(r,{frameId:'f',sequence:1,outcome:'queued',count:1});
});
test('unapproved target and untyped action never reach pipe',async t=>{
  const {adapter}=await setup(t);
  await assert.rejects(adapter.capture({sessionId,deviceId:'other',expiresAt:Date.now()+1000}),/DEVICE_SCOPE_DENIED/);
  await assert.rejects(adapter.tap({action:'shell',deviceIds:['s7']}),/ACTION_DENIED/);
  assert.equal((await capture(adapter)).count,1);
});
test('closed adapter cannot reconnect',async t=>{
  const {adapter}=await setup(t);adapter.close();await assert.rejects(capture(adapter),/PIPE_UNAVAILABLE/);
});
test('reject arbitrary pipe path',()=>assert.throws(()=>createNativePipeAdapter({name:'other',capability:key,approvedDeviceId:'s7'}),/PIPE_CONFIG/));

test('typed swipe, scroll and ASCII text traverse the authenticated C# named pipe',async t=>{
  const {adapter}=await setup(t);
  const swipe=await adapter.swipe({action:'swipe',sessionId,deviceIds:['s7'],frameId:'swipe-frame',
    sequence:2,start:{x:2,y:3},end:{x:40,y:50},durationMs:180,expiresAt:Date.now()+500});
  assert.deepEqual(swipe,{frameId:'swipe-frame',sequence:2,outcome:'queued',op:'swipe',count:1});
  const scroll=await adapter.scroll({action:'scroll',sessionId,deviceIds:['s7'],frameId:'scroll-frame',
    sequence:3,point:{x:10,y:11},deltaX:0.25,deltaY:-0.5,expiresAt:Date.now()+500});
  assert.deepEqual(scroll,{frameId:'scroll-frame',sequence:3,outcome:'queued',op:'scroll',count:2});
  const text=await adapter.text({action:'text',sessionId,deviceIds:['s7'],frameId:'text-frame',
    sequence:4,text:'VIN 123',expiresAt:Date.now()+500});
  assert.deepEqual(text,{frameId:'text-frame',sequence:4,outcome:'queued',op:'text',count:3});
});

test('typed actions reject unsafe payloads before opening the pipe',async()=>{
  const adapter=createNativePipeAdapter({name:'TigerIQ.BoxPhone.'+'a'.repeat(32),capability:key,approvedDeviceId:'s7'});
  try{
    await assert.rejects(adapter.swipe({action:'swipe',deviceIds:['s7'],durationMs:900}),/GESTURE_DENIED/);
    await assert.rejects(adapter.scroll({action:'scroll',deviceIds:['s7'],deltaX:2,deltaY:0}),/SCROLL_DENIED/);
    await assert.rejects(adapter.text({action:'text',deviceIds:['s7'],text:'xin chào'}),/TEXT_DENIED/);
    await assert.rejects(adapter.text({action:'text',deviceIds:['other'],text:'ABC'}),/DEVICE_SCOPE_DENIED/);
  }finally{adapter.close();}
});


test('native scroll dispatch remains executable C# source',async()=>{
  const source=await readFile(new URL('./native/MainWindow.BoxPhone.cs',import.meta.url),'utf8');
  assert.match(source,/^\\s*if\\(!session\\.Scroll\\(nx,ny,deltaX\\*16f,deltaY\\*16f\\)\\)/m);
  assert.doesNotMatch(source,/\\\\n\\s*if\\(!session\\.Scroll/);
});
