// BoxPhone preview: window-only, read-only. No input, shell API or desktop capture.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const HOST='boxphone.tigeriq.io.vn';
const CAPTURE=String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class BoxPhoneWindow {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left,Top,Right,Bottom; }
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint f);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
}
'@
[void][BoxPhoneWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
$p=@(Get-Process -Name ControlPhone -ErrorAction SilentlyContinue)
if($p.Count -ne 1){throw 'WINDOW_NOT_UNIQUE'}
$p=$p[0]
$expected='D:\TigerIQ\Tools\ControlPhone\v2.2.5\app\ControlPhone-v2.2.5-win64\ControlPhone.exe'
$session=(Get-Process -Id $PID).SessionId
$hw=$p.MainWindowHandle
if($p.Path -ne $expected -or $p.SessionId -ne $session -or !$hw -or [BoxPhoneWindow]::IsIconic($hw) -or ![BoxPhoneWindow]::IsWindowVisible($hw)){throw 'WINDOW_NOT_AVAILABLE'}
[uint32]$wid=0
[void][BoxPhoneWindow]::GetWindowThreadProcessId($hw,[ref]$wid)
if($wid -ne $p.Id){throw 'WINDOW_OWNER_MISMATCH'}
$r=New-Object BoxPhoneWindow+RECT
if(![BoxPhoneWindow]::GetClientRect($hw,[ref]$r)){throw 'NO_CLIENT_RECT'}
$w=$r.Right-$r.Left;$h=$r.Bottom-$r.Top
if($w -lt 100 -or $h -lt 100 -or $w -gt 7680 -or $h -gt 4320){throw 'WINDOW_SIZE'}
$b=New-Object Drawing.Bitmap($w,$h)
try{
$g=[Drawing.Graphics]::FromImage($b)
try{$dc=$g.GetHdc();try{$ok=[BoxPhoneWindow]::PrintWindow($hw,$dc,3)}finally{$g.ReleaseHdc($dc)}}finally{$g.Dispose()}
if(!$ok){throw 'CAPTURE_FAILED'}
[void][BoxPhoneWindow]::GetWindowThreadProcessId($hw,[ref]$wid)
$p.Refresh()
if($p.HasExited -or $p.MainWindowHandle -ne $hw -or $wid -ne $p.Id -or [BoxPhoneWindow]::IsIconic($hw) -or ![BoxPhoneWindow]::IsWindowVisible($hw)){throw 'WINDOW_CHANGED'}
$w2=[Math]::Min(1920,$w);$h2=[int]($w2*$h/$w)
$o=New-Object Drawing.Bitmap($w2,$h2)
try{$gg=[Drawing.Graphics]::FromImage($o);try{$gg.DrawImage($b,0,0,$w2,$h2)}finally{$gg.Dispose()};$m=New-Object IO.MemoryStream;try{$enc=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object MimeType -eq 'image/jpeg';$pr=New-Object Drawing.Imaging.EncoderParameters(1);$pr.Param[0]=New-Object Drawing.Imaging.EncoderParameter([Drawing.Imaging.Encoder]::Quality,[long]70);$o.Save($m,$enc,$pr);[Convert]::ToBase64String($m.ToArray())}finally{$m.Dispose()}}finally{$o.Dispose()}
}finally{$b.Dispose()}
`;
const run=promisify(execFile);
export async function captureWindow(){
 const cmd=Buffer.from(CAPTURE,'utf16le').toString('base64');
 const {stdout}=await run('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',cmd],{timeout:10000,maxBuffer:6*1024*1024,windowsHide:true});
 const frame=Buffer.from(stdout.trim(),'base64');
 if(frame.length<1000||frame[0]!==255||frame[1]!==216||frame.at(-2)!==255||frame.at(-1)!==217)throw Error('INVALID_FRAME');
 return frame;
}

const UIA=String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$p=@(Get-Process ControlPhone -ErrorAction SilentlyContinue)
if($p.Count -ne 1){throw 'WINDOW_NOT_UNIQUE'}
$p=$p[0]
if($p.Path -ne 'D:\TigerIQ\Tools\ControlPhone\v2.2.5\app\ControlPhone-v2.2.5-win64\ControlPhone.exe' -or $p.SessionId -ne (Get-Process -Id $PID).SessionId -or !$p.MainWindowHandle -or !$p.Responding){throw 'WINDOW_NOT_AVAILABLE'}
$root=[Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
$map=@{fit='BtnFit';sidebar='BtnSidebar';hideOffline='BtnHideOff';theme='BtnTheme';sync='BtnSync'}
$id=$map[$env:BOXPHONE_UI_ACTION]
if(!$id){throw 'ACTION_DENIED'}
$cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty,$id)
$items=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)
if($items.Count -ne 1){throw 'TARGET_NOT_UNIQUE'}
$el=$items[0];$c=$el.Current
if($c.ProcessId -ne $p.Id -or $c.IsOffscreen -or !$c.IsEnabled -or $c.ControlType -ne [Windows.Automation.ControlType]::Button){throw 'TARGET_DENIED'}
$rect=$c.BoundingRectangle;$win=$root.Current.BoundingRectangle
if($rect.Width -le 0 -or $rect.Height -le 0 -or !$win.Contains($rect)){throw 'OUT_OF_WINDOW'}
$p.Refresh()
if($p.MainWindowHandle.ToInt64() -ne $root.Current.NativeWindowHandle -or $p.HasExited){throw 'WINDOW_CHANGED'}
$pat=$el.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
$pat.Invoke()
'OK'
`;
const UI_ACTIONS=new Set(['fit','sidebar','hideOffline','theme','sync']);
export async function invokeControl(action){
 if(!UI_ACTIONS.has(action))throw Error('ACTION_DENIED');
 const cmd=Buffer.from(UIA,'utf16le').toString('base64');
 const {stdout}=await run('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',cmd],{env:{...process.env,BOXPHONE_UI_ACTION:action},timeout:8000,maxBuffer:16384,windowsHide:true});
 if(stdout.trim()!=='OK')throw Error('ACTION_FAILED');
}

