import test from 'node:test';
import assert from 'node:assert/strict';
import {preflight} from './request-preflight.mjs';
const origin='https://boxphone.tigeriq.io.vn';
const now=10000;
const ctx={origin,sameOrigin:true,csrfVerified:true,session:{verifiedOwner:true,audience:origin,id:'s',expiresAt:11000},activeSessionId:'s',frame:{id:'f',sessionId:'s',capturedAt:9500,deviceIds:['s7']},lastSequence:0,allowedDeviceIds:['s7'],currentDeviceIds:['s7']};
const req={frameId:'f',sequence:1,action:'tap',point:{x:1,y:2}};
const cases=[
 ['valid tap',{}, {},true],['valid swipe',{action:'swipe',start:{x:1,y:2},end:{x:8,y:9},durationMs:180},{},true],['valid scroll',{action:'scroll',point:{x:4,y:5},deltaX:0,deltaY:0.5},{},true],['valid ASCII text',{action:'text',text:'hello 123'},{},true],['non-ASCII text rejected',{action:'text',text:'xin chào'},{},false],['oversized text rejected',{action:'text',text:'a'.repeat(301)},{},false],['invalid duration rejected',{action:'swipe',start:{x:1,y:2},end:{x:8,y:9},durationMs:900},{},false],['invalid scroll rejected',{action:'scroll',point:{x:4,y:5},deltaX:2,deltaY:0},{},false],
 ['anonymous',{}, {session:null},false],['not owner',{}, {session:{...ctx.session,verifiedOwner:false}},false],
 ['other host',{}, {session:{...ctx.session,audience:'https://phonebox.tigeriq.io.vn'}},false],
 ['expired',{}, {session:{...ctx.session,expiresAt:now}},false],['other controller',{}, {activeSessionId:'other'},false],
 ['wrong origin',{}, {origin:'https://evil.invalid'},false],['missing origin',{}, {origin:null},false],
 ['cross origin',{}, {sameOrigin:false},false],['missing csrf',{}, {csrfVerified:false},false],
 ['other frame',{frameId:'other'},{},false],['stale',{}, {frame:{...ctx.frame,capturedAt:9250}},false],
 ['future frame',{}, {frame:{...ctx.frame,capturedAt:10001}},false],['foreign frame session',{}, {frame:{...ctx.frame,sessionId:'other'}},false],
 ['replay',{}, {lastSequence:1},false],['sequence gap',{sequence:2},{},false],['bad sequence',{sequence:'1'},{},false],
 ['unapproved device',{}, {currentDeviceIds:['note8'],frame:{...ctx.frame,deviceIds:['note8']}},false],
 ['changed selection',{}, {currentDeviceIds:['s7','other']},false],['empty targets',{}, {currentDeviceIds:[],frame:{...ctx.frame,deviceIds:[]}},false],
 ['duplicate targets',{}, {currentDeviceIds:['s7','s7'],frame:{...ctx.frame,deviceIds:['s7','s7']}},false],
 ['shell',{action:'shell'},{},false],['clipboard',{action:'clipboard'},{},false],['text unverified',{action:'text'},{},false]
];
for (const [name,r,c,want] of cases) test(name,()=>assert.equal(preflight({...req,...r},{...ctx,...c},now).ok,want));

test('negative swipe end x rejected before native dispatch',()=>assert.equal(preflight({...req,action:'swipe',start:{x:1,y:2},end:{x:-1,y:9},durationMs:180},ctx,now).reason,'INVALID_GESTURE'));
test('negative swipe end y rejected before native dispatch',()=>assert.equal(preflight({...req,action:'swipe',start:{x:1,y:2},end:{x:9,y:-1},durationMs:180},ctx,now).reason,'INVALID_GESTURE'));
test('negative swipe start rejected before native dispatch',()=>assert.equal(preflight({...req,action:'swipe',start:{x:-1,y:2},end:{x:9,y:9},durationMs:180},ctx,now).reason,'INVALID_GESTURE'));
