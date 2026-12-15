import crypto from 'node:crypto';
import {makeBoxPhoneGoogleOAuth} from '../phonebox-web/google-oauth.mjs';

const ORIGIN='https://boxphone.tigeriq.io.vn';
const HOST='boxphone.tigeriq.io.vn';
const COOKIE='__Host-boxphone-owner';
const token=()=>crypto.randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===43&&b.length===43&&
  /^[A-Za-z0-9_-]+$/.test(a)&&/^[A-Za-z0-9_-]+$/.test(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const cookie=(v,age)=>COOKIE+'='+v+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+age;
const hostOk=req=>req?.headers?.host===HOST;
const sameOrigin=req=>hostOk(req)&&req.headers.origin===ORIGIN&&
  !['cross-site','same-site'].includes(req.headers['sec-fetch-site']);
function deny(res,status){
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end('{"authorized":false}');
}
function readCookie(req){
  const matches=String(req.headers.cookie||'').split(';').map(x=>x.trim())
    .filter(x=>x.startsWith(COOKIE+'='));
  return matches.length===1?matches[0].slice(COOKIE.length+1):'';
}

// Server-side singleton session. Restart invalidates all sessions. The verified
// Google callback is the only path to issue a session. No inherited PC01/PhoneBox
// cookies, SSO grants, caller-supplied identity or proxy-host overrides.
export function createBoxPhoneOwnerAuth(config,options={}){
  const {clock=Date.now,ttlMs=900000,...googleOptions}=options;
  if(config?.origin!==ORIGIN||!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>900000)
    throw Error('BOXPHONE_AUTH_CONFIG_DENIED');
  const google=makeBoxPhoneGoogleOAuth(config,googleOptions);
  let active=null;
  function session(req){
    if(!hostOk(req)||!active)return null;
    if(clock()>=active.expiresAt){active=null;return null;}
    if(!equal(readCookie(req),active.id))return null;
    return {...active};
  }
  return {
    login(req,res){if(!hostOk(req)||req.method!=='GET')return deny(res,403);return google.login(req,res);},
    async credential(req,res){
      if(req?.method!=='POST'||!sameOrigin(req))return deny(res,403);
      return google.credential(req,res,r=>{
        const now=clock();
        if(!Number.isSafeInteger(now))throw Error('CLOCK_INVALID');
        active={id:token(),csrf:token(),verifiedOwner:true,audience:ORIGIN,expiresAt:now+ttlMs};
        r.setHeader('Set-Cookie',cookie(active.id,Math.floor(ttlMs/1000)));
      });
    },
    session(req){
      const s=session(req);
      if(!s||!['GET','HEAD'].includes(req.method)||
         (req.headers.origin!==undefined&&req.headers.origin!==ORIGIN)||
         ['cross-site','same-site'].includes(req.headers['sec-fetch-site']))return null;
      return s;
    },
    authorizeMutation(req){
      const s=session(req);
      if(!s||req.method!=='POST'||!sameOrigin(req)||!equal(req.headers['x-boxphone-csrf'],s.csrf))return null;
      return s;
    },
    logout(req,res){
      if(!this.authorizeMutation(req))return deny(res,403);
      active=null;
      res.setHeader('Set-Cookie',cookie('',0));
      res.writeHead(204,{'Cache-Control':'no-store'});res.end();
    }
  };
}
