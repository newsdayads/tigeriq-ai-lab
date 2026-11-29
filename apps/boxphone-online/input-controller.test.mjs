import test from 'node:test';
import assert from 'node:assert/strict';
import {createInputController} from './input-controller.mjs';
const origin='https://boxphone.tigeriq.io.vn';
const setup=(opts={})=>{
  let tick=100,now=10000,ctx,calls=[];
  const w={hwnd:'w',pid:42,processStartId:'p',generation:'g',frameId:'f',width:100,height:80};
  ctx={origin,sameOrigin:true,csrfVerified:true,session:{verifiedOwner:true,audience:origin,id:'s',expiresAt:11000},
    activeSessionId:'s',frame:{id:'f',sessionId:'s',capturedAt:9500,deviceIds:['s7']},
    allowedDeviceIds:['s7'],currentDeviceIds:['s7'],expectedWindow:w,
    observedWindow:{...w,visible:true,minimized:false,occluded:false,systemDialog:false,clientVerified:true}};
  const controller=createInputController({sessionId:'s',readContext:()=>ctx,clock:()=>now,monotonic:()=>tick,
    maxPerSecond:2,applyNative:async i=>{calls.push(i);return {sequence:i.sequence,frameId:i.frameId,outcome:'applied'}},...opts});
  const submit=(r={})=>controller.submit({frameId:'f',sequence:1,action:'tap',point:{x:5,y:6},...r});
  return {controller,ctx,calls,submit,setTick:v=>tick=v,setNow:v=>now=v};
};
test('valid intent forwards only typed tap fields and server target',async()=>{const s=setup();assert.equal((await s.submit({deviceIds:['other'],command:'forbidden'})).ok,true);assert.deepEqual(s.calls[0].deviceIds,['s7']);assert.equal(s.calls[0].action,'tap');assert.equal('command' in s.calls[0],false);assert.equal(s.calls[0].expiresAt,10250);});
test('replayed sequence never dispatched',async()=>{const s=setup();await s.submit();assert.equal((await s.submit()).reason,'SEQUENCE_DENIED');assert.equal(s.calls.length,1);});
test('rate limit and retry after interval',async()=>{const s=setup();await s.submit();await s.submit({sequence:2});assert.equal((await s.submit({sequence:3})).reason,'RATE_LIMITED');s.setTick(1100);assert.equal((await s.submit({sequence:3})).ok,true);});
test('wrong origin blocked',async()=>{const s=setup();s.ctx.origin='https://example.invalid';assert.equal((await s.submit()).reason,'ORIGIN_DENIED');assert.equal(s.calls.length,0);});
test('expired session blocked',async()=>{const s=setup();s.setNow(11000);assert.equal((await s.submit()).reason,'SESSION_DENIED');});
test('stale frame blocked',async()=>{const s=setup();s.setNow(10250);assert.equal((await s.submit()).reason,'STALE_FRAME');});
test('window changed blocked',async()=>{const s=setup();s.ctx.observedWindow.hwnd='other';assert.equal((await s.submit()).reason,'STALE_OR_WRONG_WINDOW');});
test('window resized blocked',async()=>{const s=setup();s.ctx.observedWindow.width=101;assert.equal((await s.submit()).reason,'CLIENT_RESIZED');});
test('occluded window blocked',async()=>{const s=setup();s.ctx.observedWindow.occluded=true;assert.equal((await s.submit()).reason,'WINDOW_UNSAFE');});
test('out of bounds blocked',async()=>{const s=setup();assert.equal((await s.submit({point:{x:100,y:5}})).reason,'OUTSIDE_CLIENT_RECT');});
test('invalid swipe rejected before native dispatch',async()=>{const s=setup();assert.equal((await s.submit({action:'swipe',end:{x:7,y:8},durationMs:200})).reason,'INVALID_GESTURE');assert.equal(s.calls.length,0);});
test('invalid invalid scroll rejected before native dispatch',async()=>{const s=setup();assert.equal((await s.submit({action:'scroll',deltaX:2,deltaY:0})).reason,'INVALID_SCROLL');assert.equal(s.calls.length,0);});
test('shell and non-ASCII text rejected',async()=>{const s=setup();assert.equal((await s.submit({action:'shell'})).reason,'ACTION_DENIED');assert.equal((await s.submit({action:'text',text:'xin chào'})).reason,'INVALID_TEXT');assert.equal(s.calls.length,0);});
test('unapproved group blocked',async()=>{const s=setup();s.ctx.currentDeviceIds=['note8'];s.ctx.frame.deviceIds=['note8'];assert.equal((await s.submit()).reason,'DEVICE_SCOPE_DENIED');});
test('concurrent dispatch blocked',async()=>{let release;const s=setup({applyNative:i=>new Promise(r=>release=()=>r({sequence:i.sequence,frameId:i.frameId,outcome:'applied'}))});const first=s.submit();assert.equal((await s.submit({sequence:2})).reason,'CONTROLLER_BUSY');release();assert.equal((await first).ok,true);});
test('uncertain native failure stops controller',async()=>{const s=setup({applyNative:async()=>{throw Error('transport')}});assert.equal((await s.submit()).reason,'NATIVE_OUTCOME_UNKNOWN');assert.equal((await s.submit({sequence:2})).reason,'CONTROLLER_STOPPED');});
test('mismatched native ack stops controller',async()=>{const s=setup({applyNative:async()=>({sequence:2,frameId:'f',outcome:'applied'})});assert.equal((await s.submit()).reason,'NATIVE_OUTCOME_UNKNOWN');assert.equal((await s.submit({sequence:2})).reason,'CONTROLLER_STOPPED');});
test('native rejection consumes sequence',async()=>{const s=setup({applyNative:async i=>({sequence:i.sequence,frameId:i.frameId,outcome:'rejected'})});assert.equal((await s.submit()).reason,'NATIVE_REJECTED');assert.equal((await s.submit()).reason,'SEQUENCE_DENIED');});
test('clock reversal stops controller',async()=>{const s=setup();await s.submit();s.setTick(99);assert.equal((await s.submit({sequence:2})).reason,'CLOCK_INVALID');});
test('closed controller refuses input',async()=>{const s=setup();s.controller.close();assert.equal((await s.submit()).reason,'CONTROLLER_STOPPED');});
test('context failure rejects safely',async()=>{const s=setup({readContext:()=>{throw Error('unavailable')}});assert.equal((await s.submit()).reason,'CONTEXT_UNAVAILABLE');});

test('valid swipe forwards bounded gesture',async()=>{const s=setup();assert.equal((await s.submit({action:'swipe',start:{x:5,y:6},end:{x:70,y:60},durationMs:200})).ok,true);assert.deepEqual({start:s.calls[0].start,end:s.calls[0].end,durationMs:s.calls[0].durationMs},{start:{x:5,y:6},end:{x:70,y:60},durationMs:200});});
test('valid scroll forwards normalized deltas',async()=>{const s=setup();assert.equal((await s.submit({action:'scroll',point:{x:50,y:40},deltaX:0.2,deltaY:-0.5})).ok,true);assert.equal(s.calls[0].deltaY,-0.5);});
test('valid printable ASCII text is forwarded without point or clipboard data',async()=>{const s=setup();assert.equal((await s.submit({action:'text',text:'VIN 123'})).ok,true);assert.equal(s.calls[0].text,'VIN 123');assert.equal('point' in s.calls[0],false);});
