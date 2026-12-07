import fs from 'node:fs';
import http from 'node:http';
import {CYCLE_LIMIT} from './runtime/nv02-cycle-21.mjs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  CONTINUE_MIN_MS, CONTINUE_MAX_MS, REFRESH_MIN_MS, REFRESH_MAX_MS, NV02_CONTINUE_PROMPTS,
  WORKER_F5_MIN_MS, WORKER_F5_MAX_MS, CONTINUITY_WORKERS,
  MAX_STALLED_CHECKS, WORKING_PROGRESS_CHECK_MS, MAX_WORKING_UNCHANGED_CHECKS, AWAITING_WORK_START_TIMEOUT_MS,
  deriveNv02Phase, deriveWorkerPhase, detectWorkerAssistantTerminal,
  nextRandomAt, randomDelay, pickContinuePrompt, pickWorkerContinuePrompt, computeWorkerStaggerDelay, rearmWorkerRunGrace,
  shouldRearmAwaitingWorkStart, rearmAwaitingWorkStart,
} from './extension/continuity.js';
import { buildHumanWorkPrompt } from './human-work-prompt.mjs';

const CONFIG='D:\\TigerIQ\\Apps\\ChromeController\\Config\\chrome-controller.json';
const LOG='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\direct-cdp-bridge.jsonl';
const SEND_BUTTON_WAIT_MS=10000;
const NV02_CONTINUITY_STATE='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\nv02-continuity-state.json';
const NV02_MAINTENANCE_TIMER_STATE='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\nv02-maintenance-timers.json';
const NV02_IDLE_MARKER='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\nv02-ready-no-eligible-work.marker';
const NV02_IDLE_WAKE_MIN_MS=5*60*1000;
const NV02_IDLE_WAKE_MAX_MS=10*60*1000;
const NV02_POST_F5_STABLE_GRACE_MS=30*1000;
const NV02_LEGACY_ROTATE_MARKER='TIGERIQ_CHAT_ROTATE_READY';
const CONTROLLER='http://127.0.0.1:8798';
const BINDING='2';
const NV02_TOKEN=String(process.env.TIGERIQ_NV02_WORKER_TOKEN||'').trim();
const APPROVED_HEAD=String(process.env.TIGERIQ_APPROVED_HEAD||'').trim();
const DEPLOY_ROOT=String(process.env.TIGERIQ_DEPLOY_ROOT||'').trim();
const BOOT_ID=String(process.env.TIGERIQ_BOOT_ID||'').trim();
const EXPECTED_BRIDGE_SHA256=String(process.env.TIGERIQ_NV02_BRIDGE_SHA256||'').trim().toLowerCase();
const BRIDGE_PATH=fs.realpathSync(process.argv[1]);
const BRIDGE_SHA256=createHash('sha256').update(fs.readFileSync(BRIDGE_PATH)).digest('hex');
if(EXPECTED_BRIDGE_SHA256&&EXPECTED_BRIDGE_SHA256!==BRIDGE_SHA256){
  console.error('FAIL_CLOSED: NV02 bridge source hash does not match approved artifact.');
  process.exit(44);
}
const config=JSON.parse(fs.readFileSync(CONFIG,'utf8'));
const NV02_HOME_URL=String(config.workers.find((worker)=>worker.id==='NV02')?.homeUrl||'').trim();
const NV02_PROJECT_PREFIX=(()=>{try{return new URL(NV02_HOME_URL).pathname.replace(/\/project\/?$/,'')}catch{return''}})();
const NV02_PROJECT_ID=(()=>{const m=NV02_PROJECT_PREFIX.match(/^\/g\/(g-p-[a-z0-9]+)(?:-[^/]+)?$/i);return m?.[1]||''})();
const NV02_PROJECT_ID_PREFIX=NV02_PROJECT_ID?`/g/${NV02_PROJECT_ID}`:'';
const busy=new Set();
const workerConnectivityBackoff=new Map();
let nv02VerifiedModelProfile=null;
let nv02MutationBusy=false;
let nv02BootF5ScheduleInitialized=false;
let nv02BootRefreshScheduleInitialized=false;
let nv02MaintenanceTimerFloorInitialized=false;
const APP_CHROME_LOCAL_UI_ONLY=true;
const NV02_F5_MIN_MS=5*60*1000;
const NV02_F5_MAX_MS=10*60*1000;

function pickNv02ContinuePrompt(previous='',context='ACTIVE',random=Math.random){
  if (context === 'BLOCKED') {
    return buildHumanWorkPrompt({ workerId: 'NV02', mode: 'UNBLOCK' });
  }
  if (context === 'FRESH' || context === 'NEXT') {
    return buildHumanWorkPrompt({ workerId: 'NV02', mode: 'NEW_TASK' });
  }
  const prior=String(previous||'').split(/\r?\n/)[0].replace(/^02\s*-\s*/,'');
  const candidates=NV02_CONTINUE_PROMPTS.filter(text=>text!==prior);
  const pool=candidates.length?candidates:NV02_CONTINUE_PROMPTS;
  const chosen = pool[Math.min(pool.length-1,Math.floor(random()*pool.length))];
  return buildHumanWorkPrompt({ workerId: 'NV02', mode: 'CONTINUE', nextStep: chosen });
}
const NV02_STALLED_RELOAD_CHECKS=10;
const NV02_STALLED_RESET_CHECKS=14;
const LOCAL_RUN_GRACE_MS=15000;

const UI_STABILITY_PACING_MIN_MS=3000;
const UI_STABILITY_PACING_MAX_MS=8000;
const VIEW_FOLLOW_MIN_MS=3*1000;
const VIEW_FOLLOW_MAX_MS=8*1000;
function applyNv02VerifiedModelProfile(ui){
  const sameUrl=Boolean(nv02VerifiedModelProfile&&ui?.url&&nv02VerifiedModelProfile.url===ui.url);
  const reasoningLow=ui?.reasoningEffort==='Low';
  if(!sameUrl||!reasoningLow)return ui;
  const exact={...ui,modelProfileStatus:'MODEL_PROFILE_VERIFIED',modelName:'GPT-6',reasoningEffort:'Low',modelReady:true,modelExact:true,verifiedAt:nv02VerifiedModelProfile.verifiedAt,blockedReason:null};
  exact.uiPhase=exact.securityBlock?'BLOCKED':(exact.chatLoadError||exact.connectionPending)?'STALLED':exact.uiBusy?'WORKING':exact.uiReady?'READY':'STALLED';
  return exact;
}

