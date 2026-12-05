export const ROUTING_PROFILES = Object.freeze(['AUTO','CODING','FAST','CHEAP','LOCAL','RESEARCH','REVIEW']);
export const ROUTING_PROFILE_LABELS = Object.freeze({
  AUTO:'Tự động',CODING:'Lập trình',FAST:'Nhanh',CHEAP:'Tiết kiệm',LOCAL:'Cục bộ',RESEARCH:'Nghiên cứu',REVIEW:'Kiểm tra độc lập',
});
const ROUTABLE_HEALTH = new Set(['READY','ONLINE']);
const ROUTABLE_CREDENTIAL = new Set(['LOCAL','READY']);
const FREE_TIERS = new Set(['FREE','LOCAL','ZERO']);
export const FUNCTIONAL_SUCCESS_TTL_MS = 15*60*1000;
export const FUNCTIONAL_FAILURE_STREAK_LIMIT = 3;
export const FUNCTIONAL_REPROBE_MAX = 3;

function timestampMs(value) {
  const parsed=value?Date.parse(String(value)):NaN;
  return Number.isFinite(parsed)?parsed:NaN;
}

export function functionalRoutingReadiness(resource,{nowMs=Date.now(),successTtlMs=FUNCTIONAL_SUCCESS_TTL_MS,failureStreakLimit=FUNCTIONAL_FAILURE_STREAK_LIMIT,requireEvidence=false}={}) {
  const health=String(resource?.health_state??resource?.healthState??'').toUpperCase();
  if(!ROUTABLE_HEALTH.has(health))return {ready:false,state:'BLOCKED',reason:'health'};
  const credential=String(resource?.credential_state??resource?.credentialState??'').toUpperCase();
  if(credential&&!ROUTABLE_CREDENTIAL.has(credential))return {ready:false,state:'BLOCKED',reason:'credential'};
  const evidence=resource?.functionalEvidence??resource?.functional_evidence??null;
  if(!evidence)return requireEvidence
    ? {ready:false,state:'STALE',reason:'functional_success_missing'}
    : {ready:true,state:'LEGACY',reason:'functional_evidence_unavailable'};
  const failureStreak=Math.max(0,Number(evidence.failureStreak??evidence.failure_streak??0));
  const lastSuccessAt=evidence.lastSuccessAt??evidence.last_success_at??null;
  const lastFailureAt=evidence.lastFailureAt??evidence.last_failure_at??null;
  if(failureStreak>=Math.max(1,Number(failureStreakLimit)||FUNCTIONAL_FAILURE_STREAK_LIMIT)){
    return {ready:false,state:'DEGRADED',reason:'functional_failure_streak',failureStreak,lastSuccessAt,lastFailureAt};
  }
  const successMs=timestampMs(lastSuccessAt);
  if(!Number.isFinite(successMs))return {ready:false,state:'STALE',reason:'functional_success_missing',failureStreak,lastSuccessAt,lastFailureAt};
  const failureMs=timestampMs(lastFailureAt);
  if(Number.isFinite(failureMs)&&failureMs>successMs)return {ready:false,state:'DEGRADED',reason:'functional_failure_newer',failureStreak,lastSuccessAt,lastFailureAt};
  const ageMs=Math.max(0,Number(nowMs)-successMs);
  if(ageMs>Math.max(1000,Number(successTtlMs)||FUNCTIONAL_SUCCESS_TTL_MS))return {ready:false,state:'STALE',reason:'functional_success_stale',ageMs,failureStreak,lastSuccessAt,lastFailureAt};
  return {ready:true,state:'READY',reason:'functional_success_recent',ageMs,failureStreak,lastSuccessAt,lastFailureAt};
}

