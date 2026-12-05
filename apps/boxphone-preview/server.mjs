// BoxPhone window-only viewer: click mapped existing App buttons, no desktop input.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const HOST='boxphone.tigeriq.io.vn';
const GEOMETRY=String.raw`
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class BoxPhoneGeometry {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left,Top,Right,Bottom; }
 [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X,Y; }
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h,ref POINT p);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
}
'@
[void][BoxPhoneGeometry]::SetThreadDpiAwarenessContext([IntPtr](-4))
function Get-Snapshot {
 $p=@(Get-Process ControlPhone -ErrorAction SilentlyContinue)
 if($p.Count -ne 1){throw 'WINDOW_NOT_UNIQUE'}
 $p=$p[0];$hw=$p.MainWindowHandle
 if($p.Path -ne 'D:\TigerIQ\Tools\ControlPhone\v2.2.5\app\ControlPhone-v2.2.5-win64\ControlPhone.exe' -or $p.SessionId -ne (Get-Process -Id $PID).SessionId -or !$hw -or !$p.Responding -or [BoxPhoneGeometry]::IsIconic($hw) -or ![BoxPhoneGeometry]::IsWindowVisible($hw)){throw 'WINDOW_NOT_AVAILABLE'}
 [uint32]$pidCheck=0;[void][BoxPhoneGeometry]::GetWindowThreadProcessId($hw,[ref]$pidCheck)
 if($pidCheck -ne $p.Id){throw 'WINDOW_OWNER'}
 $r=New-Object BoxPhoneGeometry+RECT;$origin=New-Object BoxPhoneGeometry+POINT
 if(![BoxPhoneGeometry]::GetClientRect($hw,[ref]$r) -or ![BoxPhoneGeometry]::ClientToScreen($hw,[ref]$origin)){throw 'WINDOW_GEOMETRY'}
 $w=$r.Right-$r.Left;$h=$r.Bottom-$r.Top
 if($w -lt 100 -or $h -lt 100 -or $w -gt 7680 -or $h -gt 4320){throw 'WINDOW_SIZE'}
 $root=[Windows.Automation.AutomationElement]::FromHandle($hw)
 $buttons=@()
 foreach($id in @('BtnFit','BtnSidebar','BtnHideOff','BtnTheme','BtnSync')){
  $cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty,$id)
  $items=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)
  if($items.Count -ne 1){continue};$el=$items[0];$c=$el.Current
  if($c.ProcessId -ne $p.Id -or $c.IsOffscreen -or !$c.IsEnabled -or $c.ControlType -ne [Windows.Automation.ControlType]::Button){continue}
  $q=$c.BoundingRectangle;$x=$q.X-$origin.X;$y=$q.Y-$origin.Y
  if($q.Width -le 0 -or $q.Height -le 0 -or $x -lt 0 -or $y -lt 0 -or $x+$q.Width -gt $w -or $y+$q.Height -gt $h){continue}
  $pattern=$null;if(!$el.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){continue}
  $buttons+=@([ordered]@{id=$id;x=[double]$x;y=[double]$y;w=[double]$q.Width;h=[double]$q.Height})
 }
 [ordered]@{pid=$p.Id;hwnd=$hw.ToInt64().ToString();w=$w;h=$h;buttons=$buttons}
}
`;

const CAPTURE=String.raw`$ErrorActionPreference='Stop'
${GEOMETRY}
$before=Get-Snapshot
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
try{$gg=[Drawing.Graphics]::FromImage($o);try{$gg.DrawImage($b,0,0,$w2,$h2)}finally{$gg.Dispose()};$m=New-Object IO.MemoryStream;try{$enc=[Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object MimeType -eq 'image/jpeg';$pr=New-Object Drawing.Imaging.EncoderParameters(1);$pr.Param[0]=New-Object Drawing.Imaging.EncoderParameter([Drawing.Imaging.Encoder]::Quality,[long]70);$o.Save($m,$enc,$pr);$encoded=[Convert]::ToBase64String($m.ToArray());$after=Get-Snapshot;if(($before|ConvertTo-Json -Depth 6 -Compress) -ne ($after|ConvertTo-Json -Depth 6 -Compress)){throw 'LAYOUT_CHANGED'};[ordered]@{image=$encoded;geometry=$after}|ConvertTo-Json -Depth 7 -Compress}finally{$m.Dispose()}}finally{$o.Dispose()}
}finally{$b.Dispose()}
`;
const run=promisify(execFile);
export async function captureWindow(){
 const cmd=Buffer.from(CAPTURE,'utf16le').toString('base64');
 const {stdout}=await run('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',cmd],{timeout:10000,maxBuffer:6*1024*1024,windowsHide:true});
 const payload=JSON.parse(stdout);const frame=Buffer.from(payload.image,'base64');
 if(frame.length<1000||frame[0]!==255||frame[1]!==216||frame.at(-2)!==255||frame.at(-1)!==217)throw Error('INVALID_FRAME');
 return {image:frame,geometry:payload.geometry};
}

