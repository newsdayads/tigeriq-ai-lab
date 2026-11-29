import http from 'node:http';
import {createBoxPhoneOwnerAuth} from './owner-auth.mjs';
import {createInputController} from './input-controller.mjs';
import {validateWindowScope} from './window-scope.mjs';
import {FRAME_MAX_AGE_MS} from './request-preflight.mjs';
import {page,style,script} from './web-ui.mjs';

const HOST='boxphone.tigeriq.io.vn';
const ORIGIN='https://'+HOST;
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
const safeHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'};
function json(res,code,value){
  res.writeHead(code,{...safeHeaders,'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
async function readJson(req){
  if(!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type']||''))throw Error('CONTENT_TYPE');
  let size=0;const chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>4096)throw Error('BODY_LIMIT');chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// No default native transport: the composition root must supply a trusted,
// locally approved adapter. Never accept a native address or device from HTTP.
// Native capture/observe/tap must enforce its own UI-thread scope and expiry.
// This initial service deliberately exposes only single-device tap.
export function createBoxPhoneServer({config,authOptions,adapter,approvedDeviceId,clock=Date.now,monotonic=()=>performance.now()}){
  if(!adapter||!['capture','observe','tap'].every(k=>typeof adapter[k]==='function')||
     typeof approvedDeviceId!=='string'||!approvedDeviceId)throw Error('NATIVE_ADAPTER_REQUIRED');
  const auth=createBoxPhoneOwnerAuth(config,{...authOptions,clock});
  let busy=false, stopped=false, nativeFault=false, state=null;
  // Global budget survives login/logout. Only admitted capture attempts count,
  // including native failures; wall-clock adjustments cannot reset the budget.
  let captures=[],lastCaptureTick=-Infinity;
  function admitCapture(){
    const tick=monotonic();
    if(!Number.isFinite(tick)||tick<lastCaptureTick)return false;
    lastCaptureTick=tick;
    captures=captures.filter(t=>tick-t<1000);
    if(captures.length>=5)return false;
    captures.push(tick);return true;
  }
  function reset(){state?.controller.close();state=null;}
  function current(s){
    if(state?.id!==s.id){
      reset();
      const entry={id:s.id,frame:null,context:null,controller:null};
      entry.controller=createInputController({sessionId:s.id,clock,
        readContext:()=>entry.context,
        applyNative:async intent=>{
          // Adapter returns queued/rejected/unknown, never Android success.
          let result;
          try{result=await adapter.tap(intent);}catch{nativeFault=true;throw Error('UNKNOWN_NATIVE_OUTCOME');}
          if(!result||result.frameId!==intent.frameId||result.sequence!==intent.sequence||
             !['queued','rejected'].includes(result.outcome)){nativeFault=true;throw Error('UNKNOWN_NATIVE_OUTCOME');}
          return {frameId:result.frameId,sequence:result.sequence,outcome:result.outcome==='queued'?'applied':'rejected'};
        }});
      state=entry;
    }
    return state;
  }
  function exactDevice(ids){return Array.isArray(ids)&&ids.length===1&&ids[0]===approvedDeviceId;}
  function validFrame(f,now){
    return f&&typeof f.id==='string'&&/^[a-f0-9]{32}$/.test(f.id)&&
      exactDevice(f.deviceIds)&&Number.isSafeInteger(f.capturedAt)&&f.capturedAt<=now&&now-f.capturedAt<FRAME_MAX_AGE_MS&&
      f.window?.frameId===f.id&&Number.isSafeInteger(f.window.width)&&f.window.width>0&&f.window.width<=4096&&
      Number.isSafeInteger(f.window.height)&&f.window.height>0&&f.window.height<=2160&&
      validateWindowScope(f.window,f.window,{x:0,y:0}).ok&&
      Buffer.isBuffer(f.png)&&f.png.length>=24&&f.png.length<=8*1024*1024&&f.png.subarray(0,8).equals(PNG)&&
      f.png.readUInt32BE(16)===f.window.width&&f.png.readUInt32BE(20)===f.window.height;
  }
  async function handle(req,res){
    if(stopped)return json(res,503,{error:'STOPPED'});
    if(req.headers.host!==HOST)return json(res,403,{error:'HOST_DENIED'});
    const path=req.url;
    if(path==='/__auth/google'&&req.method==='GET')return auth.login(req,res);
    // Serialize credential replacement, logout, capture and input across sessions.
    // No queued requests; reject when a native operation is outstanding.
    if(busy)return json(res,409,{error:'BUSY'});
    busy=true;
    try{
      if(path==='/__auth/google/credential'&&req.method==='POST'){
        await auth.credential(req,res);
        if(res.statusCode===200)reset();
        return;
      }
      if(['/', '/boxphone.css','/boxphone.js'].includes(path)&&req.method==='GET'){
        if(!auth.session(req)){
          if(path==='/'){res.writeHead(303,{...safeHeaders,Location:'/__auth/google'});return res.end();}
          return json(res,401,{error:'LOGIN_REQUIRED'});
        }
        const assets={'/':[page,'text/html; charset=utf-8'],'/boxphone.css':[style,'text/css; charset=utf-8'],'/boxphone.js':[script,'text/javascript; charset=utf-8']};
        const [body,type]=assets[path];
        res.writeHead(200,{...safeHeaders,'Content-Type':type,'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});
        return res.end(body);
      }
      if(path==='/api/session'&&req.method==='GET'){
        const s=auth.session(req);
        return s?json(res,200,{csrf:s.csrf,expiresAt:s.expiresAt}):json(res,401,{error:'LOGIN_REQUIRED'});
      }
      if(!['/api/frame','/api/tap','/__logout'].includes(path))return json(res,404,{error:'NOT_FOUND'});
      const s=auth.authorizeMutation(req);
      if(!s)return json(res,403,{error:'AUTH_DENIED'});
      if(path==='/__logout'){reset();return auth.logout(req,res);}
      if(nativeFault)return json(res,503,{error:'NATIVE_FAULT'});
      const e=current(s);
      const body=await readJson(req);
      if(!body||typeof body!=='object'||Array.isArray(body))return json(res,400,{error:'INVALID_REQUEST'});
      if(!auth.authorizeMutation(req))return json(res,403,{error:'AUTH_DENIED'});
      if(path==='/api/frame'){
        if(Object.keys(body).length)return json(res,400,{error:'INVALID_REQUEST'});
        e.frame=null;
        if(!admitCapture()){
          res.writeHead(429,{...safeHeaders,'Content-Type':'application/json; charset=utf-8','Retry-After':'1'});
          return res.end(JSON.stringify({error:'CAPTURE_RATE_LIMIT'}));
        }
        const f=await adapter.capture({sessionId:s.id,deviceId:approvedDeviceId,expiresAt:s.expiresAt});
        if(stopped||!auth.authorizeMutation(req)||!validFrame(f,clock()))return json(res,503,{error:'FRAME_UNAVAILABLE'});
        // Retain metadata only, not screen bytes; copy trusted window data.
        e.frame={id:f.id,sessionId:s.id,capturedAt:f.capturedAt,deviceIds:[...f.deviceIds],window:{...f.window}};
        res.writeHead(200,{...safeHeaders,'Content-Type':'image/png','Content-Length':f.png.length,'X-BoxPhone-Frame':f.id,'X-BoxPhone-Sequence':String(e.controller.nextSequence())});
        return res.end(f.png);
      }
      if(Object.keys(body).some(k=>!['frameId','sequence','point'].includes(k))||
        !body.point||Object.keys(body.point).some(k=>!['x','y'].includes(k)))return json(res,400,{error:'INVALID_REQUEST'});
      const frame=e.frame;
      if(!frame||body.frameId!==frame.id)return json(res,409,{error:'STALE_FRAME'});
      // A matching frame is single-use even if observation rejects or throws.
      e.frame=null;
      if(clock()<frame.capturedAt||clock()-frame.capturedAt>=FRAME_MAX_AGE_MS)return json(res,409,{error:'STALE_FRAME'});
      const observed=await adapter.observe({sessionId:s.id,frameId:frame.id,deviceId:approvedDeviceId});
      const verified=auth.authorizeMutation(req);
      if(stopped||!verified||!observed||!exactDevice(observed.deviceIds))return json(res,403,{error:'SCOPE_DENIED'});
      e.context={session:verified,activeSessionId:verified.id,origin:ORIGIN,sameOrigin:true,csrfVerified:true,
        frame,expectedWindow:frame.window,observedWindow:observed.window,allowedDeviceIds:[approvedDeviceId],
        currentDeviceIds:observed.deviceIds};
      const result=await e.controller.submit({frameId:body.frameId,sequence:body.sequence,point:body.point,action:'tap'});
      e.context=null;
      if(!result.ok)return json(res,409,{error:result.reason});
      return json(res,200,{queued:true,sequence:result.sequence,deviceVerified:false});
    }catch{
      // No error objects, payloads, credentials or screen data in logs.
      if(!res.headersSent)return json(res,400,{error:'REQUEST_REJECTED'});
      res.destroy();
    }finally{busy=false;}
  }
  const server=http.createServer((req,res)=>void handle(req,res));
  server.requestTimeout=5000;server.headersTimeout=5000;server.keepAliveTimeout=1000;
  // Only a loopback listener; no router registration or public route.
  return {async listen(port=0){
    if(stopped)throw Error('STOPPED');
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve();});});
    return server.address();
  },async close(){stopped=true;reset();if(server.listening)await new Promise(resolve=>server.close(resolve));}};
}
