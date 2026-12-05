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
  return pathPattern.test(s)&&!s.includes('..')&&s.split('/').every(part=>part!==''&&part!=='.');
}
function isNv08CodingManagerPrompt(prompt){
  const value=String(prompt??'');
  return value.startsWith(CODING_MANAGER_PREFIX)&&!value.includes('OWNER_P0_CODING_STEP_PACKET_REQUIRED=true');
}
function managerPolicyError(reason){
  const error=new Error(`NV08_CONTEXT_${reason}`);
  error.code=`NV08_CONTEXT_${reason}`;
  error.kind='policy';
  return error;
}
export function compactCodingManagerPrompt(prompt,{requiredExistingPaths,newFilePaths=[],inventoryTruncated}={}){
  const original=String(prompt??'');
  if(!isNv08CodingManagerPrompt(original))
    return {prompt:original,applied:false,reason:'NOT_SCOPED_NORMAL_CODING_MANAGER'};
  const boundary=original.indexOf(CODING_MANAGER_BOUNDARY,CODING_MANAGER_PREFIX.length);
  if(boundary<0)return {prompt:original,applied:false,reason:'BOUNDARY_MISSING'};
  const inventory=original.slice(CODING_MANAGER_PREFIX.length,boundary);
  const tail=original.slice(boundary);
  const raw=inventory?inventory.split('\n'):[];
  const inventoryAtLimit=inventory.length===45000;
  // The upstream 45,000-character slice cannot reveal whether the original tree
  // was longer. Require the caller's source-backed truncation attestation.
  if(inventoryAtLimit&&typeof inventoryTruncated!=='boolean')
    return {prompt:original,applied:false,reason:'INVENTORY_TRUNCATION_UNKNOWN'};
  if(inventoryTruncated===true&&!inventoryAtLimit)
    return {prompt:original,applied:false,reason:'INVENTORY_TRUNCATION_METADATA_MISMATCH'};
  const inventoryWasCut=inventoryAtLimit&&inventoryTruncated===true;
  if(inventoryWasCut)raw.pop();
  if(raw.some(x=>!managerInventoryPath(x)))return {prompt:original,applied:false,reason:'INVENTORY_INVALID'};
  if(requiredExistingPaths===undefined)return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATHS_UNAVAILABLE'};
  if(!Array.isArray(requiredExistingPaths)||!Array.isArray(newFilePaths))
    return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATHS_INVALID'};
  const typedPaths=[...requiredExistingPaths,...newFilePaths];
  if(typedPaths.some(x=>typeof x!=='string'||!managerInventoryPath(x)))
    return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATHS_INVALID'};
  const required=[...new Set(requiredExistingPaths)];
  const newFiles=new Set(newFilePaths);
  if(required.some(x=>newFiles.has(x)))
    return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATHS_INVALID'};
  const paths=[...new Set(raw)];
  if(paths.some(x=>newFiles.has(x)))
    return {prompt:original,applied:false,reason:'NEW_FILE_PATH_ALREADY_EXISTS'};
  if(required.some(x=>!paths.includes(x)))
    return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATH_MISSING'};
  if(byteLength(original)<=INPUT_BYTE_CAP&&!inventoryWasCut)
    return {prompt:original,applied:false,reason:'ALREADY_BOUNDED'};
  const marker='[Selected existing repository paths; other files omitted. Use only exact paths within canonical scope.]\n';
  const remaining=INPUT_BYTE_CAP-byteLength(CODING_MANAGER_PREFIX+marker+tail);
  if(remaining<0)return {prompt:original,applied:false,reason:'MANDATORY_CONTEXT_TOO_LARGE'};
  const objective=tail.split('\nDependencies and backlog eligibility were already validated by Core')[0];
  const mentioned=new Set((objective.match(/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+/g)||[]).filter(x=>!newFiles.has(x)));
  const words=new Set((objective.toLowerCase().match(/[a-z0-9]{4,}/g)||[]).filter(x=>!['work','owner','core','true','false','source','file','paths','path','main','scope','test','tests','github','allow','return','only','must','coding','manager','project','system','required'].includes(x)));
  const requiredSet=new Set(required);
  const ranked=paths.map((p,i)=>({p,i,exact:mentioned.has(p)||requiredSet.has(p),score:p.toLowerCase().split(/[^a-z0-9]+/).reduce((n,w)=>n+(words.has(w)?1:0),0)}))
    .sort((x,y)=>Number(y.exact)-Number(x.exact)||y.score-x.score||x.i-y.i);
  if(byteLength(required.join('\n'))>remaining)
    return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATHS_TOO_LARGE'};
  const selected=[];let used=0;
  for(const row of ranked){
    if(selected.includes(row.p))continue;
    const size=byteLength(row.p)+(selected.length?1:0);
    if(used+size>remaining){
      if(requiredSet.has(row.p))return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATHS_TOO_LARGE'};
      if(row.exact)return {prompt:original,applied:false,reason:'EXPLICIT_PATHS_TOO_LARGE'};
      continue;
    }
    selected.push(row.p);used+=size;
  }
  if(paths.length&&!selected.length&&!newFiles.size)
    return {prompt:original,applied:false,reason:'NO_PATH_FITS'};
  if(required.some(x=>!selected.includes(x)))
    return {prompt:original,applied:false,reason:'REQUIRED_EXISTING_PATH_MISSING'};
  const next=CODING_MANAGER_PREFIX+marker+selected.join('\n')+tail;
  return {prompt:next,applied:true,reason:'INVENTORY_COMPACTED',inputBytes:byteLength(original),outputBytes:byteLength(next),selectedPaths:selected.length,originalPaths:paths.length,requiredExistingPaths:required.length};
}
export function managerLocalRequestBody(model,prompt,{compactCodingContext=process.env.TIGERIQ_NV08_COMPACT_CODING_CONTEXT==='true',requiredExistingPaths,newFilePaths=[],inventoryTruncated}={}){
  // Disabled by default. When enabled, invalid or incomplete context is a
  // policy stop before HTTP inference; never send the oversized original as fallback.
  const original=String(prompt||'');
  let requestPrompt=original;
  if(compactCodingContext===true){
    const candidate=compactCodingManagerPrompt(original,{requiredExistingPaths,newFilePaths,inventoryTruncated});
    if(candidate.applied===true)requestPrompt=candidate.prompt;
    else if(!['NOT_SCOPED_NORMAL_CODING_MANAGER','ALREADY_BOUNDED'].includes(candidate.reason))
      throw managerPolicyError(candidate.reason);
  }
  return {
    model:String(model||'qwen3:4b'),
    prompt:requestPrompt,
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

function parseManagerObject(text){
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
  return value;
}

export function parseManagerJson(text,{requireNonblank=false}={}){
  const value=parseManagerObject(text);
  if(!['continue','complete','blocked'].includes(value.status))throw managerError('MANAGER_STATUS_INVALID');
  if(typeof value.summary!=='string'||(requireNonblank&&!value.summary.trim()))throw managerError('MANAGER_SCHEMA_INVALID');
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
    if(!job||typeof job!=='object'||typeof job.title!=='string'||typeof job.prompt!=='string'||(requireNonblank&&(!job.title.trim()||!job.prompt.trim())))throw managerError('MANAGER_SCHEMA_INVALID');
    if(job.capability!==undefined&&!['general','reasoning','review','pc_operator'].includes(job.capability))throw managerError('MANAGER_SCHEMA_INVALID');
  }
  return {...value,jobs};
}

// Shadow validator for the normal Coding Lane singular-job contract.
// This validates shape only; caller scope, authorization and lease gates still apply.
export function parseCodingManagerJson(text){
  const value=parseManagerObject(text);
  const nonblank=x=>typeof x==='string'&&x.trim().length>0;
  if(!['continue','blocked'].includes(value.status))throw managerError('MANAGER_STATUS_INVALID');
  if(!nonblank(value.summary)||Object.hasOwn(value,'jobs'))throw managerError('MANAGER_SCHEMA_INVALID');
  if(value.status==='blocked'){
    if(value.job!==undefined&&value.job!==null)throw managerError('MANAGER_SCHEMA_INVALID');
    return {...value,job:null};
  }
  const job=value.job;
  if(!job||typeof job!=='object'||Array.isArray(job)||!nonblank(job.title)||!nonblank(job.instruction))
    throw managerError('MANAGER_SCHEMA_INVALID');
  const paths=job.paths;
  if(!Array.isArray(paths)||paths.length<1||paths.length>8||paths.some(p=>typeof p!=='string'||!managerInventoryPath(p))||new Set(paths).size!==paths.length)
    throw managerError('MANAGER_SCHEMA_INVALID');
  return value;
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
        if(isNv08CodingManagerPrompt(prompt)&&resource.employee_id!=null&&(typeof resource.employee_id!=='string'||!resource.employee_id.trim()||resource.employee_id!==resource.employee_id.trim())){
          throw Object.assign(new Error('MANAGER_EMPLOYEE_ID_INVALID'),{code:'MANAGER_EMPLOYEE_ID_INVALID',kind:'policy'});
        }
        const text=await invoke(resource,attempt===0?prompt:strictManagerRetryPrompt(prompt));
        const decision=(resource.employee_id??resourceId)==='NV08'&&isNv08CodingManagerPrompt(prompt)?parseCodingManagerJson(text):parseManagerJson(text);
        await onSuccess?.(resource,{attempt:attempt+1,text});
        return {decision,resource,failures,providerAttempts:providerIndex+1,outputAttempts:attempt+1};
      }catch(error){
        const retryable=isRetryableManagerOutputError(error);
        failures.push({employeeId:resourceId,attempt:attempt+1,kind:error?.kind||'invalid_response',message:String(error?.code||error?.message||error)});
        if(retryable&&attempt===0){await onRetry?.(resource,error,{attempt:1});continue;}
        const failureResult=await onFailure?.(resource,error,{attempt:attempt+1,retryable,policy:error?.kind==='policy'});
        if(error?.kind==='policy'||failureResult?.stop===true||failureResult?.policy?.stop===true){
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
