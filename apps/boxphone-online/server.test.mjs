import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import {createBoxPhoneServer} from './server.mjs';

const host='boxphone.tigeriq.io.vn',origin='https://'+host;
const config={origin,ownerEmail:'newsdayads@gmail.com',clientId:'fixture.apps.googleusercontent.com',sessionKey:'cd'.repeat(32)};
const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...keys.publicKey.export({format:'jwk'}),kid:'fixture'};
const fetchImpl=async()=>({ok:true,json:async()=>({keys:[jwk]})});
// Valid 1x1 PNG fixture, no real screen data.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAACCAYAAACZgbYnAAAADklEQVR4nGP4DwQMIAIAJ+IH+dGbZDoAAAAASUVORK5CYII=','base64');
function sign(nonce){
 const now=Math.floor(Date.now()/1000),b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const p=b({alg:'RS256',kid:'fixture'})+'.'+b({iss:'https://accounts.google.com',aud:config.clientId,sub:'fixture-owner',email:config.ownerEmail,email_verified:true,iat:now,exp:now+300,nonce});
 return p+'.'+crypto.sign('RSA-SHA256',Buffer.from(p),keys.privateKey).toString('base64url');
}
async function setup(t){
 let frame, calls=0, captures=0, tick=0, now=Date.now(), fault=false, altered=false, rejected=false, wait=null;
 const adapter={
   async capture({deviceId}){captures++;const id=crypto.randomBytes(16).toString('hex');frame={id,capturedAt:now,deviceIds:[deviceId],png,window:{hwnd:'123',pid:42,processStartId:'start',generation:'g',frameId:id,width:1,height:2,visible:true,minimized:false,occluded:false,systemDialog:false,clientVerified:true}};return frame;},
   async observe(){return {deviceIds:altered?['other']:frame.deviceIds,window:frame.window};},
   async tap(intent){calls++;if(wait)await wait;if(fault)throw Error('transport failed');return {frameId:intent.frameId,sequence:intent.sequence,outcome:rejected?'rejected':'queued'};},
   async swipe(intent){calls++;if(fault)throw Error('transport failed');return {frameId:intent.frameId,sequence:intent.sequence,outcome:'queued'};},
   async scroll(intent){calls++;if(fault)throw Error('transport failed');return {frameId:intent.frameId,sequence:intent.sequence,outcome:'queued'};},
   async text(intent){calls++;if(fault)throw Error('transport failed');return {frameId:intent.frameId,sequence:intent.sequence,outcome:'queued'};}
 };
 const service=createBoxPhoneServer({config,authOptions:{fetchImpl,ttlMs:10000},adapter,approvedDeviceId:'s7',clock:()=>now,monotonic:()=>tick});
 const address=await service.listen();t.after(()=>service.close());
 const request=(path,method='GET',headers={},body)=>new Promise((resolve,reject)=>{
   const bytes=body===undefined?null:Buffer.from(JSON.stringify(body));
   const req=http.request({host:'127.0.0.1',port:address.port,path,method,headers:{Host:host,...(bytes?{'Content-Type':'application/json','Content-Length':bytes.length}:{}),...headers}},res=>{
     const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));});
   req.on('error',reject);req.end(bytes);
 });
 async function login(){
   const a=await request('/__auth/google');assert.equal(a.status,200);
   const nonce=a.body.toString().match(/data-nonce="([^"]+)"/)[1];
   const b=await request('/__auth/google/credential','POST',{origin,cookie:a.headers['set-cookie'][0].split(';')[0]},{credential:sign(nonce)});
   assert.equal(b.status,200);const cookie=b.headers['set-cookie'].find(x=>x.startsWith('__Host-boxphone-owner=')).split(';')[0];
   const c=await request('/api/session','GET',{cookie});assert.equal(c.status,200);
   return {cookie,origin,'x-boxphone-csrf':JSON.parse(c.body).csrf};
 }
 async function capture(h){const a=await request('/api/frame','POST',h,{});assert.equal(a.status,200);assert.deepEqual(a.body,png);return a.headers['x-boxphone-frame'];}
 const tap=(h,id,sequence=1,point={x:0,y:0})=>request('/api/tap','POST',h,{frameId:id,sequence,point});
 return {address,request,login,capture,tap,calls:()=>calls,captures:()=>captures,advance:n=>{now+=n;tick+=n},fault:()=>{fault=true},reject:(value=true)=>{rejected=value},alter:(value=true)=>{altered=value},block:p=>{wait=p}};
}
test('loopback-only listener and unauthenticated capture denied',async t=>{const s=await setup(t);assert.equal(s.address.address,'127.0.0.1');assert.equal((await s.request('/api/frame','POST',{origin},{})).status,403);assert.equal((await s.request('/api/session')).status,401);assert.equal(s.calls(),0);});
test('authenticated frame + tap returns queue receipt, not device acceptance',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h),r=await s.tap(h,id);assert.equal(r.status,200);assert.deepEqual(JSON.parse(r.body),{queued:true,sequence:1,deviceVerified:false});assert.equal(s.calls(),1);assert.equal((await s.tap(h,id)).status,409);assert.equal(s.calls(),1);});
test('wrong host, origin, csrf, method and unknown endpoint denied',async t=>{const s=await setup(t),h=await s.login();for(const bad of [{...h,host:'pc01.tigeriq.io.vn'},{...h,origin:'https://pc01.tigeriq.io.vn'},{...h,'x-boxphone-csrf':'wrong'}])assert.equal((await s.request('/api/frame','POST',bad,{})).status,403);assert.equal((await s.request('/api/frame','GET',h)).status,403);assert.equal((await s.request('/api/shell','POST',h,{})).status,404);});
test('reject client device override and outside point',async t=>{const s=await setup(t),h=await s.login();assert.equal((await s.request('/api/frame','POST',h,{deviceId:'other'})).status,400);const id=await s.capture(h);assert.equal((await s.tap(h,id,1,{x:1,y:0})).status,409);assert.equal(s.calls(),0);});
test('reject stale frame and changed native device',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);s.advance(1001);assert.equal((await s.tap(h,id)).status,409);const id2=await s.capture(h);s.alter();assert.equal((await s.tap(h,id2)).status,403);assert.equal(s.calls(),0);});
test('session replacement invalidates previous frame and owner cookie',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h),h2=await s.login();assert.equal((await s.tap(h,id)).status,403);assert.equal((await s.tap(h2,id)).status,409);assert.equal(s.calls(),0);});
test('logout invalidates session',async t=>{const s=await setup(t),h=await s.login();assert.equal((await s.request('/__logout','POST',h)).status,204);assert.equal((await s.request('/api/frame','POST',h,{})).status,403);});
test('uncertain native failure permanently latches across re-login',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);s.fault();assert.equal((await s.tap(h,id)).status,409);const h2=await s.login();assert.equal((await s.request('/api/frame','POST',h2,{})).status,503);assert.equal(s.calls(),1);});
test('session expires before frame request',async t=>{const s=await setup(t),h=await s.login();s.advance(10001);assert.equal((await s.request('/api/frame','POST',h,{})).status,403);});
test('native call serializes capture and logout',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);let release;s.block(new Promise(r=>release=r));const pending=s.tap(h,id);try{for(let i=0;i<100&&s.calls()===0;i++)await new Promise(r=>setTimeout(r,5));assert.equal(s.calls(),1);assert.equal((await s.request('/api/frame','POST',h,{})).status,409);assert.equal((await s.request('/__logout','POST',h)).status,409);}finally{release();}assert.equal((await pending).status,200);});
test('native 750ms frame deadline rejects before dispatch',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);s.advance(800);assert.equal((await s.tap(h,id)).status,409);assert.equal(s.calls(),0);});
test('scope denial consumes the frame even if native device returns',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);s.alter();assert.equal((await s.tap(h,id)).status,403);s.alter(false);assert.equal((await s.tap(h,id)).status,409);assert.equal(s.calls(),0);});
test('browser routes authenticate and send strict CSP',async t=>{const s=await setup(t);const a=await s.request('/');assert.equal(a.status,303);assert.equal(a.headers.location,'/__auth/google');assert.equal((await s.request('/boxphone.js')).status,401);const h=await s.login();for(const path of ['/','/boxphone.css','/boxphone.js']){const r=await s.request(path,'GET',h);assert.equal(r.status,200);assert.match(r.headers['content-security-policy'],/default-src 'none'/);assert.equal(r.headers['cache-control'],'no-store');}assert.match((await s.request('/','GET',h)).body.toString(),/id="screen"/);});
test('browser sequence remains correct after native rejection and refresh',async t=>{const s=await setup(t),h=await s.login();const a=await s.request('/api/frame','POST',h,{});assert.equal(a.headers['x-boxphone-sequence'],'1');s.reject();assert.equal((await s.tap(h,a.headers['x-boxphone-frame'],1)).status,409);s.reject(false);const b=await s.request('/api/frame','POST',h,{});assert.equal(b.headers['x-boxphone-sequence'],'2');assert.equal((await s.tap(h,b.headers['x-boxphone-frame'],2)).status,200);assert.equal(s.calls(),2);});

