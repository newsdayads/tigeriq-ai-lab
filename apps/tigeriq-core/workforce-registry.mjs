import { githubRequestJson } from './github-shared-client.mjs';

// Shared roster policy lives here because the protected Web Control launcher copies this module flat.
export const RETIRED_CLOUD_API_IDS=Object.freeze(['NV11','NV12','NV13','NV14','NV15','NV16','NV17','NV18','NV19','NV20']);
export function isRetiredCloudApi(id){return RETIRED_CLOUD_API_IDS.includes(String(id||'').toUpperCase());}
export function activeCloudApiRoster(rows=[]){return rows.filter(r=>!isRetiredCloudApi(r?.employee_id||r?.id));}

const DEFAULT_REGISTRY_URL = 'https://api.github.com/repos/newsdayads/tigeriq-ai-lab/issues/335';
const REGISTRY_URL = process.env.TIGERIQ_REGISTRY_URL?.trim() || DEFAULT_REGISTRY_URL;
const CACHE_MS = Number(process.env.TIGERIQ_REGISTRY_CACHE_MS || 60000);

const fallbackAssignments = new Map([
  ['NV00',{ employee_id:'NV00', name:'Vy (Trợ lý)', admin_state:'CHIEF_OF_STAFF / PRIMARY_UI / OWNER_INTERFACE' }],
  ['NV01',{ employee_id:'NV01', name:'MacroDroid Z Flip', admin_state:'OWNER_STOPPED / DO_NOT_ROUTE' }],
  ['NV08',{ employee_id:'NV08', name:'Core AI Manager · Ollama Qwen3 8B', admin_state:'ACTIVE_CORE_RESOURCE / MANAGER_ONLY / QWEN3_8B / NO_OTHER_JOBS' }],
  ['NV09',{ employee_id:'NV09', name:'Core AI Coder · Ollama Qwen3.5 9B', admin_state:'IDLE_ON_DEMAND / LOCAL_OLLAMA_11435 / CODING_CAPABILITY / RANK_PRIMARY' }],
  ['NV02',{ employee_id:'NV02', name:'ChatGPT Plus', admin_state:'AVAILABLE_MANUAL / PRIMARY_UI_EXECUTOR / SEPARATE_CHROME_SESSION / NOT_CHIEF_OF_STAFF' }],
  ['NV03',{ employee_id:'NV03', name:'ChatGPT Go', admin_state:'SELF_PULL_FULL_AUTO_P1_P5 / CODING_AND_INDEPENDENT_REVIEW' }],
  ['NV04',{ employee_id:'NV04', name:'Gemini Pro', admin_state:'AVAILABLE_MANUAL / DEEP_RESEARCH / INDEPENDENT_REVIEW / PAID_SUBSCRIPTION_CONFIRMED_2026-09-14' }],
  ['NV06',{ employee_id:'NV06', name:'PC Operator · OpenClaw', admin_state:'ACTIVE_CORE_RESOURCE / PC_OPERATOR / ZERO_COST / ACCEPTANCE_1528_PASS' }],
  ['NV07',{ employee_id:'NV07', name:'Google Antigravity', admin_state:'ADMIN_ENABLED / PROVISIONING / RUNTIME_NOT_VERIFIED / P1_P5_PROPOSAL_ONLY / NOT_YET_ROUTABLE' }],
  ['NV10',{ employee_id:'NV10', name:'Core API Doctor · Ollama Qwen3 4B', admin_state:'ACTIVE_CORE_RESOURCE / ONLINE_IDLE / LOCAL_AI' }],
  ['NV11',{ employee_id:'NV11', name:'Groq', admin_state:'LIVE_PASS / READY_WHEN_CALLED / CORE_RESOURCE' }],
  ['NV12',{ employee_id:'NV12', name:'Gemini', admin_state:'LIVE_PASS / READY_WHEN_CALLED / CORE_RESOURCE / FREE_GUARD' }],
  ['NV13',{ employee_id:'NV13', name:'OpenRouter', admin_state:'LIVE_PASS / READY_WHEN_CALLED / CORE_RESOURCE' }],
  ['NV14',{ employee_id:'NV14', name:'Mistral', admin_state:'CREDENTIAL_INSTALLED / RATE_LIMIT_429 / CORE_COOLDOWN_30M' }],
  ['NV15',{ employee_id:'NV15', name:'Cloudflare Workers AI', admin_state:'LIVE_PASS / READY_WHEN_CALLED / CORE_RESOURCE' }],
  ['NV16',{ employee_id:'NV16', name:'Hugging Face', admin_state:'LIVE_PASS / READY_WHEN_CALLED / CORE_RESOURCE' }],
  ['NV17',{ employee_id:'NV17', name:'Inception / Mercury 2.5', admin_state:'ONLINE / FREE_100M / NO_CARD / CORE+CODING_LANE / LIVE_PROBE_PASS' }],
  ['NV18',{ employee_id:'NV18', name:'IBM watsonx.ai Lite', admin_state:'CREDENTIAL_INSTALLED / RUNTIME_ASSOCIATION_BLOCKED / CORE_BLOCKED' }],
  ['NV19',{ employee_id:'NV19', name:'Cohere', admin_state:'LIVE_PASS / READY_WHEN_CALLED / CORE_RESOURCE' }],
  ['NV20',{ employee_id:'NV20', name:'NVIDIA NIM', admin_state:'WAIT_KEY / CORE_OFFLINE' }],
]);