const html='<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TigerIQ BoxPhone</title><style>*{box-sizing:border-box}body{margin:0;background:#0b101a;color:#e7edf5;font:15px system-ui}header{padding:14px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #334155}main{padding:8px}img{width:100%;height:auto;display:block;background:#131c29}p{color:#94a3b8;font-size:13px}button{padding:9px 13px;background:#1d4ed8;color:white;border:0;border-radius:8px}#status{font-size:12px;color:#a9c4ff}</style><header><strong>TigerIQ BoxPhone</strong><span id="status">Đang kết nối</span></header><main><img id="view" alt="Cửa sổ ControlPhone"><p>Điều khiển App giới hạn · Chưa hỗ trợ chạm/vuốt điện thoại.</p><div id="controls"><button data-act="fit">Vừa màn hình</button> <button data-act="sidebar">Thanh bên</button> <button data-act="hideOffline">Ẩn máy offline</button> <button data-act="sync">Đồng bộ</button> <button data-act="theme">Sáng/tối</button></div><p id="actionStatus" role="status"></p><button id="pause">Tạm dừng</button></main><script src="/viewer.js"></script></html>';
const js='const v=document.getElementById("view"),s=document.getElementById("status"),b=document.getElementById("pause");let paused=false,url=null;function clear(){v.removeAttribute("src");if(url)URL.revokeObjectURL(url);url=null}b.onclick=()=>{paused=!paused;b.textContent=paused?"Tiếp tục":"Tạm dừng";if(paused){clear();s.textContent="Tạm dừng"}};async function tick(){try{if(!paused&&!document.hidden){const r=await fetch("/frame",{cache:"no-store",signal:AbortSignal.timeout(13000)});if(!r.ok)throw Error();const blob=await r.blob();if(paused||document.hidden)return;const next=URL.createObjectURL(blob);if(url)URL.revokeObjectURL(url);url=next;v.src=url;s.textContent="Đã cập nhật "+new Date().toLocaleTimeString("vi-VN")}else if(document.hidden)clear()}catch{clear();s.textContent="Không có khung mới"}finally{setTimeout(tick,2000)}}document.addEventListener("visibilitychange",()=>{if(document.hidden)clear()});tick();document.querySelectorAll("[data-act]").forEach(btn=>btn.onclick=async()=>{const out=document.getElementById("actionStatus");btn.disabled=true;try{const t=await fetch("/control-token",{cache:"no-store"});if(!t.ok)throw Error();const {token}=await t.json();const r=await fetch("/control",{method:"POST",headers:{"Content-Type":"application/json","X-BoxPhone-Token":token},body:JSON.stringify({action:btn.dataset.act})});out.textContent=r.ok?"Đã gửi thao tác App":"Thao tác bị từ chối hoặc App không sẵn sàng"}catch{out.textContent="Không kết nối được"}finally{btn.disabled=false}});';
export function makeServer({passwordHash,expires,admin=null,capture=captureWindow,invoke=invokeControl}){
 if(!/^[a-f0-9]{64}$/.test(passwordHash)||!Number.isSafeInteger(expires))throw Error('AUTH_CONFIG');
 const expected=Buffer.from(passwordHash,'hex');
 if(admin!==null&&(!/^[a-f0-9]{32}$/.test(admin.salt)||!/^[a-f0-9]{64}$/.test(admin.hash)))throw Error('ADMIN_AUTH_CONFIG');
 let active=null,last=0,globalFails=0,globalWindow=0;
 const failures=new Map(),verified=new Map();
 const min=60000;
 const sessions=new Map(),challenges=new Map(),controlTokens=new Map();
 let controller=null,controllerUntil=0,controlBusy=false,lastControl=0;
 const SESSION='__Host-boxphone-session',CHALLENGE='__Host-boxphone-login';
 const cookie=(req,name)=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
 const key=()=>crypto.randomBytes(32).toString('base64url');
 function prune(map,now){for(const [k,v] of map)if(v<=now)map.delete(k)}
 function loginPage(token,error=''){
   return '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>BoxPhone · Đăng nhập</title><style>*{box-sizing:border-box}body{margin:0;background:#0b101a;color:#e7edf5;font:16px system-ui;min-height:100dvh;display:grid;place-items:center;padding:22px}main{width:min(100%,380px);background:#131c29;border:1px solid #334155;padding:28px;border-radius:18px}h1{font-size:24px}p{color:#94a3b8}label{display:block;margin-top:16px}input,button{display:block;width:100%;padding:14px;border-radius:9px;font:inherit;margin-top:7px}input{background:#0b101a;border:1px solid #475569;color:white}button{border:0;background:#2563eb;color:white;margin-top:22px;font-weight:bold}.err{color:#fca5a5}</style><main><h1>TigerIQ BoxPhone</h1><p>Đăng nhập để xem trực tiếp</p><p style="font-size:12px">BoxPhone · Login v4</p><form method="POST" action="/login"><input type="hidden" name="csrf" value="'+token+'"><label>Tài khoản<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="64" value="Admin"></label><label>Mật khẩu<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label><button>Đăng nhập</button></form><p class="err">'+error+'</p></main></html>';
 }
 function issueLogin(res,send,status=200,error=''){
   prune(challenges,Date.now());if(challenges.size>=1024)return send(429,'Try again later');
   const token=key();challenges.set(token,Date.now()+300000);
   res.setHeader('Set-Cookie',CHALLENGE+'='+token+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=300');
   send(status,loginPage(token,error),'text/html; charset=utf-8');
 }
 function authenticate(req){
   const now=Date.now(),header=req.headers.authorization||'';
   if(!header.startsWith('Basic ')||header.length>512)return 401;
   const ip=String(req.headers['cf-connecting-ip']||req.socket.remoteAddress||'unknown').slice(0,80);
   if(now-globalWindow>=min){globalWindow=now;globalFails=0}
   for(const [k,v] of failures)if(v.until<=now)failures.delete(k);
   for(const [k,v] of verified)if(v<=now)verified.delete(k);
   const cacheKey=crypto.createHash('sha256').update(header).digest('hex');
   if(verified.has(cacheKey))return 200;
   const attempt=failures.get(ip);
   if((attempt&&attempt.count>=6)||globalFails>=30)return 429;
   let good=false,allowedUntil=now;
   try{
     const raw=Buffer.from(header.slice(6),'base64').toString('utf8'),sep=raw.indexOf(':');
     const user=raw.slice(0,sep),pass=raw.slice(sep+1);
     if(sep>0&&user==='owner'&&now<expires){
       good=crypto.timingSafeEqual(crypto.createHash('sha256').update(pass).digest(),expected);
       allowedUntil=expires;
     }else if(sep>0&&user==='Admin'&&admin){
       good=crypto.timingSafeEqual(crypto.pbkdf2Sync(pass,Buffer.from(admin.salt,'hex'),310000,32,'sha256'),Buffer.from(admin.hash,'hex'));
       allowedUntil=now+min;
     }
   }catch{}
   if(good){failures.delete(ip);if(verified.size<64)verified.set(cacheKey,Math.min(now+min,allowedUntil));return 200}
   globalFails++;if(!attempt&&failures.size>=2048)return 429;
   const entry=attempt||{count:0,until:now+15*min};entry.count++;failures.set(ip,entry);
   return entry.count>=6?429:401;
 }
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','same-origin');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const send=(code,data,type='text/plain; charset=utf-8')=>{res.writeHead(code,{'Content-Type':type});res.end(data)};
  // Ignore tracking query strings only; retain the exact allowlisted path.
  const requestTarget=String(req.url||'');
  if(!requestTarget.startsWith('/')||requestTarget.startsWith('//')||requestTarget.length>2048)return send(400,'Invalid URL');
  const pathname=requestTarget.split('?')[0];
  if(req.method==='GET'&&pathname==='/healthz')return send(200,'ok');
  if(req.headers['x-forwarded-host']!==HOST||req.headers['x-forwarded-proto']!=='https')return send(421,'Wrong host');
  const now=Date.now();prune(sessions,now);
  if(req.method==='POST'&&pathname==='/login'){
    const origin=req.headers.origin,site=req.headers['sec-fetch-site'];
    // WebKit can serialize the form Origin as "null". Do not trust it:
    // require the one-time same-host CSRF cookie and token below, and reject
    // cross-site fetch metadata and every explicit foreign origin.
    if(site==='cross-site'||(origin&&origin!=='null'&&origin!=='https://'+HOST))return send(403,'Origin denied');
    if(origin==='null'&&site&&site!=='same-origin'&&site!=='same-site'&&site!=='none')return send(403,'Origin denied');
    if(!String(req.headers['content-type']||'').startsWith('application/x-www-form-urlencoded'))return send(415,'Unsupported');
    let body='';try{for await(const chunk of req){body+=chunk.toString('utf8');if(Buffer.byteLength(body)>4096)return send(413,'Too large')}}catch{return send(400,'Invalid request')}
    const fields=new URLSearchParams(body),token=fields.get('csrf'),challenge=cookie(req,CHALLENGE);
    prune(challenges,Date.now());if(!token||token!==challenge||!challenges.has(token))return issueLogin(res,send,403,'Phiên đăng nhập hết hạn. Vui lòng thử lại.');
    challenges.delete(token);
    const user=fields.get('username')||'',pass=fields.get('password')||'';
    if(user.length>64||pass.length>256||user.includes(':'))return issueLogin(res,send,400,'Thông tin không hợp lệ.');
    const auth=authenticate({headers:{...req.headers,authorization:'Basic '+Buffer.from(user+':'+pass).toString('base64')},socket:req.socket});
    if(auth!==200)return issueLogin(res,send,auth,auth===429?'Tạm khóa do thử quá nhiều. Vui lòng thử lại sau.':'Tài khoản hoặc mật khẩu không đúng.');
    if(sessions.size>=128)return send(429,'Try again later');
    const id=key(),end=Math.min(Date.now()+8*3600000,user==='owner'?expires:Infinity);
    if(end<=Date.now())return issueLogin(res,send,401,'Tài khoản đã hết hạn.');
    sessions.set(id,end);
    res.setHeader('Set-Cookie',[SESSION+'='+id+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+Math.floor((end-Date.now())/1000),CHALLENGE+'=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0']);
    res.writeHead(303,{Location:'/'});return res.end();
  }
  // Only fixed WPF controls are available. No coordinates, global keyboard, shell or ADB input.
  const sid=cookie(req,SESSION);
  if(req.method==='POST'&&pathname==='/control'){
    if(!sessions.has(sid))return send(401,'Login required');
    if(req.headers.origin!=='https://'+HOST||req.headers['sec-fetch-site']==='cross-site')return send(403,'Origin denied');
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(415,'Unsupported');
    const t=controlTokens.get(sid);controlTokens.delete(sid);
    if(!t||t.expires<Date.now()||req.headers['x-boxphone-token']!==t.token)return send(403,'Control token denied');
    let body='';try{for await(const chunk of req){body+=chunk.toString('utf8');if(Buffer.byteLength(body)>256)return send(413,'Too large')}}catch{return send(400,'Invalid request')}
    let value;try{value=JSON.parse(body)}catch{return send(400,'Invalid request')}
    if(!value||Object.keys(value).length!==1||!UI_ACTIONS.has(value.action))return send(400,'Action denied');
    if(!sessions.has(sid)||sessions.get(sid)<=Date.now())return send(401,'Login required');
    if(controlBusy||Date.now()-lastControl<1000||(controller&&controller!==sid&&controllerUntil>Date.now()))return send(429,'Controller busy');
    controller=sid;controllerUntil=Date.now()+30000;lastControl=Date.now();controlBusy=true;
    try{await invoke(value.action);return send(200,'OK')}catch{return send(503,'ControlPhone unavailable')}finally{controlBusy=false}
  }
  if(req.method!=='GET')return send(405,'Read only');
  if(pathname==='/login'||(pathname==='/'&&req.headers['sec-fetch-site']==='cross-site'))return issueLogin(res,send);
  if(req.headers['sec-fetch-site']==='cross-site')return send(403,'Origin denied');
  if(!sessions.has(cookie(req,SESSION))){
    if(pathname==='/')return issueLogin(res,send);
    return send(401,'Owner authentication required');
  }
  if(pathname==='/')return send(200,html,'text/html; charset=utf-8');
  if(pathname==='/control-token'){
    for(const [k,v] of controlTokens)if(v.expires<Date.now()||!sessions.has(k))controlTokens.delete(k);
    const token=key();controlTokens.set(sid,{token,expires:Date.now()+15000});return send(200,JSON.stringify({token}),'application/json');
  }
  if(pathname==='/viewer.js')return send(200,js,'text/javascript; charset=utf-8');
  if(pathname!=='/frame')return send(404,'Not found');
  if(active||Date.now()-last<1000)return send(429,'Busy');
  last=Date.now();active=Promise.resolve().then(capture);
  try{const f=await active;send(200,f,'image/jpeg')}catch{send(503,'ControlPhone window unavailable')}finally{active=null}
 });
 server.on('upgrade',(_req,socket)=>socket.destroy());
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=40;
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const port=Number(process.argv[3]||8932);
 makeServer(config).listen(port,'127.0.0.1',()=>console.log('BOXPHONE_VIEW_READY'));
}