function isNv02ProjectContext(url){
  if(!NV02_PROJECT_PREFIX)return false;
  try{
    const current=new URL(String(url||''));
    const expected=new URL(NV02_HOME_URL);
    if(current.hostname!==expected.hostname)return false;
    if(current.pathname===expected.pathname)return true;
    if(current.pathname.startsWith(NV02_PROJECT_PREFIX+'/c/'))return true;
    const currentProjectId=(current.pathname.match(/^\/g\/(g-p-[a-z0-9]+)(?:-[^/]+)?(?:\/|$)/i)||[])[1]||'';
    return Boolean(NV02_PROJECT_ID)&&currentProjectId===NV02_PROJECT_ID;
  }catch{return false}
}
function hasCurrentNv02Chat(url){
  if(!isNv02ProjectContext(url))return false;
  try{return /\/c\//.test(new URL(String(url||'')).pathname);}catch{return false}
}
function isRestorableNv02Chat(url){
  if(!hasCurrentNv02Chat(url))return false;
  try{
    const path=new URL(String(url||'')).pathname;
    const encodedId=(path.match(/\/c\/([^/?#]+)/)||[])[1]||'';
    const conversationId=decodeURIComponent(encodedId);
    return Boolean(conversationId)&&!/^local-chatgpt:/i.test(conversationId);
  }catch{return false}
}
function sameNv02Chat(a,b){
  try{
    const x=new URL(String(a||'')),y=new URL(String(b||''));
    return x.origin===y.origin&&x.pathname===y.pathname&&/\/c\//.test(x.pathname);
  }catch{return false}
}


const WORKER_CONTINUITY_DIR='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\worker-continuity';
try{fs.mkdirSync(WORKER_CONTINUITY_DIR,{recursive:true});}catch{}
const workerMutationBusy=new Set();
const bootResetScheduleInitialized=new Set();
const bootF5ScheduleInitialized=new Set();
const bootFreshContextPending=new Set(CONTINUITY_WORKERS);
const bootModelRetryAt=new Map();
const WORKER_RESET_MAX_ATTEMPTS=2;
const WORKER_RESET_STAGGER_MS=2*60*1000;
const STALLED_CONFIRM_GRACE_MS=20*1000;
function workerStatePath(workerId){return join(WORKER_CONTINUITY_DIR,`${String(workerId).toLowerCase()}.json`);}
function nextWorkerResetAt(workerId,now=Date.now(),random=Math.random){
  const index=Math.max(0,CONTINUITY_WORKERS.indexOf(workerId));
  const offset=computeWorkerStaggerDelay(index,0,WORKER_RESET_STAGGER_MS);
  const maxDelay=Math.max(REFRESH_MIN_MS,REFRESH_MAX_MS-offset);
  return now+offset+randomDelay(REFRESH_MIN_MS,maxDelay,random);
}
function loadWorkerContinuity(workerId){
  const now=Date.now();let raw={};
  try{raw=JSON.parse(fs.readFileSync(workerStatePath(workerId),'utf8'));}catch{}
  let nextResetAt=Number(raw.nextResetAt)||nextWorkerResetAt(workerId,now);
  if(!bootResetScheduleInitialized.has(workerId)){
    bootResetScheduleInitialized.add(workerId);
    if(nextResetAt<=now){
      const previousNextResetAt=nextResetAt;
      nextResetAt=nextWorkerResetAt(workerId,now);
      log('WORKER_RESET_TIMER_REBASED_AFTER_RESTART',{workerId,previousNextResetAt,nextResetAt});
    }
  }
  let nextPeriodicF5At=Number(raw.nextPeriodicF5At)||nextRandomAt(now,WORKER_F5_MIN_MS,WORKER_F5_MAX_MS);
  if(!bootF5ScheduleInitialized.has(workerId)){
    bootF5ScheduleInitialized.add(workerId);
    if(nextPeriodicF5At<=now){
      const previousNextPeriodicF5At=nextPeriodicF5At;
      nextPeriodicF5At=nextRandomAt(now,WORKER_F5_MIN_MS,WORKER_F5_MAX_MS);
      log('WORKER_F5_TIMER_REBASED_AFTER_RESTART',{workerId,previousNextPeriodicF5At,nextPeriodicF5At});
    }
  }
  return {
    workerId,
    nextContinueAt:Number(raw.nextContinueAt)||nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),
    nextPeriodicF5At,
    nextViewFollowAt:Number(raw.nextViewFollowAt)||nextRandomAt(now,VIEW_FOLLOW_MIN_MS,VIEW_FOLLOW_MAX_MS),
    nextResetAt,
    lastPrompt:String(raw.lastPrompt||''),
    pendingContinue:Boolean(raw.pendingContinue),
    awaitingWorkStart:Boolean(raw.awaitingWorkStart),
    awaitingWorkStartSince:Number(raw.awaitingWorkStartSince)||0,
    modelCheckAttempted:Boolean(raw.modelCheckAttempted),
    lastPhase:String(raw.lastPhase||'STALLED'),
    resumeUrl:'', // legacy conversation pointers are never restored; Work Order state is authoritative
    workingSignature:String(raw.workingSignature||''),
    workingUnchangedChecks:Number(raw.workingUnchangedChecks)||0,
    nextProgressCheckAt:Number(raw.nextProgressCheckAt)||0,
    stalledChecks:Number(raw.stalledChecks)||0,
    recoveryAttempts:Number(raw.recoveryAttempts)||0,
    recoveryBlockedUntil:Number(raw.recoveryBlockedUntil)||0,
    chatLoadRecoveryStage:Number(raw.chatLoadRecoveryStage)||0,
    chatLoadBlockedUntil:Number(raw.chatLoadBlockedUntil)||0,
    chatLoadClearCandidateAt:Number(raw.chatLoadClearCandidateAt)||0,
    chatConnectingSince:Number(raw.chatConnectingSince)||0,
    projectRecoveryRetryAt:Number(raw.projectRecoveryRetryAt)||0,
    idleState:fs.existsSync(NV02_IDLE_MARKER)?'READY_NO_ELIGIBLE_WORK':String(raw.idleState||''),
    nextIdleWakeAt:Number(raw.nextIdleWakeAt)||0,
    lastIdleMarkerSignature:String(raw.lastIdleMarkerSignature||''),
    idleWakeBaselineSignature:String(raw.idleWakeBaselineSignature||''),
  };
}
function saveWorkerContinuity(workerId,state){
  const target=workerStatePath(workerId),tmp=target+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify({...state,workerId,updatedAt:new Date().toISOString()},null,2));
  fs.renameSync(tmp,target);
}
function validWorkerUrl(w,url){
  try{return new URL(String(url||'')).hostname===expectedHost(w);}catch{return false}
}
function isAssignedWorkerChat(w,url){
  if(!validWorkerUrl(w,url))return false;
  try{
    const current=new URL(String(url||'')),home=new URL(String(w.homeUrl||''));
    if(current.hostname==='chatgpt.com'){
      const homePrefix=home.pathname.replace(/\/project\/?$/,'');
      const match=homePrefix.match(/^\/g\/(g-p-[a-z0-9]+)(?:-[^/]+)?$/i);
      const idPrefix=match?.[1]?'/g/'+match[1]:'';
      return /\/c\//.test(current.pathname)
        &&(current.pathname.startsWith(homePrefix+'/c/')||Boolean(idPrefix)&&current.pathname.startsWith(idPrefix+'/c/'));
    }
    if(current.hostname==='gemini.google.com'){
      return current.origin===home.origin&&(current.pathname===home.pathname||/^\/app\/[A-Za-z0-9_-]+\/?$/.test(current.pathname));
    }
    return current.origin===home.origin&&current.pathname===home.pathname;
  }catch{return false}
}
function isWorkerFreshContext(w,url){
  try{
    const current=new URL(String(url||'')),home=new URL(String(w.homeUrl||''));
    if(current.origin!==home.origin)return false;
    if(current.hostname==='chatgpt.com')return current.pathname===home.pathname;
    if(current.hostname==='gemini.google.com')return current.pathname===home.pathname;
    return current.pathname===home.pathname;
  }catch{return false}
}
const workerPauseObserved=new Map();
const workerRunGraceUntil=new Map();
async function workerAutomationPaused(workerId){
  try{
    const controller=await getControllerState();
    const pausedNow=controller?.paused===true||controller?.killed===true||String(controller?.ownerInteractionMode||'')==='READ_ONLY'||(controller?.utilityPausedWorkers||[]).includes(workerId);
    const previous=workerPauseObserved.get(workerId);
    workerPauseObserved.set(workerId,pausedNow);
    if(previous===true&&pausedNow===false){
      const now=Date.now(),nextContinueAt=now+randomDelay(CONTINUE_MIN_MS,CONTINUE_MAX_MS);
      workerRunGraceUntil.set(workerId,now+LOCAL_RUN_GRACE_MS);
      if(workerId==='NV02')saveNv02Continuity({...loadNv02Continuity(),pendingContinue:true,awaitingWorkStart:false,nextContinueAt,stalledChecks:0});
      else saveWorkerContinuity(workerId,{...loadWorkerContinuity(workerId),pendingContinue:true,awaitingWorkStart:false,nextContinueAt,stalledChecks:0});
      log('LOCAL_RUN_COMMAND_ARMED',{workerId,nextContinueAt});
    }
    return pausedNow;
  }catch(error){
    log('WORKER_AUTOMATION_PAUSE_CHECK_FAILED_CLOSED',{workerId,error:String(error?.message||error)});
    return true;
  }
}
async function withWorkerMutation(workerId,fn,purpose='CONTINUITY',ttlMs=30000){
  if(workerMutationBusy.has(workerId))return{ok:false,status:'MUTATION_LEASE_BUSY'};
  const lease=await acquireBridgeMutationLease(workerId,purpose,ttlMs);
  if(!lease)return{ok:false,status:'MUTATION_LEASE_BUSY'};
  workerMutationBusy.add(workerId);
  try{
    log('WORKER_LOCAL_MUTATION_ACQUIRED',{workerId,purpose,leaseId:lease.leaseId});
    return await fn(lease);
  }finally{
    workerMutationBusy.delete(workerId);
    await releaseBridgeMutationLease(workerId,lease);
    log('WORKER_LOCAL_MUTATION_RELEASED',{workerId,purpose,leaseId:lease.leaseId});
  }
}
async function genericWorkerEvent(workerId,event,data={}){
  log('WORKER_CONTINUITY_EVENT',{workerId,event,...data});
}
async function periodicReopenOrRearm(w,target,state,now,reason,status){
  try{
    const recovered=await reopenWorker(w,target,state,now,reason);
    bootFreshContextPending.add(w.id);
    return recovered;
  }catch(error){
    const deferred={...state,recoveryAttempts:0,recoveryBlockedUntil:now+15*60*1000,nextResetAt:nextWorkerResetAt(w.id,now),lastPhase:'STALLED'};
    saveWorkerContinuity(w.id,deferred);
    await genericWorkerEvent(w.id,'PERIODIC_RESTART_REARMED_AFTER_FAILURE',{status,reopenError:String(error?.message||error),nextResetAt:deferred.nextResetAt,recoveryBlockedUntil:deferred.recoveryBlockedUntil});
    return deferred;
  }
}
async function reopenWorker(w,target,state,now,reason,resumeUrl=''){
  if(Number(state.recoveryBlockedUntil)>now)return state;
  if(state.recoveryAttempts>=WORKER_RESET_MAX_ATTEMPTS){
    const blocked={...state,recoveryAttempts:0,recoveryBlockedUntil:now+15*60*1000,lastPhase:'STALLED'};
    saveWorkerContinuity(w.id,blocked);
    await genericWorkerEvent(w.id,'RECOVERY_BOUNDED_STOP',{reason,recoveryBlockedUntil:blocked.recoveryBlockedUntil});
    return blocked;
  }
  const resumeCandidate=String(resumeUrl||'').trim();
  const preserveAssignedChat=isAssignedWorkerChat(w,resumeCandidate);
  const freshUrl=preserveAssignedChat?resumeCandidate:String(w.homeUrl||'').trim();
  const checkpointed={...state,resumeUrl:preserveAssignedChat?freshUrl:'',recoveryAttempts:state.recoveryAttempts+1,lastPhase:'STALLED'};
  saveWorkerContinuity(w.id,checkpointed);
  await genericWorkerEvent(w.id,'RESET_CHECKPOINTED',{reason,freshUrl,preserveAssignedChat,recoveryAttempt:checkpointed.recoveryAttempts});
  const closeResult=await withWorkerMutation(w.id,async(lease)=>{
    await post(`/api/utility/workers/${w.id}/plan-refresh`,w.id,{reason,leaseOwnerId:lease.ownerId,leaseId:lease.leaseId});
    await closeWorker(w,target);
    return {ok:true,status:'WORKER_CLOSED_FOR_REOPEN'};
  },`WORKER_REOPEN_CLOSE:${reason}`,60000);
  if(closeResult?.status==='MUTATION_LEASE_BUSY'){
    const deferred={...checkpointed,recoveryBlockedUntil:now+5000};
    saveWorkerContinuity(w.id,deferred);
    return deferred;
  }

  await sleep(1200);
  let reopened=null,lastError=null;
  for(let attempt=1;attempt<=WORKER_RESET_MAX_ATTEMPTS;attempt+=1){
    try{
      await post(`/api/utility/workers/${w.id}/safe-recover`,w.id,{reason},120000);
      let replacement=null;
      for(let poll=0;poll<20;poll+=1){
        await sleep(750);
        try{
          const list=await targets(workerPort(w));
          replacement=await pruneDuplicates(w,list);
          if(replacement)break;
        }catch{}
      }
      if(!replacement)throw new Error('WORKER_REOPEN_TARGET_NOT_FOUND');
      if(freshUrl&&validWorkerUrl(w,freshUrl)&&replacement.url!==freshUrl){
        const freshResult=await withWorkerMutation(w.id,async()=>{
          await navigate(replacement,freshUrl);
          await sleep(1200);
          return {ok:true,status:'WORKER_FRESH_CONTEXT_OPENED'};
        },`WORKER_FRESH_CONTEXT:${reason}`,30000);
        if(freshResult?.status==='MUTATION_LEASE_BUSY')throw new Error('MUTATION_LEASE_BUSY');
      }
      reopened={ok:true,status:'WORKER_REOPENED',attempt,freshUrl};
      break;
    }catch(error){
      lastError=error;
      await sleep(attempt*1500);
    }
  }
  if(!reopened)throw lastError||new Error('WORKER_REOPEN_FAILED');
  const recovered={...checkpointed,recoveryAttempts:0,recoveryBlockedUntil:0,stalledChecks:0,workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:0,pendingContinue:true,awaitingWorkStart:false,modelCheckAttempted:false,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),nextPeriodicF5At:nextRandomAt(now,WORKER_F5_MIN_MS,WORKER_F5_MAX_MS),nextResetAt:nextWorkerResetAt(w.id,now),lastPhase:'STALLED'};
  saveWorkerContinuity(w.id,recovered);
  await genericWorkerEvent(w.id,'WORKER_REOPENED',{reason,freshUrl,preserveAssignedChat,nextResetAt:recovered.nextResetAt});
  return {...recovered,preserveAssignedChat};
}
async function maybeWorkerContinuity(w,target,ui){
  const runGraceUntil=Number(workerRunGraceUntil.get(w.id)||0);
  if(runGraceUntil>Date.now()){
    await genericWorkerEvent(w.id,'LOCAL_RUN_BACKGROUND_SUPPRESSED',{runGraceUntil});
    return;
  }
  if(runGraceUntil)workerRunGraceUntil.delete(w.id);
  const now=Date.now();
  let state=loadWorkerContinuity(w.id);
  const previousPhase=String(state.lastPhase||'STALLED');
  const phase=deriveWorkerPhase(ui||{},{workerId:w.id});
  state={...state,resumeUrl:'',lastPhase:phase};
  saveWorkerContinuity(w.id,state);

  if(await workerAutomationPaused(w.id)){
    await genericWorkerEvent(w.id,'AUTO_ACTION_PAUSED',{phase});
    return;
  }
  if(phase==='BLOCKED'){
    await genericWorkerEvent(w.id,'BLOCKED',{securityBlock:ui?.securityBlock||null});
    return;
  }
  let controller=null;
  try{controller=await getControllerState();}
  catch(error){
    await genericWorkerEvent(w.id,'LOCAL_ASSIGNMENT_STATE_UNAVAILABLE',{error:String(error?.message||error),continuity:'MAINTENANCE_ONLY'});
  }
  const activeAssignment=controller?activeLocalAssignment(controller,w.id):null;
  if(!activeAssignment){
    state={...state,pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0};
    saveWorkerContinuity(w.id,state);
    await genericWorkerEvent(w.id,'NO_ACTIVE_ASSIGNMENT_IDLE',{phase,url:ui?.url||null});
  }
  if(activeAssignment&&['DONE','BLOCKED','EXTERNAL_WAIT','READY_NO_ELIGIBLE_WORK','TIGERIQ_CHAT_ROTATE_READY'].includes(String(ui?.assistantTerminal||''))){
    const terminal={...state,pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,stalledChecks:0};
    saveWorkerContinuity(w.id,terminal);
    await genericWorkerEvent(w.id,'ASSISTANT_TERMINAL_WAIT',{jobId:activeAssignment.jobId,stage:activeAssignment.stage,terminal:ui?.assistantTerminal,url:ui?.url||null});
    return;
  }
  const wrongWorkerContext=!validWorkerUrl(w,ui?.url);
  if(wrongWorkerContext&&phase!=='STALLED'){
    await genericWorkerEvent(w.id,'WRONG_WORKER_CONTEXT',{url:ui?.url||null,expectedHost:expectedHost(w)});
    return;
  }
  if(wrongWorkerContext){
    await genericWorkerEvent(w.id,'WRONG_WORKER_CONTEXT_STALLED_RECOVERY',{url:ui?.url||null,expectedHost:expectedHost(w)});
  }
  if(bootFreshContextPending.has(w.id)&&phase!=='WORKING'){
    bootFreshContextPending.delete(w.id);
    const preserveAssignedContext=isAssignedWorkerChat(w,ui?.url);
    state={...state,resumeUrl:preserveAssignedContext?String(ui?.url||''):'',pendingContinue:Boolean(activeAssignment),awaitingWorkStart:false,nextContinueAt:activeAssignment?nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS):0,stalledChecks:0};
    saveWorkerContinuity(w.id,state);
    if(!preserveAssignedContext&&!isWorkerFreshContext(w,ui?.url)){
      const opened=await withWorkerMutation(w.id,async()=>{
        await navigate(target,String(w.homeUrl||''));
        await sleep(1200);
        return {ok:true,status:'BOOT_FRESH_CONTEXT_OPENED'};
      },'BOOT_FRESH_CONTEXT',30000);
      await genericWorkerEvent(w.id,opened?.status==='MUTATION_LEASE_BUSY'?'BOOT_FRESH_CONTEXT_DEFERRED':'BOOT_FRESH_CONTEXT_OPENED',{status:opened?.status||null,fromUrl:ui?.url||null,homeUrl:w.homeUrl});
      bootFreshContextPending.add(w.id);
      return;
    }
    if(w.id!=='NV02'&&state.modelCheckAttempted!==true){
      state={...state,modelCheckAttempted:true};
      saveWorkerContinuity(w.id,state);
      await genericWorkerEvent(w.id,'BOOT_MODEL_PROFILE_PRESERVED',{modelName:ui?.modelName||null,reasoningEffort:ui?.reasoningEffort||null,modelProfileStatus:ui?.modelProfileStatus||null});
    }    await genericWorkerEvent(w.id,preserveAssignedContext?'BOOT_ASSIGNED_CONTEXT_PRESERVED':'BOOT_FRESH_CONTEXT_READY',{homeUrl:w.homeUrl,url:ui?.url||null,modelCheckAttempted:state.modelCheckAttempted===true});
  }
  if(ui?.scrollToBottomVisible===true&&now>=Number(state.nextViewFollowAt||0)){
    const locallyBusy=workerMutationBusy.has(w.id);
    const followed=locallyBusy
      ? {ok:false,status:'VIEW_FOLLOW_LOCAL_BUSY'}
      : await scrollToBottom(target).catch(error=>({ok:false,status:'VIEW_FOLLOW_ERROR',error:String(error?.message||error)}));
    state=loadWorkerContinuity(w.id);
    const deferred=followed?.status==='VIEW_FOLLOW_LOCAL_BUSY';
    state={...state,nextViewFollowAt:deferred?now+5000:nextRandomAt(now,VIEW_FOLLOW_MIN_MS,VIEW_FOLLOW_MAX_MS)};
    saveWorkerContinuity(w.id,state);
    await genericWorkerEvent(w.id,deferred?'VIEW_FOLLOW_BOTTOM_DEFERRED':'VIEW_FOLLOW_BOTTOM',{status:followed?.status||null,pacingMs:followed?.pacingMs||null,nextViewFollowAt:state.nextViewFollowAt});
  }
  if(await maybeRecoverChatLoadError(w,target,ui,now))return;

  if(phase==='STALLED'&&Number(state.recoveryBlockedUntil||0)>now){
    return;
  }

  if(phase!=='WORKING'&&now>=Number(state.nextResetAt||0)){
    let prepared;
    try{
      prepared=await withWorkerMutation(w.id,()=>prepareWorkerForPlannedRestart(w,target,ui),'PERIODIC_PREPARE_RESTART',120000);
    }catch(error){
      const status=String(error?.message||error);
      if(!plannedRestartUiDeadStatus(status))throw error;
      await genericWorkerEvent(w.id,'PERIODIC_RESTART_UI_DEAD_FALLBACK',{status});
      await periodicReopenOrRearm(w,target,state,now,'PERIODIC_2_4H_RESET_UI_DEAD',status);
      return;
    }
    if(prepared?.status==='MUTATION_LEASE_BUSY'){
      saveWorkerContinuity(w.id,{...state,nextResetAt:now+5000});
      return;
    }
    if(!prepared?.ok){
      const status=String(prepared?.status||'MAINTENANCE_PREPARE_FAILED');
      if(plannedRestartUiDeadStatus(status)){
        await genericWorkerEvent(w.id,'PERIODIC_RESTART_UI_DEAD_FALLBACK',{status});
        await periodicReopenOrRearm(w,target,state,now,'PERIODIC_2_4H_RESET_UI_DEAD',status);
        return;
      }
      const deferred={...state,nextResetAt:now+5*60*1000};
      saveWorkerContinuity(w.id,deferred);
      await genericWorkerEvent(w.id,'PERIODIC_RESTART_PREPARE_FAILED',{status,nextResetAt:deferred.nextResetAt});
      return;
    }
    await reopenWorker(w,target,state,now,'PERIODIC_2_4H_RESET',isAssignedWorkerChat(w,prepared?.url)?prepared.url:'');
    bootFreshContextPending.add(w.id);
    return;
  }

  if(phase==='WORKING'&&Number(state.nextPeriodicF5At||0)<=now){
    const deferred={...state,nextPeriodicF5At:nextRandomAt(now,WORKER_F5_MIN_MS,WORKER_F5_MAX_MS)};
    saveWorkerContinuity(w.id,deferred);
    await genericWorkerEvent(w.id,'PERIODIC_F5_DEFERRED_WORKING',{nextPeriodicF5At:deferred.nextPeriodicF5At});
    return;
  }
  if(Number(state.nextPeriodicF5At||0)<=now){
    let refreshed;
    try{
      refreshed=await withWorkerMutation(w.id,async()=>{
        const fresh=await uiStateRaw(target).catch(()=>null);
        const freshPhase=deriveWorkerPhase(fresh||{},{workerId:w.id});
        const beforeUrl=fresh?.url||ui?.url||null,beforePhase=freshPhase||phase;
        const result=await reloadTarget(target);
        await sleep(1600);
        const after=await uiStateRaw(target).catch(()=>null);
        return {ok:true,status:result?.status||'RELOADED',beforeUrl,beforePhase,afterUrl:after?.url||null,afterPhase:deriveWorkerPhase(after||{},{workerId:w.id})};
      },'PERIODIC_F5_REFRESH',15000);
    }catch(error){
      const status=String(error?.message||error);
      if(/WORKER_UI_BUSY_OR_UNKNOWN|WORKER_ACTIVE_JOB|BROWSER_MUTATION_LEASE_BUSY/.test(status)){
        const deferred={...state,nextPeriodicF5At:now+30000};
        saveWorkerContinuity(w.id,deferred);
        await genericWorkerEvent(w.id,'PERIODIC_F5_DEFERRED_SAFE_BOUNDARY',{status,nextPeriodicF5At:deferred.nextPeriodicF5At});
        return;
      }
      const failed={...state,nextPeriodicF5At:now+5000,recoveryBlockedUntil:now+30000};
      saveWorkerContinuity(w.id,failed);
      await genericWorkerEvent(w.id,'PERIODIC_F5_FAILED',{status,nextPeriodicF5At:failed.nextPeriodicF5At});
      return;
    }
    const awaitingBeforeF5=state.awaitingWorkStart===true;
    const next={...state,
      nextPeriodicF5At:refreshed?.status==='MUTATION_LEASE_BUSY'?now+5000:nextRandomAt(now,WORKER_F5_MIN_MS,WORKER_F5_MAX_MS),
      pendingContinue:refreshed?.status==='MUTATION_LEASE_BUSY'?state.pendingContinue:(awaitingBeforeF5?false:true),
      awaitingWorkStart:refreshed?.status==='MUTATION_LEASE_BUSY'?state.awaitingWorkStart:awaitingBeforeF5,
      nextContinueAt:refreshed?.status==='MUTATION_LEASE_BUSY'?now+5000:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),
      workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:0
    };
    saveWorkerContinuity(w.id,next);
    await genericWorkerEvent(w.id,'PERIODIC_F5_REFRESH',{status:refreshed?.status||null,beforeUrl:refreshed?.beforeUrl||ui?.url||null,afterUrl:refreshed?.afterUrl||null,nextPeriodicF5At:next.nextPeriodicF5At,awaitingWorkStartPreserved:next.awaitingWorkStart===true});
    return;
  }

  if(phase==='WORKING'){
    if(now<Number(state.nextProgressCheckAt||0))return;
    const signature=String(ui?.activitySignature||'');
    const unchanged=Boolean(signature&&state.workingSignature===signature)?Number(state.workingUnchangedChecks||0)+1:0;
    const next={...state,awaitingWorkStart:false,awaitingWorkStartSince:0,workingSignature:signature,workingUnchangedChecks:unchanged,nextProgressCheckAt:now+WORKING_PROGRESS_CHECK_MS,stalledChecks:0};
    saveWorkerContinuity(w.id,next);
    await genericWorkerEvent(w.id,'WORKING_PROGRESS_CHECK',{workingUnchangedChecks:unchanged});
    if(unchanged>=MAX_WORKING_UNCHANGED_CHECKS){
      await genericWorkerEvent(w.id,'WORKING_LONG_RUNNING_NO_MUTATION',{workingUnchangedChecks:unchanged});
    }
    return;
  }

  if(phase==='READY'){
    if(!activeAssignment){
      const idle={...state,pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,stalledChecks:0,recoveryAttempts:0,recoveryBlockedUntil:0};
      saveWorkerContinuity(w.id,idle);
      return;
    }
    if(state.stalledChecks||state.recoveryAttempts||state.recoveryBlockedUntil){
      state={...state,stalledChecks:0,recoveryAttempts:0,recoveryBlockedUntil:0};
      saveWorkerContinuity(w.id,state);
      await genericWorkerEvent(w.id,'READY_RECOVERY_STATE_CLEARED');
    }
    if(state.awaitingWorkStart===true){
      if(!shouldRearmAwaitingWorkStart({phase,awaitingWorkStart:state.awaitingWorkStart,awaitingWorkStartSince:state.awaitingWorkStartSince,now})){
        // A READY observation alone is not an acknowledgement: do not resend until
        // WORKING has been observed, or the bounded acknowledgement window expires.
        return;
      }
      state=rearmAwaitingWorkStart(state,now);
      saveWorkerContinuity(w.id,state);
      await genericWorkerEvent(w.id,'READY_AWAITING_WORK_START_TIMEOUT_REARMED',{awaitingWorkStartSince:state.awaitingWorkStartSince,timeoutMs:AWAITING_WORK_START_TIMEOUT_MS});
    }
    if(state.pendingContinue!==true){
      state={...state,pendingContinue:true,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
      saveWorkerContinuity(w.id,state);
      await genericWorkerEvent(w.id,previousPhase==='WORKING'?'READY_AFTER_WORKING_ARMED':'READY_ROLE_LOOP_ARMED',{nextContinueAt:state.nextContinueAt});
      return;
    }
    if(state.pendingContinue!==true)return;
    if(now<Number(state.nextContinueAt||0))return;
    const selected=await chooseLocalContinuePrompt(w.id,state);
    const prompt=selected.prompt;
    const sent=await withWorkerMutation(w.id,()=>dispatch(target,prompt),'LOCAL_CONTINUITY_CONTINUE',30000);
    if(sent?.status==='MUTATION_LEASE_BUSY'){
      saveWorkerContinuity(w.id,{...state,nextContinueAt:now+5000});
      return;
    }
    if(!sent?.ok)throw new Error(sent?.status||'LOCAL_CONTINUE_DISPATCH_FAILED');
    const next={...state,coreJobId:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:now,lastPrompt:prompt,lastPhase:'WORKING',stalledChecks:0,recoveryAttempts:0,resumeUrl:'',workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:now+WORKING_PROGRESS_CHECK_MS,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
    saveWorkerContinuity(w.id,next);
    await genericWorkerEvent(w.id,'LOCAL_CONTINUE_DISPATCHED',{prompt,promptSource:selected.source,nextContinueAt:next.nextContinueAt,trigger:'START_OR_POST_F5'});
    return;
  }

  const stalledChecks=Math.min(MAX_STALLED_CHECKS,Number(state.stalledChecks||0)+1);
  const next={...state,stalledChecks,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
  saveWorkerContinuity(w.id,next);
  await genericWorkerEvent(w.id,'STALLED_CHECK',{stalledChecks});
  if(stalledChecks===2){
    const refreshed=await withWorkerMutation(w.id,()=>reloadTarget(target),'STALLED_RECOVERY',15000);
    const confirmAfter=Date.now()+STALLED_CONFIRM_GRACE_MS;
    const guarded={...next,recoveryBlockedUntil:confirmAfter};
    saveWorkerContinuity(w.id,guarded);
    await genericWorkerEvent(w.id,'STALLED_RELOAD',{status:refreshed?.status||null,confirmAfter});
  }else if(stalledChecks>=MAX_STALLED_CHECKS){
    await reopenWorker(w,target,next,now,'STALLED_3_CHECKS',isAssignedWorkerChat(w,ui?.url)?ui.url:'');
  }
}

function log(event,data={}){
  const line=JSON.stringify({ts:new Date().toISOString(),event,...data});
  fs.appendFileSync(LOG,line+'\n');
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
async function stabilityPace(random=Math.random){
  const delayMs=randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS,random);
  await sleep(delayMs);
  return delayMs;
}
function loadNv02MaintenanceTimerFloor(){
  let raw={};
  try{raw=JSON.parse(fs.readFileSync(NV02_MAINTENANCE_TIMER_STATE,'utf8'));}catch{}
  return{
    nextPeriodicF5At:Number(raw.nextPeriodicF5At)||0,
    nextRefreshAt:Number(raw.nextRefreshAt)||0
  };
}
function saveNv02MaintenanceTimerFloor(nextPeriodicF5At,nextRefreshAt){
  const prior=loadNv02MaintenanceTimerFloor();
  const durable={
    schemaVersion:'tigeriq.nv02.maintenance-timers.v1',
    nextPeriodicF5At:Math.max(Number(prior.nextPeriodicF5At)||0,Number(nextPeriodicF5At)||0),
    nextRefreshAt:Math.max(Number(prior.nextRefreshAt)||0,Number(nextRefreshAt)||0),
    updatedAt:new Date().toISOString()
  };
  const tmp=NV02_MAINTENANCE_TIMER_STATE+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(durable,null,2));
  fs.renameSync(tmp,NV02_MAINTENANCE_TIMER_STATE);
  return durable;
}
function loadNv02Continuity(){
  const now=Date.now();
  let raw={};
  try{raw=JSON.parse(fs.readFileSync(NV02_CONTINUITY_STATE,'utf8'));}catch{}
  const f5WindowVersion=4;
  const durableTimers=loadNv02MaintenanceTimerFloor();
  const rawNextPeriodicF5At=Number(raw.nextPeriodicF5At)||nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS);
  const rawNextRefreshAt=Number(raw.nextRefreshAt)||nextRandomAt(now,REFRESH_MIN_MS,REFRESH_MAX_MS);
  let nextPeriodicF5At=Math.max(rawNextPeriodicF5At,Number(durableTimers.nextPeriodicF5At)||0);
  let nextRefreshAt=Math.max(rawNextRefreshAt,Number(durableTimers.nextRefreshAt)||0);
  const f5TimerRegressed=Boolean(durableTimers.nextPeriodicF5At&&rawNextPeriodicF5At<durableTimers.nextPeriodicF5At);
  const refreshTimerRegressed=Boolean(durableTimers.nextRefreshAt&&rawNextRefreshAt<durableTimers.nextRefreshAt);
  if(f5TimerRegressed||refreshTimerRegressed){
    log('NV02_MAINTENANCE_TIMER_REGRESSION_BLOCKED',{
      rawNextPeriodicF5At,guardedNextPeriodicF5At:nextPeriodicF5At,
      rawNextRefreshAt,guardedNextRefreshAt:nextRefreshAt
    });
  }
  if(!nv02MaintenanceTimerFloorInitialized){
    nv02MaintenanceTimerFloorInitialized=true;
    saveNv02MaintenanceTimerFloor(nextPeriodicF5At,nextRefreshAt);
  }
  const workingRecheckAt=Number(raw.workingRecheckAt)||0;
  const bootChanged=Boolean(BOOT_ID&&String(raw.bootId||'')!==BOOT_ID);
  let persistBootSchedule=Number(raw.f5WindowVersion)!==f5WindowVersion||f5TimerRegressed||refreshTimerRegressed||bootChanged;
  if(!nv02BootF5ScheduleInitialized){
    nv02BootF5ScheduleInitialized=true;
    if(bootChanged&&nextPeriodicF5At<=now){
      const previousNextPeriodicF5At=nextPeriodicF5At;
      nextPeriodicF5At=nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS);
      persistBootSchedule=true;
      log('NV02_F5_TIMER_REBASED_AFTER_OS_REBOOT',{previousNextPeriodicF5At,nextPeriodicF5At,bootId:BOOT_ID});
    }
  }
  if(!nv02BootRefreshScheduleInitialized){
    nv02BootRefreshScheduleInitialized=true;
    if(bootChanged&&nextRefreshAt<=now){
      const previousNextRefreshAt=nextRefreshAt;
      nextRefreshAt=nextRandomAt(now,REFRESH_MIN_MS,REFRESH_MAX_MS);
      persistBootSchedule=true;
      log('NV02_REFRESH_TIMER_REBASED_AFTER_OS_REBOOT',{previousNextRefreshAt,nextRefreshAt,bootId:BOOT_ID});
    }
  }
  const state={
    bootId:BOOT_ID||String(raw.bootId||''),
    nextContinueAt:Number(raw.nextContinueAt)||nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),
    nextPeriodicF5At,
    f5WindowVersion,
    nextViewFollowAt:Number(raw.nextViewFollowAt)||nextRandomAt(now,VIEW_FOLLOW_MIN_MS,VIEW_FOLLOW_MAX_MS),
    nextRefreshAt,
    stalledChecks:Number(raw.stalledChecks)||0,
    lastPrompt:String(raw.lastPrompt||''),
    pendingContinue:Boolean(raw.pendingContinue),
    awaitingWorkStart:Boolean(raw.awaitingWorkStart),
    awaitingWorkStartSince:Number(raw.awaitingWorkStartSince)||0,
    dispatchesInChat:Number(raw.dispatchesInChat)||0,
    chatStartedAt:Number(raw.chatStartedAt)||now,
    lastPhase:String(raw.lastPhase||'STALLED'),
    workingSignature:String(raw.workingSignature||''),
    workingUnchangedChecks:Number(raw.workingUnchangedChecks)||0,
    workingRecheckAt,
    nextProgressCheckAt:Number(raw.nextProgressCheckAt)||0,
    verifiedChatUrl:String(raw.verifiedChatUrl||''),
    resumeChatUrl:'', // legacy conversation pointers are intentionally discarded
    modelVerifiedAt:String(raw.modelVerifiedAt||''),
    modelCheckBlockedUntil:Number(raw.modelCheckBlockedUntil)||0,
    postF5RecoveryPending:Boolean(raw.postF5RecoveryPending),
    postF5StableSince:Number(raw.postF5StableSince)||0,
    rotationRetryAt:Number(raw.rotationRetryAt)||0,
    crashResumePending:Boolean(raw.crashResumePending),
    crashResumeUrl:String(raw.crashResumeUrl||''),
    chatLoadRecoveryStage:Number(raw.chatLoadRecoveryStage)||0,
    chatLoadBlockedUntil:Number(raw.chatLoadBlockedUntil)||0,
    chatLoadClearCandidateAt:Number(raw.chatLoadClearCandidateAt)||0,
    chatConnectingSince:Number(raw.chatConnectingSince)||0,
    idleState:fs.existsSync(NV02_IDLE_MARKER)?'READY_NO_ELIGIBLE_WORK':String(raw.idleState||''),
    nextIdleWakeAt:Number(raw.nextIdleWakeAt)||0,
    lastIdleMarkerSignature:String(raw.lastIdleMarkerSignature||''),
    idleWakeBaselineSignature:String(raw.idleWakeBaselineSignature||''),
  };
  if(persistBootSchedule)saveNv02Continuity(state);
  return state;
}
function applyNv02DurableVerifiedModelProfile(ui){
  if(!ui||ui.modelExact===true)return ui;
  if(ui.securityBlock||ui.authRequired||ui.chatLoadError||ui.connectionPending)return ui;
  if(ui.modelControlPresent!==true||ui.reasoningEffort!=='Low')return ui;
  const state=loadNv02Continuity();
  if(!state.modelVerifiedAt||!isNv02ProjectContext(ui.url))return ui;
  const exact={...ui,modelProfileStatus:'MODEL_PROFILE_VERIFIED',modelName:'GPT-6',reasoningEffort:'Low',modelReady:true,modelExact:true,verifiedAt:state.modelVerifiedAt,blockedReason:null};
  exact.uiPhase=(exact.chatLoadError||exact.connectionPending)?'STALLED':exact.uiBusy?'WORKING':exact.uiReady?'READY':'STALLED';
  return exact;
}
function saveNv02Continuity(state){
  const durableTimers=saveNv02MaintenanceTimerFloor(state.nextPeriodicF5At,state.nextRefreshAt);
  const guardedState={
    ...state,
    nextPeriodicF5At:Math.max(Number(state.nextPeriodicF5At)||0,durableTimers.nextPeriodicF5At),
    nextRefreshAt:Math.max(Number(state.nextRefreshAt)||0,durableTimers.nextRefreshAt),
    updatedAt:new Date().toISOString()
  };
  const tmp=NV02_CONTINUITY_STATE+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(guardedState,null,2));
  fs.renameSync(tmp,NV02_CONTINUITY_STATE);
}

function auth(workerId,json=false){
  const h={'x-tigeriq-binding-version':BINDING};
  if(json) h['content-type']='application/json; charset=utf-8';
  if(workerId==='NV02'){if(!NV02_TOKEN)throw new Error('NV02_WORKER_TOKEN_REQUIRED');h['x-tigeriq-worker-token']=NV02_TOKEN;}
  return h;
}
function workerPort(w){return Number(w.debugPort||({NV02:9222,NV03:9223,NV04:9224}[w.id]));}
function expectedHost(w){return new URL(w.homeUrl).hostname;}
class Rpc{
  constructor(url){this.url=url;this.ws=null;this.seq=0;this.wait=new Map();}
  async open(timeout=4000){
    this.ws=new WebSocket(this.url);
    await new Promise((ok,fail)=>{
      let settled=false;
      const timer=setTimeout(()=>{
        if(settled)return;
        settled=true;
        try{this.ws?.close();}catch{}
        fail(new Error('CDP_OPEN_TIMEOUT'));
      },timeout);
      this.ws.onopen=()=>{
        if(settled)return;
        settled=true;clearTimeout(timer);ok();
      };
      this.ws.onerror=()=>{
        if(settled)return;
        settled=true;clearTimeout(timer);fail(new Error('CDP_OPEN_ERROR'));
      };
    });
    this.ws.onmessage=(e)=>{
      const m=JSON.parse(e.data);
      if(!m.id||!this.wait.has(m.id)) return;
      const q=this.wait.get(m.id);this.wait.delete(m.id);clearTimeout(q.timer);
      m.error?q.fail(new Error(JSON.stringify(m.error))):q.ok(m.result);
    };
  }
  call(method,params={},timeout=6000){
    return new Promise((ok,fail)=>{
      const id=++this.seq;
      const timer=setTimeout(()=>{this.wait.delete(id);fail(new Error(`CDP_TIMEOUT:${method}`));},timeout);
      this.wait.set(id,{ok,fail,timer});
      this.ws.send(JSON.stringify({id,method,params}));
    });
  }
  close(){try{this.ws?.close();}catch{}}
}