const slotId = n => `NV${String(n).padStart(2,'0')}`;

function completeRoster(assignments, retired = new Set(['NV05'])) {
  const base=Array.from({length:21},(_,i)=>{
    const employee_id=slotId(i);
    const found=assignments.get(employee_id);
    if(found) return { ...found, assigned:true, retired:false };
    if(retired.has(employee_id)) return { employee_id, name:'Đã ngừng', admin_state:'RETIRED', assigned:false, retired:true };
    return { employee_id, name:'Chưa cấp', admin_state:'UNASSIGNED', assigned:false, retired:false };
  });
  const baseIds=new Set(base.map(x=>x.employee_id));
  const extras=[...assignments.values()]
    .filter(x=>!baseIds.has(x.employee_id))
    .sort((a,b)=>Number(a.employee_id.slice(2))-Number(b.employee_id.slice(2)))
    .map(x=>({ ...x, assigned:true, retired:false }));
  return [...base,...extras];
}

function parseRegistryBody(body) {
  const assignments=new Map();
  const retired=new Set();
  for(const line of String(body||'').split(/\r?\n/)) {
    const cells=line.split('|').map(x=>x.trim()).filter(Boolean);
    if(cells.length>=3) {
      const code=cells[0].replaceAll('`','').trim();
      if(/^NV\d{2,3}$/.test(code)) {
        assignments.set(code,{ employee_id:code, name:cells[1].replaceAll('`','').trim(), admin_state:cells[2].replaceAll('`','').trim() });
      }
    }
    if(/RETIRED/i.test(line)) {
      for(const match of line.matchAll(/`(?:NV)?(\d{1,2})`/gi)) retired.add(slotId(Number(match[1])));
    }
  }
  if(!assignments.size) throw new Error('REGISTRY_WORKFORCE_TABLE_MISSING');
  const version=String(body||'').match(/REGISTRY_ROOT_VERSION=(\d+)/)?.[1] || null;
  return { workforce:completeRoster(assignments,retired), version };
}

function initialRegistryCache(){
  return {
    workforce:completeRoster(fallbackAssignments),
    meta:{ source:'registry-335-fallback-v52', version:'52', fetchedAt:null, stale:true, error:null },
    expiresAt:0,
    refreshing:false,
  };
}

let cache=initialRegistryCache();

export function workforceSnapshot(){
  return { workforce:activeCloudApiRoster(cache.workforce).map(x=>({...x})), workforceMeta:{...cache.meta} };
}

function tokenAllowedForRegistryUrl(url){
  try{
    const parsed=new URL(String(url||''));
    return parsed.protocol==='https:'&&parsed.hostname.toLowerCase()==='api.github.com';
  }catch{return false}
}