const UIA=String.raw`$ErrorActionPreference='Stop'
${GEOMETRY}
$expected=$env:BOXPHONE_UI_GEOMETRY|ConvertFrom-Json
$current=Get-Snapshot
if($current.pid -ne $expected.pid -or $current.hwnd -ne $expected.hwnd -or $current.w -ne $expected.w -or $current.h -ne $expected.h){throw 'STALE_WINDOW'}
$target=@($current.buttons|Where-Object {$_.id -eq $expected.button.id})
if($target.Count -ne 1){throw 'TARGET_DENIED'}
$t=$target[0];$e=$expected.button
if($t.x -ne $e.x -or $t.y -ne $e.y -or $t.w -ne $e.w -or $t.h -ne $e.h){throw 'STALE_LAYOUT'}
$p=Get-Process -Id $current.pid
if($p.MainWindowHandle.ToInt64().ToString() -ne $current.hwnd){throw 'WINDOW_CHANGED'}
$root=[Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
$cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty,$t.id)
$items=$root.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)
if($items.Count -ne 1){throw 'TARGET_NOT_UNIQUE'}
$el=$items[0];$c=$el.Current
if($c.ProcessId -ne $p.Id -or $c.IsOffscreen -or !$c.IsEnabled -or $c.ControlType -ne [Windows.Automation.ControlType]::Button){throw 'TARGET_DENIED'}
$pat=$el.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
$pat.Invoke()
'OK'
`;
const UI_IDS=new Set(['BtnFit','BtnSidebar','BtnHideOff','BtnTheme','BtnSync']);
export function hitButton(geometry,x,y){
 if(!geometry||!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>=1||y<0||y>=1)return null;
 const hits=geometry.buttons.filter(b=>UI_IDS.has(b.id)&&x*geometry.w>=b.x&&x*geometry.w<b.x+b.w&&y*geometry.h>=b.y&&y*geometry.h<b.y+b.h);
 return hits.length===1?hits[0]:null;
}
export async function invokeControl(geometry,button){
 if(!UI_IDS.has(button?.id))throw Error('ACTION_DENIED');
 const cmd=Buffer.from(UIA,'utf16le').toString('base64');
 const {stdout}=await run('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',cmd],{env:{...process.env,BOXPHONE_UI_GEOMETRY:JSON.stringify({pid:geometry.pid,hwnd:geometry.hwnd,w:geometry.w,h:geometry.h,button})},timeout:8000,maxBuffer:16384,windowsHide:true});
 if(stdout.trim()!=='OK')throw Error('ACTION_FAILED');
}