export function functionalReprobeCandidates(resources,{nowMs=Date.now(),maxProbes=FUNCTIONAL_REPROBE_MAX,routingOptions=null}={}) {
  const limit=Math.max(0,Math.min(10,Number(maxProbes)||0));
  if(!limit)return [];
  return (Array.isArray(resources)?resources:[])
    .map((resource,index)=>({resource,index,readiness:functionalRoutingReadiness(resource,{nowMs,requireEvidence:true})}))
    .filter(({resource,readiness})=>{
      if(resource?.enabled===false||cooldownActive(resource,nowMs))return false;
      // Test non-evidence eligibility only; never use this projection to claim work.
      if(routingOptions&&!scoreResource({...resource,functionalEvidence:null,functional_evidence:null},{...routingOptions,nowMs,requireFunctionalEvidence:false}).eligible)return false;
      return ['functional_success_missing','functional_success_stale','functional_failure_newer'].includes(String(readiness.reason||''));
    })
    .sort((a,b)=>Number(a.resource?.rank??50)-Number(b.resource?.rank??50)||a.index-b.index)
    .slice(0,limit)
    .map(({resource,readiness})=>({
      resourceId:String(resource.resource_id??resource.resourceId??''),
      employeeId:resource.employee_id??resource.employeeId??null,
      reason:readiness.reason,
    }))
    .filter(x=>x.resourceId);
}