async function targets(port){
  const r=await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(2500)});
  if(!r.ok) throw new Error(`CDP_LIST_${r.status}`);
  return r.json();
}
async function browserRpc(port){
  const v=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(2500)}).then(r=>r.json());
  const rpc=new Rpc(v.webSocketDebuggerUrl);await rpc.open();return rpc;
}
async function pageRpc(target){const rpc=new Rpc(target.webSocketDebuggerUrl);await rpc.open();return rpc;}

function pageTargetsFor(w,list){
  const host=expectedHost(w);
  return list.filter(t=>t.type==='page'&&(()=>{try{return new URL(t.url).hostname===host}catch{return false}})());
}
const duplicateObservationSignature=new Map();
function sameWorkerLocation(a,b){
  try{
    const x=new URL(String(a||'')),y=new URL(String(b||''));
    return x.origin===y.origin&&x.pathname===y.pathname;
  }catch{return false}
}
function preferredWorkerUrl(w){
  return String(w.homeUrl||'').trim();
}
async function pruneDuplicates(w,list){
  const pages=pageTargetsFor(w,list);if(pages.length<=1)return pages[0]||null;
  const preferredUrl=preferredWorkerUrl(w);
  const homePath=(()=>{try{return new URL(w.homeUrl).pathname}catch{return''}})();
  const keep=pages.find(t=>sameWorkerLocation(t.url,preferredUrl))
    ||pages.find(t=>{try{return /\/c\//.test(new URL(t.url).pathname)}catch{return false}})
    ||pages.find(t=>{try{return new URL(t.url).pathname===homePath}catch{return false}})
    ||pages[0];
  const signature=pages.map(t=>t.id).sort().join(',')+'|'+keep.id;
  if(duplicateObservationSignature.get(w.id)!==signature){
    duplicateObservationSignature.set(w.id,signature);
    log('DUPLICATE_TABS_OBSERVED',{workerId:w.id,count:pages.length,kept:keep.id,keptUrl:keep.url,preferredUrl:preferredUrl||null});
  }
  return keep;
}
async function pruneNv03DuplicateTabs(w,list,keep,ui){
  if(w.id!=='NV03'||!keep||ui?.uiBusy===true)return;
  const pages=pageTargetsFor(w,list);
  const extras=pages.filter(t=>t.id!==keep.id);
  if(!extras.length)return;
  const pruned=await withWorkerMutation(w.id,async()=>{
    const rpc=await browserRpc(workerPort(w));
    let closed=0;
    try{
      for(const target of extras){
        const result=await rpc.call('Target.closeTarget',{targetId:target.id},4000).catch(()=>null);
        if(result?.success!==false)closed+=1;
      }
    }finally{rpc.close();}
    return{ok:true,status:'DUPLICATES_PRUNED',closed};
  },'DUPLICATE_TAB_PRUNE',15000);
  if(pruned?.status==='MUTATION_LEASE_BUSY')return;
  duplicateObservationSignature.delete(w.id);
  log('DUPLICATE_TABS_PRUNED',{workerId:w.id,kept:keep.id,keptUrl:keep.url,closed:Number(pruned?.closed||0)});
}

async function windowIdFor(port,targetId){
  const b=await browserRpc(port);
  try{return (await b.call('Browser.getWindowForTarget',{targetId})).windowId;}
  finally{b.close();}
}
const ASSISTANT_TERMINAL_DETECTOR=detectWorkerAssistantTerminal.toString();
const UI_EXPR=`(()=>{const detectAssistantTerminal=${ASSISTANT_TERMINAL_DETECTOR};
  const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
  const sels=location.hostname==='chatgpt.com'
    ? ['#prompt-textarea','div[contenteditable="true"][data-lexical-editor="true"]','[contenteditable="true"][role="textbox"]','textarea']
    : ['rich-textarea .ql-editor[contenteditable="true"]','.ql-editor[contenteditable="true"]','[contenteditable="true"][role="textbox"]','textarea'];
  const composer=sels.flatMap(s=>[...document.querySelectorAll(s)]).find(vis)||null;
  const projectDraftLabels=['thay đổi dự án: tigeriq ai lab','change project: tigeriq ai lab'];
  const projectDraftReady=location.hostname==='chatgpt.com'&&[...document.querySelectorAll('button,[role="button"]')].some(e=>vis(e)&&projectDraftLabels.includes((e.getAttribute('aria-label')||'').trim().toLowerCase()));
  const authRouteRequired=location.hostname==='chatgpt.com'&&/^\\/auth\\/(?:login|signin)(?:\\/|$)/i.test(location.pathname);
  const authRequired=authRouteRequired||[...document.querySelectorAll('button,a')].some(e=>vis(e)&&/^(đăng nhập|sign in|log in)$/i.test((e.textContent||'').trim()));
  const stop=[...document.querySelectorAll('button[data-testid="stop-button"],button[aria-label*="Stop" i],button[aria-label*="Dừng" i],button[aria-label*="Ngừng" i]')].find(vis)||null;
  const activityBusy=[...document.querySelectorAll('button,[role="button"],[aria-live]')].find(e=>vis(e)&&/(^|\\s)(đang suy nghĩ|thinking|generating|đang tạo)(\\s|$)/i.test((e.getAttribute('aria-label')||e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim()))||null;
  const send=composer?[...document.querySelectorAll('button[data-testid="send-button"],button[data-testid="composer-submit-button"],button[type="submit"],button[aria-label*="Gửi" i],button[aria-label*="Send" i]')].find(e=>vis(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true')||null:null;
  const scroll=[...document.querySelectorAll('button,[role="button"]')].find(e=>vis(e)&&/^(cuộn xuống cuối|scroll to bottom|jump to bottom)$/i.test((e.getAttribute('aria-label')||e.textContent||'').trim()))||null;
  let securityBlock=null;
  if(document.querySelector('iframe[src*="captcha" i],iframe[src*="challenge" i],[class*="captcha" i],[id*="captcha" i]')) securityBlock='BLOCKED_CAPTCHA';
  const txt=[...document.querySelectorAll('[role="alert"],[role="dialog"],[data-testid*="toast" i]')].slice(0,30).map(e=>(e.textContent||'').toLowerCase()).join(' ');
  const checks=[['rate limit','BLOCKED_RATE_LIMIT'],['too many requests','BLOCKED_RATE_LIMIT'],['suspicious activity','BLOCKED_SUSPICIOUS_ACTIVITY'],['unusual activity','BLOCKED_SUSPICIOUS_ACTIVITY'],['verify your identity','BLOCKED_REAUTH'],['verify it’s you','BLOCKED_REAUTH'],['xác minh danh tính','BLOCKED_REAUTH']];
  if(!securityBlock&&authRouteRequired) securityBlock='BLOCKED_REAUTH';
  if(!securityBlock) for(const [n,s] of checks){if(txt.includes(n)){securityBlock=s;break;}}
  const pageText=String(document.body?.innerText||'').replace(/\s+/g,' ').trim();
  const chatRetry=[...document.querySelectorAll('button,[role="button"]')].find(e=>vis(e)&&/^(retry|thử lại)$/i.test((e.innerText||e.textContent||e.getAttribute('aria-label')||'').trim()))||null;
  const responseInterrupted=location.hostname==='chatgpt.com'&&/(luồng phản hồi bị gián đoạn|response stream (?:was )?interrupted|stream interrupted|response interrupted|error (?:while )?generating (?:a )?response|lỗi khi tạo phản hồi)/i.test(pageText);
  const responseContinue=responseInterrupted?[...document.querySelectorAll('button,[role="button"]')].find(e=>vis(e)&&/^(continue generating|continue response|continue|tiếp tục tạo|tiếp tục phản hồi|tiếp tục)$/i.test((e.innerText||e.textContent||e.getAttribute('aria-label')||'').trim()))||null:null;
  const retryContext=(()=>{let e=chatRetry||responseContinue;const parts=[];for(let i=0;i<6&&e;i+=1,e=e.parentElement){const text=String(e.innerText||e.textContent||'').replace(/\s+/g,' ').trim();if(text&&text.length<=800&&!parts.includes(text))parts.push(text);}return parts.join(' | ')})();
  const conversationLoadError=/(không thể tải cuộc hội thoại chatgpt này|unable to load (?:this )?(?:chatgpt )?conversation|failed to load (?:this )?(?:chatgpt )?conversation)/i.test(pageText);
  const requestTimeoutError=Boolean(chatRetry)&&/(yêu cầu (?:đã )?hết thời gian chờ|đã hết thời gian chờ gửi tin nhắn|request (?:has )?timed out|request timeout|timed out (?:while )?sending)/i.test(retryContext+' | '+pageText);
  const connectionPending=location.hostname==='chatgpt.com'&&/(^|\\s)(đang kết nối\\.\\.\\.|connecting\\.\\.\\.)(\\s|$)/i.test(pageText);
  const chatLoadError=location.hostname==='chatgpt.com'&&Boolean(conversationLoadError||requestTimeoutError||responseInterrupted);
  const reasoningControls=location.hostname==='chatgpt.com'?[...document.querySelectorAll('button,[role="button"]')].filter(e=>{if(!vis(e))return false;const hint=String((e.getAttribute('aria-label')||'')+' '+(e.getAttribute('title')||''));const isPicker=e.matches('button.__composer-pill[aria-haspopup="menu"]')||e.hasAttribute('data-selected-reasoning-effort')||/chọn mô hình chatgpt|choose.*model|model selector/i.test(hint);if(!isPicker)return false;const label=String((e.innerText||e.textContent||'')).replace(/\\s+/g,' ').trim();return e.hasAttribute('data-selected-reasoning-effort')||/(?:tức thì|instant|thấp|low|vừa|tiêu chuẩn|medium|standard|cao|high|nhanh|fast|tự động|auto|5\\.6|gpt-6)/i.test(label)}):[];
  const reasoningControl=reasoningControls.length===1?reasoningControls[0]:null;
  const latestModelNode=location.hostname==='chatgpt.com'?[...document.querySelectorAll('[data-message-author-role="assistant"][data-message-model-slug]')].filter(vis).at(-1):null;
  const modelSlug=String(latestModelNode?.getAttribute('data-message-model-slug')||'').trim();
  const modelControl=reasoningControl;
  const modelLabel=String((reasoningControl?.getAttribute('aria-label')||'')+' '+(reasoningControl?.getAttribute('title')||'')+' '+(reasoningControl?.innerText||reasoningControl?.textContent||'')).replace(/\s+/g,' ').trim();
  const isLegacy56=/(?:^|\s)5\\.6(?:\s|$)/i.test(modelLabel)||(!reasoningControl&&/^gpt-5-6/i.test(modelSlug));
  const modelName=reasoningControl?(isLegacy56?'GPT-5.6 Sol':'GPT-6'):null;
  const effortAttr=String(reasoningControl?.getAttribute('data-selected-reasoning-effort')||'').trim().toLowerCase();
  const reasoningEffort=(effortAttr==='none'||effortAttr==='low'||/(?:^|\s)(?:low|thấp|instant|tức thì)(?:\s|$)/i.test(modelLabel))
    ?'Low'
    :(effortAttr==='medium'||/(?:^|\s)(?:medium|vừa|tiêu chuẩn|standard)(?:\s|$)/i.test(modelLabel))
      ?'Medium'
      :(effortAttr==='high'||/(?:^|\s)(?:high|cao)(?:\s|$)/i.test(modelLabel))
        ?'High'
        :null;
  const modelExact=location.hostname!=='chatgpt.com'||Boolean(reasoningControl&&modelName==='GPT-6'&&reasoningEffort==='Low');
  const modelReady=modelExact;
  const modelProfileStatus=modelExact?'MODEL_PROFILE_VERIFIED':'MODEL_PROFILE_BLOCKED';
  const blockedReason=modelExact?null:(!reasoningControl?'REASONING_CONTROL_NOT_EXACT_OR_UNIQUE':modelName!=='GPT-6'?'MODEL_NOT_GPT_6':'REASONING_NOT_LOW');
  const verifiedAt=modelExact?new Date().toISOString():null;
  const uiBusy=location.hostname==='chatgpt.com'?Boolean(stop):Boolean(stop||activityBusy);
  const activityRoot=activityBusy?.closest?.('.block-BQZwFn')||activityBusy?.parentElement||null;
  const activityText=String(activityRoot?.innerText||activityRoot?.textContent||'').replace(/\s+/g,' ').trim();
  const assistantNodes=[...document.querySelectorAll('[data-message-author-role="assistant"],[data-content-search-unit-key$=":assistant"],model-response-content')].filter(vis);
  const assistantTextRaw=String(assistantNodes.at(-1)?.innerText||assistantNodes.at(-1)?.textContent||'').trim();
  const assistantText=assistantTextRaw.replace(/\s+/g,' ').trim();
  const assistantResultTail=assistantTextRaw.slice(-4000);
  const progressText=(assistantText+'|'+activityText).trim();
  let activityHash=0;for(let i=0;i<progressText.length;i+=1)activityHash=((activityHash*31)+progressText.charCodeAt(i))>>>0;
  const activitySignature=uiBusy?(String(progressText.length)+':'+String(activityHash)):'';
  const assistantSignature=String(assistantNodes.length)+':'+String(assistantText.length)+':'+String(activityHash);
  const assistantTerminal=detectAssistantTerminal(assistantTextRaw);
  const uiReady=document.readyState==='complete'&&!!composer&&!authRequired;
  const uiPhase=securityBlock?'BLOCKED':(chatLoadError||connectionPending)?'STALLED':uiBusy?'WORKING':uiReady&&modelReady?'READY':'STALLED';
  return {
    uiReady,uiPhase,composerReady:Boolean(composer),sendReady:Boolean(send),stopVisible:Boolean(stop),activityBusyVisible:Boolean(activityBusy),
    scrollToBottomVisible:Boolean(scroll),authRequired,uiBusy,securityBlock,chatLoadError,connectionPending,chatRetryReady:Boolean(chatRetry),responseInterrupted,responseContinueReady:Boolean(responseContinue),
    modelControlPresent:Boolean(modelControl),modelProfileStatus,modelName,reasoningEffort,modelReady,modelExact,verifiedAt,blockedReason,activitySignature,assistantSignature,assistantTerminal,assistantResultTail,projectDraftReady,
    title:document.title,url:location.href,readyState:document.readyState,bodyChildren:document.body?.children?.length||0
  };
})()`;

async function uiStateRaw(target){
  let lastError=null;
  for(let attempt=1;attempt<=3;attempt+=1){
    const p=await pageRpc(target);
    try{
      const evaluated=await p.call('Runtime.evaluate',{expression:UI_EXPR,returnByValue:true});
      const remote=evaluated?.result;
      if(evaluated?.exceptionDetails){
        const description=String(evaluated.exceptionDetails?.exception?.description||evaluated.exceptionDetails?.text||'RUNTIME_EVALUATE_EXCEPTION');
        lastError=new Error('UI_STATE_EVALUATE_EXCEPTION:'+description);
      }else if(remote&&Object.prototype.hasOwnProperty.call(remote,'value')&&remote.value&&typeof remote.value==='object'){
        if(attempt>1)log('UI_STATE_RECOVERED_AFTER_RETRY',{attempt,url:String(remote.value.url||target?.url||'')});
        return remote.value;
      }else{
        lastError=new Error('UI_STATE_VALUE_UNAVAILABLE:'+String(remote?.type||'UNKNOWN'));
      }
    }catch(error){
      lastError=error;
    }finally{p.close();}
    log('UI_STATE_READ_RETRY',{attempt,targetId:target?.id||null,targetUrl:target?.url||null,error:String(lastError?.message||lastError)});
    if(attempt<3)await sleep(250*attempt);
  }
  throw lastError||new Error('UI_STATE_READ_FAILED');
}
async function uiState(target){
  const raw=await uiStateRaw(target);
  return applyNv02DurableVerifiedModelProfile(applyNv02VerifiedModelProfile(raw));
}
async function evalPage(target,expression){
  const p=await pageRpc(target);
  try{return (await p.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;}
  finally{p.close();}
}
function chatLoadRetryExpr(){
  return `(()=>{const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};const pageText=String(document.body?.innerText||'').replace(/\\s+/g,' ').trim();const interrupted=/(luồng phản hồi bị gián đoạn|response stream (?:was )?interrupted|stream interrupted|response interrupted|error (?:while )?generating (?:a )?response|lỗi khi tạo phản hồi)/i.test(pageText);const pattern=interrupted?/^(retry|thử lại|continue generating|continue response|continue|tiếp tục tạo|tiếp tục phản hồi|tiếp tục)$/i:/^(retry|thử lại)$/i;const b=[...document.querySelectorAll('button,[role="button"]')].find(e=>vis(e)&&pattern.test((e.innerText||e.textContent||e.getAttribute('aria-label')||'').trim()));if(!b)return{ok:false,status:interrupted?'CHAT_INTERRUPTED_CONTINUE_NOT_FOUND':'CHAT_LOAD_RETRY_NOT_FOUND'};b.click();return{ok:true,status:interrupted?'CHAT_INTERRUPTED_CONTINUE_CLICKED':'CHAT_LOAD_RETRY_CLICKED'}})()`;
}
function loadContinuityFor(w){return w.id==='NV02'?loadNv02Continuity():loadWorkerContinuity(w.id);}
function saveContinuityFor(w,state){if(w.id==='NV02')saveNv02Continuity(state);else saveWorkerContinuity(w.id,state);}
async function continuityEventFor(w,event,data={}){if(w.id==='NV02')await continuityEvent(event,data);else await genericWorkerEvent(w.id,event,data);}
async function withWorkerUiMutation(w,fn,purpose,ttlMs=30000){
  return w.id==='NV02'?withNv02Mutation(fn,purpose,ttlMs):withWorkerMutation(w.id,fn,purpose,ttlMs);
}
async function clearChatLoadRecovery(w,state,event,data={}){
  const clean={...state,chatLoadRecoveryStage:0,chatLoadBlockedUntil:0,chatLoadClearCandidateAt:0,chatConnectingSince:0};
  saveContinuityFor(w,clean);
  await continuityEventFor(w,event,data);
  return clean;
}
function chatLoadStableUi(ui){
  return Boolean(ui&&!ui.chatLoadError&&!ui.connectionPending&&!ui.authRequired&&!ui.securityBlock&&(ui.uiBusy===true||ui.composerReady===true));
}
async function maybeRecoverChatLoadError(w,target,ui,now=Date.now()){
  let state=loadContinuityFor(w);
  if(ui?.connectionPending&&!ui?.chatLoadError){
    const since=Number(state.chatConnectingSince||0)||now;
    if(!Number(state.chatConnectingSince||0)){
      state={...state,chatConnectingSince:since};
      saveContinuityFor(w,state);
      await continuityEventFor(w,'CHAT_CONNECTING_OBSERVED',{url:ui?.url||null,since});
    }
    if(now-since<90_000)return true;
    if(Number(state.chatLoadRecoveryStage||0)===0){
      state={...state,chatLoadRecoveryStage:1,chatConnectingSince:since};
      saveContinuityFor(w,state);
      await continuityEventFor(w,'CHAT_CONNECTING_STALE_ESCALATED',{url:ui?.url||null,stalledMs:now-since,nextRecovery:'F5'});
    }
    ui={...ui,chatLoadError:true,chatRetryReady:false};
  }else if(!ui?.chatLoadError&&Number(state.chatConnectingSince||0)>0){
    state={...state,chatConnectingSince:0};
    saveContinuityFor(w,state);
  }
  if(!ui?.chatLoadError){
    const recoveryActive=Number(state.chatLoadRecoveryStage||0)>0||Number(state.chatLoadBlockedUntil||0)>0||Number(state.chatLoadClearCandidateAt||0)>0;
    if(!recoveryActive)return false;
    if(!chatLoadStableUi(ui)){
      if(Number(state.chatLoadClearCandidateAt||0)>0){
        state={...state,chatLoadClearCandidateAt:0};
        saveContinuityFor(w,state);
      }
      await continuityEventFor(w,'CHAT_LOAD_RECOVERY_WAITING_STABLE_UI',{url:ui?.url||null,phase:ui?.uiPhase||null});
      return true;
    }
    const candidateAt=Number(state.chatLoadClearCandidateAt||0);
    if(!candidateAt){
      state={...state,chatLoadClearCandidateAt:now};
      saveContinuityFor(w,state);
      await continuityEventFor(w,'CHAT_LOAD_RECOVERY_STABLE_CANDIDATE',{url:ui?.url||null});
      return true;
    }
    if(now-candidateAt<5000)return true;
    await clearChatLoadRecovery(w,state,'CHAT_LOAD_RECOVERED_STABLE',{url:ui?.url||null,stableMs:now-candidateAt});
    return false;
  }
  const candidateAtDuringError=Number(state.chatLoadClearCandidateAt||0);
  if(candidateAtDuringError>0){
    const candidateAgeMs=Math.max(0,now-candidateAtDuringError);
    if(candidateAgeMs<15_000){
      await continuityEventFor(w,'CHAT_LOAD_STABLE_CANDIDATE_TRANSIENT_ERROR',{url:ui?.url||null,candidateAgeMs,confirmWindowMs:15_000});
      return true;
    }
    state={...state,chatLoadClearCandidateAt:0};
    saveContinuityFor(w,state);
    await continuityEventFor(w,'CHAT_LOAD_STABLE_CANDIDATE_EXPIRED',{url:ui?.url||null,candidateAgeMs});
  }
  if(now<Number(state.chatLoadBlockedUntil||0)){
    await continuityEventFor(w,'CHAT_UNLOADABLE_BACKOFF',{url:ui?.url||null,blockedUntil:state.chatLoadBlockedUntil});
    return true;
  }
  const stage=Number(state.chatLoadRecoveryStage||0);
  if(stage===0){
    const result=await withWorkerUiMutation(w,()=>evalPage(target,chatLoadRetryExpr()),'CHAT_LOAD_RETRY',15000);
    await sleep(2200);
    const after=await uiStateRaw(target).catch(()=>null);
    if(chatLoadStableUi(after)){
      const candidate={...state,chatLoadRecoveryStage:1,chatLoadClearCandidateAt:Date.now()};
      saveContinuityFor(w,candidate);
      await continuityEventFor(w,'CHAT_LOAD_RETRY_STABLE_CANDIDATE',{url:after?.url||null});
      return true;
    }
    state={...state,chatLoadRecoveryStage:1};
    saveContinuityFor(w,state);
    await continuityEventFor(w,'CHAT_LOAD_RETRY_EXHAUSTED',{status:result?.status||null,url:ui?.url||null});
    return true;
  }
  if(stage===1){
    const result=await withWorkerUiMutation(w,()=>reloadTarget(target),'CHAT_LOAD_F5',20000);
    await sleep(2500);
    const after=await uiStateRaw(target).catch(()=>null);
    if(chatLoadStableUi(after)){
      const candidate={...state,chatLoadRecoveryStage:2,chatLoadClearCandidateAt:Date.now()};
      saveContinuityFor(w,candidate);
      await continuityEventFor(w,'CHAT_LOAD_F5_STABLE_CANDIDATE',{url:after?.url||null});
      return true;
    }
    state={...state,chatLoadRecoveryStage:2};
    saveContinuityFor(w,state);
    await continuityEventFor(w,'CHAT_LOAD_F5_EXHAUSTED',{status:result?.status||null,url:ui?.url||null});
    return true;
  }
  if(stage===2){
    if(w.id==='NV02'&&hasCurrentNv02Chat(ui?.url)){
      const checkpoint={...state,chatLoadRecoveryStage:3,resumeChatUrl:String(ui?.url||''),chatLoadClearCandidateAt:0};
      saveContinuityFor(w,checkpoint);
      await continuityEventFor(w,'CHAT_LOAD_DURABLE_CHECKPOINT',{url:ui?.url||null,assistantSignature:ui?.assistantSignature||null});
      const rotated=await rotateNv02ToFreshChat(target,checkpoint,'CHAT_LOAD_ERROR',{idle:false});
      if(rotated?.ok){
        await clearChatLoadRecovery(w,loadNv02Continuity(),'CHAT_LOAD_ARCHIVE_RECOVERED',{url:ui?.url||null,status:rotated.status});
        return true;
      }
      const retryAt=Date.now()+60_000;
      state={...loadNv02Continuity(),chatLoadRecoveryStage:0,chatLoadBlockedUntil:retryAt,chatLoadClearCandidateAt:0};
      saveContinuityFor(w,state);
      await continuityEventFor(w,'CHAT_LOAD_ARCHIVE_RECOVERY_DEFERRED',{url:ui?.url||null,status:rotated?.status||null,blockedUntil:retryAt});
      return true;
    }
    state={...state,chatLoadRecoveryStage:3};
    saveContinuityFor(w,state);
    if(w.id==='NV02'){
      await continuityEventFor(w,'CHAT_LOAD_TERMINAL_FAILURE_REACHED',{url:ui?.url||null});
    }else{
      await reopenWorker(w,target,state,now,'CHAT_LOAD_ERROR',isAssignedWorkerChat(w,ui?.url)?ui.url:'');
    }
    await continuityEventFor(w,'CHAT_LOAD_REOPEN_REQUESTED',{url:ui?.url||null});
    return true;
  }
  const blockedUntil=now+15*60*1000;
  state={...state,chatLoadRecoveryStage:0,chatLoadBlockedUntil:blockedUntil};
  saveContinuityFor(w,state);
  await continuityEventFor(w,'CHAT_UNLOADABLE_BLOCKED',{url:ui?.url||null,blockedUntil});
  return true;
}
const MODEL_SELECTOR_POINT_EXPR=`(()=>{const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};const text=e=>String(e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim();const openMenus=[...document.querySelectorAll('[role="menu"][data-state="open"]')].filter(vis);if(openMenus.length>0)return{ok:true,status:'MODEL_SELECTOR_ALREADY_OPEN',alreadyOpen:true};const current=[...document.querySelectorAll('button.__composer-pill[aria-haspopup="menu"]')].filter(e=>vis(e)&&/(?:Tức thì|Instant|Thấp|Low|Cao|High|Vừa|Medium|Tiêu chuẩn|Standard|Nhanh|Fast|Tự động|Auto|5\.6|GPT-6)/i.test(text(e)));const legacy=[...document.querySelectorAll('button,[role="button"]')].filter(e=>vis(e)&&(e.hasAttribute('data-selected-reasoning-effort')||e.getAttribute('data-testid')==='model-switcher-dropdown-button'||/trình chọn mô hình|chọn mô hình chatgpt|choose.*model|model selector/i.test((e.getAttribute('aria-label')||'')+' '+(e.getAttribute('title')||''))));const controls=current.length?current:legacy;if(controls.length!==1)return{ok:false,status:'MODEL_CONTROL_NOT_EXACT_OR_UNIQUE',count:controls.length,labels:controls.slice(0,5).map(text)};const r=controls[0].getBoundingClientRect();return{ok:true,status:'MODEL_SELECTOR_POINT',alreadyOpen:false,x:r.left+r.width/2,y:r.top+r.height/2,label:text(controls[0])}})()`;
const MODEL_LIST_VIEW_STATE_EXPR=`(()=>{const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[inert],[aria-hidden="true"]')};const menu=document.querySelector('[role="menu"][data-state="open"]');const view=menu?.querySelector('[data-model-picker-view]')?.getAttribute('data-model-picker-view')||null;const radios=[...document.querySelectorAll('[role="menu"] [role="menuitemradio"]')].filter(vis);if(radios.length>0)return{ok:true,status:'MODEL_LIST_ALREADY_VISIBLE',alreadyVisible:true,view};const toggle=menu?.querySelector('[data-model-picker-view-toggle="true"]');if(!toggle||!vis(toggle))return{ok:false,status:'MODEL_VIEW_TOGGLE_NOT_FOUND',view};const r=toggle.getBoundingClientRect();return{ok:true,status:'MODEL_VIEW_TOGGLE_POINT',alreadyVisible:false,view,x:r.left+r.width/2,y:r.top+r.height/2}})()`;
async function openNv02ModelSelector(target,{showModels=false}={}){
  const p=await pageRpc(target);
  try{
    const point=(await p.call('Runtime.evaluate',{expression:MODEL_SELECTOR_POINT_EXPR,returnByValue:true},5000)).result.value;
    if(!point?.ok)return point||{ok:false,status:'MODEL_CONTROL_NOT_EXACT_OR_UNIQUE'};
    if(!point.alreadyOpen){
      await cdpMouseClick(p,point);
      await sleep(randomDelay(700,1200));
    }
    if(showModels){
      const viewState=(await p.call('Runtime.evaluate',{expression:MODEL_LIST_VIEW_STATE_EXPR,returnByValue:true},5000)).result.value;
      if(viewState?.ok&&!viewState.alreadyVisible){
        await cdpMouseClick(p,viewState);
        await sleep(randomDelay(700,1200));
      }
    }
    await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
    return{ok:true,status:point.alreadyOpen?'MODEL_SELECTOR_ALREADY_OPEN':'MODEL_SELECTOR_OPENED',label:point.label||null};
  }finally{p.close();}
}
const MODEL_6_POINT_EXPR=`(()=>{const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[inert],[aria-hidden="true"]')};const text=e=>String(e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim();const opts=[...document.querySelectorAll('button,[role="menuitem"],[role="menuitemradio"],[role="option"]')].filter(e=>vis(e)&&/^(?:GPT-)?6(?:\.1)?(?:\s|$)/i.test(text(e)));if(opts.length!==1)return{ok:false,status:'GPT_6_OPTION_NOT_UNIQUE',count:opts.length,labels:opts.slice(0,5).map(text)};const r=opts[0].getBoundingClientRect();return{ok:true,status:'GPT_6_OPTION_POINT',x:r.left+r.width/2,y:r.top+r.height/2,label:text(opts[0])}})()`;
async function selectNv02Model6(target){
  const p=await pageRpc(target);
  try{
    const point=(await p.call('Runtime.evaluate',{expression:MODEL_6_POINT_EXPR,returnByValue:true},5000)).result.value;
    if(!point?.ok)return point||{ok:false,status:'GPT_6_SELECT_FAILED'};
    await cdpMouseClick(p,point);
    await sleep(600);
    return{ok:true,status:'GPT_6_SELECTED',label:point.label||null};
  }finally{p.close();}
}
const REASONING_LOW_SLIDER_EXPR="(()=>{const visible=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&!e.closest('[inert],[aria-hidden=\"true\"]')};const parts=[...document.querySelectorAll('[data-reasoning-slider=\"true\"]')].filter(visible);if(parts.length!==1)return{ok:false,status:'REASONING_SLIDER_NOT_UNIQUE',count:parts.length};const part=parts[0],thumb=part.querySelector('[role=\"slider\"][aria-valuenow][aria-valuemax]'),root=part.querySelector('[data-locked]');if(!thumb||!root)return{ok:false,status:'REASONING_SLIDER_STRUCTURE_CHANGED'};const current=Number(thumb.getAttribute('aria-valuenow')),max=Number(thumb.getAttribute('aria-valuemax')),min=Number(thumb.getAttribute('aria-valuemin'));if(min!==0||max!==2||!Number.isInteger(current)||current<0||current>2)return{ok:false,status:'REASONING_SLIDER_RANGE_CHANGED',current,min,max};if(root.getAttribute('data-locked')==='true'||part.getAttribute('aria-disabled')==='true')return{ok:false,status:'REASONING_SLIDER_LOCKED'};const btns=[...document.querySelectorAll('button[aria-label=\"Chọn mô hình ChatGPT\"]')].filter(visible);if(btns.length!==1)return{ok:false,status:'REASONING_MODEL_CONTROL_NOT_UNIQUE',count:btns.length};const selected=btns[0].getAttribute('data-selected-reasoning-effort');if(current===0)return{ok:selected==='none'||selected==='low',status:(selected==='none'||selected==='low')?'REASONING_ALREADY_LOW':'REASONING_SLIDER_CONTROL_MISMATCH',alreadyLow:selected==='none'||selected==='low',steps:0};if(!((current===1&&selected==='medium')||(current===2&&selected==='high')))return{ok:false,status:'REASONING_SLIDER_CONTROL_MISMATCH',current,selected};part.focus();if(document.activeElement!==part)return{ok:false,status:'REASONING_SLIDER_FOCUS_FAILED'};return{ok:true,status:'REASONING_SLIDER_FOCUSED',steps:current,current}})()";
const REASONING_LOW_VERIFY_EXPR="(()=>{const visible=e=>{if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0};const parents=[...document.querySelectorAll('[data-reasoning-slider=\"true\"]')].filter(visible);const buttons=[...document.querySelectorAll('button[aria-label=\"Chọn mô hình ChatGPT\"]')].filter(visible);const thumb=parents.length===1?parents[0].querySelector('[role=\"slider\"][aria-valuenow][aria-valuemax]'):null;const value=Number(thumb?.getAttribute('aria-valuenow')),max=Number(thumb?.getAttribute('aria-valuemax')),label=buttons.length===1?buttons[0].getAttribute('data-selected-reasoning-effort'):null;const ok=parents.length===1&&buttons.length===1&&max===2&&value===0&&(label==='none'||label==='low');return{ok,status:ok?'REASONING_LOW_VERIFIED':'REASONING_LOW_NOT_VERIFIED',value,max,label}})()";
async function selectNv02ReasoningLow(target){
  const p=await pageRpc(target);
  try{
    const request=(await p.call('Runtime.evaluate',{expression:REASONING_LOW_SLIDER_EXPR,returnByValue:true},7000)).result?.value;
    if(!request?.ok)return request||{ok:false,status:'REASONING_SLIDER_RESULT_UNAVAILABLE'};
    if(request.alreadyLow===true)return{ok:true,status:'REASONING_LOW_ALREADY_SELECTED'};
    if(!Number.isInteger(request.steps)||request.steps<1||request.steps>2)return{ok:false,status:'REASONING_SLIDER_STEPS_INVALID'};
    for(let i=0;i<request.steps;i++){
      await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37,nativeVirtualKeyCode:37},7000);
      await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37,nativeVirtualKeyCode:37},7000);
      await sleep(220);
    }
    await sleep(300);
    const checked=(await p.call('Runtime.evaluate',{expression:REASONING_LOW_VERIFY_EXPR,returnByValue:true},7000)).result?.value;
    return checked?.ok?{...checked,status:'REASONING_LOW_SELECTED'}:(checked||{ok:false,status:'REASONING_LOW_VERIFY_UNAVAILABLE'});
  }finally{p.close();}
}
const MODEL_SELECTED_EXPR=`(()=>{const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[inert],[aria-hidden="true"]')};const text=e=>String(e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim();const checked=[...document.querySelectorAll('[role="menuitemradio"][aria-checked="true"],[role="option"][aria-selected="true"]')].filter(vis);const labels=checked.map(text);const exact=labels.filter(x=>/^(?:GPT-)?6(?:\.1)?$/i.test(x));return{ok:exact.length===1,modelName:exact.length===1?'GPT-6':null,checkedLabels:labels.slice(0,10)}})()`;
const MODEL_MENU_DISMISS_EXPR=`(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));return{ok:true}})()`;
async function inspectNv02SelectedModel(target){
  const raw=await uiStateRaw(target);
  if(raw?.securityBlock)throw new Error(raw.securityBlock);
  const opened=await openNv02ModelSelector(target,{showModels:true});
  if(!opened?.ok)throw new Error(opened?.status||'MODEL_SELECTOR_OPEN_FAILED');
  await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
  const selected=await evalPage(target,MODEL_SELECTED_EXPR);
  await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
  const after=await uiStateRaw(target);
  const modelName=selected?.modelName||null;
  const reasoningEffort=after?.reasoningEffort||null;
  const exact=modelName==='GPT-6'&&reasoningEffort==='Low';
  if(exact)nv02VerifiedModelProfile={url:after.url,verifiedAt:new Date().toISOString()};
  else if(nv02VerifiedModelProfile?.url===after?.url)nv02VerifiedModelProfile=null;
  return exact
    ? applyNv02VerifiedModelProfile({...after,modelName,reasoningEffort})
    : {...after,modelName,modelProfileStatus:'MODEL_PROFILE_BLOCKED',modelReady:false,modelExact:false,verifiedAt:null,blockedReason:modelName!=='GPT-6'?'MODEL_NOT_GPT_6':'REASONING_NOT_LOW'};
}
async function ensureNv02ModelProfile(target){
  let profile=await inspectNv02SelectedModel(target);
  const maxAttempts=3;
  for(let i=0;i<maxAttempts;i++){
    if(profile?.modelExact===true&&profile?.modelName==='GPT-6'&&profile?.reasoningEffort==='Low')break;
    if(profile?.modelName!=='GPT-6'){
      const opened=await openNv02ModelSelector(target,{showModels:true});
      if(!opened?.ok)throw new Error(opened?.status||'MODEL_SELECTOR_OPEN_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      const modelSelected=await selectNv02Model6(target);
      if(!modelSelected?.ok)throw new Error(modelSelected?.status||'GPT_6_SELECT_FAILED');
      await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      profile=await inspectNv02SelectedModel(target);
    }
    if(profile?.modelName==='GPT-6'&&profile?.reasoningEffort!=='Low'){
      await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
      await sleep(300);
      const reasoningOpened=await openNv02ModelSelector(target,{showModels:false});
      if(!reasoningOpened?.ok)throw new Error(reasoningOpened?.status||'REASONING_SELECTOR_OPEN_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      const reasoningSelected=await selectNv02ReasoningLow(target);
      await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
      if(!reasoningSelected?.ok)throw new Error(reasoningSelected?.status||'REASONING_LOW_SELECT_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      profile=await inspectNv02SelectedModel(target);
    }
  }
  if(profile?.modelExact!==true||profile?.modelName!=='GPT-6'||profile?.reasoningEffort!=='Low')throw new Error('MODEL_PROFILE_MISMATCH');
  const state=loadNv02Continuity();
  const currentUrl=String(profile.url||'');
  saveNv02Continuity({...state,verifiedChatUrl:currentUrl,resumeChatUrl:hasCurrentNv02Chat(currentUrl)?currentUrl:state.resumeChatUrl,modelVerifiedAt:String(profile.verifiedAt||new Date().toISOString())});
  await continuityEvent('MODEL_PROFILE_VERIFIED',{modelName:profile.modelName,reasoningEffort:profile.reasoningEffort,verifiedAt:profile.verifiedAt||null});
  return profile;
}
async function inspectChatGptSelectedModel(target){
  const raw=await uiStateRaw(target);
  if(raw?.securityBlock)throw new Error(raw.securityBlock);
  if(raw?.modelExact===true)return raw;
  const opened=await openNv02ModelSelector(target,{showModels:true});
  if(!opened?.ok)throw new Error(opened?.status||'MODEL_SELECTOR_OPEN_FAILED');
  await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
  const selected=await evalPage(target,MODEL_SELECTED_EXPR);
  await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
  const after=await uiStateRaw(target);
  const modelName=selected?.modelName||null,reasoningEffort=after?.reasoningEffort||null;
  return{...after,modelName,reasoningEffort,modelExact:modelName==='GPT-6'&&reasoningEffort==='Low'};
}
async function ensureChatGptModelProfile(target){
  let profile=await inspectChatGptSelectedModel(target);
  for(let i=0;i<3&&profile?.modelExact!==true;i+=1){
    if(profile?.modelName!=='GPT-6'){
      const opened=await openNv02ModelSelector(target,{showModels:true});
      if(!opened?.ok)throw new Error(opened?.status||'MODEL_SELECTOR_OPEN_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      const selected=await selectNv02Model6(target);
      await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
      if(!selected?.ok)throw new Error(selected?.status||'GPT_6_SELECT_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
    }
    profile=await inspectChatGptSelectedModel(target);
    if(profile?.modelName==='GPT-6'&&profile?.reasoningEffort!=='Low'){
      await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
      await sleep(300);
      const opened=await openNv02ModelSelector(target,{showModels:false});
      if(!opened?.ok)throw new Error(opened?.status||'REASONING_SELECTOR_OPEN_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      const selected=await selectNv02ReasoningLow(target);
      await evalPage(target,MODEL_MENU_DISMISS_EXPR).catch(()=>{});
      if(!selected?.ok)throw new Error(selected?.status||'REASONING_LOW_SELECT_FAILED');
      await sleep(randomDelay(UI_STABILITY_PACING_MIN_MS,UI_STABILITY_PACING_MAX_MS));
      profile=await inspectChatGptSelectedModel(target);
    }
  }
  if(profile?.modelExact!==true)throw new Error('MODEL_PROFILE_MISMATCH');
  return profile;
}
async function post(path,workerId,data,timeoutMs=4000){
  const r=await fetch(CONTROLLER+path,{method:'POST',headers:auth(workerId,true),body:JSON.stringify(data),signal:AbortSignal.timeout(timeoutMs)});
  if(!r.ok) throw new Error(`HTTP_${r.status}:${path}`);return r.json();
}
async function getCommand(workerId){
  const r=await fetch(`${CONTROLLER}/api/commands/${encodeURIComponent(workerId)}`,{headers:auth(workerId),signal:AbortSignal.timeout(4000)});
  if(!r.ok) throw new Error(`HTTP_${r.status}:commands`);return (await r.json()).command||null;
}
const CONTROLLER_STATE_CACHE_MS=2000;
let controllerStateCache=null;
let controllerStateCacheAt=0;
let controllerStateFetch=null;
async function getControllerState(){
  const now=Date.now();
  if(controllerStateCache&&now-controllerStateCacheAt<CONTROLLER_STATE_CACHE_MS)return controllerStateCache;
  if(controllerStateFetch)return controllerStateFetch;
  controllerStateFetch=(async()=>{
    const r=await fetch(CONTROLLER+'/api/continuity/control-state',{headers:auth('NV02'),signal:AbortSignal.timeout(3000)});
    if(!r.ok)throw new Error(`HTTP_${r.status}:continuity-control-state`);
    const value=await r.json();
    controllerStateCache=value;
    controllerStateCacheAt=Date.now();
    return value;
  })();
  try{return await controllerStateFetch;}
  finally{controllerStateFetch=null;}
}
function activeLocalAssignment(controller,workerId){
  const stages=new Set(['SUBMITTED','WORKING']);
  return (controller?.jobs||[]).find((job)=>job?.workerId===workerId&&!job?.completedAt&&stages.has(String(job?.stage||'')))||null;
}
async function chooseLocalContinuePrompt(workerId,state={}){
  const prompt = workerId==='NV02'
    ? pickNv02ContinuePrompt(state?.lastPrompt, state?.idleState ? 'NEXT' : 'ACTIVE')
    : buildHumanWorkPrompt({ workerId, mode: 'CONTINUE', nextStep: pickWorkerContinuePrompt(workerId, state?.lastPrompt) });
  return {
    source:'LOCAL_CONTINUE',
    prompt,
    jobId:'',
    issueRef:null,
    priority:null,
  };
}

async function continuityEvent(event,data={}){
  try{await post('/api/continuity/event','NV02',{workerId:'NV02',event,...data});}
  catch(error){log('NV02_CONTINUITY_EVENT_POST_FAILED',{event,error:String(error?.message||error)});}
}

async function acquireBridgeMutationLease(workerId,purpose='NORMAL',ttlMs=30000){
  const ownerId=`DIRECT_CDP_BRIDGE:${process.pid}:${workerId}`;
  const r=await fetch(`${CONTROLLER}/api/utility/workers/${workerId}/mutation-lease/acquire`,{
    method:'POST',headers:auth(workerId,true),body:JSON.stringify({ownerId,ttlMs,purpose}),signal:AbortSignal.timeout(4000)
  });
  if(r.status===409){
    const data=await r.json().catch(()=>({}));
    const error=String(data?.error||'');
    if(error.startsWith('BROWSER_MUTATION_LEASE_BUSY:')||error.startsWith('WORKER_COMMAND_INFLIGHT:'))return null;
    throw new Error(error||`HTTP_409:mutation-lease-acquire`);
  }
  if(!r.ok)throw new Error(`HTTP_${r.status}:mutation-lease-acquire`);
  const data=await r.json();return data.lease?{ownerId,leaseId:data.lease.leaseId}:null;
}
async function releaseBridgeMutationLease(workerId,lease){
  if(!lease)return;
  await fetch(`${CONTROLLER}/api/utility/workers/${workerId}/mutation-lease/release`,{
    method:'POST',headers:auth(workerId,true),body:JSON.stringify(lease),signal:AbortSignal.timeout(4000)
  }).catch(()=>{});
}
async function navigate(target,url){
  const pacingMs=await stabilityPace();log('UI_STABILITY_PACING',{action:'NAVIGATE',delayMs:pacingMs});
  const p=await pageRpc(target);try{await p.call('Page.enable');await p.call('Page.navigate',{url});}finally{p.close();}
}
async function waitForWorkerFreshContext(w,target,timeoutMs=30000){
  const deadline=Date.now()+timeoutMs;
  let last=null;
  while(Date.now()<deadline){
    await sleep(250);
    last=await uiStateRaw(target).catch(()=>null);
    if(last&&isWorkerFreshContext(w,last.url)&&last.composerReady===true&&!last.authRequired&&!last.chatLoadError&&!last.connectionPending){
      return last;
    }
  }
  throw new Error(`FRESH_CONTEXT_NOT_READY:${w.id}:${String(last?.url||'UNKNOWN')}`);
}
function projectNewChatExpr(){
  return `(()=>{const labels=['Trò chuyện mới trong TigerIQ AI Lab','New chat in TigerIQ AI Lab'];const matches=[...document.querySelectorAll('button,[role="button"]')].filter(e=>labels.includes((e.getAttribute('aria-label')||'').trim()));if(matches.length!==1)return{ok:false,status:'PROJECT_NEW_CHAT_BUTTON_COUNT_'+matches.length};matches[0].click();return{ok:true,status:'PROJECT_NEW_CHAT_CLICKED'}})()`;
}
async function waitForNv02ProjectContextRecovery(target,timeoutMs=8000){
  const deadline=Date.now()+timeoutMs;
  let last=null;
  while(Date.now()<deadline){
    last=await uiStateRaw(target).catch(()=>null);
    if(last?.securityBlock)return{ok:false,status:last.securityBlock,url:last?.url||null};
    const inProject=isNv02ProjectContext(last?.url)||last?.projectDraftReady===true;
    if(inProject&&last?.composerReady===true)return{ok:true,status:'PROJECT_CONTEXT_CONFIRMED',url:last?.url||null};
    await sleep(250);
  }
  return{ok:false,status:'PROJECT_CONTEXT_NOT_CONFIRMED',url:last?.url||null};
}
async function recoverNv02ProjectContext(target){
  for(let attempt=0;attempt<2;attempt+=1){
    const p=await pageRpc(target);
    let clicked=null;
    try{
      clicked=(await p.call('Runtime.evaluate',{expression:projectNewChatExpr(),returnByValue:true,userGesture:true})).result.value;
    }finally{p.close();}
    if(clicked?.ok){
      const confirmed=await waitForNv02ProjectContextRecovery(target,5000);
      if(confirmed?.ok)return{ok:true,status:'PROJECT_NEW_CHAT_CONFIRMED',url:confirmed.url};
      break;
    }
    await sleep(250);
  }
  await navigate(target,NV02_HOME_URL);
  const confirmed=await waitForNv02ProjectContextRecovery(target,12000);
  if(confirmed?.ok)return{ok:true,status:'PROJECT_CONTEXT_NAVIGATED_CONFIRMED',url:confirmed.url};
  return{ok:false,status:confirmed?.status||'PROJECT_CONTEXT_NOT_RECOVERED',url:confirmed?.url||null};
}
async function focus(target){const pacingMs=await stabilityPace();log('UI_STABILITY_PACING',{action:'FOCUS',delayMs:pacingMs});const p=await pageRpc(target);try{await p.call('Page.bringToFront');}finally{p.close();}}
async function layout(w,target,bounds){
  const pacingMs=await stabilityPace();log('UI_STABILITY_PACING',{action:'LAYOUT',workerId:w.id,delayMs:pacingMs});
  const port=workerPort(w),b=await browserRpc(port);
  try{const {windowId}=await b.call('Browser.getWindowForTarget',{targetId:target.id});await b.call('Browser.setWindowBounds',{windowId,bounds:{left:Number(bounds.left),top:Number(bounds.top),width:Number(bounds.width),height:Number(bounds.height),windowState:'normal'}});}
  finally{b.close();}
}
async function closeWorker(w,target){
  const pacingMs=await stabilityPace();log('UI_STABILITY_PACING',{action:'CLOSE_WORKER',workerId:w.id,delayMs:pacingMs});
  const port=workerPort(w),windowId=await windowIdFor(port,target.id);
  await post('/api/window-event',w.id,{workerId:w.id,event:'CLOSED',windowId});
  const b=await browserRpc(port);try{await b.call('Browser.close',{}).catch(()=>{});}finally{b.close();}
}
function dispatchExpr(text){
  return `(async()=>{const text=${JSON.stringify(text)},expected=text.trim();const sleep=ms=>new Promise(r=>setTimeout(r,ms));const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};const securityBlock=()=>{if(document.querySelector('iframe[src*=\"captcha\" i],iframe[src*=\"challenge\" i],[class*=\"captcha\" i],[id*=\"captcha\" i]'))return'BLOCKED_CAPTCHA';const t=[...document.querySelectorAll('[role=\"alert\"],[role=\"dialog\"],[data-testid*=\"toast\" i]')].slice(0,30).map(e=>(e.textContent||'').toLowerCase()).join(' '),m=[['rate limit','BLOCKED_RATE_LIMIT'],['too many requests','BLOCKED_RATE_LIMIT'],['suspicious activity','BLOCKED_SUSPICIOUS_ACTIVITY'],['unusual activity','BLOCKED_SUSPICIOUS_ACTIVITY'],['verify your identity','BLOCKED_REAUTH'],['verify it’s you','BLOCKED_REAUTH'],['xác minh danh tính','BLOCKED_REAUTH']];for(const [n,s] of m)if(t.includes(n))return s;return null;};const blocked=securityBlock();if(blocked)return{ok:false,status:blocked};if(!expected)return{ok:false,status:'EMPTY_WORK_ORDER'};const sels=location.hostname==='chatgpt.com'?['#prompt-textarea','div[contenteditable=\"true\"][data-lexical-editor=\"true\"]','[contenteditable=\"true\"][role=\"textbox\"]','textarea']:['rich-textarea .ql-editor[contenteditable=\"true\"]','.ql-editor[contenteditable=\"true\"]','[contenteditable=\"true\"][role=\"textbox\"]','textarea'];const findComposer=()=>{for(const s of sels){const x=[...document.querySelectorAll(s)].find(vis);if(x)return x;}return null;};const composerText=e=>e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement?String(e.value||'').trim():String(e?.innerText||e?.textContent||'').trim();let c=findComposer();if(!c)return{ok:false,status:'COMPOSER_NOT_FOUND'};if(composerText(c)!==expected){c.focus();if(c instanceof HTMLTextAreaElement||c instanceof HTMLInputElement){const proto=c instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(c,text);c.dispatchEvent(new Event('input',{bubbles:true}));c.dispatchEvent(new Event('change',{bubbles:true}));}else{const sel=window.getSelection(),range=document.createRange();range.selectNodeContents(c);sel?.removeAllRanges();sel?.addRange(range);if(!document.execCommand('insertText',false,text)){c.textContent=text;c.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));}}}const scoped=['button[data-testid=\"send-button\"]','button[data-testid=\"composer-submit-button\"]','button[type=\"submit\"]','button[aria-label*=\"Send\" i]','button[aria-label*=\"Gửi\" i]','button[aria-label*=\"submit\" i]'],global=['button[data-testid=\"send-button\"]','button[data-testid=\"composer-submit-button\"]','button[aria-label*=\"Send\" i]','button[aria-label*=\"Gửi\" i]','button[aria-label*=\"submit\" i]'];const usable=e=>vis(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true';const findSend=()=>{for(const root of [c.closest?.('form'),c.parentElement].filter(Boolean))for(const s of scoped){const a=[...root.querySelectorAll(s)].filter(usable);if(a.length===1)return a[0];}for(const s of global){const a=[...document.querySelectorAll(s)].filter(usable);if(a.length===1)return a[0];}return null;};let b=null,until=Date.now()+${SEND_BUTTON_WAIT_MS};while(Date.now()<until){await sleep(150);const gate=securityBlock();if(gate)return{ok:false,status:gate};b=findSend();if(b)break;}if(!b)return{ok:false,status:'SEND_BUTTON_NOT_FOUND'};b.click();const busy=()=>['button[data-testid=\"stop-button\"]','button[aria-label*=\"Stop\" i]','button[aria-label*=\"Dừng\" i]','button[aria-label*=\"Ngừng\" i]'].some(s=>[...document.querySelectorAll(s)].some(vis))||[...document.querySelectorAll('button,[role=\"button\"],[aria-live]')].some(e=>vis(e)&&/(^|\\s)(đang suy nghĩ|thinking|generating|đang tạo)(\\s|$)/i.test((e.getAttribute('aria-label')||e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim()));until=Date.now()+3500;while(Date.now()<until){await sleep(100);const gate=securityBlock();if(gate)return{ok:false,status:gate};if(busy())return{ok:true,status:'SUBMITTED',evidence:'UI_BUSY'};if(location.hostname==='chatgpt.com'){const expectedNormalized=expected.replace(/\\s+/g,' ').trim();const userSelector='[data-message-author-role=\"user\"],.rich-text-user-turn,[data-user-message-bubble=\"true\"] .rich-text-user-turn,[data-content-search-unit-key$=\":user\"]';if([...document.querySelectorAll(userSelector)].some(e=>vis(e)&&String(e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim()===expectedNormalized))return{ok:true,status:'SUBMITTED',evidence:'USER_MESSAGE_VISIBLE'};}c=findComposer();if(c&&composerText(c)==='')return{ok:true,status:'SUBMITTED',evidence:'COMPOSER_CLEARED'};}return{ok:false,status:'SUBMIT_EVIDENCE_MISSING'};})()`;
}
function enterSubmitStateExpr(text){
  const expectedNormalized=String(text||'').replace(/\\s+/g,' ').trim();
  return `(()=>{const expected=${JSON.stringify(text.trim())},expectedNormalized=${JSON.stringify(expectedNormalized)};const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};const securityBlock=()=>{if(document.querySelector('iframe[src*="captcha" i],iframe[src*="challenge" i],[class*="captcha" i],[id*="captcha" i]'))return'BLOCKED_CAPTCHA';const t=[...document.querySelectorAll('[role="alert"],[role="dialog"],[data-testid*="toast" i]')].slice(0,30).map(e=>(e.textContent||'').toLowerCase()).join(' '),m=[['rate limit','BLOCKED_RATE_LIMIT'],['too many requests','BLOCKED_RATE_LIMIT'],['suspicious activity','BLOCKED_SUSPICIOUS_ACTIVITY'],['unusual activity','BLOCKED_SUSPICIOUS_ACTIVITY'],['verify your identity','BLOCKED_REAUTH'],['verify it’s you','BLOCKED_REAUTH'],['xác minh danh tính','BLOCKED_REAUTH']];for(const [n,x] of m)if(t.includes(n))return x;return null;};const sels=['#prompt-textarea','div[contenteditable="true"][data-lexical-editor="true"]','[contenteditable="true"][role="textbox"]','textarea'];const c=sels.flatMap(x=>[...document.querySelectorAll(x)]).find(vis)||null;const composerText=e=>e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement?String(e.value||'').trim():String(e?.innerText||e?.textContent||'').trim();const busy=['button[data-testid="stop-button"]','button[aria-label*="Stop" i]','button[aria-label*="Dừng" i],button[aria-label*="Ngừng" i]'].some(x=>[...document.querySelectorAll(x)].some(vis))||[...document.querySelectorAll('button,[role="button"],[aria-live]')].some(e=>vis(e)&&/(^|\\s)(đang suy nghĩ|thinking|generating|đang tạo)(\\s|$)/i.test((e.getAttribute('aria-label')||e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim()));const userSelector='[data-message-author-role="user"],.rich-text-user-turn,[data-user-message-bubble="true"] .rich-text-user-turn,[data-content-search-unit-key$=":user"]';const userVisible=[...document.querySelectorAll(userSelector)].some(e=>vis(e)&&String(e.innerText||e.textContent||'').replace(/\\s+/g,' ').trim()===expectedNormalized);const current=composerText(c),currentNormalized=current.replace(/\\s+/g,' ').trim();return{securityBlock:securityBlock(),composerMatches:Boolean(c)&&currentNormalized===expectedNormalized,composerEmpty:Boolean(c)&&current==='',busy,userVisible};})()`;
}
function focusComposerExpr(){
  return `(()=>{const vis=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};const sels=['#prompt-textarea','div[contenteditable="true"][data-lexical-editor="true"]','[contenteditable="true"][role="textbox"]','textarea'];const c=sels.flatMap(x=>[...document.querySelectorAll(x)]).find(vis)||null;if(!c)return{ok:false,status:'COMPOSER_NOT_FOUND'};c.focus();return{ok:true,status:'COMPOSER_FOCUSED'}})()`;
}
async function rewriteComposerViaCdp(p,text){
  const focused=(await p.call('Runtime.evaluate',{expression:focusComposerExpr(),returnByValue:true,userGesture:true},3000)).result.value;
  if(!focused?.ok)return focused||{ok:false,status:'COMPOSER_NOT_FOUND'};
  await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17,nativeVirtualKeyCode:17,modifiers:2});
  await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,nativeVirtualKeyCode:65,modifiers:2});
  await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,nativeVirtualKeyCode:65,modifiers:2});
  await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Control',code:'ControlLeft',windowsVirtualKeyCode:17,nativeVirtualKeyCode:17});
  await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8,nativeVirtualKeyCode:8});
  await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8,nativeVirtualKeyCode:8});
  await p.call('Input.insertText',{text});
  const verify=(await p.call('Runtime.evaluate',{expression:enterSubmitStateExpr(text),returnByValue:true,userGesture:true},3000)).result.value;
  if(verify?.securityBlock)return{ok:false,status:verify.securityBlock};
  if(verify?.composerMatches!==true)return{ok:false,status:'CDP_TEXT_INSERT_EVIDENCE_MISSING'};
  return{ok:true,status:'CDP_TEXT_INSERT_VERIFIED'};
}
async function dispatch(target,text){
  const p=await pageRpc(target);
  try{
    const pacingMs=await stabilityPace();
    log('UI_STABILITY_PACING',{action:'DISPATCH',delayMs:pacingMs});
    const first=(await p.call('Runtime.evaluate',{expression:dispatchExpr(text),awaitPromise:true,returnByValue:true,userGesture:true},SEND_BUTTON_WAIT_MS+6000)).result.value;
    if(first?.status!=='SEND_BUTTON_NOT_FOUND')return first;
    let before=(await p.call('Runtime.evaluate',{expression:enterSubmitStateExpr(text),returnByValue:true,userGesture:true},3000)).result.value;
    if(before?.securityBlock)return{ok:false,status:before.securityBlock};
    if(before?.userVisible)return{ok:true,status:'SUBMITTED',evidence:'USER_MESSAGE_VISIBLE_BEFORE_ENTER'};
    if(before?.composerMatches!==true){
      const rewritten=await rewriteComposerViaCdp(p,text);
      if(!rewritten?.ok)return rewritten;
      before=(await p.call('Runtime.evaluate',{expression:enterSubmitStateExpr(text),returnByValue:true,userGesture:true},3000)).result.value;
      if(before?.securityBlock)return{ok:false,status:before.securityBlock};
      if(before?.composerMatches!==true)return{ok:false,status:'CDP_TEXT_INSERT_EVIDENCE_MISSING'};
    }
    await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
    await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
    const deadline=Date.now()+3500;
    while(Date.now()<deadline){
      await sleep(100);
      const after=(await p.call('Runtime.evaluate',{expression:enterSubmitStateExpr(text),returnByValue:true},3000)).result.value;
      if(after?.securityBlock)return{ok:false,status:after.securityBlock};
      if(after?.busy)return{ok:true,status:'SUBMITTED',evidence:'ENTER_UI_BUSY'};
      if(after?.userVisible)return{ok:true,status:'SUBMITTED',evidence:'ENTER_USER_MESSAGE_VISIBLE'};
    }
    return{ok:false,status:'ENTER_SUBMIT_EVIDENCE_MISSING'};
  }finally{p.close();}
}
function scrollBottomExpr(){return `(()=>{const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const b=[...document.querySelectorAll('button,[role="button"]')].find(e=>vis(e)&&/^(cuộn xuống cuối|scroll to bottom|jump to bottom)$/i.test((e.getAttribute('aria-label')||e.textContent||'').trim()));if(!b)return{ok:true,status:'ALREADY_AT_BOTTOM'};b.click();return{ok:true,status:'SCROLL_TO_BOTTOM_CLICKED'}})()`; }
async function scrollToBottom(target){const p=await pageRpc(target);try{const pacingMs=await stabilityPace();const result=(await p.call('Runtime.evaluate',{expression:scrollBottomExpr(),returnByValue:true,userGesture:true})).result.value;log('UI_STABILITY_PACING',{action:'SCROLL_TO_BOTTOM',delayMs:pacingMs,status:result?.status||null});return{...(result||{}),pacingMs};}finally{p.close();}}