test('capture budget is host-wide and survives session rotation',async t=>{const s=await setup(t),h=await s.login();for(let i=0;i<5;i++)await s.capture(h);assert.equal(s.captures(),5);const h2=await s.login();const limited=await s.request('/api/frame','POST',h2,{});assert.equal(limited.status,429);assert.equal(limited.headers['retry-after'],'1');assert.equal(s.captures(),5);s.advance(999);assert.equal((await s.request('/api/frame','POST',h2,{})).status,429);s.advance(1);await s.capture(h2);assert.equal(s.captures(),6);});

test('typed scroll dispatches bounded deltas',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);const r=await s.request('/api/input','POST',h,{action:'scroll',frameId:id,sequence:1,point:{x:0,y:0},deltaX:0,deltaY:0.5});assert.equal(r.status,200);assert.equal(s.calls(),1);});
test('typed ASCII text is accepted and non-ASCII text fails closed',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);const r=await s.request('/api/input','POST',h,{action:'text',frameId:id,sequence:1,text:'ABC 123'});assert.equal(r.status,200);assert.equal(s.calls(),1);const id2=await s.capture(h);const denied=await s.request('/api/input','POST',h,{action:'text',frameId:id2,sequence:2,text:'xin chào'});assert.equal(denied.status,409);assert.equal(s.calls(),1);});
test('unsupported action and malformed typed payload do not dispatch',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);const r=await s.request('/api/input','POST',h,{action:'shell',frameId:id,sequence:1,command:'no'});assert.equal(r.status,400);assert.equal(s.calls(),0);});

test('typed swipe dispatches bounded gesture through authenticated input route',async t=>{const s=await setup(t),h=await s.login(),id=await s.capture(h);const r=await s.request('/api/input','POST',h,{action:'swipe',frameId:id,sequence:1,start:{x:0,y:0},end:{x:0,y:1},durationMs:180});assert.equal(r.status,200);assert.deepEqual(JSON.parse(r.body),{queued:true,sequence:1,deviceVerified:false});assert.equal(s.calls(),1);});
