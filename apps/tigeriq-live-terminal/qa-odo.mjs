import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
const dir=process.argv[2],chrome=process.argv[3];
if(!dir||!chrome)throw Error('Usage: node qa-odo.mjs BUILD_DIR CHROME');
const assets=path.join(dir,'assets');
const host=fs.readFileSync(path.join(assets,'odo.html'),'utf8').replace('</body>','<script src="/probe.js"></script></body>');
const probe=String.raw`
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const check=(v,m)=>{if(!v)throw Error(m)};
(async()=>{try{
 await delay(100);check(typeof window.tigOdo==='function','entry');
 window.tigOdo({gpsFresh:true,motionFresh:true,verifiedDriving:false,stationaryFix:true,geoSpeed:0,geoUpdatedAt:Date.now(),displayHeading:0,currentRoad:'QA ROAD',administrativeArea:'QA AREA'});
 await delay(200);
 check(document.querySelector('.radar-odo-number')?.textContent==='0','stationary speed');
 check(document.querySelector('.radar-road-title')?.textContent==='QA ROAD','road');
 check(document.querySelector('.radar-limo-image')?.getAttribute('src').includes('roof.png'),'roof');
 check(!document.querySelector('.radar-battery-power'),'battery removal');
 window.tigOdo({gpsFresh:true,motionFresh:true,verifiedDriving:true,stationaryFix:false,geoSpeed:20,geoUpdatedAt:Date.now(),displayHeading:90,currentRoad:'QA ROAD',administrativeArea:'QA AREA'});
 await delay(300);
 check(document.querySelector('.radar-odo-number')?.textContent==='73','moving speed');
 check(document.querySelector('.radar-limo-image')?.getAttribute('src').includes('driving.webp'),'moving image');
 check(document.querySelector('.radar-road-state')?.classList.contains('tempo-level-7'),'speed tone');
 const p=document.querySelector('.radar-road-only'),r=p.getBoundingClientRect();
 check(r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,'layout '+JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight}));
 check(r.width>=innerWidth-2,'full width '+r.width+'/'+innerWidth);check(getComputedStyle(document.querySelector('.radar-odo-arc-live')).stroke!=='none','CSS');
 document.body.setAttribute('data-qa','PASS');
 }catch(e){document.body.setAttribute('data-qa','FAIL: '+e.message)}})();
`;
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');const file=u.pathname.slice(1);if(file==='odo.html'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(host);return}if(file==='probe.js'){res.setHeader('Content-Type','application/javascript');res.end(probe);return}const types={'odo.js':'application/javascript','odo.css':'text/css','radar-limo-owner-roof.png':'image/png','radar-limo-owner-driving.webp':'image/webp'};if(!types[file]){res.writeHead(404);res.end();return}res.setHeader('Content-Type',types[file]);res.end(fs.readFileSync(path.join(assets,file)))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
 const port=server.address().port;const args=['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--disable-extensions','--user-data-dir='+path.join(dir,'qa-browser-profile'),'--window-size=360,280','--virtual-time-budget=3000','--dump-dom','http://127.0.0.1:'+port+'/odo.html'];
 const p=spawn(chrome,args,{windowsHide:true});let stdout='',stderr='';p.stdout.on('data',d=>stdout+=d);p.stderr.on('data',d=>stderr+=d);
 const timer=setTimeout(()=>p.kill(),25000);const code=await new Promise(r=>p.on('close',r));clearTimeout(timer);fs.writeFileSync(path.join(dir,'qa-odo-dom.html'),stdout);const result=stdout.match(/data-qa="([^"]+)"/)?.[1]||'NO RESULT';console.log('ODO browser smoke: '+result);if(code!==0||result!=='PASS')process.exitCode=1;
}finally{server.close()}
