import net from 'node:net';
import crypto from 'node:crypto';

const MAX_REPLY=12*1024*1024;
const asciiText=s=>typeof s==='string'&&s.length>=1&&s.length<=300&&/^[\x20-\x7e]+$/.test(s);
export function createNativePipeAdapter({name,capability,approvedDeviceId,timeoutMs=1800}){
  if(!/^TigerIQ\.BoxPhone\.[a-f0-9]{32}$/.test(name)||!Buffer.isBuffer(capability)||capability.length!==32||
    typeof approvedDeviceId!=='string'||!approvedDeviceId||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>1900)
    throw Error('PIPE_CONFIG');
  const key=Buffer.from(capability);
  let closed=false,busy=false,activeSocket=null;
  const mac=(label,c,s,p=Buffer.alloc(0))=>crypto.createHmac('sha256',key).update('boxphone-ipc-v1/'+label+'\0').update(c).update(s).update(p).digest();
  const equal=(a,b)=>a.length===b.length&&crypto.timingSafeEqual(a,b);
  async function call(payload){
    if(closed||busy)throw Error('PIPE_UNAVAILABLE');
    const body=Buffer.from(JSON.stringify(payload));
    if(body.length>8192)throw Error('PIPE_LIMIT');
    busy=true;
    const socket=net.createConnection({path:'\\\\.\\pipe\\'+name});
    activeSocket=socket;
    const deadline=setTimeout(()=>socket.destroy(Error('PIPE_TIMEOUT')),timeoutMs);
    let buffered=Buffer.alloc(0),ended=false,failure=null,notify=null;
    const wake=()=>{const f=notify;notify=null;f?.();};
    socket.on('data',chunk=>{if(buffered.length+chunk.length>MAX_REPLY+128){socket.destroy(Error('PIPE_LIMIT'));return;}buffered=Buffer.concat([buffered,chunk]);wake();});
    socket.on('error',err=>{failure=err;wake();});
    socket.on('end',()=>{ended=true;wake();});
    socket.on('close',()=>{ended=true;wake();});
    async function take(n){while(buffered.length<n){if(failure||ended)throw Error('PIPE_READ_FAILED');await new Promise(resolve=>notify=resolve);}const result=buffered.subarray(0,n);buffered=buffered.subarray(n);return result;}
    async function read(max){const n=(await take(4)).readUInt32LE(0);if(n<1||n>max)throw Error('PIPE_LIMIT');return take(n);}
    function write(bytes){const h=Buffer.alloc(4);h.writeUInt32LE(bytes.length);socket.write(Buffer.concat([h,bytes]));}
    try{
      await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
      const client=crypto.randomBytes(32);write(client);
      const server=await read(32),proof=await read(32);
      if(server.length!==32||!equal(proof,mac('server',client,server)))throw Error('PIPE_PEER_DENIED');
      write(body);write(mac('request',client,server,body));
      const reply=await read(MAX_REPLY),tag=await read(32);
      if(!equal(tag,mac('response',client,server,reply)))throw Error('PIPE_REPLY_DENIED');
      return JSON.parse(reply.toString('utf8'));
    }finally{clearTimeout(deadline);socket.destroy();activeSocket=null;busy=false;}
  }
  function target(deviceIds){if(!Array.isArray(deviceIds)||deviceIds.length!==1||deviceIds[0]!==approvedDeviceId)throw Error('DEVICE_SCOPE_DENIED');}
  function base(intent,op){return {op,sessionId:intent.sessionId,deviceId:approvedDeviceId,frameId:intent.frameId,sequence:intent.sequence,expiresAt:intent.expiresAt};}
  return {
    async capture({sessionId,deviceId,expiresAt}){if(deviceId!==approvedDeviceId)throw Error('DEVICE_SCOPE_DENIED');const r=await call({op:'capture',sessionId,deviceId,expiresAt});if(!r)return null;if(typeof r.png!=='string')throw Error('INVALID_FRAME');return {...r,png:Buffer.from(r.png,'base64')};},
    async observe({sessionId,frameId,deviceId}){if(deviceId!==approvedDeviceId)throw Error('DEVICE_SCOPE_DENIED');return call({op:'observe',sessionId,frameId,deviceId});},
    async tap(intent){if(intent.action!=='tap')throw Error('ACTION_DENIED');target(intent.deviceIds);return call({...base(intent,'tap'),point:intent.point});},
    async swipe(intent){if(intent.action!=='swipe')throw Error('ACTION_DENIED');target(intent.deviceIds);if(!Number.isSafeInteger(intent.durationMs)||intent.durationMs<80||intent.durationMs>500)throw Error('GESTURE_DENIED');return call({...base(intent,'swipe'),start:intent.start,end:intent.end,durationMs:intent.durationMs});},
    async scroll(intent){if(intent.action!=='scroll')throw Error('ACTION_DENIED');target(intent.deviceIds);if(!Number.isFinite(intent.deltaX)||!Number.isFinite(intent.deltaY)||Math.abs(intent.deltaX)>1||Math.abs(intent.deltaY)>1||(intent.deltaX===0&&intent.deltaY===0))throw Error('SCROLL_DENIED');return call({...base(intent,'scroll'),point:intent.point,deltaX:intent.deltaX,deltaY:intent.deltaY});},
    async text(intent){if(intent.action!=='text')throw Error('ACTION_DENIED');target(intent.deviceIds);if(!asciiText(intent.text))throw Error('TEXT_DENIED');return call({...base(intent,'text'),text:intent.text});},
    close(){closed=true;activeSocket?.destroy();key.fill(0);}
  };
}
