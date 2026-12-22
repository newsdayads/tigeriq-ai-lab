import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {makeGoogleOAuth,makeBoxPhoneGoogleOAuth} from '../phonebox-web/google-oauth.mjs';
import {createBoxPhoneOwnerAuth} from './owner-auth.mjs';
const origin='https://boxphone.tigeriq.io.vn',host='boxphone.tigeriq.io.vn';
const config={origin,ownerEmail:'newsdayads@gmail.com',clientId:'fixture.apps.googleusercontent.com',sessionKey:'ab'.repeat(32)};
const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...keys.publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256'};
const fetchImpl=async()=>({ok:true,json:async()=>({keys:[jwk]})});
const req=(method='GET',headers={},body='')=>({method,headers:{host,...headers},async *[Symbol.asyncIterator](){yield Buffer.from(body);}});
const res=()=>({headers:{},status:0,body:'',setHeader(k,v){this.headers[k]=v;},getHeader(k){return this.headers[k];},writeHead(code,h){this.status=code;Object.assign(this.headers,h);},end(b=''){this.body=b;}});
const sign=(nonce,over={})=>{
 const now=Math.floor(Date.now()/1000),b=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const p=b({alg:'RS256',kid:'fixture'})+'.'+b({iss:'https://accounts.google.com',aud:config.clientId,sub:'fixture-owner',email:config.ownerEmail,email_verified:true,iat:now,exp:now+300,nonce,...over});
 return p+'.'+crypto.sign('RSA-SHA256',Buffer.from(p),keys.privateKey).toString('base64url');
};
function challenge(auth,headers={}){
 const r=res();auth.login(req('GET',headers),r);
 return {r,nonce:r.body.match(/data-nonce="([^"]+)"/)?.[1],cookie:String(r.headers['Set-Cookie']).split(';')[0]};
}
async function cred(auth,c,claims={},headers={},jwt){
 const r=res();await auth.credential(req('POST',{origin,'content-type':'application/json',cookie:c.cookie,...headers},JSON.stringify({credential:jwt??sign(c.nonce,claims)})),r);return r;
}
const ownerCookie=r=>r.headers['Set-Cookie'].find(x=>x.startsWith('__Host-boxphone-owner=')).split(';')[0];
const make=opts=>createBoxPhoneOwnerAuth(config,{fetchImpl,...opts});
test('existing factory still refuses BoxPhone origin',()=>assert.throws(()=>makeGoogleOAuth(config,{fetchImpl}),/INVALID_GOOGLE_OWNER_ORIGIN/));
test('explicit BoxPhone factory rejects other host config',()=>assert.throws(()=>makeBoxPhoneGoogleOAuth({...config,origin:'https://pc01.tigeriq.io.vn'},{fetchImpl}),/INVALID_GOOGLE_OWNER_ORIGIN/));
test('legacy PhoneBox login unchanged',()=>{const a=makeGoogleOAuth({...config,origin:'https://phonebox.tigeriq.io.vn'},{fetchImpl});const c=challenge(a,{host:'phonebox.tigeriq.io.vn'});assert.equal(c.r.status,200);assert.match(c.cookie,/^__Host-pbgoogle-nonce=/);assert.match(c.r.body,/__auth\/sso/);});
test('legacy PC01 signed JWT callback succeeds',async()=>{const a=makeGoogleOAuth({...config,origin:'https://pc01.tigeriq.io.vn'},{fetchImpl});const c=challenge(a,{host:'pc01.tigeriq.io.vn'});const r=res();let called=0;await a.credential(req('POST',{host:'pc01.tigeriq.io.vn',origin:'https://pc01.tigeriq.io.vn',cookie:c.cookie,'content-type':'application/json'},JSON.stringify({credential:sign(c.nonce)})),r,()=>{called++;});assert.equal(r.status,200);assert.equal(called,1);});
test('BoxPhone login has isolated nonce and no cross-host SSO',()=>{const c=challenge(make());assert.equal(c.r.status,200);assert.match(c.cookie,/^__Host-boxphone-google-nonce=/);assert.doesNotMatch(c.r.body,/__auth\/sso/);});
test('real RSA fixture establishes host-only Owner session and CSRF',async()=>{const a=make(),c=challenge(a),r=await cred(a,c);assert.equal(r.status,200);const cookie=ownerCookie(r);const s=a.session(req('GET',{cookie}));assert.equal(s.verifiedOwner,true);assert.equal(s.audience,origin);assert.equal(a.authorizeMutation(req('POST',{cookie,origin,'x-boxphone-csrf':s.csrf})).id,s.id);assert.match(r.headers['Set-Cookie'][0],/Secure; HttpOnly; SameSite=Strict; Path=\//);});
test('wrong host login and credential rejected',async()=>{const a=make();assert.equal(challenge(a,{host:'pc01.tigeriq.io.vn'}).r.status,403);assert.equal((await cred(a,challenge(a),{},{host:'pc01.tigeriq.io.vn'})).status,403);});
test('wrong origin and same-site cross-origin rejected',async()=>{const a=make();assert.equal((await cred(a,challenge(a),{},{origin:'https://pc01.tigeriq.io.vn'})).status,403);assert.equal((await cred(a,challenge(a),{},{'sec-fetch-site':'same-site'})).status,403);});
test('wrong signature rejected',async()=>{const a=make(),c=challenge(a),p=sign(c.nonce).split('.');p[2]=Buffer.alloc(256).toString('base64url');assert.equal((await cred(a,c,{}, {},p.join('.'))).status,403);});
for(const [label,claims] of [['wrong audience',{aud:'other'}],['wrong issuer',{iss:'https://example.invalid'}],['other account',{email:'other@example.invalid'}],['unverified email',{email_verified:false}],['expired',{exp:1}],['wrong nonce',{nonce:'wrong'}]])test(label,async()=>{const a=make();assert.equal((await cred(a,challenge(a),claims)).status,403);});
test('nonce single use even with concurrent valid requests',async()=>{const a=make(),c=challenge(a);const r=await Promise.all([cred(a,c),cred(a,c)]);assert.deepEqual(r.map(x=>x.status).sort(),[200,403]);});
test('renamed legacy nonce cookie rejected by HMAC scope',async()=>{const old=makeGoogleOAuth({...config,origin:'https://phonebox.tigeriq.io.vn'},{fetchImpl}),c=challenge(old);c.cookie=c.cookie.replace('__Host-pbgoogle-nonce','__Host-boxphone-google-nonce');assert.equal((await cred(make(),c)).status,403);});
test('second login invalidates previous session',async()=>{const a=make(),one=ownerCookie(await cred(a,challenge(a))),two=ownerCookie(await cred(a,challenge(a)));assert.equal(a.session(req('GET',{cookie:one})),null);assert.ok(a.session(req('GET',{cookie:two})));});
test('session rejects wrong host origin duplicate cookie and legacy cookie',async()=>{const a=make(),cookie=ownerCookie(await cred(a,challenge(a)));assert.equal(a.session(req('GET',{cookie,host:'pc01.tigeriq.io.vn'})),null);assert.equal(a.session(req('GET',{cookie,origin:'https://pc01.tigeriq.io.vn'})),null);assert.equal(a.session(req('GET',{cookie:cookie+'; '+cookie})),null);assert.equal(a.session(req('GET',{cookie:cookie.replace('__Host-boxphone-owner','__Host-pbgoogle-admin')})),null);});
test('session expiry and restart invalidate cookie',async()=>{let now=1000;const a=make({clock:()=>now,ttlMs:1000}),cookie=ownerCookie(await cred(a,challenge(a)));assert.ok(a.session(req('GET',{cookie})));assert.equal(make().session(req('GET',{cookie})),null);now=2000;assert.equal(a.session(req('GET',{cookie})),null);});
test('CSRF rejects missing wrong method origin and cross-site',async()=>{const a=make(),cookie=ownerCookie(await cred(a,challenge(a))),s=a.session(req('GET',{cookie}));for(const q of [req('POST',{cookie,origin}),req('GET',{cookie,origin,'x-boxphone-csrf':s.csrf}),req('POST',{cookie,origin:'https://pc01.tigeriq.io.vn','x-boxphone-csrf':s.csrf}),req('POST',{cookie,origin,'x-boxphone-csrf':s.csrf,'sec-fetch-site':'cross-site'})])assert.equal(a.authorizeMutation(q),null);});
test('logout revokes session and clears cookie',async()=>{const a=make(),cookie=ownerCookie(await cred(a,challenge(a))),s=a.session(req('GET',{cookie})),r=res();a.logout(req('POST',{cookie,origin,'x-boxphone-csrf':s.csrf}),r);assert.equal(r.status,204);assert.match(r.headers['Set-Cookie'],/Max-Age=0/);assert.equal(a.session(req('GET',{cookie})),null);});