function stopStalledWorkingExpr(){return `(()=>{const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const buttons=[...document.querySelectorAll('button[data-testid="stop-button"],button[aria-label*="Stop" i],button[aria-label*="Dừng" i],button[aria-label*="Ngừng" i]')].filter(vis);if(buttons.length!==1)return{ok:false,status:'WORKING_STALLED_STOP_BUTTON_COUNT_'+buttons.length};buttons[0].click();return{ok:true,status:'WORKING_STALLED_STOP_CLICKED'}})()`;}
async function stopStalledWorking(target){
  const pacingMs=await stabilityPace();log('UI_STABILITY_PACING',{action:'STOP_WORKING',delayMs:pacingMs});
  const p=await pageRpc(target);
  let clicked;
  try{clicked=(await p.call('Runtime.evaluate',{expression:stopStalledWorkingExpr(),returnByValue:true,userGesture:true},5000)).result.value;}
  finally{p.close();}
  if(!clicked?.ok){
    const after=await uiState(target).catch(()=>null);
    if(after&&after.uiBusy!==true&&after.stopVisible!==true)return{ok:true,status:'WORKING_RECOVERED_BEFORE_STOP',afterPhase:after.uiPhase||null,afterUrl:after.url||null,afterSignature:String(after.activitySignature||'')};
    return clicked||{ok:false,status:'WORKING_STALLED_STOP_FAILED'};
  }
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){
    await sleep(500);
    const after=await uiState(target).catch(()=>null);
    if(after&&after.uiBusy!==true&&after.stopVisible!==true)return{ok:true,status:'WORKING_STALLED_STOPPED',afterPhase:after.uiPhase||null,afterUrl:after.url||null,afterSignature:String(after.activitySignature||'')};
  }
  return{ok:false,status:'WORKING_STALLED_STOP_TIMEOUT'};
}

