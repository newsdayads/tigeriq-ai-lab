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
const html='<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TigerIQ BoxPhone</title><style>*{box-sizing:border-box}body{margin:0;background:#0b101a;color:#e7edf5;font:15px system-ui}header{padding:14px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #334155}main{padding:8px}img{width:100%;height:auto;display:block;background:#131c29}p{color:#94a3b8;font-size:13px}button{padding:9px 13px;background:#1d4ed8;color:white;border:0;border-radius:8px}#status{font-size:12px;color:#a9c4ff}</style><header><strong>TigerIQ BoxPhone</strong><span id="status">Đang kết nối</span></header><main><img id="view" alt="Cửa sổ ControlPhone"><p>Chế độ xem riêng tư · Không điều khiển · Làm mới khoảng 2 giây sau mỗi khung.</p><button id="pause">Tạm dừng</button></main><script src="/viewer.js"></script></html>';
const js='const v=document.getElementById("view"),s=document.getElementById("status"),b=document.getElementById("pause");let paused=false,url=null;function clear(){v.removeAttribute("src");if(url)URL.revokeObjectURL(url);url=null}b.onclick=()=>{paused=!paused;b.textContent=paused?"Tiếp tục":"Tạm dừng";if(paused){clear();s.textContent="Tạm dừng"}};async function tick(){try{if(!paused&&!document.hidden){const r=await fetch("/frame",{cache:"no-store",signal:AbortSignal.timeout(13000)});if(!r.ok)throw Error();const blob=await r.blob();if(paused||document.hidden)return;const next=URL.createObjectURL(blob);if(url)URL.revokeObjectURL(url);url=next;v.src=url;s.textContent="Đã cập nhật "+new Date().toLocaleTimeString("vi-VN")}else if(document.hidden)clear()}catch{clear();s.textContent="Không có khung mới"}finally{setTimeout(tick,2000)}}document.addEventListener("visibilitychange",()=>{if(document.hidden)clear()});tick();';
export function makeServer({passwordHash,expires,admin=null,capture=captureWindow}){
 if(!/^[a-f0-9]{64}$/.test(passwordHash)||!Number.isSafeInteger(expires))throw Error('AUTH_CONFIG');
 const expected=Buffer.from(passwordHash,'hex');
 if(admin!==null&&(!/^[a-f0-9]{32}$/.test(admin.salt)||!/^[a-f0-9]{64}$/.test(admin.hash)))throw Error('ADMIN_AUTH_CONFIG');
 let active=null,last=0,globalFails=0,globalWindow=0;
 const failures=new Map(),verified=new Map();
 const min=60000;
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
  res.setHeader('Cache-Control','private, no-store, max-age=0');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  const send=(code,data,type='text/plain; charset=utf-8')=>{res.writeHead(code,{'Content-Type':type});res.end(data)};
  if(req.method!=='GET')return send(405,'Read only');
  if(req.url==='/healthz')return send(200,'ok');
  if(req.headers['x-forwarded-host']!==HOST||req.headers['x-forwarded-proto']!=='https')return send(421,'Wrong host');
  if(req.headers['sec-fetch-site']==='cross-site')return send(403,'Origin denied');
  const auth=authenticate(req);
  if(auth!==200){if(auth===429)return send(429,'Try again later');res.setHeader('WWW-Authenticate','Basic realm="TigerIQ BoxPhone Preview", charset="UTF-8"');return send(401,'Owner authentication required')}
  if(req.url==='/')return send(200,html,'text/html; charset=utf-8');
  if(req.url==='/viewer.js')return send(200,js,'text/javascript; charset=utf-8');
  if(req.url!=='/frame')return send(404,'Not found');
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
