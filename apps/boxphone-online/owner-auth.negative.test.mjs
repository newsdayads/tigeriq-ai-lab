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
function sign(nonce,claims={},header={},privateKey=keys.privateKey){
 const now=Math.floor(Date.now()/1000),b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const p=b({alg:'RS256',kid:'fixture',...header})+'.'+b({iss:'https://accounts.google.com',aud:config.clientId,sub:'fixture-owner',email:config.ownerEmail,email_verified:true,iat:now,exp:now+300,nonce,...claims});
 return p+'.'+crypto.sign('RSA-SHA256',Buffer.from(p),privateKey).toString('base64url');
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

async function challenge(s){
 const a=await s.request('/__auth/google');assert.equal(a.status,200);
 return {nonce:a.body.toString().match(/data-nonce="([^"]+)"/)[1],cookie:a.headers['set-cookie'][0].split(';')[0]};
}
const submit=(s,c,credential,extra={})=>s.request('/__auth/google/credential','POST',{origin,cookie:c.cookie,...extra},{credential});
const denied=async(s,r)=>{assert.equal(r.status,403);assert.ok(!(r.headers['set-cookie']||[]).some(x=>x.startsWith('__Host-boxphone-owner=')));assert.equal((await s.request('/api/session')).status,401);assert.equal(s.calls(),0);};
for(const [label,claims,header] of [
 ['wrong issuer',{iss:'https://example.invalid'},{}],
 ['wrong audience',{aud:'other.apps.googleusercontent.com'},{}],
 ['wrong authorized party',{azp:'other.apps.googleusercontent.com'},{}],
 ['short subject',{sub:'short'},{}],
 ['expired JWT',{exp:1},{}],
 ['future issued-at',{iat:Math.floor(Date.now()/1000)+1000},{}],
 ['wrong nonce',{nonce:'other-fixture-nonce'},{}],
 ['unverified email',{email_verified:false},{}],
 ['other account',{email:'not-owner@example.invalid'},{}],
 ['algorithm confusion',{}, {alg:'HS256'}],
 ['unknown key',{}, {kid:'unknown-fixture'}]
])test('OAuth rejects '+label,async t=>{const s=await setup(t),c=await challenge(s);await denied(s,await submit(s,c,sign(c.nonce,claims,header)));});
test('OAuth rejects invalid RSA signature',async t=>{const s=await setup(t),c=await challenge(s),bad=crypto.generateKeyPairSync('rsa',{modulusLength:2048});await denied(s,await submit(s,c,sign(c.nonce,{}, {},bad.privateKey)));});
test('OAuth consumes nonce after success and denies replay',async t=>{const s=await setup(t),c=await challenge(s),jwt=sign(c.nonce);const r=await submit(s,c,jwt);assert.equal(r.status,200);await denied(s,await submit(s,c,jwt));});
test('OAuth consumes nonce after failed verification',async t=>{const s=await setup(t),c=await challenge(s);await denied(s,await submit(s,c,sign(c.nonce,{email_verified:false})));await denied(s,await submit(s,c,sign(c.nonce)));});
test('OAuth rejects sibling-host origin, fetch-site and inherited nonce cookie',async t=>{const s=await setup(t),c=await challenge(s),jwt=sign(c.nonce);for(const extra of [{origin:'https://phonebox.tigeriq.io.vn'},{'sec-fetch-site':'same-site'},{cookie:c.cookie.replace('__Host-boxphone-google-nonce','__Host-pbgoogle-nonce')}])await denied(s,await submit(s,c,jwt,extra));});
test('OAuth session cookie rejects duplicate owner cookie and sibling-host origin',async t=>{const s=await setup(t),h=await s.login();assert.equal((await s.request('/api/session','GET',{cookie:h.cookie+'; '+h.cookie})).status,401);assert.equal((await s.request('/api/session','GET',{cookie:h.cookie,origin:'https://phonebox.tigeriq.io.vn'})).status,401);assert.equal((await s.request('/api/session','GET',{cookie:h.cookie,'sec-fetch-site':'same-site'})).status,401);assert.equal(s.calls(),0);});
test('OAuth same nonce concurrent submit admits at most one owner session',async t=>{const s=await setup(t),c=await challenge(s),jwt=sign(c.nonce);const rs=await Promise.all([submit(s,c,jwt),submit(s,c,jwt)]);assert.equal(rs.filter(r=>r.status===200).length,1);assert.ok(rs.some(r=>[403,409].includes(r.status)));assert.equal(s.calls(),0);});
test('OAuth login capacity bounded and recovers after consuming nonce',async t=>{const s=await setup(t);const c=await challenge(s);for(let i=1;i<512;i++)assert.equal((await s.request('/__auth/google')).status,200);assert.equal((await s.request('/__auth/google')).status,429);await denied(s,await submit(s,c,sign(c.nonce,{email_verified:false})));assert.equal((await s.request('/__auth/google')).status,200);});