async function waitWorkerReadyForMaintenance(target,timeoutMs=180000){
  const deadline=Date.now()+timeoutMs;let last=null;
  while(Date.now()<deadline){
    last=await uiStateRaw(target).catch(()=>null);
    if(last?.securityBlock)return{ok:false,status:last.securityBlock,ui:last};
    if(last&&last.uiBusy!==true&&last.stopVisible!==true&&last.composerReady===true)return{ok:true,status:'MAINTENANCE_READY',ui:last};
    await sleep(randomDelay(5000,10000));
  }
  return{ok:false,status:'MAINTENANCE_READY_TIMEOUT',ui:last};
}
function plannedRestartUiDeadStatus(status){
  const value=String(status||'');
  return value==='MAINTENANCE_UI_UNAVAILABLE'
    ||value==='MAINTENANCE_READY_TIMEOUT'
    ||value==='WORKING_STALLED_STOP_BUTTON_COUNT_0'
    ||value==='WORKING_STALLED_STOP_TIMEOUT'
    ||/(?:CDP_TIMEOUT|CDP_LIST|TARGET_CLOSED|ECONNREFUSED|fetch failed)/i.test(value);
}
async function prepareWorkerForPlannedRestart(w,target,initialUi){
  let ui=initialUi||await uiStateRaw(target).catch(()=>null);
  if(!ui)return{ok:false,status:'MAINTENANCE_UI_UNAVAILABLE'};
  if(ui.securityBlock)return{ok:false,status:ui.securityBlock};
  if(ui.uiBusy===true||ui.stopVisible===true)return{ok:false,status:'MAINTENANCE_DEFERRED_WORKING'};
  const ready=await waitWorkerReadyForMaintenance(target);
  if(!ready?.ok)return ready;
  const currentUrl=String(ready.ui?.url||'');
  return{ok:true,status:'PLANNED_RESTART_PREPARED',url:currentUrl};
}

function archiveMenuPointExpr(){return `(()=>{const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};if(!/\\/c\\//.test(location.pathname))return{ok:false,status:'ARCHIVE_REQUIRES_CONVERSATION_URL'};const before=location.href,title=document.title.trim(),conversationId=(location.pathname.match(/\\/c\\/([^/?#]+)/)||[])[1]||'';if(!conversationId)return{ok:false,status:'ARCHIVE_CONVERSATION_ID_MISSING'};const direct=[...document.querySelectorAll('button[data-testid="conversation-options-button"],button[data-testid*="conversation"][data-testid*="option"]')].filter(vis);const more=[...document.querySelectorAll('button,[role="button"]')].filter(vis).filter(e=>{const label=(e.getAttribute('aria-label')||e.getAttribute('title')||'').replace(/\\s+/g,' ').trim().toLowerCase();const r=e.getBoundingClientRect();return ['thêm','more','more options','thêm tùy chọn','thao tác với cuộc trò chuyện','conversation actions','tác vụ khác'].some(k=>label.includes(k))&&r.top>=0&&r.top<100&&r.right>=innerWidth-200});const candidates=direct.length?direct:more;if(candidates.length!==1)return{ok:false,status:'ARCHIVE_HEADER_MENU_COUNT_'+candidates.length,conversationId,directCount:direct.length,moreCount:more.length};const r=candidates[0].getBoundingClientRect();return{ok:true,status:'ARCHIVE_MENU_POINT',source:direct.length?'HEADER_CONVERSATION_OPTIONS':'HEADER_TOOLBAR_MORE',before,title,conversationId,x:r.left+r.width/2,y:r.top+r.height/2}})()`; }
function archiveItemPointExpr(){return `(()=>{const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const norm=e=>(e?.innerText||e?.textContent||e?.getAttribute?.('aria-label')||'').replace(/\\s+/g,' ').trim().toLowerCase();const all=[...document.querySelectorAll('[role="menuitem"]')].filter(vis);const archive=all.filter(e=>{const t=norm(e);if(/all|tất cả/i.test(t))return false;return t==='archive'||t==='lưu trữ'||t==='archive chat'||t==='archive conversation'||t==='lưu trữ đoạn chat'||t==='lưu trữ trò chuyện'||t==='lưu trữ cuộc trò chuyện'||t.startsWith('archive ')||t.startsWith('lưu trữ ')});const unarchive=all.filter(e=>/^(unarchive|bỏ lưu trữ|khôi phục khỏi lưu trữ|restore from archive)(\\b|$)/i.test(norm(e)));if(archive.length!==1){if(unarchive.length===1)return{ok:true,status:'ARCHIVE_ALREADY_DONE',alreadyArchived:true,text:(unarchive[0].innerText||unarchive[0].textContent||'').trim()};return{ok:false,status:'ARCHIVE_ACTION_COUNT_'+archive.length,labels:all.map(norm)};}const r=archive[0].getBoundingClientRect();return{ok:true,status:'ARCHIVE_ACTION_POINT',x:r.left+r.width/2,y:r.top+r.height/2,text:(archive[0].innerText||archive[0].textContent||'').trim()}})()`; }
function archiveFocusExpr(){return `(()=>{const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const norm=e=>(e?.innerText||e?.textContent||e?.getAttribute?.('aria-label')||'').replace(/\\s+/g,' ').trim().toLowerCase();const items=[...document.querySelectorAll('[role="menuitem"]')].filter(vis);const archive=items.filter(e=>{const t=norm(e);if(/all|tất cả/i.test(t))return false;return t==='archive'||t==='lưu trữ'||t==='archive chat'||t==='archive conversation'||t==='lưu trữ đoạn chat'||t==='lưu trữ trò chuyện'||t==='lưu trữ cuộc trò chuyện'||t.startsWith('archive ')||t.startsWith('lưu trữ ')});if(archive.length!==1)return{ok:false,status:'ARCHIVE_FOCUS_COUNT_'+archive.length,labels:items.map(norm)};archive[0].focus();return{ok:document.activeElement===archive[0],status:document.activeElement===archive[0]?'ARCHIVE_ACTION_FOCUSED':'ARCHIVE_ACTION_FOCUS_FAILED',text:(archive[0].innerText||archive[0].textContent||'').trim(),activeRole:document.activeElement?.getAttribute?.('role')||null}})()`;}
async function activateArchiveMenuItem(p){
  const focused=(await p.call('Runtime.evaluate',{expression:archiveFocusExpr(),returnByValue:true,userGesture:true},3000)).result.value;
  if(!focused?.ok)return focused||{ok:false,status:'ARCHIVE_ACTION_FOCUS_FAILED'};
  await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  await p.call('Input.dispatchKeyEvent',{type:'char',text:'\\r',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  return{ok:true,status:'ARCHIVE_ACTION_ACTIVATED_BY_ENTER',text:focused.text||null};
}

async function cdpMouseClick(p,point,{paced=true}={}){
  const pacingMs=paced?await stabilityPace():0;
  log('UI_STABILITY_PACING',{action:'MOUSE_CLICK',delayMs:pacingMs,transient:!paced});
  await p.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:Number(point.x),y:Number(point.y),button:'none'});
  await p.call('Input.dispatchMouseEvent',{type:'mousePressed',x:Number(point.x),y:Number(point.y),button:'left',clickCount:1});
  await p.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:Number(point.x),y:Number(point.y),button:'left',clickCount:1});
}
function archiveConfirmExpr(before,conversationId){
  const expectedBefore=JSON.stringify(String(before||''));
  const expectedConversation=JSON.stringify(String(conversationId||''));
  return `(()=>{const before=${expectedBefore},conversationId=${expectedConversation};const sameConversation=Boolean(conversationId)&&location.pathname.endsWith('/c/'+conversationId);const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const norm=e=>(e?.innerText||e?.textContent||e?.getAttribute?.('aria-label')||'').replace(/\\s+/g,' ').trim().toLowerCase();const unarchive=[...document.querySelectorAll('[role="menuitem"]')].filter(vis).filter(e=>/^(unarchive|bỏ lưu trữ|khôi phục khỏi lưu trữ|restore from archive)(\\b|$)/i.test(norm(e)));return{url:location.href,path:location.pathname,sameConversation,navigated:location.href!==before,unarchiveVisible:unarchive.length===1}})()`;
}
async function archiveChat(target){
  try{
    await reloadTarget(target);
    await waitForPostReloadNv02Ui(target);
    await sleep(1500);
  }catch(e){
    log('ARCHIVE_PRE_RELOAD_ERROR',{error:String(e?.message||e)});
  }
  const p=await pageRpc(target);
  try{
    const apiArchiveExpr = `(async ()=>{
      const match = location.pathname.match(/\\/c\\/([^/?#]+)/);
      const conversationId = match?.[1];
      if (!conversationId) return { ok: false, status: 'ARCHIVE_CONVERSATION_ID_MISSING' };
      try {
        const sessionRes = await fetch('/api/auth/session');
        const session = await sessionRes.json();
        const token = session?.accessToken;
        if (!token) return { ok: false, status: 'ARCHIVE_NO_SESSION_TOKEN' };
        const patchRes = await fetch('/backend-api/conversation/' + conversationId, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token
          },
          body: JSON.stringify({ is_archived: true })
        });
        const patchData = await patchRes.json().catch(() => ({ status: patchRes.status }));
        if (patchRes.ok && patchData?.success === true) {
          return { ok: true, status: 'ARCHIVED', conversationId, confirmation: 'API_CONFIRMED' };
        }
      } catch (err) {}
      return { ok: false, status: 'API_ARCHIVE_ATTEMPT_FAILED' };
    })()`;
    const apiResult = (await p.call('Runtime.evaluate', { expression: apiArchiveExpr, awaitPromise: true, returnByValue: true }, 8000)).result?.value;
    if (apiResult?.ok) {
      log('ARCHIVE_SUCCESS_VIA_API', apiResult);
      return apiResult;
    }
    const menuPoint=(await p.call('Runtime.evaluate',{expression:archiveMenuPointExpr(),returnByValue:true,userGesture:true},5000)).result.value;
    if(!menuPoint?.ok)return menuPoint||{ok:false,status:'ARCHIVE_MENU_POINT_MISSING'};
    await cdpMouseClick(p,menuPoint,{paced:false});
    let archivePoint=null;
    const actionDeadline=Date.now()+5000;
    while(Date.now()<actionDeadline){
      await sleep(200);
      archivePoint=(await p.call('Runtime.evaluate',{expression:archiveItemPointExpr(),returnByValue:true},3000)).result.value;
      if(archivePoint?.ok)break;
    }
    if(!archivePoint?.ok){
      await p.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27}).catch(()=>{});
      await p.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27}).catch(()=>{});
      return archivePoint||{ok:false,status:'ARCHIVE_ACTION_POINT_MISSING'};
    }
    if(archivePoint?.alreadyArchived===true)return{ok:true,status:'ARCHIVED',before:menuPoint.before,after:menuPoint.before,title:menuPoint.title,conversationId:menuPoint.conversationId,actionText:archivePoint.text,confirmation:'UNARCHIVE_ACTION_VISIBLE'};
    const activated=await activateArchiveMenuItem(p);
    if(!activated?.ok)return activated||{ok:false,status:'ARCHIVE_ACTION_ACTIVATION_FAILED'};
    const deadline=Date.now()+10000;
    while(Date.now()<deadline){
      await sleep(250);
      await p.call('Runtime.evaluate',{expression:`(()=>{const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!==\'none\'&&s.visibility!==\'hidden\'};const norm=e=>(e?.innerText||e?.textContent||'\'').toLowerCase();const dialogs=[...document.querySelectorAll(\'[role="dialog"],[data-testid*="modal" i]\')].filter(vis);for(const d of dialogs){const b=[...d.querySelectorAll(\'button\')].filter(vis).find(x=>[\'archive\',\'lưu trữ\',\'xác nhận\',\'confirm\'].some(k=>norm(x).includes(k)));if(b){b.click();return true;}}return false;})()`,returnByValue:true}).catch(()=>{});
      const state=(await p.call('Runtime.evaluate',{expression:archiveConfirmExpr(menuPoint.before,menuPoint.conversationId),returnByValue:true},3000)).result.value;
      if(state?.sameConversation===false||state?.unarchiveVisible===true){
        const confirmation=state?.unarchiveVisible===true?'UNARCHIVE_ACTION_VISIBLE':'LEFT_CURRENT_CONVERSATION';
        return{ok:true,status:'ARCHIVED',before:menuPoint.before,after:state?.url||null,title:menuPoint.title,conversationId:menuPoint.conversationId,actionText:archivePoint.text,confirmation};
      }
    }
    return{ok:false,status:'ARCHIVE_NOT_CONFIRMED_LEFT_CURRENT_CONVERSATION',before:menuPoint.before,title:menuPoint.title,conversationId:menuPoint.conversationId};
  }finally{p.close();}
}

