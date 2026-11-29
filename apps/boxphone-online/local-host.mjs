import {createBoxPhoneServer} from './server.mjs';
import {createNativePipeAdapter} from './native-pipe.mjs';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Private startup stream from a trusted local parent. No command-line secrets,
// config file scanning, public binding or implicit default device.
export async function runLocalHost({input=process.stdin,output=process.stdout,createServer=createBoxPhoneServer,createAdapter=createNativePipeAdapter}={}){
  let bytes=Buffer.alloc(0),started=false,stopped=false,service=null,adapter=null;
  let serial=Promise.resolve();
  const startup=setTimeout(()=>{fail();},5000);
  const shutdown=async()=>{
    if(stopped)return;stopped=true;
    clearTimeout(startup);bytes.fill(0);bytes=Buffer.alloc(0);
    input.destroy?.();adapter?.close();
    if(service)await service.close();
  };
  function stop(){void shutdown().catch(()=>{});}
  function fail(){stop();output.write('FAILED\n');}
  const bootstrap=async line=>{
    let cfg;
    try{
      cfg=JSON.parse(line);
      const fields=['pipeName','capability','approvedDeviceId','clientId','port'];
      if(!cfg||Array.isArray(cfg)||Object.keys(cfg).length!==fields.length||
        Object.keys(cfg).some(k=>!fields.includes(k))||
        !/^TigerIQ\.BoxPhone\.[a-f0-9]{32}$/.test(cfg.pipeName||'')||
        !/^[a-f0-9]{64}$/.test(cfg.capability||'')||
        typeof cfg.approvedDeviceId!=='string'||!cfg.approvedDeviceId||
        !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(cfg.clientId||'')||
        !Number.isSafeInteger(cfg.port)||cfg.port<0||cfg.port>65535)throw Error('BOOTSTRAP_DENIED');
      if(stopped)return;
      const cap=Buffer.from(cfg.capability,'hex');
      try{adapter=createAdapter({name:cfg.pipeName,capability:cap,approvedDeviceId:cfg.approvedDeviceId});}
      finally{cap.fill(0);}
      cfg.capability='';
      service=createServer({config:{origin:'https://boxphone.tigeriq.io.vn',ownerEmail:'newsdayads@gmail.com',
        clientId:cfg.clientId,sessionKey:crypto.randomBytes(32).toString('hex')},adapter,approvedDeviceId:cfg.approvedDeviceId});
      if(stopped){adapter.close();await service.close();return;}
      const address=await service.listen(cfg.port);
      if(stopped){await service.close();return;}
      if(address?.address!=='127.0.0.1'||!Number.isSafeInteger(address.port))throw Error('LISTEN_DENIED');
      clearTimeout(startup);output.write('READY '+address.port+'\n');
    }catch{fail();}
  };
  input.on('data',chunk=>{
    if(stopped)return;
    if(started){if(chunk.length)fail();return;}
    if(bytes.length+chunk.length>4096){bytes.fill(0);bytes=Buffer.alloc(0);fail();return;}
    const old=bytes;bytes=Buffer.concat([old,chunk]);old.fill(0);
    const i=bytes.indexOf(10);
    if(i<0)return;
    if(i!==bytes.length-1){bytes.fill(0);bytes=Buffer.alloc(0);fail();return;}
    started=true;
    const line=bytes.subarray(0,i).toString('utf8');bytes.fill(0);bytes=Buffer.alloc(0);
    serial=bootstrap(line);
  });
  input.on('end',stop);input.on('close',stop);input.on('error',stop);
  return {close:async()=>{await shutdown();await serial;}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  // Parent must keep stdin open for the lifetime of the child.
  const host=await runLocalHost();
  process.once('SIGINT',()=>void host.close());
  process.once('SIGTERM',()=>void host.close());
}