export async function fetchRegistryIssue({
  fetchImpl=fetch,
  token=process.env.TIGERIQ_GITHUB_TOKEN?.trim()||process.env.GITHUB_TOKEN?.trim()||'',
  freshMs=0,
  url=REGISTRY_URL,
  signal=AbortSignal.timeout(3500),
}={}){
  if(tokenAllowedForRegistryUrl(url)){
    return githubRequestJson(fetchImpl,url,token,{
      freshMs:Math.max(0,Number(freshMs)||0),
      signal,
      allowStaleOnRateLimit:false,
    });
  }
  const response=await fetchImpl(url,{
    headers:{accept:'application/vnd.github+json','user-agent':'TigerIQ-Web-Control/1.0'},
    signal,
    cache:'no-store',
  });
  const raw=await response.text();
  let body={};if(raw){try{body=JSON.parse(raw)}catch{body={text:raw}}}
  if(!response.ok)throw new Error(`REGISTRY_HTTP_${response.status}:${String(body?.message||raw||'').slice(0,300)}`);
  return body;
}

export async function refreshRegistryWorkforce(force=false,{
  fetchImpl=fetch,
  token=process.env.TIGERIQ_GITHUB_TOKEN?.trim()||process.env.GITHUB_TOKEN?.trim()||'',
  url=REGISTRY_URL,
  signal=AbortSignal.timeout(3500),
}={}){
  const now=Date.now();
  if(cache.refreshing || (!force && now<cache.expiresAt)) return workforceSnapshot();
  cache.refreshing=true;
  try {
    const issue=await fetchRegistryIssue({fetchImpl,token,url,freshMs:0,signal});
    const parsed=parseRegistryBody(issue?.body||'');
    cache={ workforce:parsed.workforce, meta:{source:'registry-335-live',version:parsed.version,fetchedAt:new Date().toISOString(),stale:false,error:null}, expiresAt:now+CACHE_MS, refreshing:false };
  } catch(error) {
    cache.meta={...cache.meta,stale:true,error:String(error?.message||error)};
    cache.expiresAt=now+Math.min(CACHE_MS,15000);
    cache.refreshing=false;
  }
  return workforceSnapshot();
}

export function resetWorkforceRegistryForTests(){
  cache=initialRegistryCache();
}

export function normalizeRuntimeResources(resources, workforce){
  const roster=new Map((workforce||[]).map(x=>[x.employee_id,x]));
  return (Array.isArray(resources)?resources:[]).map(resource=>{
    if(resource?.employee_id==='NV02' && String(resource?.provider||'').toLowerCase()==='ollama' && roster.get('NV02')?.name==='ChatGPT Plus' && roster.has('NV10')) {
      return {...resource,employee_id:'NV10',runtime_source_employee_id:'NV02',identity_migrated:true};
    }
    return resource;
  });
}

export function aggregateWorkforceHealth(workforce = [], resources = []) {
  const roster = Array.isArray(workforce) ? workforce : [];
  const activeResources = Array.isArray(resources) ? resources : [];
  const resourceMap = new Map(activeResources.map(r => [r.employee_id, r]));

  let healthyCount = 0;
  let degradedCount = 0;
  let offlineCount = 0;

  const members = roster.map(member => {
    const id = member.employee_id;
    const res = resourceMap.get(id);
    const adminState = String(member.admin_state || '');
    const resourceStatus = String(res?.status || '');
    const explicitOfflineAdmin = /(?:RETIRED|UNASSIGNED|OWNER_STOPPED|DO_NOT_ROUTE|CORE_OFFLINE|WAIT_KEY)/i.test(adminState);
    const degradedAdmin = /(?:CORE_BLOCKED|RUNTIME_ASSOCIATION_BLOCKED|PROVISIONING|RATE_LIMIT|COOLDOWN)/i.test(adminState);

    let status;
    let health;
    if (res) {
      status = resourceStatus || 'idle';
      if (/degraded/i.test(status)) health = 'degraded';
      else if (res.ok === false || /offline|error|dead/i.test(status)) health = 'offline';
      else health = 'healthy';
    } else if (explicitOfflineAdmin) {
      status = 'offline';
      health = 'offline';
    } else {
      status = degradedAdmin ? 'degraded' : 'unverified';
      health = 'degraded';
    }

    if (health === 'healthy') healthyCount++;
    else if (health === 'degraded') degradedCount++;
    else offlineCount++;

    return {
      employee_id: id,
      name: member.name,
      admin_state: member.admin_state,
      status,
      ok: health === 'healthy',
      provider: res?.provider || null,
      last_active: res?.last_active || null,
    };
  });

  return {
    total: members.length,
    healthy: healthyCount,
    degraded: degradedCount,
    offline: offlineCount,
    members,
    aggregatedAt: new Date().toISOString(),
  };
}

export { parseRegistryBody, completeRoster };