function newChatExpr(){return `(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms));const vis=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const before=location.href;const buttons=[...document.querySelectorAll('button,[role="button"]')].filter(e=>vis(e)&&/trò chuyện mới|đoạn chat mới|new chat/i.test((e.getAttribute('aria-label')||e.innerText||'').trim()));const preferred=buttons.find(e=>/trong tigeriq ai lab/i.test((e.getAttribute('aria-label')||'').trim()))||buttons[0];if(!preferred)return{ok:false,status:'NEW_CHAT_BUTTON_NOT_FOUND'};preferred.click();for(let i=0;i<40;i++){await sleep(250);const c=[...document.querySelectorAll('#prompt-textarea,[contenteditable="true"][role="textbox"],textarea')].find(vis);if(c&&(!/\\/c\\//.test(location.pathname)||location.href!==before))return{ok:true,status:'NEW_CHAT_READY',url:location.href}}return{ok:false,status:'NEW_CHAT_NOT_CONFIRMED',url:location.href}})()`; }
function newChatContextExpr(){
  return `(()=>{const v=e=>{const r=e?.getBoundingClientRect(),s=e&&getComputedStyle(e);return !!e&&r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const composer=Boolean([...document.querySelectorAll('#prompt-textarea,[contenteditable="true"][role="textbox"],textarea')].find(v));const projectDraftLabels=['thay đổi dự án: tigeriq ai lab','change project: tigeriq ai lab'];const projectDraftReady=[...document.querySelectorAll('button,[role="button"]')].some(e=>v(e)&&projectDraftLabels.includes((e.getAttribute('aria-label')||'').trim().toLowerCase()));return{url:location.href,pathname:location.pathname,composer,projectDraftReady}})()`;
}
async function newChat(target){
  const p=await pageRpc(target);
  try{
    const first=(await p.call('Runtime.evaluate',{expression:newChatExpr(),awaitPromise:true,returnByValue:true,userGesture:true},12000)).result.value;
    if(!first?.ok)return first;
    if(!NV02_HOME_URL)return{ok:false,status:'NV02_HOME_URL_MISSING'};
    const expected=new URL(NV02_HOME_URL);
    const current=(await p.call('Runtime.evaluate',{expression:newChatContextExpr(),returnByValue:true},3000)).result.value;
    if(current?.composer&&current?.projectDraftReady===true)return{ok:true,status:'NEW_CHAT_PROJECT_DRAFT_READY',url:current.url};
    if(current?.pathname===expected.pathname&&current?.composer)return first;
    await p.call('Page.navigate',{url:NV02_HOME_URL});
    const deadline=Date.now()+12000;
    while(Date.now()<deadline){
      await sleep(250);
      try{
        const state=(await p.call('Runtime.evaluate',{expression:newChatContextExpr(),returnByValue:true},3000)).result.value;
        if(state?.composer&&state?.projectDraftReady===true)return{ok:true,status:'NEW_CHAT_PROJECT_DRAFT_READY',url:state.url};
        if(state?.pathname===expected.pathname&&state?.composer)return{ok:true,status:'NEW_CHAT_PROJECT_CONTEXT_RECOVERED',url:state.url};
      }catch{}
    }
    return{ok:false,status:'NEW_CHAT_PROJECT_CONTEXT_NOT_RECOVERED',url:current?.url||first?.url||null};
  }finally{p.close();}
}

async function rotateNv02ToFreshChat(target,state,reason,{idle=false}={}){
  const now=Date.now();
  return withNv02Mutation(async()=>{
    let ui=await uiStateRaw(target).catch(()=>null);
    if(ui?.securityBlock)return{ok:false,status:ui.securityBlock};
    if(ui?.uiBusy===true||ui?.stopVisible===true)return{ok:false,status:'CHAT_ROTATION_DEFERRED_WORKING'};
    if(hasCurrentNv02Chat(ui?.url)){
      const archived=await archiveChat(target);
      if(!archived?.ok)return{ok:false,status:archived?.status||'CHAT_ROTATION_ARCHIVE_FAILED'};
      await sleep(600);
      ui=await uiStateRaw(target).catch(()=>null);
    }
    let fresh={ok:true,status:'FRESH_PROJECT_DRAFT_ALREADY_READY',url:ui?.url||null};
    if(!(isNv02ProjectContext(ui?.url)&&!hasCurrentNv02Chat(ui?.url)&&ui?.composerReady===true)){
      fresh=await newChat(target);
      if(!fresh?.ok)return{ok:false,status:fresh?.status||'CHAT_ROTATION_NEW_CHAT_FAILED'};
    }
    let reset={...loadNv02Continuity(),
      dispatchesInChat:0,chatStartedAt:now,rotationRetryAt:0,
      verifiedChatUrl:'',resumeChatUrl:'',modelVerifiedAt:'',
      crashResumePending:false,crashResumeUrl:'',
      pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,
      workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:0,stalledChecks:0,
      lastIdleMarkerSignature:'',idleWakeBaselineSignature:''
    };
    if(idle){
      try{fs.writeFileSync(NV02_IDLE_MARKER,`${new Date().toISOString()} READY_NO_ELIGIBLE_WORK`);}catch{}
      reset={...reset,idleState:'READY_NO_ELIGIBLE_WORK',nextIdleWakeAt:nextRandomAt(now,NV02_IDLE_WAKE_MIN_MS,NV02_IDLE_WAKE_MAX_MS),nextContinueAt:0};
    }else{
      try{fs.unlinkSync(NV02_IDLE_MARKER);}catch{}
      reset={...reset,idleState:'',nextIdleWakeAt:0,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
    }
    saveNv02Continuity(reset);
    const ready=await waitForNv02Composer(target,30000)||await uiStateRaw(target).catch(()=>null);
    if(ready?.securityBlock)return{ok:false,status:ready.securityBlock};
    const verified=await ensureNv02ModelProfile(target);
    if(verified?.uiBusy===true||verified?.uiPhase==='WORKING')return{ok:false,status:'CHAT_ROTATION_FRESH_CONTEXT_NOT_IDLE'};
    if(idle){
      const finalIdle={...loadNv02Continuity(),idleState:'READY_NO_ELIGIBLE_WORK',pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,nextContinueAt:0};
      saveNv02Continuity(finalIdle);
      await continuityEvent('NV02_CHAT_ROTATED_FRESH',{reason,idle:true,chatStartedAt:finalIdle.chatStartedAt,nextIdleWakeAt:finalIdle.nextIdleWakeAt});
      return{ok:true,status:'NV02_CHAT_ROTATED_IDLE',reason};
    }
    const prompt=pickNv02ContinuePrompt(state?.lastPrompt);
    const dispatched=await dispatch(target,prompt);
    if(!dispatched?.ok)return{ok:false,status:dispatched?.status||'CHAT_ROTATION_CONTINUE_FAILED'};
    const active={...loadNv02Continuity(),
      idleState:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:now,
      nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),
      lastPrompt:prompt,dispatchesInChat:1,lastPhase:'WORKING',
      lastIdleMarkerSignature:'',idleWakeBaselineSignature:''
    };
    saveNv02Continuity(active);
    await continuityEvent('NV02_CHAT_ROTATED_FRESH',{reason,idle:false,chatStartedAt:active.chatStartedAt,dispatchesInChat:active.dispatchesInChat,prompt,evidence:dispatched.evidence||null});
    return{ok:true,status:'NV02_CHAT_ROTATED_AND_CONTINUE_DISPATCHED',reason,prompt};
  },'NV02_CHAT_ROTATION',120000);
}

async function reloadTarget(target){const p=await pageRpc(target);try{const pacingMs=await stabilityPace();log('UI_STABILITY_PACING',{action:'RELOAD',delayMs:pacingMs});await p.call('Page.reload',{ignoreCache:false});return{ok:true,status:'RELOADED',pacingMs};}finally{p.close();}}
async function waitForPostReloadNv02Ui(target,timeoutMs=12000){
  const deadline=Date.now()+timeoutMs;let last=null,busySignature='',busyStable=0,readySince=0;
  while(Date.now()<deadline){
    await sleep(750);
    const ui=await uiState(target).catch(()=>null);if(!ui)continue;last=ui;
    if(ui.securityBlock)return ui;
    if(ui.uiBusy===true){
      const sig=String(ui.activitySignature||'');
      busyStable=sig&&sig===busySignature?busyStable+1:1;busySignature=sig;readySince=0;
      if(busyStable>=2)return ui;
      continue;
    }
    busySignature='';busyStable=0;
    if(ui.uiPhase==='READY'){
      if(!readySince)readySince=Date.now();
      if(Date.now()-readySince>=1500)return ui;
    }else readySince=0;
  }
  return last;
}
async function waitForNv02Composer(target,timeoutMs=30000){
  const deadline=Date.now()+timeoutMs;let last=null;
  while(Date.now()<deadline){
    last=await uiState(target).catch(()=>null);
    if(last?.securityBlock)throw new Error(last.securityBlock);
    if(last?.uiBusy===true||last?.uiPhase==='WORKING'||last?.composerReady===true)return last;
    await sleep(500);
  }
  return last;
}
async function waitForNv02PreservedChatSettled(target,expectedUrl,timeoutMs=30000){
  const deadline=Date.now()+timeoutMs;let last=null;
  while(Date.now()<deadline){
    last=await uiStateRaw(target).catch(()=>null);
    if(!last){await sleep(750);continue}
    if(last?.securityBlock)throw new Error(last.securityBlock);
    if(!sameNv02Chat(last?.url,expectedUrl))return{ok:false,status:'PRESERVED_CHAT_URL_CHANGED',ui:last};
    if(last?.uiBusy===true&&!last?.chatLoadError&&!last?.connectionPending)return{ok:true,status:'PRESERVED_CHAT_WORKING',ui:last};
    if(last?.composerReady===true&&last?.modelControlPresent===true&&Boolean(last?.reasoningEffort))return{ok:true,status:'PRESERVED_CHAT_UI_SETTLED',ui:last};
    await sleep(750);
  }
  return{ok:false,status:'PRESERVED_CHAT_UI_NOT_SETTLED',ui:last};
}
function nv02BootModelCheckTransient(error){
  return /MODEL_CONTROL_NOT_EXACT_OR_UNIQUE|MODEL_SELECTOR_OPEN_FAILED|MODEL_PROFILE_MISMATCH|GPT_6_OPTION_NOT_UNIQUE|GPT_6_SELECT_FAILED|REASONING_LOW_SELECT_FAILED|REASONING_LOW_VERIFY_UNAVAILABLE|REASONING_CONTROL_NOT_EXACT_OR_UNIQUE|CDP_TIMEOUT|operation was aborted|AbortError|TimeoutError/i.test(String(error?.message||error));
}
async function ensureNv02LocalReadyLocked(target,initialUi=null,{forceFresh=false}={}){
  let ui=initialUi||await uiState(target);
  if(ui?.securityBlock)throw new Error(ui.securityBlock);
  if(ui?.uiBusy===true||ui?.uiPhase==='WORKING')return ui;
  const inProject=()=>isNv02ProjectContext(ui?.url)||ui?.projectDraftReady===true;
  if(forceFresh||!inProject()){
    await navigate(target,NV02_HOME_URL);
    await sleep(1200);
    ui=await waitForNv02Composer(target,30000)||await uiState(target);
  }else if(ui?.composerReady!==true){
    ui=await waitForNv02Composer(target,30000)||ui;
  }
  if(ui?.securityBlock)throw new Error(ui.securityBlock);
  if(ui?.uiBusy===true||ui?.uiPhase==='WORKING')return ui;
  if(ui?.composerReady!==true){
    const recovered=await recoverNv02ProjectContext(target);
    if(!recovered?.ok)throw new Error(recovered?.status||'NV02_LOCAL_PROJECT_RECOVERY_FAILED');
    ui=await waitForNv02Composer(target,20000)||await uiState(target);
  }
  if(ui?.composerReady!==true)throw new Error('NV02_LOCAL_COMPOSER_NOT_READY');
  if(!forceFresh)return ui;
  const verified=await ensureNv02ModelProfile(target);
  if(verified?.securityBlock)throw new Error(verified.securityBlock);
  if(verified?.uiPhase!=='READY'||verified?.composerReady!==true)throw new Error('NV02_LOCAL_READY_NOT_REACHED');
  return verified;
}
async function waitForIdleAfterSubmission(target,timeoutMs=45000,stableReadyMs=5000){
  const deadline=Date.now()+timeoutMs;let readySince=0;
  while(Date.now()<deadline){
    await sleep(1200);
    const ui=await uiState(target);
    if(ui.securityBlock)throw new Error(ui.securityBlock);
    if(!ui.uiBusy&&ui.uiPhase==='READY'){
      if(!readySince)readySince=Date.now();
      if(Date.now()-readySince>=stableReadyMs)return ui;
    }else readySince=0;
  }
  throw new Error('NV02_STABLE_READY_TIMEOUT');
}
async function withNv02Mutation(fn,purpose='NORMAL',ttlMs=30000){
  if(nv02MutationBusy)return{ok:false,status:'MUTATION_LEASE_BUSY'};
  nv02MutationBusy=true;
  let sharedLease=null;
  let sharedMode='CONTROLLER';
  try{
    try{
      sharedLease=await acquireBridgeMutationLease('NV02',purpose,ttlMs);
      if(!sharedLease){
        log('NV02_SHARED_MUTATION_BUSY',{purpose,ttlMs});
        return{ok:false,status:'MUTATION_LEASE_BUSY'};
      }
    }catch(error){
      const message=String(error?.message||error);
      const unavailable=/fetch failed|ECONNREFUSED|ECONNRESET|AbortError|TimeoutError|UND_ERR_CONNECT_TIMEOUT/i.test(message);
      if(!unavailable){
        log('NV02_SHARED_MUTATION_DENIED',{purpose,error:message});
        return{ok:false,status:'MUTATION_LEASE_BUSY'};
      }
      sharedMode='LOCAL_FALLBACK';
      log('NV02_SHARED_MUTATION_CONTROLLER_UNAVAILABLE',{purpose,error:message});
    }
    log('NV02_LOCAL_MUTATION_ACQUIRED',{purpose,ttlMs,sharedMode});
    return await fn();
  }finally{
    if(sharedLease)await releaseBridgeMutationLease('NV02',sharedLease);
    nv02MutationBusy=false;
    log('NV02_LOCAL_MUTATION_RELEASED',{purpose,sharedMode});
  }
}
async function dispatchNaturalContinueLocked(target,state,now){
  if(Number(state.dispatchesInChat||0)>=CYCLE_LIMIT)return;
  await scrollToBottom(target).catch(()=>{});
  const selected=await chooseLocalContinuePrompt('NV02',state);
  const prompt=selected.prompt;
  const result=await dispatch(target,prompt);
  if(!result?.ok)throw new Error(result?.status||'LOCAL_CONTINUE_DISPATCH_FAILED');
  const next={...state,coreJobId:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:now,lastPrompt:prompt,dispatchesInChat:Number(state.dispatchesInChat||0)+1,stalledChecks:0,lastPhase:'WORKING',workingSignature:'',workingUnchangedChecks:0,workingRecheckAt:nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS),nextProgressCheckAt:now+WORKING_PROGRESS_CHECK_MS,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
  saveNv02Continuity(next);
  await continuityEvent('LOCAL_CONTINUE_DISPATCHED',{prompt,promptSource:selected.source,evidence:result.evidence||null,nextContinueAt:next.nextContinueAt,dispatchesInChat:next.dispatchesInChat});
  return next;
}
async function dispatchNaturalContinue(target,state,now){
  return withNv02Mutation(()=>dispatchNaturalContinueLocked(target,state,now),'CONTINUITY_CONTINUE');
}
async function noteNv02CommandDispatch(){
  const now=Date.now();
  const state=loadNv02Continuity();
  const preservedF5At=state.nextPeriodicF5At;
  const preservedRefreshAt=state.nextRefreshAt;
  state.dispatchesInChat=Number(state.dispatchesInChat||0)+1;
  state.workingRecheckAt=nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS);
  state.nextProgressCheckAt=now+WORKING_PROGRESS_CHECK_MS;
  state.stalledChecks=0;
  state.pendingContinue=false;
  state.awaitingWorkStart=true;
  state.awaitingWorkStartSince=now;
  state.nextPeriodicF5At=preservedF5At;
  state.nextRefreshAt=preservedRefreshAt;
  saveNv02Continuity(state);
  await continuityEvent('DISPATCH_CONTINUITY_GUARD_ARMED',{nextPeriodicF5At:state.nextPeriodicF5At,nextRefreshAt:state.nextRefreshAt,workingRecheckAt:state.workingRecheckAt});
}