function resourcePart(value, fallback) {
  return String(value||fallback).trim().toLowerCase().replace(/[^a-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'')||fallback;
}
export function createResourceId(provider, modelOrAccount='unknown', account, runtime='core') {
  const p=resourcePart(provider,'unknown');
  if(account===undefined)return `res:${p}:${resourcePart(modelOrAccount,'default')}`;
  return `res:${p}:${resourcePart(modelOrAccount,'unknown')}:${resourcePart(account,'default')}:${resourcePart(runtime,'core')}`;
}

export function normalizeRoutingProfile(value='AUTO') {
  const profile=String(value||'AUTO').trim().toUpperCase();
  return ROUTING_PROFILES.includes(profile)?profile:'AUTO';
}

export function deriveRoutingProfile({requested,taskKind,capability}={}) {
  const normalizedRequested=normalizeRoutingProfile(requested||'AUTO');
  if(normalizedRequested!=='AUTO')return normalizedRequested;
  const kind=String(taskKind||'').toLowerCase();
  const cap=String(capability||'general').toLowerCase();
  if(cap==='coding'||kind==='coding')return 'CODING';
  if(cap==='api_doctor'||kind==='api_doctor')return 'LOCAL';
  if(cap==='review'||kind==='review')return 'REVIEW';
  if(kind==='research')return 'RESEARCH';
  return 'AUTO';
}

export function failurePolicy(kind='outage') {
  const k=String(kind||'outage').toLowerCase();
  if(k==='rate_limit')return {kind:k,retrySameResource:false,failover:true,cooldownMs:30*60*1000,stop:false};
  if(k==='job_contract')return {kind:k,retrySameResource:false,failover:false,cooldownMs:0,stop:true};
  if(['auth','configuration','security','credential','paid','production','irreversible'].includes(k))return {kind:k,retrySameResource:false,failover:false,cooldownMs:6*60*60*1000,stop:true};
  if(k==='timeout')return {kind:k,retrySameResource:true,failover:true,cooldownMs:2*60*1000,stop:false};
  if(k==='invalid_response'||k==='model-output')return {kind:'invalid_response',retrySameResource:false,failover:true,cooldownMs:5*60*1000,stop:false};
  return {kind:'outage',retrySameResource:false,failover:true,cooldownMs:5*60*1000,stop:false};
}

function latestRecoveryMs(resetAt, cooldownUntil) {
  const values=[resetAt,cooldownUntil].filter(Boolean).map(value=>Date.parse(String(value))).filter(Number.isFinite);
  return values.length?Math.max(...values):NaN;
}

export function normalizeQuota(raw={}, nowMs=Date.now()) {
  const q=raw&&typeof raw==='object'?raw:{};
  const finite=(value)=>value===null||value===undefined||value===''?null:(Number.isFinite(Number(value))?Math.max(0,Number(value)):null);
  const requestLimit=finite(q.requestLimit??q.requestsLimit);
  const requestRemaining=finite(q.requestRemaining??q.requestsRemaining);
  const tokenLimit=finite(q.tokenLimit??q.tokensLimit);
  const tokenRemaining=finite(q.tokenRemaining??q.tokensRemaining);
  let remainingRatio=finite(q.remainingRatio);
  if(remainingRatio!==null)remainingRatio=Math.min(1,remainingRatio);
  const ratios=[];
  if(requestLimit>0&&requestRemaining!==null)ratios.push(Math.max(0,Math.min(1,requestRemaining/requestLimit)));
  if(tokenLimit>0&&tokenRemaining!==null)ratios.push(Math.max(0,Math.min(1,tokenRemaining/tokenLimit)));
  if(remainingRatio===null&&ratios.length)remainingRatio=Math.min(...ratios);
  const known=q.known===true||remainingRatio!==null||[requestLimit,requestRemaining,tokenLimit,tokenRemaining].some(v=>v!==null);
  const resetAt=q.resetAt?String(q.resetAt):null;
  const cooldownUntil=q.cooldownUntil?String(q.cooldownUntil):null;
  const recoveryMs=latestRecoveryMs(resetAt,cooldownUntil);
  let usable=q.usable!==false;
  if(remainingRatio!==null&&remainingRatio<=0){
    usable=Number.isFinite(recoveryMs)&&recoveryMs<=nowMs;
  } else if(!usable&&Number.isFinite(recoveryMs)&&recoveryMs<=nowMs) {
    usable=true;
  }
  const last429At=q.last429At?String(q.last429At):null;
  const sourceConfidence=['high','medium','low'].includes(String(q.sourceConfidence))?String(q.sourceConfidence):'low';
  return {known,usable,remainingRatio,requestLimit,requestRemaining,tokenLimit,tokenRemaining,resetAt,cooldownUntil,last429At,sourceConfidence};
}

export function rateLimitFailureState(rawQuota={}, policyCooldownMs=30*60*1000, nowMs=Date.now()) {
  const quota=normalizeQuota(rawQuota,nowMs);
  const resetMs=quota.resetAt?Date.parse(quota.resetAt):NaN;
  const fallbackMs=nowMs+Math.max(0,Number(policyCooldownMs)||0);
  const recoveryMs=Number.isFinite(resetMs)&&resetMs>nowMs?resetMs:fallbackMs;
  const cooldownUntil=new Date(recoveryMs).toISOString();
  return {cooldownUntil,quotaPatch:{usable:false,cooldownUntil,last429At:new Date(nowMs).toISOString(),sourceConfidence:quota.sourceConfidence==='high'?'high':'medium'}};
}

export function quotaUsable(raw={}, nowMs=Date.now()) {
  const q=normalizeQuota(raw,nowMs);
  if(q.usable)return true;
  const recoveryMs=latestRecoveryMs(q.resetAt,q.cooldownUntil);
  return Number.isFinite(recoveryMs)&&recoveryMs<=nowMs;
}

function successRate(resource) {
  const ok=Math.max(0,Number(resource.success_count??resource.successCount??0));
  const fail=Math.max(0,Number(resource.failure_count??resource.failureCount??0));
  const total=ok+fail;
  return total?ok/total:0.5;
}
function taskStats(resource, taskKind) {
  const stats=resource.taskStats&&typeof resource.taskStats==='object'?resource.taskStats:{};
  return stats[String(taskKind||'general')]||stats.general||{};
}
function capabilities(resource) {
  return Array.isArray(resource.capabilities)?resource.capabilities.map(x=>String(x).toLowerCase()):['general'];
}
function isFree(resource) {
  if(resource.zeroOutOfPocket===true)return true;
  const tier=String(resource.cost_tier??resource.costTier??'FREE').toUpperCase();
  return FREE_TIERS.has(tier);
}
function isLocal(resource) {
  return resource.local===true||String(resource.provider||'').toLowerCase()==='ollama'||String(resource.cost_tier??resource.costTier??'').toUpperCase()==='LOCAL';
}
export function isCodexResource(resource={}) {
  const fields=[resource.provider,resource.model,resource.resource_id,resource.resourceId,resource.runtime_binding,resource.runtimeBinding,resource.employee_id,resource.employeeId];
  return fields.some(value=>String(value||'').toLowerCase().includes('codex'));
}
function cooldownActive(resource, nowMs) {
  if(!resource.cooldown_until&&!resource.cooldownUntil)return false;
  const until=Date.parse(String(resource.cooldown_until??resource.cooldownUntil));
  return Number.isFinite(until)&&until>nowMs;
}

export function scoreResource(resource,{profile='AUTO',capability='general',taskKind='general',reviewerResourceId=null,reviewerResourceIds=[],nowMs=Date.now(),requireFunctionalEvidence=false,ownerCodexApproved=false}={}) {
  const normalizedProfile=normalizeRoutingProfile(profile);
  const resourceId=String(resource.resource_id??resource.resourceId??createResourceId(resource.provider,resource.model,resource.account_binding??resource.accountBinding??'default',resource.runtime_binding??resource.runtimeBinding??'core'));
  const reasons=[];
  const reviewerExclusions=new Set([reviewerResourceId,...(Array.isArray(reviewerResourceIds)?reviewerResourceIds:[])].filter(Boolean).map(String));
  if(resource.enabled===false)return {eligible:false,resourceId,score:Infinity,reasons:['disabled']};
  if(isCodexResource(resource)&&ownerCodexApproved!==true)return {eligible:false,resourceId,score:Infinity,reasons:['owner_codex_approval_required']};
  const hasFunctionalEvidence=Boolean(resource.functionalEvidence??resource.functional_evidence);
  const readiness=functionalRoutingReadiness(resource,{nowMs,requireEvidence:Boolean(requireFunctionalEvidence||hasFunctionalEvidence)});
  if(!readiness.ready)return {eligible:false,resourceId,score:Infinity,reasons:[readiness.reason]};
  if(cooldownActive(resource,nowMs))return {eligible:false,resourceId,score:Infinity,reasons:['cooldown']};
  if(!quotaUsable(resource.quota_state??resource.quotaState??{},nowMs))return {eligible:false,resourceId,score:Infinity,reasons:['quota']};
  if(!isFree(resource))return {eligible:false,resourceId,score:Infinity,reasons:['paid_fallback_forbidden']};
  if(normalizedProfile==='LOCAL'&&!isLocal(resource))return {eligible:false,resourceId,score:Infinity,reasons:['profile_local']};
  if((normalizedProfile==='REVIEW'||String(capability||'').toLowerCase()==='review')&&reviewerExclusions.has(resourceId))return {eligible:false,resourceId,score:Infinity,reasons:['reviewer_independence']};
  const caps=capabilities(resource);
  const wanted=String(capability||'general').toLowerCase();
  if(wanted==='api_doctor'&&!caps.includes('api_doctor'))return {eligible:false,resourceId,score:Infinity,reasons:['capability']};
  if(wanted!=='api_doctor'&&!caps.includes(wanted)&&!caps.includes('general'))return {eligible:false,resourceId,score:Infinity,reasons:['capability']};
  if(normalizedProfile==='CODING'&&!caps.includes('coding'))return {eligible:false,resourceId,score:Infinity,reasons:['coding_capability']};

  const baseRank=Math.max(0,Number(resource.rank??50));
  const latency=Math.max(0,Number(resource.last_latency_ms??resource.lastLatencyMs??0));
  const globalFailure=1-successRate(resource);
  const stats=taskStats(resource,taskKind);
  const taskOk=Math.max(0,Number(stats.success??0));
  const taskFail=Math.max(0,Number(stats.failure??0));
  const taskTotal=taskOk+taskFail;
  // Shrink small-sample estimates toward the global history.
  const taskFailure=taskTotal?(taskFail+4*globalFailure)/(taskTotal+4):globalFailure;
  const taskLatency=Math.max(0,Number(stats.avgLatencyMs??stats.avg_latency_ms??latency));
  const retries=Math.max(0,Number(stats.retry??stats.retries??0));
  const failovers=Math.max(0,Number(stats.failover??stats.failovers??0));
  const quota=normalizeQuota(resource.quota_state??resource.quotaState??{},nowMs);
  // Rates avoid penalizing workers merely for high usage volume.
  const retryRate=taskTotal?Math.min(2,retries/taskTotal):0;
  const failoverRate=taskTotal?Math.min(2,failovers/taskTotal):0;
  let score=baseRank + globalFailure*25 + taskFailure*30 + retryRate*10 + failoverRate*15 + taskLatency/1500;
  if(normalizedProfile==='FAST')score+=taskLatency/350;
  if(normalizedProfile==='CHEAP')score+=isLocal(resource)?-12:0;
  if(normalizedProfile==='LOCAL')score-=20;
  if(normalizedProfile==='RESEARCH'&&caps.includes('reasoning'))score-=8;
  if(normalizedProfile==='REVIEW'&&caps.includes('review'))score-=10;
  if(quota.known&&quota.remainingRatio!==null){score+=(1-quota.remainingRatio)*20;reasons.push(`quota:${quota.remainingRatio.toFixed(2)}`);}
  reasons.push(`base:${baseRank}`,`latency:${taskLatency}`,`success:${successRate(resource).toFixed(2)}`,`taskFailure:${taskFailure.toFixed(2)}`,`taskSamples:${taskTotal}`,`retryRate:${retryRate.toFixed(2)}`,`failoverRate:${failoverRate.toFixed(2)}`);
  return {eligible:true,resourceId,score:Number(score.toFixed(3)),reasons};
}

export function rankCandidates(resources,{profile='AUTO',capability='general',taskKind='general',reviewerResourceId=null,reviewerResourceIds=[],nowMs=Date.now(),requireFunctionalEvidence=false,ownerCodexApproved=false}={}) {
  const normalizedProfile=normalizeRoutingProfile(profile);
  const evaluated=(Array.isArray(resources)?resources:[]).map(resource=>({resource,...scoreResource(resource,{profile:normalizedProfile,capability,taskKind,reviewerResourceId,reviewerResourceIds,nowMs,requireFunctionalEvidence,ownerCodexApproved})}));
  const eligible=evaluated.filter(x=>x.eligible).sort((a,b)=>a.score-b.score||a.resourceId.localeCompare(b.resourceId));
  const chosen=eligible[0]||null;
  return {
    profile:normalizedProfile,
    taskKind:String(taskKind||'general'),
    capability:String(capability||'general'),
    candidates:evaluated.map(x=>({resourceId:x.resourceId,employeeId:x.resource.employee_id??x.resource.employeeId??null,provider:x.resource.provider??null,model:x.resource.model??null,eligible:x.eligible,score:Number.isFinite(x.score)?x.score:null,reasons:x.reasons})),
    chosen:chosen?{resourceId:chosen.resourceId,employeeId:chosen.resource.employee_id??chosen.resource.employeeId??null,provider:chosen.resource.provider??null,model:chosen.resource.model??null,score:chosen.score,reasons:chosen.reasons}:null,
  };
}

/** An unchanged timed-out request is not a material repair. */
export function diagnoseRoutingFailure(kind, { materialChangeVerified = false } = {}) {
  const policy=failurePolicy(kind);
  const retry=policy.retrySameResource && materialChangeVerified===true;
  return { kind:policy.kind, action:policy.stop?'STOP':retry?'RETRY_CHANGED_REQUEST':policy.failover?'FAILOVER':'STOP',
    retrySameResource:!policy.stop&&retry, evidence:materialChangeVerified===true?'MATERIAL_CHANGE_VERIFIED':'NO_MATERIAL_CHANGE' };
}
