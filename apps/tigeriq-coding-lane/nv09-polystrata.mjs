import {freemem} from 'node:os';
export const NV09_POLYSTRATA_MODEL='tiel-coder-35b-a3b-ud-iq3-xxs';
export const NV09_POLYSTRATA_ORIGIN='http://127.0.0.1:8081';
const minFreeBytes=24*1024**3;
function fail(code){return Object.assign(new Error(code),{code});}
function absent(error){return error?.cause?.code==='ECONNREFUSED'||error?.code==='ECONNREFUSED';}
async function call(fetchImpl,path,init,ms,apiKey){
  const res=await fetchImpl(NV09_POLYSTRATA_ORIGIN+path,{
    ...init,redirect:'error',signal:AbortSignal.timeout(ms),
    headers:{'content-type':'application/json',...(apiKey?{authorization:'Bearer '+apiKey}:{})},
  });
  return res;
}
async function unload(fetchImpl,apiKey){
  try{
    const res=await call(fetchImpl,'/unload?wait=1',{method:'POST',body:'{}'},20000,apiKey);
    if(!res.ok||!['unloaded','not loaded'].includes((await res.json())?.status))throw fail('POLYSTRATA_UNLOAD_UNVERIFIED');
  }catch{throw fail('POLYSTRATA_UNLOAD_UNVERIFIED');}
}
// This runs ONLY inside the pre-existing PC01 shared local inference slot.
// No external API, arbitrary endpoint, new employee, hidden retry or write authority.
// Engine transport remains explicit; the calling lane applies its bounded preference policy.
export async function invokeNv09PreferredLocal(prompt,{enabled=false,fetchImpl=fetch,fallback,maxTokens=2600,timeoutMs=120000,freeBytes=freemem,apiKey='',onEvidence=()=>{}}={}){
  if(typeof fallback!=='function')throw fail('NV09_FALLBACK_REQUIRED');
  const useFallback=reason=>{onEvidence({engine:'ollama',reason});return fallback();};
  if(!enabled)return fallback();
  const n=Number(maxTokens),timeout=Number(timeoutMs);
  if(!Number.isInteger(n)||n<1||n>2600)return useFallback('polystrata_output_budget');
  if(!Number.isFinite(timeout)||timeout<1000)throw fail('POLYSTRATA_INVALID_TIMEOUT');
  let models;
  try{models=await call(fetchImpl,'/v1/models',{method:'GET'},3000,apiKey);}
  catch(error){if(absent(error))return useFallback('polystrata_not_listening');throw fail('POLYSTRATA_PREFLIGHT_UNVERIFIED');}
  if(!models.ok)throw fail('POLYSTRATA_PREFLIGHT_REJECTED');
  const data=await models.json();
  if(!Array.isArray(data?.data)||!data.data.some(m=>m?.id===NV09_POLYSTRATA_MODEL))throw fail('POLYSTRATA_MODEL_IDENTITY_MISMATCH');
  // Settle a resident engine before releasing the slot or switching engines.
  await unload(fetchImpl,apiKey);
  if(!Number.isFinite(freeBytes())||freeBytes()<minFreeBytes)return useFallback('polystrata_ram_headroom');
  let text=null,reason=null,fatal=null;
  const started=Date.now();
  try{
    const res=await call(fetchImpl,'/v1/chat/completions',{method:'POST',body:JSON.stringify({
      model:NV09_POLYSTRATA_MODEL,messages:[{role:'user',content:String(prompt)}],
      temperature:0,max_tokens:n,stream:false,enable_thinking:false
    })},Math.min(180000,timeout),apiKey);
    if(!res.ok){
      if([400,413,429,503].includes(res.status))reason='polystrata_bounded_request_rejected';
      else fatal=fail('POLYSTRATA_HTTP_REJECTED');
    }else{
      const body=await res.json(),choice=body?.choices?.[0];
      if(body?.model!==NV09_POLYSTRATA_MODEL)fatal=fail('POLYSTRATA_MODEL_IDENTITY_MISMATCH');
      else if(choice?.finish_reason!=='stop'||!String(choice?.message?.content||'').trim())reason='polystrata_incomplete_output';
      else text=String(choice.message.content);
    }
  }catch{fatal=fail('POLYSTRATA_REQUEST_UNCERTAIN');}
  // No fallback after a request unless the model really settled.
  await unload(fetchImpl,apiKey);
  if(fatal)throw fatal;
  if(reason)return useFallback(reason);
  onEvidence({engine:'polystrata',model:NV09_POLYSTRATA_MODEL,latencyMs:Date.now()-started});
  return text;
}

// Fixed, non-mutating coding exercise; no caller-provided source or fallback.
export async function runNv09PolystrataEditCanary({fetchImpl=fetch,freeBytes=freemem,apiKey=''}={}){
  const prompt='Return only JSON for a compact edit of sample.js: replace exactly "return 2+3;" with "return 5;". Schema: {"edits":[{"path":"sample.js","old":"return 2+3;","new":"return 5;"}]}. No Markdown.';
  let evidence=null;
  const output=await invokeNv09PreferredLocal(prompt,{enabled:true,fetchImpl,freeBytes,apiKey,maxTokens:128,timeoutMs:90000,
    fallback:async()=>{throw fail('POLYSTRATA_CANARY_FALLBACK_FORBIDDEN');},onEvidence:e=>{evidence=e;}});
  let parsed;
  try{parsed=JSON.parse(output.trim());}catch{throw fail('POLYSTRATA_CANARY_JSON_INVALID');}
  const edits=parsed?.edits;
  if(evidence?.engine!=='polystrata'||evidence.model!==NV09_POLYSTRATA_MODEL||!Array.isArray(edits)||edits.length!==1||edits[0]?.path!=='sample.js'||edits[0]?.old!=='return 2+3;'||edits[0]?.new!=='return 5;')throw fail('POLYSTRATA_CANARY_EDIT_MISMATCH');
  return {ok:true,engine:evidence.engine,model:evidence.model,latencyMs:evidence.latencyMs,structuredEdit:true,unloaded:true};
}

// Owner #5814: after locked live canary PASS 2026-11-30, prefer PolyStrata
// for bounded structured coding edits, with a local opt-out and unchanged fallback.
export function nv09PolystrataMode(value){
  if(value===undefined||value===null||value==='')return 'compact';
  return ['compact','enabled'].includes(value)?value:'disabled';
}
export function nv09PolystrataEnabled(prompt,value){
  const mode=nv09PolystrataMode(value);
  return mode==='enabled'||(mode==='compact'&&String(prompt||'').includes('"edits":[{"path"'));
}