async function reopenNv02PeriodicWorker(w,target,state,now,phase){
  const beforeUrl=String(target?.url||'');
  if(phase==='WORKING')return{ok:false,status:'NV02_PERIODIC_REOPEN_DEFERRED_WORKING'};
  const prepared=await prepareWorkerForPlannedRestart(w,target,await uiStateRaw(target).catch(()=>null));
  if(!prepared?.ok)return prepared||{ok:false,status:'NV02_PERIODIC_RESTART_PREP_FAILED'};
  const resumeUrl=isRestorableNv02Chat(prepared.url)?String(prepared.url):NV02_HOME_URL;
  const checkpointed={...state,resumeChatUrl:resumeUrl,modelVerifiedAt:'',lastPhase:phase,workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:0,crashResumePending:false,crashResumeUrl:''};
  saveNv02Continuity(checkpointed);
  await continuityEvent('PERIODIC_RESTART_CHECKPOINTED',{phase,resumeUrl,nextRefreshAt:checkpointed.nextRefreshAt,nextPeriodicF5At:checkpointed.nextPeriodicF5At});
  const closed=await withWorkerMutation(w.id,async(lease)=>{
    await post(`/api/utility/workers/${w.id}/plan-refresh`,w.id,{reason:'PERIODIC_2_4H_RESET',leaseOwnerId:lease.ownerId,leaseId:lease.leaseId});
    await closeWorker(w,target);
    return {ok:true,status:'NV02_PERIODIC_WORKER_CLOSED'};
  },'NV02_PERIODIC_REOPEN_CLOSE',60000);
  if(closed?.status==='MUTATION_LEASE_BUSY')return{ok:false,status:'MUTATION_LEASE_BUSY'};

  await sleep(1200);
  let replacement=null,lastError=null;
  for(let attempt=1;attempt<=WORKER_RESET_MAX_ATTEMPTS;attempt+=1){
    try{
      await post(`/api/utility/workers/${w.id}/safe-recover`,w.id,{reason:'PERIODIC_2_4H_RESET'},120000);
      for(let poll=0;poll<20;poll+=1){
        await sleep(750);
        try{
          const list=await targets(workerPort(w));
          replacement=await pruneDuplicates(w,list);
          if(replacement)break;
        }catch{}
      }
      if(!replacement)throw new Error('NV02_PERIODIC_REOPEN_TARGET_NOT_FOUND');
      if(resumeUrl&&isNv02ProjectContext(resumeUrl)&&!sameNv02Chat(replacement.url,resumeUrl)&&replacement.url!==resumeUrl){
        const navigated=await withWorkerMutation(w.id,async()=>{
          await navigate(replacement,resumeUrl);
          await sleep(1200);
          return {ok:true,status:'NV02_PERIODIC_RESUME_URL_OPENED'};
        },'NV02_PERIODIC_RESUME_URL',30000);
        if(navigated?.status==='MUTATION_LEASE_BUSY')throw new Error('MUTATION_LEASE_BUSY');
      }
      break;
    }catch(error){
      lastError=error;
      replacement=null;
      await sleep(attempt*1500);
    }
  }
  if(!replacement)throw lastError||new Error('NV02_PERIODIC_REOPEN_FAILED');

  const after=applyNv02DurableVerifiedModelProfile(await uiState(replacement).catch(()=>null));
  const afterPhase=deriveNv02Phase(after||{});
  const recovered={...checkpointed,
    nextRefreshAt:nextRandomAt(now,REFRESH_MIN_MS,REFRESH_MAX_MS),
    nextPeriodicF5At:checkpointed.nextPeriodicF5At,
    verifiedChatUrl:isRestorableNv02Chat(resumeUrl)?resumeUrl:'',
    modelVerifiedAt:'',
    crashResumePending:false,
    crashResumeUrl:'',
    resumeChatUrl:'',
    lastPhase:afterPhase||phase,
    workingSignature:'',
    workingUnchangedChecks:0,
    nextProgressCheckAt:now+WORKING_PROGRESS_CHECK_MS,
    stalledChecks:0
  };
  saveNv02Continuity(recovered);
  bootFreshContextPending.add('NV02');
  await continuityEvent('PERIODIC_RESTART_COMPLETED',{beforeUrl,resumeUrl,afterUrl:after?.url||replacement.url||null,beforePhase:phase,afterPhase:afterPhase||null,nextRefreshAt:recovered.nextRefreshAt,nextPeriodicF5At:recovered.nextPeriodicF5At,preservedChat:isRestorableNv02Chat(resumeUrl)});
  return{ok:true,status:'NV02_PERIODIC_REOPENED',state:recovered};
}
async function maybeNv02Continuity(w,target,ui,{allowContinue=true}={}){
  const now=Date.now();let state=loadNv02Continuity();
  const runGraceUntil=Number(workerRunGraceUntil.get('NV02')||0);
  if(runGraceUntil>now){
    await continuityEvent('LOCAL_RUN_BACKGROUND_SUPPRESSED',{runGraceUntil});
    return;
  }
  if(runGraceUntil)workerRunGraceUntil.delete('NV02');
  const previousPhase=String(state.lastPhase||'STALLED');
  ui=applyNv02DurableVerifiedModelProfile(ui);
  const phase=deriveNv02Phase(ui||{});
  const currentChat=hasCurrentNv02Chat(ui?.url);
  const currentTrackedWork=currentChat;
  if(state.postF5RecoveryPending===true){
    const postF5StableUi=(currentChat||isNv02ProjectContext(ui?.url))&&ui?.composerReady===true&&!ui?.chatLoadError&&!ui?.connectionPending&&!ui?.securityBlock;
    if(postF5StableUi&&Number(state.postF5StableSince||0)<=0){
      state={...state,postF5StableSince:now};
      saveNv02Continuity(state);
      await continuityEvent('POST_F5_STABLE_GRACE_ARMED',{postF5StableSince:state.postF5StableSince,stableGraceMs:NV02_POST_F5_STABLE_GRACE_MS});
    }else if(postF5StableUi&&Number(state.postF5StableSince||0)>0&&(now-Number(state.postF5StableSince||0))>=NV02_POST_F5_STABLE_GRACE_MS){
      state={...state,postF5RecoveryPending:false,postF5StableSince:0};
      saveNv02Continuity(state);
      await continuityEvent('POST_F5_STABLE_GRACE_SATISFIED',{stableForMs:now-Number(state.postF5StableSince||0)});
    }else if(!postF5StableUi&&Number(state.postF5StableSince||0)>0){
      state={...state,postF5StableSince:0};
      saveNv02Continuity(state);
      await continuityEvent('POST_F5_STABLE_GRACE_RESET',{reason:'UI_NOT_STABLE'});
    }
  }
  if(currentChat&&ui?.modelExact===true&&ui?.modelReady===true&&String(state.verifiedChatUrl||'')!==String(ui?.url||'')){
    state={...state,verifiedChatUrl:String(ui.url),modelVerifiedAt:String(ui.verifiedAt||new Date().toISOString())};
    saveNv02Continuity(state);
  }
  const terminalMarker = String(ui?.assistantTerminal || '');
  const leaseReleased = /lease.*(?:đã nhả|da nha)|(?:đã nhả|da nha).*lease/i.test(String(ui?.assistantResultTail || ''));
  const workFinishedInChat = currentChat && phase === 'READY' && (
    ['DONE', 'TIGERIQ_CHAT_ROTATE_READY', 'BLOCKED', 'EXTERNAL_WAIT'].includes(terminalMarker) || leaseReleased
  );
  if (workFinishedInChat) {
    const rotateReason = `NV02_WORK_COMPLETED_${terminalMarker || 'LEASE_RELEASED'}`;
    await continuityEvent('NV02_WORK_COMPLETED_ROTATE_INITIATED', {
      url: ui?.url || null,
      terminal: terminalMarker,
      reason: rotateReason
    });
    const rotated = await rotateNv02ToFreshChat(target, state, rotateReason, { idle: false });
    if (rotated?.ok) {
      await continuityEvent('NV02_WORK_COMPLETED_ROTATE_SUCCESS', {
        status: rotated.status,
        prompt: rotated.prompt
      });
      return;
    } else {
      await continuityEvent('NV02_WORK_COMPLETED_ROTATE_FAILED', {
        status: rotated?.status || null
      });
      state = { ...loadNv02Continuity(), nextContinueAt: now + 10000 };
      saveNv02Continuity(state);
      return;
    }
  }

  if(phase==='READY'&&terminalMarker==='READY_NO_ELIGIBLE_WORK'&&String(ui?.assistantSignature||'')!==String(state.lastIdleMarkerSignature||'')){
    try{fs.writeFileSync(NV02_IDLE_MARKER,`${new Date().toISOString()} READY_NO_ELIGIBLE_WORK`);}catch{}
    state={...state,idleState:'READY_NO_ELIGIBLE_WORK',pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,nextContinueAt:0,nextIdleWakeAt:nextRandomAt(now,NV02_IDLE_WAKE_MIN_MS,NV02_IDLE_WAKE_MAX_MS),lastIdleMarkerSignature:String(ui?.assistantSignature||''),idleWakeBaselineSignature:''};
    saveNv02Continuity(state);
    await continuityEvent('READY_NO_ELIGIBLE_WORK',{durable:true,sourceTerminal:terminalMarker,nextIdleWakeAt:state.nextIdleWakeAt});
    return;
  }

  state={...state,lastPhase:phase,resumeChatUrl:''};saveNv02Continuity(state);
  if(phase!=='BLOCKED'&&ui?.scrollToBottomVisible===true&&now>=Number(state.nextViewFollowAt||0)){
    const locallyBusy=nv02MutationBusy||workerMutationBusy.has('NV02');
    const followed=locallyBusy
      ? {ok:false,status:'VIEW_FOLLOW_LOCAL_BUSY'}
      : await scrollToBottom(target).catch(error=>({ok:false,status:'VIEW_FOLLOW_ERROR',error:String(error?.message||error)}));
    state=loadNv02Continuity();
    const deferred=followed?.status==='VIEW_FOLLOW_LOCAL_BUSY';
    state={...state,nextViewFollowAt:deferred?now+5000:nextRandomAt(now,VIEW_FOLLOW_MIN_MS,VIEW_FOLLOW_MAX_MS)};
    saveNv02Continuity(state);
    await continuityEvent(deferred?'VIEW_FOLLOW_BOTTOM_DEFERRED':'VIEW_FOLLOW_BOTTOM',{status:followed?.status||null,pacingMs:followed?.pacingMs||null,nextViewFollowAt:state.nextViewFollowAt});
  }
  if(phase==='BLOCKED'){await continuityEvent('BLOCKED',{securityBlock:ui?.securityBlock||null});return;}
  if(Number(state.dispatchesInChat||0)>=CYCLE_LIMIT){
    if(phase!=='READY'||now<Number(state.rotationRetryAt||0))return;
    const rotated=await rotateNv02ToFreshChat(target,state,'CYCLE_LIMIT',{idle:false});
    if(rotated?.ok!==true){
      const retryAt=now+10*60*1000;
      saveNv02Continuity({...loadNv02Continuity(),pendingContinue:false,rotationRetryAt:retryAt});
      await continuityEvent('NV02_CYCLE_LIMIT_ROTATION_DEFERRED',{status:rotated?.status||'ROTATE_NOT_CONFIRMED',retryAt});
    }
    return;
  }
  if(now>=Number(state.nextRefreshAt||0)){
    let resetResult=null;
    try{
      resetResult=await reopenNv02PeriodicWorker(w,target,state,now,phase);
    }catch(error){
      const status=String(error?.message||error);
      state={...loadNv02Continuity(),nextRefreshAt:now+5*60*1000};
      saveNv02Continuity(state);
      await continuityEvent('PERIODIC_RESTART_REOPEN_BACKOFF',{status,nextRefreshAt:state.nextRefreshAt,nextPeriodicF5At:state.nextPeriodicF5At});
      const stillUsable=await uiState(target).then(()=>true).catch(()=>false);
      if(!stillUsable)return;
    }
    if(resetResult?.status==='MUTATION_LEASE_BUSY'){
      state={...loadNv02Continuity(),nextRefreshAt:now+60_000};
      saveNv02Continuity(state);
      await continuityEvent('PERIODIC_RESTART_LEASE_BUSY_BACKOFF',{nextRefreshAt:state.nextRefreshAt,nextPeriodicF5At:state.nextPeriodicF5At});
    }else if(resetResult?.status==='NV02_PERIODIC_REOPEN_DEFERRED_WORKING'){
      state={...loadNv02Continuity(),nextRefreshAt:now+5*60*1000};
      saveNv02Continuity(state);
      await continuityEvent('PERIODIC_RESTART_DEFERRED_WORKING',{nextRefreshAt:state.nextRefreshAt});
    }else if(resetResult?.ok===true){
      return;
    }
    state=loadNv02Continuity();
  }
  const bootContextTransitionPending=bootFreshContextPending.has('NV02');
  if(phase==='WORKING'&&now>=Number(state.nextPeriodicF5At||0)){
    state={...state,nextPeriodicF5At:nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS)};
    saveNv02Continuity(state);
    await continuityEvent('PERIODIC_F5_DEFERRED_WORKING',{nextPeriodicF5At:state.nextPeriodicF5At});
    return;
  }
  if(now>=Number(state.nextPeriodicF5At||0)){
    if(bootContextTransitionPending){
      await continuityEvent('PERIODIC_F5_OVERDUE_DEFERRED_FOR_BOOT_CONTEXT',{nextPeriodicF5At:state.nextPeriodicF5At,crashResumePending:state.crashResumePending===true});
    }else if(phase==='READY'&&state.pendingContinue===true&&now>=Number(state.nextContinueAt||0)){
      state={...state,nextPeriodicF5At:now+60_000};
      saveNv02Continuity(state);
      await continuityEvent('PERIODIC_F5_DEFERRED_PENDING_CONTINUE',{nextPeriodicF5At:state.nextPeriodicF5At});
    }else{
    if(state.postF5RecoveryPending===true){
      const stableSince=Number(state.postF5StableSince||0);
      const stableForMs=stableSince?Math.max(0,now-stableSince):0;
      if(!stableSince||stableForMs<NV02_POST_F5_STABLE_GRACE_MS){
        await continuityEvent('PERIODIC_F5_OVERDUE_WAITING_STABLE_GRACE',{nextPeriodicF5At:state.nextPeriodicF5At,postF5StableSince:stableSince,stableForMs,stableGraceMs:NV02_POST_F5_STABLE_GRACE_MS});
        return;
      }
      state={...state,postF5RecoveryPending:false,postF5StableSince:0};
      saveNv02Continuity(state);
      await continuityEvent('POST_F5_STABLE_GRACE_SATISFIED',{stableForMs,overdueByMs:Math.max(0,now-Number(state.nextPeriodicF5At||0))});
    }
    let refreshed;
    try{
      refreshed=await withNv02Mutation(async()=>{
        const fresh=applyNv02DurableVerifiedModelProfile(await uiState(target).catch(()=>null));
        const freshPhase=deriveNv02Phase(fresh||{});
        const beforeUrl=fresh?.url||ui?.url||null;
        const beforePhase=freshPhase||phase;
        const result=await reloadTarget(target);
        await sleep(1800);
        const after=await uiState(target).catch(()=>null);
        return {ok:true,status:result?.status||'RELOADED',beforeUrl,beforePhase,afterUrl:after?.url||null,afterPhase:after?.uiPhase||null};
      },'PERIODIC_F5_REFRESH',15000);
    }catch(error){
      const status=String(error?.message||error);
      state={...state,nextPeriodicF5At:now+5000,modelCheckBlockedUntil:now+30000};
      saveNv02Continuity(state);
      await continuityEvent('PERIODIC_F5_FAILED',{status,nextPeriodicF5At:state.nextPeriodicF5At});
      return;
    }
    if(refreshed?.status==='MUTATION_LEASE_BUSY'){
      state={...state,nextPeriodicF5At:now+5000};saveNv02Continuity(state);
      await continuityEvent('PERIODIC_F5_RETRY_LEASE_BUSY',{nextPeriodicF5At:state.nextPeriodicF5At});
      return;
    }
    const awaitingBeforeF5=state.awaitingWorkStart===true;
    state={...state,
      nextPeriodicF5At:nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS),
      pendingContinue:awaitingBeforeF5?false:true,
      awaitingWorkStart:awaitingBeforeF5,
      nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),
      workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:0,stalledChecks:0,modelCheckBlockedUntil:now+30000,
      postF5RecoveryPending:true,postF5StableSince:0
    };
    saveNv02Continuity(state);
    await continuityEvent('PERIODIC_F5_REFRESH',{beforeUrl:refreshed?.beforeUrl||null,beforePhase:refreshed?.beforePhase||phase,afterUrl:refreshed?.afterUrl||null,afterPhase:refreshed?.afterPhase||null,nextPeriodicF5At:state.nextPeriodicF5At,nextRefreshAt:state.nextRefreshAt,awaitingWorkStartPreserved:state.awaitingWorkStart===true});
    return;
    }
  }
  if(phase==='WORKING'){
    if(now<Number(state.nextProgressCheckAt||0))return;
    const signature=String(ui?.activitySignature||'');
    const same=Boolean(signature&&state.workingSignature===signature);
    const unchanged=same?Number(state.workingUnchangedChecks||0)+1:0;
    const workingRecheckAt=same
      ? (Number(state.workingRecheckAt)||nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS))
      : nextRandomAt(now,NV02_F5_MIN_MS,NV02_F5_MAX_MS);
    state={...state,awaitingWorkStart:false,awaitingWorkStartSince:0,stalledChecks:0,workingSignature:signature,workingUnchangedChecks:unchanged,workingRecheckAt,nextProgressCheckAt:now+WORKING_PROGRESS_CHECK_MS};
    saveNv02Continuity(state);
    await continuityEvent('WORKING_PROGRESS_CHECK',{workingUnchangedChecks:unchanged,workingRecheckAt:state.workingRecheckAt,nextProgressCheckAt:state.nextProgressCheckAt,signaturePresent:Boolean(signature)});
    if(unchanged>=MAX_WORKING_UNCHANGED_CHECKS){
      await continuityEvent('WORKING_LONG_RUNNING_NO_MUTATION',{workingUnchangedChecks:unchanged,workingRecheckAt:state.workingRecheckAt,nextProgressCheckAt:state.nextProgressCheckAt});
    }
    return;
  }
  const chatLoadRecoveryHandled=await maybeRecoverChatLoadError(w,target,ui,now);
  if(chatLoadRecoveryHandled)return;
  state=loadNv02Continuity();
  if(state.idleState==='READY_NO_ELIGIBLE_WORK'&&state.awaitingWorkStart!==true){
    if(Number(state.dispatchesInChat||0)>=CYCLE_LIMIT)return;
    if(phase==='READY'){
      const wakeAt=Number(state.nextIdleWakeAt)||now;
      if(now<wakeAt)return;
      state={...state,nextIdleWakeAt:now+60_000};
      saveNv02Continuity(state);
      let woke;
      try{
        woke=await withNv02Mutation(async()=>{
          const prompt=pickNv02ContinuePrompt(state.lastPrompt);
          const result=await dispatch(target,prompt);
          if(!result?.ok)throw new Error(result?.status||'NV02_IDLE_CONTINUE_WAKE_FAILED');
          return {...result,prompt};
        },'NV02_IDLE_CONTINUE_WAKE');
      }catch(error){
        state={...loadNv02Continuity(),nextIdleWakeAt:now+60_000};
        saveNv02Continuity(state);
        await continuityEvent('NV02_IDLE_CONTINUE_WAKE_UNCERTAIN',{error:String(error?.message||error),nextIdleWakeAt:state.nextIdleWakeAt});
        return;
      }
      if(woke?.status==='MUTATION_LEASE_BUSY'){
        state={...loadNv02Continuity(),nextIdleWakeAt:now+5000};saveNv02Continuity(state);return;
      }
      try{fs.unlinkSync(NV02_IDLE_MARKER);}catch{}
      state={...loadNv02Continuity(),idleState:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:now,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),lastPrompt:woke.prompt,dispatchesInChat:Number(state.dispatchesInChat||0)+1,lastPhase:'WORKING',lastIdleMarkerSignature:'',idleWakeBaselineSignature:String(ui?.assistantSignature||'')};
      saveNv02Continuity(state);
      await continuityEvent('NV02_IDLE_CONTINUE_WAKE_DISPATCHED',{prompt:woke.prompt,nextIdleWakeAt:null,evidence:woke?.evidence||null});
      return;
    }
  }
  if(bootFreshContextPending.has('NV02')&&phase!=='WORKING'){
    if(now<Number(state.modelCheckBlockedUntil||0))return;
    bootFreshContextPending.delete('NV02');
    state=loadNv02Continuity();
    const crashResumeUrl=state.crashResumePending===true&&isRestorableNv02Chat(state.crashResumeUrl)?String(state.crashResumeUrl):'';
    if(state.crashResumePending===true&&!crashResumeUrl){
      const skippedUrl=String(state.crashResumeUrl||'');
      state={...state,crashResumePending:false,crashResumeUrl:''};
      saveNv02Continuity(state);
      await continuityEvent('NV02_CRASH_CHAT_RESUME_SKIPPED_NON_DURABLE',{url:skippedUrl||null});
    }
    if(crashResumeUrl){
      const restored=await withNv02Mutation(async()=>{
        if(!sameNv02Chat(ui?.url,crashResumeUrl)){
          await navigate(target,crashResumeUrl);
          await sleep(1200);
        }
        const settled=await waitForNv02PreservedChatSettled(target,crashResumeUrl,30000);
        if(settled?.status==='PRESERVED_CHAT_WORKING'){
          saveNv02Continuity({...loadNv02Continuity(),crashResumePending:false,crashResumeUrl:''});
          return{ok:true,status:'CRASH_CHAT_RESTORED_WORKING'};
        }
        if(settled?.ok!==true)throw new Error(settled?.status||'CRASH_CHAT_RESTORE_NOT_SETTLED');
        await ensureNv02ModelProfile(target);
        saveNv02Continuity({...loadNv02Continuity(),crashResumePending:false,crashResumeUrl:''});
        return{ok:true,status:'CRASH_CHAT_RESTORED_READY'};
      },'NV02_CRASH_CHAT_RESTORE',90000);
      if(restored?.status==='MUTATION_LEASE_BUSY'){
        bootFreshContextPending.add('NV02');
        return;
      }
      await continuityEvent('NV02_CRASH_CHAT_RESTORED',{url:crashResumeUrl,status:restored?.status||null});
      return;
    }
    const bootReady=await withNv02Mutation(async()=>{
      const ready=await ensureNv02LocalReadyLocked(target,ui,{forceFresh:false});
      if(ready?.uiBusy===true||ready?.uiPhase==='WORKING')return{ok:true,status:'BOOT_CONTEXT_WORKING',ui:ready};
      const verified=await ensureNv02ModelProfile(target);
      return{ok:true,status:'BOOT_CONTEXT_VERIFIED',ui:verified};
    },'NV02_BOOT_CONTEXT_VERIFY',90000);
    if(bootReady?.status==='MUTATION_LEASE_BUSY'){
      bootFreshContextPending.add('NV02');
      return;
    }
    const bootUi=bootReady?.ui||ui;
    if(bootUi?.securityBlock){
      await continuityEvent('BOOT_CONTEXT_BLOCKED',{securityBlock:bootUi.securityBlock});
      return;
    }
    const terminalIdle=['READY_NO_ELIGIBLE_WORK',NV02_LEGACY_ROTATE_MARKER].includes(String(bootUi?.assistantTerminal||''));
    if(terminalIdle){
      try{fs.writeFileSync(NV02_IDLE_MARKER,`${new Date().toISOString()} READY_NO_ELIGIBLE_WORK`);}catch{}
      state={...loadNv02Continuity(),idleState:'READY_NO_ELIGIBLE_WORK',pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,nextContinueAt:0,nextIdleWakeAt:nextRandomAt(now,NV02_IDLE_WAKE_MIN_MS,NV02_IDLE_WAKE_MAX_MS),lastIdleMarkerSignature:String(bootUi?.assistantSignature||'')};
    }else{
      try{fs.unlinkSync(NV02_IDLE_MARKER);}catch{}
      state={...loadNv02Continuity(),idleState:'',pendingContinue:true,awaitingWorkStart:false,awaitingWorkStartSince:0,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),verifiedChatUrl:hasCurrentNv02Chat(bootUi?.url)?String(bootUi.url):String(state.verifiedChatUrl||'')};
    }
    saveNv02Continuity(state);
    await continuityEvent('BOOT_CONTEXT_PRESERVED_OR_RECOVERED',{status:bootReady?.status||null,url:bootUi?.url||null,currentChat:hasCurrentNv02Chat(bootUi?.url),terminalIdle});
    return;
  }
  if(phase==='READY'){
    if(state.awaitingWorkStart===true){
      if(!shouldRearmAwaitingWorkStart({phase,awaitingWorkStart:state.awaitingWorkStart,awaitingWorkStartSince:state.awaitingWorkStartSince,now})){
        // A READY observation alone is not an acknowledgement: do not resend until
        // WORKING has been observed, or the bounded acknowledgement window expires.
        return;
      }
      state=rearmAwaitingWorkStart(state,now);
      saveNv02Continuity(state);
      await continuityEvent('READY_AWAITING_WORK_START_TIMEOUT_REARMED',{awaitingWorkStartSince:state.awaitingWorkStartSince,timeoutMs:AWAITING_WORK_START_TIMEOUT_MS});
    }
    if(state.pendingContinue!==true){
      state={...state,pendingContinue:true,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
      saveNv02Continuity(state);
      await continuityEvent(previousPhase==='WORKING'?'READY_AFTER_WORKING_ARMED':'READY_ROLE_LOOP_ARMED',{nextContinueAt:state.nextContinueAt});
      return;
    }
    if(state.pendingContinue!==true)return;
    if(now<Number(state.nextContinueAt||0))return;
    const sent=await dispatchNaturalContinue(target,state,now);
    if(sent?.status==='MUTATION_LEASE_BUSY'){
      state={...state,nextContinueAt:now+5000};saveNv02Continuity(state);
    }
    return;
  }
  state={...state,stalledChecks:Math.min(NV02_STALLED_RESET_CHECKS,state.stalledChecks+1),nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS)};
  saveNv02Continuity(state);
  await continuityEvent('STALLED_CHECK',{stalledChecks:state.stalledChecks,nextContinueAt:state.nextContinueAt,reloadAt:NV02_STALLED_RELOAD_CHECKS});
  if(state.stalledChecks===NV02_STALLED_RELOAD_CHECKS){
    const result=await withNv02Mutation(()=>reloadTarget(target),'STALLED_RECOVERY');
    await continuityEvent('STALLED_RELOAD',{status:result?.status||null,stalledChecks:state.stalledChecks});
  }else if(state.stalledChecks>=NV02_STALLED_RESET_CHECKS){
    await continuityEvent('STALLED_HOT_LOOP_NO_CHECKPOINT',{stalledChecks:state.stalledChecks});
    const clean={...state,stalledChecks:0,workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:0,nextContinueAt:now};
    saveNv02Continuity(clean);
  }
}
async function handleCommand(w,target,command){
  const {action,payload={}}=command;
  if(action==='FOCUS') return focus(target).then(()=>({status:'FOCUSED'}));
  if(action==='LAYOUT') return layout(w,target,payload).then(()=>({status:'LAYOUT_APPLIED'}));
  if(action==='CLOSE_WINDOW') return closeWorker(w,target).then(()=>({status:'WINDOW_CLOSED'}));
  if(action==='NAVIGATE'){
    const u=new URL(String(payload.url||''));
    if(u.hostname!==expectedHost(w))throw new Error('BLOCKED_URL');
    await navigate(target,u.toString());
    if(u.toString()===String(w.homeUrl||'')){
      const fresh=await waitForWorkerFreshContext(w,target,30000);
      bootFreshContextPending.delete(w.id);
      await genericWorkerEvent(w.id,'ASSIGNMENT_FRESH_CONTEXT_ACKNOWLEDGED',{url:fresh?.url||u.toString()});
      return{status:'FRESH_CONTEXT_READY',url:fresh?.url||u.toString()};
    }
    return{status:'NAVIGATED'};
  }
  if(action==='MODEL_PREFLIGHT'){if(w.id!=='NV02')return{status:'MODEL_PREFLIGHT_NOT_REQUIRED'};return ensureNv02ModelProfile(target);}
  if(action==='LOCAL_CONTINUE_NOW'){
    if(bootFreshContextPending.has(w.id))return{status:'LOCAL_CONTINUE_DEFERRED_BOOT'};
    const stateBefore=w.id==='NV02'?loadNv02Continuity():loadWorkerContinuity(w.id);
    if(w.id==='NV02'&&Number(stateBefore.dispatchesInChat||0)>=CYCLE_LIMIT)return{status:'NV02_CYCLE_LIMIT_HOLD'};
    if(w.id==='NV02'&&stateBefore.idleState==='READY_NO_ELIGIBLE_WORK'&&stateBefore.awaitingWorkStart!==true){
      const raw=await uiState(target);
      const phase=deriveNv02Phase(raw||{});
      if(phase==='BLOCKED')throw new Error(raw?.securityBlock||'LOCAL_CONTINUE_BLOCKED');
      if(phase==='WORKING')return{status:'ALREADY_WORKING'};
      const ready=await waitForNv02Composer(target,30000)||raw;
      if(ready?.uiBusy===true||ready?.uiPhase==='WORKING')return{status:'ALREADY_WORKING'};
      const now=Date.now();
      const prompt=pickNv02ContinuePrompt(stateBefore.lastPrompt);
      const woke=await dispatch(target,prompt);
      if(!woke?.ok)throw new Error(woke?.status||'NV02_IDLE_CONTINUE_WAKE_FAILED');
      try{fs.unlinkSync(NV02_IDLE_MARKER);}catch{}
      saveNv02Continuity({...loadNv02Continuity(),idleState:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:now,nextContinueAt:nextRandomAt(now,CONTINUE_MIN_MS,CONTINUE_MAX_MS),lastPrompt:prompt,dispatchesInChat:Number(stateBefore.dispatchesInChat||0)+1,lastPhase:'WORKING',lastIdleMarkerSignature:'',idleWakeBaselineSignature:String(ready?.assistantSignature||'')});
      await continuityEvent('NV02_IDLE_CONTINUE_WAKE_DISPATCHED',{trigger:'LOCAL_CONTINUE_NOW',prompt,evidence:woke?.evidence||null});
      await noteNv02CommandDispatch();
      return{status:'NV02_IDLE_CONTINUE_WAKE_SUBMITTED',prompt};
    }
    if(w.id!=='NV02'){
      let controller=null;
      try{controller=await getControllerState();}
      catch(error){
        saveWorkerContinuity(w.id,{...stateBefore,pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,nextContinueAt:0});
        await genericWorkerEvent(w.id,'LOCAL_ASSIGNMENT_STATE_UNAVAILABLE',{error:String(error?.message||error),trigger:'LOCAL_CONTINUE_NOW'});
        return{status:'LOCAL_CONTINUE_ASSIGNMENT_STATE_UNAVAILABLE'};
      }
      const activeAssignment=activeLocalAssignment(controller,w.id);
      if(!activeAssignment){
        saveWorkerContinuity(w.id,{...stateBefore,pendingContinue:false,awaitingWorkStart:false,awaitingWorkStartSince:0,nextContinueAt:0});
        await genericWorkerEvent(w.id,'NO_ACTIVE_ASSIGNMENT_IDLE',{trigger:'LOCAL_CONTINUE_NOW'});
        return{status:'NO_ACTIVE_WORK'};
      }
    }
    if(stateBefore.awaitingWorkStart===true)return{status:'LOCAL_CONTINUE_ALREADY_DISPATCHED'};
    const raw=await uiState(target);
    const phase=w.id==='NV02'?deriveNv02Phase(raw||{}):deriveWorkerPhase(raw||{},{workerId:w.id});
    if(phase==='BLOCKED')throw new Error(raw?.securityBlock||'LOCAL_CONTINUE_BLOCKED');
    if(phase==='WORKING')return{status:'ALREADY_WORKING'};
    if(w.id==='NV02'){
      const ready=await waitForNv02Composer(target,30000)||raw;
      if(ready?.uiBusy===true||ready?.uiPhase==='WORKING')return{status:'ALREADY_WORKING'};
      const next=await dispatchNaturalContinueLocked(target,loadNv02Continuity(),Date.now());
      const submittedAt=Date.now();
      const runGraceUntil=rearmWorkerRunGrace(workerRunGraceUntil.get('NV02'),submittedAt,LOCAL_RUN_GRACE_MS);
      workerRunGraceUntil.set('NV02',runGraceUntil);
      log('LOCAL_RUN_SUBMISSION_GRACE_REARMED',{workerId:'NV02',submittedAt,runGraceUntil});
      await noteNv02CommandDispatch();
      return{status:'LOCAL_CONTINUE_SUBMITTED',prompt:next.lastPrompt};
    }
    if(phase!=='READY')return{status:'LOCAL_CONTINUE_NOT_READY',phase};
    const state=loadWorkerContinuity(w.id),selected=await chooseLocalContinuePrompt(w.id,state),prompt=selected.prompt;
    const r=await dispatch(target,prompt);
    if(!r?.ok)throw new Error(r?.status||'LOCAL_CONTINUE_DISPATCH_FAILED');
    saveWorkerContinuity(w.id,{...state,coreJobId:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:Date.now(),lastPrompt:prompt,lastPhase:'WORKING',stalledChecks:0,workingSignature:'',workingUnchangedChecks:0,nextProgressCheckAt:Date.now()+WORKING_PROGRESS_CHECK_MS,nextContinueAt:nextRandomAt(Date.now(),CONTINUE_MIN_MS,CONTINUE_MAX_MS)});
    await genericWorkerEvent(w.id,'LOCAL_CONTINUE_DISPATCHED',{prompt});
    return{status:'LOCAL_CONTINUE_SUBMITTED',prompt};
  }
  if(action==='NV02_IDLE'){if(w.id!=='NV02')return{status:'NV02_IDLE_ONLY'};const now=Date.now();fs.writeFileSync(NV02_IDLE_MARKER,`${new Date().toISOString()} READY_NO_ELIGIBLE_WORK`);const nextIdleWakeAt=nextRandomAt(now,NV02_IDLE_WAKE_MIN_MS,NV02_IDLE_WAKE_MAX_MS);saveNv02Continuity({...loadNv02Continuity(),idleState:'READY_NO_ELIGIBLE_WORK',pendingContinue:false,awaitingWorkStart:false,nextContinueAt:0,nextIdleWakeAt});await continuityEvent('READY_NO_ELIGIBLE_WORK',{durable:true,nextIdleWakeAt});return{status:'READY_NO_ELIGIBLE_WORK_IDLE'};}
  if(action==='DISPATCH'){
    const r=await dispatch(target,String(payload.text||''));
    if(!r?.ok)throw new Error(r?.status||'DISPATCH_FAILED');
    if(w.id==='NV02'){
      try{fs.unlinkSync(NV02_IDLE_MARKER);}catch{}
      saveNv02Continuity({...loadNv02Continuity(),idleState:'',pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:Date.now()});
      await noteNv02CommandDispatch();
    }else{
      const state=loadWorkerContinuity(w.id);
      saveWorkerContinuity(w.id,{...state,pendingContinue:false,awaitingWorkStart:true,awaitingWorkStartSince:Date.now(),lastPhase:'WORKING',stalledChecks:0,nextContinueAt:nextRandomAt(Date.now(),CONTINUE_MIN_MS,CONTINUE_MAX_MS)});
      await genericWorkerEvent(w.id,'ASSIGNED_WORK_DISPATCHED_GUARD_ARMED');
    }
    return r;
  }
  if(action==='ARCHIVE_CHAT'){const r=await archiveChat(target);if(!r?.ok)throw new Error(r?.status||'ARCHIVE_FAILED');return r;}
  throw new Error(`UNKNOWN_ACTION:${action}`);
}
async function postWorkerHeartbeat(w,target,ui,projectContextReady){
  const windowId=await windowIdFor(workerPort(w),target.id);
  const display={workArea:{left:0,top:0,width:Number(config.layout?.fallbackWorkAreaWidth||3277),height:1688}};
  const normalizedPhase=w.id==='NV02'?String(ui?.uiPhase||'STALLED'):deriveWorkerPhase(ui||{},{workerId:w.id});
  await post('/api/heartbeat',w.id,{workerId:w.id,state:normalizedPhase,windowId,tabId:target.id,url:ui.url,active:true,uiReady:ui.uiReady,uiPhase:normalizedPhase,composerReady:ui.composerReady,sendReady:ui.sendReady,stopVisible:ui.stopVisible,scrollToBottomVisible:ui.scrollToBottomVisible,authRequired:ui.authRequired===true,uiBusy:ui.uiBusy,securityBlock:ui.securityBlock,chatLoadError:ui.chatLoadError===true,connectionPending:ui.connectionPending===true,chatRetryReady:ui.chatRetryReady===true,modelControlPresent:ui.modelControlPresent,modelProfileStatus:ui.modelProfileStatus,modelName:ui.modelName,reasoningEffort:ui.reasoningEffort,modelReady:ui.modelReady,modelExact:ui.modelExact,verifiedAt:ui.verifiedAt,blockedReason:ui.blockedReason,assistantTerminal:ui.assistantTerminal??null,assistantSignature:ui.assistantSignature??null,assistantResultTail:ui.assistantResultTail??null,projectContextReady,display});
}