const html='<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>TigerIQ BoxPhone</title><style>*{box-sizing:border-box}body{margin:0;background:#0b101a;color:#e7edf5;font:15px system-ui}header{padding:10px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #334155}main{padding:4px}img{width:100%;height:auto;display:block;cursor:pointer;user-select:none;-webkit-user-drag:none;background:#131c29}#status{font-size:12px;color:#a9c4ff}</style><header><strong>TigerIQ BoxPhone</strong><span id="status" role="status">Đang kết nối</span></header><main><img id="view" alt="Cửa sổ ControlPhone"></main><script src="/viewer.js"></script></html>';
const js='const v=document.getElementById("view"),s=document.getElementById("status");let url=null,frame=null,busy=false;function clear(){frame=null;v.removeAttribute("src");if(url)URL.revokeObjectURL(url);url=null}async function refresh(){if(busy||document.hidden)return;busy=true;try{const r=await fetch("/frame",{cache:"no-store",signal:AbortSignal.timeout(13000)});if(!r.ok)throw Error();const id=r.headers.get("x-boxphone-frame"),blob=await r.blob();if(document.hidden)return;const next=URL.createObjectURL(blob);await new Promise((resolve,reject)=>{v.onload=resolve;v.onerror=reject;v.src=next});if(url)URL.revokeObjectURL(url);url=next;frame=id;s.textContent="Trực tiếp "+new Date().toLocaleTimeString("vi-VN")}catch{clear();s.textContent="Không có khung mới"}finally{busy=false}}async function tick(){await refresh();setTimeout(tick,2000)}document.addEventListener("visibilitychange",()=>{if(document.hidden)clear()});v.addEventListener("click",async e=>{if(busy||!frame||document.hidden)return;const q=v.getBoundingClientRect(),x=(e.clientX-q.left)/q.width,y=(e.clientY-q.top)/q.height;if(x<0||x>=1||y<0||y>=1)return;busy=true;const id=frame;frame=null;try{const r=await fetch("/control",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({frameId:id,x,y})});s.textContent=r.ok?"Đã bấm":r.status===422?"Nút này chưa hỗ trợ":"Khung thay đổi, thử lại"}catch{s.textContent="Không kết nối được"}finally{busy=false;await refresh()}});tick();';
export function makeServer({passwordHash,expires,admin=null,capture=captureWindow,invoke=invokeControl,sessionStore=null}){
 if(!/^[a-f0-9]{64}$/.test(passwordHash)||!Number.isSafeInteger(expires))throw Error('AUTH_CONFIG');
 const expected=Buffer.from(passwordHash,'hex');
 if(admin!==null&&(!/^[a-f0-9]{32}$/.test(admin.salt)||!/^[a-f0-9]{64}$/.test(admin.hash)))throw Error('ADMIN_AUTH_CONFIG');
 let active=null,last=0,globalFails=0,globalWindow=0;
 const failures=new Map(),verified=new Map();
 const min=60000;
 const sessions=new Map(),challenges=new Map(),frameTokens=new Map();
 const rememberMs=30*86400000;
 const sessionHash=id=>crypto.createHash('sha256').update(id).digest('hex');
 // Persist only high-entropy session token digests; never passwords or raw cookies.
 function loadSessions(){
   if(!sessionStore||!fs.existsSync(sessionStore))return;
   const st=fs.lstatSync(sessionStore);
   if(!st.isFile()||st.isSymbolicLink()||st.size>65536)throw Error('SESSION_STORE_INVALID');
   const data=JSON.parse(fs.readFileSync(sessionStore,'utf8'));
   if(data.version!==1||!Array.isArray(data.entries)||data.entries.length>128)throw Error('SESSION_STORE_INVALID');
   const now=Date.now();
   for(const row of data.entries){
     if(!Array.isArray(row)||row.length!==3||!/^[a-f0-9]{64}$/.test(row[0])||!Number.isSafeInteger(row[1])||!['Admin','owner'].includes(row[2]))throw Error('SESSION_ENTRY_INVALID');
     if(row[1]>now&&row[1]<=now+rememberMs&&(row[2]==='Admin'?admin!==null:row[1]<=expires))sessions.set(row[0],{end:row[1],user:row[2]});
   }
 }
 function persistSessions(){
   if(!sessionStore)return;
   const tmp=sessionStore+'.'+crypto.randomBytes(12).toString('hex')+'.tmp';
   try{
     fs.writeFileSync(tmp,JSON.stringify({version:1,entries:[...sessions].map(([k,v])=>[k,v.end,v.user])}),{flag:'wx',mode:0o600});
     fs.renameSync(tmp,sessionStore);
   }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
 }
 function pruneSessions(now){for(const [k,v] of sessions)if(v.end<=now)sessions.delete(k)}
 function sessionId(req){const id=cookie(req,SESSION);return /^[A-Za-z0-9_-]{43}$/.test(id)?sessionHash(id):''}
 loadSessions();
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
  const now=Date.now();pruneSessions(now);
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
    const id=key(),end=Math.min(Date.now()+rememberMs,user==='owner'?expires:Infinity);
    if(end<=Date.now())return issueLogin(res,send,401,'Tài khoản đã hết hạn.');
    const digest=sessionHash(id);sessions.set(digest,{end,user});
    try{persistSessions()}catch{sessions.delete(digest);return issueLogin(res,send,503,'Không thể lưu phiên. Vui lòng thử lại.');}
    res.setHeader('Set-Cookie',[SESSION+'='+id+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+Math.floor((end-Date.now())/1000),CHALLENGE+'=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0']);
    res.writeHead(303,{Location:'/'});return res.end();
  }
  // Frame-bound coordinates resolve only to approved existing WPF buttons.
  const sid=sessionId(req);
  if(req.method==='POST'&&pathname==='/control'){
    if(!sessions.has(sid))return send(401,'Login required');
    if(req.headers.origin!=='https://'+HOST||req.headers['sec-fetch-site']==='cross-site')return send(403,'Origin denied');
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(415,'Unsupported');
    let body='';try{for await(const chunk of req){body+=chunk.toString('utf8');if(Buffer.byteLength(body)>256)return send(413,'Too large')}}catch{return send(400,'Invalid request')}
    let value;try{value=JSON.parse(body)}catch{return send(400,'Invalid request')}
    if(!value||Object.keys(value).length!==3||typeof value.frameId!=='string'||typeof value.x!=='number'||typeof value.y!=='number')return send(400,'Invalid click');
    const t=frameTokens.get(value.frameId);
    if(!t||t.sid!==sid||t.expires<Date.now())return send(403,'Frame token denied');
    frameTokens.delete(value.frameId);
    const button=hitButton(t.geometry,value.x,value.y);
    if(!button)return send(422,'Button unavailable');
    if(!sessions.has(sid)||sessions.get(sid).end<=Date.now())return send(401,'Login required');
    if(controlBusy||Date.now()-lastControl<1000||(controller&&controller!==sid&&controllerUntil>Date.now()))return send(429,'Controller busy');
    controller=sid;controllerUntil=Date.now()+30000;lastControl=Date.now();controlBusy=true;
    try{await invoke(t.geometry,button);return send(200,'OK')}catch{return send(503,'ControlPhone unavailable')}finally{controlBusy=false}
  }
  if(req.method!=='GET')return send(405,'Read only');
  // Lax cookie is intended for top-level GET from iOS shortcuts and links.
  // An authenticated navigation receives only the viewer shell; frames and writes stay protected.
  if(pathname==='/'||pathname==='/login'){
    if(!sessions.has(sid))return issueLogin(res,send);
    if(pathname==='/login'){res.writeHead(303,{Location:'/'});return res.end()}
    return send(200,html,'text/html; charset=utf-8');
  }
  if(req.headers['sec-fetch-site']==='cross-site')return send(403,'Origin denied');
  if(!sessions.has(sid))return send(401,'Owner authentication required');
  if(pathname==='/viewer.js')return send(200,js,'text/javascript; charset=utf-8');
  if(pathname!=='/frame')return send(404,'Not found');
  if(active||Date.now()-last<1000)return send(429,'Busy');
  last=Date.now();active=Promise.resolve().then(capture);
  try{const f=await active;
    for(const [k,v] of frameTokens)if(v.expires<Date.now()||!sessions.has(v.sid)||v.sid===sid)frameTokens.delete(k);
    if(!sessions.has(sid)||sessions.get(sid).end<=Date.now())return send(401,'Login required');
    const id=key();frameTokens.set(id,{sid,geometry:f.geometry,expires:Date.now()+15000});
    res.setHeader('X-BoxPhone-Frame',id);send(200,f.image,'image/jpeg')}catch{send(503,'ControlPhone window unavailable')}finally{active=null}
 });
 server.on('upgrade',(_req,socket)=>socket.destroy());
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=40;
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 const port=Number(process.argv[3]||8932);
 makeServer({...config,sessionStore:resolve(process.argv[2])+'.sessions.json'}).listen(port,'127.0.0.1',()=>console.log('BOXPHONE_VIEW_READY'));
}
