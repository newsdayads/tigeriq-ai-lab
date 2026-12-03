function managerError(code,cause){const error=new Error(code);error.code=code;error.kind='invalid_response';if(cause)error.cause=cause;return error;}

export function isManagerPrompt(prompt){
  return String(prompt||'').trimStart().startsWith('You are TigerIQ AI Manager.');
}

const STRUCTURED_JSON_HOSTS=new Set(['api.groq.com','openrouter.ai','api.cohere.com','integrate.api.nvidia.com','api.inceptionlabs.ai']);
export function managerResponseFormatForHost(host,prompt){
  return isManagerPrompt(prompt)&&STRUCTURED_JSON_HOSTS.has(String(host||'').toLowerCase())?{type:'json_object'}:null;
}
export function managerProviderBodyForHost(host,prompt){
  const normalized=String(host||'').toLowerCase();
  if(!isManagerPrompt(prompt))return {};
  if(normalized==='integrate.api.nvidia.com')return {chat_template_kwargs:{enable_thinking:false}};
  return {};
}

// NV08 candidate: bound optional repository inventory without altering the
// canonical objective, live context, owner policy, or the P0 step packet.
const CODING_MANAGER_PREFIX='You are TigerIQ Coding Manager. Decompose this repository objective into ONE safe coding job. Repository files:\n';
const CODING_MANAGER_BOUNDARY='\n\nOBJECTIVE: ';
const INPUT_BYTE_CAP=6000;
const byteLength=s=>Buffer.byteLength(s,'utf8');
const pathPattern=/^[A-Za-z0-9._/-]{1,220}$/;
function managerInventoryPath(s){
  return pathPattern.test(s)&&!s.startsWith('/')&&!s.endsWith('/')&&!s.includes('..');
}
export function compactCodingManagerPrompt(prompt){
  const original=String(prompt??'');
  if(!original.startsWith(CODING_MANAGER_PREFIX)||original.includes('OWNER_P0_CODING_STEP_PACKET_REQUIRED=true'))
    return {prompt:original,applied:false,reason:'NOT_SCOPED_NORMAL_CODING_MANAGER'};
  const boundary=original.indexOf(CODING_MANAGER_BOUNDARY,CODING_MANAGER_PREFIX.length);
  if(boundary<0) return {prompt:original,applied:false,reason:'BOUNDARY_MISSING'};
  const inventory=original.slice(CODING_MANAGER_PREFIX.length,boundary);
  const tail=original.slice(boundary);
  const raw=inventory?inventory.split('\n'):[];
  // The upstream inventory may be cut at 45,000 characters mid-path.
  if(inventory.length===45000)raw.pop();
  if(raw.some(x=>!managerInventoryPath(x)))return {prompt:original,applied:false,reason:'INVENTORY_INVALID'};
  const paths=[...new Set(raw)];
  if(byteLength(original)<=INPUT_BYTE_CAP&&inventory.length!==45000)
    return {prompt:original,applied:false,reason:'ALREADY_BOUNDED'};
  const marker='[Selected existing repository paths; other files omitted. Use only exact paths within canonical scope.]\n';
  const remaining=INPUT_BYTE_CAP-byteLength(CODING_MANAGER_PREFIX+marker+tail);
  if(remaining<0)return {prompt:original,applied:false,reason:'MANDATORY_CONTEXT_TOO_LARGE'};
  // Exact path references win. Rank only optional inventory; never rewrite
  // the mandatory tail or fabricate a filename. Tie-break by original order.
  const objective=tail.split('\nDependencies and backlog eligibility were already validated by Core')[0];
  const mentioned=new Set((objective.match(/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+/g)||[]));
  const words=new Set((objective.toLowerCase().match(/[a-z0-9]{4,}/g)||[]).filter(x=>!['work','owner','core','true','false','source','file','paths','path','main','scope','test','tests','github','allow','return','only','must','coding','manager','project','system','required'].includes(x)));
  const ranked=paths.map((p,i)=>({p,i,exact:mentioned.has(p),score:p.toLowerCase().split(/[^a-z0-9]+/).reduce((n,w)=>n+(words.has(w)?1:0),0)}))
    .sort((a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score||a.i-b.i);
  // No model call with an incomplete explicitly named set: leave candidate
  // unapplied for caller-side escalation instead of silently dropping it.
  const required=ranked.filter(x=>x.exact).map(x=>x.p);
  if(byteLength(required.join('\n'))>remaining)return {prompt:original,applied:false,reason:'EXPLICIT_PATHS_TOO_LARGE'};
  const selected=[];let used=0;
  for(const row of ranked){
    const size=byteLength(row.p)+(selected.length?1:0);
    if(used+size>remaining){if(row.exact)return {prompt:original,applied:false,reason:'EXPLICIT_PATHS_TOO_LARGE'};continue;}
    selected.push(row.p);used+=size;
  }
  if(paths.length&&!selected.length)return {prompt:original,applied:false,reason:'NO_PATH_FITS'};
  const next=CODING_MANAGER_PREFIX+marker+selected.join('\n')+tail;
  return {prompt:next,applied:true,reason:'INVENTORY_COMPACTED',inputBytes:byteLength(original),outputBytes:byteLength(next),selectedPaths:selected.length,originalPaths:paths.length};
}
export function managerLocalRequestBody(model,prompt,{compactCodingContext=process.env.TIGERIQ_NV08_COMPACT_CODING_CONTEXT==='true'}={}){
  // Disabled by default. Enable only through the authorized NV08 runtime
  // configuration after native A/B acceptance; never use a cloud fallback.
  const original=String(prompt||'');
  const candidate=compactCodingContext===true?compactCodingManagerPrompt(original):null;
  return {
    model:String(model||'qwen3:4b'),
    prompt:candidate?.applied===true?candidate.prompt:original,
    stream:false,
    think:false,
    format:'json',
    keep_alive:'2m',
    options:{temperature:0,num_ctx:4096,num_predict:256},
  };
}

export function managerShouldUseLocalFallback(excludedCount,cloudBudget=2){
  return Math.max(0,Number(excludedCount)||0)>=Math.max(0,Number(cloudBudget)||0);
}

export function managerExhaustionRetryPlan({
  managerCycles=0,
  maxCycles=30,
  baseDelayMs=30_000,
  maxDelayMs=10*60_000,
}={}){
  const current=Math.max(0,Math.floor(Number(managerCycles)||0));
  const limit=Math.max(1,Math.floor(Number(maxCycles)||30));
  const nextCycle=current+1;
  if(nextCycle>=limit)return {retry:false,nextCycle,delayMs:0,reason:'manager_exhaustion_retry_budget_exhausted'};
  const base=Math.max(1000,Number(baseDelayMs)||30_000);
  const cap=Math.max(base,Number(maxDelayMs)||10*60_000);
  const exponent=Math.min(current,20);
  return {retry:true,nextCycle,delayMs:Math.min(cap,base*Math.pow(2,exponent)),reason:'manager_exhaustion_backoff'};
}

function parseableJsonObjects(text){
  const s=String(text||'');const out=[];
  for(let start=0;start<s.length;start++){
    if(s[start]!=='{')continue;
    let depth=0,inString=false,escaped=false;
    for(let i=start;i<s.length;i++){
      const ch=s[i];
      if(inString){
        if(escaped){escaped=false;continue;}
        if(ch==='\\'){escaped=true;continue;}
        if(ch==='"')inString=false;
        continue;
      }
      if(ch==='"'){inString=true;continue;}
      if(ch==='{')depth++;
      else if(ch==='}'){
        depth--;
        if(depth===0){
          const candidate=s.slice(start,i+1);
          try{out.push({candidate,value:JSON.parse(candidate)});}catch{}
          start=i;
          break;
        }
      }
    }
  }
  return out;
}

export function parseManagerJson(text){
  const raw=String(text||'').trim();
  const clean=raw.replace(/^\`\`\`(?:json)?\s*/i,'').replace(/\s*\`\`\`$/,'').trim();
  if(!clean)throw managerError('MANAGER_JSON_MISSING');
  let value;
  try{value=JSON.parse(clean);}catch(error){
    const candidates=parseableJsonObjects(clean);
    if(candidates.length>1)throw managerError('MANAGER_JSON_AMBIGUOUS',error);
    if(candidates.length!==1)throw managerError('MANAGER_JSON_INVALID',error);
    value=candidates[0].value;
  }
  if(!value||typeof value!=='object'||Array.isArray(value))throw managerError('MANAGER_SCHEMA_INVALID');
  if(!['continue','complete','blocked'].includes(value.status))throw managerError('MANAGER_STATUS_INVALID');
  if(typeof value.summary!=='string')throw managerError('MANAGER_SCHEMA_INVALID');
  let jobs = [];
  if (value.status === 'continue') {
    if (!Array.isArray(value.jobs) || value.jobs.length < 1 || value.jobs.length > 3) {
      throw managerError('MANAGER_SCHEMA_INVALID');
    }
    jobs = value.jobs.slice(0, 3);
  } else {
    if (value.jobs !== undefined && (!Array.isArray(value.jobs) || value.jobs.length > 0)) {
      throw managerError('MANAGER_SCHEMA_INVALID');
    }
    jobs = [];
  }
  for(const job of jobs){
    if(!job||typeof job!=='object'||typeof job.title!=='string'||typeof job.prompt!=='string')throw managerError('MANAGER_SCHEMA_INVALID');
    if(job.capability!==undefined&&!['general','reasoning','review','pc_operator'].includes(job.capability))throw managerError('MANAGER_SCHEMA_INVALID');
  }
  return {...value,jobs};
}

export function isRetryableManagerOutputError(error){
  return ['MANAGER_JSON_MISSING','MANAGER_JSON_INVALID','MANAGER_JSON_AMBIGUOUS','MANAGER_STATUS_INVALID','MANAGER_SCHEMA_INVALID'].includes(error?.code||error?.message);
}
export function strictManagerRetryPrompt(prompt){
  return `${prompt}\nSTRICT RETRY: return exactly one JSON object and nothing else. No markdown fences, prose, comments, or trailing text. Keep the required schema exactly.`;
}

export async function runBoundedManagerDecision({prompt,acquire,invoke,onSuccess,onFailure,onRetry,maxProviders=3}){
  const failures=[];const excluded=[];
  for(let providerIndex=0;providerIndex<maxProviders;providerIndex++){
    const resource=await acquire(excluded);if(!resource)break;
    const resourceId=resource.id||resource.employee_id;excluded.push(resourceId);
    for(let attempt=0;attempt<2;attempt++){
      try{
        const text=await invoke(resource,attempt===0?prompt:strictManagerRetryPrompt(prompt));
        const decision=parseManagerJson(text);
        await onSuccess?.(resource,{attempt:attempt+1,text});
        return {decision,resource,failures,providerAttempts:providerIndex+1,outputAttempts:attempt+1};
      }catch(error){
        const retryable=isRetryableManagerOutputError(error);
        failures.push({employeeId:resourceId,attempt:attempt+1,kind:error?.kind||'invalid_response',message:String(error?.code||error?.message||error)});
        if(retryable&&attempt===0){await onRetry?.(resource,error,{attempt:1});continue;}
        const failureResult=await onFailure?.(resource,error,{attempt:attempt+1,retryable});
        if(failureResult?.stop===true||failureResult?.policy?.stop===true){
          return {
            decision:{status:'blocked',summary:'manager decision stopped by resource failure policy',jobs:[]},
            resource:null,
            failures,
            providerAttempts:providerIndex+1,
            outputAttempts:attempt+1,
            exhausted:false,
            stopped:true,
          };
        }
        break;
      }
    }
  }
  return {
    decision:{status:'blocked',summary:'manager decision exhausted after bounded retry/failover',jobs:[]},
    resource:null,
    failures,
    providerAttempts:excluded.length,
    outputAttempts:0,
    exhausted:true,
  };
}