async function tickWorker(w){
  const backoff=workerConnectivityBackoff.get(w.id);
  if(backoff&&Date.now()<Number(backoff.until||0))return;
  if(busy.has(w.id))return;busy.add(w.id);
  try{
    const port=workerPort(w);const list=await targets(port);
    if(backoff){
      workerConnectivityBackoff.delete(w.id);
      log('WORKER_CONNECTIVITY_RECOVERED',{workerId:w.id,attempt:Number(backoff.attempt||0)});
    }
    const target=await pruneDuplicates(w,list);if(!target)return;
    const rawUi=await uiState(target);
    if(!rawUi||typeof rawUi!=='object'){
      log('UI_STATE_UNAVAILABLE_FAIL_CLOSED',{workerId:w.id,targetId:target?.id||null,targetUrl:target?.url||null});
      return;
    }
    const projectContextReady=w.id!=='NV02'||isNv02ProjectContext(rawUi.url)||rawUi.projectDraftReady===true;
    const localReady=projectContextReady&&rawUi?.composerReady===true&&!rawUi?.securityBlock&&!rawUi?.authRequired&&!rawUi?.chatLoadError&&!rawUi?.connectionPending;
    const ui=projectContextReady?(localReady?{...rawUi,uiReady:true,uiPhase:'READY'}:rawUi):{...rawUi,uiReady:false,uiPhase:'STALLED',modelReady:false};
    await postWorkerHeartbeat(w,target,ui,projectContextReady).catch(error=>log('CONTROLLER_TELEMETRY_UNAVAILABLE',{error:String(error?.message||error)}));
    if(await workerAutomationPaused(w.id)){
      if(w.id==='NV02')await continuityEvent('AUTO_ACTION_PAUSED',{phase:String(ui?.uiPhase||'STALLED')});
      else await genericWorkerEvent(w.id,'AUTO_ACTION_PAUSED',{phase:String(ui?.uiPhase||'STALLED')});
      return;
    }
    if(w.id==='NV03'&&ui.uiBusy!==true){
      await pruneNv03DuplicateTabs(w,list,target,ui).catch(error=>log('DUPLICATE_TAB_PRUNE_FAILED',{workerId:w.id,error:String(error?.message||error)}));
    }
    const localMutationBusy=workerMutationBusy.has(w.id)||(w.id==='NV02'&&nv02MutationBusy);
    if(!localMutationBusy){
      let command=null;
      try{command=await getCommand(w.id);}
      catch(error){log('CONTROLLER_COMMAND_POLL_FAILED',{workerId:w.id,error:String(error?.message||error)});}
      if(command){
        workerMutationBusy.add(w.id);
        if(w.id==='NV02')nv02MutationBusy=true;
        try{
          const result=await handleCommand(w,target,command);
          await post('/api/result',w.id,{workerId:w.id,commandId:command.id,ok:true,...(result||{})});
          log('CONTROLLER_COMMAND_EXECUTED',{workerId:w.id,commandId:command.id,action:command.action,status:result?.status||'OK'});
        }catch(error){
          const status=String(error?.status||error?.message||error);
          await post('/api/result',w.id,{workerId:w.id,commandId:command.id,ok:false,status}).catch(postError=>log('CONTROLLER_COMMAND_RESULT_POST_FAILED',{workerId:w.id,commandId:command.id,error:String(postError?.message||postError)}));
          log('CONTROLLER_COMMAND_FAILED',{workerId:w.id,commandId:command.id,action:command.action,status});
        }finally{
          workerMutationBusy.delete(w.id);
          if(w.id==='NV02')nv02MutationBusy=false;
        }
        return;
      }
    }
    if(w.id==='NV02'&&!projectContextReady&&!ui.securityBlock){
      if(ui.uiBusy===true||ui.stopVisible===true){
        await maybeNv02Continuity(w,target,ui,{allowContinue:false});
        return;
      }
      if(!NV02_HOME_URL){await continuityEvent('PROJECT_CONTEXT_RECOVERY_BLOCKED',{reason:'NV02_HOME_URL_MISSING',url:rawUi.url||null});return;}
      const recoveryState=loadNv02Continuity();
      if(Date.now()<Number(recoveryState.projectRecoveryRetryAt||0))return;
      const recovered=await withNv02Mutation(()=>recoverNv02ProjectContext(target),'PROJECT_CONTEXT_RECOVERY');
      if(recovered?.status==='MUTATION_LEASE_BUSY'){
        await continuityEvent('PROJECT_CONTEXT_RECOVERY_DEFERRED',{status:recovered.status,fromUrl:rawUi.url||null});
        return;
      }
      if(!recovered?.ok){
        const projectRecoveryRetryAt=Date.now()+30000;
        saveNv02Continuity({...loadNv02Continuity(),projectRecoveryRetryAt});
        await continuityEvent('PROJECT_CONTEXT_RECOVERY_FAILED',{status:recovered?.status||null,fromUrl:rawUi.url||null,lastUrl:recovered?.url||null,projectRecoveryRetryAt});
        return;
      }
      saveNv02Continuity({...loadNv02Continuity(),projectRecoveryRetryAt:0});
      await continuityEvent('PROJECT_CONTEXT_RECOVERY_NAVIGATED',{status:recovered.status,fromUrl:rawUi.url||null,toUrl:recovered?.url||null});
      return;
    }
    if(w.id==='NV02')await maybeNv02Continuity(w,target,ui);
    else if(CONTINUITY_WORKERS.includes(w.id))await maybeWorkerContinuity(w,target,ui);
  }catch(error){
    const msg=String(error?.message||error);
    const connectivityFailure=/fetch failed|ECONNREFUSED|ECONNRESET|CDP_LIST|CDP_OPEN|CDP_TIMEOUT|AbortError|TimeoutError|UND_ERR_CONNECT_TIMEOUT/i.test(msg);
    if(connectivityFailure){
      if(w.id==='NV02'){
        const continuity=loadNv02Continuity();
        if(continuity.postF5RecoveryPending===true&&Number(continuity.postF5StableSince||0)>0){
          saveNv02Continuity({...continuity,postF5StableSince:0});
          log('NV02_POST_F5_STABLE_GRACE_RESET',{reason:'CONNECTIVITY_FAILURE',error:msg});
        }
      }
      const prior=workerConnectivityBackoff.get(w.id);
      const maxAttempts=Number(prior?.maxAttempts)||Math.floor(2+Math.random()*4);
      const attempt=Number(prior?.attempt||0)+1;
      if(attempt<maxAttempts){
        const delayMs=randomDelay(15_000,60_000);
        const until=Date.now()+delayMs;
        workerConnectivityBackoff.set(w.id,{attempt,maxAttempts,until,lastError:msg});
        log('WORKER_CONNECTIVITY_RETRY_SCHEDULED',{workerId:w.id,attempt,maxAttempts,delayMs,until,error:msg});
      }else{
        workerConnectivityBackoff.delete(w.id);
        log('WORKER_CONNECTIVITY_RETRIES_EXHAUSTED',{workerId:w.id,attempt,maxAttempts,error:msg});
        try{
          if(w.id==='NV02'){
            const continuity=loadNv02Continuity();
            const activeCrash=continuity.lastPhase==='WORKING'||continuity.awaitingWorkStart===true;
            const crashUrl=isRestorableNv02Chat(continuity.verifiedChatUrl)?String(continuity.verifiedChatUrl):'';
            if(activeCrash&&crashUrl){
              saveNv02Continuity({...continuity,crashResumePending:true,crashResumeUrl:crashUrl});
              log('NV02_CRASH_CHAT_RESUME_ARMED',{crashResumeUrl:crashUrl,lastPhase:continuity.lastPhase,awaitingWorkStart:continuity.awaitingWorkStart===true});
            }
          }
          await post(`/api/utility/workers/${w.id}/safe-recover`,w.id,{reason:'CONNECTIVITY_RETRIES_EXHAUSTED'},120000);
          bootFreshContextPending.add(w.id);
          log('WORKER_CONNECTIVITY_CHROME_RESTART_REQUESTED',{workerId:w.id,attempt,maxAttempts});
        }catch(recoverError){
          const delayMs=randomDelay(15_000,60_000),until=Date.now()+delayMs;
          workerConnectivityBackoff.set(w.id,{attempt:0,maxAttempts:Math.floor(2+Math.random()*4),until,lastError:String(recoverError?.message||recoverError)});
          log('WORKER_CONNECTIVITY_RECOVERY_DEFERRED',{workerId:w.id,delayMs,until,error:String(recoverError?.message||recoverError)});
        }
      }
    }else if(!/CDP_LIST|AbortError|TimeoutError/.test(msg)){
      log('WORKER_TICK_ERROR',{workerId:w.id,error:msg});
    }
  }finally{busy.delete(w.id);}
}

async function tick(){
  const worker=config.workers.find(w=>w.id==='NV02');
  const workers=CONTINUITY_WORKERS.map((id)=>config.workers.find((w)=>w.id===id)).filter((w)=>w&&w.enabled!==false);
  if(!worker)log('NV02_CONFIG_MISSING');
  if(!workers.length){log('WORKER_CONFIG_MISSING',{expected:CONTINUITY_WORKERS});return;}
  await Promise.allSettled(workers.map((w)=>tickWorker(w)));
}
const NV02_OWNER_LOCK='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\nv02-canonical-owner.lock';
const WORKER_LOCK_DIR='D:\\TigerIQ\\Apps\\ChromeController\\Runtime\\worker-locks';
try{fs.mkdirSync(WORKER_LOCK_DIR,{recursive:true});}catch{}
function pidAlive(pid){try{process.kill(pid,0);return true;}catch{return false;}}
function workerOwnerLockPath(workerId){return workerId==='NV02'?NV02_OWNER_LOCK:join(WORKER_LOCK_DIR,`${workerId.toLowerCase()}-canonical-owner.lock`);}
function acquireWorkerOwnership(workerId){
  const lockPath=workerOwnerLockPath(workerId);
  for(let attempt=0;attempt<2;attempt++){
    try{
      const fd=fs.openSync(lockPath,'wx');
      try{fs.writeFileSync(fd,JSON.stringify({workerId,pid:process.pid,approvedHead:APPROVED_HEAD,sourceSha256:BRIDGE_SHA256,bridgePath:BRIDGE_PATH,acquiredAt:new Date().toISOString()}),'utf8');}finally{fs.closeSync(fd);}
      return;
    }catch(error){
      if(error?.code!=='EEXIST')throw error;
      let existing={};
      try{existing=JSON.parse(fs.readFileSync(lockPath,'utf8'));}catch{}
      if(Number(existing.pid)>0&&pidAlive(Number(existing.pid))){
        const legacy=workerId==='NV02'?'NV02_DUPLICATE_CANONICAL_OWNERSHIP':`WORKER_DUPLICATE_CANONICAL_OWNERSHIP:${workerId}`;
        log(workerId==='NV02'?'NV02_DUPLICATE_CANONICAL_OWNERSHIP':'WORKER_DUPLICATE_CANONICAL_OWNERSHIP',{workerId,existingPid:Number(existing.pid),incomingPid:process.pid,existingHead:existing.approvedHead||null});
        throw new Error(legacy);
      }
      try{fs.unlinkSync(lockPath);}catch{}
    }
  }
  throw new Error(workerId==='NV02'?'NV02_CANONICAL_OWNERSHIP_LOCK_FAILED':`WORKER_CANONICAL_OWNERSHIP_LOCK_FAILED:${workerId}`);
}
function releaseWorkerOwnership(workerId){
  try{
    const lockPath=workerOwnerLockPath(workerId);
    const existing=JSON.parse(fs.readFileSync(lockPath,'utf8'));
    if(Number(existing.pid)===process.pid)fs.unlinkSync(lockPath);
  }catch{}
}
function acquireNv02CanonicalOwnership(){return acquireWorkerOwnership('NV02');}
function releaseNv02CanonicalOwnership(){return releaseWorkerOwnership('NV02');}
const ownedWorkers=CONTINUITY_WORKERS.filter((id)=>config.workers.some((w)=>w.id===id&&w.enabled!==false));
if(ownedWorkers.includes('NV02'))acquireNv02CanonicalOwnership();
for(const id of ownedWorkers.filter((id)=>id!=='NV02'))acquireWorkerOwnership(id);
function releaseAllWorkerOwnership(){for(const id of ownedWorkers)releaseWorkerOwnership(id);}
process.once('exit',releaseAllWorkerOwnership);
process.once('SIGTERM',()=>{releaseAllWorkerOwnership();process.exit(0);});
process.once('SIGINT',()=>{releaseAllWorkerOwnership();process.exit(0);});

const bridgeServer=http.createServer((req,res)=>{if(req.url==='/health'){const provenanceVerified=Boolean(APPROVED_HEAD&&DEPLOY_ROOT&&EXPECTED_BRIDGE_SHA256&&EXPECTED_BRIDGE_SHA256===BRIDGE_SHA256);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,mode:'APP_CHROME_LOCAL_UI_ONLY',controllerRequired:false,controllerEnabledFlagIgnored:true,worker:'NV02',canonicalOwnership:true,workers:ownedWorkers,pid:process.pid,approvedHead:APPROVED_HEAD||null,deployRoot:DEPLOY_ROOT||null,sourceSha256:BRIDGE_SHA256,expectedSourceSha256:EXPECTED_BRIDGE_SHA256||null,provenanceVerified,continuity:loadNv02Continuity()}));return;}res.writeHead(404);res.end();});
bridgeServer.on('error',(error)=>{log('NV02_CANONICAL_OWNER_BIND_FAILED',{error:String(error),code:error?.code||null});releaseAllWorkerOwnership();process.exit(42);});
bridgeServer.listen(8799,'127.0.0.1',()=>log('BRIDGE_READY',{port:8799,mode:'APP_CHROME_LOCAL_UI_ONLY',controllerRequired:false,controllerEnabledFlagIgnored:true,canonicalOwnership:true,pid:process.pid,approvedHead:APPROVED_HEAD||null,sourceSha256:BRIDGE_SHA256,provenanceVerified:Boolean(APPROVED_HEAD&&DEPLOY_ROOT&&EXPECTED_BRIDGE_SHA256&&EXPECTED_BRIDGE_SHA256===BRIDGE_SHA256)}));
setInterval(()=>void tick(),3000).unref();
void tick();

