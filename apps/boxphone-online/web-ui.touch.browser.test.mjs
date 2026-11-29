import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {page,style,script} from './web-ui.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn,ms=5000)=>{const end=Date.now()+ms;while(Date.now()<end){try{const r=await fn();if(r)return r;}catch{}await pause(30);}throw Error('QA_TIMEOUT');};
test('mobile touch: multi-touch must not emit a device action', {timeout:30000},async t=>{
 const chrome=process.env.BOXPHONE_QA_CHROME;assert.ok(chrome);
 const profile=await mkdtemp(join(tmpdir(),'boxphone-ui-qa-'));
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAABMElEQVR4nO3RMQ0AIADAMEANcpCDfGT0YFWwZHOfO+IsHfC7BmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYA7AGGiwHwx8MfugAAAABJRU5ErkJggg==','base64');
 let taps=[],frames=0;
 const csrf='c'.repeat(43),id='a'.repeat(32);
 const server=http.createServer(async(req,res)=>{
   const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
   res.setHeader('Content-Security-Policy',csp);
   const assets={'/':[page,'text/html; charset=utf-8'],'/boxphone.css':[style,'text/css'],'/boxphone.js':[script,'text/javascript']};
   if(assets[req.url]){const [body,type]=assets[req.url];res.setHeader('Content-Type',type);return res.end(body);}
   if(req.url==='/api/session'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({csrf,expiresAt:Date.now()+10000}));}
   if(req.headers['x-boxphone-csrf']!==csrf){res.writeHead(403);return res.end();}
   if(req.url==='/api/frame'){frames++;res.writeHead(200,{'Content-Type':'image/png','X-BoxPhone-Frame':frames.toString(16).padStart(32,'0'),'X-BoxPhone-Sequence':String(frames)});return res.end(png);}
   if(req.url==='/api/tap'||req.url==='/api/input'){let body='';for await(const part of req)body+=part;const data=JSON.parse(body);taps.push(data);res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({queued:true,sequence:data.sequence,deviceVerified:false}));}
   res.writeHead(404);res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(r=>server.close(r)));
 const child=spawn(chrome,['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--disable-component-update','--disable-extensions','--disable-default-apps','--window-size=390,844','about:blank'],{stdio:'ignore',windowsHide:true});
 t.after(()=>{if(child.exitCode===null)child.kill();});
 const port=await wait(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]),10000);
 const target=await wait(async()=>{const list=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();return list.find(x=>x.type==='page');});
 const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 t.after(()=>ws.close());
 let seq=0;const pending=new Map();
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);const p=pending.get(m.id);if(p){pending.delete(m.id);if(m.error)p.reject(Error('CDP_ERROR'));else p.resolve(m.result);}});
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 const evalJS=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true})).result.value;

 await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
 await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
 await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
 await wait(()=>evalJS("document.getElementById('refresh')?.disabled===false"));
 const refresh=async()=>{const n=frames;await wait(()=>evalJS("document.getElementById('refresh')?.disabled===false"));await evalJS("document.getElementById('refresh').click()");await wait(async()=>frames===n+1&&await evalJS("document.getElementById('screen')?.dataset.ready==='true'"));};
 await refresh();
 const [a,b,c]=await evalJS("(()=>{const r=document.getElementById('screen').getBoundingClientRect();return [0.2,0.4,0.7].map(v=>({x:r.left+r.width*v,y:r.top+r.height*v}))})()");
 const touch=(type,touchPoints)=>cdp('Input.dispatchTouchEvent',{type,touchPoints});
 await touch('touchStart',[{...a,id:1}]);await touch('touchEnd',[]);
 await wait(()=>taps.length===1);assert.equal(taps[0].sequence,1);
 await refresh();
 await touch('touchStart',[{...a,id:1}]);await touch('touchMove',[{...b,id:1}]);await touch('touchEnd',[]);
 await wait(()=>taps.length===2);assert.equal(taps[1].action,'swipe');
 await refresh();
 await touch('touchStart',[{...a,id:1}]);await touch('touchStart',[{...a,id:1},{...b,id:2}]);
 await touch('touchMove',[{...a,id:1},{...c,id:2}]);await touch('touchEnd',[]);
 await pause(150);assert.equal(taps.length,2,'multi-touch on image');
 await refresh();
 await touch('touchStart',[{...a,id:1}]);await touch('touchStart',[{...a,id:1},{x:3,y:3,id:2}]);
 await touch('touchMove',[{...c,id:1},{x:3,y:3,id:2}]);await touch('touchEnd',[]);
 await pause(150);assert.equal(taps.length,2,'second touch outside image');
 await refresh();
 await touch('touchStart',[{...a,id:1}]);await touch('touchCancel',[]);
 await pause(100);assert.equal(taps.length,2,'cancelled touch');
 await refresh();
 await touch('touchStart',[{...a,id:1}]);await touch('touchEnd',[]);
 await wait(()=>taps.length===3);assert.equal(taps[2].sequence,6);
 console.log('TOUCH_SINGLE_TAP_SWIPE_MULTITOUCH_INSIDE_OUTSIDE_CANCEL_RECOVERY_PASS '+JSON.stringify(taps));
 await cdp('Browser.close').catch(()=>{});
});
