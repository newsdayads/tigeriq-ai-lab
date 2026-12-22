import { retireIdleCloudApiResources, isRetiredCloudApi } from '../shared/legacy-cloud-api-retirement.mjs';
import { s7ResourceList, probeS7Device } from './s7-local-inference.mjs';
import { evaluateGithubAutoworkOutput, reinforceGithubAutoworkPrompt, githubAutoworkAcceptanceRetryEligible, githubAutoworkAcceptanceRetryPrompt } from './github-autowork-acceptance.mjs';
import {installedLabVersion} from './installed-lab-version.mjs';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import {buildWorkHistory,recentCommentPages,latestComments} from '../shared/work-center-history.mjs';
import {sourceCompletionDiagnostic} from '../shared/work-order-acceptance-sync.mjs';
import { Pool } from 'pg';
import { createGeminiRateController } from '../shared/gemini-rate-control.mjs';
import { isManagerPrompt, isRetryableManagerOutputError, managerExhaustionRetryPlan, managerLocalRequestBody, managerProviderBodyForHost as _managerProviderBodyForHost, managerResponseFormatForHost, parseManagerJson, runBoundedManagerDecision } from './manager-json.mjs';
const PROVIDER_ALIAS = { openrouter: 'openrouter-free' };
const managerProviderBodyForHost = (provider, ...args) => {
  const normalized = PROVIDER_ALIAS[provider] ?? provider;
  return _managerProviderBodyForHost(normalized, ...args);
};
import { MANAGER_PENDING_JOB_STATUSES } from './manager-batch-policy.mjs';
import { normalizeObjectiveRoutingProfile, objectiveJobRoutingProfile, mayWaitAfterLocalFailure, effectiveCoreJobRoutingProfile, githubAutoworkEmployeeAllowlist, githubAutoworkZeroCostResource } from './objective-local-routing.mjs';
import { parseOwnerBacklogOrder, objectiveBacklogRank } from './owner-backlog-order.mjs';
import { FAILED_LOGICAL_JOB_BLOCK_SUMMARY, MANAGER_NO_PROGRESS_BLOCK_SUMMARY, campaignPromptRepairRetryCap, failedCampaignRuntimeRearmDecision, managerJobMaterializationDecision, managerLogicalJobIdentity, persistedPhaseZeroReviewRepairRecoveryEligible, phaseZeroReviewStrictAcceptanceRecoveryEligible, phaseZeroReviewHandoffTransportRecoveryEligible, providerPromptCompactionRecoveryEligible, providerPriorCampaignEvidenceRecoveryEligible } from './manager-job-policy.mjs';
import { NV09_EMPLOYEE_ID, NV09_MODEL, NV09_ENDPOINT, nv09ModelAvailability, registerNv09, runBoundedInferenceNv09 } from './registry.mjs';
// NV09_CANARY_MARKER
import { appendSkillContextToPrompt, focusedSkillRoutingText, matchAndLoadSkills } from './skill-loader.mjs';
import { extractUsageTokens, getObservationToolPruningReport, getTokenTelemetrySummary, recordTokenEvent } from './token-economizer.mjs';
import { PC_OPERATOR_MCP_TOOLS } from './pc-operator-mcp.mjs';
import { projectCoreExecutionResult, summarizeCoreJobEvidence } from './job-outcome-summary.mjs';
import { compileTaskPrompt, executionPacketFromPrompt, executionResultGate, assertExecutionResultAccepted, assertExecutionResultRoutable, strictExecutionRetryPrompt, repairCompactExecutionPrompt, compactLocalExecutionPrompt } from './task-prompt-compiler.mjs';
import { invokeNativeStructuredExecution, structuredExecutionSchema, compactStructuredExecutionSchema } from './ollama-native-structured.mjs';
import { buildSkillRoutingPreflight, finalizeSkillRoutingPreflight } from './skill-preflight.mjs';
import { buildSkillOutcomeObservation, recordSkillOutcome, skillFailureLoopDecision } from './skill-effectiveness.mjs';
import { buildManagerHistoryContext } from './context-gateway.mjs';
import { buildFailureLearningCandidates, failureLearningEventTypes } from './failure-learning.mjs';
import { SELF_AUDIT_CONTRACTS, anomalyMaterializationDecision, anomalyResolutionSignatures, evaluateSelfAudit, resolveRuntimeSourceIdentity, selfAuditFunctionalFailureKeys, syntheticSelfAuditCanary } from './self-audit.mjs';
import { CONTINUOUS_VERIFY_CADENCE_MS, cadenceContinuousVerifyDue, githubContinuousVerifyTrigger, runtimeContinuousVerifyTrigger, createContinuousVerifyPendingQueue } from './continuous-verify.mjs';
import { planContinuousVerifyRecovery, CONTINUOUS_VERIFY_RECOVERY_EVENT_LIMIT } from './continuous-verify-recovery.mjs';
import { observeRetiredActionsMainCi } from './main-ci-health.mjs';
import { autonomousRcaCanonicalAction, autonomousRcaMaterializationDedupe, buildImprovementWorkOrder, buildOwnerException, classifyAutonomousRca, dedupeAutonomousRca, syntheticAutonomousRcaCanary } from './autonomous-rca.mjs';
import { normalizeCampaignPhases, currentCampaignGoal, campaignPhaseCapability, campaignReviewIndependence, campaignPriorEvidenceContext, explicitJobRefsFromText, referencedJobEvidenceContext, referencedJobReviewExclusions, repairCampaignReviewPrompt, campaignTransition, makePhaseCheckpoint, campaignNeedsEvidence, campaignEvidenceJobId, verifyCampaignPhaseReceipt } from './campaign-runner.mjs';
import { buildAutonomousCodingHandoffWorkOrder, normalizeTerminalWorkItems, handoffGenerationKey, evaluateChildObjectiveStates, isCodingHandoff } from './work-handoff.mjs';
import { FUNCTIONAL_REPROBE_MAX, FUNCTIONAL_SUCCESS_TTL_MS, ROUTING_PROFILE_LABELS, createResourceId, deriveRoutingProfile, failurePolicy, diagnoseRoutingFailure, functionalReprobeCandidates, functionalRoutingReadiness, normalizeQuota, rankCandidates, rateLimitFailureState } from './smart-router.mjs';
import { runExecutionPreflight } from './execution-preflight.mjs';
import { periodicLocalProbeMode, shouldAnalyzeApiDoctorItem, API_DOCTOR_SAME_STATE_WINDOW_MS } from './local-work-admission.mjs';
import { detectIdleWithBacklog, routingFault } from './github-backlog-policy.mjs';
import { staleLeaseRecoveryPlan } from './job-recovery-policy.mjs';
import { withCoreRcaPgLease } from './core-rca-pg-lease.mjs';
import { withCoreManagerPgLock } from './manager-singleton-pg-lock.mjs';
import { runNv09PolystrataEditCanary, NV09_POLYSTRATA_MODEL } from '../tigeriq-coding-lane/nv09-polystrata.mjs';
import { withPc01LocalInferenceSlot,localInferenceBusy } from './pc01-local-inference-slot.mjs';
import { MANAGER_STALL_CYCLE_LIMIT, managerAcceptancePausePlan, managerCycleGuard, managerIdleStepStopPlan, managerTerminalProgressPlan } from './manager-cycle-policy.mjs';
import { evaluateCoreVNextShadowCycle } from './core-vnext-shadow.mjs';
import { isStabilityV2ResourceScope, stabilityV2BatchIdentityFromJobId, stabilityV2EmployeeAllowlist, stabilityV2OutputContract, stabilityV2Plan } from './stability-v2.mjs';
import { API_DOCTOR_CAPABILITY, apiDoctorGlobalAnalysisAdmission, apiDoctorAutoworkPriority, apiDoctorScannableEmployeeId, apiDoctorScanSignature, apiDoctorAction, apiDoctorCurrentFailure, apiDoctorExistingHandoffAction, apiDoctorVerifiedNormalWorkRecovery, apiDoctorFreshRecurrence, apiDoctorHandoffMatchesFailureClass, apiDoctorHealthEvidenceEvents, apiDoctorLocalRefreshHealth, apiDoctorRepairDeploymentGate, apiDoctorRepairLifecycleRelevant, apiDoctorRepairSignature, apiDoctorRepairWorkOrderGate, apiDoctorOwnerProxyReviewStatus, apiDoctorResourceEligibleForCapability, buildApiDoctorPrompt, buildApiDoctorRepairWorkOrder, classifyApiDoctorFailure, parseApiDoctorDecision } from './api-doctor.mjs';
import { buildCoreUiAssignmentSnapshot, completeCoreUiAssignment } from './core-ui-assignment.mjs';
import { appendPublicEvidenceToSummary, buildPublicJobEvidenceRecord, buildR04IndependentReviewPrompt, r04IndependentReviewIdentity, verifiedR04IndependentFactualReview } from './public-evidence.mjs';
import { verifyGithubActionsOidc } from './github-actions-oidc.mjs';
import { workOrderChecklistSteps, workOrderChecklistInventory } from './work-order-checklist-hard-gate.mjs';
import { collectGithubWorkOrderIssues, closedWorkOrderBucket } from './github-work-orders-pages.mjs';
import { acceptPc01OwnerApprovalEvent } from './pc01-release-approval.mjs';
import { enablePc01StandingRelease, acceptPc01StandingWorkflowRelease } from './pc01-standing-release.mjs';
import { publishGithubEvent, subscribeGithubEvents } from './github-event-bus.mjs';
import { githubTransportSnapshot } from './github-shared-client.mjs';
import { objectiveCompletionGate } from './github-intake.mjs';
import { sanitizeRuntimePayload, buildWorkSections } from '../../api/live-status.mjs';
import { refreshRegistryWorkforce, normalizeRuntimeResources } from './workforce-registry.mjs';
import { OPENCLAW_EMPLOYEE_ID, OPENCLAW_MODEL, OPENCLAW_PROVIDER, OPENCLAW_RESOURCE_ID, normalizeOpenClawDispatchEnvelope, waitOpenClawDispatch } from '../openclaw-tigeriq-runtime/dispatch.mjs';
import { executePcAction } from '../openclaw-tigeriq-runtime/operator.mjs';
import { createMobileWorkerApi, initMobileWorkerTables } from './mobile-worker-api.mjs';
import { projectMobileWorkerPresence } from './mobile-workforce-presence.mjs';
import { createCodingCoreHealthSnapshot } from './coding-health-api.mjs';
import {acquireSharedResourceLease,activeSharedResourceLeases,ensureSharedResourceLeaseTable,indexSharedResourceLeases,recoverExpiredSharedResourceLeases,releaseSharedResourceLease,heartbeatSharedResourceLease} from './shared-resource-lease.mjs';
import {projectPublicSharedLeases} from './public-shared-lease-projection.mjs';
import { ensureNv07CanaryReservationIndex } from './nv07-canary-reservation.mjs';
import { ensureNv07CanaryReceiptIndex } from './nv07-canary-receipt.mjs';
import {recordNv07GithubProposalReceipt,executeNv07S6ProposalReceipt} from './nv07-github-proposal-receipt.mjs';
import {readNv07S6NativePreflight,observeNv07S6RuntimeRelease} from './nv07-s6-native-preflight.mjs';
import {runNv07ApprovedBootstrap,queueNv07ApprovedBootstrap} from './nv07-approved-bootstrap.mjs';
import { readNv07GatewayCanarySnapshot } from './nv07-gateway-receipt-observer.mjs';
import { normalizeNvInferenceRequest, publicNvInferenceResult } from './nv-inference-contract.mjs';
import { dispatchOwnerCliJob, probeOwnerCliQuota } from './owner-cli-dispatch.mjs';
import { executeNv21WithSingleLease } from '../tigeriq-coding-lane/nv21-opencode-adapter.mjs';
import { runS7LocalInference } from './s7-local-inference.mjs';

// T04: no operator-authenticated full-stack mode exists yet. A sandbox flag
// must never fall through to normal Core init/recovery/manager/claim loops.
// This is intentionally a NO-GO gate, not a substitute for a native receipt.
if(Object.prototype.hasOwnProperty.call(process.env,'TIGERIQ_PSTACK_SANDBOX_MODE')){
  throw new Error('PSTACK_T04_SANDBOX_AUTOWORK_GATE_NOT_ACCEPTED');
}
const DATABASE_URL = process.env.DATABASE_URL?.trim();
if (!DATABASE_URL) throw new Error('DATABASE_URL_MISSING');
const HOST = process.env.TIGERIQ_CORE_HOST?.trim() || '127.0.0.1';
const PORT = Number(process.env.TIGERIQ_CORE_PORT || 8795);
const TOKEN = process.env.TIGERIQ_CORE_TOKEN?.trim() || '';
const POLL_MS = Number(process.env.TIGERIQ_CORE_POLL_MS || 1000);
const HOTPATH_SAMPLE_LIMIT = 5;
const MANAGER_IDLE_MS = Number(process.env.TIGERIQ_MANAGER_IDLE_MS || 5000);
const FAILURE_LEARNING_INTERVAL_MS = Math.max(60000, Number(process.env.TIGERIQ_FAILURE_LEARNING_INTERVAL_MS || 600000));
const SURFSENSE_APP_URL = process.env.TIGERIQ_SURFSENSE_APP_URL?.trim() || 'http://127.0.0.1:3929';
const SURFSENSE_SEARCH_URL = process.env.TIGERIQ_SURFSENSE_SEARCH_URL?.trim() || 'http://127.0.0.1:3930/search';
const SURFSENSE_SUMMARY_MODEL = process.env.TIGERIQ_SURFSENSE_SUMMARY_MODEL?.trim() || 'gemma3:4b';
const CORE_MANAGER_EMPLOYEE_ID = 'NV08';
const CORE_MANAGER_MODEL = process.env.TIGERIQ_CORE_MANAGER_MODEL?.trim() || 'qwen3:8b';
const OLLAMA_EMPLOYEE_ID = 'NV10';
// Owner Registry V63: NV10 is stopped until a new explicit Owner resume decision.
const OWNER_STOPPED_EMPLOYEE_IDS = new Set(['NV10']);
function isOwnerStoppedEmployee(employeeId=''){
  return OWNER_STOPPED_EMPLOYEE_IDS.has(String(employeeId||'').trim().toUpperCase());
}
// NV08 is manager-only. NV10 remains registered for history but is excluded
// from every new admission path while Owner-stopped.
const CORE_AUTOWORK_EMPLOYEES = Object.freeze(['NV11','NV12','NV13','NV17','NV20','NV09','NV08'].filter(id=>!isRetiredCloudApi(id)));
const NV09_TIMEOUT_MS = Math.max(30000, Number(process.env.TIGERIQ_NV09_TIMEOUT_MS || 240000));
const OPENCLAW_GATEWAY_HEALTH_URL = process.env.TIGERIQ_OPENCLAW_GATEWAY_HEALTH_URL?.trim() || 'http://127.0.0.1:18789/health';
const OPENCLAW_ACTIVATION_FILE = process.env.TIGERIQ_OPENCLAW_ACTIVATION_FILE?.trim() || 'D:\\TigerIQ\\State\\openclaw-core-resource-enabled.json';
// Limit optional diagnostic scans; real work and resource-health probes keep their own cadence.
const API_DOCTOR_INTERVAL_MS = Math.max(600000, Number(process.env.TIGERIQ_API_DOCTOR_INTERVAL_MS || 900000));
const API_DOCTOR_ANALYSIS_DEDUPE_MS = Math.max(60000, Number(process.env.TIGERIQ_API_DOCTOR_ANALYSIS_DEDUPE_MS || 600000));
const API_DOCTOR_GLOBAL_ANALYSIS_BUDGET_MS = Math.max(1800000, Number(process.env.TIGERIQ_API_DOCTOR_GLOBAL_ANALYSIS_BUDGET_MS || 1800000));
const API_DOCTOR_VALIDATION_POLICY_VERSION = 'nonempty-v2';
const CODING_LANE_HOST = process.env.TIGERIQ_CODING_HOST?.trim() || '127.0.0.1';
const CODING_LANE_PORT = Number(process.env.TIGERIQ_CODING_PORT || 8797);
const CODING_LANE_URL = process.env.TIGERIQ_CODING_URL?.trim() || `http://${CODING_LANE_HOST}:${CODING_LANE_PORT}`;
const GITHUB_TOKEN = process.env.TIGERIQ_GITHUB_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim() || '';
const GITHUB_OWNER = process.env.TIGERIQ_GITHUB_OWNER?.trim() || 'newsdayads';
const GITHUB_REPO = process.env.TIGERIQ_GITHUB_REPO?.trim() || 'tigeriq-ai-lab';
const GEMINI_MIN_INTERVAL_MS = Math.max(4500, Number(process.env.TIGERIQ_GEMINI_MIN_INTERVAL_MS || 4500));
const GEMINI_BACKOFF_BASE_MS = Math.max(4500, Number(process.env.TIGERIQ_GEMINI_BACKOFF_BASE_MS || 4500));
const GEMINI_MAX_ATTEMPTS = Math.max(1, Number(process.env.TIGERIQ_GEMINI_MAX_ATTEMPTS || 4));
const GEMINI_MANAGER_RESPONSE_SCHEMA={
  type:'object',
  properties:{
    status:{type:'string',enum:['continue','complete','blocked']},
    summary:{type:'string'},
    jobs:{
      type:'array',
      maxItems:3,
      items:{
        type:'object',
        properties:{
          title:{type:'string'},
          prompt:{type:'string'},
          capability:{type:'string',enum:['general','reasoning','review','pc_operator']},
        },
        required:['title','prompt'],
        additionalProperties:true,
      },
    },
  },
  required:['status','summary','jobs'],
  additionalProperties:true,
};
// PC01 local CPU needs a finite but realistic budget for evidence-bearing AI packets.
const OLLAMA_TIMEOUT_MS = Math.max(30000, Number(process.env.TIGERIQ_OLLAMA_TIMEOUT_MS || 90000));
// NV08 qwen3:8b is CPU-only on PC01. A cold, schema-valid 121-token Manager reply was measured at 65–68s; a 60s default aborts legitimate work.
// Keep a bounded budget and preserve the explicit environment override and existing failure/backoff policy.
const CORE_MANAGER_TIMEOUT_MS = Math.max(30000, Number(process.env.TIGERIQ_CORE_MANAGER_TIMEOUT_MS || 150000));
const NV14_FALLBACK_MODEL = process.env.TIGERIQ_NV14_FALLBACK_MODEL?.trim() || 'gemini-3.1-flash-lite';
const NV16_FAILURE_THRESHOLD = Math.min(1, Math.max(0, Number(process.env.TIGERIQ_NV16_FAILURE_THRESHOLD || 0.5)));
const NV16_FAILURE_WINDOW = Math.max(10, Number(process.env.TIGERIQ_NV16_FAILURE_WINDOW || 20));
const geminiRateController = createGeminiRateController({minIntervalMs:GEMINI_MIN_INTERVAL_MS,backoffBaseMs:GEMINI_BACKOFF_BASE_MS,maxAttempts:GEMINI_MAX_ATTEMPTS});
const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
pool.on('error', (err) => console.error(JSON.stringify({event:'PG_POOL_ERROR',error:String(err?.message||err)})));

const R = (id, name, provider, model, req = [], rank = 50) => ({
  id, employeeId:id, resourceId:createResourceId(provider,model,'default','core'), name, provider, model, req, rank,
  accountBinding:'default', runtimeBinding:'core', costTier:provider==='ollama'?'LOCAL':'FREE', zeroOutOfPocket:true,
  capabilities: ['general', 'reasoning', 'review'],
});
const nv09Registration = registerNv09();
const nv08Resource = R(CORE_MANAGER_EMPLOYEE_ID,'Core AI Manager · Ollama Qwen3 8B','ollama',CORE_MANAGER_MODEL,[],85);
// Dedicated capability and account binding: no general/review/coding work, no
// logical lease collision even if an operator selects NV10's model tag later.
nv08Resource.capabilities = ['manager'];
nv08Resource.accountBinding = 'nv08-manager';
nv08Resource.resourceId = createResourceId('ollama',CORE_MANAGER_MODEL,nv08Resource.accountBinding,'core');
const nv09Resource = R(NV09_EMPLOYEE_ID,'Core AI Coder · Ollama Qwen3.5 9B','ollama',NV09_MODEL,[],98);
nv09Resource.capabilities = ['coding_local','review'];
nv09Resource.runtimeBinding = 'ollama_on_demand';
const nv10Resource = R(OLLAMA_EMPLOYEE_ID,'Core API Doctor · Ollama Qwen3 4B','ollama',process.env.TIGERIQ_OLLAMA_MODEL || 'qwen3:4b',[],90);
nv10Resource.capabilities = [];
nv10Resource.enabled = false;
nv10Resource.ownerStopped = true;
const openclawResource={
  id:OPENCLAW_EMPLOYEE_ID,employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,name:'PC Operator · OpenClaw',provider:OPENCLAW_PROVIDER,model:OPENCLAW_MODEL,req:[],rank:5,
  accountBinding:'default',runtimeBinding:'pc01',costTier:'LOCAL',zeroOutOfPocket:true,capabilities:['pc_operator'],
};
const nv21Resource={
  id:'NV21',employeeId:'NV21',resourceId:'res:opencode:worker-v1:default:pc01-wsl',
  name:'OpenCode Typed Coder · WSL v2.4.3',provider:'opencode',model:'deepseek-v4.1-flash-free',req:[],rank:15,
  accountBinding:'default',runtimeBinding:'pc01_wsl_bridge',costTier:'FREE',zeroOutOfPocket:true,capabilities:['coding_typed'],
};
// Owner-scoped NV07 bootstrap slot is opted in only by PC01 runtime policy.
// Even when provisioned, keep it OFFLINE for normal inference routing.
const NV07_BOOTSTRAP_RESOURCE_ENABLED=process.env.TIGERIQ_NV07_BOOTSTRAP_RESOURCE_ENABLED==='1';
const nv07BootstrapResource=Object.freeze({
  id:'NV07',employeeId:'NV07',resourceId:'res:antigravity:agy-cli:owner-wdragons12x:pc01',
  name:'Google Antigravity — scoped bootstrap canary',
  provider:'antigravity',model:'agy-cli',req:[],rank:999,
  accountBinding:'owner-wdragons12x',runtimeBinding:'pc01',
  costTier:'LOCAL',zeroOutOfPocket:true,capabilities:['nv07_bootstrap'],
});
const resources = [
  nv08Resource,
  nv09Resource,
  nv10Resource,
  ...(NV07_BOOTSTRAP_RESOURCE_ENABLED?[nv07BootstrapResource]:[]),
  openclawResource,
  nv21Resource,
  ...s7ResourceList(),
  R('NV11','Groq','groq',process.env.TIGERIQ_GROQ_MODEL || 'openai/gpt-oss-120b',[['GROQ_API_KEY'],['TIGERIQ_GROQ_FREE_TIER_VERIFIED','true']],10),
  R('NV12','Gemini','gemini',process.env.TIGERIQ_GEMINI_MODEL || 'gemini-flash-lite-latest',[['GEMINI_API_KEY'],['TIGERIQ_GEMINI_FREE_TIER_VERIFIED','true']],20),
  R('NV13','OpenRouter','openrouter','openrouter/free',[['OPENROUTER_API_KEY']],30),
  R('NV14','Mistral','mistral','mistral-small-latest',[['MISTRAL_API_KEY']],35),
  R('NV15','Cloudflare','cloudflare','@cf/meta/llama-3.1-8b-instruct',[['CLOUDFLARE_ACCOUNT_ID'],['CLOUDFLARE_AUTH_TOKEN']],40),  R('NV16','HuggingFace','huggingface','openai/gpt-oss-120b:fastest',[['HF_TOKEN']],45),
  R('NV17','Inception','inception',process.env.TIGERIQ_INCEPTION_MODEL || 'mercury-2.5',[['INCEPTION_API_KEY'],['TIGERIQ_INCEPTION_FREE_TIER_VERIFIED','true']],50),
  R('NV18','Watsonx','watsonx',process.env.WATSONX_MODEL_ID || 'configured-model',[['WATSONX_API_KEY'],['WATSONX_PROJECT_ID'],['WATSONX_MODEL_ID'],['TIGERIQ_WATSONX_LITE_CONFIRMED','true']],55),
  R('NV19','Cohere','cohere','command-a-plus-05-2026',[['COHERE_API_KEY'],['TIGERIQ_COHERE_TRIAL_CONFIRMED','true']],60),
  R('NV20','NVIDIA','nvidia','nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',[['NVIDIA_API_KEY'],['TIGERIQ_NVIDIA_FREE_DEV_CONFIRMED','true']],65),
].filter(r=>!isRetiredCloudApi(r.id));
const nowIso = () => new Date().toISOString();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const credentialEnvByProvider = { groq:['GROQ_API_KEY'], gemini:['GEMINI_API_KEY'], openrouter:['OPENROUTER_API_KEY'], mistral:['MISTRAL_API_KEY'], cloudflare:['CLOUDFLARE_AUTH_TOKEN'], huggingface:['HF_TOKEN'], inception:['INCEPTION_API_KEY'], watsonx:['WATSONX_API_KEY'], cohere:['COHERE_API_KEY'], nvidia:['NVIDIA_API_KEY'] };
const credentialPresent = (r) => r.provider === 'ollama' || r.provider === 'opencode' || (credentialEnvByProvider[r.provider] || []).every(k => process.env[k]);
const reqReady = (r) => r.req.every(([k,v]) => process.env[k] && (v === undefined || process.env[k] === v));

function providerErrorCode(body={}) {
  const nested=Array.isArray(body?.errors)?body.errors.find(item=>item&&typeof item==='object'&&item.code):null;
  return String(body?.code||body?.error?.code||nested?.code||'').trim().toLowerCase();
}
function classifyHttp(status, body={}) {
  const code=providerErrorCode(body);
  if (code === 'token_quota_reached') return 'external_blocked';
  if (status === 429) return 'rate_limit';
  if (status === 402) return 'configuration';
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 504) return 'timeout';
  if (status >= 500) return 'outage';
  return 'invalid_response';
}
async function fetchJson(url, init = {}, timeoutMs = 90000, onResponse = null) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: c.signal });
    if(onResponse)await onResponse(res);
    const text = await res.text();
    let body; try { body = text ? JSON.parse(text) : {}; } catch { body = { text }; }
    if (!res.ok) { const e = new Error(`HTTP_${res.status}`); e.kind = classifyHttp(res.status,body); e.status=res.status; e.body=body; throw e; }
    return body;
  } catch (e) { if (e.name === 'AbortError') { e.kind = 'timeout'; } throw e; }
  finally { clearTimeout(t); }
}
function openClawResourceActivated(){
  try{
    const parsed=JSON.parse(readFileSync(OPENCLAW_ACTIVATION_FILE,'utf8'));
    return parsed?.enabled===true&&Number(parsed?.acceptanceIssue)===1528&&String(parsed?.runtimeState||'').toUpperCase()==='PASS';
  }catch{return false;}
}
async function probeOpenClawGateway(){
  const started=Date.now();
  try{
    const body=await fetchJson(OPENCLAW_GATEWAY_HEALTH_URL,{},3000);
    return {ok:body?.ok===true||String(body?.status||'').toLowerCase()==='live',latencyMs:Date.now()-started,body};
  }catch(error){
    return {ok:false,latencyMs:Date.now()-started,error:String(error?.message||error)};
  }
}
function quotaHeaderNumber(headers,name){const value=headers?.get?.(name);if(value===null||value===undefined||String(value).trim()==='')return null;const n=Number(value);return Number.isFinite(n)?Math.max(0,n):null;}
function quotaResetDurationMs(value){
  const text=String(value||'').trim();if(!text)return null;
  const parts=[...text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/gi)];if(!parts.length||parts.map(x=>x[0]).join('').toLowerCase()!==text.toLowerCase())return null;
  const mult={ms:1,s:1000,m:60000,h:3600000};const total=parts.reduce((sum,x)=>sum+Number(x[1])*mult[x[2].toLowerCase()],0);return Number.isFinite(total)?Math.max(0,total):null;
}
function quotaResetAt(headers){
  const retry=headers?.get?.('retry-after');
  if(retry){const seconds=Number(retry);if(Number.isFinite(seconds))return new Date(Date.now()+Math.max(0,seconds)*1000).toISOString();const parsed=Date.parse(retry);if(Number.isFinite(parsed))return new Date(parsed).toISOString();}
  for(const key of ['x-ratelimit-reset-requests','x-ratelimit-reset-tokens','x-ratelimit-reset']){const value=headers?.get?.(key);if(!value)continue;const durationMs=quotaResetDurationMs(value);if(durationMs!==null)return new Date(Date.now()+durationMs).toISOString();const numeric=Number(value);if(Number.isFinite(numeric)){const when=numeric>1e12?numeric:(numeric>1e9?numeric*1000:Date.now()+Math.max(0,numeric)*1000);return new Date(when).toISOString();}const parsed=Date.parse(value);if(Number.isFinite(parsed))return new Date(parsed).toISOString();}
  return null;
}
async function syncQuotaFromHeaders(r,res){
  const requestLimit=quotaHeaderNumber(res.headers,'x-ratelimit-limit-requests'),requestRemaining=quotaHeaderNumber(res.headers,'x-ratelimit-remaining-requests'),tokenLimit=quotaHeaderNumber(res.headers,'x-ratelimit-limit-tokens'),tokenRemaining=quotaHeaderNumber(res.headers,'x-ratelimit-remaining-tokens'),resetAt=quotaResetAt(res.headers);
  const known=[requestLimit,requestRemaining,tokenLimit,tokenRemaining].some(v=>v!==null);
  if(!known&&!resetAt&&res.status!==429)return;
  const ratios=[];if(requestLimit>0&&requestRemaining!==null)ratios.push(requestRemaining/requestLimit);if(tokenLimit>0&&tokenRemaining!==null)ratios.push(tokenRemaining/tokenLimit);
  const remainingRatio=ratios.length?Math.max(0,Math.min(1,Math.min(...ratios))):null;
  const quota=normalizeQuota({known,usable:res.status!==429&&(remainingRatio===null||remainingRatio>0),remainingRatio,requestLimit,requestRemaining,tokenLimit,tokenRemaining,resetAt,cooldownUntil:res.status===429?resetAt:null,last429At:res.status===429?nowIso():null,sourceConfidence:known?'high':'medium'});
  await pool.query("update tigeriq_ai_resources set quota_state=$2::jsonb,last_429_at=case when $3 then now() else last_429_at end,updated_at=now() where resource_id=$1",[r.resourceId,JSON.stringify(quota),res.status===429]);
}
async function surfSenseHealth() {
  const started=Date.now();
  try { const r=await fetch(SURFSENSE_APP_URL,{signal:AbortSignal.timeout(2500)}); return {ok:r.ok,status:r.status,latencyMs:Date.now()-started,url:SURFSENSE_APP_URL}; }
  catch(e){ return {ok:false,error:String(e?.message||e),latencyMs:Date.now()-started,url:SURFSENSE_APP_URL}; }
}
let entireHealthCache={at:0,data:null};
async function entireHealth() {
  if(Date.now()-entireHealthCache.at<30000&&entireHealthCache.data)return entireHealthCache.data;
  const started=Date.now();
  try {
    const isInstalled=existsSync('C:\\Users\\wdragons12x\\.local\\bin\\entire.exe');
    const data={ok:true,cluster:'aws-ap-southeast-1.entire.io',repo:'/et/tigeriqai/tigeriq-ai-lab',jurisdiction:'sg',dualPush:true,cliInstalled:isInstalled,latencyMs:Date.now()-started};
    entireHealthCache={at:Date.now(),data};
    return data;
  }catch(e){return {ok:false,error:String(e?.message||e),latencyMs:Date.now()-started};}
}
async function surfSenseSearch(query, limit=6) {
  const u=new URL(SURFSENSE_SEARCH_URL); u.searchParams.set('q',query); u.searchParams.set('format','json');
  const body=await fetchJson(u.toString(),{},30000); const rows=Array.isArray(body?.results)?body.results:[];
  const sources=rows.filter(x=>x?.url&&x?.title).slice(0,Math.max(1,Math.min(10,limit))).map((x,i)=>({index:i+1,title:String(x.title),url:String(x.url),snippet:String(x.content||'').slice(0,1200),engine:String(x.engine||'surfsense')}));
  if(!sources.length){const e=new Error('SURFSENSE_NO_RESULTS');e.kind='invalid_response';throw e;} return sources;
}
async function summarizeSurfSense(evidence, query) {
  if(isOwnerStoppedEmployee(OLLAMA_EMPLOYEE_ID))throw Object.assign(new Error('EMPLOYEE_OWNER_STOPPED:NV10'),{kind:'configuration',code:'EMPLOYEE_OWNER_STOPPED'});
  const started=Date.now();
  const body=await fetchJson('http://127.0.0.1:11434/api/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:SURFSENSE_SUMMARY_MODEL,prompt:`Answer using ONLY the supplied sources. Cite claims as [1], [2], etc. Be concise. If evidence is insufficient, say so.\nQuestion: ${query}\n\nSources:\n${evidence}`,stream:false,options:{temperature:0,num_predict:180}})},90000);
  const text=String(body?.response||'').trim(); if(!text){const e=new Error('OLLAMA_RESEARCH_EMPTY');e.kind='invalid_response';throw e;} return {text,latencyMs:Date.now()-started};
}
async function runSurfSenseResearch(query, limit=6) {
  if(isOwnerStoppedEmployee(OLLAMA_EMPLOYEE_ID))throw Object.assign(new Error('EMPLOYEE_OWNER_STOPPED:NV10'),{kind:'configuration',code:'EMPLOYEE_OWNER_STOPPED'});
  const id=`JOB-${randomUUID()}`; await pool.query("insert into tigeriq_jobs(id,title,prompt,capability,kind,status,started_at) values($1,$2,$3,'reasoning','research','running',now())",[id,`Research: ${query}`.slice(0,200),query]);
  try { const sources=await surfSenseSearch(query,limit); const evidence=sources.map(x=>`[${x.index}] ${x.title}\nURL: ${x.url}\n${x.snippet}`).join('\n\n'); const local=await summarizeSurfSense(evidence,query);
    const ollama=resources.find(x=>x.id===OLLAMA_EMPLOYEE_ID&&x.provider==='ollama'); const result={text:local.text,sources,researchProvider:'surfsense',aiProvider:'ollama',employeeId:OLLAMA_EMPLOYEE_ID,resourceId:ollama?.resourceId||null,model:SURFSENSE_SUMMARY_MODEL,latencyMs:local.latencyMs}; await pool.query("update tigeriq_jobs set status='done',employee_id=$2,resource_id=$3,provider='ollama',result=$4,lease_until=null,completed_at=now() where id=$1",[id,OLLAMA_EMPLOYEE_ID,ollama?.resourceId||null,JSON.stringify(result)]); await event('SURFSENSE_RESEARCH_DONE',{jobId:id,employeeId:OLLAMA_EMPLOYEE_ID,resourceId:ollama?.resourceId||null,provider:'ollama'}); return {ok:true,jobId:id,...result};
  } catch(error){ await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify({message:String(error?.message||error)})]); await event('SURFSENSE_RESEARCH_FAILED',{jobId:id}); throw error; }
}

async function invokeLocalManager(prompt,model) {
  return withPc01LocalInferenceSlot(pool,async()=>{
    const body=await fetchJson('http://127.0.0.1:11434/api/generate',{
      method:'POST',
      headers:{'content-type':'application/json'},
      body:JSON.stringify(managerLocalRequestBody(model,prompt)),
    },CORE_MANAGER_TIMEOUT_MS);
    const text=String(body?.response||'').trim();
    if(!text){const e=new Error('OLLAMA_MANAGER_EMPTY');e.kind='invalid_response';throw e;}
    return text;
  },{waitMs:CORE_MANAGER_TIMEOUT_MS});
}

function shrinkGroq413Prompt(prompt) {
  const text=String(prompt??'');
  if(text.length<=1024)return text;
  const marker='\n\n[...truncated after HTTP_413 for one bounded retry...]\n\n';
  const target=Math.max(1024,Math.min(12000,Math.floor(text.length/2)));
  if(target>=text.length)return text;
  const usable=Math.max(1,target-marker.length);
  const head=Math.ceil(usable*0.6);
  const tail=Math.max(0,usable-head);
  return `${text.slice(0,head)}${marker}${tail?text.slice(-tail):''}`;
}
export function inceptionVisibleContent(body){
  // The Core must accept only user-visible text; reasoning and non-text parts
  // are never an answer. Stringifying an array would silently accept "[object Object]".
  const content=body?.choices?.[0]?.message?.content;
  if(typeof content==='string')return content;
  if(!Array.isArray(content))return '';
  return content.map(part=>part?.type==='text'&&typeof part.text==='string'?part.text:'').join('');
}
export function inceptionReasoningPolicy(host,model){
  // Mercury 2.5 is a reasoning model: bound thinking within the existing
  // 800/1200-token output cap so it can still produce user-visible content.
  // Never treat reasoning_content as a completed Core answer.
  if(host==='api.inceptionlabs.ai'&&/^mercury-2\.5(?:$|[-.:])/i.test(String(model??''))){
    return {reasoning_effort:'low'};
  }
  return {};
}
async function openAiCompat(endpoint, key, model, prompt, extraHeaders = {}, timeoutMs = 90000, resource = null) {
  const host=new URL(endpoint).hostname;
  let requestPrompt=String(prompt??'');
  let groq413RetryUsed=false;
  while(true){
    const providerBody=managerProviderBodyForHost(host,prompt);
    const requestBody={ model, messages:[{role:'user',content:requestPrompt}], temperature:0, max_tokens:isManagerPrompt(prompt)?800:1200, stream:false, ...(host==='openrouter.ai'?{reasoning:{enabled:false}}:{}), ...inceptionReasoningPolicy(host,model), ...providerBody };
    if(host==='integrate.api.nvidia.com'){
      requestBody.chat_template_kwargs={...(providerBody.chat_template_kwargs||{}),force_nonempty_content:true};
    }
    const responseFormat=managerResponseFormatForHost(host,prompt);
    if(responseFormat){
      requestBody.response_format=responseFormat;
      if(host==='api.groq.com'&&isManagerPrompt(prompt))requestBody.reasoning_format='hidden';
    }
    try{
      const body = await fetchJson(endpoint, {
        method: 'POST', headers: { 'content-type':'application/json', authorization:`Bearer ${key}`, ...extraHeaders },
        body: JSON.stringify(requestBody),
      }, timeoutMs, resource?res=>syncQuotaFromHeaders(resource,res):null);
      const text = host==='api.inceptionlabs.ai'?inceptionVisibleContent(body):body?.choices?.[0]?.message?.content;
      // Guard Groq visible content separately; preserve the canonical Inception adapter contract.
      const visibleText = host==='api.groq.com'?inceptionVisibleContent(body):text;
      if (!String(visibleText || '').trim()) { const e = new Error('EMPTY_RESPONSE'); e.kind='invalid_response'; throw e; }
      const usageTokens = extractUsageTokens(body, requestPrompt, String(visibleText));
      recordTokenEvent({ lane: 'core_llm', model, provider: host, mode: isManagerPrompt(prompt) ? 'manager' : 'worker', ...usageTokens });
      return String(visibleText);
    }catch(error){
      if(host==='api.groq.com'&&!groq413RetryUsed&&Number(error?.status)===413){
        const shrunk=shrinkGroq413Prompt(requestPrompt);
        if(shrunk!==requestPrompt){requestPrompt=shrunk;groq413RetryUsed=true;continue;}
      }
      throw error;
    }
  }
}
export function watsonxTextFromBody(body){
  const firstResult=Array.isArray(body?.results)&&body.results.length?body.results[0]:null;
  const firstChoice=Array.isArray(body?.choices)&&body.choices.length?body.choices[0]:null;
  const chatContent=firstChoice?.message?.content;
  const chatText=typeof chatContent==='string'
    ?chatContent
    :Array.isArray(chatContent)
      ?chatContent.map(part=>typeof part==='string'?part:(typeof part?.text==='string'?part.text:'')).join('')
      :null;
  const candidates=[chatText,firstChoice?.text,firstResult?.generated_text,firstResult?.text,firstResult?.output,body?.generated_text,body?.output];
  const found=candidates.find(value=>typeof value==='string'&&value.trim());
  if(found!==undefined)return found;
  return candidates.some(value=>typeof value==='string')?'':null;
}
export function hasWatsonxTextShape(body){
  const firstResult=Array.isArray(body?.results)&&body.results.length?body.results[0]:null;
  const firstChoice=Array.isArray(body?.choices)&&body.choices.length?body.choices[0]:null;
  const chatContent=firstChoice?.message?.content;
  return Boolean(
    (firstChoice&&(
      Object.prototype.hasOwnProperty.call(firstChoice,'text')||
      (firstChoice.message&&Object.prototype.hasOwnProperty.call(firstChoice.message,'content'))
    ))||
    (firstResult&&['generated_text','text','output'].some(key=>Object.prototype.hasOwnProperty.call(firstResult,key)))||
    (body&&typeof body==='object'&&['generated_text','output'].some(key=>Object.prototype.hasOwnProperty.call(body,key)))||
    Array.isArray(chatContent)
  );
}
function cloudflareRequestBody(prompt=''){
  const responseFormat=isManagerPrompt(prompt)?{type:'json_schema',json_schema:GEMINI_MANAGER_RESPONSE_SCHEMA}:null;
  return {prompt,temperature:0,...(responseFormat?{response_format:responseFormat}:{})};
}
function cloudflareResponseText(response){
  if(typeof response==='string')return response;
  if(response&&typeof response==='object')return JSON.stringify(response);
  return '';
}

export function watsonxRetryDecision(body,attempt,maxRetries=2){
  if(!hasWatsonxTextShape(body))return{action:'fail',code:'WATSONX_SHAPE_MISMATCH'};
  const text=watsonxTextFromBody(body);
  if(String(text??'').trim())return{action:'success',text:String(text)};
  if(Number(attempt)<Number(maxRetries))return{action:'retry',code:'WATSONX_TRANSIENT_EMPTY'};
  return{action:'fail',code:'EMPTY_RESPONSE'};
}

async function invokeProvider(r, prompt, providerContext={}) {
  if(isOwnerStoppedEmployee(r?.id))throw Object.assign(new Error('EMPLOYEE_OWNER_STOPPED:NV10'),{kind:'configuration',code:'EMPLOYEE_OWNER_STOPPED'});
  switch (r.provider) {
    case 'ollama': {
      return withPc01LocalInferenceSlot(pool,async()=>{
      if(r.id===NV09_EMPLOYEE_ID){
        const packet=providerContext?.compiledPacket||null;
        const providerPrompt=packet?compactLocalExecutionPrompt(prompt,packet):prompt;
        const out=await runBoundedInferenceNv09(providerPrompt,{
          timeoutMs:NV09_TIMEOUT_MS,
          numCtx:packet?8192:1024,
          numPredict:packet?768:96,
          maxPromptChars:packet?12000:4000,
          ...(packet?{format:compactStructuredExecutionSchema(packet)}:{}),
          keepAlive:'30s',
        });
        return out.text;
      }
      // Bounded opt-in for compiled LOCAL packets. No generic request mutation.
      if(process.env.TIGERIQ_NV10_NATIVE_STRUCTURED==='enabled'
        &&r.id===OLLAMA_EMPLOYEE_ID&&r.model==='gemma3:4b'
        &&providerContext.profile==='LOCAL'&&providerContext.compiledPacket){
        const compactCampaign=providerContext.taskKind==='compiled_campaign';
        const providerPrompt=compactCampaign?compactLocalExecutionPrompt(prompt,providerContext.compiledPacket):prompt;
        const native=await invokeNativeStructuredExecution({
          packet:providerContext.compiledPacket,prompt:providerPrompt,model:r.model,
          numPredict:512,timeoutMs:Math.min(85000,OLLAMA_TIMEOUT_MS),compact:compactCampaign,
        });
        return native.text;
      }
      return openAiCompat('http://127.0.0.1:11434/v1/chat/completions','',r.model,prompt,{authorization:undefined},r.id===CORE_MANAGER_EMPLOYEE_ID?CORE_MANAGER_TIMEOUT_MS:OLLAMA_TIMEOUT_MS,r);
      },{waitMs:r.id===OLLAMA_EMPLOYEE_ID?20000:120000});
    }
    case 'groq': return openAiCompat('https://api.groq.com/openai/v1/chat/completions',process.env.GROQ_API_KEY,r.model,prompt,{},90000,r);
    case 'openrouter': return openAiCompat('https://openrouter.ai/api/v1/chat/completions',process.env.OPENROUTER_API_KEY,r.model,prompt,{},90000,r);
    case 'mistral': return openAiCompat('https://api.mistral.ai/v1/chat/completions',process.env.MISTRAL_API_KEY,r.model,prompt,{},90000,r);
    case 'huggingface': return openAiCompat('https://router.huggingface.co/v1/chat/completions',process.env.HF_TOKEN,r.model,prompt,{},90000,r);
    case 'inception': return openAiCompat('https://api.inceptionlabs.ai/v1/chat/completions',process.env.INCEPTION_API_KEY,r.model,prompt,{},90000,r);
    case 'nvidia': return openAiCompat('https://integrate.api.nvidia.com/v1/chat/completions',process.env.NVIDIA_API_KEY,r.model,prompt,{},90000,r);
    case 'gemini': return geminiRateController.run(async()=>{
      const managerGenerationConfig=isManagerPrompt(prompt)?{
        temperature:0,
        responseMimeType:'application/json',
        responseJsonSchema:GEMINI_MANAGER_RESPONSE_SCHEMA,
      }:null;
      const b = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(r.model)}:generateContent`, {
        method:'POST', headers:{'content-type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
        body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],...(managerGenerationConfig?{generationConfig:managerGenerationConfig}:{})}) });
      const text = b?.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join('\n');
      if (!String(text||'').trim()) { const e=new Error('EMPTY_RESPONSE'); e.kind='invalid_response'; throw e; }
      return String(text);
    });    case 'cloudflare': {
      const account = process.env.CLOUDFLARE_ACCOUNT_ID;
      const b = await fetchJson(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${r.model}`, {
        method:'POST', headers:{'content-type':'application/json',authorization:`Bearer ${process.env.CLOUDFLARE_AUTH_TOKEN}`},
        body:JSON.stringify(cloudflareRequestBody(prompt)) });
      const text = cloudflareResponseText(b?.result?.response);
      if (!String(text||'').trim()) { const e=new Error('EMPTY_RESPONSE'); e.kind='invalid_response'; throw e; }
      return String(text);
    }
    case 'cohere': {
      const b = await fetchJson('https://api.cohere.com/v2/chat', {
        method:'POST', headers:{'content-type':'application/json',authorization:`Bearer ${process.env.COHERE_API_KEY}`},
        body:JSON.stringify({model:r.model,messages:[{role:'user',content:prompt}],temperature:0,max_tokens:isManagerPrompt(prompt)?800:1200,...(managerResponseFormatForHost('api.cohere.com',prompt)?{response_format:{type:'json_object'}}:{})}) });
      const text = b?.message?.content?.map(x=>x.text||'').join('');
      if (!String(text||'').trim()) { const e=new Error('EMPTY_RESPONSE'); e.kind='invalid_response'; throw e; }
      return String(text);
    }
    case 'watsonx': {
      const form=new URLSearchParams({grant_type:'urn:ibm:params:oauth:grant-type:apikey',apikey:process.env.WATSONX_API_KEY});
      const iam=await fetchJson('https://iam.cloud.ibm.com/identity/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:form.toString()});
      const maxRetries=2;
      for(let attempt=0;attempt<=maxRetries;attempt++){
        const b=await fetchJson('https://us-south.ml.cloud.ibm.com/ml/v1/text/chat?version=2025-10-25',{
          method:'POST',headers:{accept:'application/json','content-type':'application/json',authorization:`Bearer ${iam.access_token}`},
          body:JSON.stringify({
            model_id:process.env.WATSONX_MODEL_ID,
            project_id:process.env.WATSONX_PROJECT_ID,
            messages:[{role:'user',content:prompt}],
            max_completion_tokens:1200,
            temperature:0
          })
        });
        const decision=watsonxRetryDecision(b,attempt,maxRetries);
        if(decision.action==='success')return decision.text;
        if(decision.action==='retry'){await sleep(400*(attempt+1));continue;}
        const e=new Error(decision.code);e.kind='invalid_response';throw e;
      }
      const e=new Error('EMPTY_RESPONSE');e.kind='invalid_response';throw e;
    }
    case 'opencode': {
      const h = await fetch(`http://127.0.0.1:${process.env.OPENCODE_BRIDGE_PORT || 8082}/health`, { signal: AbortSignal.timeout(10000) });
      if (!h.ok) { const e = new Error(`OPENCODE_HEALTH_HTTP_${h.status}`); e.kind = 'provider_unavailable'; throw e; }
      return 'NV21_OPENCODE_BRIDGE_READY';
    }
    default: { const e=new Error('PROVIDER_UNSUPPORTED'); e.kind='configuration'; throw e; }
  }
 }async function initDb() {
  await pool.query(`
    create table if not exists tigeriq_objectives(
      id text primary key, objective text not null, priority text not null default 'P1', status text not null default 'active',
      summary text, manager_cycles int not null default 0, next_check_at timestamptz not null default now(),
      created_at timestamptz not null default now(), updated_at timestamptz not null default now(), metadata jsonb not null default '{}'::jsonb);
    create table if not exists tigeriq_jobs(
      id text primary key, objective_id text references tigeriq_objectives(id), title text not null, prompt text not null,
      capability text not null default 'general', kind text not null default 'ai', status text not null default 'queued',
      employee_id text, provider text, result jsonb, failure jsonb, attempts int not null default 0, max_attempts int not null default 3,
      lease_until timestamptz, created_at timestamptz not null default now(), started_at timestamptz, completed_at timestamptz);
    create table if not exists tigeriq_resources(
      employee_id text primary key, name text not null, provider text not null, model text not null, enabled boolean not null default true,
      credential_state text not null, health_state text not null, work_state text not null, current_job_id text,
      last_seen_at timestamptz, cooldown_until timestamptz, last_latency_ms int, success_count int not null default 0,
      failure_count int not null default 0, capabilities text[] not null default '{}', rank int not null default 50, updated_at timestamptz not null default now());
    create table if not exists tigeriq_ai_resources(
      resource_id text primary key, employee_id text, name text not null, provider text not null, model text not null,
      account_binding text not null default 'default', runtime_binding text not null default 'core', cost_tier text not null default 'FREE',
      enabled boolean not null default true, credential_state text not null, health_state text not null, work_state text not null,
      current_job_id text, last_seen_at timestamptz, cooldown_until timestamptz, last_latency_ms int,
      success_count int not null default 0, failure_count int not null default 0, capabilities text[] not null default '{}',
      rank int not null default 50, quota_state jsonb not null default '{"known":false,"usable":true,"sourceConfidence":"low"}'::jsonb,
      last_429_at timestamptz, updated_at timestamptz not null default now());
    create table if not exists tigeriq_events(
      seq bigserial primary key, ts timestamptz not null default now(), type text not null, objective_id text, job_id text, employee_id text, data jsonb not null default '{}'::jsonb);
    alter table tigeriq_jobs add column if not exists resource_id text;
    alter table tigeriq_jobs add column if not exists routing_profile text not null default 'AUTO';
    alter table tigeriq_jobs add column if not exists routing_decision jsonb;
    alter table tigeriq_jobs add column if not exists phase_index int not null default 0;
    alter table tigeriq_jobs add column if not exists next_attempt_at timestamptz;
    alter table tigeriq_jobs add column if not exists resource_wait_count int not null default 0;
    alter table tigeriq_jobs add column if not exists resource_wait_started_at timestamptz;
    alter table tigeriq_events add column if not exists resource_id text;
    alter table tigeriq_events add column if not exists task_kind text;
    create index if not exists tigeriq_jobs_status_idx on tigeriq_jobs(status,created_at);
    create index if not exists tigeriq_jobs_objective_phase_done_completed_idx on tigeriq_jobs(objective_id,phase_index,completed_at desc) where status='done';
    create index if not exists tigeriq_ai_resources_employee_idx on tigeriq_ai_resources(employee_id);
    create index if not exists tigeriq_events_resource_task_idx on tigeriq_events(resource_id,task_kind,ts desc);
    create table if not exists tigeriq_skill_effectiveness_dedupe(
      dedupe_key text primary key,
      first_event_seq bigint,
      created_at timestamptz not null default now());
    insert into tigeriq_skill_effectiveness_dedupe(dedupe_key,first_event_seq)
      select data->>'dedupeKey',min(seq)
      from tigeriq_events
      where type='SKILL_EFFECTIVENESS_OBSERVED'
        and coalesce(data->>'dedupeKey','')<>''
      group by data->>'dedupeKey'
      on conflict(dedupe_key) do nothing;
    create table if not exists tigeriq_self_audit_anomalies(
      signature text primary key,
      contract_id text not null,
      severity text not null,
      status text not null default 'OPEN',
      first_seen_at timestamptz not null default now(),
      last_seen_at timestamptz not null default now(),
      last_materialized_at timestamptz,
      count int not null default 1,
      evidence jsonb not null default '{}'::jsonb);
    create index if not exists tigeriq_self_audit_contract_idx on tigeriq_self_audit_anomalies(contract_id,status,last_seen_at desc);
  `);
}
async function event(type, data = {}) {
  await pool.query('insert into tigeriq_events(type,objective_id,job_id,employee_id,resource_id,task_kind,data) values($1,$2,$3,$4,$5,$6,$7)',[type,data.objectiveId||null,data.jobId||null,data.employeeId||null,data.resourceId||null,data.taskKind||null,JSON.stringify(data)]);
}
async function insertSkillEffectivenessObservation(data = {}) {
  const client=await pool.connect();
  try{
    await client.query('begin');
    const claimed=await client.query(
      "insert into tigeriq_skill_effectiveness_dedupe(dedupe_key) values($1) on conflict(dedupe_key) do nothing returning dedupe_key",
      [String(data.dedupeKey||'')],
    );
    if(claimed.rowCount!==1){await client.query('commit');return false;}
    const inserted=await client.query(
      "insert into tigeriq_events(type,objective_id,job_id,employee_id,resource_id,task_kind,data) values('SKILL_EFFECTIVENESS_OBSERVED',$1,$2,$3,$4,'skill_effectiveness',$5::jsonb) returning seq",
      [data.objectiveId||null,data.jobId||null,data.employeeId||null,data.resourceId||null,JSON.stringify(data)],
    );
    await client.query(
      "update tigeriq_skill_effectiveness_dedupe set first_event_seq=$2 where dedupe_key=$1",
      [String(data.dedupeKey||''),inserted.rows[0]?.seq||null],
    );
    await client.query('commit');
    return true;
  }catch(error){
    await client.query('rollback').catch(()=>{});
    throw error;
  }finally{client.release();}
}
function hotPathTiming(j, stage, extra = {}) {
  const now = Date.now();
  const createdAtMs = j?.created_at ? new Date(j.created_at).getTime() : now;
  const startedAtMs = j?.started_at ? new Date(j.started_at).getTime() : null;
  return { stage, at: new Date(now).toISOString(), endToEndMs: Math.max(0, now-createdAtMs), queueMs: startedAtMs ? Math.max(0, startedAtMs-createdAtMs) : null, ...extra };
}
async function hotPathStage(j, stage, extra = {}) {
  const timing=hotPathTiming(j,stage,extra);
  await event('HOTPATH_STAGE',{objectiveId:j?.objective_id||null,jobId:j?.id||null,taskKind:j?.kind||'ai',...timing});
  return timing;
}
function median(values){const xs=values.filter(Number.isFinite).sort((a,b)=>a-b);if(!xs.length)return null;const m=Math.floor(xs.length/2);return xs.length%2?xs[m]:Math.round((xs[m-1]+xs[m])/2);}
function failureCooldownMs(kind){return failurePolicy(kind).cooldownMs;}
function failureHealth(kind){return kind==='job_contract'?'READY':(kind==='rate_limit'?'RATE_LIMITED':(['auth','configuration','security','credential','paid','production','irreversible'].includes(kind)?'OFFLINE':'ERROR'));}
async function maybeQuarantineResource(r){
  if(r.id!=='NV16')return null;
  const q=await pool.query(`select type from tigeriq_events where resource_id=$1 and type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK','RESOURCE_FAILURE','RESOURCE_PROBE_FAIL') order by seq desc limit $2`,[r.resourceId,NV16_FAILURE_WINDOW]);
  if(q.rows.length<10)return null;
  const failures=q.rows.filter(x=>x.type==='RESOURCE_FAILURE'||x.type==='RESOURCE_PROBE_FAIL').length;
  const ratio=failures/q.rows.length;if(ratio<=NV16_FAILURE_THRESHOLD)return null;
  const until=new Date(Date.now()+30*60*1000).toISOString();
  await pool.query("update tigeriq_ai_resources set health_state='ERROR',work_state=case when current_job_id is null then 'ERROR' else work_state end,cooldown_until=$2,updated_at=now() where resource_id=$1",[r.resourceId,until]);
  await event('RESOURCE_QUARANTINED',{employeeId:r.id,resourceId:r.resourceId,provider:r.provider,failureRatio:ratio,window:q.rows.length,cooldownUntil:until});
  return {failureRatio:ratio,window:q.rows.length,cooldownUntil:until};
}
async function markResourceSuccess(r,jobId,latency,eventType='RESOURCE_SUCCESS',releaseJob=true,context={}){
  if(releaseJob)await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state='IDLE',health_state='ONLINE',last_seen_at=now(),last_latency_ms=$2,cooldown_until=null,success_count=success_count+1,quota_state=coalesce(quota_state,'{}'::jsonb)||'{\"usable\":true}'::jsonb,updated_at=now() where resource_id=$1",[r.resourceId,latency]);
  else await pool.query("update tigeriq_ai_resources set health_state='ONLINE',work_state=case when current_job_id is null then 'IDLE' else 'BUSY' end,last_seen_at=now(),last_latency_ms=$2,cooldown_until=null,success_count=success_count+1,quota_state=coalesce(quota_state,'{}'::jsonb)||'{\"usable\":true}'::jsonb,updated_at=now() where resource_id=$1",[r.resourceId,latency]);
  await pool.query("update tigeriq_resources set current_job_id=case when $3 then null else current_job_id end,work_state=case when $3 then 'IDLE' else case when current_job_id is null then 'IDLE' else 'BUSY' end end,health_state='ONLINE',last_seen_at=now(),last_latency_ms=$2,cooldown_until=null,success_count=success_count+1,updated_at=now() where employee_id=$1",[r.id,latency,releaseJob]);
  await event(eventType,{jobId,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,latencyMs:latency,taskKind:context.taskKind||null,routingProfile:context.profile||null});
}
async function markResourceFailure(r,jobId,error,eventType='RESOURCE_FAILURE',releaseJob=true,context={}){
  const kind=error?.kind||'outage',policy=failurePolicy(kind),health=failureHealth(kind);
  const rateLimited=kind==='rate_limit';
  let cooldownUntil=policy.cooldownMs>0?new Date(Date.now()+policy.cooldownMs).toISOString():null,quotaPatch=null;
  if(rateLimited){
    const currentQuota=(await pool.query('select quota_state from tigeriq_ai_resources where resource_id=$1',[r.resourceId])).rows[0]?.quota_state||{};
    const state=rateLimitFailureState(currentQuota,policy.cooldownMs);
    cooldownUntil=state.cooldownUntil;quotaPatch=state.quotaPatch;
    // RPD exhausted: Gemini resets at Pacific midnight, not after 30 minutes.
    const dailyReset=Date.parse(String(error?.cooldownUntil||''));
    if(r.provider==='gemini'&&error?.geminiDailyQuota===true
      &&Number.isFinite(dailyReset)&&dailyReset>Date.now()
      &&dailyReset<=Date.now()+26*60*60*1000){
      cooldownUntil=new Date(dailyReset).toISOString();
      quotaPatch={...quotaPatch,usable:false,cooldownUntil,resetAt:cooldownUntil};
    }
  }
  await pool.query("update tigeriq_ai_resources set current_job_id=case when $5 then null else current_job_id end,work_state=case when $5 then $2 else case when current_job_id is null then $2 else 'BUSY' end end,health_state=$3,cooldown_until=$4,last_seen_at=now(),failure_count=failure_count+1,quota_state=case when $6::jsonb is null then quota_state else coalesce(quota_state,'{}'::jsonb)||$6::jsonb end,last_429_at=case when $7 then now() else last_429_at end,updated_at=now() where resource_id=$1",[r.resourceId,health,health,cooldownUntil,releaseJob,quotaPatch?JSON.stringify(quotaPatch):null,rateLimited]);
  await pool.query("update tigeriq_resources set current_job_id=case when $5 then null else current_job_id end,work_state=case when $5 then $2 else case when current_job_id is null then $2 else 'BUSY' end end,health_state=$3,cooldown_until=$4,last_seen_at=now(),failure_count=failure_count+1,updated_at=now() where employee_id=$1",[r.id,health,health,cooldownUntil,releaseJob]);
  await event(eventType,{jobId,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,kind,message:String(error?.code||error?.message||error).slice(0,300),cooldownUntil,taskKind:context.taskKind||null,routingProfile:context.profile||null,quota:quotaPatch});
  const quarantine=await maybeQuarantineResource(r);return {kind,health,cooldownUntil,quarantine,policy};
}
async function releaseLocalInferenceContention(r,jobId,taskKind){
  // Local CPU contention is neither a model failure nor an API outage.
  await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' when health_state='READY' then 'READY' else health_state end,updated_at=now() where resource_id=$1",[r.resourceId]);
  await pool.query("update tigeriq_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' when health_state='READY' then 'READY' else health_state end,updated_at=now() where employee_id=$1",[r.id]);
  await event('PC01_LOCAL_INFERENCE_DEFERRED',{jobId,employeeId:r.id,resourceId:r.resourceId,taskKind});
}
async function releaseManagerOutputContractFailure(r,jobId,error){
  await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' when health_state='READY' then 'READY' else health_state end,last_seen_at=now(),updated_at=now() where resource_id=$1",[r.resourceId]);
  await pool.query("update tigeriq_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' when health_state='READY' then 'READY' else health_state end,last_seen_at=now(),updated_at=now() where employee_id=$1",[r.id]);
  await event('MANAGER_OUTPUT_CONTRACT_FAILURE',{jobId,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,kind:String(error?.code||error?.message||'invalid_response').slice(0,120),taskKind:'manager'});
  return {kind:'manager_output_contract',health:'UNCHANGED',policy:{stop:false}};
}
async function refreshResources() {
  const retired=await retireIdleCloudApiResources(pool);
  for(const row of retired)await event('LEGACY_CLOUD_API_ARCHIVED',{employeeId:row.employee_id,resourceId:row.resource_id,reason:'OWNER_RETIREMENT_20261201'});
  const staleOllama=(await pool.query("select employee_id,current_job_id from tigeriq_resources where provider='ollama' and employee_id not in ($1,$2,$3)",[CORE_MANAGER_EMPLOYEE_ID,NV09_EMPLOYEE_ID,OLLAMA_EMPLOYEE_ID])).rows;
  if(staleOllama.some(x=>x.current_job_id))throw new Error('STALE_OLLAMA_IDENTITY_BUSY');
  for(const stale of staleOllama){await pool.query("delete from tigeriq_resources where employee_id=$1 and provider='ollama'",[stale.employee_id]);await event('RESOURCE_IDENTITY_MIGRATED',{fromEmployeeId:stale.employee_id,allowedEmployeeIds:[CORE_MANAGER_EMPLOYEE_ID,NV09_EMPLOYEE_ID,OLLAMA_EMPLOYEE_ID],provider:'ollama'});}
  for (const r of resources) {
    const staleSameEmployee=(await pool.query("select resource_id,current_job_id from tigeriq_ai_resources where employee_id=$1 and resource_id<>$2 and enabled=true",[r.id,r.resourceId])).rows;
    if(staleSameEmployee.some(x=>x.current_job_id))throw new Error(`STALE_RESOURCE_IDENTITY_BUSY:${r.id}`);
    for(const stale of staleSameEmployee){
      await pool.query("update tigeriq_ai_resources set enabled=false,credential_state='BLOCKED',health_state='OFFLINE',work_state='OFFLINE',current_job_id=null,cooldown_until=null,updated_at=now() where resource_id=$1",[stale.resource_id]);
      await event('RESOURCE_IDENTITY_SUPERSEDED',{employeeId:r.id,resourceId:r.resourceId,legacyResourceId:stale.resource_id,provider:r.provider});
    }
    const legacyResourceId=createResourceId(r.provider,r.accountBinding);
    if(legacyResourceId!==r.resourceId){const legacy=(await pool.query('select enabled,current_job_id from tigeriq_ai_resources where resource_id=$1',[legacyResourceId])).rows[0];if(legacy?.current_job_id)throw new Error(`LEGACY_RESOURCE_ID_BUSY:${legacyResourceId}`);if(legacy?.enabled!==false&&legacy){await pool.query('update tigeriq_ai_resources set enabled=false,updated_at=now() where resource_id=$1',[legacyResourceId]);await event('RESOURCE_IDENTITY_SUPERSEDED',{employeeId:r.id,resourceId:r.resourceId,legacyResourceId,provider:r.provider});}}
    let credential = r.provider === 'ollama' ? 'LOCAL' : (!credentialPresent(r) ? 'WAIT_KEY' : (reqReady(r) ? 'READY' : 'BLOCKED'));
    let health = credential === 'WAIT_KEY' || credential === 'BLOCKED' ? 'OFFLINE' : 'READY';
    const old = (await pool.query('select health_state,work_state,last_seen_at,cooldown_until,current_job_id from tigeriq_ai_resources where resource_id=$1',[r.resourceId])).rows[0];
    // NV07 authenticates through a user-bound CLI session, not an API key.
    // Only a fresh protected native receipt may establish runtime readiness.
    // The bootstrap-only slot stays OFFLINE and cannot enter normal routing.
    if(isOwnerStoppedEmployee(r.id)){credential='BLOCKED';health='OFFLINE';}
    else if(r.id==='NV07'){credential='SESSION_UNVERIFIED';health='OFFLINE';}
    else if (r.provider === 'openclaw') { const gateway=await probeOpenClawGateway(); credential='LOCAL'; health=gateway.ok?'ONLINE':'OFFLINE'; }
    else if (r.id === NV09_EMPLOYEE_ID) {
      credential='LOCAL';
      const availability=await nv09ModelAvailability();
      const cooldownActive=old?.cooldown_until && new Date(old.cooldown_until)>new Date();
      if(availability.ok&&cooldownActive&&!old?.current_job_id){
        const latestFailure=(await pool.query(
          "select data->>'message' as message,ts from tigeriq_events where resource_id=$1 and type='RESOURCE_FAILURE' order by seq desc limit 1",
          [r.resourceId],
        )).rows[0]||null;
        if(String(latestFailure?.message||'')==='NV09_COMPILED_PROMPT_BUDGET_EXCEEDED'){
          const previousCooldown=old.cooldown_until;
          await pool.query("update tigeriq_ai_resources set cooldown_until=null,health_state='READY',work_state='ON_DEMAND',updated_at=now() where resource_id=$1 and current_job_id is null",[r.resourceId]);
          await pool.query("update tigeriq_resources set cooldown_until=null,health_state='READY',work_state='ON_DEMAND',updated_at=now() where employee_id=$1 and current_job_id is null",[r.id]);
          old.cooldown_until=null;old.health_state='READY';old.work_state='ON_DEMAND';
          await event('NV09_JOB_CONTRACT_COOLDOWN_RECONCILED',{employeeId:r.id,resourceId:r.resourceId,previousCooldown,failureAt:latestFailure?.ts||null,message:latestFailure.message});
        }
      }
      const effectiveCooldownActive=old?.cooldown_until && new Date(old.cooldown_until)>new Date();
      const recentlyVerified=old?.health_state==='ONLINE' && old?.last_seen_at && (Date.now()-new Date(old.last_seen_at).getTime())<900000;
      if(!availability.ok)health='OFFLINE';
      else if(effectiveCooldownActive&&['ERROR','RATE_LIMITED'].includes(old?.health_state))health=old.health_state;
      else health=recentlyVerified?'ONLINE':'READY';
    }
    else if (r.provider === 's7_llamacpp') {
      try {
        const probe = await probeS7Device(r.accountBinding);
        credential = 'LOCAL';
        health = probe.ready ? 'ONLINE' : 'OFFLINE';
      } catch {
        credential = 'LOCAL';
        health = 'OFFLINE';
      }
    }
    else if (r.provider === 'opencode') {
      try {
        const bridgeBase = String(process.env.TIGERIQ_NV21_BRIDGE_URL || 'http://127.0.0.1:8082').replace(/\/$/, '');
        const bridgeHealth = await fetchJson(`${bridgeBase}/health`, {}, 2000);
        credential = 'LOCAL';
        health = bridgeHealth?.ok ? 'ONLINE' : 'OFFLINE';
      } catch {
        credential = 'LOCAL';
        health = 'OFFLINE';
      }
    }
    else if (r.provider === 'ollama') {
      try {
        const tags=await fetchJson('http://127.0.0.1:11434/api/tags',{},3000);
        const models=Array.isArray(tags?.models)?tags.models:[];
        const modelAvailable=models.some(x=>String(x?.name||x?.model||'')===String(r.model||''));
        const latestFunctionalEvent=(await pool.query(
          "select type from tigeriq_events where resource_id=$1 and type in ('RESOURCE_SUCCESS','RESOURCE_FAILURE') and coalesce(task_kind,'')<>'probe' order by seq desc limit 1",
          [r.resourceId],
        )).rows[0]?.type||null;
        health=apiDoctorLocalRefreshHealth({
          modelAvailable,
          currentHealth:old?.health_state,
          cooldownUntil:old?.cooldown_until,
          latestFunctionalEvent,
        });
      } catch {
        health='OFFLINE';
      }
    }
    else if (old?.health_state === 'ONLINE' && old?.last_seen_at && (Date.now()-new Date(old.last_seen_at).getTime()) < 900000) health='ONLINE';
    else if (old?.health_state === 'RATE_LIMITED' || old?.health_state === 'ERROR' || old?.health_state === 'OFFLINE') health=old.health_state;
    if (r.provider !== 'ollama' && old?.health_state === 'RATE_LIMITED' && old?.cooldown_until && new Date(old.cooldown_until) > new Date()) health='RATE_LIMITED';
    const work = old?.current_job_id ? 'BUSY' : (r.id===NV09_EMPLOYEE_ID && ['READY','ONLINE'].includes(health) ? 'ON_DEMAND' : (health === 'ONLINE' ? 'IDLE' : (health === 'READY' ? 'READY' : health)));
    await pool.query(`insert into tigeriq_ai_resources(resource_id,employee_id,name,provider,model,account_binding,runtime_binding,cost_tier,credential_state,health_state,work_state,current_job_id,capabilities,rank,updated_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
      on conflict(resource_id) do update set employee_id=excluded.employee_id,name=excluded.name,provider=excluded.provider,model=excluded.model,account_binding=excluded.account_binding,runtime_binding=excluded.runtime_binding,cost_tier=excluded.cost_tier,credential_state=excluded.credential_state,health_state=case when tigeriq_ai_resources.current_job_id is null then excluded.health_state else tigeriq_ai_resources.health_state end,work_state=case when tigeriq_ai_resources.current_job_id is null then excluded.work_state else 'BUSY' end,capabilities=excluded.capabilities,rank=excluded.rank,updated_at=now()`,[r.resourceId,r.id,r.name,r.provider,r.model,r.accountBinding,r.runtimeBinding,r.costTier,credential,health,work,old?.current_job_id||null,r.capabilities,r.rank]);
    await pool.query(`insert into tigeriq_resources(employee_id,name,provider,model,credential_state,health_state,work_state,current_job_id,capabilities,rank,updated_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
      on conflict(employee_id) do update set name=excluded.name,provider=excluded.provider,model=excluded.model,credential_state=excluded.credential_state,health_state=excluded.health_state,work_state=excluded.work_state,current_job_id=excluded.current_job_id,capabilities=excluded.capabilities,rank=excluded.rank,updated_at=now()`,[r.id,r.name,r.provider,r.model,credential,health,work,old?.current_job_id||null,r.capabilities,r.rank]);
    if(isOwnerStoppedEmployee(r.id)){
      await pool.query("update tigeriq_ai_resources set enabled=false,credential_state='BLOCKED',health_state='OFFLINE',work_state=case when current_job_id is null then 'PAUSED' else 'BUSY' end,updated_at=now() where resource_id=$1",[r.resourceId]);
      await pool.query("update tigeriq_resources set credential_state='BLOCKED',health_state='OFFLINE',work_state=case when current_job_id is null then 'PAUSED' else 'BUSY' end,updated_at=now() where employee_id=$1",[r.id]);
    }
    if(r.provider==='openclaw')await pool.query("update tigeriq_ai_resources set enabled=$2,credential_state='LOCAL',health_state=$3,work_state=case when current_job_id is null then $4 else 'BUSY' end,updated_at=now() where resource_id=$1",[r.resourceId,openClawResourceActivated(),health,health==='ONLINE'?'IDLE':'OFFLINE']);
  }
}
async function recoverAfterCoreRestart() {
  try {
    await pool.query("UPDATE tigeriq_jobs SET status='failed', failure=jsonb_build_object('message','RESTART_RECONCILIATION_FAIL_CLOSED'), lease_until=null, completed_at=coalesce(completed_at,now()) WHERE status IN ('dispatching', 'running') AND capability<>'pc_operator'");
    await pool.query("update tigeriq_ai_resources r set current_job_id=null,work_state=case when employee_id='NV09' and health_state in ('READY','ONLINE') then 'ON_DEMAND' when health_state='ONLINE' then 'IDLE' when health_state='READY' then 'READY' else health_state end,updated_at=now() where current_job_id is not null and not exists(select 1 from tigeriq_jobs j where j.id=r.current_job_id and j.status in ('dispatching','running')) and not exists(select 1 from tigeriq_ai_resource_leases l where l.resource_id=r.resource_id and l.work_id=r.current_job_id and l.lease_until>now())");
    await pool.query("update tigeriq_resources r set current_job_id=null,work_state=case when employee_id='NV09' and health_state in ('READY','ONLINE') then 'ON_DEMAND' when health_state='ONLINE' then 'IDLE' when health_state='READY' then 'READY' else health_state end,updated_at=now() where current_job_id is not null and not exists(select 1 from tigeriq_jobs j where j.id=r.current_job_id and j.status in ('dispatching','running')) and not exists(select 1 from tigeriq_ai_resource_leases l where l.employee_id=r.employee_id and l.work_id=r.current_job_id and l.lease_until>now())");
    await pool.query("update tigeriq_jobs j set status='done',result=coalesce(result,'{}'::jsonb)||jsonb_build_object('skipped','legacy_nv10_unavailable_reclassified'),failure=null,lease_until=null,completed_at=coalesce(completed_at,now()) where j.kind='api_doctor' and j.status='failed' and j.employee_id is null and j.resource_id is null and j.provider is null and exists(select 1 from tigeriq_events e where e.job_id=j.id and e.type='API_DOCTOR_ANALYSIS_SKIPPED' and e.data->>'reason'='nv10_unavailable')");
    const openclawJobs=(await pool.query("select j.id,j.objective_id,j.employee_id,j.resource_id,o.metadata as objective_metadata from tigeriq_jobs j join tigeriq_objectives o on o.id=j.objective_id where j.status in ('dispatching','running') and j.capability='pc_operator'")).rows;
    for(const j of openclawJobs){
      if(directPcOperatorAction(j)){
        const failure={kind:'PC_OPERATOR_DIRECT_OUTCOME_UNKNOWN_AFTER_RESTART',message:'Direct local action may have crossed the process boundary; fail closed instead of repeating a possible side effect.'};
        await pool.query("update tigeriq_jobs set status='failed',failure=$2,employee_id=null,resource_id=null,lease_until=null,next_attempt_at=null,completed_at=now() where id=$1",[j.id,JSON.stringify(failure)]);
        await event('PC_OPERATOR_DIRECT_RECOVERY_FAIL_CLOSED',{jobId:j.id,objectiveId:j.objective_id,reason:failure.kind});
      }else{
        await pool.query("update tigeriq_jobs set status='queued',employee_id=null,resource_id=null,provider=null,lease_until=null,completed_at=null where id=$1",[j.id]);
        await event('OPENCLAW_JOB_RECOVERED_AFTER_CORE_RESTART',{jobId:j.id,employeeId:j.employee_id,resourceId:j.resource_id});
      }
      if(j.resource_id)await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' else health_state end,updated_at=now() where resource_id=$1",[j.resource_id]);
      if(j.employee_id)await pool.query("update tigeriq_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' else health_state end,updated_at=now() where employee_id=$1",[j.employee_id]);
    }
  } catch (e) {
    console.error(JSON.stringify({ event: 'RECOVERY_RECONCILIATION_ERROR', error: String(e?.message || e) }));
  }
  const q=await pool.query("select id,employee_id,resource_id from tigeriq_jobs where status='running' and kind='ai'");
  for(const j of q.rows){await pool.query("update tigeriq_jobs set status='queued',employee_id=null,resource_id=null,provider=null,lease_until=null where id=$1",[j.id]);if(j.resource_id)await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state='IDLE',health_state=case when credential_state in ('WAIT_KEY','BLOCKED') then 'OFFLINE' else 'READY' end,updated_at=now() where resource_id=$1",[j.resource_id]);if(j.employee_id)await pool.query("update tigeriq_resources set current_job_id=null,work_state='IDLE',health_state=case when credential_state in ('WAIT_KEY','BLOCKED') then 'OFFLINE' else 'READY' end,updated_at=now() where employee_id=$1",[j.employee_id]);await event('JOB_RECOVERED_AFTER_CORE_RESTART',{jobId:j.id,employeeId:j.employee_id,resourceId:j.resource_id});}
}
async function reconcileExhaustedQueuedJobs(){
  const reason={kind:'RETRY_BUDGET_EXHAUSTED',message:'Queued job exhausted retry budget and is not claimable.'};
  const q=await pool.query(`update tigeriq_jobs j
    set status='failed',lease_until=null,next_attempt_at=null,completed_at=coalesce(completed_at,now()),failure=coalesce(failure,'{}'::jsonb)||$1::jsonb
    where j.status in ('queued','waiting_resource') and j.attempts>=j.max_attempts
      and exists(select 1 from tigeriq_objectives o where o.id=j.objective_id and o.status='active')
    returning j.id,j.objective_id,j.employee_id,j.resource_id,j.attempts,j.max_attempts`,[JSON.stringify(reason)]);
  for(const j of q.rows){
    await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' else health_state end,updated_at=now() where current_job_id=$1",[j.id]);
    await pool.query("update tigeriq_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' else health_state end,updated_at=now() where current_job_id=$1",[j.id]);
    await event('JOB_EXHAUSTED_QUEUE_RECONCILED',{jobId:j.id,objectiveId:j.objective_id,employeeId:j.employee_id,resourceId:j.resource_id,attempts:Number(j.attempts)||0,maxAttempts:Number(j.max_attempts)||0});
  }
  return q.rowCount||0;
}
async function recoverFailedCampaignJobsAfterRuntimeSourceChange(){
  const runtime=readSelfAuditJsonState(CORE_RUNTIME_SOURCE_STATE);
  const runtimeSha=String(runtime?.currentSha||'').trim();
  const runtimeUpdatedAt=String(runtime?.updatedAt||'').trim();
  if(!runtimeSha||!Number.isFinite(Date.parse(runtimeUpdatedAt)))return 0;
  const rows=(await pool.query(`select j.id,j.objective_id,j.title,j.kind,j.capability,j.phase_index,j.prompt,j.status,j.attempts,j.max_attempts,j.failure,j.completed_at,
      o.objective as objective_text,o.status as objective_status,o.summary as objective_summary,o.metadata as objective_metadata
    from tigeriq_jobs j
    join tigeriq_objectives o on o.id=j.objective_id
    where j.status='failed'
      and j.kind in ('compiled_ai','compiled_campaign')
      and o.status='blocked'
      and (
        (j.kind='compiled_ai' and o.summary=any($1::text[]))
        or (j.kind='compiled_campaign' and o.summary=('campaign verification failed after bounded attempts: '||j.id))
      )
      and o.metadata ? 'campaign'
      and upper(coalesce(o.metadata->>'routingProfile',''))='LOCAL'
    order by j.completed_at desc nulls last
    limit 20`,[[FAILED_LOGICAL_JOB_BLOCK_SUMMARY,MANAGER_NO_PROGRESS_BLOCK_SUMMARY]])).rows;
  let recovered=0;
  for(const row of rows){
    const campaignVerifierRepair=String(row.kind||'')==='compiled_campaign';
    let promptRepair={changed:false,prompt:String(row.prompt||''),reason:campaignVerifierRepair?'referenced_receipts_missing':'not_review_job'};
    if(campaignVerifierRepair){
      const samePhaseDone=(await pool.query(
        "select id from tigeriq_jobs where objective_id=$1 and phase_index=$2 and status='done' and id<>$3 order by completed_at desc nulls last limit 4",
        [row.objective_id,Number(row.phase_index)||0,row.id],
      )).rows.map(item=>String(item.id||'')).filter(Boolean);
      const explicitRefs=explicitJobRefsFromText([row.prompt,row.objective_text].filter(Boolean).join('\n'),{maxRefs:8})
        .filter(id=>id!==String(row.id||''));
      const referencedJobIds=[...new Set([...samePhaseDone,...explicitRefs])].slice(0,4);
      let referencedContext='';
      if(referencedJobIds.length){
        const referencedJobs=(await pool.query(
          "select id,title,phase_index,kind,status,employee_id,resource_id,provider,completed_at,result from tigeriq_jobs where id=any($1::text[]) and status='done' limit 8",
          [referencedJobIds],
        )).rows;
        referencedContext=referencedJobEvidenceContext({jobIds:referencedJobIds,jobs:referencedJobs});
      }
      promptRepair=repairCampaignReviewPrompt(row.prompt,referencedContext);
    }else if(String(row.capability||'')==='review'){
      let priorContext='';
      if(Number(row.phase_index)>0){
        const priorJobs=(await pool.query(
          "select id,title,phase_index,kind,status,employee_id,resource_id,provider,completed_at,result from tigeriq_jobs where objective_id=$1 and phase_index=$2 and status='done' order by case when kind='compiled_campaign' then 0 else 1 end,completed_at desc nulls last limit 6",
          [row.objective_id,Number(row.phase_index)-1],
        )).rows;
        priorContext=campaignPriorEvidenceContext({
          currentPhase:Number(row.phase_index),
          checkpoints:row.objective_metadata?.campaign?.checkpoints||[],
          jobs:priorJobs,
        });
      }
      if(!priorContext){
        const referencedJobIds=explicitJobRefsFromText(
          [row.prompt,row.objective_text].filter(Boolean).join('\n'),
          {maxRefs:8},
        ).filter(id=>id!==String(row.id||'')).slice(0,4);
        if(referencedJobIds.length){
          const referencedJobs=(await pool.query(
            "select id,title,phase_index,kind,status,employee_id,resource_id,provider,completed_at,result from tigeriq_jobs where id=any($1::text[]) and status='done' limit 8",
            [referencedJobIds],
          )).rows;
          priorContext=referencedJobEvidenceContext({jobIds:referencedJobIds,jobs:referencedJobs});
        }
      }
      promptRepair=repairCampaignReviewPrompt(row.prompt,priorContext);
    }
    const isReviewPhase=String(row.capability||'')==='review'&&Number(row.phase_index)>0;
    const compactRepair=isReviewPhase
      ? repairCompactExecutionPrompt(promptRepair.prompt)
      : {changed:false,prompt:promptRepair.prompt,reason:'not_review_phase'};
    const providerPromptCompactionEligible=providerPromptCompactionRecoveryEligible({
      capability:row.capability,
      phaseIndex:row.phase_index,
      maxAttempts:row.max_attempts,
      compactRepairReason:compactRepair.reason,
      failure:row.failure,
    });
    const providerPriorEvidenceEligible=providerPriorCampaignEvidenceRecoveryEligible({
      capability:row.capability,
      phaseIndex:row.phase_index,
      maxAttempts:row.max_attempts,
      prompt:compactRepair.prompt,
      failure:row.failure,
    });
    const persistedPhaseZeroRepairEligible=persistedPhaseZeroReviewRepairRecoveryEligible({
      capability:row.capability,
      phaseIndex:row.phase_index,
      maxAttempts:row.max_attempts,
      prompt:compactRepair.prompt,
      failure:row.failure,
    });
    const phaseZeroStrictAcceptanceEligible=phaseZeroReviewStrictAcceptanceRecoveryEligible({
      capability:row.capability,
      phaseIndex:row.phase_index,
      maxAttempts:row.max_attempts,
      prompt:compactRepair.prompt,
      failure:row.failure,
    });
    const phaseZeroHandoffTransportEligible=phaseZeroReviewHandoffTransportRecoveryEligible({
      capability:row.capability,
      phaseIndex:row.phase_index,
      attempts:row.attempts,
      maxAttempts:row.max_attempts,
      prompt:compactRepair.prompt,
      failure:row.failure,
    });
    const campaignVerifierRepairEligible=campaignVerifierRepair&&promptRepair.changed&&Number(row.attempts)===3&&Number(row.max_attempts)===3;
    const campaignVerifierCompactTransportEligible=campaignVerifierRepair
      &&Number(row.attempts)===4&&Number(row.max_attempts)===4
      &&String(compactRepair.prompt||'').includes('AUTHORIZED PRIOR CAMPAIGN HANDOFF:')
      &&Array.isArray(row.failure?.failures)
      &&row.failure.failures.some(item=>String(item?.message||'').trim()==='LOCAL_PROVIDER_INCOMPLETE');
    const repairEligible=campaignVerifierRepairEligible||campaignVerifierCompactTransportEligible||promptRepair.changed||compactRepair.changed||persistedPhaseZeroRepairEligible||phaseZeroStrictAcceptanceEligible||phaseZeroHandoffTransportEligible||providerPromptCompactionEligible||providerPriorEvidenceEligible;
    const repairCap=campaignVerifierCompactTransportEligible?5:campaignVerifierRepairEligible?4:campaignPromptRepairRetryCap({
      promptRepairChanged:promptRepair.changed,
      compactRepairChanged:compactRepair.changed,
      persistedPhaseZeroRepairEligible,
      phaseZeroStrictAcceptanceEligible,
      phaseZeroHandoffTransportEligible,
      providerPromptCompactionEligible,
      providerPriorCampaignEvidenceEligible:providerPriorEvidenceEligible,
    });
    const decision=failedCampaignRuntimeRearmDecision({
      objectiveStatus:row.objective_status,
      objectiveSummary:row.objective_summary,
      jobStatus:row.status,
      attempts:row.attempts,
      maxAttempts:row.max_attempts,
      jobCompletedAt:row.completed_at,
      runtimeUpdatedAt,
      hasCampaign:Boolean(row.objective_metadata?.campaign),
      routingProfile:row.objective_metadata?.routingProfile,
      promptRepairEligible:repairEligible,
      promptRepairCap:repairCap,
      campaignVerifierRepair:campaignVerifierRepairEligible||campaignVerifierCompactTransportEligible,
      campaignVerifierJobId:row.id,
    });
    if(!['requeue','requeue_prompt_repair'].includes(decision.action)){
      if(String(row.objective_metadata?.runtimeRearmSha||'')!==runtimeSha){
        const prior=(await pool.query(
          "select 1 from tigeriq_events where type='CAMPAIGN_FAILED_JOB_RECOVERY_SKIPPED' and data->>'jobId'=$1 and data->>'runtimeSha'=$2 limit 1",
          [row.id,runtimeSha],
        )).rowCount;
        if(!prior)await event('CAMPAIGN_FAILED_JOB_RECOVERY_SKIPPED',{
          objectiveId:row.objective_id,jobId:row.id,runtimeSha,runtimeUpdatedAt,
          attempts:Number(row.attempts)||0,maxAttempts:Number(row.max_attempts)||0,
          promptRepairChanged:promptRepair.changed,promptRepairReason:promptRepair.reason,
          compactPromptRepairChanged:compactRepair.changed,
          campaignVerifierRepairEligible,campaignVerifierCompactTransportEligible,providerPromptCompactionEligible,providerPriorEvidenceEligible,persistedPhaseZeroRepairEligible,phaseZeroStrictAcceptanceEligible,phaseZeroHandoffTransportEligible,repairEligible,repairCap,
          reason:decision.reason,
        });
      }
      continue;
    }
    const repairCredit=decision.action==='requeue_prompt_repair';
    const out=await pool.query(`with requeued as (
      update tigeriq_jobs j
      set status='queued',employee_id=null,resource_id=null,provider=null,routing_decision=null,
          result=null,failure=null,lease_until=null,started_at=null,completed_at=null,next_attempt_at=null,
          prompt=$4,
          max_attempts=case when $5::boolean then greatest(j.max_attempts,j.attempts+1) else j.max_attempts end
      where j.id=$1
        and j.status='failed'
        and (j.attempts<j.max_attempts or ($5::boolean and j.attempts>=j.max_attempts and j.attempts<$7 and j.max_attempts<$7))
        and j.completed_at<$2::timestamptz
        and exists(
          select 1 from tigeriq_objectives o
          where o.id=j.objective_id
            and o.status='blocked'
            and (
              (j.kind='compiled_ai' and o.summary=any($3::text[]))
              or (j.kind='compiled_campaign' and o.summary=('campaign verification failed after bounded attempts: '||j.id))
            )
            and o.metadata ? 'campaign'
            and upper(coalesce(o.metadata->>'routingProfile',''))='LOCAL'
        )
      returning j.objective_id
    )
    update tigeriq_objectives o
    set status='active',
        summary='Runtime source changed; retrying the same logical campaign job',
        next_check_at=now(),
        updated_at=now(),
        metadata=jsonb_set(coalesce(o.metadata,'{}'::jsonb),'{runtimeRearmSha}',to_jsonb($6::text),true)
    from requeued r
    where o.id=r.objective_id
    returning o.id`,[row.id,runtimeUpdatedAt,[FAILED_LOGICAL_JOB_BLOCK_SUMMARY,MANAGER_NO_PROGRESS_BLOCK_SUMMARY],compactRepair.prompt,repairCredit,runtimeSha,repairCap]);
    if(out.rowCount!==1)continue;
    recovered++;
    await event('CAMPAIGN_FAILED_JOB_REARMED_AFTER_RUNTIME_SOURCE_CHANGE',{
      objectiveId:row.objective_id,jobId:row.id,runtimeSha,runtimeUpdatedAt,
      attempts:Number(row.attempts)||0,maxAttempts:Number(row.max_attempts)||0,
      maxAttemptsAfter:repairCredit?(Number(decision.nextMaxAttempts)||Math.min(repairCap,Math.max(Number(row.max_attempts)+1,Number(row.attempts)+1))):Number(row.max_attempts)||0,
      promptRepaired:promptRepair.changed,compactPromptRepaired:compactRepair.changed,campaignVerifierRepairEligible,campaignVerifierCompactTransportEligible,persistedPhaseZeroRepairEligible,phaseZeroStrictAcceptanceEligible,phaseZeroHandoffTransportEligible,providerPromptCompactionEligible,providerPriorEvidenceEligible,repairCreditGranted:repairCredit,
      promptRepairReason:promptRepair.reason,compactPromptRepairReason:compactRepair.reason,repairCap,
      reason:decision.reason,
    });
  }
  return recovered;
}
async function recoverManagerExhaustionStallAfterRuntimeSourceChange(){
  const runtime=readSelfAuditJsonState(CORE_RUNTIME_SOURCE_STATE);
  const runtimeSha=String(runtime?.currentSha||'').trim();
  const runtimeUpdatedAt=String(runtime?.updatedAt||'').trim();
  if(!runtimeSha||!Number.isFinite(Date.parse(runtimeUpdatedAt)))return 0;
  const rows=(await pool.query(`select o.id,o.manager_cycles,o.metadata,o.updated_at
    from tigeriq_objectives o
    where o.status='blocked'
      and o.summary=$1
      and o.metadata ? 'campaign'
      and upper(coalesce(o.metadata->>'routingProfile',''))='LOCAL'
      and o.manager_cycles>=2
      and o.updated_at<$2::timestamptz
      and coalesce(o.metadata->>'runtimeRearmSha','')<>$3
      and exists(
        select 1 from tigeriq_events e
        where e.objective_id=o.id
          and e.type='MANAGER_EXHAUSTED_RETRY_QUEUED'
          and e.ts<=o.updated_at
          and e.ts>=o.updated_at-interval '15 minutes'
      )
      and not exists(
        select 1 from tigeriq_jobs j
        where j.objective_id=o.id
          and j.phase_index=coalesce((o.metadata#>>'{campaign,currentPhase}')::int,0)
          and j.status not in ('done','failed')
      )
    order by o.updated_at desc
    limit 10`,[MANAGER_NO_PROGRESS_BLOCK_SUMMARY,runtimeUpdatedAt,runtimeSha])).rows;
  let recovered=0;
  for(const row of rows){
    const out=await pool.query(
      `update tigeriq_objectives
       set status='active',
           manager_cycles=0,
           summary='Runtime source changed; retrying manager after exhaustion/stall counter fix',
           next_check_at=now(),
           updated_at=now(),
           metadata=jsonb_set(coalesce(metadata,'{}'::jsonb)-'managerExhaustionRetries','{runtimeRearmSha}',to_jsonb($2::text),true)
       where id=$1
         and status='blocked'
         and summary=$3
         and updated_at<$4::timestamptz
         and coalesce(metadata->>'runtimeRearmSha','')<>$2
       returning id`,
      [row.id,runtimeSha,MANAGER_NO_PROGRESS_BLOCK_SUMMARY,runtimeUpdatedAt],
    );
    if(out.rowCount!==1)continue;
    recovered++;
    await event('MANAGER_EXHAUSTION_STALL_REARMED_AFTER_RUNTIME_SOURCE_CHANGE',{
      objectiveId:row.id,runtimeSha,runtimeUpdatedAt,previousManagerCycles:Number(row.manager_cycles)||0,
    });
  }
  return recovered;
}
async function recoverStale() {
  const recoveredSharedLeases=await recoverExpiredSharedResourceLeases(pool);
  for(const lease of recoveredSharedLeases)await event('SHARED_RESOURCE_LEASE_RECOVERED',{...lease,reason:'ttl_expired'});
  await reconcileExhaustedQueuedJobs();
  const staleDoctor=await pool.query("select id,employee_id,resource_id from tigeriq_jobs where status='running' and kind='api_doctor' and started_at < now()-interval '2 minutes' and (lease_until is null or lease_until < now())");
  for(const j of staleDoctor.rows){
    await pool.query("update tigeriq_jobs set status='done',result=jsonb_build_object('skipped','stale_recovered'),lease_until=null,completed_at=now() where id=$1",[j.id]);
    await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' else health_state end,updated_at=now() where current_job_id=$1",[j.id]);
    await pool.query("update tigeriq_resources set current_job_id=null,work_state=case when health_state='ONLINE' then 'IDLE' else health_state end,updated_at=now() where current_job_id=$1",[j.id]);
    await event('API_DOCTOR_STALE_JOB_RECOVERED',{jobId:j.id,employeeId:j.employee_id,resourceId:j.resource_id});
  }
  const stale=await pool.query("select j.id,j.objective_id,j.employee_id,j.resource_id,j.attempts,j.max_attempts,o.metadata as objective_metadata from tigeriq_jobs j join tigeriq_objectives o on o.id=j.objective_id where j.status='running' and j.kind<>'api_doctor' and j.lease_until < now()");
  for(const j of stale.rows){
    if(directPcOperatorAction(j)){
      const failure={kind:'PC_OPERATOR_DIRECT_OUTCOME_UNKNOWN_AFTER_LEASE_EXPIRY',message:'Direct local action lease expired with unknown side-effect state; fail closed instead of retrying.'};
      await pool.query("update tigeriq_jobs set status='failed',failure=$2,employee_id=null,resource_id=null,lease_until=null,next_attempt_at=null,completed_at=now() where id=$1",[j.id,JSON.stringify(failure)]);
      await event('PC_OPERATOR_DIRECT_RECOVERY_FAIL_CLOSED',{jobId:j.id,objectiveId:j.objective_id,reason:failure.kind});
      continue;
    }
    const plan=staleLeaseRecoveryPlan({attempts:j.attempts,maxAttempts:j.max_attempts});
    if(plan.exhausted){
      const failure={kind:'RETRY_BUDGET_EXHAUSTED_AFTER_LEASE_RECOVERY',message:'Stale lease recovery reached the retry budget.',attempts:plan.nextAttempts,maxAttempts:plan.maxAttempts};
      await pool.query("update tigeriq_jobs set status='failed',employee_id=null,resource_id=null,provider=null,lease_until=null,next_attempt_at=null,attempts=$2,failure=$3,completed_at=now() where id=$1",[j.id,plan.nextAttempts,JSON.stringify(failure)]);
      if(j.resource_id)await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state='IDLE',health_state='READY',updated_at=now() where resource_id=$1",[j.resource_id]);
      if(j.employee_id)await pool.query("update tigeriq_resources set current_job_id=null,work_state='IDLE',health_state='READY',updated_at=now() where employee_id=$1",[j.employee_id]);
      await event('JOB_LEASE_RECOVERY_EXHAUSTED',{jobId:j.id,objectiveId:j.objective_id,employeeId:j.employee_id,resourceId:j.resource_id,attempts:plan.nextAttempts,maxAttempts:plan.maxAttempts});
      continue;
    }
    await pool.query("update tigeriq_jobs set status='queued',employee_id=null,resource_id=null,provider=null,lease_until=null,attempts=$2 where id=$1",[j.id,plan.nextAttempts]);
    if(j.resource_id)await pool.query("update tigeriq_ai_resources set current_job_id=null,work_state='IDLE',health_state='READY',updated_at=now() where resource_id=$1",[j.resource_id]);
    if(j.employee_id)await pool.query("update tigeriq_resources set current_job_id=null,work_state='IDLE',health_state='READY',updated_at=now() where employee_id=$1",[j.employee_id]);
    await event('JOB_LEASE_RECOVERED',{jobId:j.id,objectiveId:j.objective_id,employeeId:j.employee_id,resourceId:j.resource_id,attempts:plan.nextAttempts,maxAttempts:plan.maxAttempts});
  }
}
async function taskPerformance(taskKind='general'){
  const q=await pool.query(`select resource_id,count(*) filter(where type='RESOURCE_SUCCESS')::int as success,count(*) filter(where type='RESOURCE_FAILURE')::int as failure,count(*) filter(where type='ROUTING_RETRY')::int as retry,count(*) filter(where type='ROUTING_FAILOVER')::int as failover,round(avg((data->>'latencyMs')::numeric) filter(where data ? 'latencyMs'))::int as avg_latency_ms from tigeriq_events where resource_id is not null and ts>=now()-interval '7 days' and job_id is not null and task_kind=$1 and type in ('RESOURCE_SUCCESS','RESOURCE_FAILURE','ROUTING_RETRY','ROUTING_FAILOVER') group by resource_id`,[taskKind]);
  return new Map(q.rows.map(x=>[x.resource_id,{success:Number(x.success||0),failure:Number(x.failure||0),retry:Number(x.retry||0),failover:Number(x.failover||0),avgLatencyMs:Number(x.avg_latency_ms||0)}]));
}
function emptyFunctionalRoutingEvidence(){return{lastSuccessAt:null,lastFailureAt:null,failureStreak:0};}
async function routingFunctionalEvidence(store=pool,resourceIds=[]){
  const ids=[...new Set((Array.isArray(resourceIds)?resourceIds:[]).map(x=>String(x||'').trim()).filter(Boolean))];
  const params=ids.length?[ids]:[];
  const filter=ids.length?' and r.resource_id=any($1::text[])':'';
  const q=await store.query(`select r.resource_id,e.ts,e.type,e.task_kind,e.data
    from tigeriq_ai_resources r
    left join lateral (
      select ev.ts,ev.type,ev.task_kind,ev.data
      from tigeriq_events ev
      where ev.resource_id=r.resource_id
        and ev.type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK','RESOURCE_FAILURE','RESOURCE_PROBE_FAIL')
        and ev.ts>=now()-interval '24 hours'
      order by ev.seq desc
      limit 20
    ) e on true
    where r.enabled=true${filter}
    order by r.resource_id,e.ts desc`,params);
  const grouped=new Map();
  for(const row of q.rows||[]){
    const resourceId=String(row.resource_id||'');
    if(!grouped.has(resourceId))grouped.set(resourceId,[]);
    if(row.ts)grouped.get(resourceId).push(row);
  }
  const evidence=new Map();
  for(const [resourceId,events] of grouped){
    const usable=apiDoctorHealthEvidenceEvents(events);
    let lastSuccessAt=null,lastFailureAt=null,failureStreak=0,successSeen=false;
    for(const row of usable){
      if(row.type==='RESOURCE_SUCCESS'||row.type==='RESOURCE_PROBE_OK'){
        if(!lastSuccessAt)lastSuccessAt=row.ts;
        successSeen=true;
        continue;
      }
      if(row.type==='RESOURCE_FAILURE'||row.type==='RESOURCE_PROBE_FAIL'){
        if(!lastFailureAt)lastFailureAt=row.ts;
        if(!successSeen)failureStreak++;
      }
    }
    evidence.set(resourceId,{lastSuccessAt,lastFailureAt,failureStreak});
  }
  return evidence;
}
function withFunctionalRoutingEvidence(resource,evidence){
  return {...resource,functionalEvidence:evidence.get(String(resource.resource_id||''))||emptyFunctionalRoutingEvidence()};
}

async function candidates(capability='general',options={}){
  const q=await pool.query(`select * from tigeriq_ai_resources where enabled=true and employee_id<>'NV10' and employee_id not in ('NV11','NV12','NV13','NV14','NV15','NV16','NV17','NV18','NV19','NV20') and credential_state in ('LOCAL','READY') and health_state in ('READY','ONLINE') and current_job_id is null`);
  const taskKind=String(options.taskKind||'general');
  const [stats,functionalEvidence]=await Promise.all([taskPerformance(taskKind),routingFunctionalEvidence()]);
  const rows=q.rows
    .filter(x=>apiDoctorResourceEligibleForCapability({employeeId:x.employee_id,healthState:x.health_state,capability}))
    .map(x=>({...withFunctionalRoutingEvidence(x,functionalEvidence),taskStats:{[taskKind]:stats.get(x.resource_id)||{}}}));
  return rankCandidates(rows,{profile:deriveRoutingProfile({requested:options.profile,taskKind,capability}),capability,taskKind,reviewerResourceId:options.reviewerResourceId||null,reviewerResourceIds:options.reviewerResourceIds||[],requireFunctionalEvidence:true});
}
async function claimResource(capability,jobId,excluded=[],options={}){
  const taskKind=String(options.taskKind||'general'),profile=deriveRoutingProfile({requested:options.profile,taskKind,capability});
  // Never lease NV08 outside an actual Core Manager decision.
  if(capability==='manager'&&(taskKind!=='manager'||!String(jobId).startsWith('MGR-')))return null;
  // An empty GitHub auto-work allowlist must deny before any DB read, reprobe or claim.
  // Intersect caller/retry targets with the canonical roster; never let a preferred
  // employee or retry target bypass the same admission fence.
  if(taskKind==='github_api_autowork'){
    const canonical=new Set(githubAutoworkEmployeeAllowlist({kind:taskKind},CORE_AUTOWORK_EMPLOYEES));
    const scoped=(Array.isArray(options.employeeAllowlist)?options.employeeAllowlist:[])
      .map(id=>String(id||'').trim().toUpperCase())
      .filter(id=>canonical.has(id));
    if(!scoped.length)return null;
    options={...options,employeeAllowlist:scoped};
  }
  const q=await pool.query(`select * from tigeriq_ai_resources where enabled=true and employee_id<>'NV10' and employee_id not in ('NV11','NV12','NV13','NV14','NV15','NV16','NV17','NV18','NV19','NV20') and credential_state in ('LOCAL','READY') and health_state in ('READY','ONLINE') and current_job_id is null`);
  const [stats,initialFunctionalEvidence]=await Promise.all([taskPerformance(taskKind),routingFunctionalEvidence()]);
  const preferredEmployeeId=String(options.preferredEmployeeId||'').trim().toUpperCase();
  const employeeAllowlist=new Set((Array.isArray(options.employeeAllowlist)?options.employeeAllowlist:[]).map((id)=>String(id||'').trim().toUpperCase()).filter(Boolean));
  const excludedProviders=new Set((Array.isArray(options.excludedProviders)?options.excludedProviders:[]).map((id)=>String(id||'').trim().toLowerCase()).filter(Boolean));
  const stabilityIdentity=stabilityV2BatchIdentityFromJobId(jobId);
  let candidates=q.rows
    .filter(x=>!excluded.includes(x.resource_id))
    .filter(x=>!excludedProviders.has(String(x.provider||'').trim().toLowerCase()))
    .filter(x=>githubAutoworkZeroCostResource({kind:taskKind},x))
    .filter(x=>apiDoctorResourceEligibleForCapability({employeeId:x.employee_id,healthState:x.health_state,capability}));
  if(employeeAllowlist.size)candidates=candidates.filter(x=>employeeAllowlist.has(String(x.employee_id||'').toUpperCase()));
  if(preferredEmployeeId)candidates=candidates.filter(x=>String(x.employee_id||'').toUpperCase()===preferredEmployeeId);
  let functionalEvidence=initialFunctionalEvidence;
  const projectRows=()=>candidates.map(x=>({...withFunctionalRoutingEvidence(x,functionalEvidence),taskStats:{[taskKind]:stats.get(x.resource_id)||{}}}));
  let rows=projectRows();
  let decision=rankCandidates(rows,{profile,capability,taskKind,reviewerResourceId:options.reviewerResourceId||null,reviewerResourceIds:options.reviewerResourceIds||[],requireFunctionalEvidence:true});
  if(!decision.chosen&&!options.localInferenceSlotHeld){
    const reprobe=functionalReprobeCandidates(rows,{nowMs:Date.now(),maxProbes:FUNCTIONAL_REPROBE_MAX,routingOptions:{profile,capability,taskKind,reviewerResourceId:options.reviewerResourceId||null,reviewerResourceIds:options.reviewerResourceIds||[]}});
    if(reprobe.length){
      const outcomes=[];
      for(const item of reprobe){
        try{const result=await probeResource(item.resourceId);outcomes.push({...item,ok:Boolean(result?.ok)});}
        catch(error){outcomes.push({...item,ok:false,kind:String(error?.kind||'outage')});}
      }
      functionalEvidence=await routingFunctionalEvidence(pool,candidates.map(x=>x.resource_id));
      rows=projectRows();
      decision=rankCandidates(rows,{profile,capability,taskKind,reviewerResourceId:options.reviewerResourceId||null,reviewerResourceIds:options.reviewerResourceIds||[],requireFunctionalEvidence:true});
      await event('ROUTING_FUNCTIONAL_REPROBE',{jobId,taskKind,profile,capability,maxProbes:FUNCTIONAL_REPROBE_MAX,outcomes,recoveredResourceId:decision.chosen?.resourceId||null});
    }
  }
  if(!decision.chosen)return null;
  const rankedClaimCandidates=[decision.chosen,...(Array.isArray(decision.candidates)?decision.candidates:[])]
    .filter(item=>item?.resourceId&&item?.eligible!==false)
    .filter((item,index,all)=>all.findIndex(x=>x.resourceId===item.resourceId)===index)
    .slice(0,20);
  const client=await pool.connect();
  try{
    await client.query('begin');
    const transactionExcludedResourceIds=new Set();
    const transactionExcludedProviders=new Set(excludedProviders);
    if(stabilityIdentity?.batch===1){
      await client.query("select id from tigeriq_objectives where id=$1 for update",[stabilityIdentity.objectiveId]);
      const peerExclusions=await stabilityV2PeerExclusions(jobId,client);
      for(const resourceId of peerExclusions.resourceIds)transactionExcludedResourceIds.add(resourceId);
      for(const provider of peerExclusions.providers)transactionExcludedProviders.add(provider);
    }
    let r=null,selectedCandidate=null;
    for(const candidate of rankedClaimCandidates){
      if(transactionExcludedResourceIds.has(String(candidate.resourceId||'')))continue;
      if(transactionExcludedProviders.has(String(candidate.provider||'').trim().toLowerCase()))continue;
      const locked=await client.query(`select * from tigeriq_ai_resources where resource_id=$1 and enabled=true and credential_state in ('LOCAL','READY') and health_state in ('READY','ONLINE') and current_job_id is null and (cooldown_until is null or cooldown_until<=now()) for update skip locked`,[candidate.resourceId]);
      const row=locked.rows[0];
      if(!row)continue;
      const freshEvidence=(await routingFunctionalEvidence(client,[row.resource_id])).get(row.resource_id)||emptyFunctionalRoutingEvidence();
      const freshResource=withFunctionalRoutingEvidence(row,new Map([[row.resource_id,freshEvidence]]));
      if(!apiDoctorResourceEligibleForCapability({employeeId:row.employee_id,healthState:row.health_state,capability})||!functionalRoutingReadiness(freshResource,{requireEvidence:true}).ready)continue;
      r=row;selectedCandidate=candidate;break;
    }
    if(!r){await client.query('commit');return null;}
    await client.query("update tigeriq_ai_resources set current_job_id=$2,work_state='BUSY',updated_at=now() where resource_id=$1",[r.resource_id,jobId]);
    if(stabilityIdentity?.batch===1)await client.query("update tigeriq_jobs set employee_id=$2,resource_id=$3,provider=$4 where id=$1",[jobId,r.employee_id,r.resource_id,r.provider]);
    await client.query('commit');
    const evidence={profile,taskKind,capability,preferredEmployeeId:preferredEmployeeId||null,employeeAllowlist:[...employeeAllowlist],excludedProviders:[...transactionExcludedProviders],candidates:decision.candidates,chosen:selectedCandidate||decision.chosen};
    await pool.query("update tigeriq_jobs set routing_profile=$2,routing_decision=$3 where id=$1",[jobId,profile,JSON.stringify(evidence)]).catch(()=>{});
    if(selectedCandidate?.resourceId!==decision.chosen.resourceId)await event('ROUTING_CLAIM_FALLBACK',{jobId,taskKind,profile,fromResourceId:decision.chosen.resourceId,toResourceId:r.resource_id,employeeId:r.employee_id,resourceId:r.resource_id,provider:r.provider});
    await event('ROUTING_DECISION',{jobId,employeeId:r.employee_id,resourceId:r.resource_id,provider:r.provider,taskKind,profile,decision:evidence});
    return {...r,routingProfile:profile,routingDecision:evidence};
  }catch(e){await client.query('rollback');throw e;}finally{client.release();}
}

function validateRoutedOutput(text,{jobId='',prompt=''}={}){
  const contract=stabilityV2OutputContract({jobId,prompt,text});
  if(contract.handled&&!contract.ok){
    const error=new Error(contract.code||'STABILITY_V2_OUTPUT_CONTRACT_MISMATCH');
    error.kind='invalid_response';
    error.code=contract.code||'STABILITY_V2_OUTPUT_CONTRACT_MISMATCH';
    error.detail={marker:contract.marker||null,jobId:String(jobId||'')};
    throw error;
  }
  return text;
}

async function stabilityV2PeerExclusions(jobId,store=pool){
  const identity=stabilityV2BatchIdentityFromJobId(jobId);
  if(!identity||identity.batch!==1)return {resourceIds:[],providers:[]};
  const q=await store.query("select id,resource_id,provider from tigeriq_jobs where objective_id=$1 and id<>$2 and resource_id is not null",[identity.objectiveId,jobId]);
  const peers=(q.rows||[]).filter(row=>{
    const peer=stabilityV2BatchIdentityFromJobId(row.id);
    return peer&&peer.round===identity.round&&peer.batch===identity.batch;
  });
  return {
    resourceIds:[...new Set(peers.map(row=>String(row.resource_id||'').trim()).filter(Boolean))],
    providers:[...new Set(peers.map(row=>String(row.provider||'').trim().toLowerCase()).filter(Boolean))],
  };
}
async function invokeRouted(prompt,capability,jobId,maxAttempts=3,options={}){
  if(capability==='coding'){const e=new Error('LOCAL_CODING_DISABLED_GITHUB_ONLY');e.kind='configuration';throw e;}const taskKind=String(options.taskKind||'general'),profile=deriveRoutingProfile({requested:options.profile,taskKind,capability});const failures=[],excluded=[...new Set((Array.isArray(options.excludedResourceIds)?options.excludedResourceIds:[]).map(x=>String(x||'').trim()).filter(Boolean))],requestedExcludedProviders=[...new Set((Array.isArray(options.excludeProviders)?options.excludeProviders:Array.isArray(options.excludedProviders)?options.excludedProviders:[]).map(x=>String(x||'').trim().toLowerCase()).filter(Boolean))];for(let i=0;i<maxAttempts;i++){const peerExclusions=await stabilityV2PeerExclusions(jobId);for(const resourceId of peerExclusions.resourceIds)if(!excluded.includes(resourceId))excluded.push(resourceId);const attemptedProviders=[...new Set(failures.map(f=>String(f?.provider||'').trim().toLowerCase()).filter(Boolean))];const excludedProviders=[...new Set([...requestedExcludedProviders,...peerExclusions.providers,...attemptedProviders])];const row=await claimResource(capability,jobId,excluded,{...options,profile,taskKind,excludedProviders});if(!row)break;excluded.push(row.resource_id);const r=resources.find(x=>x.resourceId===row.resource_id);if(!r)continue;await pool.query("update tigeriq_jobs set employee_id=$2,resource_id=$3,provider=$4,routing_profile=$5,routing_decision=$6,attempts=attempts+1,lease_until=now()+interval '5 minutes' where id=$1",[jobId,r.id,r.resourceId,r.provider,profile,JSON.stringify(row.routingDecision)]);const started=Date.now();try{const text=validateRoutedOutput(await invokeProvider(r,prompt,{profile,compiledPacket:options.compiledPacket||null,taskKind}),{jobId,prompt});if(typeof options.validateText==='function')options.validateText(text);const latency=Date.now()-started;await markResourceSuccess(r,jobId,latency,'RESOURCE_SUCCESS',true,{taskKind,profile});return{text,resource:r,latencyMs:latency,failures,routingProfile:profile,routingDecision:row.routingDecision};}catch(error){if(localInferenceBusy(error)){await releaseLocalInferenceContention(r,jobId,taskKind);const busy=new Error('PC01_LOCAL_INFERENCE_BUSY');busy.code='PC01_LOCAL_INFERENCE_BUSY';busy.failures=[];throw busy;}let finalError=error,policy=failurePolicy(error?.kind||'outage');const diagnosis=diagnoseRoutingFailure(policy.kind);await event('ROUTING_DIAGNOSIS',{jobId,employeeId:r.id,resourceId:r.resourceId,taskKind,profile,...diagnosis});if(diagnosis.retrySameResource){await event('ROUTING_RETRY',{jobId,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind,profile,kind:policy.kind});try{const retryStarted=Date.now(),text=validateRoutedOutput(await invokeProvider(r,prompt,{profile,compiledPacket:options.compiledPacket||null,taskKind}),{jobId,prompt});if(typeof options.validateText==='function')options.validateText(text);const latency=Date.now()-retryStarted;await markResourceSuccess(r,jobId,latency,'RESOURCE_SUCCESS',true,{taskKind,profile});return{text,resource:r,latencyMs:latency,failures,routingProfile:profile,routingDecision:row.routingDecision};}catch(retryError){finalError=retryError;policy=failurePolicy(retryError?.kind||policy.kind);}}const kind=finalError?.kind||'outage';failures.push({employeeId:r.id,resourceId:r.resourceId,provider:r.provider,kind,message:String(finalError?.code||finalError?.message||finalError)});await markResourceFailure(r,jobId,finalError,'RESOURCE_FAILURE',true,{taskKind,profile});if(policy.failover)await event('ROUTING_FAILOVER',{jobId,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind,profile,kind});if(policy.stop)break;}}const e=new Error('NO_AI_RESOURCE_AVAILABLE');e.failures=failures;throw e;
}
function buildNv09CanaryPrompt(inputPrompt='',marker='NV09_CORE_CANARY_OK'){
  const diagnostic=String(inputPrompt||'').trim().slice(0,700);
  const context=diagnostic
    ? `Diagnostic context only; do not answer this text directly:\n---\n${diagnostic}\n---\n`
    : 'Diagnostic context: basic NV09 response-path health check.\n';
  return `${context}CANARY OUTPUT CONTRACT: return exactly ${marker} and nothing else.`;
}
// Explicit bounded diagnostic through the existing NV09 authority and lease.
// Do not register a PolyStrata result as success for the separate Ollama model.
async function runLockedNv09PolystrataCanary(){
  const r=nv09Resource,id='NV09-POLYSTRATA-CANARY-'+randomUUID();
  const lease=await acquireSharedResourceLease(pool,{
    employeeId:r.id,resourceId:r.resourceId,workId:id,role:'canary',lane:'core_canary',
    ttlMs:5*60*1000,metadata:{provider:'polystrata',model:NV09_POLYSTRATA_MODEL}
  });
  if(!lease)return {ok:false,jobId:id,error:'NV09_RESOURCE_BUSY'};
  const started=Date.now();
  let receipt;
  try{
    receipt=await withPc01LocalInferenceSlot(pool,()=>runNv09PolystrataEditCanary({
      apiKey:process.env.TIGERIQ_POLYSTRATA_API_KEY||''
    }),{waitMs:3000});
  }catch(error){
    receipt={ok:false,model:NV09_POLYSTRATA_MODEL,error:String(error?.code||'POLYSTRATA_CANARY_FAILED').slice(0,100)};
  }finally{
    const released=await releaseSharedResourceLease(pool,{resourceId:lease.resource_id,leaseToken:lease.lease_token});
    if(!released)receipt={ok:false,model:NV09_POLYSTRATA_MODEL,error:'NV09_CANARY_LEASE_RELEASE_UNVERIFIED'};
  }
  const result={...receipt,jobId:id,employeeId:r.id,contract:'polystrata_edit',elapsedMs:Date.now()-started};
  await event(result.ok?'NV09_POLYSTRATA_CANARY_PASS':'NV09_POLYSTRATA_CANARY_FAIL',result);
  return result;
}
async function runNv09Canary(inputPrompt='',requestedContract='marker',options={}){
  if(String(requestedContract||'').toLowerCase()==='polystrata_edit')return runLockedNv09PolystrataCanary();
  const r=nv09Resource;
  // One Owner-authorized, durable, zero-cost PC01 diagnostic; never duplicate an objective.
  const once4595=options?.oneShot4595===true;
  const id=once4595?'NV09-CANARY-4595-ONCE-20261012':`NV09-CANARY-${randomUUID()}`;
  const marker='NV09_CORE_CANARY_OK';
  const contract=String(requestedContract||'marker').toLowerCase()==='json'?'json':'marker';
  const prompt=contract==='json'
    ? 'NV09 JSON CANARY: Reply with exactly one compact JSON object, no Markdown or explanation: {"canary":"NV09_CORE_CANARY_OK","ok":true}'
    : buildNv09CanaryPrompt(inputPrompt,marker);
  const availability=await nv09ModelAvailability();
  if(!availability.ok)return {ok:false,employeeId:r.id,resourceId:r.resourceId,model:r.model,error:availability.reason,availability};
  // Cap the inference below the shared lease TTL. An oversized NV09_TIMEOUT_MS
  // must never allow a second writer to enter while this canary is still running.
  const canaryTimeoutMs=Math.min(NV09_TIMEOUT_MS,4*60*1000);
  // The Core probe, Coding Lane and this canary must share the same atomic lease.
  // Keep the resource occupied until the lease is released, including errors.
  const sharedLease=await acquireSharedResourceLease(pool,{
    employeeId:r.id,resourceId:r.resourceId,workId:id,role:'canary',lane:'core_canary',
    ttlMs:Math.max(5*60*1000,Math.min(15*60*1000,canaryTimeoutMs+60000)),
    metadata:{provider:r.provider,model:r.model},
  });
  if(!sharedLease)return {ok:false,employeeId:r.id,resourceId:r.resourceId,model:r.model,error:'NV09_RESOURCE_BUSY'};
  try{
  const created=await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,employee_id,resource_id,provider,routing_profile,routing_decision,started_at,attempts,max_attempts) values($1,null,$2,$3,'coding_local','nv09_canary','running',$4,$5,'ollama','NV09_ON_DEMAND',$6,now(),1,1) on conflict(id) do nothing returning id",[id,'NV09 Core coding-safe live canary',prompt,r.id,r.resourceId,JSON.stringify({authority:'CORE',chosen:{employeeId:r.id,resourceId:r.resourceId,provider:r.provider,model:r.model},reason:'EXPLICIT_NV09_CANARY'})]);
    if(!created.rowCount)return {ok:false,alreadyRecorded:true,jobId:id,error:'NV09_CANARY_ALREADY_RECORDED'};
    await event('ROUTING_DECISION',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'coding_canary',profile:'NV09_ON_DEMAND',decision:{chosen:{employeeId:r.id,resourceId:r.resourceId,model:r.model},explicit:true}});
    const started=Date.now();
    try{
      // JSON acceptance must exercise the Coding Lane's actual local OpenAI-compatible
      // chat/completions transport, not the unrelated native /api/generate path.
      const inference=await withPc01LocalInferenceSlot(pool,async()=>contract==='json'
        ? {text:String((await fetchJson(`${NV09_ENDPOINT}/v1/chat/completions`,{
          method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify({model:NV09_MODEL,messages:[{role:'user',content:prompt}],temperature:0,max_tokens:256,stream:false}),
        },canaryTimeoutMs))?.choices?.[0]?.message?.content||'').trim()}
        : await runBoundedInferenceNv09(prompt,{timeoutMs:canaryTimeoutMs,numCtx:1024,numPredict:96,keepAlive:'10m'}),{waitMs:canaryTimeoutMs});
      const latency=Date.now()-started;
      if(contract==='json'){
        let json;
        try{json=JSON.parse(String(inference.text||'').trim());}catch{const e=new Error('NV09_CANARY_JSON_NOT_PARSEABLE');e.kind='invalid_response';throw e;}
        if(!json||Array.isArray(json)||typeof json!=='object'||json.canary!==marker||json.ok!==true){
          const e=new Error('NV09_CANARY_JSON_CONTRACT_MISMATCH');e.kind='invalid_response';throw e;
        }
      }else if(!String(inference.text||'').includes(marker)){
        const e=new Error('NV09_CANARY_MARKER_MISSING');e.kind='invalid_response';throw e;
      }
      await markResourceSuccess(r,id,latency,'RESOURCE_SUCCESS',false,{taskKind:'coding_canary',profile:'NV09_ON_DEMAND'});
      const result={ok:true,contract,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,model:r.model,digest:availability.digest||null,size:availability.size||null,latencyMs:latency,text:String(inference.text).slice(0,300),evalCount:inference.evalCount,loadDurationNs:inference.loadDurationNs,evalDurationNs:inference.evalDurationNs};
      await pool.query("update tigeriq_jobs set status='done',result=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify(result)]);
      await event('NV09_CANARY_PASS',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'coding_canary',latencyMs:latency,model:r.model,digest:availability.digest||null});
      return {jobId:id,...result};
    }catch(error){
      const latency=Date.now()-started;
      await markResourceFailure(r,id,error,'RESOURCE_FAILURE',false,{taskKind:'coding_canary',profile:'NV09_ON_DEMAND'});
      const failure={message:String(error?.message||error).slice(0,700),kind:String(error?.kind||'outage'),latencyMs:latency};
      await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify(failure)]);
      await event('NV09_CANARY_FAIL',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'coding_canary',latencyMs:latency,model:r.model,message:failure.message,kind:failure.kind});
      return {ok:false,contract,jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,model:r.model,digest:availability.digest||null,latencyMs:latency,error:failure.message,kind:failure.kind};
    }
  }finally{
    await releaseSharedResourceLease(pool,{resourceId:r.resourceId,leaseToken:sharedLease.lease_token});
  }
}
// Owner scoped precondition to #4595: one real JSON transport receipt without PC01 shell.
let owner4595CanaryRunning=false;
let owner4595CanaryFinished=false;
async function owner4595CanaryOnce(){
  // No paid provider and no action outside this explicitly verified PC01 runtime.
  if(HOST!=='100.97.23.87'||PORT!==8795||process.platform!=='win32'||owner4595CanaryRunning||owner4595CanaryFinished)return;
  owner4595CanaryRunning=true;
  const jobId='NV09-CANARY-4595-ONCE-20261012';
  try{
    const prior=await pool.query('select status from tigeriq_jobs where id=$1',[jobId]);
    if(prior.rowCount){owner4595CanaryFinished=true;return;}
    const result=await runNv09Canary('','json',{oneShot4595:true});
    if(result.error==='NV09_RESOURCE_BUSY')return; // Retry admission only, never the inference.
    if(result.jobId===jobId||result.alreadyRecorded)owner4595CanaryFinished=true;
    await event('NV09_4595_ONESHOT_CANARY_RECEIPT',{
      jobId,ok:result.ok===true,contract:'json',
      kind:result.kind||null,error:String(result.error||'').slice(0,120),
      latencyMs:result.latencyMs||null,alreadyRecorded:Boolean(result.alreadyRecorded),
    });
  }catch(error){
    console.error(JSON.stringify({event:'NV09_4595_ONESHOT_ADMISSION_ERROR',kind:String(error?.kind||'outage'),message:String(error?.message||error).slice(0,160)}));
  }finally{owner4595CanaryRunning=false;}
}
async function probeResource(resourceOrEmployeeId){
  const r=resources.find(x=>x.resourceId===resourceOrEmployeeId||x.id===resourceOrEmployeeId);
  if(!r)throw new Error('RESOURCE_NOT_FOUND');
  if(isOwnerStoppedEmployee(r.id))throw Object.assign(new Error('EMPLOYEE_OWNER_STOPPED:NV10'),{kind:'configuration',code:'EMPLOYEE_OWNER_STOPPED'});
  if(!reqReady(r)&&!['ollama','openclaw'].includes(r.provider))throw new Error('RESOURCE_CREDENTIAL_NOT_READY');
  const probeWorkId=`CORE-PROBE:${r.resourceId}:${randomUUID()}`;
  const sharedLease=await acquireSharedResourceLease(pool,{
    employeeId:r.id,
    resourceId:r.resourceId,
    workId:probeWorkId,
    role:'probe',
    lane:'core_probe',
    metadata:{provider:r.provider,model:r.model},
  });
  if(!sharedLease)throw Object.assign(new Error('RESOURCE_BUSY'),{kind:'busy'});
  const started=Date.now();
  try{
    if(r.provider==='openclaw'){
      if(!openClawResourceActivated())throw Object.assign(new Error('OPENCLAW_RESOURCE_NOT_ACTIVATED'),{kind:'configuration'});
      const gateway=await probeOpenClawGateway();
      if(!gateway.ok)throw Object.assign(new Error('OPENCLAW_GATEWAY_UNAVAILABLE'),{kind:'outage'});
      const latency=Date.now()-started;
      await markResourceSuccess(r,null,latency,'RESOURCE_PROBE_OK',false,{taskKind:'probe',profile:'PC_OPERATOR'});
      return{ok:true,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,latencyMs:latency};
    }
    const marker='TIGERIQ_RESOURCE_PROBE_'+r.id;
    const isCoreManager=r.id===CORE_MANAGER_EMPLOYEE_ID;
    const text=isCoreManager
      ? await invokeLocalManager('You are TigerIQ AI Manager. Return ONLY valid JSON with status blocked, summary '+marker+', jobs empty array. This is a read-only health probe, not a real task.',r.model)
      : await invokeProvider(r,'Return exactly '+marker);
    if(isCoreManager){
      const receipt=parseManagerJson(text);
      if(receipt.status!=='blocked'||receipt.jobs.length||!receipt.summary.includes(marker))
        throw Object.assign(new Error('CORE_MANAGER_PROBE_SCHEMA_INVALID'),{kind:'invalid_response'});
    }else if(!String(text).includes(marker)){
      throw Object.assign(new Error('PROBE_UNEXPECTED_RESPONSE'),{kind:'invalid_response'});
    }
    const latency=Date.now()-started;
    await markResourceSuccess(r,null,latency,'RESOURCE_PROBE_OK',false,{taskKind:'probe',profile:'FAST'});
    return{ok:true,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,latencyMs:latency};
  }catch(error){
    const result=await markResourceFailure(r,null,error,'RESOURCE_PROBE_FAIL',false,{taskKind:'probe',profile:'FAST'});
    const e=new Error('RESOURCE_PROBE_FAILED');e.kind=result.kind;throw e;
  }finally{
    const released=await releaseSharedResourceLease(pool,{resourceId:sharedLease.resource_id,leaseToken:sharedLease.lease_token});
    if(!released)await event('SHARED_RESOURCE_LEASE_RELEASE_MISSED',{employeeId:r.id,resourceId:r.resourceId,workId:probeWorkId,role:'probe',lane:'core_probe'});
  }
}
async function probeReadyResources(){const rows=(await pool.query("select resource_id,employee_id,provider,runtime_binding,credential_state,health_state,current_job_id,last_seen_at,cooldown_until from tigeriq_ai_resources where enabled=true and credential_state in ('LOCAL','READY') and current_job_id is null order by rank")).rows;const functionalEvidence=await routingFunctionalEvidence();const now=Date.now();for(const row of rows){if(isOwnerStoppedEmployee(row.employee_id)||periodicLocalProbeMode(row)==='metadata_only')continue;const cooldownMs=row.cooldown_until?Date.parse(String(row.cooldown_until)):NaN;if(Number.isFinite(cooldownMs)&&cooldownMs>now)continue;const neverSeen=!row.last_seen_at,staleOnline=row.health_state==='ONLINE'&&row.last_seen_at&&(now-new Date(row.last_seen_at).getTime())>=FUNCTIONAL_SUCCESS_TTL_MS;const readiness=functionalRoutingReadiness(withFunctionalRoutingEvidence(row,functionalEvidence),{nowMs:now,requireEvidence:true});const functionalProbeDue=['READY','ONLINE'].includes(String(row.health_state||'').toUpperCase())&&!readiness.ready&&String(readiness.reason||'').startsWith('functional_');if(!neverSeen&&!staleOnline&&!functionalProbeDue)continue;try{await probeResource(row.resource_id);}catch{}}}
async function apiDoctorRecentResourceEvents(resourceId){
  return (await pool.query(`select seq,ts,type,task_kind,data from tigeriq_events where resource_id=$1 and type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK','RESOURCE_FAILURE','RESOURCE_PROBE_FAIL') and ts>=now()-interval '12 hours' order by seq desc limit 30`,[resourceId])).rows;
}
function consecutiveWorkFailureEvidence(events=[]){
  const work=(Array.isArray(events)?events:[]).filter(x=>String(x.task_kind||'')!=='probe'&&(x.type==='RESOURCE_SUCCESS'||x.type==='RESOURCE_FAILURE'));
  const failures=[];
  for(const row of work){
    if(row.type==='RESOURCE_SUCCESS')break;
    if(row.type==='RESOURCE_FAILURE')failures.push(row);
  }
  return failures;
}
async function apiDoctorEventBySignature(type,signature){
  return (await pool.query("select ts,data from tigeriq_events where type=$1 and data->>'signature'=$2 order by seq desc limit 1",[type,signature])).rows[0]||null;
}
async function apiDoctorLatestResourceHandoff(resourceId){
  return (await pool.query("select ts,data from tigeriq_events where type='API_DOCTOR_REPAIR_HANDOFF' and resource_id=$1 order by seq desc limit 1",[resourceId])).rows[0]||null;
}
async function apiDoctorLatestUnresolvedResourceHandoff(resourceId){
  const handoff=await apiDoctorLatestResourceHandoff(resourceId);
  if(!handoff)return null;
  const signature=String(handoff.data?.signature||'');
  const recovered=(await pool.query("select 1 from tigeriq_events where type='API_DOCTOR_RECOVERED' and resource_id=$1 and ts>$2 and ($3='' or data->>'signature'=$3) and data->>'evidence' in ('live_work_success_after_repair_deploy','live_normal_work_after_handoff') order by seq desc limit 1",[resourceId,handoff.ts,signature])).rows[0];
  return recovered?null:handoff;
}
async function apiDoctorLatestUnresolvedSignatureHandoff(resourceId,signature){
  if(!signature)return null;
  const handoff=(await pool.query("select ts,data from tigeriq_events where type='API_DOCTOR_REPAIR_HANDOFF' and resource_id=$1 and data->>'signature'=$2 order by seq desc limit 1",[resourceId,signature])).rows[0]||null;
  if(!handoff)return null;
  const recovered=(await pool.query("select 1 from tigeriq_events where type='API_DOCTOR_RECOVERED' and resource_id=$1 and ts>$2 and data->>'signature'=$3 and data->>'evidence' in ('live_work_success_after_repair_deploy','live_normal_work_after_handoff') order by seq desc limit 1",[resourceId,handoff.ts,signature])).rows[0];
  return recovered?null:handoff;
}
async function apiDoctorPostRepairValidationEvidence(resourceId,handoffAt){
  const row=(await pool.query(
    "select count(*)::int as count,min(ts) as first_at,max(ts) as last_at from tigeriq_events where type='API_DOCTOR_POST_REPAIR_VALIDATION' and resource_id=$1 and ts>$2 and data->>'policyVersion'=$3",
    [resourceId,handoffAt,API_DOCTOR_VALIDATION_POLICY_VERSION]
  )).rows[0]||{};
  const toIso=value=>{const ms=Date.parse(String(value||''));return Number.isFinite(ms)?new Date(ms).toISOString():null};
  return {count:Number(row?.count||0),firstAt:toIso(row?.first_at),lastAt:toIso(row?.last_at)};
}
async function apiDoctorPostRepairValidationAttempts(resourceId,handoffAt){
  return (await apiDoctorPostRepairValidationEvidence(resourceId,handoffAt)).count;
}
async function runApiDoctorPostRepairValidation(resource,existingHandoff){
  const r=resources.find(x=>x.resourceId===resource.resource_id);
  if(!r)return {ok:false,reason:'resource_definition_missing'};
  if(isOwnerStoppedEmployee(r.id))return {ok:false,reason:'owner_stopped'};
  const signature=String(existingHandoff?.data?.signature||'');
  const id=`API-VAL-${randomUUID()}`;
  const prompt='Provide one short useful sentence confirming this provider can complete a normal TigerIQ Core reasoning request.';
  await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,employee_id,resource_id,provider,routing_profile,started_at,attempts,max_attempts) values($1,null,$2,$3,'general','api_doctor_validation','running',$4,$5,$6,'VALIDATION',now(),1,1)",[id,`${r.id} post-repair live validation`,prompt,r.id,r.resourceId,r.provider]);
  const started=Date.now();
  try{
    const text=await invokeProvider(r,prompt);
    if(!String(text||'').trim()){const e=new Error('API_DOCTOR_VALIDATION_EMPTY_RESPONSE');e.kind='invalid_response';throw e;}
    const latency=Date.now()-started;
    await markResourceSuccess(r,id,latency,'RESOURCE_SUCCESS',true,{taskKind:'api_doctor_validation',profile:'VALIDATION'});
    await pool.query("update tigeriq_jobs set status='done',result=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify({text:String(text).slice(0,300),latencyMs:latency,validation:true})]);
    await event('API_DOCTOR_POST_REPAIR_VALIDATION',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'api_doctor_validation',signature,policyVersion:API_DOCTOR_VALIDATION_POLICY_VERSION,ok:true,latencyMs:latency});
    return {ok:true,jobId:id,latencyMs:latency};
  }catch(error){
    await markResourceFailure(r,id,error,'RESOURCE_FAILURE',true,{taskKind:'api_doctor_validation',profile:'VALIDATION'});
    await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify({message:String(error?.message||error).slice(0,300)})]);
    await event('API_DOCTOR_POST_REPAIR_VALIDATION',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'api_doctor_validation',signature,policyVersion:API_DOCTOR_VALIDATION_POLICY_VERSION,ok:false,message:String(error?.message||error).slice(0,200)});
    return {ok:false,jobId:id,reason:String(error?.kind||error?.message||error).slice(0,120)};
  }
}
function apiDoctorGithubHeaders(){
  if(!GITHUB_TOKEN)throw Object.assign(new Error('GITHUB_TOKEN_MISSING'),{kind:'credential'});
  return {Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'User-Agent':'TigerIQ-Core-API-Doctor'};
}
function apiDoctorSha(value){
  const sha=String(value||'').trim().toLowerCase();
  return /^[0-9a-f]{40}$/.test(sha)?sha:'';
}
function apiDoctorAllowedRepairPaths(issueBody=''){
  const line=String(issueBody||'').split(/\r?\n/).find(x=>x.trim().startsWith('ALLOW_PATH_PREFIX='))||'';
  return line.slice(line.indexOf('=')+1).split(',').map(x=>x.trim()).filter(Boolean);
}
async function apiDoctorOwnerProxyRepairPrEvidence({issueNumber,issue,base,headers}){
  const body=String(issue?.body||'');
  if(!/^OWNER_PROXY=\S+/m.test(body)||!/^NO_DIRECT_MAIN=true$/m.test(body))return null;
  const allowed=apiDoctorAllowedRepairPaths(body);
  if(!allowed.length)return null;
  let scopedMergedPrFound=false;
  const timeline=await fetchJson(`${base}/issues/${issueNumber}/timeline?per_page=100`,{headers:{...headers,Accept:'application/vnd.github+json'}},10000);
  const candidates=(Array.isArray(timeline)?timeline:[])
    .filter(e=>e?.event==='cross-referenced'&&e?.source?.issue?.pull_request?.merged_at)
    .sort((a,b)=>Date.parse(String(b?.created_at||''))-Date.parse(String(a?.created_at||'')));
  for(const eventRow of candidates){
    const prNumber=Number(eventRow?.source?.issue?.number||0);
    if(!Number.isInteger(prNumber)||prNumber<=0)continue;
    const pr=await fetchJson(`${base}/pulls/${prNumber}`,{headers},10000);
    if(!(pr?.merged===true||pr?.merged_at)||String(pr?.base?.ref||'')!=='main')continue;
    const headSha=apiDoctorSha(pr?.head?.sha);
    if(!headSha)continue;
    const files=await fetchJson(`${base}/pulls/${prNumber}/files?per_page=100`,{headers},10000);
    if(!Array.isArray(files)||!files.length||files.length>=100)continue;
    const scopeOk=files.every(file=>allowed.some(prefix=>String(file?.filename||'')===prefix||(prefix.endsWith('/')&&String(file?.filename||'').startsWith(prefix))));
    if(!scopeOk)continue;
    scopedMergedPrFound=true;
    const comments=await fetchJson(`${base}/issues/${prNumber}/comments?per_page=100`,{headers},10000);
    let reviewOk=(Array.isArray(comments)?comments:[]).some(comment=>{
      const reviewBody=String(comment?.body||'');
      return reviewBody.includes('[TIGERIQ_INDEPENDENT_REVIEW_V1]')&&/REVIEW=(?:PASS|ĐẠT)/.test(reviewBody)&&reviewBody.includes(`TARGET_HEAD=${headSha}`);
    });
    if(!reviewOk){
      const ownerProxy=(body.match(/^OWNER_PROXY=(\S+)$/m)||[])[1]||'';
      const reviewIssues=(Array.isArray(timeline)?timeline:[]).filter(row=>{
        const source=row?.source?.issue;
        const reviewBody=String(source?.body||'');
        return row?.event==='cross-referenced'&&!source?.pull_request
          &&reviewBody.includes(`TARGET_PR=#${prNumber}`)
          &&reviewBody.includes(`TARGET_HEAD=${headSha}`)
          &&/^REVIEW_ONLY=true$/m.test(reviewBody)
          &&/^REVIEW_INDEPENDENT=true$/m.test(reviewBody);
      });
      for(const reviewRef of reviewIssues){
        const reviewIssueNumber=Number(reviewRef?.source?.issue?.number||0);
        if(!Number.isInteger(reviewIssueNumber)||reviewIssueNumber<=0)continue;
        const reviewComments=await fetchJson(`${base}/issues/${reviewIssueNumber}/comments?per_page=100`,{headers},10000);
        reviewOk=(Array.isArray(reviewComments)?reviewComments:[]).some(comment=>{
          const reviewBody=String(comment?.body||'');
          const worker=(reviewBody.match(/^WORKER=(\S+)$/m)||[])[1]||'';
          return reviewBody.includes('TIGERIQ_CORE_UI_TERMINAL_V1')
            &&reviewBody.includes('[TIGERIQ_INDEPENDENT_REVIEW_V1]')
            &&/REVIEW=(?:PASS|ĐẠT)/.test(reviewBody)
            &&reviewBody.includes(`TARGET_HEAD=${headSha}`)
            &&worker&&worker!==ownerProxy;
        });
        if(reviewOk)break;
      }
    }
    if(!reviewOk)continue;
    return {repairPrNumber:prNumber,codingObjectiveId:'OWNER_PROXY_GITHUB_PR',evidenceSource:'owner_proxy_cross_reference'};
  }
  const issueComments=await fetchJson(`${base}/issues/${issueNumber}/comments?per_page=100`,{headers},10000);
  const durableTexts=[body,...(Array.isArray(issueComments)?issueComments.map(comment=>String(comment?.body||'')):[])];
  const durablePrNumbers=[];
  const durableReviewIssueNumbers=[];
  const durableReuseIssueNumbers=[];
  for(const evidenceText of durableTexts){
    for(const match of evidenceText.matchAll(/^(?:SOURCE_FIX_PR|PR)=#?(\d+)\b/gm)){
      const value=Number(match[1]); if(Number.isInteger(value)&&value>0&&!durablePrNumbers.includes(value))durablePrNumbers.push(value);
    }
    for(const match of evidenceText.matchAll(/^(?:INDEPENDENT_REVIEW|SOURCE_FIX_REVIEW)=#?(\d+)\|(?:PASS|ĐẠT)\b/gm)){
      const value=Number(match[1]); if(Number.isInteger(value)&&value>0&&!durableReviewIssueNumbers.includes(value))durableReviewIssueNumbers.push(value);
    }
    for(const match of evidenceText.matchAll(/^SOURCE_FIX_REUSED=#?(\d+)\b/gm)){
      const value=Number(match[1]); if(Number.isInteger(value)&&value>0&&!durableReuseIssueNumbers.includes(value))durableReuseIssueNumbers.push(value);
    }
  }
  const durableAllowed=[...allowed];
  for(const reuseIssueNumber of durableReuseIssueNumbers){
    const reuseIssue=await fetchJson(`${base}/issues/${reuseIssueNumber}`,{headers},10000);
    if(String(reuseIssue?.state||'').toLowerCase()!=='closed'||String(reuseIssue?.state_reason||'').toLowerCase()!=='completed')continue;
    const reuseBody=String(reuseIssue?.body||'');
    if(!/^NO_DIRECT_MAIN=true$/m.test(reuseBody))continue;
    for(const prefix of apiDoctorAllowedRepairPaths(reuseBody))if(!durableAllowed.includes(prefix))durableAllowed.push(prefix);
  }
  for(const prNumber of durablePrNumbers){
    const pr=await fetchJson(`${base}/pulls/${prNumber}`,{headers},10000);
    if(!(pr?.merged===true||pr?.merged_at)||String(pr?.base?.ref||'')!=='main')continue;
    const headSha=apiDoctorSha(pr?.head?.sha);
    if(!headSha)continue;
    const files=await fetchJson(`${base}/pulls/${prNumber}/files?per_page=100`,{headers},10000);
    if(!Array.isArray(files)||!files.length||files.length>=100)continue;
    const scopeOk=files.every(file=>durableAllowed.some(prefix=>String(file?.filename||'')===prefix||(prefix.endsWith('/')&&String(file?.filename||'').startsWith(prefix))));
    if(!scopeOk)continue;
    scopedMergedPrFound=true;
    const prComments=await fetchJson(`${base}/issues/${prNumber}/comments?per_page=100`,{headers},10000);
    let reviewOk=(Array.isArray(prComments)?prComments:[]).some(comment=>{
      const reviewBody=String(comment?.body||'');
      return reviewBody.includes('[TIGERIQ_INDEPENDENT_REVIEW_V1]')&&/REVIEW=(?:PASS|ĐẠT)/.test(reviewBody)&&reviewBody.includes(`TARGET_HEAD=${headSha}`);
    });
    if(!reviewOk){
      for(const reviewIssueNumber of durableReviewIssueNumbers){
        const reviewIssue=await fetchJson(`${base}/issues/${reviewIssueNumber}`,{headers},10000);
        if(String(reviewIssue?.state||'').toLowerCase()!=='closed'||String(reviewIssue?.state_reason||'').toLowerCase()!=='completed')continue;
        const reviewBody=String(reviewIssue?.body||'');
        const targetsPr=reviewBody.includes(`TARGET_PR=#${prNumber}`)||reviewBody.includes(`TARGET_PR=${prNumber}`);
        const targetsHead=reviewBody.includes(`TARGET_HEAD=${headSha}`);
        const independentContract=/^REVIEW_INDEPENDENT=true$/m.test(reviewBody)||/^REVIEWER_DIFFERENT_RESOURCE=true$/m.test(reviewBody)||/^INDEPENDENT_EVALUATION=true$/m.test(reviewBody);
        if(!targetsPr||!targetsHead||!independentContract)continue;
        const reviewComments=await fetchJson(`${base}/issues/${reviewIssueNumber}/comments?per_page=100`,{headers},10000);
        reviewOk=(Array.isArray(reviewComments)?reviewComments:[]).some(comment=>{
          const terminal=String(comment?.body||'');
          const exactHead=terminal.includes(`TARGET_HEAD=${headSha}`)||terminal.includes(`"targetHead":"${headSha}"`);
          const passed=/REVIEW=(?:PASS|ĐẠT)/.test(terminal)||/"decision":"(?:PASS|ĐẠT)"/.test(terminal);
          return exactHead&&passed;
        });
        if(reviewOk)break;
      }
    }
    if(reviewOk)return {repairPrNumber:prNumber,codingObjectiveId:'DURABLE_ISSUE_EVIDENCE',evidenceSource:'issue_durable_terminal_evidence'};
  }
  const disposition=apiDoctorOwnerProxyReviewStatus({scopedMergedPrFound,reviewPassed:false});
  return disposition.reason==='repair_independent_review_pending'?{reason:disposition.reason}:null;
}
async function apiDoctorRepairLifecycleEvidence(existingHandoff){
  const issueNumber=Number(existingHandoff?.data?.repairIssueNumber||0);
  if(!Number.isInteger(issueNumber)||issueNumber<=0)return {ready:false,reason:'canonical_repair_work_order_missing'};
  const base=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}`;
  const headers=apiDoctorGithubHeaders();
  const issue=await fetchJson(`${base}/issues/${issueNumber}`,{headers},10000);
  const issueBody=String(issue?.body||'');
  // Open source-repair issues may be staged for *validation*, never recovery:
  // the issue fields only prompt read-only verification of the actual merged PR,
  // independent review and protected installed runtime evidence below.
  const openSourceCandidate=String(issue?.state||'').toLowerCase()==='open'
    &&/^DONE=false$/m.test(issueBody)
    &&/^R04_RELEASE_STATUS=COMMITTED$/m.test(issueBody)
    &&/^SOURCE_MERGE_MAIN_SHA=[a-f0-9]{40}$/m.test(issueBody)
    &&/^R04_INSTALLED_SHA=[a-f0-9]{40}$/m.test(issueBody);
  const issueGate=apiDoctorRepairWorkOrderGate({issueNumber,state:issue?.state,stateReason:issue?.state_reason});
  if(issueGate.action!=='validate_repair'&&!openSourceCandidate)return {ready:false,reason:issueGate.reason,issueNumber};

  const terminalNormalWorkRecovery=/^CURRENT_STATE=RECOVERED_BY_REAL_NORMAL_WORK$/m.test(issueBody)
    &&/^SOURCE_CHANGE_REQUIRED=false$/m.test(issueBody)
    &&/^RECOVERY_CONTRACT=SATISFIED_BY_LATER_NORMAL_CORE_WORK$/m.test(issueBody)
    &&/^RECOVERY_EVIDENCE=.+$/m.test(issueBody)
    &&/^DONE=true$/m.test(issueBody);
  if(terminalNormalWorkRecovery){
    const terminalAt=String(issue?.closed_at||'').trim();
    if(!Number.isFinite(Date.parse(terminalAt)))return {ready:false,reason:'repair_terminal_recovery_time_unverified',issueNumber};
    return {
      ready:true,reason:'repair_issue_terminal_normal_work_recovery',issueNumber,repairPrNumber:0,
      codingObjectiveId:'DURABLE_TERMINAL_NORMAL_WORK',repairEvidenceSource:'issue_terminal_normal_work',
      repairRevision:null,deployedRevision:null,deployedAt:null,issueClosedAt:terminalAt,successAfterAt:terminalAt,
    };
  }

  const resultEvent=(await pool.query(
    "select data from tigeriq_events where type='GITHUB_CODING_RESULT_REPORTED' and data->>'issueNumber'=$1 and data->>'status'='completed' order by seq desc limit 1",
    [String(issueNumber)]
  )).rows[0]||null;
  let codingObjectiveId=String(resultEvent?.data?.codingObjectiveId||'').trim();
  let repairPrNumber=0;
  let repairEvidenceSource='coding_lane';
  if(codingObjectiveId){
    const codingJob=(await pool.query(
      "select pr_number,head_sha,result,completed_at from tigeriq_coding_jobs where objective_id=$1 and status='completed' order by completed_at desc nulls last limit 1",
      [codingObjectiveId]
    )).rows[0]||null;
    repairPrNumber=Number(codingJob?.pr_number||0);
    if(!Number.isInteger(repairPrNumber)||repairPrNumber<=0)return {ready:false,reason:'repair_pr_missing',issueNumber,codingObjectiveId};
  }else{
    const fallback=await apiDoctorOwnerProxyRepairPrEvidence({issueNumber,issue,base,headers});
    if(!fallback?.repairPrNumber)return {ready:false,reason:fallback?.reason||'repair_coding_result_missing',issueNumber};
    repairPrNumber=fallback.repairPrNumber;
    codingObjectiveId=fallback.codingObjectiveId;
    repairEvidenceSource=fallback.evidenceSource;
  }

  const repairPr=await fetchJson(`${base}/pulls/${repairPrNumber}`,{headers},10000);
  if(!(repairPr?.merged===true||repairPr?.merged_at))return {ready:false,reason:'repair_pr_not_merged',issueNumber,repairPrNumber};
  if(String(repairPr?.base?.ref||'')!=='main')return {ready:false,reason:'repair_pr_not_main',issueNumber,repairPrNumber};
  const repairRevision=apiDoctorSha(repairPr?.merge_commit_sha);
  if(!repairRevision)return {ready:false,reason:'repair_merge_revision_missing',issueNumber,repairPrNumber};
  const declaredInstalledRevision=apiDoctorSha((issueBody.match(/^R04_INSTALLED_SHA=([a-f0-9]{40})$/m)||[])[1]);
  const verifiedOpenSourceRelease=openSourceCandidate
    &&apiDoctorSha((issueBody.match(/^SOURCE_MERGE_MAIN_SHA=([a-f0-9]{40})$/m)||[])[1])===repairRevision
    &&Boolean(declaredInstalledRevision)
    &&Number.isFinite(Date.parse(String(repairPr?.merged_at||'')));
  if(openSourceCandidate&&!verifiedOpenSourceRelease)
    return {ready:false,reason:'open_source_release_provenance_mismatch',issueNumber,repairPrNumber};
  if(verifiedOpenSourceRelease&&declaredInstalledRevision!==repairRevision){
    const declaredCompare=await fetchJson(`${base}/compare/${repairRevision}...${declaredInstalledRevision}`,{headers},10000);
    if(!['ahead','identical'].includes(String(declaredCompare?.status||'').toLowerCase()))
      return {ready:false,reason:'open_source_release_declared_runtime_missing_repair',issueNumber,repairPrNumber,repairRevision,declaredInstalledRevision};
  }

  const runtimeSourceState=readSelfAuditJsonState(CORE_RUNTIME_SOURCE_STATE);
  const updaterState=readSelfAuditJsonState(CORE_RUNTIME_UPDATER_STATE);
  const runtimeCurrentRevision=apiDoctorSha(runtimeSourceState?.currentSha);
  const deployedRevision=apiDoctorSha(updaterState?.installedSha);
  // core-runtime-updater.updatedAt advances on every NO_CHANGE cycle, so it is
  // not a stable deployment cutover timestamp. core-runtime-source.updatedAt
  // changes only when currentSha is applied and is the durable cutover evidence.
  const deployedAt=String(runtimeSourceState?.updatedAt||'').trim();
  const deploymentGate=apiDoctorRepairDeploymentGate({
    issueNumber,state:issue?.state,stateReason:issue?.state_reason,issueClosedAt:issue?.closed_at,
    verifiedSourceRelease:verifiedOpenSourceRelease,sourceMergedAt:verifiedOpenSourceRelease?repairPr.merged_at:null,
    runtimeCurrentSha:runtimeCurrentRevision,runtimeInstalledSha:deployedRevision,runtimeUpdatedAt:deployedAt,
    updaterResult:updaterState?.result||'',updaterCandidateSha:updaterState?.candidateSha||'',
  });
  if(deploymentGate.action!=='validate_repair'){
    return {ready:false,reason:deploymentGate.reason,issueNumber,repairPrNumber,repairRevision,deployedRevision:deployedRevision||null};
  }

  let repairContained=repairRevision===deployedRevision;
  if(!repairContained){
    const compare=await fetchJson(`${base}/compare/${repairRevision}...${deployedRevision}`,{headers},10000);
    repairContained=['ahead','identical'].includes(String(compare?.status||'').toLowerCase());
  }
  if(!repairContained)return {ready:false,reason:'repair_revision_not_deployed',issueNumber,repairPrNumber,repairRevision,deployedRevision};

  const cutoverTimes=[
    Date.parse(String(existingHandoff?.ts||'')),
    Date.parse(String(verifiedOpenSourceRelease?repairPr.merged_at:issue?.closed_at||'')),
    Date.parse(deployedAt),
  ];
  if(cutoverTimes.some(ms=>!Number.isFinite(ms)))
    return {ready:false,reason:'repair_cutover_time_unverified',issueNumber,repairPrNumber,repairRevision,deployedRevision};
  const cutoverMs=Math.max(...cutoverTimes);
  return {
    ready:true,reason:verifiedOpenSourceRelease?'repair_source_released_issue_open':'repair_issue_completed_revision_deployed',issueNumber,repairPrNumber,codingObjectiveId,repairEvidenceSource,
    repairRevision,deployedRevision,deployedAt,issueClosedAt:String(issue?.closed_at||''),successAfterAt:new Date(cutoverMs).toISOString(),
  };
}
async function apiDoctorOpenRepairIssueBySignature(signature){
  const base=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}`;
  const headers=apiDoctorGithubHeaders();
  const marker=`API_DOCTOR_REPAIR_SIGNATURE=${signature}`;
  for(let page=1;;page+=1){
    const url=`${base}/issues?state=open&per_page=100&page=${page}&sort=updated&direction=desc`;
    const rows=await fetchJson(url,{headers},10000);
    const issues=Array.isArray(rows)?rows:[];
    const match=issues.find(issue=>!issue?.pull_request&&String(issue?.body||'').split(/\r?\n/).some(line=>line.trim()===marker));
    if(match)return match;
    if(issues.length<100)return null;
  }
}
async function githubCreateApiDoctorRepairIssue(spec){
  if(globalThis.process?.env?.TIGERIQ_DISABLE_AUTO_ISSUE_CREATION === 'true'){
    return {number:null,html_url:null,skipped:true};
  }
  if(!GITHUB_TOKEN)throw Object.assign(new Error('GITHUB_TOKEN_MISSING'),{kind:'credential'});
  const url=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues`;
  return fetchJson(url,{
    method:'POST',
    headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'Content-Type':'application/json','User-Agent':'TigerIQ-Core-API-Doctor'},
    body:JSON.stringify({title:spec.title,body:spec.body}),
  },10000);
}
async function createApiDoctorRepairHandoff(resource,failureClass,latestFailure,{signatureOverride='',messageOverride=''}={}){
  const message=String(messageOverride||latestFailure?.data?.message||latestFailure?.data?.kind||failureClass||'source_contract');
  const signature=String(signatureOverride||apiDoctorRepairSignature({employeeId:resource.employee_id,provider:resource.provider,failureClass,message}));
  const prior=await apiDoctorLatestUnresolvedSignatureHandoff(resource.resource_id,signature);
  if(prior&&Number(prior.data?.repairIssueNumber||0)>0)return {created:false,signature,repairIssueNumber:Number(prior.data.repairIssueNumber),repairIssueUrl:prior.data?.repairIssueUrl||null,codingObjectiveId:prior.data?.codingObjectiveId||null,priorAt:prior.ts};
  const spec=buildApiDoctorRepairWorkOrder({
    employeeId:resource.employee_id,
    provider:resource.provider,
    resourceId:resource.resource_id,
    failureClass,
    message,
    signature,
  });
  let issue=await apiDoctorOpenRepairIssueBySignature(signature);
  const created=!issue;
  if(!issue)issue=await githubCreateApiDoctorRepairIssue(spec);
  const repairIssueNumber=Number(issue?.number||0)||null;
  const repairIssueUrl=String(issue?.html_url||'')||null;
  await event('API_DOCTOR_REPAIR_HANDOFF',{
    employeeId:resource.employee_id,resourceId:resource.resource_id,provider:resource.provider,taskKind:'api_doctor',
    signature,failureClass,message:message.slice(0,300),repairIssueNumber,repairIssueUrl,priority:'P1',lifecycle:'github_work_order',
  });
  return {created,signature,repairIssueNumber,repairIssueUrl,codingObjectiveId:null};
}
async function invokeApiDoctorLocal(prompt,model){
  const body=await fetchJson('http://127.0.0.1:11434/api/generate',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({model,prompt,stream:false,think:false,format:'json',keep_alive:'0s',options:{temperature:0,num_predict:160}})
  },60000);
  return parseApiDoctorDecision(body?.response||'');
}
async function runApiDoctorAnalysisJob(items,scanSignature){
  if(isOwnerStoppedEmployee(OLLAMA_EMPLOYEE_ID))return {skipped:'OWNER_STOPPED_NV10'};
  // API Doctor is background work. Defer on another local NV's active inference;
  // do not create a failed Doctor job or burn provider retry budgets.
  try { return await withPc01LocalInferenceSlot(pool,()=>runApiDoctorAnalysisJobInSlot(items,scanSignature),{waitMs:0}); }
  catch(error){if(localInferenceBusy(error))return {skipped:'local_inference_busy'};throw error;}
}
async function runApiDoctorAnalysisJobInSlot(items,scanSignature){
  if(isOwnerStoppedEmployee(OLLAMA_EMPLOYEE_ID))return {skipped:'OWNER_STOPPED_NV10'};
  const recent=(await pool.query("select 1 from tigeriq_events where type in ('API_DOCTOR_ANALYSIS_DONE','API_DOCTOR_ANALYSIS_FAILED') and data->>'signature'=$1 and ts>now()-($2::text||' milliseconds')::interval limit 1",[scanSignature,String(Math.max(API_DOCTOR_ANALYSIS_DEDUPE_MS,API_DOCTOR_SAME_STATE_WINDOW_MS))])).rows[0];
  if(recent)return {skipped:'deduped'};
  const recentUnavailable=(await pool.query("select 1 from tigeriq_events where type='API_DOCTOR_ANALYSIS_SKIPPED' and data->>'signature'=$1 and data->>'reason'='nv10_unavailable' and ts>now()-($2::text||' milliseconds')::interval limit 1",[scanSignature,String(API_DOCTOR_ANALYSIS_DEDUPE_MS)])).rows[0];
  if(recentUnavailable)return {skipped:'deduped_nv10_unavailable'};
  // NV10 is Owner-stopped; no optional API Doctor inference may be scheduled.
  // Only a dispatchable, due, still-active work item can defer diagnostics.
  const localBacklog=(await pool.query(`
    select count(*)::int as pending from tigeriq_jobs j
    join tigeriq_objectives o on o.id=j.objective_id
    where o.status='active' and j.kind='github_api_autowork'
      and (j.status='queued'
           or (j.status='waiting_resource' and coalesce(j.next_attempt_at,now())<=now()))
      and j.attempts<j.max_attempts
  `)).rows[0]?.pending;
  const priority=apiDoctorAutoworkPriority(localBacklog);
  if(priority.defer) return {skipped:'deferred_for_real_github_work',pending:localBacklog};
  // A changing provider state can change scanSignature every cycle, bypassing
  // signature dedupe and filling Core with internal jobs. Check a *global*
  // accepted-or-failed local analysis window before any model claim or job.
  const recentAnalysis=(await pool.query(
    "select max(ts) as last_attempt_at from tigeriq_events where type in ('API_DOCTOR_ANALYSIS_DONE','API_DOCTOR_ANALYSIS_FAILED')"
  )).rows[0];
  const budget=apiDoctorGlobalAnalysisAdmission({
    lastAttemptAt:recentAnalysis?.last_attempt_at,
    minIntervalMs:API_DOCTOR_GLOBAL_ANALYSIS_BUDGET_MS,
  });
  if(!budget.allowed) return {skipped:'global_analysis_budget',reason:budget.reason};
  const id=`API-DOC-${randomUUID()}`;
  const prompt=buildApiDoctorPrompt(items);
  await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,started_at,lease_until,attempts,max_attempts) values($1,null,$2,$3,$4,'api_doctor','running',now(),now()+interval '2 minutes',0,1)",[id,'NV10 API Doctor analysis',prompt,API_DOCTOR_CAPABILITY]);
  // Optional diagnostics already hold the local inference slot. Do not re-enter it through a demand probe.
  const row=await claimResource(API_DOCTOR_CAPABILITY,id,[],{profile:'LOCAL',taskKind:'api_doctor',localInferenceSlotHeld:true});
  if(!row){
    await pool.query("update tigeriq_jobs set status='done',result=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify({skipped:'nv10_unavailable'})]);
    await event('API_DOCTOR_ANALYSIS_SKIPPED',{jobId:id,taskKind:'api_doctor',signature:scanSignature,reason:'nv10_unavailable'});
    return {skipped:'nv10_unavailable'};
  }
  const r=resources.find(x=>x.resourceId===row.resource_id);
  await pool.query("update tigeriq_jobs set employee_id=$2,resource_id=$3,provider=$4,routing_profile='LOCAL',lease_until=now()+interval '2 minutes' where id=$1",[id,r.id,r.resourceId,r.provider]);
  const started=Date.now();
  try{
    const decision=await invokeApiDoctorLocal(prompt,r.model);
    const latency=Date.now()-started;
    await markResourceSuccess(r,id,latency,'RESOURCE_SUCCESS',true,{taskKind:'api_doctor',profile:'LOCAL'});
    await pool.query("update tigeriq_jobs set status='done',employee_id=$2,resource_id=$3,provider=$4,routing_profile='LOCAL',result=$5,lease_until=null,completed_at=now() where id=$1",[id,r.id,r.resourceId,r.provider,JSON.stringify({decision,latencyMs:latency})]);
    await event('API_DOCTOR_ANALYSIS_DONE',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'api_doctor',signature:scanSignature,decision});
    return {ok:true,jobId:id,decision};
  }catch(error){
    await markResourceFailure(r,id,error,'RESOURCE_FAILURE',true,{taskKind:'api_doctor',profile:'LOCAL'});
    await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now() where id=$1",[id,JSON.stringify({message:String(error?.message||error)})]);
    await event('API_DOCTOR_ANALYSIS_FAILED',{jobId:id,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'api_doctor',signature:scanSignature,message:String(error?.message||error).slice(0,200)});
    return {ok:false,jobId:id};
  }
}
async function runApiDoctorScan(){
  if(isOwnerStoppedEmployee(OLLAMA_EMPLOYEE_ID))return {ok:false,skipped:'OWNER_STOPPED_NV10'};
  const rows=(await pool.query("select * from tigeriq_ai_resources where enabled=true and employee_id<>$1 order by employee_id",[OLLAMA_EMPLOYEE_ID])).rows.filter(resource=>apiDoctorScannableEmployeeId(resource.employee_id));
  const actions=[];
  for(const resource of rows){
    const events=apiDoctorHealthEvidenceEvents(await apiDoctorRecentResourceEvents(resource.resource_id));
    const latestFailure=apiDoctorCurrentFailure(events,{preserveWorkFailure:true});
    const workFailures=consecutiveWorkFailureEvidence(events);
    const repeatedSourceFailures=workFailures.filter(x=>classifyApiDoctorFailure({kind:x.data?.kind,message:x.data?.message})==='source_contract').length;
    const plan=apiDoctorAction({healthState:resource.health_state,credentialState:resource.credential_state,cooldownUntil:resource.cooldown_until,latestFailure:latestFailure?{kind:latestFailure.data?.kind,message:latestFailure.data?.message}:null,repeatedWorkFailures:repeatedSourceFailures});
    const row={employeeId:resource.employee_id,resourceId:resource.resource_id,provider:resource.provider,health:resource.health_state,failureClass:plan.failureClass,action:plan.action,reason:plan.reason};
    if(resource.current_job_id){row.action='busy_skip';row.reason='resource_busy';actions.push(row);continue;}
    if(plan.action==='external_blocked'){
      const signature=apiDoctorRepairSignature({employeeId:resource.employee_id,provider:resource.provider,failureClass:plan.failureClass,message:latestFailure?.data?.message||plan.reason});
      if(!await apiDoctorEventBySignature('API_DOCTOR_EXTERNAL_BLOCKED',signature))await event('API_DOCTOR_EXTERNAL_BLOCKED',{employeeId:resource.employee_id,resourceId:resource.resource_id,provider:resource.provider,taskKind:'api_doctor',signature,failureClass:plan.failureClass,reason:plan.reason});
      actions.push(row);continue;
    }
    const handoffCandidate=await apiDoctorLatestUnresolvedResourceHandoff(resource.resource_id);
    const handoffFailureClass=String(handoffCandidate?.data?.failureClass||'').toLowerCase();
    const canonicalRepairIssueNumber=Number(handoffCandidate?.data?.repairIssueNumber||0);
    let handoffPlan=null;
    let freshRecurrence=null;
    if(handoffCandidate){
      // A completed, accepted real NV inference can retire historical WAIT_REPAIR
      // without claiming its source repair issue was ever completed.
      const normalReceipt=(await pool.query(
        "select e.ts,e.job_id from tigeriq_events e join tigeriq_jobs j on j.id=e.job_id where e.resource_id=$1 and e.type='RESOURCE_SUCCESS' and e.ts>$2 and coalesce(e.task_kind,'') not in ('probe','api_doctor','api_doctor_validation') and j.resource_id=$1 and j.employee_id=$3 and j.kind='nv_inference' and j.status='done' and j.result->>'ok'='true' and j.result->>'resourceId'=$1 order by e.seq desc limit 1",
        [resource.resource_id,handoffCandidate.ts,resource.employee_id]
      )).rows[0]||null;
      const laterFailure=normalReceipt?(await pool.query(
        "select ts from tigeriq_events where resource_id=$1 and type='RESOURCE_FAILURE' and coalesce(task_kind,'') not in ('probe','api_doctor','api_doctor_validation') and ts>$2 order by seq desc limit 1",
        [resource.resource_id,normalReceipt.ts]
      )).rows[0]||null:null;
      const liveRecovery=apiDoctorVerifiedNormalWorkRecovery({
        handoffAt:handoffCandidate.ts,normalWorkAt:normalReceipt?.ts,
        normalJobDone:Boolean(normalReceipt),normalOutputAccepted:Boolean(normalReceipt),
        latestNormalFailureAt:laterFailure?.ts,
        healthState:resource.health_state,credentialState:resource.credential_state,
        cooldownUntil:resource.cooldown_until,
      });
      const recoverySignature=String(handoffCandidate.data?.signature||'');
      if(recoverySignature&&liveRecovery.recovered){
        const already=(await pool.query(
          "select 1 from tigeriq_events where type='API_DOCTOR_RECOVERED' and resource_id=$1 and ts>$2 and data->>'signature'=$3 and data->>'evidence'='live_normal_work_after_handoff' limit 1",
          [resource.resource_id,handoffCandidate.ts,recoverySignature]
        )).rows[0];
        if(!already)await event('API_DOCTOR_RECOVERED',{
          employeeId:resource.employee_id,resourceId:resource.resource_id,
          provider:resource.provider,taskKind:'api_doctor',
          signature:recoverySignature,evidence:'live_normal_work_after_handoff',
          normalWorkJobId:normalReceipt.job_id,normalWorkSuccessAt:normalReceipt.ts,
          historicalRepairIssueNumber:Number(handoffCandidate.data?.repairIssueNumber||0)||null,
          historicalSourceRepairAccepted:false,
        });
        row.action='recovered';row.reason='live_normal_work_after_handoff';
        row.normalWorkJobId=normalReceipt.job_id;
        row.historicalSourceRepairAccepted=false;
        actions.push(row);continue;
      }
      let lifecycle;
      try{
        lifecycle=await apiDoctorRepairLifecycleEvidence(handoffCandidate);
      }catch(error){
        lifecycle={ready:false,reason:'repair_lifecycle_lookup_failed',error:String(error?.kind||error?.message||error).slice(0,120)};
      }
      row.repairLifecycle=lifecycle.reason;
      if(lifecycle.issueNumber)row.repairIssueNumber=lifecycle.issueNumber;
      if(lifecycle.repairPrNumber)row.repairPrNumber=lifecycle.repairPrNumber;
      if(lifecycle.repairRevision)row.repairRevision=lifecycle.repairRevision;
      if(lifecycle.deployedRevision)row.deployedRevision=lifecycle.deployedRevision;
      const validationEvidence=await apiDoctorPostRepairValidationEvidence(resource.resource_id,handoffCandidate.ts);
      const validationAttempts=validationEvidence.count;
      const repairTerminalAt=validationEvidence.firstAt||lifecycle.successAfterAt||null;
      if(repairTerminalAt)row.repairTerminalAt=repairTerminalAt;
      let successAfter=null;
      if(lifecycle.ready){
        const currentFailureSignature=apiDoctorRepairSignature({
          employeeId:resource.employee_id,
          provider:resource.provider,
          failureClass:plan.failureClass,
          message:latestFailure?.data?.message||latestFailure?.data?.kind||plan.reason,
        });
        freshRecurrence=apiDoctorFreshRecurrence({
          currentFailureClass:plan.failureClass,
          currentFailureAt:latestFailure?.ts,
          terminalAt:repairTerminalAt,
          currentSignature:currentFailureSignature,
          priorSignature:handoffCandidate?.data?.signature||'',
        });
        if(freshRecurrence.fresh){
          row.handoff='fresh_recurrence_after_terminal_repair';
          row.priorRepairIssueNumber=lifecycle.issueNumber||canonicalRepairIssueNumber||null;
          row.recurrenceSignature=freshRecurrence.signature;
          handoffPlan={action:'proceed',reason:'fresh_recurrence_after_terminal_repair'};
        }else{
          const recoveryAfterAt=repairTerminalAt;
          successAfter=(await pool.query(
            "select ts,data from tigeriq_events where resource_id=$1 and type='RESOURCE_SUCCESS' and coalesce(task_kind,'') not in ('probe','api_doctor','api_doctor_validation') and ts>$2 order by seq desc limit 1",
            [resource.resource_id,recoveryAfterAt]
          )).rows[0]||null;
          handoffPlan=apiDoctorExistingHandoffAction({
            existingHandoff:true,
            successAfterHandoff:Boolean(successAfter),
            healthState:resource.health_state,
            cooldownUntil:resource.cooldown_until,
            validationAttempts,
            maxValidationAttempts:2,
          });
        }
      }else{
        handoffPlan={action:'wait_repair',reason:lifecycle.reason};
      }
      if(handoffPlan.action==='recovered'){
        const signature=String(handoffCandidate.data?.signature||'');
        const alreadyRecovered=signature?await pool.query(
          "select 1 from tigeriq_events where type='API_DOCTOR_RECOVERED' and data->>'signature'=$1 and data->>'evidence' in ('live_work_success_after_repair_deploy','live_normal_work_after_handoff') order by seq desc limit 1",
          [signature]
        ):null;
        if(signature&&!alreadyRecovered?.rows?.[0])await event('API_DOCTOR_RECOVERED',{
          employeeId:resource.employee_id,resourceId:resource.resource_id,provider:resource.provider,taskKind:'api_doctor',
          signature,evidence:'live_work_success_after_repair_deploy',repairIssueNumber:lifecycle.issueNumber,
          repairPrNumber:lifecycle.repairPrNumber,repairRevision:lifecycle.repairRevision,deployedRevision:lifecycle.deployedRevision,
          deployedAt:lifecycle.deployedAt,normalWorkSuccessAt:successAfter?.ts||null,
        });
        row.action='recovered';row.reason='live_work_success_after_repair_deploy';row.recovered=true;actions.push(row);continue;
      }
    }
    const repairLifecycleRelevant=apiDoctorRepairLifecycleRelevant({
      hasHandoff:Boolean(handoffCandidate),repairIssueNumber:canonicalRepairIssueNumber,handoffFailureClass,
      currentFailureClass:plan.failureClass,currentAction:plan.action,freshRecurrence:Boolean(freshRecurrence?.fresh),
    });
    const existingHandoff=freshRecurrence?.fresh?null:(repairLifecycleRelevant||apiDoctorHandoffMatchesFailureClass(handoffCandidate,plan.failureClass)?handoffCandidate:null);
    if(handoffCandidate&&!existingHandoff&&!freshRecurrence?.fresh){
      row.handoff=canonicalRepairIssueNumber>0?'deferred_for_current_failure_class':'ignored_stale_failure_class';
      row.handoffFailureClass=handoffFailureClass||'unknown';
    }
    if(existingHandoff){
      let repairIssueNumber=Number(existingHandoff.data?.repairIssueNumber||0);
      if(repairIssueNumber<=0&&handoffFailureClass==='source_contract'){
        const migrated=await createApiDoctorRepairHandoff(resource,handoffFailureClass,latestFailure,{
          signatureOverride:existingHandoff.data?.signature||'',
          messageOverride:existingHandoff.data?.message||'',
        });
        repairIssueNumber=Number(migrated.repairIssueNumber||0);
        row.action='wait_repair';row.reason='legacy_handoff_migrated_to_canonical_p1';row.handoff=migrated.created?'migrated_legacy':'deduped';row.repairIssueNumber=repairIssueNumber||null;row.repairIssueUrl=migrated.repairIssueUrl||null;actions.push(row);continue;
      }
      const validationAttempts=await apiDoctorPostRepairValidationAttempts(resource.resource_id,existingHandoff.ts);
      if(handoffPlan.action==='validate_repair'){
        row.action='validate_repair';row.reason=handoffPlan.reason;row.handoff='deduped';row.validationAttempts=validationAttempts;row.codingObjectiveId=existingHandoff.data?.codingObjectiveId||null;row.repairIssueNumber=Number(existingHandoff.data?.repairIssueNumber||0)||null;
        try{
          const probe=await probeResource(resource.resource_id);
          row.postRepairProbe=probe?.ok?'ok':'failed';
        }catch(error){
          row.postRepairProbe='failed';row.validationError=String(error?.kind||error?.message||error).slice(0,120);
          await event('API_DOCTOR_POST_REPAIR_VALIDATION',{employeeId:resource.employee_id,resourceId:resource.resource_id,provider:resource.provider,taskKind:'api_doctor_validation',signature:existingHandoff.data?.signature||'',policyVersion:API_DOCTOR_VALIDATION_POLICY_VERSION,ok:false,phase:'probe',message:row.validationError});
          actions.push(row);continue;
        }
        const validation=await runApiDoctorPostRepairValidation(resource,existingHandoff);
        row.validationJobId=validation.jobId||null;row.validation=validation.ok?'ok':'failed';
        if(validation.ok){
          row.action='wait_repair';row.reason='validation_pass_wait_normal_work';row.validationReady=true;
        }
        actions.push(row);continue;
      }
      row.action='wait_repair';row.reason=handoffPlan.reason;row.handoff='deduped';row.validationAttempts=validationAttempts;row.codingObjectiveId=existingHandoff.data?.codingObjectiveId||null;row.repairIssueNumber=Number(existingHandoff.data?.repairIssueNumber||0)||null;actions.push(row);continue;
    }
    if(plan.action==='wait'||plan.action==='idle'){actions.push(row);continue;}
    if(plan.action==='investigate'){
      // Do not retry a failed inference via a mere health probe. Require
      // redacted, causal runner evidence and preserve the existing repair scope.
      const signature=apiDoctorRepairSignature({
        employeeId:resource.employee_id,provider:resource.provider,
        failureClass:plan.failureClass,message:'unresolved_real_work_timeout',
      });
      if(!await apiDoctorEventBySignature('API_DOCTOR_CAUSAL_TRACE_REQUIRED',signature)){
        await event('API_DOCTOR_CAUSAL_TRACE_REQUIRED',{
          employeeId:resource.employee_id,resourceId:resource.resource_id,
          provider:resource.provider,taskKind:'api_doctor',
          signature,failureClass:plan.failureClass,
          failureAt:latestFailure?.ts||null,reason:plan.reason,
          remedy:'bounded_redacted_runner_trace_then_authorized_repair',
        });
      }
      row.failureAt=latestFailure?.ts||null;
      actions.push(row);continue;
    }
    let probeOk=false;
    try{
      const probe=await probeResource(resource.resource_id);
      probeOk=Boolean(probe?.ok);
      row.probe='ok';
    }catch(error){row.probe='failed';row.probeError=String(error?.kind||error?.message||error).slice(0,120);}
    if(probeOk&&handoffCandidate&&!existingHandoff&&!freshRecurrence?.fresh){
      row.staleHandoffProbe='ok_wait_repair_lifecycle';
    }
    if(plan.action==='probe_then_handoff'&&probeOk&&repeatedSourceFailures>=2){
      const handoff=await createApiDoctorRepairHandoff(resource,plan.failureClass,latestFailure,freshRecurrence?.fresh?{signatureOverride:freshRecurrence.signature}:{});
      row.handoff=handoff.created?'created':'deduped';
      row.codingObjectiveId=handoff.codingObjectiveId||null;row.repairIssueNumber=handoff.repairIssueNumber||null;row.repairIssueUrl=handoff.repairIssueUrl||null;
    }
    actions.push(row);
  }
  const degraded=actions.filter(x=>!['idle'].includes(x.action));
  const analysisCandidates=degraded.filter(shouldAnalyzeApiDoctorItem);
  const scanSignature=apiDoctorScanSignature(analysisCandidates);
  const analysis=analysisCandidates.length
    ?await runApiDoctorAnalysisJob(analysisCandidates,scanSignature)
    :{skipped:degraded.length?'no_actionable_degraded':'no_degraded'};
  await event('API_DOCTOR_SCAN',{employeeId:OLLAMA_EMPLOYEE_ID,resourceId:nv10Resource.resourceId,provider:'ollama',taskKind:'api_doctor',signature:scanSignature,degradedCount:degraded.length,actionableDegradedCount:analysisCandidates.length,actions,analysis:analysis?.ok===true?'done':analysis?.skipped||'failed'});
  return {degradedCount:degraded.length,actionableDegradedCount:analysisCandidates.length,actions,analysis};
}
async function apiDoctorTelemetry(){
  const last=(await pool.query("select ts,data from tigeriq_events where type='API_DOCTOR_SCAN' order by seq desc limit 1")).rows[0]||null;
  const counts=(await pool.query(`select type,count(*)::int as count from tigeriq_events where type in ('API_DOCTOR_REPAIR_HANDOFF','API_DOCTOR_RECOVERED','API_DOCTOR_EXTERNAL_BLOCKED','API_DOCTOR_ANALYSIS_DONE','API_DOCTOR_POST_REPAIR_VALIDATION') and ts>=now()-interval '24 hours' group by type`)).rows;
  const map=Object.fromEntries(counts.map(x=>[x.type,Number(x.count||0)]));
  return {
    lastScanAt:last?.ts||null,
    degradedProviders:last?.data?.actions?.filter?.(x=>!['idle'].includes(x.action))||[],
    actions:last?.data?.actions||[],
    handoffs24h:map.API_DOCTOR_REPAIR_HANDOFF||0,
    recovered24h:map.API_DOCTOR_RECOVERED||0,
    externalBlockers24h:map.API_DOCTOR_EXTERNAL_BLOCKED||0,
    analyses24h:map.API_DOCTOR_ANALYSIS_DONE||0,
    postRepairValidations24h:map.API_DOCTOR_POST_REPAIR_VALIDATION||0,
  };
}

const RESOURCE_WAIT_MAX_RETRIES=6;
const RESOURCE_WAIT_MAX_WINDOW_MS=60*60*1000;
const RESOURCE_WAIT_BASE_MS=30*1000;
const RESOURCE_WAIT_MAX_DELAY_MS=10*60*1000;

export function resourceWaitPlan({waitCount=0,startedAt=null,nowMs=Date.now(),maxRetries=RESOURCE_WAIT_MAX_RETRIES,maxWindowMs=RESOURCE_WAIT_MAX_WINDOW_MS}={}){
  const count=Math.max(0,Number(waitCount)||0);
  const startedMs=startedAt?new Date(startedAt).getTime():nowMs;
  const ageMs=Math.max(0,nowMs-(Number.isFinite(startedMs)?startedMs:nowMs));
  if(count>=maxRetries||ageMs>=maxWindowMs)return {wait:false,count,ageMs,delayMs:0,nextAttemptAt:null};
  const delayMs=Math.min(RESOURCE_WAIT_MAX_DELAY_MS,RESOURCE_WAIT_BASE_MS*Math.pow(2,count));
  return {wait:true,count:count+1,ageMs,delayMs,nextAttemptAt:new Date(nowMs+delayMs).toISOString()};
}

export function shouldWaitForBusyResource({message='',failures=[],busyCapableCount=0}={}){
  return String(message)==='NO_AI_RESOURCE_AVAILABLE'&&Array.isArray(failures)&&failures.length===0&&Number(busyCapableCount)>0;
}

export function shouldWaitForTargetedReviewResource({job,message='',failures=[]}={}){
  const targetWorker=String(job?.objective_metadata?.targetWorker||'').trim().toUpperCase();
  return job?.kind==='github_review'
    && /^NV\d{2}$/.test(targetWorker)
    && String(message)==='NO_AI_RESOURCE_AVAILABLE'
    && Array.isArray(failures)
    && failures.length===0;
}

async function busyCapableResourceCount(capability,profile='AUTO'){
  // A LOCAL-only objective must wait when a configured local model is leased,
  // cooling down or temporarily unhealthy; never fall back to cloud providers.
  // Keep the existing non-local busy-resource rule unchanged.
  const localOnly=profile==='LOCAL';
  const q=await pool.query(`select count(*)::int as count from tigeriq_ai_resources
    where enabled=true and credential_state in ('LOCAL','READY')
      and capabilities @> ARRAY[$1]::text[]
      and (
        ($2::boolean and provider='ollama')
        or (not $2::boolean and health_state in ('READY','ONLINE') and current_job_id is not null)
      )`,[String(capability||'general'),localOnly]);
  return Number(q.rows[0]?.count||0);
}

async function claimOpenClawLease(jobId){
  let row=(await pool.query('select * from tigeriq_ai_resources where resource_id=$1',[OPENCLAW_RESOURCE_ID])).rows[0]||null;
  if(!row){await refreshResources();row=(await pool.query('select * from tigeriq_ai_resources where resource_id=$1',[OPENCLAW_RESOURCE_ID])).rows[0]||null;}
  if(!row)throw Object.assign(new Error('OPENCLAW_RESOURCE_ROW_MISSING'),{kind:'configuration'});
  const client=await pool.connect();
  try{
    await client.query('begin');
    const locked=(await client.query('select * from tigeriq_ai_resources where resource_id=$1 and current_job_id is null for update skip locked',[OPENCLAW_RESOURCE_ID])).rows[0];
    if(!locked){await client.query('commit');throw Object.assign(new Error('OPENCLAW_RESOURCE_BUSY'),{kind:'busy'});}
    await client.query("update tigeriq_ai_resources set current_job_id=$2,work_state='BUSY',health_state=case when health_state='OFFLINE' then health_state else 'ONLINE' end,updated_at=now() where resource_id=$1",[OPENCLAW_RESOURCE_ID,jobId]);
    await client.query("update tigeriq_resources set current_job_id=$2,work_state='BUSY',updated_at=now() where employee_id=$1",[OPENCLAW_EMPLOYEE_ID,jobId]);
    await client.query('commit');
    return locked;
  }catch(error){await client.query('rollback').catch(()=>{});throw error;}finally{client.release();}
}
async function releaseOpenClawLease(jobId){
  const gateway=await probeOpenClawGateway();
  const state=gateway.ok?'ONLINE':'OFFLINE';
  const work=gateway.ok?'IDLE':'OFFLINE';
  await pool.query("update tigeriq_ai_resources set current_job_id=case when current_job_id=$2 then null else current_job_id end,health_state=$3,work_state=case when current_job_id=$2 then $4 else work_state end,last_seen_at=now(),updated_at=now() where resource_id=$1",[OPENCLAW_RESOURCE_ID,jobId,state,work]).catch(()=>{});
  await pool.query("update tigeriq_resources set current_job_id=case when current_job_id=$2 then null else current_job_id end,health_state=$3,work_state=case when current_job_id=$2 then $4 else work_state end,last_seen_at=now(),updated_at=now() where employee_id=$1",[OPENCLAW_EMPLOYEE_ID,jobId,state,work]).catch(()=>{});
}
function pcOperatorJobId(objectiveId,phaseIndex,ordinal){
  const key=`${String(objectiveId)}:${Number(phaseIndex)||0}:${Number(ordinal)||0}`;
  return `JOB-OC-${createHash('sha256').update(key).digest('hex').slice(0,24)}`;
}
const OPENCLAW_RETRYABLE_JOB_KINDS=new Set(['outage','timeout','openclaw_failure','worker_timeout','spawn_error','agent_terminal_invalid','busy','rate_limit']);
const PC_OPERATOR_DIRECT_MUTATING_ACTIONS=new Set(['task_start','task_stop','android_worker_sign_v020_ci_artifact','android_worker_sign_v020_user_context','android_worker_grant_v020_signer_read_acl','android_worker_export_v020_signed_apk_chunk','android_worker_publish_v020_manifest','android_worker_gate_c_v020_enqueue_10','tigeriq_live_3150_production_deploy','chrome_ui_reconcile_cancelled_job']);

export function directPcOperatorAction(job){
  const raw=job?.objective_metadata?.pcOperatorDirectAction;
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const action=String(raw.action||'');
  if(action==='shell_exec'||action==='file_write'||action.startsWith('pad_')||action.toLowerCase().startsWith('paperclip_'))return null;
  const standingRelease=action==='tigeriq_live_3150_production_deploy'&&job?.objective_metadata?.p1P5StandingReleaseAuthorized===true;
  if(PC_OPERATOR_DIRECT_MUTATING_ACTIONS.has(action)&&job?.objective_metadata?.ownerDirect!==true&&!standingRelease)return null;
  return raw;
}

async function runDirectPcOperatorJob(j){
  const action=directPcOperatorAction(j);
  if(!action)throw Object.assign(new Error('PC_OPERATOR_DIRECT_ACTION_NOT_ADMITTED'),{kind:'direct_action_invalid'});
  const idempotencyKey=`pc-direct:${String(j.objective_id)}:${String(j.id)}:${createHash('sha256').update(JSON.stringify(action)).digest('hex').slice(0,16)}`;
  await pool.query("update tigeriq_jobs set attempts=attempts+1,provider='local-direct',routing_profile='PC_OPERATOR_DIRECT',routing_decision=$2 where id=$1",[j.id,JSON.stringify({profile:'PC_OPERATOR_DIRECT',executionSurface:'PC_OPERATOR_DIRECT_LOCAL',idempotencyKey,action:action.action})]);
  await event('PC_OPERATOR_DIRECT_ADMITTED',{jobId:j.id,objectiveId:j.objective_id,taskKind:'pc_operator',idempotencyKey,action:action.action});
  const receipt=await executePcAction(action);
  const result={ok:true,provider:'local-direct',executionSurface:'PC_OPERATOR_DIRECT_LOCAL',idempotencyKey,evidence:{bridgeCalls:[{tool:'tigeriq_pc',result:receipt}]}};
  await hotPathStage(j,'EVIDENCE',{provider:'local-direct',executionSurface:'PC_OPERATOR_DIRECT_LOCAL',idempotencyKey});
  await pool.query("update tigeriq_jobs set status='done',employee_id=null,resource_id=null,provider='local-direct',routing_profile='PC_OPERATOR_DIRECT',result=$2,lease_until=null,completed_at=now(),next_attempt_at=null,resource_wait_count=0,resource_wait_started_at=null where id=$1",[j.id,JSON.stringify(result)]);
  await event('PC_OPERATOR_DIRECT_COMPLETED',{jobId:j.id,objectiveId:j.objective_id,taskKind:'pc_operator',idempotencyKey,action:action.action});
  await hotPathStage(j,'DONE',{provider:'local-direct',executionSurface:'PC_OPERATOR_DIRECT_LOCAL'});
}
function openClawEnvelopeForJob(j){
  const objectiveId=String(j.objective_id||j.id);
  return normalizeOpenClawDispatchEnvelope({
    jobId:String(j.id),
    workOrderId:objectiveId,
    resourceScope:`core/objective/${objectiveId}`,
    idempotencyKey:`core:${objectiveId}:${j.id}`,
    instruction:String(j.prompt||''),
    acceptance:'Perform only the assigned bounded PC01 runtime action, verify the resulting state with TigerIQ tools, and return evidence. Do not choose other work.',
    authority:{production:false,paid:false,credentialSecurity:false,destructiveIrreversible:false,sourceMutation:false,arbitraryShell:false},
  });
}
async function runOpenClawOperatorJob(j){
  const envelope=openClawEnvelopeForJob(j);
  const gateway=await probeOpenClawGateway();
  if(!gateway.ok){
    await pool.query("update tigeriq_jobs set attempts=attempts+1 where id=$1",[j.id]);
    throw Object.assign(new Error('OPENCLAW_GATEWAY_UNAVAILABLE'),{kind:'outage'});
  }
  await claimOpenClawLease(j.id);
  const started=Date.now();
  try{
    await pool.query("update tigeriq_jobs set employee_id=$2,resource_id=$3,provider=$4,routing_profile='PC_OPERATOR',routing_decision=$5,attempts=attempts+1,lease_until=now()+interval '5 minutes' where id=$1",[j.id,OPENCLAW_EMPLOYEE_ID,OPENCLAW_RESOURCE_ID,OPENCLAW_PROVIDER,JSON.stringify({profile:'PC_OPERATOR',capability:'pc_operator',chosen:{employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,provider:OPENCLAW_PROVIDER},idempotencyKey:envelope.idempotencyKey,envelopeHash:envelope.envelopeHash})]);
    await event('OPENCLAW_DISPATCH_ADMITTED',{jobId:j.id,objectiveId:j.objective_id,employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,provider:OPENCLAW_PROVIDER,taskKind:'pc_operator',idempotencyKey:envelope.idempotencyKey,envelopeHash:envelope.envelopeHash});
    const dispatch=await waitOpenClawDispatch(envelope,{timeoutMs:190000,retryFailed:true});
    if(!dispatch.terminal)throw Object.assign(new Error('OPENCLAW_DISPATCH_TIMEOUT'),{kind:'timeout'});
    if(dispatch.record?.state!=='completed'){
      const failure=dispatch.record?.failure||{};
      throw Object.assign(new Error(String(failure.message||'OPENCLAW_DISPATCH_FAILED')),{kind:String(failure.kind||'outage')});
    }
    const latencyMs=Date.now()-started;
    const result={ok:true,employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,provider:OPENCLAW_PROVIDER,latencyMs,idempotencyKey:envelope.idempotencyKey,envelopeHash:envelope.envelopeHash,dispatchState:dispatch.record.state,evidence:dispatch.record.result||null};
    await hotPathStage(j,'EVIDENCE',{employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,provider:OPENCLAW_PROVIDER,latencyMs,idempotencyKey:envelope.idempotencyKey});
    await pool.query("update tigeriq_jobs set status='done',employee_id=$2,resource_id=$3,provider=$4,routing_profile='PC_OPERATOR',result=$5,lease_until=null,completed_at=now(),next_attempt_at=null,resource_wait_count=0,resource_wait_started_at=null where id=$1",[j.id,OPENCLAW_EMPLOYEE_ID,OPENCLAW_RESOURCE_ID,OPENCLAW_PROVIDER,JSON.stringify(result)]);
    await event('OPENCLAW_DISPATCH_COMPLETED',{jobId:j.id,objectiveId:j.objective_id,employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,provider:OPENCLAW_PROVIDER,taskKind:'pc_operator',latencyMs,idempotencyKey:envelope.idempotencyKey});
    await hotPathStage(j,'DONE');
  }finally{
    await releaseOpenClawLease(j.id);
  }
}

async function reviewerResourceIdsForJob(j){
  if(j?.capability!=='review'||!j?.objective_id)return [];
  const direct=await pool.query(`select distinct resource_id,employee_id from tigeriq_jobs where objective_id=$1 and id<>$2 and status='done' and capability<>'review' and (resource_id is not null or employee_id is not null)`,[j.objective_id,j.id]);
  const excludedResources=new Set(direct.rows.map(x=>String(x.resource_id||'')).filter(Boolean));
  const excludedEmployees=new Set(direct.rows.map(x=>String(x.employee_id||'').trim().toUpperCase()).filter(Boolean));
  const referencedJobIds=explicitJobRefsFromText(j.prompt,{maxRefs:8})
    .filter(id=>id!==String(j.id||''))
    .slice(0,4);
  if(referencedJobIds.length){
    const referenced=(await pool.query(
      "select id,status,capability,resource_id,employee_id from tigeriq_jobs where id=any($1::text[]) and status='done' limit 8",
      [referencedJobIds],
    )).rows;
    const referencedExclusions=referencedJobReviewExclusions({jobIds:referencedJobIds,jobs:referenced});
    for(const id of referencedExclusions.employeeIds)excludedEmployees.add(id);
    for(const id of referencedExclusions.resourceIds)excludedResources.add(id);
  }
  for(const value of (Array.isArray(j.objective_metadata?.finalReviewImplementerEmployeeIds)?j.objective_metadata.finalReviewImplementerEmployeeIds:[])){
    const id=String(value||'').trim().toUpperCase(); if(id)excludedEmployees.add(id);
  }
  for(const value of (Array.isArray(j.objective_metadata?.finalReviewImplementerResourceIds)?j.objective_metadata.finalReviewImplementerResourceIds:[])){
    const id=String(value||'').trim(); if(id)excludedResources.add(id);
  }
  if(excludedEmployees.size){
    const mapped=await pool.query(`select resource_id from tigeriq_ai_resources where employee_id=any($1::text[]) and resource_id is not null`,[[...excludedEmployees]]);
    for(const row of mapped.rows){const id=String(row.resource_id||'').trim();if(id)excludedResources.add(id);}
  }
  return [...excludedResources];
}
async function claimJob() {
  const c=await pool.connect();
  try { await c.query('begin');
    // Owner-approved canary has no P0 objective. Claim its fixed existing-ledger
    // kind separately so the normal objective/P0 selector remains unchanged.
    const nv=await c.query("select j.*,null::jsonb as objective_metadata from tigeriq_jobs j where j.objective_id is null and j.kind='nv07_bootstrap' and j.capability='nv07_bootstrap' and j.employee_id='NV07' and j.resource_id='res:antigravity:agy-cli:owner-wdragons12x:pc01' and j.max_attempts=1 and j.attempts=0 and j.status='queued' order by j.created_at for update skip locked limit 1");
    if(nv.rows[0]){
      const j=nv.rows[0];
      await c.query("update tigeriq_jobs set status='running',attempts=1,started_at=now(),lease_until=now()+interval '5 minutes' where id=$1",[j.id]);
      await c.query('commit');
      const claimed={...j,attempts:1,started_at:new Date()};
      await hotPathStage(claimed,'CLAIMED');
      return claimed;
    }
    const q=await c.query(`select j.*,o.metadata as objective_metadata from tigeriq_jobs j join tigeriq_objectives o on o.id=j.objective_id
      where (j.status='queued' or (j.status='waiting_resource' and coalesce(j.next_attempt_at,now())<=now()))
        and j.attempts<j.max_attempts and o.status='active' and o.priority<>'P0'
      order by case when j.status='waiting_resource' then 0 else 1 end,
        case o.priority when 'P0' then 0 when 'P1' then 1 when 'P2' then 2 when 'P3' then 3 when 'P4' then 4 when 'P5' then 5 else 6 end,j.created_at
      for update skip locked limit 1`);
    if(!q.rows[0]){await c.query('commit');return null;} const j=q.rows[0];
    await c.query("update tigeriq_jobs set status='running',started_at=coalesce(started_at,now()),lease_until=now()+interval '5 minutes' where id=$1",[j.id]);
    await c.query('commit');
    const claimed={...j,started_at:j.started_at||new Date()};
    await hotPathStage(claimed,'CLAIMED');
    return claimed;
  } catch(e){await c.query('rollback');throw e;} finally{c.release();}
}
async function emitSkillEffectivenessObservations({
  job,
  skillContext,
  outcome,
  resource = null,
  durationMs = null,
  failureSignature = null,
  retryBudgetExhausted = false,
  retryCount = 0,
  maxRetries = 0,
  qualityVerified = false,
}) {
  const skills = Array.isArray(skillContext?.skills) ? skillContext.skills : [];
  for (const skill of skills) {
    const input = {
      jobId: job.id,
      objectiveId: job.objective_id,
      version: skill.version || 'unknown',
      taskKind: job.kind || 'ai',
      qualityVerified,
      outcome,
      verified: true,
      resourceId: resource?.resourceId || resource?.resource_id || null,
      employeeId: resource?.id || resource?.employeeId || resource?.employee_id || null,
      provider: resource?.provider || null,
      durationMs,
      evidenceRef: `CORE_JOB:${job.id}`,
      failureSignature,
    };
    const observation = buildSkillOutcomeObservation(skill.id, input);
    const inserted = await insertSkillEffectivenessObservation({ objectiveId: job.objective_id, ...observation });
    if (!inserted) continue;
    const measurement = recordSkillOutcome(skill.id, input);
    let recurringCount = 0;
    if (['failed','blocked'].includes(outcome) && observation.failureSignature) {
      const durable = await pool.query(
        "select count(distinct data->>'dedupeKey')::int as count from tigeriq_events where type='SKILL_EFFECTIVENESS_OBSERVED' and data->>'skillId'=$1 and data->>'version'=$2 and data->>'failureSignature'=$3 and data->>'verified'='true' and data->>'outcome' in ('failed','blocked')",
        [skill.id,skill.version||'unknown',observation.failureSignature],
      );
      recurringCount = Number(durable.rows[0]?.count || 0);
    }
    const loop = skillFailureLoopDecision({
      outcome,
      failureSignature: observation.failureSignature,
      retryBudgetExhausted,
      retryCount,
      maxRetries,
      recurringCount,
    });
    if (loop.state === 'PARKED') {
      await event('SKILL_EFFECTIVENESS_PARKED', {
        objectiveId: job.objective_id,
        jobId: job.id,
        skillId: skill.id,
        version: skill.version || 'unknown',
        dedupeKey: observation.dedupeKey,
        reason: loop.reason,
        retryCount: loop.retryCount,
        maxRetries: loop.maxRetries,
        recurringCount: loop.recurringCount,
        failureSignature: loop.failureSignature,
        leaseReleased: true,
        inMemoryFailureLoopState: measurement.metrics.failureLoopState,
      });
    }
  }
}
async function runJob(j) {
  if(j.kind==='nv07_bootstrap'){
    const result=await runNv07ApprovedBootstrap(pool,{queuedJobId:j.id});
    // Cover pre-lease denials too. They must terminate, never retry a canary.
    await pool.query("update tigeriq_jobs set status=$2,result=$3,lease_until=null,completed_at=now() where id=$1 and status='running'",
      [j.id,result.accepted?'done':'failed',JSON.stringify(result)]);
    await event('NV07_CANONICAL_QUEUE_JOB_FINISHED',{workOrderId:4783,jobId:j.id,
      accepted:result.accepted===true,code:result.code,nv07Active:false});
    return;
  }
  let skillRoutingPreflight=null;
  let jobSkillContext={skills:[],totalChars:0,contextBlock:'',evidence:[],skipped:[]};
  const skillUseStartedAt=Date.now();
  try {
    await hotPathStage(j,'WORKING');
    if(j.capability==='pc_operator'){if(directPcOperatorAction(j))await runDirectPcOperatorJob(j);else await runOpenClawOperatorJob(j);return;}
    if(j.kind==='readonly'){
      const readStarted=Date.now();
      const read=(await pool.query('select now() as db_time')).rows[0];
      const evidence=await hotPathStage(j,'EVIDENCE',{readLatencyMs:Math.max(0,Date.now()-readStarted),dbTime:read?.db_time||null});
      const result={ok:true,kind:'readonly',hotpath:evidence};
      await pool.query("update tigeriq_jobs set status='done',result=$2,lease_until=null,completed_at=now() where id=$1",[j.id,JSON.stringify(result)]);
      await event('JOB_DONE',{jobId:j.id,objectiveId:j.objective_id,taskKind:'readonly'});
      await hotPathStage(j,'DONE');
      return;
    }
    if(j.kind==='owner_cli_dispatch'){
      const meta=j.objective_metadata||{};
      const res=await dispatchOwnerCliJob({
        db:pool,
        job:{
          id:j.id,
          resourceScope:meta.resourceScope||'',
          priority:meta.priority||'P1',
          difficulty:meta.difficulty||'LOW',
          idempotencyKey:meta.idempotencyKey||undefined,
          codexGrant:meta.codexGrant||null,
        },
        prompt:j.prompt,
        emitEvent:event,
        timeoutMs:meta.timeoutMs,
      });
      if(res.ok){
        const emp=res.provider==='codex'?'CODEX':'NV07';
        await pool.query("update tigeriq_jobs set status='done',employee_id=$2,provider=$3,routing_decision=$4,result=$5,lease_until=null,completed_at=now() where id=$1",[j.id,emp,res.provider||null,JSON.stringify(res),JSON.stringify(res)]);
        await event('JOB_DONE',{jobId:j.id,objectiveId:j.objective_id,employeeId:emp,provider:res.provider||null,taskKind:'owner_cli_dispatch'});
        await hotPathStage(j,'DONE');
      }else{
        await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now() where id=$1",[j.id,JSON.stringify(res)]);
        await event('JOB_FAILED',{jobId:j.id,objectiveId:j.objective_id,code:res.code||'OWNER_CLI_DISPATCH_FAILED',taskKind:'owner_cli_dispatch'});
        await hotPathStage(j,'FAILED',{code:res.code||'OWNER_CLI_DISPATCH_FAILED'});
      }
      return;
    }
    const reviewerResourceIds=await reviewerResourceIdsForJob(j);
    const deterministicCampaignVerifier=j.kind==='compiled_campaign';
    const skillObjectiveText=[j.title,j.prompt].filter(Boolean).join('\n');
    let skillRegistryError=null;
    try{
      if(!deterministicCampaignVerifier){
        let learningOptions={};
        try{
          const learningRows=(await pool.query(
            "select data from tigeriq_events where objective_id=$1 and type='SKILL_EFFECTIVENESS_OBSERVED' and data->>'taskKind'=$2 order by seq desc limit 120",
            [j.objective_id,j.kind||'ai'],
          )).rows;
          learningOptions={outcomeEvidence:learningRows.map(row=>row.data),learningScope:{objectiveId:j.objective_id,taskKind:j.kind||'ai'}};
        }catch(error){
          console.warn('SKILL_ADAPTIVE_SHADOW_UNAVAILABLE',String(error?.code||'UNKNOWN').slice(0,80));
        }
        jobSkillContext=matchAndLoadSkills(focusedSkillRoutingText(skillObjectiveText),learningOptions);
        if(jobSkillContext.adaptiveShadow){
          try{await event('SKILL_ADAPTIVE_SHADOW',{objectiveId:j.objective_id,jobId:j.id,...jobSkillContext.adaptiveShadow});}
          catch(error){console.warn('SKILL_ADAPTIVE_SHADOW_RECEIPT_FAILED',String(error?.code||'UNKNOWN').slice(0,80));}
        }
      }
    }catch(error){
      skillRegistryError=String(error?.message||error).slice(0,240);
      await event('SKILL_ROUTING_REGISTRY_REJECTED',{objectiveId:j.objective_id,jobId:j.id,reason:skillRegistryError});
    }
    skillRoutingPreflight=buildSkillRoutingPreflight({
      jobId:j.id,
      objectiveText:skillObjectiveText,
      skillContext:jobSkillContext,
      requiredCapability:j.capability,
      reviewerResourceIds,
      registryError:skillRegistryError,
    });
    await event('SKILL_ROUTING_PREFLIGHT',{objectiveId:j.objective_id,...skillRoutingPreflight});
    if(jobSkillContext.skipped.length){
      await event('SKILL_CONTEXT_SKIPPED',{objectiveId:j.objective_id,jobId:j.id,skipped:jobSkillContext.skipped.map(x=>({id:x.id,reason:x.reason}))});
    }
    const routedPrompt=reinforceGithubAutoworkPrompt({
      kind:j.kind,resourceScope:j.objective_metadata?.resourceScope||'',
      prompt:appendSkillContextToPrompt(j.prompt,jobSkillContext.contextBlock),
    });
    const compiledPacket=String(j.kind||'').startsWith('compiled_')?executionPacketFromPrompt(j.prompt):null;
    const validateText=compiledPacket?(text)=>assertExecutionResultRoutable(text,compiledPacket):null;
    const stabilityAllowlist=stabilityV2EmployeeAllowlist(j.objective_metadata);
    const employeeAllowlist=j.kind==='github_api_autowork'?githubAutoworkEmployeeAllowlist(j,CORE_AUTOWORK_EMPLOYEES):stabilityAllowlist;
    let routed=await invokeRouted(routedPrompt,j.capability,j.id,j.max_attempts-j.attempts,{taskKind:j.kind||'ai',profile:effectiveCoreJobRoutingProfile(j),reviewerResourceIds,preferredEmployeeId:j.objective_metadata?.targetWorker||null,employeeAllowlist,validateText,compiledPacket});
    let autoworkOutput=evaluateGithubAutoworkOutput({
      kind:j.kind,text:routed.text,resourceScope:j.objective_metadata?.resourceScope||'',
      employeeId:routed.resource?.id,resourceId:routed.resource?.resourceId,
    });
    if(autoworkOutput.applicable&&!autoworkOutput.accepted&&githubAutoworkAcceptanceRetryEligible({
      kind:j.kind,resourceScope:j.objective_metadata?.resourceScope||'',result:autoworkOutput,
    })){
      await event('GITHUB_AUTOWORK_ACCEPTANCE_RETRY',{
        objectiveId:j.objective_id,jobId:j.id,code:autoworkOutput.code,
        employeeId:routed.resource?.id||null,resourceId:routed.resource?.resourceId||null,
        missingQuestions:autoworkOutput.missingQuestions||[],missingFields:autoworkOutput.missingFields||{},
      });
      const correctionPrompt=githubAutoworkAcceptanceRetryPrompt(routedPrompt,autoworkOutput);
      const originalEmployeeId=routed.resource?.id||null;
      routed=await invokeRouted(correctionPrompt,j.capability,j.id,1,{
        taskKind:j.kind||'ai',profile:effectiveCoreJobRoutingProfile(j),reviewerResourceIds,
        preferredEmployeeId:originalEmployeeId||j.objective_metadata?.targetWorker||null,
        employeeAllowlist:originalEmployeeId?[originalEmployeeId]:employeeAllowlist,
        validateText,compiledPacket,
      });
      autoworkOutput=evaluateGithubAutoworkOutput({
        kind:j.kind,text:routed.text,resourceScope:j.objective_metadata?.resourceScope||'',
        employeeId:routed.resource?.id,resourceId:routed.resource?.resourceId,
      });
    }
    if(autoworkOutput.applicable&&!autoworkOutput.accepted){
      await event('GITHUB_AUTOWORK_OUTPUT_REJECTED',{
        objectiveId:j.objective_id,jobId:j.id,code:autoworkOutput.code,
        employeeId:routed.resource?.id||null,resourceId:routed.resource?.resourceId||null,
        missingQuestions:autoworkOutput.missingQuestions||[],missingFields:autoworkOutput.missingFields||{},
      });
      throw Object.assign(new Error(autoworkOutput.code),{kind:'invalid_response'});
    }
    let executionGate=null;
    if(String(j.kind||'').startsWith('compiled_')){
      const packet=executionPacketFromPrompt(j.prompt);
      executionGate=executionResultGate(routed.text,packet);
      if(!executionGate.pass){
        await event('EXECUTION_ACCEPTANCE_RETRY',{objectiveId:j.objective_id,jobId:j.id,employeeId:routed.resource.id,resourceId:routed.resource.resourceId,provider:routed.resource.provider,code:executionGate.code,promptRevision:packet.prompt_revision});
        const retryPrompt=strictExecutionRetryPrompt(routedPrompt,executionGate);
        routed=await invokeRouted(retryPrompt,j.capability,j.id,1,{taskKind:j.kind||'ai',profile:effectiveCoreJobRoutingProfile(j),reviewerResourceIds,preferredEmployeeId:j.objective_metadata?.targetWorker||null,employeeAllowlist,validateText,compiledPacket});
        executionGate=executionResultGate(routed.text,packet);
      }
      if(!executionGate.pass){
        const gateError=Object.assign(new Error(executionGate.code),{kind:'invalid_response',executionGate});
        throw gateError;
      }
      await event('EXECUTION_ACCEPTANCE_PASS',{objectiveId:j.objective_id,jobId:j.id,employeeId:routed.resource.id,resourceId:routed.resource.resourceId,provider:routed.resource.provider,code:executionGate.code,promptRevision:packet.prompt_revision,evidenceIds:executionGate.evidenceIds});
    }
    let reviewEvidence=null;
    if(j.kind==='github_review'){
      try{
        reviewEvidence=parseGithubCoreReviewEvidence(routed.text,j.prompt);
      }catch(validationError){
        const attemptsRow=(await pool.query('select attempts,max_attempts from tigeriq_jobs where id=$1',[j.id])).rows[0]||{};
        const expectedHead=String(validationError?.detail?.expectedHead||'').toLowerCase();
        const eligible=githubReviewFormatRetryEligible({
          kind:j.kind,message:String(validationError?.message||''),
          resource:routed.resource,attempts:attemptsRow.attempts,maxAttempts:attemptsRow.max_attempts,
          expectedHead,
        });
        if(!eligible)throw validationError;
        const originalResource=routed.resource;
        await event('GITHUB_CORE_REVIEW_FORMAT_RETRY',{
          objectiveId:j.objective_id,jobId:j.id,employeeId:originalResource.id,
          resourceId:originalResource.resourceId,expectedHead,
          markerPresent:validationError.detail.markerPresent===true,
          summaryPresent:validationError.detail.summaryPresent===true,
          findingsPresent:validationError.detail.findingsPresent===true,
        });
        const retryPrompt=githubReviewFormatRetryPrompt(routedPrompt,expectedHead);
        const retry=await invokeRouted(retryPrompt,j.capability,j.id,1,{
          taskKind:j.kind||'ai',profile:effectiveCoreJobRoutingProfile(j),reviewerResourceIds,
          preferredEmployeeId:originalResource.id,employeeAllowlist:[originalResource.id],
          // Fail closed before any inference: same employee is insufficient when it has multiple models.
          excludedResourceIds:githubReviewRetryResourceExclusions(resources,originalResource.resourceId),
        });
        // The correction cannot transfer independent-review authority to a different identity.
        if(retry.resource.resourceId!==originalResource.resourceId){
          throw Object.assign(new Error('CORE_REVIEW_RETRY_IDENTITY_CHANGED'),{kind:'invalid_response'});
        }
        routed=retry;
        reviewEvidence=parseGithubCoreReviewEvidence(routed.text,j.prompt);
        await event('GITHUB_CORE_REVIEW_FORMAT_RECOVERED',{
          objectiveId:j.objective_id,jobId:j.id,employeeId:routed.resource.id,
          resourceId:routed.resource.resourceId,decision:reviewEvidence.decision,
          targetHead:reviewEvidence.targetHead,
        });
      }
    }
    const skillRoutingChain=finalizeSkillRoutingPreflight(skillRoutingPreflight,{resource:routed.resource,routingDecision:routed.routingDecision,failures:routed.failures});
    await event('SKILL_ROUTING_CHAIN',{objectiveId:j.objective_id,...skillRoutingChain});
    await hotPathStage(j,'EVIDENCE',{providerLatencyMs:routed.latencyMs,employeeId:routed.resource.id,resourceId:routed.resource.resourceId});
    const hadResourceWait=Number(j.resource_wait_count||0)>0;
    await pool.query("update tigeriq_jobs set status='done',employee_id=$2,resource_id=$3,provider=$4,routing_profile=$5,routing_decision=$6,result=$7,lease_until=null,completed_at=now(),next_attempt_at=null,resource_wait_count=0,resource_wait_started_at=null where id=$1",[j.id,routed.resource.id,routed.resource.resourceId,routed.resource.provider,routed.routingProfile,JSON.stringify(routed.routingDecision),JSON.stringify({text:routed.text,reviewEvidence,executionGate,autoworkAcceptance:autoworkOutput.receipt||null,skillRoutingChain,latencyMs:routed.latencyMs,failures:routed.failures,resourceId:routed.resource.resourceId,routingProfile:routed.routingProfile,routingDecision:routed.routingDecision})]);
    await emitSkillEffectivenessObservations({
      job:j,
      skillContext:jobSkillContext,
      outcome:'completed',
      qualityVerified:executionGate?.pass===true||(autoworkOutput.accepted===true&&autoworkOutput.applicable===true),
      resource:routed.resource,
      durationMs:Math.max(0,Date.now()-skillUseStartedAt),
    });
    if(hadResourceWait)await event('RESOURCE_WAIT_RELEASED',{jobId:j.id,objectiveId:j.objective_id,employeeId:routed.resource.id,resourceId:routed.resource.resourceId,provider:routed.resource.provider,taskKind:j.kind||'ai'});
    await event('JOB_DONE',{jobId:j.id,objectiveId:j.objective_id,employeeId:routed.resource.id,resourceId:routed.resource.resourceId,provider:routed.resource.provider,taskKind:j.kind||'ai',profile:routed.routingProfile});
    await hotPathStage(j,'DONE');
  } catch(error) {
    const message=String(error?.message||error);
    const failures=Array.isArray(error?.failures)?error.failures:[];
    if(skillRoutingPreflight){
      const parkedSkillRouting=finalizeSkillRoutingPreflight(skillRoutingPreflight,{failures,unavailableReason:message});
      await event('SKILL_ROUTING_PARKED',{objectiveId:j.objective_id,...parkedSkillRouting});
    }
    if(j.capability==='pc_operator'){
      const current=(await pool.query('select attempts,max_attempts from tigeriq_jobs where id=$1',[j.id])).rows[0]||{};
      const attempts=Math.max(0,Number(current.attempts)||0);
      const maxAttempts=Math.max(1,Number(current.max_attempts)||2);
      const kind=String(error?.kind||'');
      if(OPENCLAW_RETRYABLE_JOB_KINDS.has(kind)&&attempts<maxAttempts){
        const nextAttemptAt=new Date(Date.now()+5000);
        await pool.query("update tigeriq_jobs set status='waiting_resource',failure=$2,lease_until=null,completed_at=null,next_attempt_at=$3 where id=$1",[j.id,JSON.stringify({message,kind,failures,retry:{attempts,maxAttempts,nextAttemptAt}}),nextAttemptAt]);
        await event('OPENCLAW_JOB_RETRY_QUEUED',{jobId:j.id,objectiveId:j.objective_id,employeeId:OPENCLAW_EMPLOYEE_ID,resourceId:OPENCLAW_RESOURCE_ID,provider:OPENCLAW_PROVIDER,taskKind:'pc_operator',kind,attempts,maxAttempts,nextAttemptAt});
        await hotPathStage(j,'WAITING_RESOURCE',{reason:kind||message.slice(0,120),attempts,maxAttempts,nextAttemptAt});
        return;
      }
    }
    let resourceWaitExhausted=null;
    const effectiveWaitProfile=effectiveCoreJobRoutingProfile(j);
    const busyCount=message==='NO_AI_RESOURCE_AVAILABLE'?await busyCapableResourceCount(j.capability,effectiveWaitProfile):0;
    const transientLocalWait=mayWaitAfterLocalFailure({profile:effectiveWaitProfile,message,failures,configuredLocalCount:busyCount});
    const targetedReviewWait=shouldWaitForTargetedReviewResource({job:j,message,failures});
    if(localInferenceBusy(error)||shouldWaitForBusyResource({message,failures,busyCapableCount:busyCount})||transientLocalWait||targetedReviewWait){
      const current=(await pool.query('select resource_wait_count,resource_wait_started_at from tigeriq_jobs where id=$1',[j.id])).rows[0]||{};
      const plan=resourceWaitPlan({waitCount:current.resource_wait_count,startedAt:current.resource_wait_started_at});
      if(plan.wait){
        const waitCode=localInferenceBusy(error)?'PC01_LOCAL_INFERENCE_BUSY':targetedReviewWait?'TARGET_REVIEWER_UNAVAILABLE':transientLocalWait?'LOCAL_TRANSIENT_INFERENCE_FAILURE':effectiveWaitProfile==='LOCAL'?'LOCAL_RESOURCE_TEMPORARILY_UNAVAILABLE':'TEMPORARY_RESOURCE_BUSY';
        const failure={code:waitCode,message,failures,resourceWait:{count:plan.count,delayMs:plan.delayMs,nextAttemptAt:plan.nextAttemptAt}};
        await pool.query("update tigeriq_jobs set status='waiting_resource',failure=$2,lease_until=null,completed_at=null,next_attempt_at=$3,resource_wait_count=$4,resource_wait_started_at=coalesce(resource_wait_started_at,now()) where id=$1",[j.id,JSON.stringify(failure),plan.nextAttemptAt,plan.count]);
        await event('RESOURCE_WAIT_QUEUED',{jobId:j.id,objectiveId:j.objective_id,taskKind:j.kind||'ai',reason:waitCode,targetWorker:j.objective_metadata?.targetWorker||null,busyCapableCount:busyCount,retryCount:plan.count,delayMs:plan.delayMs,nextAttemptAt:plan.nextAttemptAt});
        await hotPathStage(j,'WAITING_RESOURCE',{reason:waitCode,retryCount:plan.count,nextAttemptAt:plan.nextAttemptAt});
        return;
      }
      resourceWaitExhausted={retryCount:plan.count,maxRetries:RESOURCE_WAIT_MAX_RETRIES,ageMs:plan.ageMs};
    }
    // Persist bounded validation diagnostics, never raw model output or untrusted free text.
    const reviewValidation=j.kind==='github_review'&&message==='CORE_REVIEW_EVIDENCE_INVALID'
      ? {
          expectedHead:/^[a-f0-9]{7,64}$/.test(String(error?.detail?.expectedHead||''))?error.detail.expectedHead:null,
          targetHead:/^[a-f0-9]{7,64}$/.test(String(error?.detail?.targetHead||''))?error.detail.targetHead:null,
          decision:['PASS','CHANGES_REQUIRED'].includes(String(error?.detail?.decision||''))?error.detail.decision:null,
          markerPresent:error?.detail?.markerPresent===true,
          summaryPresent:error?.detail?.summaryPresent===true,
          findingsPresent:error?.detail?.findingsPresent===true,
        }:null;
    await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now(),next_attempt_at=null where id=$1",[j.id,JSON.stringify({message,failures,...(reviewValidation?{reviewValidation}:{})})]);
    if(reviewValidation)await event('GITHUB_CORE_REVIEW_EVIDENCE_DIAGNOSTIC',{objectiveId:j.objective_id,jobId:j.id,...reviewValidation});
    const blockedOutcome=/(?:NO_AI_RESOURCE_AVAILABLE|UNAVAILABLE|RATE_LIMIT|COOLDOWN)/i.test(message)?'blocked':'failed';
    await emitSkillEffectivenessObservations({
      job:j,
      skillContext:jobSkillContext,
      outcome:blockedOutcome,
      durationMs:Math.max(0,Date.now()-skillUseStartedAt),
      failureSignature:message.slice(0,180),
      retryBudgetExhausted:Boolean(resourceWaitExhausted),
      retryCount:resourceWaitExhausted?.retryCount||0,
      maxRetries:resourceWaitExhausted?.maxRetries||0,
    });
    await event('JOB_FAILED',{jobId:j.id,objectiveId:j.objective_id,taskKind:j.kind||'ai'});
    await hotPathStage(j,'FAILED',{reason:message.slice(0,180)});
  }
}
async function callManagerDecision(prompt,objectiveId){
  const jobId=`MGR-${objectiveId}`,starts=new Map();
  const localResource=resources.find(x=>x.id===CORE_MANAGER_EMPLOYEE_ID&&x.provider==='ollama')||null;
  return runBoundedManagerDecision({
    prompt,
    // The local brain must not depend on cloud NV API activation.
    // Fail closed with bounded retry/backoff if NV10 is unavailable.
    maxProviders:1,
    acquire:async excluded=>{
      if(!localResource||excluded.includes(localResource.id))return null;
      const otherResourceIds=resources.filter(x=>x.resourceId!==localResource.resourceId).map(x=>x.resourceId);
      const row=await claimResource('manager',jobId,otherResourceIds,{
        profile:'LOCAL',taskKind:'manager',preferredEmployeeId:CORE_MANAGER_EMPLOYEE_ID,
        employeeAllowlist:[CORE_MANAGER_EMPLOYEE_ID],
      });
      return row?localResource:null;
    },
    invoke:async(r,nextPrompt)=>{
      starts.set(r.id,Date.now());
      return r.provider==='ollama'?invokeLocalManager(nextPrompt,r.model):invokeProvider(r,nextPrompt);
    },
    onRetry:async(r,error)=>event('MANAGER_OUTPUT_RETRY',{objectiveId,jobId,employeeId:r.id,resourceId:r.resourceId,provider:r.provider,taskKind:'manager',kind:error?.code||error?.message||'invalid_response'}),
    onSuccess:async r=>markResourceSuccess(r,jobId,Math.max(0,Date.now()-(starts.get(r.id)||Date.now())),'RESOURCE_SUCCESS',true,{taskKind:'manager',profile:r.provider==='ollama'?'LOCAL':'AUTO'}),
    onFailure:async(r,error)=>localInferenceBusy(error)||isRetryableManagerOutputError(error)?releaseManagerOutputContractFailure(r,jobId,error):markResourceFailure(r,jobId,error,'RESOURCE_FAILURE',true,{taskKind:'manager',profile:r.provider==='ollama'?'LOCAL':'AUTO'}),
  });
}
async function githubFindAutonomousCodingHandoffIssue(spec){
  if(!spec?.marker||!GITHUB_TOKEN)throw new Error(!GITHUB_TOKEN?'GITHUB_TOKEN_MISSING':'CODING_HANDOFF_MARKER_MISSING');
  const q=`repo:${GITHUB_OWNER}/${GITHUB_REPO} is:issue in:body "${spec.marker}"`;
  const found=await fetchJson('https://api.github.com/search/issues?q='+encodeURIComponent(q)+'&per_page=20',{
    headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'User-Agent':'TigerIQ-Core-Coding-Handoff'},
  },10000);
  if(!found||found.incomplete_results===true||!Array.isArray(found.items)||Number(found.total_count||0)>20)throw new Error('CODING_HANDOFF_DEDUPE_UNVERIFIED');
  const matches=found.items.filter(issue=>!issue?.pull_request&&String(issue?.body||'').replace(/\r\n/g,'\n').split('\n').some(line=>line.trim()===spec.marker));
  if(matches.length>1)throw new Error('CODING_HANDOFF_MULTIPLE_CANONICAL_MATCHES');
  return matches[0]||null;
}
async function githubCreateAutonomousCodingHandoffIssue(spec){
  if(!GITHUB_TOKEN)throw new Error('GITHUB_TOKEN_MISSING');
  const url=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues`;
  return fetchJson(url,{
    method:'POST',
    headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'Content-Type':'application/json','User-Agent':'TigerIQ-Core-Coding-Handoff'},
    body:JSON.stringify({title:spec.title,body:spec.body}),
  },10000);
}
async function materializeManagerCodingHandoff(o,decision,currentPhase){
  const items=normalizeTerminalWorkItems(o.id,decision?.jobs||[]).filter(isCodingHandoff);
  if(!items.length)return {handled:false,issues:[]};
  const parentIssueNumber=Number(o?.metadata?.issueNumber||0);
  if(!Number.isInteger(parentIssueNumber)||parentIssueNumber<=0||o?.metadata?.source!=='github'){
    await event('AUTONOMOUS_CODING_GITHUB_CHILD_BLOCKED',{objectiveId:o.id,phaseIndex:currentPhase,reason:'GITHUB_PARENT_REQUIRED'});
    return {handled:true,blocked:true,issues:[]};
  }
  const issues=[];
  for(const item of items){
    const spec=buildAutonomousCodingHandoffWorkOrder({
      parentIssueNumber,parentObjectiveId:o.id,parentPriority:o.priority,item,
    });
    if(!spec){
      await pool.query("update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active'",[o.id,'Coding handoff blocked: invalid or ambiguous repository path scope']);
      await event('AUTONOMOUS_CODING_GITHUB_CHILD_BLOCKED',{objectiveId:o.id,phaseIndex:currentPhase,idempotencyKey:item.idempotencyKey,reason:'INVALID_REPOSITORY_PATH_SCOPE'});
      return {handled:true,blocked:true,issues};
    }
    let issue=await githubFindAutonomousCodingHandoffIssue(spec);
    const created=!issue;
    if(!issue)issue=await githubCreateAutonomousCodingHandoffIssue(spec);
    const issueNumber=Number(issue?.number||0);
    if(!issueNumber)throw new Error('CODING_HANDOFF_GITHUB_ISSUE_MISSING');
    issues.push({number:issueNumber,url:String(issue?.html_url||''),created,protectedScope:spec.protectedScope,idempotencyKey:item.idempotencyKey});
    await event(created?'AUTONOMOUS_CODING_GITHUB_CHILD_CREATED':'AUTONOMOUS_CODING_GITHUB_CHILD_REUSED',{
      objectiveId:o.id,phaseIndex:currentPhase,parentIssueNumber,issueNumber,issueUrl:String(issue?.html_url||''),
      idempotencyKey:item.idempotencyKey,scopeResourceKey:item.scopeResourceKey,protectedScope:spec.protectedScope,
    });
  }
  const revision=String(o?.metadata?.sourceRevision||'');
  await pool.query(
    "update tigeriq_objectives set manager_cycles=0,summary=$2,next_check_at='infinity'::timestamptz,metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerAwaitingAcceptanceRevision}',$3::jsonb,true),updated_at=now() where id=$1 and status='active'",
    [o.id,`coding GitHub child materialized: ${issues.map(x=>'#'+x.number).join(', ')}`,JSON.stringify(revision)],
  );
  return {handled:true,blocked:false,issues};
}

async function reconcileAutonomousHandoff(o){
  const handoff=o?.metadata?.handoff;
  if(handoff?.state!=='waiting_children')return false;
  const childIds=Array.isArray(handoff.childIds)?handoff.childIds.map(String).filter(Boolean):[];
  const rows=childIds.length?(await pool.query('select id,status,summary from tigeriq_objectives where id=any($1::text[])',[childIds])).rows:[];
  const state=evaluateChildObjectiveStates(childIds,rows);
  if(state.state==='waiting'){
    await pool.query("update tigeriq_objectives set summary=$2,next_check_at=now()+interval '5 seconds',updated_at=now() where id=$1",[o.id,`waiting for autonomous child work: ${state.completed.length}/${childIds.length} complete`]);
    return true;
  }
  if(state.state==='blocked'){
    await pool.query("update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1",[o.id,`autonomous child work blocked: ${state.blocked.join(', ')}`]);
    await event('AUTONOMOUS_HANDOFF_BLOCKED',{objectiveId:o.id,childIds,blockedChildIds:state.blocked,generationKey:handoff.generationKey||null});
    return true;
  }
  const completedGenerationKeys=[...new Set([...(Array.isArray(handoff.completedGenerationKeys)?handoff.completedGenerationKeys:[]),handoff.generationKey].filter(Boolean))];
  const codingItems=Array.isArray(handoff.codingItems)?handoff.codingItems:[];
  const next={...handoff,state:codingItems.length?'coding_handoff_ready':'children_completed',completedGenerationKeys,childResults:state.results,completedAt:nowIso()};
  if(codingItems.length){
    await pool.query("update tigeriq_objectives set status='blocked',metadata=jsonb_set(metadata,'{handoff}',$2::jsonb,true),summary=$3,updated_at=now() where id=$1",[o.id,JSON.stringify(next),'API child work complete; durable coding handoff requires the coding executor lane']);
    await event('AUTONOMOUS_CODING_HANDOFF_READY',{objectiveId:o.id,generationKey:handoff.generationKey||null,codingItems});
    return true;
  }
  await pool.query("update tigeriq_objectives set metadata=jsonb_set(metadata,'{handoff}',$2::jsonb,true),manager_cycles=0,summary=$3,next_check_at=now(),updated_at=now() where id=$1",[o.id,JSON.stringify(next),'autonomous child work complete; re-evaluating parent acceptance']);
  await event('AUTONOMOUS_HANDOFF_CHILDREN_COMPLETED',{objectiveId:o.id,childIds,generationKey:handoff.generationKey||null});
  return true;
}

async function persistTerminalHandoff(o,decision,currentPhase){
  const items=normalizeTerminalWorkItems(o.id,decision?.jobs||[]);
  if(!items.length)return {action:'none',items:[]};
  const generationKey=handoffGenerationKey(items);
  const previous=o?.metadata?.handoff||{};
  const completedGenerationKeys=Array.isArray(previous.completedGenerationKeys)?previous.completedGenerationKeys:[];
  if(completedGenerationKeys.includes(generationKey))return {action:'repeated_completed',items,generationKey};
  const apiItems=items.filter(item=>!isCodingHandoff(item));
  const codingItems=items.filter(isCodingHandoff);
  const childIds=apiItems.map(item=>item.childObjectiveId);
  const client=await pool.connect();
  try{
    await client.query('begin');
    for(const item of apiItems){
      const metadata={source:'autonomous_work_handoff',handoff:{parentObjectiveId:o.id,kind:item.kind,title:item.title,acceptance:item.acceptance,capability:item.capability,scopeResourceKey:item.scopeResourceKey,idempotencyKey:item.idempotencyKey,authorityClass:item.authorityClass}};
      await client.query("insert into tigeriq_objectives(id,objective,priority,status,summary,metadata) values($1,$2,$3,'active',$4,$5) on conflict(id) do nothing",[item.childObjectiveId,item.prompt,o.priority,`autonomous child of ${o.id}`,JSON.stringify(metadata)]);
    }
    const state=childIds.length?'waiting_children':'coding_handoff_ready';
    const handoff={state,generationKey,phaseIndex:currentPhase,childIds,codingItems,items,completedGenerationKeys,createdAt:nowIso()};
    if(childIds.length){
      await client.query("update tigeriq_objectives set metadata=jsonb_set(metadata,'{handoff}',$2::jsonb,true),summary=$3,next_check_at=now()+interval '5 seconds',updated_at=now() where id=$1",[o.id,JSON.stringify(handoff),`autonomous handoff created: ${childIds.length} API child work item(s)`]);
    }else{
      await client.query("update tigeriq_objectives set status='blocked',metadata=jsonb_set(metadata,'{handoff}',$2::jsonb,true),summary=$3,updated_at=now() where id=$1",[o.id,JSON.stringify(handoff),'durable coding handoff ready; awaiting coding executor lane']);
    }
    await client.query('commit');
    for(const item of apiItems)await event('AUTONOMOUS_CHILD_CREATED',{objectiveId:o.id,childObjectiveId:item.childObjectiveId,idempotencyKey:item.idempotencyKey,scopeResourceKey:item.scopeResourceKey,kind:item.kind});
    for(const item of codingItems)await event('AUTONOMOUS_CODING_HANDOFF_CREATED',{objectiveId:o.id,idempotencyKey:item.idempotencyKey,scopeResourceKey:item.scopeResourceKey,kind:item.kind,title:item.title,prompt:item.prompt,acceptance:item.acceptance,authorityClass:item.authorityClass});
    return {action:childIds.length?'waiting_children':'coding_handoff_ready',items,generationKey,childIds};
  }catch(error){await client.query('rollback');throw error;}finally{client.release();}
}

export function githubCoreReviewJobId(objectiveId=''){
  const normalized=String(objectiveId||'').trim().replace(/[^A-Za-z0-9._-]+/g,'-').slice(0,160);
  if(!normalized)throw new Error('CORE_REVIEW_OBJECTIVE_ID_REQUIRED');
  return `JOB-${normalized}-REVIEW`;
}

export function githubCoreReviewDisposition(job){
  if(!job)return {action:'queue',status:null};
  const status=String(job.status||'').toLowerCase();
  if(status==='done')return {action:'complete',status};
  if(status==='failed')return {action:'block',status};
  if(['queued','running','waiting_resource'].includes(status))return {action:'wait',status};
  return {action:'block',status:status||'unknown'};
}

export function githubReviewFormatRetryEligible({kind='',message='',resource={},attempts=0,maxAttempts=0,expectedHead=''}={}){
  const tier=String(resource?.costTier||'').toUpperCase();
  const used=Number(attempts),limit=Number(maxAttempts);
  return kind==='github_review'&&message==='CORE_REVIEW_EVIDENCE_INVALID'
    &&resource?.zeroOutOfPocket===true&&['FREE','LOCAL'].includes(tier)
    &&Number.isInteger(used)&&Number.isInteger(limit)&&used>=0&&used<limit
    &&/^[a-f0-9]{40}$/.test(String(expectedHead||''));
}
export function githubReviewRetryResourceExclusions(available=[],originalResourceId=''){
  const original=String(originalResourceId||'').trim();
  if(!original||!Array.isArray(available)||!available.some(r=>r?.resourceId===original))
    throw new Error('CORE_REVIEW_RETRY_RESOURCE_UNKNOWN');
  return available.map(r=>String(r?.resourceId||'')).filter(id=>id&&id!==original);
}
export function githubReviewFormatRetryPrompt(original='',expectedHead=''){
  const head=String(expectedHead||'').toLowerCase();
  if(!/^[a-f0-9]{40}$/.test(head))throw new Error('CORE_REVIEW_RETRY_HEAD_INVALID');
  return [
    String(original||''),
    '',
    'STRICT REVIEW FORMAT CORRECTION — ONE BOUNDED RETRY.',
    'Independently evaluate the exact same source evidence. Do not copy a prior model response or invent any facts.',
    'The previous response was rejected by the schema validator. This does NOT imply your decision should be PASS.',
    'If any review evidence is missing or insufficient, return CHANGES_REQUIRED with a specific reason.',
    'Your entire output must be exactly five plain-text lines, with no Markdown fences, prefix or suffix.',
    'Line 1 is literally [TIGERIQ_INDEPENDENT_REVIEW_V1]',
    'Line 2 begins REVIEW= and ends with exactly PASS or CHANGES_REQUIRED based on your review.',
    `Line 3 is literally TARGET_HEAD=${head}`,
    'Line 4 begins SUMMARY= followed by an original, nonempty concrete finding.',
    'Line 5 begins FINDINGS= followed by verifiable observations or NONE.',
    'Do not output placeholders or the text PASS|CHANGES_REQUIRED.',
  ].join('\n');
}

export function parseGithubCoreReviewEvidence(text,prompt=''){
  const raw=String(text||'').trim();
  const expected=String(prompt||'').match(/^TARGET_HEAD=([a-f0-9]{7,64})$/mi)?.[1]?.toLowerCase()||'';
  const decision=raw.match(/^REVIEW=(PASS|CHANGES_REQUIRED)$/mi)?.[1]?.toUpperCase()||'';
  const targetHead=raw.match(/^TARGET_HEAD=([a-f0-9]{7,64})$/mi)?.[1]?.toLowerCase()||'';
  const summary=raw.match(/^SUMMARY=(.+)$/mi)?.[1]?.trim().slice(0,600)||'';
  const findings=raw.match(/^FINDINGS=(.+)$/mi)?.[1]?.trim().slice(0,1800)||'';
  const valid=raw.includes('[TIGERIQ_INDEPENDENT_REVIEW_V1]')&&Boolean(expected)&&Boolean(decision)&&Boolean(targetHead)&&targetHead===expected&&Boolean(summary)&&Boolean(findings);
  if(!valid){
    const error=new Error('CORE_REVIEW_EVIDENCE_INVALID');
    error.kind='invalid_response';
    error.detail={
      expectedHead:expected||null,targetHead:targetHead||null,decision:decision||null,
      markerPresent:raw.includes('[TIGERIQ_INDEPENDENT_REVIEW_V1]'),
      summaryPresent:Boolean(summary),findingsPresent:Boolean(findings),
    };
    throw error;
  }
  return {schema:'TIGERIQ_INDEPENDENT_REVIEW_V1',decision,targetHead,summary,findings};
}

async function reconcileGithubCoreReviewObjective(o){
  if(o?.metadata?.source!=='github'||o?.metadata?.dispatchLane!=='CORE_REVIEW')return false;
  const jobId=githubCoreReviewJobId(o.id);
  const job=(await pool.query("select id,status,employee_id,resource_id,provider,result,failure from tigeriq_jobs where id=$1",[jobId])).rows[0]||null;
  const plan=githubCoreReviewDisposition(job);
  if(plan.action==='queue'){
    const prompt=[
      String(o.objective||''),
      '',
      'You are the explicitly assigned independent TigerIQ reviewer. Review ONLY the supplied GitHub evidence; do not invent missing evidence or perform source mutation.',
      'Return concise durable evidence containing exactly these fields on separate lines:',
      '[TIGERIQ_INDEPENDENT_REVIEW_V1]',
      'REVIEW=PASS|CHANGES_REQUIRED',
      'TARGET_HEAD=<exact reviewed head from supplied evidence>',
      'SUMMARY=<short finding>',
      'FINDINGS=<specific findings or NONE>',
      'If exact-head diff/check evidence is missing or inconsistent, REVIEW=CHANGES_REQUIRED and state the missing evidence.',
    ].join('\n');
    await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,max_attempts) values($1,$2,$3,$4,'review','github_review','queued',2) on conflict(id) do nothing",[jobId,o.id,`GitHub independent review ${o.metadata?.issueNumber||o.id}`,prompt]);
    await pool.query("update tigeriq_objectives set summary=$2,next_check_at=now()+interval '5 seconds',updated_at=now() where id=$1",[o.id,`direct CORE_REVIEW queued: ${jobId}`]);
    await event('GITHUB_CORE_REVIEW_JOB_MATERIALIZED',{objectiveId:o.id,jobId,issueNumber:o.metadata?.issueNumber||null,targetWorker:o.metadata?.targetWorker||null});
    return true;
  }
  if(plan.action==='wait'){
    await pool.query("update tigeriq_objectives set summary=$2,next_check_at=now()+interval '5 seconds',updated_at=now() where id=$1",[o.id,`direct CORE_REVIEW ${plan.status}: ${jobId}`]);
    return true;
  }
  if(plan.action==='complete'){
    const reviewer=String(job.employee_id||'UNKNOWN');
    const resource=String(job.resource_id||'UNKNOWN');
    const provider=String(job.provider||'UNKNOWN');
    const reviewEvidence=job.result?.reviewEvidence||null;
    const evidence=reviewEvidence?JSON.stringify(reviewEvidence):String(job.result?.text||'').trim().slice(0,4200);
    const decision=String(reviewEvidence?.decision||'').toUpperCase();
    const changesRequired=decision==='CHANGES_REQUIRED';
    const summary=`CORE_REVIEW ${changesRequired?'changes required':'completed'} by ${reviewer}/${provider}; resource=${resource}; job=${jobId}; evidence=${evidence||'EMPTY_REVIEW_EVIDENCE'}`.slice(0,5000);
    await pool.query("update tigeriq_objectives set status=$2,summary=$3,updated_at=now() where id=$1 and status='active'",[o.id,changesRequired?'blocked':'completed',summary]);
    await event(changesRequired?'GITHUB_CORE_REVIEW_CHANGES_REQUIRED':'GITHUB_CORE_REVIEW_COMPLETED',{objectiveId:o.id,jobId,employeeId:reviewer,resourceId:resource,provider,evidence:evidence.slice(0,1800),decision:decision||null});
    return true;
  }
  const failure=String(job?.failure?.message||job?.failure?.kind||`unexpected_status_${plan.status}`).slice(0,600);
  await pool.query("update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active'",[o.id,`CORE_REVIEW blocked; job=${jobId}; failure=${failure}`]);
  await event('GITHUB_CORE_REVIEW_BLOCKED',{objectiveId:o.id,jobId,status:plan.status||null,failure});
  return true;
}

async function reconcileCoreDirectPcOperatorObjectives(){
  const rows=(await pool.query(`select o.id as objective_id,o.metadata as objective_metadata,j.id as job_id,j.status,j.failure,j.result
    from tigeriq_objectives o
    join lateral (
      select id,status,failure,result
      from tigeriq_jobs
      where objective_id=o.id and capability='pc_operator'
      order by created_at desc
      limit 1
    ) j on true
    where o.status='active' and o.metadata->>'executionSurface'='PC_OPERATOR_DIRECT_LOCAL'
      and j.status in ('done','failed')
    order by o.created_at
    limit 20`)).rows;
  let reconciled=0;
  for(const row of rows){
    const done=row.status==='done';
    const reason=done?'job_done':String(row.failure?.kind||row.failure?.message||'terminal_failure').slice(0,300);
    const summary=done
      ? appendPublicEvidenceToSummary(`direct pc_operator completed locally; job=${row.job_id}`,row.result,row.objective_metadata?.publicEvidenceKeys||[])
      : `direct pc_operator failed; job=${row.job_id}; failure=${reason}`;
    const updated=await pool.query("update tigeriq_objectives set status=$2,summary=$3,updated_at=now() where id=$1 and status='active'",[row.objective_id,done?'completed':'blocked',summary]);
    if(updated.rowCount!==1)continue;
    reconciled++;
    await event(done?'OBJECTIVE_COMPLETE':'OBJECTIVE_BLOCKED',{
      objectiveId:row.objective_id,jobId:row.job_id,executionSurface:'PC_OPERATOR_DIRECT_LOCAL',reason
    });
    await event('PC_OPERATOR_DIRECT_OBJECTIVE_RECONCILED',{
      objectiveId:row.objective_id,jobId:row.job_id,terminalStatus:done?'completed':'blocked',reason
    });
  }
  return reconciled;
}

async function reconcileCoreOpenClawBoundedObjectives(){
  const rows=(await pool.query(`select o.id as objective_id,o.metadata as objective_metadata,j.id as job_id,j.status,j.employee_id,j.resource_id,j.provider,j.failure,j.result
    from tigeriq_objectives o
    join lateral (
      select id,status,employee_id,resource_id,provider,failure,result
      from tigeriq_jobs
      where objective_id=o.id and capability='pc_operator'
      order by created_at desc
      limit 1
    ) j on true
    where o.status='active' and o.metadata->>'executionSurface'='CORE_OPENCLAW_BOUNDED'
      and j.status in ('done','failed')
    order by o.created_at
    limit 20`)).rows;
  let reconciled=0;
  for(const row of rows){
    const done=row.status==='done';
    const reason=done?'job_done':String(row.failure?.kind||row.failure?.message||'terminal_failure').slice(0,300);
    const summary=done
      ? appendPublicEvidenceToSummary(`bounded pc_operator completed via ${row.employee_id||'NV06'}/${row.provider||'openclaw'}; job=${row.job_id}`,row.result,row.objective_metadata?.publicEvidenceKeys||[])
      : `bounded pc_operator failed; job=${row.job_id}; failure=${reason}`;
    const updated=await pool.query("update tigeriq_objectives set status=$2,summary=$3,updated_at=now() where id=$1 and status='active'",[row.objective_id,done?'completed':'blocked',summary]);
    if(updated.rowCount!==1)continue;
    reconciled++;
    await event(done?'OBJECTIVE_COMPLETE':'OBJECTIVE_BLOCKED',{
      objectiveId:row.objective_id,jobId:row.job_id,executionSurface:'CORE_OPENCLAW_BOUNDED',
      employeeId:row.employee_id||null,resourceId:row.resource_id||null,provider:row.provider||null,reason
    });
    await event('CORE_OPENCLAW_OBJECTIVE_RECONCILED',{
      objectiveId:row.objective_id,jobId:row.job_id,terminalStatus:done?'completed':'blocked',reason
    });
  }
  return reconciled;
}

async function reconcileStabilityV2Objective(o){
  const resourceScope=String(o?.metadata?.resourceScope||'');
  if(!isStabilityV2ResourceScope(resourceScope))return false;
  const rows=(await pool.query(`select id,title,capability,kind,status,employee_id,resource_id,provider,created_at,started_at,completed_at,failure,result
    from tigeriq_jobs where objective_id=$1 order by created_at,id`,[o.id])).rows;
  const plan=stabilityV2Plan({
    resourceScope,
    jobs:rows,
    nowMs:Date.now(),
    lastDeepAuditMs:lastDeepAudit,
    roundMinSpacingMs:300000,
    cadenceMs:CONTINUOUS_VERIFY_CADENCE_MS,
  });
  if(!plan.handled)return false;
  if(plan.action==='materialize'){
    const client=await pool.connect();
    const jobIds=[];
    try{
      await client.query('begin');
      for(const spec of plan.specs){
        const id=`STAB-${o.id}-R${spec.round}-B${spec.batch}-J${spec.ordinal}`;
        const inserted=await client.query(
          "insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,phase_index,max_attempts) values($1,$2,$3,$4,$5,'ai','queued',0,3) on conflict(id) do nothing",
          [id,o.id,spec.title,spec.prompt,spec.capability],
        );
        if(inserted.rowCount!==1)throw new Error('STABILITY_V2_BATCH_INSERT_CONFLICT');
        jobIds.push(id);
      }
      await client.query(
        "update tigeriq_objectives set summary=$2,next_check_at=now()+interval '5 seconds',updated_at=now(),metadata=jsonb_set(metadata,'{stabilityV2}',coalesce(metadata->'stabilityV2','{}'::jsonb)||$3::jsonb,true) where id=$1 and status='active'",
        [o.id,`stability v2 round ${plan.round} batch ${plan.batch} materialized`,JSON.stringify({state:'batch_running',round:plan.round,batch:plan.batch})],
      );
      await client.query('commit');
    }catch(error){
      await client.query('rollback');
      throw error;
    }finally{client.release();}
    for(const jobId of jobIds)await event('JOB_CREATED',{objectiveId:o.id,jobId,phaseIndex:0,stabilityV2:true,round:plan.round,batch:plan.batch});
    await event('STABILITY_V2_BATCH_MATERIALIZED',{objectiveId:o.id,round:plan.round,batch:plan.batch,capability:plan.capability,jobIds});
    return true;
  }
  if(plan.action==='wait'){
    const nextCheckAt=new Date(Math.max(Date.now()+1000,Number(plan.nextCheckAtMs)||Date.now()+5000));
    await pool.query(
      "update tigeriq_objectives set summary=$2,next_check_at=$3,updated_at=now(),metadata=jsonb_set(metadata,'{stabilityV2}',coalesce(metadata->'stabilityV2','{}'::jsonb)||$4::jsonb,true) where id=$1 and status='active'",
      [o.id,`stability v2 waiting: ${plan.reason}`,nextCheckAt,JSON.stringify({state:'waiting',reason:plan.reason,round:plan.round||null,batch:plan.batch||null,nextCheckAt:nextCheckAt.toISOString()})],
    );
    return true;
  }
  if(plan.action==='block'){
    await pool.query(
      "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now(),metadata=jsonb_set(metadata,'{stabilityV2}',coalesce(metadata->'stabilityV2','{}'::jsonb)||$3::jsonb,true) where id=$1 and status='active'",
      [o.id,`stability v2 fail-closed: ${plan.reason}`,JSON.stringify({state:'blocked',reason:plan.reason,round:plan.round||null,batch:plan.batch||null})],
    );
    await event('STABILITY_V2_BLOCKED',{objectiveId:o.id,reason:plan.reason,round:plan.round||null,batch:plan.batch||null,jobIds:plan.jobIds||[],providers:plan.providers||[]});
    return true;
  }
  if(plan.action==='complete'){
    await pool.query(
      "update tigeriq_objectives set summary=$2,next_check_at=now()+interval '1 day',updated_at=now(),metadata=jsonb_set(metadata,'{stabilityV2}',coalesce(metadata->'stabilityV2','{}'::jsonb)||$3::jsonb,true) where id=$1 and status='active'",
      [o.id,'stability v2 three rounds complete; awaiting durable live acceptance publication and independent final review',JSON.stringify({state:'rounds_complete',rounds:3,totalJobs:15})],
    );
    await event('STABILITY_V2_ROUNDS_COMPLETE',{objectiveId:o.id,rounds:3,totalJobs:15});
    return true;
  }
  return true;
}

async function reconcileFailedSafeAutoworkObjectives(){
  const rows=(await pool.query(`select o.id as objective_id,o.metadata as objective_metadata,j.id as job_id,j.failure
    from tigeriq_objectives o
    join lateral (
      select id,failure
      from tigeriq_jobs
      where objective_id=o.id and kind='github_api_autowork' and status='failed'
      order by completed_at desc nulls last,created_at desc
      limit 1
    ) j on true
    where o.status='active'
      and o.metadata->>'admissionMode'='SAFE_P1_P5_POLICY'
      and o.metadata->>'dispatchLane' in ('CORE_REASONING','CORE_REVIEW')
    order by o.updated_at
    limit 20`)).rows;
  let reconciled=0;
  for(const row of rows){
    const reason=String(row.failure?.message||row.failure?.kind||'CORE_AUTOWORK_FAILED').slice(0,300);
    const summary=`Core API auto-work failed after bounded routing; released to unclaimed backlog; job=${row.job_id}; reason=${reason}`;
    const updated=await pool.query(
      "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active'",
      [row.objective_id,summary]
    );
    if(updated.rowCount!==1)continue;
    reconciled++;
    await event('CORE_AUTOWORK_FALLBACK_RELEASED',{
      objectiveId:row.objective_id,jobId:row.job_id,reason,
      resourceScope:row.objective_metadata?.resourceScope||null,
      reconciliation:'periodic_failed_safe_autowork'
    });
  }
  return reconciled;
}

let ownerBacklogOrderCache={until:0,order:[]};
async function currentOwnerBacklogOrder(){
  if(Date.now()<ownerBacklogOrderCache.until)return ownerBacklogOrderCache.order;
  // Fail closed to existing priority ordering when GitHub cannot be read. Never expose token.
  let order=[];
  try{
    if(GITHUB_TOKEN){
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),2500);
      try{
        const response=await fetch(`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues/280`,{
          signal:controller.signal,headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'User-Agent':'TigerIQ-Core-Owner-Backlog'}
        });
        if(response.ok){const issue=await response.json();order=parseOwnerBacklogOrder(issue.body);}
      }finally{clearTimeout(timeout);}
    }
  }catch{}
  ownerBacklogOrderCache={until:Date.now()+60000,order};
  return order;
}
async function managerTick() {
  return withCoreManagerPgLock(pool, async () => {
  const ownerOrder=await currentOwnerBacklogOrder();
  const q=await pool.query(`select o.* from tigeriq_objectives o where o.status='active' and o.next_check_at<=now()
    and o.priority in ('P1','P2','P3','P4','P5')
    and coalesce(o.metadata->>'executionSurface','') not in ('CORE_OPENCLAW_BOUNDED','PC_OPERATOR_DIRECT_LOCAL','CORE_UI','MOBILE_WORKER')
    and not exists(select 1 from tigeriq_jobs j where j.objective_id=o.id and j.status=any($1::text[]))
    order by case o.priority when 'P1' then 1 when 'P2' then 2 when 'P3' then 3 when 'P4' then 4 when 'P5' then 5 else 6 end,
      case when o.metadata#>>'{handoff,state}'='waiting_children' then 1 else 0 end,o.created_at limit 500`,[MANAGER_PENDING_JOB_STATUSES]);
  const ranked=q.rows.map((objective,index)=>({objective,index,rank:objectiveBacklogRank(objective,ownerOrder)}))
    .sort((a,b)=>a.rank-b.rank||a.index-b.index);
  const o=ranked[0]?.objective; if(!o) return;
  if(await reconcileAutonomousHandoff(o)) return;
  if(await reconcileGithubCoreReviewObjective(o)) return;
  if(await reconcileStabilityV2Objective(o)) return;
  if(o.metadata?.admissionMode==='SAFE_P1_P5_POLICY'&&['CORE_REASONING','CORE_REVIEW'].includes(String(o.metadata?.dispatchLane||''))){
    const failedAutowork=(await pool.query(
      "select id,failure from tigeriq_jobs where objective_id=$1 and kind='github_api_autowork' and status='failed' order by completed_at desc nulls last,created_at desc limit 1",
      [o.id]
    )).rows[0]||null;
    if(failedAutowork){
      const reason=String(failedAutowork.failure?.message||failedAutowork.failure?.kind||'CORE_AUTOWORK_FAILED').slice(0,300);
      await pool.query(
        "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active'",
        [o.id,`Core API auto-work failed after bounded routing; released to unclaimed backlog; job=${failedAutowork.id}; reason=${reason}`]
      );
      await event('CORE_AUTOWORK_FALLBACK_RELEASED',{objectiveId:o.id,jobId:failedAutowork.id,reason,resourceScope:o.metadata?.resourceScope||null});
      return;
    }
  }
  const campaign=o.metadata?.campaign||null;
  const phases=Array.isArray(campaign?.phases)?campaign.phases:[];
  const currentPhase=Math.min(Math.max(Number(campaign?.currentPhase)||0,0),Math.max(0,phases.length-1));
  const latestManagerProgress=(await pool.query("select max(completed_at) as latest_terminal_at from tigeriq_jobs where objective_id=$1 and phase_index=$2 and status='done'",[o.id,currentPhase])).rows[0]?.latest_terminal_at||null;
  const terminalProgress=managerTerminalProgressPlan({
    latestTerminalAt:latestManagerProgress,
    observedTerminalAt:o.metadata?.managerLastObservedTerminalAt,
    managerCycles:o.manager_cycles,
  });
  if(terminalProgress.checkpoint){
    // Atomic compare-and-set: never consume a completion watermark without
    // also resetting its stale-cycle budget, or overwrite a newer watermark
    // written by another Core instance. No progress => no updated_at churn.
    const saved=await pool.query(
      "update tigeriq_objectives set metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerLastObservedTerminalAt}',to_jsonb($2::text),true),manager_cycles=case when $4::boolean then 0 else manager_cycles end,updated_at=case when $4::boolean then now() else updated_at end where id=$1 and status='active' and (metadata->>'managerLastObservedTerminalAt') is not distinct from $3::text",
      [o.id,terminalProgress.observedAt,o.metadata?.managerLastObservedTerminalAt??null,terminalProgress.progressed],
    );
    // Stale workers must not run an unguarded manager decision after another
    // instance consumed the same progress or terminalized the objective.
    if(saved.rowCount!==1)return;
    o.metadata={...o.metadata,managerLastObservedTerminalAt:terminalProgress.observedAt};
  }
  // Deterministic, evidence-bound campaign progression: a valid completed worker
  // receipt must not depend on the local Manager eventually saying "complete".
  // This runs before the no-progress manager-cycle guard, with a phase CAS.
  if(phases.length && latestManagerProgress){
    const phase=phases[currentPhase];
    const proofId=campaignEvidenceJobId(o.id,currentPhase);
    const proof=(await pool.query(
      "select id,objective_id,phase_index,kind,status,prompt,result,employee_id,resource_id,provider,completed_at,attempts,max_attempts from tigeriq_jobs where id=$1 and objective_id=$2",
      [proofId,o.id],
    )).rows[0]||null;
    if(!proof){
      const proofGoal=`Verify campaign phase ${currentPhase+1}/${phases.length}: ${phase.title}. Task: ${phase.prompt}. Only claim completion when the listed acceptance is evidenced.`;
      const phaseCapability=campaignPhaseCapability(phase);
      const packet=compileTaskPrompt({
        taskId:proofId,objectiveId:o.id,
        sourceRevision:String(o.metadata?.sourceRevision||o.metadata?.source_revision||o.updated_at||o.id),
        capability:phaseCapability,
        goal:proofGoal,
        contextRefs:[`objective:${o.id}`,`campaign-phase:${currentPhase+1}`],
        allowedScope:['read/analyze the authorized phase only','no repository or production mutation'],
        steps:[proofGoal],
        acceptance:[phase.acceptance||`Produce concrete evidence that phase ${currentPhase+1} is complete.`],
        evidenceRequired:['An observable source, test or artifact proving the phase acceptance.'],
      });
      const currentPhaseDone=(await pool.query(
        "select id from tigeriq_jobs where objective_id=$1 and phase_index=$2 and status='done' and id<>$3 order by completed_at desc nulls last limit 4",
        [o.id,currentPhase,proofId],
      )).rows.map(item=>String(item.id||'')).filter(Boolean);
      const explicitRefs=explicitJobRefsFromText([phase.prompt,phase.acceptance].filter(Boolean).join('\n'),{maxRefs:8})
        .filter(id=>id!==proofId);
      const proofReferencedJobIds=[...new Set([...currentPhaseDone,...explicitRefs])].slice(0,4);
      let proofPrompt=packet.prompt;
      let proofReceiptCount=0;
      if(proofReferencedJobIds.length){
        const proofReferencedJobs=(await pool.query(
          "select id,title,phase_index,kind,status,employee_id,resource_id,provider,completed_at,result from tigeriq_jobs where id=any($1::text[]) and status='done' limit 8",
          [proofReferencedJobIds],
        )).rows;
        proofReceiptCount=proofReferencedJobs.length;
        const proofContext=referencedJobEvidenceContext({jobIds:proofReferencedJobIds,jobs:proofReferencedJobs});
        if(proofContext)proofPrompt=repairCampaignReviewPrompt(packet.prompt,proofContext).prompt;
      }
      const inserted=await pool.query(
        "insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,phase_index,routing_profile) values($1,$2,$3,$4,$5,'compiled_campaign',$6,$7) on conflict(id) do nothing",
        [proofId,o.id,`Phase ${currentPhase+1} verification: ${phase.title}`.slice(0,200),proofPrompt.slice(0,12000),phaseCapability,currentPhase,objectiveJobRoutingProfile(o.metadata)],
      );
      if(inserted.rowCount===1){
        await event('CAMPAIGN_PHASE_VERIFICATION_QUEUED',{objectiveId:o.id,jobId:proofId,phaseIndex:currentPhase,phaseCount:phases.length});
        if(proofReceiptCount>0)await event('CAMPAIGN_PHASE_REFERENCED_EVIDENCE_ATTACHED',{objectiveId:o.id,jobId:proofId,phaseIndex:currentPhase,referencedJobIds:proofReferencedJobIds,receiptCount:proofReceiptCount});
      }
      return;
    }
    if(proof.status==='done'){
      const verified=verifyCampaignPhaseReceipt(proof,{
        objectiveId:o.id,phaseIndex:currentPhase,
        acceptance:phase.acceptance||`Produce concrete evidence that phase ${currentPhase+1} is complete.`,
      });
      if(!verified.accepted){
        const reason=`campaign evidence rejected: ${verified.code}`;
        const denied=await pool.query(
          "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$3",
          [o.id,reason,currentPhase],
        );
        if(denied.rowCount===1)await event('CAMPAIGN_PHASE_VERIFICATION_REJECTED',{objectiveId:o.id,jobId:proofId,phaseIndex:currentPhase,reason:verified.code});
        return;
      }
      if(currentPhase<phases.length-1){
        const checkpoint={...makePhaseCheckpoint({currentPhase,phases,summary:`Verified by ${proofId}`}),jobId:proofId,employeeId:proof.employee_id,resourceId:proof.resource_id};
        const advanced=await pool.query(
          `update tigeriq_objectives set metadata=jsonb_set(jsonb_set(metadata,'{campaign,currentPhase}',to_jsonb($2::int),true),'{campaign,checkpoints}',coalesce(metadata#>'{campaign,checkpoints}','[]'::jsonb)||$3::jsonb,true),
            manager_cycles=0,summary=$4,next_check_at=now(),updated_at=now()
            where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$5
            and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')=''
            and (metadata->>'sourceRevision') is not distinct from $6::text
            and exists(select 1 from tigeriq_jobs j where j.id=$7 and j.objective_id=$1 and j.status='done')`,
          [o.id,currentPhase+1,JSON.stringify([checkpoint]),`verified phase ${currentPhase+1}/${phases.length}; continuing automatically`,currentPhase,o.metadata?.sourceRevision??null,proofId],
        );
        if(advanced.rowCount===1){
          await event('CAMPAIGN_PHASE_COMPLETED',{objectiveId:o.id,phaseIndex:currentPhase,nextPhaseIndex:currentPhase+1,checkpoint,verifiedEvidenceJobId:proofId});
          await event('CAMPAIGN_PHASE_ADVANCED',{objectiveId:o.id,phaseIndex:currentPhase+1,phaseCount:phases.length});
        }
        return;
      }
      const reviewCheckpoint={...makePhaseCheckpoint({currentPhase,phases,summary:`Verified by ${proofId}`}),jobId:proofId,employeeId:proof.employee_id,resourceId:proof.resource_id};
      const reviewIndependence=campaignReviewIndependence({
        phases,
        checkpoints:[...(Array.isArray(o.metadata?.campaign?.checkpoints)?o.metadata.campaign.checkpoints:[]),reviewCheckpoint],
      });
      if(!reviewIndependence.accepted){
        const summary=`campaign review independence rejected: ${reviewIndependence.code}`;
        const denied=await pool.query(
          "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$3",
          [o.id,summary,currentPhase],
        );
        if(denied.rowCount===1)await event('CAMPAIGN_REVIEW_INDEPENDENCE_REJECTED',{objectiveId:o.id,jobId:proofId,phaseIndex:currentPhase,...reviewIndependence});
        return;
      }
      const finalGate=objectiveCompletionGate(o.metadata||{});
      if(!finalGate.allow){
        const summary=`final campaign verified but release/acceptance gate pending: ${finalGate.reason}`;
        const wait=managerAcceptancePausePlan({source:o.metadata?.source,sourceRevision:o.metadata?.sourceRevision,gate:finalGate});
        if(wait.park){
          await pool.query("update tigeriq_objectives set manager_cycles=0,summary=$2,next_check_at='infinity'::timestamptz,metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerAwaitingAcceptanceRevision}',$3::jsonb,true),updated_at=now() where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$4 and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')=''",[o.id,summary,JSON.stringify(wait.revision),currentPhase]);
        }else{
          await pool.query("update tigeriq_objectives set summary=$2,next_check_at=now()+interval '1 minute',updated_at=now() where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$3",[o.id,summary,currentPhase]);
        }
        await event('CAMPAIGN_FINAL_COMPLETION_GATE_PENDING',{objectiveId:o.id,jobId:proofId,reason:finalGate.reason});
        return;
      }
      const finalCheckpoint={...makePhaseCheckpoint({currentPhase,phases,summary:`Verified by ${proofId}`}),jobId:proofId,employeeId:proof.employee_id,resourceId:proof.resource_id};
      const finished=await pool.query(
        `update tigeriq_objectives
         set status='completed',
             summary=$2,
             metadata=jsonb_set(metadata,'{campaign,checkpoints}',coalesce(metadata#>'{campaign,checkpoints}','[]'::jsonb)||$3::jsonb,true),
             updated_at=now()
         where id=$1
           and status='active'
           and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$4
           and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')=''
           and (metadata->>'sourceRevision') is not distinct from $5::text
           and exists(select 1 from tigeriq_jobs j where j.id=$6 and j.objective_id=$1 and j.status='done')`,
        [o.id,`verified all ${phases.length} campaign phases; final receipt ${proofId}`,JSON.stringify([finalCheckpoint]),currentPhase,o.metadata?.sourceRevision??null,proofId],
      );
      if(finished.rowCount===1)await event('OBJECTIVE_COMPLETE',{objectiveId:o.id,jobId:proofId,phaseIndex:currentPhase,phaseCount:phases.length,checkpoint:finalCheckpoint,mode:'deterministic_verified_receipt'});
      return;
    }
    if(proof.status==='failed'){
      if(Number(proof.attempts)<Number(proof.max_attempts)){
        await pool.query("update tigeriq_jobs set status='queued',employee_id=null,resource_id=null,provider=null,lease_until=null,started_at=null,completed_at=null where id=$1 and status='failed' and attempts<max_attempts",[proofId]);
        await event('CAMPAIGN_PHASE_EVIDENCE_REQUEUED',{objectiveId:o.id,jobId:proofId,phaseIndex:currentPhase});
      }else{
        const blocked=await pool.query(
          "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$3",
          [o.id,`campaign verification failed after bounded attempts: ${proofId}`,currentPhase],
        );
        if(blocked.rowCount===1)await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,jobId:proofId,reason:'campaign_evidence_exhausted'});
      }
      return;
    }
    // A queued, leased or waiting evidence job is authoritative; no extra work.
    return;
  }
  const managerGuard=managerCycleGuard({managerCycles:o.manager_cycles,progressed:terminalProgress.progressed,maxCycles:MANAGER_STALL_CYCLE_LIMIT});
  if(managerGuard.reset){
    o.manager_cycles=0;
    await event('MANAGER_PROGRESS_CYCLE_RESET',{objectiveId:o.id,phaseIndex:currentPhase,previousCycles:managerGuard.currentCycles,latestTerminalAt:latestManagerProgress});
  }
  if(managerGuard.blocked){await pool.query("update tigeriq_objectives set status='blocked',summary='manager cycle safety limit reached',updated_at=now() where id=$1",[o.id]);await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,phaseIndex:currentPhase,reason:'manager_cycle_limit',mode:'consecutive_no_progress',maxCycles:managerGuard.maxCycles});return;}
  // Two unchanged Manager decisions without a worker receipt end this
  // attempt. If a child is still queued/leased/running, do not pre-empt it.
  // A blocked objective leaves other eligible objectives to the normal queue.
  if(managerGuard.effectiveCycles>=2){
    const childrenRow=(await pool.query(
      "select count(*) filter (where status not in ('done','failed'))::int as active, count(*) filter (where status='done')::int as completed from tigeriq_jobs where objective_id=$1 and phase_index=$2",
      [o.id,currentPhase],
    )).rows[0]||{};
    const activeChildren=Number(childrenRow.active)||0;
    const completedChildren=Number(childrenRow.completed)||0;
    const idlePlan=managerIdleStepStopPlan({
      consecutiveNoProgressDecisions:managerGuard.effectiveCycles,activeChildren,completedChildren,
      source:o.metadata?.source,sourceRevision:o.metadata?.sourceRevision,limit:2,
    });
    if(idlePlan.action==='wait'){
      await pool.query(
        "update tigeriq_objectives set next_check_at=now()+interval '30 seconds' where id=$1 and status='active' and (metadata->>'sourceRevision') is not distinct from $2::text",
        [o.id,o.metadata?.sourceRevision??null],
      );
      return;
    }
    if(idlePlan.action==='park'){
      const parked=await pool.query(
        "update tigeriq_objectives set manager_cycles=0,summary=$2,next_check_at='infinity'::timestamptz,metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerAwaitingAcceptanceRevision}',$3::jsonb,true),updated_at=now() where id=$1 and status='active' and (metadata->>'sourceRevision') is not distinct from $4::text and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and not exists(select 1 from tigeriq_jobs j where j.objective_id=$1 and j.phase_index=$5 and j.status not in ('done','failed')) and exists(select 1 from tigeriq_jobs j where j.objective_id=$1 and j.phase_index=$5 and j.status='done')",
        [o.id,'Core child done; awaiting source-verified acceptance or material revision',JSON.stringify(o.metadata?.sourceRevision),o.metadata?.sourceRevision??null,currentPhase],
      );
      if(parked.rowCount===1)await event('OBJECTIVE_AWAITING_CHILD_ACCEPTANCE',{objectiveId:o.id,phaseIndex:currentPhase,completedChildren,sourceRevision:o.metadata?.sourceRevision});
      return;
    }
    if(idlePlan.action==='block'){
      const stopped=await pool.query(
        "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active' and (metadata->>'sourceRevision') is not distinct from $3::text and not exists(select 1 from tigeriq_jobs j where j.objective_id=$1 and j.phase_index=$4 and j.status not in ('done','failed'))",
        [o.id,MANAGER_NO_PROGRESS_BLOCK_SUMMARY,o.metadata?.sourceRevision??null,currentPhase],
      );
      if(stopped.rowCount===1)await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,phaseIndex:currentPhase,reason:'no_progress_decision_budget_exhausted',maxCycles:2});
      return;
    }
  }
  const history=(await pool.query("select title,status,employee_id,resource_id,provider,result,failure from tigeriq_jobs where objective_id=$1 and phase_index=$2 order by created_at desc limit 8",[o.id,currentPhase])).rows;
  const priorCampaignJobs=currentPhase>0?(await pool.query(
    "select id,title,phase_index,kind,status,employee_id,resource_id,provider,completed_at,result from tigeriq_jobs where objective_id=$1 and phase_index=$2 and status='done' order by case when kind='compiled_campaign' then 0 else 1 end,completed_at desc nulls last limit 6",
    [o.id,currentPhase-1],
  )).rows:[];
  const campaignPriorContext=campaignPriorEvidenceContext({
    currentPhase,
    checkpoints:campaign?.checkpoints||[],
    jobs:priorCampaignJobs,
  });
  const goal=currentCampaignGoal(o.objective,phases,currentPhase);
  let historyContext={text:'[]',metrics:{itemsIn:0,itemsOut:0,bytesBefore:0,bytesAfter:2,budgetBytes:8000,headroomBytes:2000,effectiveBudgetBytes:6000,droppedCount:0,truncatedCount:0,reductionBytes:0}};
  try{historyContext=buildManagerHistoryContext(history);}catch(error){await event('CONTEXT_GATEWAY_FAIL_SAFE',{objectiveId:o.id,phaseIndex:currentPhase,error:String(error?.message||error).slice(0,180)});}
  await event('CONTEXT_GATEWAY_BUILT',{objectiveId:o.id,phaseIndex:currentPhase,...historyContext.metrics});
  let skillContext={skills:[],totalChars:0,contextBlock:'',evidence:[],skipped:[]};
  try {
    skillContext=matchAndLoadSkills(focusedSkillRoutingText(goal));
    if(skillContext.evidence.length){
      await event('SKILL_CONTEXT_LOADED',{objectiveId:o.id,skillIds:skillContext.evidence.map(x=>x.id),bytes:skillContext.totalChars});
    }
    if(skillContext.skipped.length){
      await event('SKILL_CONTEXT_SKIPPED',{objectiveId:o.id,skipped:skillContext.skipped.map(x=>({id:x.id,reason:x.reason}))});
    }
  } catch(error) {
    await event('SKILL_REGISTRY_REJECTED',{objectiveId:o.id,reason:String(error?.message||error).slice(0,180)});
    skillContext={skills:[],totalChars:0,contextBlock:'',evidence:[],skipped:[]};
  }
  const handoffContext=o.metadata?.handoff?.state==='children_completed'?`Completed autonomous child work: ${JSON.stringify(o.metadata.handoff.childResults||[]).slice(0,6000)}`:'';
  const isFinalCampaignPhase=phases.length>0&&currentPhase===phases.length-1;
  const terminalHandoffInstruction=isFinalCampaignPhase?'FINAL CAMPAIGN PHASE: when status=complete, jobs must contain ONLY additional NEXT work still required to satisfy the overall goal. Use [CODING] prefix in the title only for repository/source mutation; other next work is API/research/review/general. Every next-work prompt must include SCOPE: <resource-or-domain> and ACCEPTANCE: <observable completion>. If no further work is required, return jobs: [].':'';
  const basePrompt=`You are TigerIQ AI Manager. Goal: ${goal}\nRecent work for this phase: ${historyContext.text}\nPrior verified campaign handoff: ${campaignPriorContext||'none'}\n${handoffContext}\n${terminalHandoffInstruction}\nDecide the next useful work. Return ONLY JSON: {"status":"continue|complete|blocked","summary":"short","jobs":[{"title":"short","prompt":"standalone task instruction","capability":"general|reasoning|review|pc_operator","acceptance":["observable criterion"],"evidence_required":["required proof"],"scope":["authorized resource/domain"]}]}. On the CPU-local Manager, plan at most ONE job per decision; use compact JSON with short fields, then plan more only after real terminal evidence. The safety and independent-review requirements are unchanged. Return at most one job. Every non-pc_operator job MUST include at least one concrete acceptance criterion and one evidence_required item. Prefer independent useful work. Read-only constraints such as NO_CODE_CHANGE, NO_PC01_SHELL, NO_DIRECT_MAIN, and NO_PRODUCTION_RELEASE do not forbid normal Core general/reasoning/review jobs; they only forbid the named mutation or execution surface. When the Goal explicitly requests live Core AI validation, create bounded read-only AI jobs when eligible healthy resources exist. Use status=blocked only for a real unsatisfied dependency, resource, or safety gate. Repository implementation/coding is GitHub-only; never create coding jobs for PC01 Core. If the next useful work requires repository/source mutation, return that job with a title beginning exactly [CODING], put SCOPE: <comma-separated repository path prefixes> and ACCEPTANCE: <observable result> in its prompt; Core will materialize a GitHub child instead of running it as compiled AI. Never request paid services, Production/Main release, credential/security changes, destructive actions or reboot. When prior verified campaign handoff is present, review or verification work must carry its concrete receipt/evidence into the standalone job prompt; current-phase history being empty is not proof that prior evidence is missing. For a campaign, status=complete means the CURRENT PHASE acceptance is achieved; Core will automatically advance to the next phase. Do not wait for Owner/chat between phases.`;
  const prompt=appendSkillContextToPrompt(basePrompt,skillContext.contextBlock);
  // Read before the async Manager call. A GitHub evidence/revision update
  // during inference must invalidate any later terminal decision or evidence park.
  const managerCompletionGateSnapshot=JSON.stringify([
    o.metadata?.sourceRevision??null,
    o.metadata?.dependencyGateRequired??null,o.metadata?.dependencyGatePass??null,
    o.metadata?.liveAcceptanceRequired??null,o.metadata?.liveAcceptancePass??null,
    o.metadata?.liveAcceptanceRevision??null,o.metadata?.finalReviewRequired??null,
    o.metadata?.finalReviewPass??null,o.metadata?.finalReviewRevision??null,
  ]);
  try {
    const routed=await callManagerDecision(prompt,o.id);
    if(routed.exhausted===true){
      // Provider/resource exhaustion is transport backoff, not a manager
      // decision without accepted child progress. Keep the counters separate so
      // two timeouts cannot trip the two-decision stall guard before retry #3.
      const exhaustionRetries=Math.max(0,Math.trunc(Number(o.metadata?.managerExhaustionRetries)||0));
      const retryPlan=managerExhaustionRetryPlan({managerCycles:exhaustionRetries,maxCycles:30});
      const summary=String(routed.decision?.summary||'manager decision exhausted after bounded retry/failover').slice(0,2000);
      if(retryPlan.retry){
        const retryCommitted=await pool.query(
          "update tigeriq_objectives set summary=$2,updated_at=now(),next_check_at=now()+($3::text||' milliseconds')::interval,metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerExhaustionRetries}',to_jsonb($4::int),true) where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and (metadata->>'sourceRevision') is not distinct from $5::text",
          [o.id,summary,String(retryPlan.delayMs),retryPlan.nextCycle,o.metadata?.sourceRevision??null],
        );
        if(retryCommitted.rowCount!==1)return;
        o.metadata={...(o.metadata||{}),managerExhaustionRetries:retryPlan.nextCycle};
        await event('MANAGER_EXHAUSTED_RETRY_QUEUED',{objectiveId:o.id,phaseIndex:currentPhase,retryCount:retryPlan.nextCycle,delayMs:retryPlan.delayMs,failureCount:Array.isArray(routed.failures)?routed.failures.length:0});
        return;
      }
      const exhaustedCommitted=await pool.query(
        "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now(),metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerExhaustionRetries}',to_jsonb($3::int),true) where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and (metadata->>'sourceRevision') is not distinct from $4::text",
        [o.id,'manager exhaustion retry budget exhausted',retryPlan.nextCycle,o.metadata?.sourceRevision??null],
      );
      if(exhaustedCommitted.rowCount!==1)return;
      await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,phaseIndex:currentPhase,reason:retryPlan.reason,retryCount:retryPlan.nextCycle});
      return;
    }
    const decision=routed.decision;
    // The manager model may return after GitHub intake has parked, blocked or
    // superseded this objective. Never write a stale decision over that state.
    const decisionCommitted=await pool.query(
      "update tigeriq_objectives set manager_cycles=manager_cycles+1,summary=$2,updated_at=now(),next_check_at=now()+interval '5 seconds',metadata=coalesce(metadata,'{}'::jsonb)-'managerExhaustionRetries' where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and (metadata->>'sourceRevision') is not distinct from $3::text",
      [o.id,String(decision.summary||'').slice(0,2000),o.metadata?.sourceRevision??null],
    );
    if(decisionCommitted.rowCount!==1)return;
    if(!phases.length){
      const codingHandoff=await materializeManagerCodingHandoff(o,decision,currentPhase);
      if(codingHandoff.handled)return;
    }
    const doneJobs=history.filter(x=>x.status==='done').length;
    if(campaignNeedsEvidence({status:decision.status,phases,doneJobs})){
      const phase=phases[currentPhase]; const id=campaignEvidenceJobId(o.id,currentPhase);
      const phaseCapability=campaignPhaseCapability(phase);
      const evidenceGoal=[
        `Execute campaign phase ${currentPhase+1}/${phases.length}: ${phase.title}.`,
        `Task: ${phase.prompt}`,
      ].join('\n');
      const compiledEvidence=compileTaskPrompt({
        taskId:id,
        objectiveId:o.id,
        sourceRevision:String(o.metadata?.sourceRevision||o.metadata?.source_revision||o.updated_at||o.id),
        capability:phaseCapability,
        skillIds:skillContext.evidence.map(x=>x.id),
        goal:evidenceGoal,
        contextRefs:[`objective:${o.id}`,`campaign-phase:${currentPhase+1}`],
        allowedScope:['read/analyze only the authorized campaign phase context','no repository mutation'],
        steps:[evidenceGoal],
        acceptance:[phase.acceptance||`Produce concrete evidence that phase ${currentPhase+1} is complete.`],
        evidenceRequired:['Concrete observations, identifiers, tests, sources, or artifacts that prove the acceptance criterion.'],
      });
      const inserted=await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,phase_index,routing_profile) values($1,$2,$3,$4,$5,'compiled_campaign',$6,$7) on conflict(id) do nothing",[id,o.id,`Phase ${currentPhase+1} evidence: ${phase.title}`.slice(0,200),compiledEvidence.prompt.slice(0,12000),phaseCapability,currentPhase,objectiveJobRoutingProfile(o.metadata)]);
      if(inserted.rowCount===0){
        const existing=(await pool.query('select status,attempts,max_attempts from tigeriq_jobs where id=$1 and objective_id=$2 and phase_index=$3',[id,o.id,currentPhase])).rows[0];
        if(existing?.status==='failed'&&Number(existing.attempts)<Number(existing.max_attempts)){await pool.query("update tigeriq_jobs set status='queued',employee_id=null,resource_id=null,provider=null,lease_until=null,started_at=null,completed_at=null where id=$1",[id]);await event('CAMPAIGN_PHASE_EVIDENCE_REQUEUED',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase});return;}
        if(existing?.status==='failed'){await pool.query("update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1",[o.id,`phase ${currentPhase+1}/${phases.length} evidence exhausted`]);await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase,reason:'phase_evidence_exhausted'});return;}
        await event('CAMPAIGN_PHASE_EVIDENCE_ALREADY_EXISTS',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase,status:existing?.status||'unknown'});return;
      }
      await pool.query("update tigeriq_objectives set summary=$2,next_check_at=now()+interval '5 seconds',updated_at=now() where id=$1",[o.id,`phase ${currentPhase+1}/${phases.length} completion rejected: no DONE job evidence; evidence job created`]);
      await event('CAMPAIGN_PHASE_COMPLETE_REJECTED_NO_EVIDENCE',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase});
      await event('JOB_CREATED',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase});
      return;
    }
    const transition=campaignTransition({status:decision.status,currentPhase,phases});
    if(transition.action==='blocked'){
      const blocked=await pool.query(
        "update tigeriq_objectives set status='blocked',updated_at=now() where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and jsonb_build_array(metadata->'sourceRevision',metadata->'dependencyGateRequired',metadata->'dependencyGatePass',metadata->'liveAcceptanceRequired',metadata->'liveAcceptancePass',metadata->'liveAcceptanceRevision',metadata->'finalReviewRequired',metadata->'finalReviewPass',metadata->'finalReviewRevision')=$2::jsonb",
        [o.id,managerCompletionGateSnapshot],
      );
      if(blocked.rowCount!==1)return;
      await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,phaseIndex:currentPhase});return;
    }
    if(transition.action==='complete'){
      if(phases.length){
        const handoff=await persistTerminalHandoff(o,decision,currentPhase);
        if(handoff.action==='waiting_children'||handoff.action==='coding_handoff_ready')return;
        if(handoff.action==='repeated_completed')await event('AUTONOMOUS_HANDOFF_DEDUPED_COMPLETE',{objectiveId:o.id,generationKey:handoff.generationKey,phaseIndex:currentPhase});
      }
      const completionGate=objectiveCompletionGate(o.metadata||{});
      if(!completionGate.allow){
        const summary=completionGate.reason==='final_review_pending'
          ? 'completion pending trusted independent final review for current source revision'
          : 'completion pending durable LIVE_ACCEPTANCE_PASS for current source revision';
        const wait=managerAcceptancePausePlan({
          source:o.metadata?.source,
          sourceRevision:o.metadata?.sourceRevision,
          gate:completionGate,
        });
        if(wait.park){
          // Active for evidence reconciliation, but not runnable by AI Manager
          // until GitHub intake sees accepted proof or a new source revision.
          const parked=await pool.query(
            "update tigeriq_objectives set manager_cycles=0,summary=$2,next_check_at='infinity'::timestamptz,metadata=jsonb_set(coalesce(metadata,'{}'::jsonb),'{managerAwaitingAcceptanceRevision}',$3::jsonb,true),updated_at=now() where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and jsonb_build_array(metadata->'sourceRevision',metadata->'dependencyGateRequired',metadata->'dependencyGatePass',metadata->'liveAcceptanceRequired',metadata->'liveAcceptancePass',metadata->'liveAcceptanceRevision',metadata->'finalReviewRequired',metadata->'finalReviewPass',metadata->'finalReviewRevision')=$4::jsonb",
            [o.id,summary,JSON.stringify(wait.revision),managerCompletionGateSnapshot],
          );
          if(parked.rowCount!==1)return;
          await event('OBJECTIVE_COMPLETION_WAITING_EVIDENCE',{objectiveId:o.id,phaseIndex:currentPhase,sourceRevision:wait.revision,reason:wait.reason});
        }else{
          // Non-GitHub/missing-revision objectives have no proven watcher.
          // The post-decision update already charged one manager cycle.
          // Delay the next attempt without double-charging that same decision.
          const delayed=await pool.query(
            "update tigeriq_objectives set summary=$2,next_check_at=now()+interval '1 minute',updated_at=now() where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and jsonb_build_array(metadata->'sourceRevision',metadata->'dependencyGateRequired',metadata->'dependencyGatePass',metadata->'liveAcceptanceRequired',metadata->'liveAcceptancePass',metadata->'liveAcceptanceRevision',metadata->'finalReviewRequired',metadata->'finalReviewPass',metadata->'finalReviewRevision')=$3::jsonb",
            [o.id,summary,managerCompletionGateSnapshot],
          );
          if(delayed.rowCount!==1)return;
          await event('OBJECTIVE_COMPLETION_RETRY_BOUNDED',{objectiveId:o.id,phaseIndex:currentPhase,reason:completionGate.reason});
        }
        return;
      }
      const finished=await pool.query(
        "update tigeriq_objectives set status='completed',updated_at=now() where id=$1 and status='active' and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and jsonb_build_array(metadata->'sourceRevision',metadata->'dependencyGateRequired',metadata->'dependencyGatePass',metadata->'liveAcceptanceRequired',metadata->'liveAcceptancePass',metadata->'liveAcceptanceRevision',metadata->'finalReviewRequired',metadata->'finalReviewPass',metadata->'finalReviewRevision')=$2::jsonb",
        [o.id,managerCompletionGateSnapshot],
      );
      if(finished.rowCount!==1)return;
      await event('OBJECTIVE_COMPLETE',{objectiveId:o.id,phaseIndex:currentPhase,phaseCount:phases.length||1});
      return;
    }
    if(transition.action==='advance'){
      const checkpoint=makePhaseCheckpoint({currentPhase,phases,summary:decision.summary});
      const advanced=await pool.query(`update tigeriq_objectives
        set metadata=jsonb_set(jsonb_set(metadata,'{campaign,currentPhase}',to_jsonb($2::int),true),'{campaign,checkpoints}',coalesce(metadata#>'{campaign,checkpoints}','[]'::jsonb)||$3::jsonb,true),
            manager_cycles=0,summary=$4,next_check_at=now(),updated_at=now()
        where id=$1 and status='active' and coalesce((metadata#>>'{campaign,currentPhase}')::int,0)=$5 and coalesce(metadata->>'managerAwaitingAcceptanceRevision','')='' and jsonb_build_array(metadata->'sourceRevision',metadata->'dependencyGateRequired',metadata->'dependencyGatePass',metadata->'liveAcceptanceRequired',metadata->'liveAcceptancePass',metadata->'liveAcceptanceRevision',metadata->'finalReviewRequired',metadata->'finalReviewPass',metadata->'finalReviewRevision')=$6::jsonb`,
        [o.id,transition.nextPhase,JSON.stringify([checkpoint]),`phase ${currentPhase+1}/${phases.length} complete; continuing to phase ${transition.nextPhase+1}/${phases.length}`,currentPhase,managerCompletionGateSnapshot]);
      if(advanced.rowCount===1){await event('CAMPAIGN_PHASE_COMPLETED',{objectiveId:o.id,phaseIndex:currentPhase,nextPhaseIndex:transition.nextPhase,checkpoint});await event('CAMPAIGN_PHASE_ADVANCED',{objectiveId:o.id,phaseIndex:transition.nextPhase,phaseCount:phases.length});}
      return;
    }
    let pcOperatorOrdinal=0;
    for(const spec of decision.jobs){
      if(!spec?.title||!spec?.prompt) continue;
      const capability=['general','reasoning','review','pc_operator'].includes(spec.capability)?spec.capability:'general';
      const title=String(spec.title).slice(0,200);
      const rawPrompt=String(spec.prompt).slice(0,12000);
      let referencedReviewContext='';
      if(capability==='review'&&!campaignPriorContext){
        const referencedJobIds=explicitJobRefsFromText(rawPrompt);
        if(referencedJobIds.length){
          const referencedJobs=(await pool.query(
            "select id,title,phase_index,kind,status,employee_id,resource_id,provider,completed_at,result from tigeriq_jobs where id=any($1::text[]) and status='done' limit 8",
            [referencedJobIds],
          )).rows;
          referencedReviewContext=referencedJobEvidenceContext({jobIds:referencedJobIds,jobs:referencedJobs});
          if(referencedReviewContext)await event('REFERENCED_JOB_EVIDENCE_ATTACHED',{
            objectiveId:o.id,
            phaseIndex:currentPhase,
            jobIds:referencedJobIds,
            receiptCount:referencedJobs.length,
          });
        }
      }
      const trustedReviewContext=campaignPriorContext||referencedReviewContext;
      const campaignReviewPrompt=capability==='review'&&trustedReviewContext
        ? `${rawPrompt.slice(0,1800)}\n\nAUTHORIZED PRIOR CAMPAIGN HANDOFF:\n${trustedReviewContext}`.slice(0,4200)
        : rawPrompt;
      const id=capability==='pc_operator'?pcOperatorJobId(o.id,currentPhase,pcOperatorOrdinal++):`JOB-${randomUUID()}`;
      const promptText=capability==='pc_operator'?rawPrompt:compileTaskPrompt({
        taskId:id,
        objectiveId:o.id,
        sourceRevision:String(o.metadata?.sourceRevision||o.metadata?.source_revision||o.updated_at||o.id),
        capability,
        skillIds:skillContext.evidence.map(x=>x.id),
        goal:campaignReviewPrompt,
        contextRefs:[`objective:${o.id}`,`phase:${currentPhase}`,...(currentPhase>0?[`campaign-prior-phase:${currentPhase-1}`]:[])],
        allowedScope:Array.isArray(spec.scope)?spec.scope:(spec.scope?[String(spec.scope)]:['Only the resource/domain explicitly described by this task.']),
        steps:[campaignReviewPrompt],
        acceptance:Array.isArray(spec.acceptance)&&spec.acceptance.length?spec.acceptance:(spec.acceptance?[String(spec.acceptance)]:[`Complete task "${title}" with an observable, evidence-backed result.`]),
        evidenceRequired:Array.isArray(spec.evidence_required)&&spec.evidence_required.length?spec.evidence_required:(spec.evidence_required?[String(spec.evidence_required)]:['At least one concrete evidence item supporting the claimed result.']),
      }).prompt.slice(0,12000);
      if(capability==='pc_operator'&&objectiveJobRoutingProfile(o.metadata)==='LOCAL'){
        await event('MANAGER_LOCAL_OBJECTIVE_PC_OPERATOR_DENIED',{objectiveId:o.id,phaseIndex:currentPhase,title});
        continue;
      }
      if(capability==='pc_operator'){
        const inserted=await pool.query('insert into tigeriq_jobs(id,objective_id,title,prompt,capability,phase_index,max_attempts) values($1,$2,$3,$4,$5,$6,2) on conflict(id) do nothing',[id,o.id,title,promptText,capability,currentPhase]);
        if(inserted.rowCount===0){
          const existing=(await pool.query('select status,attempts,max_attempts from tigeriq_jobs where id=$1',[id])).rows[0]||{};
          await event('OPENCLAW_JOB_DEDUPED',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase,status:existing.status||'unknown',attempts:Number(existing.attempts)||0,maxAttempts:Number(existing.max_attempts)||2});
          continue;
        }
      }else{
        const identity=managerLogicalJobIdentity({objectiveId:o.id,phaseIndex:currentPhase,title});
        const existing=(await pool.query(
          'select id,status,attempts,max_attempts from tigeriq_jobs where objective_id=$1 and phase_index=$2 and lower(trim(title))=$3 order by created_at desc limit 1',
          [identity.objectiveId,identity.phaseIndex,identity.normalizedTitle],
        )).rows[0]||null;
        const disposition=managerJobMaterializationDecision(existing?.status);
        if(disposition.action==='dedupe'){
          await event('MANAGER_JOB_DEDUPED',{objectiveId:o.id,jobId:existing.id,phaseIndex:currentPhase,title,capability,status:existing.status||'unknown',reason:disposition.reason});
          continue;
        }
        if(disposition.action==='block'){
          const stopped=await pool.query(
            "update tigeriq_objectives set status='blocked',summary=$2,updated_at=now() where id=$1 and status='active' and (metadata->>'sourceRevision') is not distinct from $3::text",
            [o.id,FAILED_LOGICAL_JOB_BLOCK_SUMMARY,o.metadata?.sourceRevision??null],
          );
          if(stopped.rowCount===1)await event('OBJECTIVE_BLOCKED',{objectiveId:o.id,jobId:existing.id,phaseIndex:currentPhase,reason:disposition.reason});
          return;
        }
        await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,phase_index,routing_profile) values($1,$2,$3,$4,$5,'compiled_ai',$6,$7)",[id,o.id,title,promptText,capability,currentPhase,objectiveJobRoutingProfile(o.metadata)]);
      }
      await event('JOB_CREATED',{objectiveId:o.id,jobId:id,phaseIndex:currentPhase});
    }
  } catch(error){await pool.query("update tigeriq_objectives set summary=$2,next_check_at=now()+interval '1 minute',updated_at=now() where id=$1",[o.id,`manager error: ${String(error?.message||error).slice(0,500)}`]);await event('MANAGER_ERROR',{objectiveId:o.id,phaseIndex:currentPhase});}
  });
}
function publicStatus(r){
  if(!r.enabled) return 'DISABLED';
  // Historical NV07 canary rows may still carry WAIT_KEY when opt-in is off.
  // Antigravity uses a user-bound CLI session, never a standalone API key.
  // Report the not-yet-verified runtime as OFFLINE; do not admit routing.
  if(r.employee_id==='NV07'&&r.provider==='antigravity'&&r.credential_state==='WAIT_KEY')return 'OFFLINE';
  if(r.credential_state==='WAIT_KEY') return 'WAIT_KEY';
  if(r.current_job_id||r.work_state==='BUSY') return 'BUSY';
  if(r.health_state==='RATE_LIMITED') return 'RATE_LIMITED';
  if(r.health_state==='ERROR') return 'ERROR';
  if(r.health_state==='OFFLINE') return 'OFFLINE';
  if(r.work_state==='ON_DEMAND') return 'ON_DEMAND';
  if(r.health_state==='ONLINE') return 'IDLE';
  return 'READY';
}
async function publicJobEvidence(jobId){
  const row=(await pool.query(`select j.id,j.objective_id,j.kind,j.status,j.prompt,j.result,j.employee_id,j.resource_id,j.completed_at,o.metadata as objective_metadata
    from tigeriq_jobs j
    left join tigeriq_objectives o on o.id=j.objective_id
    where j.id=$1
    limit 1`,[jobId])).rows[0]||null;
  if(!row)return null;
  if(row.kind==='github_api_autowork'&&row.status==='done'&&row.result?.autoworkAcceptance?.code==='GITHUB_AUTOWORK_SOURCE_OUTPUT_ACCEPTED'){
    const provenance=(await pool.query(`select type,job_id,employee_id,resource_id,data from tigeriq_events
      where job_id=$1 and type in ('HOTPATH_STAGE','RESOURCE_SUCCESS','JOB_DONE') order by seq asc limit 100`,[jobId])).rows;
    row.nativeAuditEvents=provenance;
    const identity=r04IndependentReviewIdentity(row);
    if(identity){
      row.r04FactualReview=(await pool.query(`select id,status,capability,kind,employee_id,resource_id,completed_at,result
        from tigeriq_jobs where id=$1 limit 1`,[identity.reviewJobId])).rows[0]||null;
    }
  }
  return buildPublicJobEvidenceRecord(row);
}

async function reconcileNativeR04IndependentReview(){
  const source=(await pool.query(`select j.id,j.objective_id,j.kind,j.status,j.prompt,j.result,j.employee_id,j.resource_id,j.completed_at,o.metadata as objective_metadata
    from tigeriq_jobs j
    left join tigeriq_objectives o on o.id=j.objective_id
    where j.kind='github_api_autowork'
      and j.status='done'
      and j.result->'autoworkAcceptance'->>'code'='GITHUB_AUTOWORK_SOURCE_OUTPUT_ACCEPTED'
      and j.result->'autoworkAcceptance'->>'resourceScope' like 'TIGERIQ_CORE_NATIVE_R04_Q01_Q14_5144%'
    order by j.completed_at desc nulls last
    limit 1`)).rows[0]||null;
  const identity=r04IndependentReviewIdentity(source);
  if(!source||!identity)return {state:'NO_ACCEPTED_R04_SOURCE'};
  const reviewPrompt=buildR04IndependentReviewPrompt(source);
  if(!reviewPrompt)return {state:'R04_REVIEW_CONTEXT_UNAVAILABLE',sourceJobId:source.id};
  const metadata={
    source:'internal_r04_independent_factual_review',
    sourceJobId:source.id,
    sourceOutputSha256:identity.sourceOutputSha256,
    resourceScope:'TIGERIQ_CORE_NATIVE_R04_Q01_Q14_5144_INDEPENDENT_FACTUAL_REVIEW',
    finalReviewImplementerEmployeeIds:[String(source.employee_id||'').trim().toUpperCase()].filter(Boolean),
    finalReviewImplementerResourceIds:[String(source.resource_id||'').trim()].filter(Boolean),
  };
  await pool.query(`insert into tigeriq_objectives(id,objective,priority,status,summary,metadata)
    values($1,$2,'P1','active',$3,$4::jsonb)
    on conflict(id) do nothing`,[
      identity.reviewObjectiveId,
      'Independently fact-check native R04 Q01-Q14 source output against its exact authoritative source context.',
      'R04 independent factual review pending',
      JSON.stringify(metadata),
    ]);
  await pool.query(`insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,max_attempts)
    values($1,$2,$3,$4,'review','github_review','queued',2)
    on conflict(id) do nothing`,[
      identity.reviewJobId,identity.reviewObjectiveId,
      'Independent factual review for native R04 Q01-Q14',reviewPrompt,
    ]);
  const review=(await pool.query(`select id,status,capability,kind,employee_id,resource_id,completed_at,result,attempts,max_attempts
    from tigeriq_jobs where id=$1 limit 1`,[identity.reviewJobId])).rows[0]||null;
  if(!review)return {state:'R04_REVIEW_JOB_MISSING',sourceJobId:source.id};
  if(review.status==='failed'&&Number(review.attempts||0)<Number(review.max_attempts||2)){
    await pool.query("update tigeriq_jobs set status='queued',employee_id=null,resource_id=null,provider=null,result=null,failure=null,lease_until=null,started_at=null,completed_at=null,next_attempt_at=null where id=$1 and status='failed'",[identity.reviewJobId]);
    return {state:'R04_REVIEW_REQUEUED',sourceJobId:source.id,reviewJobId:identity.reviewJobId};
  }
  if(review.status!=='done')return {state:'R04_REVIEW_PENDING',sourceJobId:source.id,reviewJobId:identity.reviewJobId};
  const accepted=verifiedR04IndependentFactualReview(source,review);
  const terminalState=accepted?'completed':'blocked';
  const terminalSummary=accepted
    ? 'Independent factual review PASS for canonical R04 source output'
    : 'Independent factual review did not PASS; source output remains unaccepted';
  const closed=await pool.query("update tigeriq_objectives set status=$2,summary=$3,updated_at=now() where id=$1 and status='active'",[identity.reviewObjectiveId,terminalState,terminalSummary]);
  if(closed.rowCount===1){
    await event(accepted?'R04_INDEPENDENT_FACTUAL_REVIEW_ACCEPTED':'R04_INDEPENDENT_FACTUAL_REVIEW_REJECTED',{
      objectiveId:identity.reviewObjectiveId,jobId:identity.reviewJobId,sourceJobId:source.id,
      sourceOutputSha256:identity.sourceOutputSha256,reviewerEmployeeId:review.employee_id||null,
    });
  }
  return {state:accepted?'R04_REVIEW_ACCEPTED':'R04_REVIEW_REJECTED',sourceJobId:source.id,reviewJobId:identity.reviewJobId};
}
async function liveStatusSnapshot(){
  const sharedLeases=await activeSharedResourceLeases(pool);
  const leaseByResource=indexSharedResourceLeases(sharedLeases);
  const resources=(await pool.query("select employee_id,resource_id,provider,credential_state,health_state,work_state,current_job_id,last_seen_at,cooldown_until,enabled from tigeriq_ai_resources where enabled=true order by employee_id nulls last,resource_id")).rows.map(row=>{
    const lease=leaseByResource.get(String(row.resource_id||''))||null;
    const r=lease?{...row,current_job_id:lease.work_id,work_state:'BUSY'}:row;
    return {
      employee_id:r.employee_id,
      resource_id:r.resource_id,
      provider:r.provider,
      status:publicStatus(r),
      current_job_id:r.current_job_id,
      last_seen_at:r.last_seen_at,
      cooldown_until:r.cooldown_until,
      shared_lease_lane:lease?.lane||null,
      shared_lease_role:lease?.role||null,
      shared_lease_work_id:lease?.work_id||null,
      shared_lease_until:lease?.lease_until||null,
      live_job:lease?`${lease.role} · ${lease.work_id}`:null,
    };
  });
  const jobs=(await pool.query("select id,title,status,employee_id,resource_id,provider,started_at,completed_at from tigeriq_jobs where status in ('running','queued') order by created_at desc limit 40")).rows;
  return {ok:true,core:{pid:process.pid,uptimeSec:Math.floor(process.uptime()),time:nowIso()},resources,jobs,sharedLeases:projectPublicSharedLeases(sharedLeases)};
}

async function snapshot(){
  const {workforce,workforceMeta}=await refreshRegistryWorkforce();
  const sharedLeases=await activeSharedResourceLeases(pool);
  const leaseByResource=indexSharedResourceLeases(sharedLeases);
  const base=(await pool.query('select * from tigeriq_ai_resources where enabled=true order by employee_id nulls last,resource_id')).rows.map(row=>{
    const lease=leaseByResource.get(String(row.resource_id||''))||null;
    return lease?{...row,current_job_id:lease.work_id,work_state:'BUSY',shared_lease_lane:lease.lane,shared_lease_role:lease.role,shared_lease_work_id:lease.work_id,shared_lease_until:lease.lease_until}:row;
  });
  const failures=(await pool.query(`select distinct on(resource_id) resource_id,ts,type,data from tigeriq_events where resource_id is not null and type in ('RESOURCE_FAILURE','RESOURCE_PROBE_FAIL') order by resource_id,seq desc`)).rows;
  const failureMap=new Map(failures.map(x=>[x.resource_id,x]));
  const callStats=(await pool.query(`select resource_id,count(*) filter(where type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK'))::int as ok,count(*) filter(where type in ('RESOURCE_FAILURE','RESOURCE_PROBE_FAIL'))::int as fail from tigeriq_events where resource_id is not null and ts>=now()-interval '24 hours' and type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK','RESOURCE_FAILURE','RESOURCE_PROBE_FAIL') group by resource_id`)).rows;
  const statMap=new Map(callStats.map(x=>[x.resource_id,x]));
  const rr=normalizeRuntimeResources(base,workforce).map(x=>{
    const f=failureMap.get(x.resource_id),st=statMap.get(x.resource_id)||{ok:0,fail:0};
    const lease=leaseByResource.get(String(x.resource_id||''))||null;
    return {
      ...x,
      ...(lease?{current_job_id:lease.work_id,work_state:'BUSY'}:{}),
      quota_state:normalizeQuota(x.quota_state||{}),
      status:lease?'BUSY':publicStatus(x),
      last_error:f?.data?.kind||f?.data?.message||null,
      last_error_at:f?.ts||null,
      calls_success_24h:Number(st.ok||0),
      calls_failure_24h:Number(st.fail||0),
      shared_lease_lane:lease?.lane||null,
      shared_lease_role:lease?.role||null,
      shared_lease_work_id:lease?.work_id||null,
      shared_lease_until:lease?.lease_until||null,
      live_job:lease?`${lease.role} · ${lease.work_id}`:null,
    };
  });
  // Mobile workers pair into the native mobile device table, not the generic AI
  // provider resource table. Show real presence without granting dispatch rights.
  const mobileWorkers=projectMobileWorkerPresence((await pool.query(
    "select employee_id,provider,agent_version,last_seen_at,revoked from tigeriq_mobile_devices where revoked=false order by last_seen_at desc nulls last limit 100"
  )).rows);
  const objectives=(await pool.query("select id,objective,priority,status,summary,manager_cycles,metadata,updated_at from tigeriq_objectives order by created_at desc limit 20")).rows;
  const rawJobs=(await pool.query("select id,objective_id,title,capability,kind,status,employee_id,resource_id,provider,routing_profile,routing_decision,phase_index,attempts,created_at,started_at,lease_until,completed_at,result from tigeriq_jobs order by created_at desc limit 40")).rows;
  const jobs=rawJobs.map(({result,...row})=>({...row,result_summary:projectCoreExecutionResult(result)}));
  const events=(await pool.query("select seq,ts,type,objective_id,job_id,employee_id,resource_id,task_kind,data from tigeriq_events order by seq desc limit 80")).rows;
  const telemetry=(await pool.query(`select ts,employee_id,resource_id,task_kind,type,(data->>'latencyMs')::int as latency_ms from tigeriq_events where ts>=now()-interval '24 hours' and type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK') and data ? 'latencyMs' order by ts asc limit 500`)).rows;
  const performanceByTask=(await pool.query(`select resource_id,coalesce(task_kind,'general') as task_kind,count(*) filter(where type in ('RESOURCE_SUCCESS','RESOURCE_PROBE_OK'))::int as success,count(*) filter(where type in ('RESOURCE_FAILURE','RESOURCE_PROBE_FAIL'))::int as failure,count(*) filter(where type='ROUTING_RETRY')::int as retries,count(*) filter(where type='ROUTING_FAILOVER')::int as failovers,round(avg((data->>'latencyMs')::numeric) filter(where data ? 'latencyMs'))::int as avg_latency_ms from tigeriq_events where resource_id is not null and ts>=now()-interval '7 days' group by resource_id,coalesce(task_kind,'general') order by resource_id,task_kind`)).rows;
  const routingDecisions=(await pool.query("select seq,ts,job_id,employee_id,resource_id,task_kind,data from tigeriq_events where type='ROUTING_DECISION' order by seq desc limit 20")).rows;
  return {ok:true,core:{host:HOST,port:PORT,pid:process.pid,uptimeSec:Math.floor(process.uptime()),time:nowIso()},integrations:{surfsense:await surfSenseHealth(),openclaw:{...(await probeOpenClawGateway()),workerActivated:openClawResourceActivated()},github:githubTransportSnapshot(),entire:await entireHealth()},resources:rr,mobileWorkers,workforce,workforceMeta,objectives,jobs,jobOutcomeSummary:summarizeCoreJobEvidence(jobs),events,telemetry,sharedLeases:projectPublicSharedLeases(sharedLeases),apiDoctor:await apiDoctorTelemetry(),routing:{profiles:ROUTING_PROFILE_LABELS,routingDecisions,performanceByTask}};
}

let workOrdersCache={at:0,value:{ok:false,updatedAt:null,items:[]}};
function issueField(body,key){const m=String(body||'').match(new RegExp('^'+key+'=([^\\r\\n]+)','m'));return m?.[1]?.trim()||''}
function isSystemIssue(issue,body=''){
  const title=String(issue?.title||'').toUpperCase();
  const scope=issueField(body,'RESOURCE_SCOPE').toUpperCase();
  const labels=(issue.labels||[]).map(x=>String(x?.name||x).toUpperCase());
  return /\[(CENTRAL|REGISTRY|STATE|POLICY|SYSTEM|QUẢN TRỊ|ĐIỀU PHỐI)\]/.test(title)
      || /(?:^|_)(CENTRAL|REGISTRY|POLICY|SYSTEM)(?:_|$)/.test(scope)
      || labels.some(x=>x.includes('SYSTEM')||x.includes('CENTRAL')||x.includes('POLICY'));
}
function issueBucket(issue){
  const body=String(issue.body||'');
  const state=issueField(body,'CURRENT_STATE').toUpperCase();
  const labels=(issue.labels||[]).map(x=>String(x?.name||x).toUpperCase());
  if(issue.state==='closed') return closedWorkOrderBucket(issue,workOrderChecklistSteps(body).steps);
  if(/BLOCK/.test(state)||labels.some(x=>x.includes('BLOCK'))) return 'BLOCKED';
  if(isSystemIssue(issue,body)) return 'HỆ THỐNG';
  if(/OWNER_REVIEW_REQUIRED|WAIT_OWNER|CHỜ ANH SƠN/.test(state)||(/OWNER_ACCEPTANCE_REQUIRED=true/i.test(body)&&/OWNER_ACCEPTED=false/i.test(body)&&/REVIEW|VERIFY|LIVE/i.test(state))) return 'CHỜ ANH SƠN';
  if(/(?<!NOT_)\b(?:REVIEW|RÀ SOÁT)\b/.test(state)) return 'RÀ SOÁT';
  if(!/\bNOT_(?:EXECUTING|WORKING)\b/.test(state) && /\b(?:WORKING|IMPLEMENTING|EXECUTING|ACTIVE)\b/.test(state)) return 'ĐANG LÀM';
  return 'CẦN XỬ LÝ';
}
function issuePriority(issue){const labels=(issue.labels||[]).map(x=>String(x?.name||x));return labels.find(x=>/^P[0-2]$/i.test(x))?.toUpperCase()||String(issue.title||'').match(/\[(P[0-2])\]/i)?.[1]?.toUpperCase()||'—'}
function issueOwner(issue){const body=String(issue.body||'');for(const key of ['PRIMARY_EMPLOYEE','ASSIGNED_EXECUTOR','MUTATION_OWNER']){const v=issueField(body,key);if(v&&v!=='NONE'&&v!=='AUTO')return v}return issue.assignee?.login||issue.assignees?.[0]?.login||'—'}
async function githubWorkOrders(){
  const now=Date.now();
  if(now-workOrdersCache.at<30000) return workOrdersCache.value;
  if(!GITHUB_TOKEN){const value={ok:false,updatedAt:nowIso(),reason:'GITHUB_TOKEN_MISSING',items:[]};workOrdersCache={at:now,value};return value}
  try{
    const {items:raw,sourceScope}=await collectGithubWorkOrderIssues({
      fetchPage:async(state,page)=>{
        const u=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues?state=${state}&per_page=100&sort=updated&direction=desc&page=${page}`;
        return fetchJson(u,{headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'User-Agent':'TigerIQ-Core-API-Health'}},5000);
      },
    });
    const items=raw.map(x=>{
      const body=String(x.body||'');
      const checklist=workOrderChecklistSteps(body);
      const checkedCount=checklist.steps.filter(s=>s.checked).length;
      const totalCount=checklist.steps.length;
      const progressPercent=totalCount>0?Math.round((checkedCount/totalCount)*100):null;
      const completion=sourceCompletionDiagnostic(x);
      return {
        number:x.number,
        title:String(x.title||''),
        priority:issuePriority(x),
        state:x.state,
        bucket:x.state==='closed'?(completion.completionVerified?'HOÀN THÀNH':completion.historyClassification?.label??'ĐÓNG KHÁC'):issueBucket(x),
        completionSyncState:completion.state,
        completionVerified:completion.completionVerified,
        historyClassification:completion.historyClassification,
        completionMissing:x.state==='closed'?completion.missing:[],
        owner:issueOwner(x),
        workKind:isSystemIssue(x,body)?'SYSTEM':'WORK',
        currentStep:issueField(body,'CURRENT_STEP')||null,
        nextAction:issueField(body,'NEXT_ACTION')||null,
        resourceScope:issueField(body,'RESOURCE_SCOPE')||null,
        checklistInventory:workOrderChecklistInventory(body),
        progressSteps:checklist.steps,
        progressCompleted:checkedCount,
        progressTotal:totalCount,
        progressPercent,
        updated_at:x.updated_at,
        html_url:x.html_url
      };
    });
    const value={ok:sourceScope.openComplete&&sourceScope.closedHistoryComplete,updatedAt:nowIso(),sourceScope,reason:sourceScope.openComplete&&sourceScope.closedHistoryComplete?null:'GITHUB_ISSUE_PAGE_LIMIT_REACHED',items};
    workOrdersCache={at:now,value};
    return value;
  }catch(error){
    const value={ok:false,updatedAt:nowIso(),reason:String(error?.message||error).slice(0,120),items:workOrdersCache.value.items||[]};
    workOrdersCache={at:now,value};
    return value;
  }
}
let apiHealthProjectionCache={at:0,value:null};async function apiHealthWorkProjection(){const now=Date.now();if(apiHealthProjectionCache.value&&now-apiHealthProjectionCache.at<5000)return{ok:true,projection:apiHealthProjectionCache.value,cached:true};try{const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),3500);let raw;try{const r=await fetch('http://127.0.0.1:8801/status',{headers:{accept:'application/json'},signal:controller.signal,cache:'no-store'});if(!r.ok)throw new Error('LIVE_BRIDGE_HTTP_'+r.status);raw=await r.json()}finally{clearTimeout(timer)}const base=sanitizeRuntimePayload(raw);const projection=await buildWorkSections(base);apiHealthProjectionCache={at:now,value:projection};return{ok:true,projection,cached:false}}catch(error){if(apiHealthProjectionCache.value)return{ok:true,projection:{...apiHealthProjectionCache.value,workProjection:{...(apiHealthProjectionCache.value.workProjection||{}),stale:true,reason:String(error?.message||error).slice(0,120)}},cached:true,stale:true};return{ok:false,reason:String(error?.message||error).slice(0,160),projection:null}}}


/* Owner P0: API Health is the canonical PC01 view, independent of Vercel.
   Work projection combines PC01 runtime with GitHub evidence locally.
   Do not claim verified progress when the local evidence is stale/unavailable. */
async function apiHealthLiveWorkProjection(){
  const local=await apiHealthWorkProjection();
  if(!local?.ok||!local?.projection)
    return {ok:false,reason:local?.reason||'PC01_WORK_PROJECTION_UNAVAILABLE',projection:null};
  const p=local.projection;
  const stale=local.stale===true||p.workProjection?.stale===true;
  return {ok:true,projection:{
    ...p,
    verifiedGateSource:!stale&&Boolean(p.workProjection?.verifiedAt),
    stale,
  },source:'PC01_LOCAL_GITHUB',cached:local.cached===true,stale};
}

function auth(req){return TOKEN && req.headers.authorization===`Bearer ${TOKEN}`;}
function localSelf(req){const a=String(req.socket.remoteAddress||'').replace('::ffff:','');return a==='127.0.0.1'||a==='::1'||a===HOST;}
async function readRawBody(req,maxBytes=65536){let raw='';for await(const c of req){raw+=c;if(Buffer.byteLength(raw,'utf8')>maxBytes)throw new Error('BODY_TOO_LARGE');}return raw;}
async function readBody(req){const raw=await readRawBody(req,65536);return raw?JSON.parse(raw):{};}
const labels={IDLE:'RẢNH',BUSY:'ĐANG LÀM',READY:'SẴN SÀNG',WAIT_KEY:'CHỜ KEY',RATE_LIMITED:'HẾT HẠN MỨC',OFFLINE:'OFFLINE',ERROR:'LỖI',DISABLED:'TẮT'};
const mobileWorkerApi=createMobileWorkerApi({pool,event,coreAuthToken:TOKEN});
async function runNvInferenceRequest(input={}){
  const request=normalizeNvInferenceRequest(input);
  const jobId=`NVAPI-${randomUUID()}`;
  await pool.query(
    "insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,max_attempts,started_at) values($1,null,$2,$3,$4,'nv_inference','running',$5,now())",
    [jobId,`Core NV inference: ${request.taskKind}`,request.prompt,request.capability,request.maxAttempts],
  );
  try{
    const routed=await invokeRouted(request.prompt,request.capability,jobId,request.maxAttempts,{
      taskKind:request.taskKind,
      excludedResourceIds:request.excludeResourceIds,
      excludedProviders:request.excludeProviders,
    });
    const result=publicNvInferenceResult(routed);
    await pool.query(
      "update tigeriq_jobs set status='done',result=$2,employee_id=$3,resource_id=$4,provider=$5,lease_until=null,completed_at=now() where id=$1",
      [jobId,JSON.stringify({ok:true,employeeId:result.employeeId,resourceId:result.resourceId,provider:result.provider,model:result.model,latencyMs:result.latencyMs,failures:result.failures}),result.employeeId,result.resourceId,result.provider],
    );
    await event('NV_INFERENCE_COMPLETED',{jobId,employeeId:result.employeeId,resourceId:result.resourceId,provider:result.provider,taskKind:request.taskKind,latencyMs:result.latencyMs});
    return {jobId,...result};
  }catch(error){
    const failure={kind:String(error?.kind||'outage').slice(0,80),message:String(error?.message||error).slice(0,240)};
    await pool.query("update tigeriq_jobs set status='failed',failure=$2,lease_until=null,completed_at=now() where id=$1",[jobId,JSON.stringify(failure)]).catch(()=>{});
    await event('NV_INFERENCE_FAILED',{jobId,taskKind:request.taskKind,kind:failure.kind,message:failure.message}).catch(()=>{});
    error.nvInferenceJobId=jobId;
    throw error;
  }
}
function dashboard(){return readFileSync(new URL('./dashboard.html', import.meta.url),'utf8').replace('@@TIGERIQ_LAB_VERSION@@',installedLabVersion());}
function workUiCss(){return readFileSync(new URL('../../public/work-ui.css', import.meta.url),'utf8');}
function workCenterVisualCss(){return readFileSync(new URL('../../public/work-center-visual.css', import.meta.url),'utf8');}
function workCenterJs(){return readFileSync(new URL('../../public/work-center.js', import.meta.url),'utf8');}
async function workCenterEntire(number){
  const remote = 'entire://aws-ap-southeast-1.entire.io/et/tigeriqai/tigeriq-ai-lab';
  const ref = 'main';
  const headers={'accept':'application/vnd.github+json','user-agent':'TigerIQ-Core-WorkCenter-Readonly',...(GITHUB_TOKEN?{authorization:'Bearer '+GITHUB_TOKEN}:{})};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  const base='https://api.github.com/repos/'+encodeURIComponent(GITHUB_OWNER)+'/'+encodeURIComponent(GITHUB_REPO);
  try{
    const response=await fetch(base+'/commits?sha='+encodeURIComponent(ref)+'&per_page=100',{
      headers,cache:'no-store',signal:controller.signal,
    });
    if(!response.ok)throw Error('GITHUB_HTTP_'+response.status);
    const rows=await response.json();
    const all=Array.isArray(rows)?rows:[];
    const numStr=String(number||'').trim();
    const issuePattern=numStr?new RegExp('(?:^|\\s)#'+numStr+'(?:\\D|$)'):null;
    const matched=issuePattern?all.filter(row=>issuePattern.test(String(row?.commit?.message||''))):[];
    const selected=(matched.length?matched:all).slice(0,matched.length?20:12);
    const commits=selected.map(row=>({
      sha:String(row?.sha||''),
      author:String(row?.commit?.author?.name||row?.author?.login||''),
      at:row?.commit?.author?.date||row?.commit?.committer?.date||null,
      subject:String(row?.commit?.message||'').split(/\r?\n/,1)[0],
    })).filter(row=>row.sha);
    return {ok:true,cluster:'aws-ap-southeast-1.entire.io',remote,ref,issueNumber:Number(number)||null,commits};
  }finally{clearTimeout(timer)}
}
async function workCenterHistory(number){
  const headers={'accept':'application/vnd.github+json','user-agent':'TigerIQ-Core-WorkCenter-Readonly',...(GITHUB_TOKEN?{authorization:'Bearer '+GITHUB_TOKEN}:{})};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
  const base='https://api.github.com/repos/'+encodeURIComponent(GITHUB_OWNER)+'/'+encodeURIComponent(GITHUB_REPO);
  try{
    async function get(path){
      const response=await fetch(base+path,{headers,cache:'no-store',signal:controller.signal});
      if(!response.ok)throw Error('GITHUB_HTTP_'+response.status);
      return response.json();
    }
    const issue=await get('/issues/'+number);
    if(issue?.pull_request)throw Error('NOT_WORK_ORDER');
    const pages=recentCommentPages(issue.comments);
    const comments=latestComments(await Promise.all(pages.map(p=>get('/issues/'+number+'/comments?per_page=100&page='+p))));
    return buildWorkHistory(issue,comments);
  }finally{clearTimeout(timer)}
}
const server=createServer(async(req,res)=>{
  const url=new URL(req.url||'/','http://localhost');
  try{
    if(await mobileWorkerApi(req,res,url))return;
    if(req.method==='GET'&&url.pathname==='/work-ui.css'){res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return res.end(workUiCss());}
    if(req.method==='GET'&&url.pathname==='/work-center.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store'});return res.end(workCenterJs());}
    if(req.method==='GET'&&url.pathname==='/work-center-visual.css'){res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'});return res.end(workCenterVisualCss());}
    if(req.method==='GET'&&url.pathname==='/api/work-entire'){
        const number=url.searchParams.get('number')||'';
        res.setHeader('content-type','application/json; charset=utf-8');res.setHeader('cache-control','no-store');
        try{
          const value=await workCenterEntire(Number(number));
          res.writeHead(200);return res.end(JSON.stringify(value));
        }catch{res.writeHead(500);return res.end(JSON.stringify({ok:false,error:'WORK_ENTIRE_UNAVAILABLE'}))}
      }
      if(req.method==='GET'&&url.pathname==='/api/work-history'){
      const number=url.searchParams.get('number')||'';
      res.setHeader('content-type','application/json; charset=utf-8');res.setHeader('cache-control','no-store');
      if(!/^[1-9]\d{0,7}$/.test(number)){res.writeHead(400);return res.end(JSON.stringify({ok:false,error:'INVALID_NUMBER'}))}
      try{
        const value=await workCenterHistory(Number(number));
        // A healthy Core process is not proof that the imported history module was refreshed.
        // Refuse a stale in-memory schema rather than presenting unverified checklist totals.
        if(!value || !Object.prototype.hasOwnProperty.call(value,'progressCounterConsistent')
          || !Object.prototype.hasOwnProperty.call(value,'checkedEvidenceSteps')
          || !Object.prototype.hasOwnProperty.call(value,'declaredCompletedSteps')){
          res.writeHead(503);return res.end(JSON.stringify({ok:false,error:'WORK_HISTORY_SCHEMA_UNVERIFIED'}));
        }
        res.writeHead(200);return res.end(JSON.stringify(value));
      }
      catch{res.writeHead(503);return res.end(JSON.stringify({ok:false,error:'WORK_HISTORY_UNAVAILABLE'}))}
    }
    if(req.method==='GET'&&url.pathname==='/health'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({ok:true,pid:process.pid,uptimeSec:Math.floor(process.uptime())}));}
    if(req.method==='GET'&&url.pathname==='/api/public-evidence'){
      const jobId=String(url.searchParams.get('jobId')||'').trim();
      if(!/^JOB-[A-Za-z0-9._:-]{1,220}$/.test(jobId)){res.writeHead(400,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:false,error:'invalid_job_id'}));}
      const evidence=await publicJobEvidence(jobId);
      if(!evidence){res.writeHead(404,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:false,error:'job_not_found'}));}
      if(!['done','failed'].includes(evidence.status)){res.writeHead(409,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:false,error:'job_not_terminal',jobId,status:evidence.status}));}
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(evidence));
    }
    if(req.method==='GET'&&url.pathname==='/api/live-status'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(await liveStatusSnapshot()));}
    if(req.method==='GET'&&url.pathname==='/api/token-telemetry'){
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({
        ...getTokenTelemetrySummary(),
        toolPruning: getObservationToolPruningReport({ catalog: PC_OPERATOR_MCP_TOOLS }),
      }));
    }
    // B03: dedicated, bounded read-only Coding health projection. The full
    // /api/status includes slow integration probes and large job/telemetry
    // history; it is not appropriate for the Coding Lane's 3-second health TTL.
    if(req.method==='GET'&&url.pathname==='/api/coding-health'){
      const health=await createCodingCoreHealthSnapshot({
        pool,nowIso,refreshWorkforce:refreshRegistryWorkforce,
        activeLeases:activeSharedResourceLeases,indexLeases:indexSharedResourceLeases,
        normalizeResources:normalizeRuntimeResources,normalizeQuota,publicStatus,
      });
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(health));
    }
    if(req.method==='POST'&&url.pathname==='/api/nv07/execute-s6-receipt'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const result=await executeNv07S6ProposalReceipt(pool);
      res.writeHead(result.accepted?200:409,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(result));
    }
    if(req.method==='POST'&&url.pathname==='/api/nv07/proposal-github-receipt'){
      if(!auth(req)||!localSelf(req)){res.writeHead(403);return res.end('forbidden');}
      const input=await readBody(req);
      if(Object.keys(input).some(k=>!['jobId','pullRequestNumber','leaseToken'].includes(k))){
        res.writeHead(400);return res.end('NV07_RECEIPT_FIELDS_INVALID');
      }
      const result=await recordNv07GithubProposalReceipt(pool,input);
      res.writeHead(result.accepted?200:409,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(result));
    }
    if(req.method==='POST'&&url.pathname==='/api/nv07/bootstrap-read-metadata'){
      if(!auth(req)||!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const input=await readBody(req);
      if(!input||Array.isArray(input)||Object.keys(input).some(k=>k!=='action')||input.action!=='READ_METADATA'){
        res.writeHead(400);return res.end('NV07_FIXED_OPERATION_REQUIRED');
      }
      const result=await queueNv07ApprovedBootstrap(pool);
      res.writeHead(result.accepted?202:409,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(result));
    }
    // Core-local, authenticated, read-only S6 admission: no lease claim or POST.
    if(req.method==='GET'&&url.pathname==='/api/nv07/s6-preflight'){
      if(!auth(req)||!localSelf(req)){res.writeHead(403);return res.end('forbidden');}
      const result=await readNv07S6NativePreflight(pool);
      const releaseObservation=observeNv07S6RuntimeRelease({
        sourceState:readSelfAuditJsonState(CORE_RUNTIME_SOURCE_STATE),
        updaterState:readSelfAuditJsonState(CORE_RUNTIME_UPDATER_STATE),
      });
      res.writeHead(result.ok?200:409,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({...result,releaseObservation}));
    }
    if(req.method==='GET'&&url.pathname==='/api/nv07/bootstrap-receipts'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const rows=await pool.query("select seq,ts,type,job_id,resource_id,data from tigeriq_events where employee_id='NV07' and data->>'workOrderId'='4783' and type in ('NV07_GITHUB_PROPOSAL_APPLIED','NV07_CORE_BOOTSTRAP_QUEUED','NV07_CORE_BOOTSTRAP_DISPATCHED','NV07_CANARY_RESERVED','NV07_CANARY_RECEIPT') order by seq desc limit 10");
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({receipts:rows.rows,nv07Active:false}));
    }
    if(req.method==='GET'&&url.pathname==='/api/nv07/gateway-status'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(readNv07GatewayCanarySnapshot()));
    }
    if(req.method==='GET'&&url.pathname==='/api/status'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(await snapshot()));}
    if(req.method==='GET'&&url.pathname==='/api/api-doctor-status'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:true,core:{host:HOST,port:PORT,pid:process.pid,uptimeSec:Math.floor(process.uptime()),time:nowIso()},apiDoctor:await apiDoctorTelemetry()}));}
    // Local-only bounded provenance for native GitHub push -> Core verify.
    // Expose no job prompts, tokens or full event DB payloads.
    if(req.method==='GET'&&url.pathname==='/api/continuous-verify-evidence'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const sha=String(url.searchParams.get('sha')||'').trim();
      if(!/^[a-f0-9]{40}$/i.test(sha)){res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'SOURCE_SHA_REQUIRED'}));}
      const key='github-main:'+sha;
      const rows=(await pool.query(
        "select seq,ts,type,data from tigeriq_events where type in ('GITHUB_EVENT_RECEIVED','CONTINUOUS_VERIFY_TRIGGER_QUEUED','CONTINUOUS_VERIFY_RUN','CONTINUOUS_VERIFY_RUN_FAILED') and data->>'key'=$1 order by seq desc limit 12",
        [key]
      )).rows;
      const receipts=rows.map(row=>({
        seq:Number(row.seq),at:row.ts,type:row.type,kind:String(row.data?.kind||''),
        key:String(row.data?.key||''),sourceSha:String(row.data?.sourceSha||''),
        attempt:Number(row.data?.attempt||0),
        contractCount:Number(row.data?.contractCount||0),
        error:String(row.data?.error||'').slice(0,120),
      }));
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({ok:true,sourceSha:sha,key,receipts}));
    }
    if(req.method==='GET'&&url.pathname==='/api/self-audit'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(await selfAuditStatus()));
    }
    if(req.method==='GET'&&url.pathname==='/api/self-audit/canary'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const canary=syntheticSelfAuditCanary();
      res.writeHead(canary.pass?200:500,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(canary));
    }
    if(req.method==='GET'&&url.pathname==='/api/self-audit/rca-canary'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const canary=syntheticAutonomousRcaCanary();
      res.writeHead(canary.pass?200:500,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(canary));
    }
    if(req.method==='POST'&&url.pathname==='/api/self-audit/canary'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const canary=syntheticSelfAuditCanary();
      await event('SELF_AUDIT_CANARY',{pass:canary.pass,queueMutation:false,contractIds:canary.anomalies.map(x=>x.contractId),anomalyCount:canary.anomalies.length});
      res.writeHead(canary.pass?200:500,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(canary));
    }
    if(req.method==='GET'&&url.pathname==='/api/health-live-work'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(await apiHealthLiveWorkProjection()));}
    if(req.method==='GET'&&url.pathname==='/api/work-projection'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(await apiHealthWorkProjection()));}
    if(req.method==='GET'&&url.pathname==='/api/work-orders'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(await githubWorkOrders()));}
    if(req.method==='POST'&&url.pathname==='/api/github-event'){
      const authorization=String(req.headers.authorization||'');
      const match=authorization.match(/^Bearer\s+(.+)$/i);
      if(!match){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'github_oidc_required'}));}
      const eventName=String(req.headers['x-github-event']||'').trim();
      const deliveryId=String(req.headers['x-tigeriq-delivery']||'').trim();
      if(!/^[a-z_]{2,64}$/.test(eventName)||!/^[A-Za-z0-9:._-]{3,128}$/.test(deliveryId)){res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'github_event_headers_invalid'}));}
      let identity;
      try{identity=await verifyGithubActionsOidc(match[1]);}
      catch(error){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(error?.message||error).slice(0,120)}));}
      const raw=await readRawBody(req,512*1024);
      let payload;try{payload=raw?JSON.parse(raw):{}}catch{res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'github_event_json_invalid'}));}
      if(String(payload?.repository?.full_name||'')!=='newsdayads/tigeriq-ai-lab'){res.writeHead(403,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'github_event_repository_invalid'}));}
      const durableVerifyTrigger=githubContinuousVerifyTrigger({eventName,deliveryId,payload});
      // Delegation is default-OFF. Only a newly authenticated Owner GitHub/OIDC
      // comment can arm the fixed bounded local policy; a code merge never can.
      if(eventName==='issue_comment'&&
         /^TIGERIQ_PC01_STANDING_ENABLE_V1(?:\r?\n|$)/.test(String(payload?.comment?.body||'').trim())){
        try{
          const activation=await enablePc01StandingRelease({
            identity,eventName,payload,githubToken:GITHUB_TOKEN,
          });
          res.writeHead(202,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({ok:true,...activation}));
        }catch(error){
          res.writeHead(403,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({ok:false,error:String(error?.message||error).slice(0,160)}));
        }
      }
      // GitHub's signed workflow_run is a candidate, not standing authorization.
      // The protected Owner-activated policy + exact main checks and bounded quota
      // decide independently. No fake release after a failed/absent grant.
      if(eventName==='workflow_run'&&payload?.action==='completed'){
        try{
          const receipt=await acceptPc01StandingWorkflowRelease({
            identity,eventName,payload,githubToken:GITHUB_TOKEN,
          });
          res.writeHead(202,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({ok:true,...receipt}));
        }catch(error){
          const code=String(error?.message||error).slice(0,160);
          res.writeHead(202,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({ok:true,accepted:false,reason:code,releaseIssued:false}));
        }
      }
      // Exact manual Owner comment is a separate GitHub-authenticated release action.
      // It is never inferred from merge, PR/issue text, CI or a worker result.
      if(eventName==='issue_comment'&&/^TIGERIQ_PC01_RELEASE_APPROVE_V[12](?:\r?\n|$)/.test(String(payload?.comment?.body||'').trim())){
        try{
          const approval=await acceptPc01OwnerApprovalEvent({
            identity,eventName,payload,githubToken:GITHUB_TOKEN,
          });
          res.writeHead(202,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({ok:true,...approval}));
        }catch(error){
          const reason=String(error?.message||'PC01_RELEASE_FAILED');
          const status=/OWNER_|COMMENT_|IMPACT_|FILE_|SHA_|MAIN_|ANCESTRY_|REPLAY_|BASELINE_/.test(reason)?403:503;
          res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});
          return res.end(JSON.stringify({ok:false,error:reason.slice(0,120)}));
        }
      }
      const client=await pool.connect();
      let duplicate=false;
      try{
        await client.query('begin');
        await client.query('select pg_advisory_xact_lock(hashtext($1))',[deliveryId]);
        duplicate=(await client.query("select 1 from tigeriq_events where type='GITHUB_EVENT_RECEIVED' and data->>'deliveryId'=$1 limit 1",[deliveryId])).rowCount>0;
        if(!duplicate){
          const issueNumber=Number(payload?.issue?.number||payload?.pull_request?.number||0)||null;
          await client.query("insert into tigeriq_events(type,data) values('GITHUB_EVENT_RECEIVED',$1)",[JSON.stringify({
            deliveryId,eventName,issueNumber,repository:'newsdayads/tigeriq-ai-lab',
            runId:identity.runId||null,receivedAt:new Date().toISOString(),
            ...(eventName==='push'&&/^[a-f0-9]{40}$/i.test(String(payload?.after||''))?{
              key:'github-main:'+payload.after,sourceSha:payload.after
            }:{}),
            ...(durableVerifyTrigger.trigger?{continuousVerifyTrigger:{
              key:durableVerifyTrigger.key,kind:durableVerifyTrigger.kind,
              sourceSha:durableVerifyTrigger.sourceSha||null,
            }}:{})
          })]);
        }
        await client.query('commit');
      }catch(error){try{await client.query('rollback')}catch{};throw error}
      finally{client.release()}
      if(duplicate){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:true,duplicate:true,deliveryId}));}
      const published=publishGithubEvent({eventName,deliveryId,payload,receivedAt:new Date().toISOString()});
      // Preserve normal issue ingestion and delivery deduplication. A central
      // issue signal can only ask the independently Owner-activated gate to check;
      // the event itself never grants release authority.
      let pc01Release=null;
      if(Number(payload?.issue?.number)===280&&
         ((eventName==='issues'&&['edited','labeled','unlabeled','reopened'].includes(payload?.action))||
          (eventName==='issue_comment'&&payload?.action==='created'))){
        try{
          pc01Release=await acceptPc01StandingWorkflowRelease({
            identity,eventName,payload,githubToken:GITHUB_TOKEN,
          });
        }catch(error){
          pc01Release={accepted:false,reason:String(error?.message||error).slice(0,160),releaseIssued:false};
        }
      }
      res.writeHead(202,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({ok:true,accepted:true,deliveryId,eventName,issueNumber:published.issueNumber,subscribers:published.subscribers,...(pc01Release?{pc01Release}:{})}));
    }
    if(req.method==='GET'&&url.pathname==='/api/ui-assignment'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const previousJobId=url.searchParams.get('previousJobId')||undefined;
      const projected=await buildCoreUiAssignmentSnapshot({pool,token:GITHUB_TOKEN,owner:GITHUB_OWNER,repo:GITHUB_REPO,previousJobId});
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(projected));
    }
    if(req.method==='POST'&&url.pathname==='/api/ui-assignment/terminal'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const b=await readBody(req);
      const result=await completeCoreUiAssignment({
        pool,token:GITHUB_TOKEN,owner:GITHUB_OWNER,repo:GITHUB_REPO,
        jobId:String(b.jobId||''),workerId:String(b.workerId||''),terminal:String(b.terminal||''),result:String(b.result||''),
      });
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(result));
    }
    if(req.method==='GET'&&url.pathname==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return res.end(dashboard());}
    if(req.method==='POST'&&url.pathname==='/api/vnext-shadow/evaluate'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:false,error:'unauthorized'}));}
      const b=await readBody(req);
      const result=evaluateCoreVNextShadowCycle({...b,env:process.env,pool});
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({ok:true,...result}));
    }
    if(req.method==='POST'&&url.pathname==='/api/nv-inference'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:false,error:'unauthorized'}));}
      try{
        const b=await readBody(req);
        const result=await runNvInferenceRequest(b);
        res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
        return res.end(JSON.stringify(result));
      }catch(error){
        const code=String(error?.message||error);
        const status=error?.statusCode===400||code.startsWith('NV_INFERENCE_')?400:code==='NO_AI_RESOURCE_AVAILABLE'?503:502;
        res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});
        return res.end(JSON.stringify({ok:false,error:code,jobId:error?.nvInferenceJobId||null}));
      }
    }
    if(req.method==='POST'&&url.pathname==='/api/resources/probe'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const b=await readBody(req); const result=await probeResource(String(b.resourceId||b.employeeId||''));
      res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(result));
    }
    if(req.method==='POST'&&url.pathname==='/api/nv09/canary'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const b=await readBody(req);const result=await runNv09Canary(String(b.prompt||''),String(b.contract||'marker'));
      res.writeHead(result.ok?200:503,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(result));
    }
    if(req.method==='POST'&&url.pathname==='/api/research'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const b=await readBody(req); const query=String(b.query||'').trim(); if(!query){res.writeHead(400);return res.end('query_required');}
      const result=await runSurfSenseResearch(query,Number(b.limit||6)); res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(result));
    }
    if(req.method==='POST'&&url.pathname==='/api/hotpath/sample'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const b=await readBody(req);const count=Math.max(1,Math.min(HOTPATH_SAMPLE_LIMIT,Number(b.count||HOTPATH_SAMPLE_LIMIT)));const objectiveId=`PERF-${randomUUID()}`;
      await pool.query("insert into tigeriq_objectives(id,objective,priority,status,summary,metadata) values($1,$2,'P2','active',$3,$4)",[objectiveId,'TigerIQ hot-path trivial read-only live sample','hot-path live sample running',JSON.stringify({source:'hotpath_sample'})]);
      const jobIds=[];
      for(let i=0;i<count;i++){const id=`PERFJOB-${randomUUID()}`;jobIds.push(id);const row=(await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status) values($1,$2,$3,$4,'general','readonly','queued') returning *",[id,objectiveId,`Hot-path read-only ${i+1}`,'Read-only routing latency sample'])).rows[0];await hotPathStage(row,'QUEUED');}
      const deadline=Date.now()+15000;let rows=[];
      while(Date.now()<deadline){rows=(await pool.query("select id,status,created_at,started_at,completed_at,result,failure from tigeriq_jobs where id=any($1::text[]) order by created_at",[jobIds])).rows;if(rows.length===count&&rows.every(x=>x.status==='done'||x.status==='failed'))break;await sleep(25);}
      const runs=rows.map(x=>({id:x.id,status:x.status,queuedAt:x.created_at,claimedAt:x.started_at,doneAt:x.completed_at,queueMs:x.started_at?Math.max(0,new Date(x.started_at)-new Date(x.created_at)):null,endToEndMs:x.completed_at?Math.max(0,new Date(x.completed_at)-new Date(x.created_at)):null}));
      const endToEnd=runs.map(x=>x.endToEndMs).filter(Number.isFinite);const queueTimes=runs.map(x=>x.queueMs).filter(Number.isFinite);const complete=runs.length===count&&runs.every(x=>x.status==='done');
      const summary={count,complete,medianMs:median(endToEnd),maxMs:endToEnd.length?Math.max(...endToEnd):null,medianQueueMs:median(queueTimes),normalPathShellSpawn:false,runs};
      await pool.query("update tigeriq_objectives set status=$2,summary=$3,updated_at=now() where id=$1",[objectiveId,complete?'complete':'blocked',JSON.stringify(summary).slice(0,2000)]);
      await event(complete?'HOTPATH_SAMPLE_COMPLETED':'HOTPATH_SAMPLE_BLOCKED',{objectiveId,...summary});
      res.writeHead(complete?200:504,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:complete,objectiveId,...summary}));
    }
    if(req.method==='POST'&&url.pathname==='/api/objectives'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401);return res.end('unauthorized');}
      const b=await readBody(req); if(!String(b.objective||'').trim()){res.writeHead(400);return res.end('objective_required');}
      // P0 is Owner/Vy direct-only; this general autonomous objective API must not create it.
      if(String(b.priority||'').trim().toUpperCase()==='P0'){
        res.writeHead(403,{'content-type':'application/json','cache-control':'no-store'});
        return res.end(JSON.stringify({ok:false,error:'P0_OWNER_VY_DIRECT_ONLY'}));
      }
      let profile;
      try { profile=normalizeObjectiveRoutingProfile(b.routingProfile); }
      catch { res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'OBJECTIVE_ROUTING_PROFILE_INVALID'})); }
      const phases=normalizeCampaignPhases(b.phases); const id=`OBJ-${randomUUID()}`; const priority=['P1','P2'].includes(b.priority)?b.priority:'P1';
      const metadata={source:b.source||'api',...(profile==='LOCAL'?{routingProfile:'LOCAL'}:{}),...(phases.length?{campaign:{phases,currentPhase:0,checkpoints:[]}}:{})};
      await pool.query('insert into tigeriq_objectives(id,objective,priority,metadata) values($1,$2,$3,$4)',[id,String(b.objective).slice(0,12000),priority,JSON.stringify(metadata)]);
      await event(phases.length?'CAMPAIGN_CREATED':'OBJECTIVE_CREATED',{objectiveId:id,phaseIndex:0,phaseCount:phases.length||1});
      res.writeHead(201,{'content-type':'application/json'});return res.end(JSON.stringify({ok:true,id,campaign:phases.length>0,phaseCount:phases.length||1,currentPhase:0}));
    }
    if(req.method==='GET'&&url.pathname==='/api/owner-cli/quota'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'unauthorized'}));}
      const quota=await probeOwnerCliQuota();
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({ok:true,...quota}));
    }
    if(req.method==='POST'&&url.pathname==='/api/owner-cli/dispatch'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'unauthorized'}));}
      const b=await readBody(req);
      const promptText=String(b.prompt||b.objective||'').trim();
      const resourceScope=String(b.resourceScope||'').trim();
      if(/^\/goal(?:\s|$)/i.test(promptText)){
        res.writeHead(409,{'content-type':'application/json','cache-control':'no-store'});
        return res.end(JSON.stringify({ok:false,error:'AGY_GOAL_INTERACTIVE_EXECUTOR_REQUIRED'}));
      }
      if(!promptText||!resourceScope){
        res.writeHead(400,{'content-type':'application/json'});
        return res.end(JSON.stringify({ok:false,error:'PROMPT_AND_RESOURCE_SCOPE_REQUIRED'}));
      }
      const priority=String(b.priority||'P1').trim().toUpperCase();
      if(priority==='P0'){
        res.writeHead(403,{'content-type':'application/json','cache-control':'no-store'});
        return res.end(JSON.stringify({ok:false,error:'P0_OWNER_VY_DIRECT_ONLY'}));
      }
      const objectiveId=`OBJ-${randomUUID()}`;
      const jobId=String(b.jobId||`JOB-${randomUUID()}`).trim();
      const metadata={
        source:b.source||'owner_cli_api',
        resourceScope,
        priority:['P1','P2'].includes(priority)?priority:'P1',
        difficulty:String(b.difficulty||'LOW').toUpperCase(),
        idempotencyKey:b.idempotencyKey?String(b.idempotencyKey):`${jobId}:${resourceScope}`,
        ...(b.codexGrant?{codexGrant:b.codexGrant}:{}),
        ...(b.timeoutMs?{timeoutMs:Number(b.timeoutMs)}:{}),
      };
      await pool.query('insert into tigeriq_objectives(id,objective,priority,metadata) values($1,$2,$3,$4)',[objectiveId,promptText.slice(0,12000),metadata.priority,JSON.stringify(metadata)]);
      await pool.query("insert into tigeriq_jobs(id,objective_id,title,prompt,capability,kind,status,max_attempts) values($1,$2,$3,$4,'owner_cli','owner_cli_dispatch','queued',1) on conflict(id) do nothing",[jobId,objectiveId,`Owner CLI dispatch ${resourceScope}`.slice(0,200),promptText.slice(0,12000)]);
      await event('OWNER_CLI_JOB_QUEUED',{objectiveId,jobId,resourceScope,difficulty:metadata.difficulty});
      res.writeHead(201,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify({ok:true,objectiveId,jobId,status:'queued'}));
    }
    if(req.method==='POST'&&url.pathname==='/api/internal/mcp/nv21-dispatch'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'unauthorized'}));}
      const raw=await readRawBody(req,524288);const b=raw?JSON.parse(raw):{};
      const leaseApi={acquire:acquireSharedResourceLease,heartbeat:heartbeatSharedResourceLease,release:releaseSharedResourceLease};
      const out=await executeNv21WithSingleLease({
        db:pool,leaseApi,
        workId:String(b.workId||`JOB-NV21-MCP-${randomUUID()}`),
        workOrder:String(b.workOrder||'GH-5935'),
        objectiveId:b.objectiveId||null,
        sourceRevision:String(b.sourceRevision||'local'),
        resourceScope:String(b.resourceScope||'CORE_CODING_LANE_NV21_TYPED_DISPATCH'),
        lane:String(b.lane||'mcp_nv21_typed'),
        request:b.request||{},
      });
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(out));
    }
    if(req.method==='POST'&&url.pathname==='/api/internal/mcp/s7-inference'){
      if(!auth(req)&&!localSelf(req)){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'unauthorized'}));}
      const raw=await readRawBody(req,65536);const b=raw?JSON.parse(raw):{};
      const leaseApi={acquire:acquireSharedResourceLease,heartbeat:heartbeatSharedResourceLease,release:releaseSharedResourceLease};
      const out=await runS7LocalInference(
        {data_class:b.data_class,prompt:b.prompt,maxTokens:b.maxTokens},
        {
          serial:b.serial,db:pool,leaseApi,
          workId:String(b.workId||`JOB-S7-MCP-${randomUUID()}`),
          workOrder:String(b.workOrder||'GH-5955'),
          sourceRevision:String(b.sourceRevision||'local'),
        },
      );
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return res.end(JSON.stringify(out));
    }
    res.writeHead(404);res.end('not_found');
  }catch(e){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({ok:false,error:String(e?.message||e)}));}
});

async function runFailureLearningScan(){
  const rows=(await pool.query(
    "select seq,ts,type,objective_id,job_id,employee_id,resource_id,task_kind,data from tigeriq_events where type=any($1::text[]) order by seq desc limit 200",
    [failureLearningEventTypes]
  )).rows;
  const knownRows=(await pool.query(
    "select data->>'signature' as signature from tigeriq_events where type='FAILURE_LEARNING_CANDIDATE' and data ? 'signature' order by seq desc limit 500"
  )).rows;
  const existingSignatures=new Set(knownRows.map(x=>String(x.signature||'')).filter(Boolean));
  const candidates=buildFailureLearningCandidates(rows,{minOccurrences:2,existingSignatures});
  for(const candidate of candidates)await event('FAILURE_LEARNING_CANDIDATE',candidate);
  await event('FAILURE_LEARNING_SCAN',{eventsIn:rows.length,candidatesCreated:candidates.length,knownSignatures:existingSignatures.size});
  return {eventsIn:rows.length,candidatesCreated:candidates.length};
}

let stop=false, lastRefresh=0, lastRecover=0, lastOpenClawObjectiveReconcile=0, lastManager=0, lastProbe=0, lastFailureLearning=0, lastApiDoctor=0, apiDoctorScanRunning=false, managerTickRunning=false; const active=new Set();
function getDynamicMaxParallel() {
  const resList = typeof resources !== 'undefined' ? resources : [];
  const healthyCount = Array.isArray(resList) ? resList.filter(r => r && (r.status === 'ready' || r.status === 'healthy' || r.healthy || r.health_state === 'READY' || r.health_state === 'ONLINE' || r.credential_state === 'LOCAL')).length : 0;
  return Math.max(3, Math.min(20, healthyCount));
}
let lastR04IndependentReview=0;
let lastLightAudit = 0, lastDeepAudit = 0, activeDeepAudit = false;
const continuousVerifyPending = createContinuousVerifyPendingQueue();
let continuousVerifyRunning = false, continuousVerifyRunningKey = '', continuousVerifyLastRunKey = '', continuousVerifyRuntimeSha = '';
let lastContinuousVerifyRecovery = 0;

const CORE_RUNTIME_UPDATER_STATE=process.env.TIGERIQ_CORE_RUNTIME_UPDATER_STATE?.trim()||'D:\\TigerIQ\\State\\core-runtime-updater.json';
const CORE_RUNTIME_SOURCE_STATE=process.env.TIGERIQ_CORE_RUNTIME_SOURCE_STATE?.trim()||'D:\\TigerIQ\\State\\core-runtime-source.json';
const BOOTSTRAP_WATCHDOG_STATE=process.env.TIGERIQ_BOOTSTRAP_WATCHDOG_STATE?.trim()||'D:\\TigerIQ\\State\\bootstrap-watchdog.json';
const SELF_AUDIT_STATE_FRESH_MS=Math.max(60000,Number(process.env.TIGERIQ_SELF_AUDIT_STATE_FRESH_MS||300000));

function readSelfAuditJsonState(path){
  try{return JSON.parse(readFileSync(path,'utf8'));}catch{return null;}
}
function queueContinuousVerify(trigger){
  const result=continuousVerifyPending.enqueue(trigger,{
    runningKey:continuousVerifyRunningKey,lastRunKey:continuousVerifyLastRunKey,
  });
  // Capacity is deliberately bounded. Record a durable alarm instead of
  // silently replacing a previously accepted event.
  if(result.reason==='CAPACITY_REACHED'){
    void event('CONTINUOUS_VERIFY_QUEUE_OVERFLOW',{
      key:trigger?.key||null,kind:trigger?.kind||null,depth:result.depth,
    }).catch(()=>{});
  }
  return result.accepted;
}
async function continuousVerifyAlreadyTerminal(key){
  const value=String(key||'').trim();
  if(!value)return false;
  const row=(await pool.query(
    "select type,data from tigeriq_events where type in ('CONTINUOUS_VERIFY_RUN','CONTINUOUS_VERIFY_RUN_FAILED') and data->>'key'=$1 order by seq desc limit 1",
    [value]
  )).rows[0];
  if(!row)return false;
  if(row.type==='CONTINUOUS_VERIFY_RUN')return true;
  return row.type==='CONTINUOUS_VERIFY_RUN_FAILED'&&Number(row?.data?.attempt||0)>=1;
}
subscribeGithubEvents(envelope=>{
  const trigger=githubContinuousVerifyTrigger(envelope);
  if(!queueContinuousVerify(trigger))return;
  void event('CONTINUOUS_VERIFY_TRIGGER_QUEUED',{
    kind:trigger.kind,key:trigger.key,sourceSha:trigger.sourceSha||null,deliveryId:envelope.deliveryId||null
  }).catch(()=>{});
});
async function recoverPersistedContinuousVerify(){
  // One bounded read of durable receipts; no CLI/PC01 action or new scheduler.
  // Retry candidates are admitted through the exact existing FIFO/dedupe gate.
  const rows=(await pool.query(
    "select seq,ts,type,data from tigeriq_events where type=any($1::text[]) order by seq desc limit $2",
    [['GITHUB_EVENT_RECEIVED','CONTINUOUS_VERIFY_TRIGGER_QUEUED',
      'CONTINUOUS_VERIFY_RUN','CONTINUOUS_VERIFY_RUN_FAILED'],
      CONTINUOUS_VERIFY_RECOVERY_EVENT_LIMIT]
  )).rows;
  for(const trigger of planContinuousVerifyRecovery(rows)){
    if(!queueContinuousVerify(trigger))continue;
    await event('CONTINUOUS_VERIFY_TRIGGER_RECOVERED',{
      key:trigger.key,kind:trigger.kind,sourceSha:trigger.sourceSha||null,
      currentSha:trigger.currentSha||null,attempt:trigger.attempt||0,
    });
  }
}
function observeRuntimeContinuousVerify(){
  const state=readSelfAuditJsonState(CORE_RUNTIME_SOURCE_STATE);
  const updater=readSelfAuditJsonState(CORE_RUNTIME_UPDATER_STATE);
  const currentSha=String(state?.currentSha||'').trim();
  const installedSha=String(updater?.installedSha||'').trim();
  if(!currentSha)return null;
  if(!continuousVerifyRuntimeSha){
    if(installedSha!==currentSha)return null;
    const recentPrevious=String(updater?.result||'')==='UPDATED'&&updater?.impact?.core===true?String(updater?.previousSha||'').trim():'';
    continuousVerifyRuntimeSha=recentPrevious||currentSha;
    if(continuousVerifyRuntimeSha===currentSha)return null;
  }
  const trigger=runtimeContinuousVerifyTrigger(continuousVerifyRuntimeSha,currentSha,{installedSha,coreImpact:updater?.impact?.core});
  if(trigger.kind==='RUNTIME_INSTALL_PENDING')return null;
  if(!trigger.trigger){continuousVerifyRuntimeSha=currentSha;return null;}
  // Do not consume the runtime SHA when the bounded queue is full; the next
  // cycle can retry admission instead of dropping the change permanently.
  if(!queueContinuousVerify(trigger))return null;
  continuousVerifyRuntimeSha=currentSha;
  return trigger;
}
async function runPendingContinuousVerify(){
  if(continuousVerifyRunning||activeDeepAudit||!continuousVerifyPending.size)return false;
  const trigger=continuousVerifyPending.take();
  // Set the single-run guard BEFORE the asynchronous terminal lookup.
  // Otherwise a second loop tick could dequeue a different key concurrently.
  continuousVerifyRunning=true;
  continuousVerifyRunningKey=trigger.key;
  try{
    if(await continuousVerifyAlreadyTerminal(trigger.key)){
      continuousVerifyLastRunKey=trigger.key;
      return false;
    }
    activeDeepAudit=true;
    lastDeepAudit=Date.now();
    try{
      const result=await runSelfAuditScan({store:pool,nowMs:lastDeepAudit});
      continuousVerifyLastRunKey=trigger.key;
      await event('CONTINUOUS_VERIFY_RUN',{
        kind:trigger.kind,key:trigger.key,attempt:trigger.attempt||0,sourceSha:trigger.sourceSha||null,currentSha:trigger.currentSha||null,
        contractCount:result.contractCount,anomalyCount:result.anomalies.length,materialized:result.materialized,deduped:result.deduped,resolved:result.resolved
      });
      return true;
    }catch(error){
      if((trigger.attempt||0)<1)continuousVerifyPending.retryFirst(trigger);
      else continuousVerifyLastRunKey=trigger.key;
      await event('CONTINUOUS_VERIFY_RUN_FAILED',{
        kind:trigger.kind,key:trigger.key,attempt:trigger.attempt||0,
        error:String(error?.message||error).slice(0,240),
      });
      return false;
    }
  }finally{
    activeDeepAudit=false;
    continuousVerifyRunning=false;
    continuousVerifyRunningKey='';
  }
}
function selfAuditStateFresh(state,nowMs=Date.now()){
  const ts=Date.parse(String(state?.updatedAt||state?.updated_at||''));
  return Number.isFinite(ts)&&nowMs-ts>=0&&nowMs-ts<=SELF_AUDIT_STATE_FRESH_MS;
}
function jobEligibleSinceMs(job,nowMs=Date.now()){
  const values=[job?.created_at,job?.last_eligible_transition];
  if(String(job?.status||'').toLowerCase()==='waiting_resource')values.push(job?.next_attempt_at);
  const parsed=values.map(x=>x?Date.parse(String(x)):NaN).filter(x=>Number.isFinite(x)&&x<=nowMs);
  return parsed.length?Math.max(...parsed):nowMs;
}

async function collectSelfAuditSnapshot(store=pool){
  const now=Date.now();
  const [queueJobsResult,idleResourcesResult,activeRow,terminalRows,assignmentRows,reviewRows,objectiveRows,functionalRows]=await Promise.all([
    store.query(`select j.id,j.objective_id,j.status,j.capability,j.kind,j.routing_profile,j.created_at,j.next_attempt_at,o.metadata as objective_metadata,
      coalesce((select max(e.ts) from tigeriq_events e where e.job_id=j.id
        and e.type in ('JOB_LEASE_RECOVERED','CAMPAIGN_PHASE_EVIDENCE_REQUEUED','RESOURCE_WAIT_QUEUED')),j.created_at) as last_eligible_transition
      from tigeriq_jobs j join tigeriq_objectives o on o.id=j.objective_id
      where (j.status='queued' or (j.status='waiting_resource' and coalesce(j.next_attempt_at,now())<=now()))
        and j.attempts<j.max_attempts and o.status='active'`),
    store.query(`select * from tigeriq_ai_resources
      where enabled=true and credential_state in ('LOCAL','READY') and health_state in ('READY','ONLINE')
        and current_job_id is null and (cooldown_until is null or cooldown_until<=now())`),
    store.query("select count(*)::int as count from tigeriq_jobs where status in ('dispatching','running')"),
    store.query(`select j.id,j.status,j.lease_until,j.completed_at,
      exists(select 1 from tigeriq_ai_resources r where r.current_job_id=j.id)
      or exists(select 1 from tigeriq_resources r2 where r2.current_job_id=j.id) as resource_still_bound
      from tigeriq_jobs j
      where j.status in ('done','failed') and j.completed_at is not null
      order by j.completed_at desc`),
    store.query(`select j.id as job_id,j.status,j.employee_id,j.resource_id,
      r.health_state,r.credential_state,r.cooldown_until
      from tigeriq_jobs j left join tigeriq_ai_resources r on r.resource_id=j.resource_id
      where j.status in ('dispatching','running') and j.resource_id is not null`),
    store.query(`select j.id as job_id,j.status,j.employee_id,j.resource_id,o.status as objective_status,o.metadata
      from tigeriq_jobs j join tigeriq_objectives o on o.id=j.objective_id
      where o.status='active' and j.kind='github_review' and j.status in ('running','done')
      order by j.created_at desc`),
    store.query(`select id,status,metadata from tigeriq_objectives
      where status='completed' and metadata ? 'dependencyGateRequired'
      order by updated_at desc`),
    store.query(`select signature,contract_id,severity from tigeriq_self_audit_anomalies
      where status='OPEN' and contract_id<>'SERVICE_FUNCTIONAL_INTEGRITY'
      order by last_seen_at desc`),
  ]);

  const queueJobs=queueJobsResult.rows||[];
  const idleResources=idleResourcesResult.rows||[];
  const selfAuditFunctionalEvidence=await routingFunctionalEvidence(store,idleResources.map(resource=>resource.resource_id));
  const dispatchableJobs=[];
  const eligibleResourceIds=new Set();
  for(const job of queueJobs){
    const capability=String(job.capability||'general');
    const taskKind=String(job.kind||'general');
    // Match dispatch and health with identical explicit-LOCAL / zero-cost AUTO policy.
    const profile=taskKind==='github_api_autowork'
      ? effectiveCoreJobRoutingProfile(job)
      : deriveRoutingProfile({requested:job.routing_profile,taskKind,capability});
    const targetWorker=String(job.objective_metadata?.targetWorker||'').trim().toUpperCase();
    const employeeAllowlist=taskKind==='github_api_autowork'
      ? new Set(githubAutoworkEmployeeAllowlist(job,CORE_AUTOWORK_EMPLOYEES))
      : null;
    const reviewerResourceIds=capability==='review'?new Set(await reviewerResourceIdsForJob(job)):new Set();
    const candidateResources=idleResources.filter(resource=>{
      const employeeId=String(resource.employee_id||'').trim().toUpperCase();
      const resourceId=String(resource.resource_id||'').trim();
      if(targetWorker&&employeeId!==targetWorker)return false;
      if(!githubAutoworkZeroCostResource({kind:taskKind},resource))return false;
      if(employeeAllowlist&&!employeeAllowlist.has(employeeId))return false;
      if(reviewerResourceIds.has(resourceId))return false;
      return true;
    }).map(resource=>withFunctionalRoutingEvidence(resource,selfAuditFunctionalEvidence));
    const decision=rankCandidates(candidateResources,{
      profile,capability,taskKind,reviewerResourceIds:[...reviewerResourceIds],nowMs:now,requireFunctionalEvidence:true
    });
    const eligible=decision.candidates.filter(x=>x.eligible);
    if(!eligible.length)continue;
    dispatchableJobs.push(job);
    for(const candidate of eligible)eligibleResourceIds.add(candidate.resourceId);
  }
  const oldestEligibleMs=dispatchableJobs.length?Math.min(...dispatchableJobs.map(job=>jobEligibleSinceMs(job,now))):now;

  const reviews=reviewRows.rows.map(row=>{
    const m=row.metadata||{};
    const employeeIds=[...(Array.isArray(m.finalReviewImplementerEmployeeIds)?m.finalReviewImplementerEmployeeIds:[]),...(Array.isArray(m.implementerEmployeeIds)?m.implementerEmployeeIds:[]),m.implementerEmployeeId].filter(Boolean);
    const resourceIds=[...(Array.isArray(m.finalReviewImplementerResourceIds)?m.finalReviewImplementerResourceIds:[]),...(Array.isArray(m.implementerResourceIds)?m.implementerResourceIds:[])].filter(Boolean);
    return {jobId:row.job_id,status:row.status,objectiveStatus:row.objective_status,reviewerEmployeeId:row.employee_id,reviewerResourceId:row.resource_id,implementerEmployeeIds:[...new Set(employeeIds)],implementerResourceIds:[...new Set(resourceIds)]};
  });
  const dependencies=objectiveRows.rows.map(row=>({
    objectiveId:row.id,status:row.status,
    dependencyGateRequired:row.metadata?.dependencyGateRequired===true,
    dependencyGatePass:row.metadata?.dependencyGatePass===true,
    dependencyGateReason:row.metadata?.dependencyGateReason||null,
  })).filter(x=>x.dependencyGateRequired);

  const updaterState=readSelfAuditJsonState(CORE_RUNTIME_UPDATER_STATE);
  const runtimeSourceState=readSelfAuditJsonState(CORE_RUNTIME_SOURCE_STATE);
  const bootstrapState=readSelfAuditJsonState(BOOTSTRAP_WATCHDOG_STATE);
  const runtimeIdentity=resolveRuntimeSourceIdentity({
    explicitExpectedSha:process.env.TIGERIQ_EXPECTED_SOURCE_SHA,
    explicitInstalledSha:process.env.TIGERIQ_INSTALLED_SHA||process.env.TIGERIQ_RUNTIME_SHA,
    runtimeSourceState,
    updaterState,
  });
  const {expectedSha,installedSha}=runtimeIdentity;

  const runtimeSourceAligned=Boolean(expectedSha&&installedSha&&expectedSha===installedSha);
  const functionalFailures=selfAuditFunctionalFailureKeys(functionalRows.rows,{runtimeSourceAligned});

  const bootstrapFresh=bootstrapState?selfAuditStateFresh(bootstrapState,now):false;
  const updaterFresh=updaterState?selfAuditStateFresh(updaterState,now):false;
  const updaterService=Array.isArray(bootstrapState?.services)?bootstrapState.services.find(x=>String(x?.key||'').toLowerCase()==='updater'):null;
  const updaterResult=String(updaterState?.result||'').toUpperCase();
  const updaterFailed=['FAILED','BLOCKED_DIRTY_RUNTIME','GITHUB_TOKEN_MISSING','GITHUB_TOKEN_EMPTY'].includes(updaterResult);
  const updaterHealthy=updaterState||updaterService
    ? Boolean((!updaterState||updaterFresh)&&(!updaterService||(bootstrapFresh&&updaterService.healthy===true))&&!updaterFailed)
    : undefined;
  const watchdogHealthy=bootstrapState?bootstrapFresh:undefined;
  const updaterStampMs=Date.parse(String(updaterState?.updatedAt||updaterState?.updated_at||''));
  const watchdogHealthDetails={
    updaterStatePresent:Boolean(updaterState),
    updaterStateFresh:updaterState?updaterFresh:null,
    watchdogStatePresent:Boolean(bootstrapState),
    watchdogStateFresh:bootstrapState?bootstrapFresh:null,
    watchdogUpdaterRowPresent:Boolean(updaterService),
    watchdogUpdaterRowHealthy:updaterService?updaterService.healthy===true:null,
    updaterTaskRunning:updaterService&&typeof updaterService.taskRunning==='boolean'?updaterService.taskRunning:null,
    updaterHeartbeatFresh:updaterService&&typeof updaterService.heartbeatFresh==='boolean'?updaterService.heartbeatFresh:null,
    updaterResultFailed:updaterFailed,
    // Updater state write age and watchdog task heartbeat age are different clocks.
    updaterStateAgeSec:Number.isFinite(updaterStampMs)?Math.max(0,Math.floor((now-updaterStampMs)/1000)):null,
    updaterTaskHeartbeatAgeSec:updaterService&&typeof updaterService.heartbeatAgeSec==='number'?updaterService.heartbeatAgeSec:null,
  };

  return {
    queue:{
      eligibleBacklogCount:dispatchableJobs.length,
      eligibleIdleWorkers:eligibleResourceIds.size,
      activeWorkCount:Number(activeRow.rows[0]?.count||0),
      backlogStableForMs:Math.max(0,now-oldestEligibleMs),
    },
    terminalJobs:terminalRows.rows.map(row=>({
      id:row.id,status:row.status,leaseUntil:row.lease_until||null,resourceStillBound:row.resource_still_bound===true,
      completedAgeMs:Math.max(0,now-new Date(row.completed_at).getTime()),
    })),
    activeAssignments:assignmentRows.rows.map(row=>({
      jobId:row.job_id,status:row.status,employeeId:row.employee_id,resourceId:row.resource_id,
      healthState:row.health_state,credentialState:row.credential_state,cooldownUntil:row.cooldown_until||null,
    })),
    reviews,
    dependencies,
    runtime:{expectedSha,installedSha,gateSha:runtimeIdentity.gateSha,canonicalSourceSha:runtimeIdentity.canonicalSourceSha},
    service:{healthy:true,functionalFailures},
    watchdog:{
      ...(typeof updaterHealthy==='boolean'?{updaterHealthy}:{}),
      ...(typeof watchdogHealthy==='boolean'?{watchdogHealthy}:{}),
      healthDetails:watchdogHealthDetails,
    },
  };
}

async function persistSelfAuditResult(result,store=pool,{nowMs=Date.now(),cooldownMs=10*60*1000}={}){
  let materialized=0,deduped=0,resolved=0;
  const openRows=(await store.query("select signature,contract_id,status,last_materialized_at,count from tigeriq_self_audit_anomalies where status='OPEN'")).rows||[];
  const toResolve=anomalyResolutionSignatures(openRows,result.anomalies,result.evaluatedContractIds);
  for(const signature of toResolve){
    await store.query("update tigeriq_self_audit_anomalies set status='RESOLVED' where signature=$1",[signature]);
    await event('SELF_AUDIT_RESOLVED',{signature});
    resolved++;
  }
  for(const a of result.anomalies){
    const existing=(await store.query('select signature,status,last_materialized_at,count from tigeriq_self_audit_anomalies where signature=$1',[a.signature])).rows[0]||null;
    const decision=anomalyMaterializationDecision(existing,a,{nowMs,cooldownMs});
    await store.query(`insert into tigeriq_self_audit_anomalies(signature,contract_id,severity,status,first_seen_at,last_seen_at,last_materialized_at,count,evidence)
      values($1,$2,$3,'OPEN',to_timestamp($4::double precision/1000.0),to_timestamp($4::double precision/1000.0),case when $5 then to_timestamp($4::double precision/1000.0) else null end,1,$6::jsonb)
      on conflict(signature) do update set
        contract_id=excluded.contract_id,severity=excluded.severity,status='OPEN',last_seen_at=excluded.last_seen_at,
        last_materialized_at=case when $5 then excluded.last_seen_at else tigeriq_self_audit_anomalies.last_materialized_at end,
        count=tigeriq_self_audit_anomalies.count+1,evidence=excluded.evidence`,
      [a.signature,a.contractId,a.severity,nowMs,decision.materialize,JSON.stringify(a.evidence||{})]);
    if(decision.materialize){
      materialized++;
      await event('SELF_AUDIT_ANOMALY',{signature:a.signature,contractId:a.contractId,severity:a.severity,key:a.key,evidence:a.evidence,materializationReason:decision.reason});
    }else deduped++;
  }
  await event('SELF_AUDIT_SCAN',{contractCount:result.contractCount,anomalyCount:result.anomalies.length,materialized,deduped,resolved});
  return {materialized,deduped,resolved};
}

async function githubCreateAutonomousRcaIssue(spec){
  if(globalThis.process?.env?.TIGERIQ_DISABLE_AUTO_ISSUE_CREATION === 'true'){
    return {number:null,html_url:null,skipped:true};
  }
  if(!GITHUB_TOKEN)throw Object.assign(new Error('GITHUB_TOKEN_MISSING'),{kind:'credential'});
  const url=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues`;
  return fetchJson(url,{
    method:'POST',
    headers:{
      Accept:'application/vnd.github+json',
      Authorization:`Bearer ${GITHUB_TOKEN}`,
      'Content-Type':'application/json',
      'User-Agent':'TigerIQ-Core-Autonomous-RCA',
    },
    body:JSON.stringify({title:spec.title,body:spec.body}),
  },10000);
}

async function githubAutonomousRcaIssueLifecycle(issueNumber){
  const n=Number(issueNumber||0);
  if(!Number.isInteger(n)||n<=0)return{state:'unknown',stateReason:'unknown',issue:null};
  if(!GITHUB_TOKEN)return{state:'unknown',stateReason:'unknown',issue:null};
  try{
    const url=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues/${n}`;
    const issue=await fetchJson(url,{headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'User-Agent':'TigerIQ-Core-Autonomous-RCA'}},10000);
    return{
      state:String(issue?.state||'unknown').toLowerCase(),
      stateReason:String(issue?.state_reason||'unknown').toLowerCase(),
      issue,
    };
  }catch{return{state:'unknown',stateReason:'unknown',issue:null};}
}

async function githubRearmAutonomousRcaIssue(issueNumber,rca,currentIssue=null){
  const n=Number(issueNumber||0);
  if(!Number.isInteger(n)||n<=0)throw new Error('RCA_CANONICAL_ISSUE_INVALID');
  if(!GITHUB_TOKEN)throw Object.assign(new Error('GITHUB_TOKEN_MISSING'),{kind:'credential'});
  const current=currentIssue||((await githubAutonomousRcaIssueLifecycle(n)).issue);
  if(!current)throw new Error('RCA_CANONICAL_ISSUE_UNAVAILABLE');
  const familyMarker=`RCA_FAMILY_KEY=${rca.rcaFamilyKey}`;
  const priorBody=String(current.body||'');
  // Never elevate a canonical issue with Owner/P0, manual or review-only restrictions.
  // Scan all historical lines: a new leading recurrence contract cannot bypass older holds.
  const ownerGate=/^(?:PRIORITY\s*=\s*P0|OWNER_HOLD\s*=\s*(?:true|1)|OWNER_GATE\s*=\s*true|OWNER_APPROVAL_REQUIRED\s*=\s*true|MANUAL_GATE\s*=\s*true|REVIEW_ONLY\s*=\s*true|NO_CODE_CHANGE\s*=\s*true|AUTO_QUEUE\s*=\s*EXCLUDED[^\r\n]*|TIGERIQ_EXECUTABLE\s*=\s*false|CURRENT_STATE\s*=\s*BLOCKED_[^\r\n]*)\s*$/mi;
  if(ownerGate.test(priorBody))throw new Error('RCA_CANONICAL_OWNER_GATE');

  // Rearm with the same full Lifecycle V2 contract used for first materialization.
  // The previous terminal body is retained only behind a HISTORICAL fence so the
  // validator/router cannot mistake stale fields for the current executable header.
  const historicalDivider='--- HISTORICAL PRIOR TERMINAL STATE ---';
  const dividerToken='\n\n'+historicalDivider+'\n\n';
  const currentSegment=priorBody.includes(dividerToken)
    ?priorBody.slice(0,priorBody.indexOf(dividerToken))
    :priorBody;
  const rearmEvidenceMarker=`RCA_REARM_EVIDENCE_HASH=${rca.evidenceHash}`;
  const alreadyRearmed=/^RCA_REARM=true\s*$/m.test(currentSegment)
    &&currentSegment.split(/\r?\n/).some(line=>line.trim()===familyMarker)
    &&currentSegment.split(/\r?\n/).some(line=>line.trim()===rearmEvidenceMarker);

  let body=priorBody;
  if(!alreadyRearmed){
    const proposal=buildImprovementWorkOrder(rca);
    const sourceLine=`SOURCE=SELF_AUDIT:${rca.anomalySignature}`;
    const recurrenceSource=`SOURCE=SELF_AUDIT_RECURRENCE:${rca.anomalySignature}`;
    const evidenceLine=`EVIDENCE_HASH=${rca.evidenceHash}`;
    let authoritative=String(proposal.body||'').replace(sourceLine,recurrenceSource);
    authoritative=authoritative.replace(evidenceLine,[
      evidenceLine,
      'RCA_REARM=true',
      rearmEvidenceMarker,
      'SUPERSEDES_PRIOR_TERMINAL_STATE_BELOW=true',
    ].join('\n'));
    if(!authoritative.includes('WORK_ORDER_LIFECYCLE=V2')
      ||!authoritative.includes(recurrenceSource)
      ||!authoritative.includes(rearmEvidenceMarker))
      throw new Error('RCA_CANONICAL_REARM_V2_BUILD_FAILED');
    body=`${authoritative}\n\n${historicalDivider}\n\n${priorBody}`;
  }
  const url=`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/issues/${n}`;
  return fetchJson(url,{
    method:'PATCH',
    headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'Content-Type':'application/json','User-Agent':'TigerIQ-Core-Autonomous-RCA'},
    body:JSON.stringify({state:'open',body}),
  },10000);
}

// Recover canonical GitHub issues when PostgreSQL event history is incomplete.
// Never create if the search is unavailable, partial or ambiguous.
async function githubFindAutonomousRcaCanonical(familyKey){
  if(!GITHUB_TOKEN)throw new Error('RCA_CANONICAL_SEARCH_TOKEN_MISSING');
  const marker=`RCA_FAMILY_KEY=${familyKey}`;
  const q=`repo:${GITHUB_OWNER}/${GITHUB_REPO} is:issue in:body "${marker}"`;
  const url='https://api.github.com/search/issues?q='+encodeURIComponent(q)+'&per_page=100';
  const found=await fetchJson(url,{
    headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${GITHUB_TOKEN}`,'User-Agent':'TigerIQ-Core-Autonomous-RCA'},
  },10000);
  if(!found||found.incomplete_results===true||!Array.isArray(found.items)
     ||!Number.isInteger(found.total_count)||found.total_count>100){
    throw new Error('RCA_CANONICAL_SEARCH_UNVERIFIED');
  }
  const matches=[];
  for(const item of found.items){
    const candidate=await githubAutonomousRcaIssueLifecycle(item?.number);
    if(!candidate.issue||candidate.state==='unknown')throw new Error('RCA_CANONICAL_CANDIDATE_UNAVAILABLE');
    if(String(candidate.issue.body||'').replace(/\r\n/g,'\n').split('\n').some(line=>line.trim()===marker))
      matches.push(candidate);
  }
  if(matches.length>1)throw new Error('RCA_CANONICAL_MULTIPLE_MATCHES');
  return matches[0]||null;
}

async function materializeAutonomousRca({store=pool}={}){
  // Production: hold PG session lease throughout discovery, intent, GitHub mutation and receipt.
  if(typeof store.connect!=='function')return materializeAutonomousRcaUnlocked({store});
  const guarded=await withCoreRcaPgLease(store,()=>materializeAutonomousRcaUnlocked({store}));
  return guarded.admitted?guarded.outcome:
    {candidates:0,workOrders:0,ownerExceptions:0,observeOnly:0,deduped:0,blocked:0,skipped:'ANOTHER_CORE_OWNS_RCA_LOCK'};
}
async function materializeAutonomousRcaUnlocked({store=pool}={}){
  if(globalThis.process?.env?.TIGERIQ_DISABLE_AUTO_ISSUE_CREATION === 'true'){
    return {candidates:0,workOrders:0,ownerExceptions:0,observeOnly:0,deduped:0,blocked:0,skipped:'AUTO_ISSUE_CREATION_DISABLED'};
  }
  const rows=(await store.query(`select signature,contract_id,severity,status,count,evidence
    from tigeriq_self_audit_anomalies
    where status='OPEN' and count>=2
    order by last_seen_at asc limit 20`)).rows||[];
  const rcas=dedupeAutonomousRca(rows.map(row=>classifyAutonomousRca({
    signature:row.signature,contract_id:row.contract_id,
    evidence:{...(row.evidence||{}),severity:row.severity,observationCount:Number(row.count||0)},
  })));
  let workOrders=0,ownerExceptions=0,observeOnly=0,deduped=0,blocked=0;
  for(const rca of rcas){
    const mode=rca.hardGate?'OWNER_EXCEPTION':(!rca.selfFixable?'OBSERVE_ONLY':'WORK_ORDER');
    const priorType=mode==='OWNER_EXCEPTION'?'AUTONOMOUS_RCA_OWNER_EXCEPTION':mode==='OBSERVE_ONLY'?'AUTONOMOUS_RCA_OBSERVE_ONLY':'AUTONOMOUS_RCA_WORK_ORDER';
    const priorRows=(await store.query(`select type,data from tigeriq_events
      where type=$1 and (
        data->>'rcaFamilyKey'=$2
        or (
          coalesce(data->>'rcaFamilyKey','')=''
          and data#>>'{provenance,contractId}'=$3
          and data->>'class'=$4
          and coalesce(nullif(data->>'affectedScope',''),$3)=$5
        )
      )
      order by seq desc limit 20`,[priorType,rca.rcaFamilyKey,rca.contractId,rca.class,rca.affectedScope])).rows||[];
    let prior=null,priorIssueState='unknown',priorStateReason='unknown',priorIssue=null;
    if(priorType==='AUTONOMOUS_RCA_WORK_ORDER'){
      const evaluated=[];
      for(const candidate of priorRows){
        const lifecycle=await githubAutonomousRcaIssueLifecycle(candidate.data?.issueNumber);
        evaluated.push({candidate,lifecycle});
      }
      const selected=evaluated.find(x=>x.lifecycle.state==='open')
        ||evaluated.find(x=>x.lifecycle.state==='closed'&&x.lifecycle.stateReason==='completed')
        ||evaluated[0]
        ||null;
      if(selected){
        prior=selected.candidate;
        priorIssueState=selected.lifecycle.state;
        priorStateReason=selected.lifecycle.stateReason;
        priorIssue=selected.lifecycle.issue;
      }
      if(!prior){
        try{
          const recovered=await githubFindAutonomousRcaCanonical(rca.rcaFamilyKey);
          if(recovered){
            prior={type:'AUTONOMOUS_RCA_WORK_ORDER',data:{issueNumber:recovered.issue.number}};
            priorIssueState=recovered.state;
            priorStateReason=recovered.stateReason;
            priorIssue=recovered.issue;
            await event('AUTONOMOUS_RCA_WORK_ORDER',{
              rcaFamilyKey:rca.rcaFamilyKey,issueNumber:Number(recovered.issue.number),
              source:'CANONICAL_RECOVERED_FROM_GITHUB',provenance:rca.provenance,
            });
          }
        }catch(error){
          blocked++;
          await event('AUTONOMOUS_RCA_MATERIALIZATION_BLOCKED',{
            rcaFamilyKey:rca.rcaFamilyKey,reason:String(error?.message||error).slice(0,200),
          });
          continue;
        }
      }
    }else prior=priorRows[0]||null;
    const canonicalAction=autonomousRcaCanonicalAction({mode,priorType:prior?.type,priorIssueState,priorStateReason});
    if(canonicalAction==='REARM_CANONICAL'){
      try{
        const canonicalIssueNumber=Number(prior?.data?.issueNumber)||null;
        const issue=await githubRearmAutonomousRcaIssue(canonicalIssueNumber,rca,priorIssue);
        await event('AUTONOMOUS_RCA_CANONICAL_REARMED',{
          rcaSignature:rca.rcaSignature,rcaFamilyKey:rca.rcaFamilyKey,anomalySignature:rca.anomalySignature,class:rca.class,
          affectedScope:rca.affectedScope,evidenceHash:rca.evidenceHash,canonicalIssueNumber:Number(issue?.number)||canonicalIssueNumber,
          priorIssueState,priorStateReason,provenance:rca.provenance,
        });
        deduped++;continue;
      }catch(error){
        blocked++;
        await event('AUTONOMOUS_RCA_CANONICAL_REARM_BLOCKED',{
          rcaSignature:rca.rcaSignature,rcaFamilyKey:rca.rcaFamilyKey,anomalySignature:rca.anomalySignature,class:rca.class,
          affectedScope:rca.affectedScope,priorIssueNumber:Number(prior?.data?.issueNumber)||null,
          reason:String(error?.code||error?.message||error).slice(0,240),
        });
        continue;
      }
    }
    if(autonomousRcaMaterializationDedupe({mode,priorType:prior?.type,priorIssueState,priorStateReason})){
      await event('AUTONOMOUS_RCA_FAMILY_DEDUPED',{
        rcaSignature:rca.rcaSignature,rcaFamilyKey:rca.rcaFamilyKey,anomalySignature:rca.anomalySignature,class:rca.class,
        affectedScope:rca.affectedScope,canonicalAction,priorIssueNumber:Number(prior?.data?.issueNumber)||null,
        priorIssueState,priorStateReason,evidenceHash:rca.evidenceHash,provenance:rca.provenance,
      });
      deduped++;continue;
    }
    if(rca.hardGate){
      const exception=buildOwnerException(rca);
      await event('AUTONOMOUS_RCA_OWNER_EXCEPTION',{...exception,affectedScope:rca.affectedScope,confidence:rca.confidence,provenance:rca.provenance});
      ownerExceptions++;continue;
    }
    if(!rca.selfFixable){
      await event('AUTONOMOUS_RCA_OBSERVE_ONLY',{
        rcaSignature:rca.rcaSignature,rcaFamilyKey:rca.rcaFamilyKey,anomalySignature:rca.anomalySignature,class:rca.class,
        affectedScope:rca.affectedScope,confidence:rca.confidence,evidenceHash:rca.evidenceHash,provenance:rca.provenance,
        reason:'NO_SAFE_AUTOMATIC_MUTATION',
      });
      observeOnly++;continue;
    }
    try{
      if(mode==='WORK_ORDER'){
        const intent=(await store.query(
          "select 1 from tigeriq_events where type='AUTONOMOUS_RCA_CREATE_INTENT' and data->>'rcaFamilyKey'=$1 limit 1",
          [rca.rcaFamilyKey],
        )).rows||[];
        if(intent.length)throw new Error('RCA_CANONICAL_CREATE_INTENT_UNRESOLVED');
        // Durable before POST: a crash plus delayed GitHub search indexing cannot create a duplicate.
        await event('AUTONOMOUS_RCA_CREATE_INTENT',{
          rcaFamilyKey:rca.rcaFamilyKey,evidenceHash:rca.evidenceHash,provenance:rca.provenance,
        });
      }
      const spec=buildImprovementWorkOrder(rca);
      const issue=await githubCreateAutonomousRcaIssue(spec);
      await event('AUTONOMOUS_RCA_WORK_ORDER',{
        rcaSignature:rca.rcaSignature,rcaFamilyKey:rca.rcaFamilyKey,anomalySignature:rca.anomalySignature,class:rca.class,
        affectedScope:rca.affectedScope,confidence:rca.confidence,evidenceHash:rca.evidenceHash,provenance:rca.provenance,
        issueNumber:Number(issue?.number)||null,issueUrl:String(issue?.html_url||''),resourceScope:spec.resourceScope,
      });
      workOrders++;
    }catch(error){
      blocked++;
      await event('AUTONOMOUS_RCA_MATERIALIZATION_BLOCKED',{
        rcaSignature:rca.rcaSignature,rcaFamilyKey:rca.rcaFamilyKey,anomalySignature:rca.anomalySignature,class:rca.class,
        affectedScope:rca.affectedScope,reason:String(error?.code||error?.message||error).slice(0,240),
      });
    }
  }
  return{candidates:rcas.length,workOrders,ownerExceptions,observeOnly,deduped,blocked};
}

async function probeMainCiGate(){
  if(!GITHUB_TOKEN)return {state:'UNKNOWN',reason:'GITHUB_TOKEN_MISSING'};
  const url='https://api.github.com/repos/'+encodeURIComponent(GITHUB_OWNER)+'/'+encodeURIComponent(GITHUB_REPO);
  const headers={Accept:'application/vnd.github+json',Authorization:'Bearer '+GITHUB_TOKEN,
    'User-Agent':'TigerIQ-Core-Continuous-Verify'};
  // Owner 2026-11-29 retired Actions. Observe exact source identity only;
  // absence of a local receipt is UNKNOWN, never a legacy Actions stall.
  const commit=await fetchJson(url+'/commits/main',{headers},8000);
  const sha=String(commit?.sha||'').trim();
  if(!/^[a-f0-9]{40}$/i.test(sha))return {state:'UNKNOWN',reason:'MAIN_SHA_UNVERIFIED'};
  return observeRetiredActionsMainCi({mainSha:sha});
}

export async function runSelfAuditScan({store=pool,nowMs=Date.now()}={}){
  const snapshot=await collectSelfAuditSnapshot(store);
  if(store===pool){
    try{
      snapshot.mainCi=await probeMainCiGate();
      await event('MAIN_CI_GATE_OBSERVED',{
        mainSha:snapshot.mainCi?.mainSha||null,state:snapshot.mainCi?.state||'UNKNOWN',
        reason:snapshot.mainCi?.reason||null,
        affected:snapshot.mainCi?.affected||[],
      });
    }catch(error){
      // Probe loss is UNKNOWN, not a fabricated failure; next existing
      // five-minute Core audit naturally retries without a second scheduler.
      await event('MAIN_CI_GATE_PROBE_UNAVAILABLE',{
        reason:String(error?.message||error).slice(0,120),
      });
    }
  }
  const result=evaluateSelfAudit(snapshot,{nowMs});
  const persistence=await persistSelfAuditResult(result,store,{nowMs});
  let rca={candidates:0,workOrders:0,ownerExceptions:0,observeOnly:0,deduped:0,blocked:0,skipped:store===pool?null:'CUSTOM_STORE'};
  if(store===pool){
    try{rca=await materializeAutonomousRca({store});}
    catch(error){
      rca={...rca,blocked:1,error:String(error?.code||error?.message||error).slice(0,240)};
      await event('AUTONOMOUS_RCA_SCAN_ERROR',{error:rca.error});
    }
  }
  return {...result,...persistence,rca};
}

async function selfAuditStatus(){
  const anomalies=(await pool.query(`select signature,contract_id,severity,status,first_seen_at,last_seen_at,last_materialized_at,count,evidence
    from tigeriq_self_audit_anomalies order by last_seen_at desc limit 100`)).rows;
  return {ok:true,contracts:SELF_AUDIT_CONTRACTS,anomalies};
}

export async function startSelfCheck(runtime={}){
  const now=runtime?.now?runtime.now():Date.now();
  const lightInterval=runtime?.lightIntervalMs??10*60*1000;
  const deepInterval=runtime?.deepIntervalMs??CONTINUOUS_VERIFY_CADENCE_MS;
  const store=runtime?.store||pool;
  if(!lastLightAudit||now-lastLightAudit>=lightInterval){
    lastLightAudit=now;
    const healthMetrics={ok:true,uptimeSec:Math.floor(process.uptime()),timestamp:new Date(now).toISOString()};
    try{
      if(typeof store.persist==='function')await store.persist('SELF_CHECK_LIGHT',healthMetrics);
      else await store.query("insert into tigeriq_events(type,data) values($1,$2)",['SELF_CHECK_LIGHT',JSON.stringify(healthMetrics)]);
    }catch(err){console.error(JSON.stringify({event:'SELF_CHECK_LIGHT_ERROR',error:String(err?.message||err)}));}
  }
  if(!activeDeepAudit&&cadenceContinuousVerifyDue({nowMs:now,lastRunMs:lastDeepAudit,cadenceMs:deepInterval})){
    activeDeepAudit=true;lastDeepAudit=now;
    try{
      if(typeof runtime.audit==='function')await runtime.audit();
      else if(typeof store.persist==='function'){
        await store.persist('SELF_CHECK_DEEP',{ok:true,auditType:'expected-behavior',contractCount:SELF_AUDIT_CONTRACTS.length,timestamp:new Date(now).toISOString()});
      }else await runSelfAuditScan({store,nowMs:now});
    }catch(err){console.error(JSON.stringify({event:'SELF_CHECK_DEEP_ERROR',error:String(err?.message||err)}));}
    finally{activeDeepAudit=false;}
  }
}

async function loop(){
  while(!stop){const t=Date.now();
    try{
      const preflightCheck = runExecutionPreflight({ state: { status: 'running', runtimeIsolation: true } });
      if (!preflightCheck.ok) {
        console.error(JSON.stringify({ event: 'PREFLIGHT_CHECK_FAILED', errors: preflightCheck.errors }));
      }
      if(t-lastRefresh>5000){await refreshResources();lastRefresh=t;}
      if(t-lastRecover>10000){await recoverStale();await recoverFailedCampaignJobsAfterRuntimeSourceChange();await recoverManagerExhaustionStallAfterRuntimeSourceChange();await reconcileFailedSafeAutoworkObjectives();lastRecover=t;}
      if(t-lastR04IndependentReview>5000){lastR04IndependentReview=t;await reconcileNativeR04IndependentReview();}
      if(t-lastOpenClawObjectiveReconcile>3000){await reconcileCoreDirectPcOperatorObjectives();await reconcileCoreOpenClawBoundedObjectives();lastOpenClawObjectiveReconcile=t;}
      if(!managerTickRunning&&t-lastManager>MANAGER_IDLE_MS){lastManager=t;managerTickRunning=true;void managerTick().catch(error=>console.error(JSON.stringify({event:'MANAGER_TICK_ERROR',error:String(error?.message||error)}))).finally(()=>{managerTickRunning=false;});}
      if(t-lastProbe>60000){await probeReadyResources();lastProbe=t;}
      if(!isOwnerStoppedEmployee(OLLAMA_EMPLOYEE_ID)&&!apiDoctorScanRunning&&t-lastApiDoctor>API_DOCTOR_INTERVAL_MS){lastApiDoctor=t;apiDoctorScanRunning=true;void runApiDoctorScan().catch(error=>console.error(JSON.stringify({event:'API_DOCTOR_SCAN_ERROR',error:String(error?.message||error)}))).finally(()=>{apiDoctorScanRunning=false;});}
      if(t-lastFailureLearning>FAILURE_LEARNING_INTERVAL_MS){lastFailureLearning=t;await runFailureLearningScan();}
      if(t-lastContinuousVerifyRecovery>=60000){
        lastContinuousVerifyRecovery=t;
        await recoverPersistedContinuousVerify();
      }
      const runtimeTrigger=observeRuntimeContinuousVerify();
      if(runtimeTrigger)await event('CONTINUOUS_VERIFY_TRIGGER_QUEUED',{kind:runtimeTrigger.kind,key:runtimeTrigger.key,previousSha:runtimeTrigger.previousSha||null,currentSha:runtimeTrigger.currentSha||null});
      await runPendingContinuousVerify();
      await startSelfCheck({ now: () => Date.now(), store: pool });
      let dispatchedCount = 0;
      const currentMaxParallel = getDynamicMaxParallel();
      while(active.size < currentMaxParallel){
        const j = await claimJob();
        if(!j) {
          const eligiblePendingCount=(await pool.query(`select count(*)::int as count
            from tigeriq_jobs j
            join tigeriq_objectives o on o.id=j.objective_id
            where (j.status='queued' or (j.status='waiting_resource' and coalesce(j.next_attempt_at,now())<=now()))
              and j.attempts<j.max_attempts
              and o.status='active'`)).rows[0]?.count||0;
          const eligibleIdleWorkers=(await pool.query(`select count(*)::int as count
            from tigeriq_ai_resources
            where enabled=true
              and credential_state in ('LOCAL','READY')
              and health_state in ('READY','ONLINE')
              and current_job_id is null
              and (cooldown_until is null or cooldown_until<=now())`)).rows[0]?.count||0;
          const fault=routingFault({
            eligibleBacklogCount:eligiblePendingCount,
            activeWorkCount:active.size,
            eligibleIdleWorkers,
          });
          if(detectIdleWithBacklog(active.size,eligiblePendingCount)){
            console.log(JSON.stringify({
              event:fault.fault?'ROUTING_FAULT':'IDLE_WITH_ELIGIBLE_BACKLOG',
              timestamp:new Date().toISOString(),
              eligiblePendingCount,
              eligibleIdleWorkers,
              activeWorkCount:active.size,
            }));
          }
          if(fault.fault){
            await event('ROUTING_FAULT',{
              eligibleBacklogCount:eligiblePendingCount,
              eligibleIdleWorkers,
              activeWorkCount:active.size,
              recovery:'BOUNDED_RECLAIM',
            });
            await sleep(100);
            const recovered=await claimJob();
            if(recovered){
              await event('ROUTING_FAULT_RECOVERED',{jobId:recovered.id,objectiveId:recovered.objective_id});
              active.add(recovered.id);
              void runJob(recovered).finally(()=>active.delete(recovered.id));
              continue;
            }
          }
          break;
        }
        dispatchedCount++;
        active.add(j.id);
        void runJob(j).finally(()=>active.delete(j.id));
      }
    }catch(e){console.error(JSON.stringify({event:'CORE_LOOP_ERROR',error:String(e?.message||e)}));}
    await sleep(POLL_MS);
  }
}
await initDb();
await ensureSharedResourceLeaseTable(pool);
await ensureNv07CanaryReservationIndex(pool);
await ensureNv07CanaryReceiptIndex(pool);
await recoverExpiredSharedResourceLeases(pool);
await initMobileWorkerTables(pool);
await recoverAfterCoreRestart();
await refreshResources();
await recoverFailedCampaignJobsAfterRuntimeSourceChange();
await recoverManagerExhaustionStallAfterRuntimeSourceChange();
const loopbackServer=HOST==='127.0.0.1'?null:createServer(server.listeners('request')[0]);
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(PORT,HOST,resolve);});
if(loopbackServer)await new Promise((resolve,reject)=>{loopbackServer.once('error',reject);loopbackServer.listen(PORT,'127.0.0.1',resolve);});
void probeReadyResources();
// NV09 is on-demand only after cloud Coding APIs are unavailable. No automatic canary.
console.log(JSON.stringify({event:'TIGERIQ_CORE_STARTED',host:HOST,loopbackHost:'127.0.0.1',loopbackListener:Boolean(loopbackServer),port:PORT,pid:process.pid,resources:resources.length}));
const closeCoreServers=()=>{stop=true;server.close();loopbackServer?.close();};
process.on('SIGINT',closeCoreServers);process.on('SIGTERM',closeCoreServers);
await loop(); await pool.end();
