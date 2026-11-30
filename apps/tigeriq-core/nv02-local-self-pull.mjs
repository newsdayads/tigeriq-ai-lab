import {completionProof} from '../shared/work-center-history.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { open, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const NV02_LOCAL_GITHUB_SELF_PULL = 'P1_P5_ONLY';
export const NV02_READY_NO_ELIGIBLE_WORK = 'READY_NO_ELIGIBLE_WORK';
export const NV02_LEASE_MARKER = '[TIGERIQ_NV02_LEASE_V1]';
export const NV02_RELEASE_MARKER = '[TIGERIQ_NV02_RELEASE_V1]';
export const NV02_TAKEOVER_STALE_MS = 15 * 60 * 1000;
export const NV02_TAKEOVER_NO_PROGRESS_ROUNDS = 3;

const PRIORITIES = new Set(['P1', 'P2', 'P3', 'P4', 'P5']);
export const NV02_PRIMARY_CAPABILITIES = new Set(['general', 'reasoning', 'ui']);
export const NV02_FALLBACK_CAPABILITIES = new Set(['analysis', 'research', 'documentation', 'evidence', 'read_only', 'coding', 'knowledge', 'audit', 'maintenance', 'review']);
const HARD_GATE_MARKERS = /(?:production|paid|credential|security|destructive|irreversible|app[._-]?chrome)/i;
const DIRECT_PATH_CAPABILITIES = new Set(['pc_operator', 'device_bound']);
const LOCKED_WORKER_FIELDS = ['TARGET_EMPLOYEE', 'ASSIGNED_EXECUTOR', 'EXECUTOR', 'PRIMARY_EMPLOYEE'];
const localClaimLocks = new Set();
const localClaimFiles = new Map();

async function acquireLocalClaimLock(lockKey, ttlMs) {
  const path = join(tmpdir(), `tigeriq-nv02-${createHash('sha256').update(lockKey).digest('hex')}.lock`);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(path, 'wx');
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString(), lockKey }));
      localClaimFiles.set(lockKey, { handle, path });
      localClaimLocks.add(lockKey);
      return true;
    } catch (error) {
      if (error?.code !== 'EEXIST' || attempt) return false;
      try {
        if (Date.now() - (await stat(path)).mtimeMs <= ttlMs) return false;
        await unlink(path);
      } catch { return false; }
    }
  }
  return false;
}

async function releaseLocalClaimLock(lockKey) {
  const lock = localClaimFiles.get(lockKey);
  localClaimFiles.delete(lockKey);
  localClaimLocks.delete(lockKey);
  if (!lock) return;
  await lock.handle.close().catch(() => {});
  await unlink(lock.path).catch(() => {});
}

function fields(body, { strict = false } = {}) {
  const result = {};
  for (const line of String(body || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Z][A-Z0-9_]{1,80})\s*=\s*(.+)$/i);
    if (!m) continue;
    const key=m[1].toUpperCase(), value=m[2].trim();
    if (Object.hasOwn(result,key) && strict) {
      if (result[key]!==value) result.METADATA_CONFLICT='true';
      continue;
    }
    // Existing no-heading V1 fixtures/contracts use last-write-wins within
    // their active preamble. H2-headed canonical V2 contracts are strict.
    result[key]=value;
  }
  return result;
}

export function nv02PrioritySummary(issue) {
  const m = String(issue?.title || '').match(/\b(P[0-5])\b/i) || String(issue?.priority || '').match(/^P[0-5]$/i);
  return m ? m[1].toUpperCase() : '';
}
function currentAuthoritySection(body) {
  const text = String(body || '').trimStart();
  // Authoritative metadata is always in the first contract section. Never let
  // an archived Markdown section override the current queue/lease authority.
  const firstH2 = text.match(/^##[ \t]+[^\r\n]+/m);
  const nextH2 = firstH2?.index === 0
    ? text.slice(firstH2[0].length).match(/^#{2,6}[ \t]+[^\r\n]+/m)
    : null;
  const headingEnd = firstH2?.index === 0
    ? (nextH2 ? firstH2[0].length + nextH2.index : text.length)
    : (firstH2?.index ?? text.length);
  const divider = text.match(/^ {0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/m);
  return text.slice(0, Math.min(headingEnd, divider?.index ?? text.length));
}
export function nv02WorkOrderMeta(issue) {
  const body=String(issue?.body||'').trimStart();
  return fields(currentAuthoritySection(body), { strict: /^##[ \t]+/.test(body) });
}

function nv02RearmEpochMs(issue) {
  const meta = nv02WorkOrderMeta(issue);
  const state = `${meta.CURRENT_STATE || ''} ${meta.STATE || ''}`;
  const explicitlyRearmed = meta.OWNER_REARM === 'true'
    || /REARM|READY_FOR_NV02_SELF_PULL/i.test(state);
  if (!explicitlyRearmed || meta.TIGERIQ_EXECUTABLE !== 'true' || meta.AUTO_QUEUE === 'EXCLUDED') return 0;
  const epoch = Date.parse(String(meta.REARMED_AT || meta.QUEUE_REARMED_AT || meta.EPOCH_STARTED_AT || ''));
  return Number.isFinite(epoch) ? epoch : 0;
}

export function nv02HasTerminalEvidence(issue, comments = []) {
  // A release comment claiming DONE is not a completion receipt. Require
  // GitHub's closed/completed state plus V2 checked steps and finish evidence.
  if (completionProof(issue).verified) return true;
  const epochMs=nv02RearmEpochMs(issue);
  return (Array.isArray(comments)?comments:[])
    .filter(c=>!epochMs||commentAtMs(c)>=epochMs)
    .some(c=>{
      const text=String(c?.body||'');
      if(!text.startsWith('[TIGERIQ_NV02_STEP_CHECKPOINT_V1]'))return false;
      const val=k=>String(text.match(new RegExp('^'+k+'=([^\\r\\n]+)$','m'))?.[1]||'').trim();
      return ['BLOCKED','EXTERNAL_WAIT'].includes(val('STATE'))
        &&val('WORK_ORDER')==='#'+Number(issue?.number)
        &&val('RESOURCE_SCOPE')===String(nv02WorkOrderMeta(issue).RESOURCE_SCOPE||'').trim()
        &&/^NV02-\d+-[0-9a-f-]+$/i.test(val('LEASE_ID'))
        &&val('EVIDENCE_READBACK_VERIFIED')==='true'
        &&/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(?:issues|pull|commit)\/[\w#/.?-]+$/i.test(val('EVIDENCE_URL'))
        &&val('BLOCKER').length>3;
    });
}
function workOrderRef(issueOrNumber) {
  const number = Number(typeof issueOrNumber === 'object' ? issueOrNumber?.number : issueOrNumber);
  return Number.isInteger(number) && number > 0 ? `#${number}` : '';
}

export function nv02LeaseAuthority(issue, leaseMeta = {}) {
  const expectedWorkOrder = workOrderRef(issue);
  const expectedScope = String(nv02WorkOrderMeta(issue).RESOURCE_SCOPE || '').trim();
  if (!expectedWorkOrder) return { valid: false, reason: 'WORK_ORDER_REQUIRED', workOrder: '', resourceScope: expectedScope };
  if (!expectedScope) return { valid: false, reason: 'RESOURCE_SCOPE_REQUIRED', workOrder: expectedWorkOrder, resourceScope: '' };
  const actualWorkOrder = String(leaseMeta?.workOrder || leaseMeta?.WORK_ORDER || '').trim();
  const actualScope = String(leaseMeta?.resourceScope || leaseMeta?.RESOURCE_SCOPE || '').trim();
  if (actualWorkOrder !== expectedWorkOrder) return { valid: false, reason: 'WORK_ORDER_MISMATCH', workOrder: expectedWorkOrder, resourceScope: expectedScope };
  if (actualScope !== expectedScope) return { valid: false, reason: 'RESOURCE_SCOPE_MISMATCH', workOrder: expectedWorkOrder, resourceScope: expectedScope };
  return { valid: true, reason: 'WORK_ORDER_AUTHORITY_VALID', workOrder: expectedWorkOrder, resourceScope: expectedScope };
}

function explicitTarget(meta) {
  const targets = LOCKED_WORKER_FIELDS.map((key) => String(meta[key] || '').trim()).filter(Boolean);
  return targets.find((target) => !/^NV02$/i.test(target)) || targets[0] || '';
}

export function nv02AssignedWorker(issue) {
  return String(explicitTarget(nv02WorkOrderMeta(issue)) || '').trim().toUpperCase();
}

function capabilityDirectPath(meta, capability) {
  if (!DIRECT_PATH_CAPABILITIES.has(capability)) return true;
  return meta.NV02_DIRECT_EXECUTION === 'true'
    || /^DIRECT$/i.test(String(meta.NV02_EXECUTION_PATH || ''))
    || /^DIRECT_/i.test(String(meta.NV02_EXECUTION_PATH || ''));
}

function selfReviewConflict(meta, capability) {
  const reviewWork = capability === 'review' || meta.REVIEW_ONLY === 'true' || meta.REVIEW_INDEPENDENT === 'true';
  const implementer = String(meta.IMPLEMENTER || meta.IMPLEMENTATION_OWNER || '').trim().toUpperCase();
  return reviewWork && implementer === 'NV02';
}

function independentCodingLaneReservation(meta) {
  const ownerProxy = String(meta.OWNER_PROXY || '').trim().toUpperCase();
  return ownerProxy === 'NV02' || meta.INDEPENDENT_REPAIR_REQUIRED === 'true';
}

function hardGateFields(meta) {
  const fields = Object.entries(meta)
    .filter(([key]) => !['CAPABILITY', 'MUTATION_OWNER', 'TARGET_EMPLOYEE', 'ASSIGNED_EXECUTOR', 'EXECUTOR', 'PRIMARY_EMPLOYEE', 'PREFERRED_REVIEWER'].includes(key))
    .filter(([key, raw]) => {
      const value = String(raw);
      // WORKSTREAM_ID is an opaque identifier, not a release action. Exempt
      // only the PRODUCTION segment in a versioned workstream identifier.
      // Other risk markers, free text, scopes and action fields remain gated.
      const checked = key === 'WORKSTREAM_ID' && /^[A-Z0-9]+(?:_[A-Z0-9]+)*_PRODUCTION_V[0-9]+$/.test(value)
        ? value.split('_').filter(token => token !== 'PRODUCTION').join('_')
        : value;
      return HARD_GATE_MARKERS.test(checked);
    })
    .map(([key]) => key);
  for (const key of ['APP_CHROME_MUTATION', 'APP_CHROME_SELF_MAINTENANCE']) {
    if (meta[key] === 'true' && !fields.includes(key)) fields.push(key);
  }
  return fields;
}

function dependenciesReady(meta, dependencies = new Map()) {
  const refs = String(meta.DEPENDS_ON || meta.DEPENDENCY || '').split(/[,\s]+/).map((x) => x.replace(/^#/, '')).filter(Boolean);
  return refs.every((ref) => {
    const value = dependencies instanceof Map ? dependencies.get(Number(ref)) : dependencies[Number(ref)];
    return value === true || value === 'closed' || value === 'completed' || value?.state === 'closed' || value?.state_reason === 'completed';
  });
}

function commentAtMs(comment) {
  const direct = Date.parse(String(comment?.updated_at || comment?.created_at || ''));
  if (Number.isFinite(direct)) return direct;
  const meta = fields(comment?.body);
  for (const key of ['HEARTBEAT_AT', 'PROGRESS_AT', 'UPDATED_AT', 'CLAIMED_AT', 'CREATED_AT']) {
    const value = Date.parse(String(meta[key] || ''));
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function workerMentioned(body, worker) {
  const text = String(body || '');
  const id = String(worker || '').toUpperCase();
  return [
    new RegExp(`^(?:WORKER|TARGET_EMPLOYEE|ASSIGNED_EXECUTOR|EXECUTOR|PRIMARY_EMPLOYEE|IMPLEMENTER)=${id}$`, 'mi'),
    new RegExp(`\\bImplementer:\\s*${id}\\b`, 'i'),
    new RegExp(`\\bworker[=:]\\s*${id}\\b`, 'i'),
  ].some((pattern) => pattern.test(text));
}

function progressMarker(body) {
  return /\[(?:CLAIM|PROGRESS|RESULT|HEARTBEAT)\]/i.test(String(body || ''))
    || /^(?:STATE|CURRENT_STATE)=(?:WORKING|READY|STALLED|BLOCKED|DONE|COMPLETED)$/mi.test(String(body || ''))
    || /^(?:HEARTBEAT_AT|PROGRESS_AT)=/mi.test(String(body || ''));
}

function noProgressRounds(issue, comments) {
  let rounds = 0;
  for (const text of [String(issue?.body || ''), ...(Array.isArray(comments) ? comments.map((x) => String(x?.body || '')) : [])]) {
    const match = text.match(/^(?:NO_PROGRESS_ROUNDS|STALL_COUNT|STALLED_ROUNDS)=(\d+)$/mi);
    if (match) rounds = Math.max(rounds, Number(match[1]) || 0);
  }
  return rounds;
}

function takeoverWorkerBlocked(issue, comments, target) {
  const texts = [String(issue?.body || ''), ...(Array.isArray(comments) ? comments.map((x) => String(x?.body || '')) : [])];
  for (const text of texts) {
    if (!/(?:STATE|CURRENT_STATE)=BLOCKED/i.test(text)) continue;
    if (target && !workerMentioned(text, target) && !new RegExp(`\\b${target}\\b`, 'i').test(text)) continue;
    const reason = String(text.match(/^(?:BLOCKER|BLOCKED_REASON|REASON)=(.+)$/mi)?.[1] || text);
    if (/owner|hold|dependency|production|paid|credential|security|destructive|irreversible|external[_ -]?wait/i.test(reason)) continue;
    if (/worker|transport|timeout|stall|retry|offline|unavailable|no[_ -]?heartbeat|capabil/i.test(reason)) return true;
  }
  return false;
}

function codingLaneFallbackStatus(meta, comments = [], { nowMs = Date.now(), staleMs = NV02_TAKEOVER_STALE_MS } = {}) {
  if (!independentCodingLaneReservation(meta)) return null;
  const ordered = [...(Array.isArray(comments) ? comments : [])]
    .sort((a, b) => (commentAtMs(a) - commentAtMs(b)) || (Number(a?.id || 0) - Number(b?.id || 0)));
  let latest = null;
  const failedObjectives = new Set();
  for (const comment of ordered) {
    const text = String(comment?.body || '');
    const objectiveId = text.match(/\b(CODEOBJ-[0-9A-Za-z-]+)\b/i)?.[1]?.toUpperCase() || '';
    const at = commentAtMs(comment);
    const blockedMarker = /\[(?:BLOCKED_FINAL|BỊ CHẶN)\]/i.test(text);
    const hardReason = /\b(?:HARD_BLOCKER|OWNER_HOLD|DEPENDENCY_NOT_READY|BROWSER_AUTH|AUTHORIZATION_REQUIRED|HUMAN_POLICY|SCOPE_VIOLATION|OUT_OF_SCOPE|POLICY_BLOCK|POLICY_REJECT|SECURITY|CREDENTIAL|PAID|DESTRUCTIVE|IRREVERSIBLE|PRODUCTION|APP_CHROME|ISSUE_CLOSED_OR_SUPERSEDED|SUPERSEDED|CANCELLED|CANCELED)\b/i.test(text)
      || /REVIEW_(?:REJECTED|CHANGES).*HUMAN/i.test(text);
    const terminalHardBlock = blockedMarker && hardReason;
    const retryScheduled = objectiveId && /\[(?:RETRY_SCHEDULED|LÊN LỊCH THỬ LẠI)\]/i.test(text);
    const completed = objectiveId && (
      /\bis completed\b/i.test(text)
      || /\[(?:RESULT|KẾT QUẢ)\][\s\S]*\b(?:completed|done|hoàn tất)\b/i.test(text)
    );
    const structuralActive = objectiveId && !retryScheduled && (
      /\[(?:CLAIM|RETRY_DISPATCHED|RECOVERY_REARMED|STALE_RESULT_REARMED|REOPEN_REARMED|KÍCH HOẠT LẠI|TIẾP NHẬN)\]/i.test(text)
      || /accepted this issue as\s+CODEOBJ-/i.test(text)
      || /Automatic coding pipeline is active/i.test(text)
    );
    const terminalFailure = !terminalHardBlock && (
      /RETRY_BUDGET_EXHAUSTED/i.test(text)
      || (objectiveId && blockedMarker)
    );
    const progressActive = objectiveId && !structuralActive && !retryScheduled && !completed && !terminalHardBlock && !terminalFailure
      && !/\bis failed\b|CODING_ALL_BATCHES_NOOP/i.test(text)
      && /\[(?:PROGRESS|TIẾN ĐỘ|HEARTBEAT)\]/i.test(text);
    const failed = objectiveId && !structuralActive && !progressActive && !retryScheduled && !completed && (
      terminalFailure || /\bis failed\b|CODING_ALL_BATCHES_NOOP/i.test(text)
    );
    if (failed) failedObjectives.add(objectiveId);
    if (terminalHardBlock) latest = { kind: 'hard_blocked', objectiveId, terminalFailure: false, at };
    else if (completed) latest = { kind: 'completed', objectiveId, terminalFailure: false, at };
    else if (structuralActive) latest = { kind: 'active', objectiveId, terminalFailure: false, at, staleEligible: false };
    else if (retryScheduled) {
      const nextAt = Date.parse(String(text.match(/\bnextAt=([^\s]+)/i)?.[1] || ''));
      latest = { kind: 'scheduled', objectiveId, terminalFailure: false, at, nextAt: Number.isFinite(nextAt) ? nextAt : 0 };
    } else if (progressActive) latest = { kind: 'active', objectiveId, terminalFailure: false, at, staleEligible: true };
    else if (failed) latest = { kind: 'failed', objectiveId, terminalFailure, at };
  }
  if (!latest) return { eligible: false, reason: 'INDEPENDENT_CODING_LANE_RESERVED' };
  if (latest.kind === 'hard_blocked') return { eligible: false, reason: 'INDEPENDENT_CODING_LANE_HARD_BLOCKED', latest };
  if (latest.kind === 'completed') return { eligible: false, reason: 'INDEPENDENT_CODING_LANE_COMPLETED', latest };
  const stale = latest.at > 0 && nowMs - latest.at >= staleMs;
  if (latest.kind === 'active' && (!latest.staleEligible || !stale)) {
    return { eligible: false, reason: 'INDEPENDENT_CODING_LANE_ACTIVE', latest };
  }
  if (latest.kind === 'active') return {
    eligible: true,
    reason: 'INDEPENDENT_CODING_LANE_PROGRESS_STALE',
    target: 'CODING_LANE',
    needsRelease: false,
    activeClaim: null,
    failureCount: failedObjectives.size,
    latest,
  };
  if (latest.kind === 'scheduled') {
    const deadline = (latest.nextAt || latest.at) + staleMs;
    if (deadline > nowMs) return { eligible: false, reason: 'INDEPENDENT_CODING_LANE_RETRY_SCHEDULED', latest };
    return {
      eligible: true,
      reason: 'INDEPENDENT_CODING_LANE_SCHEDULE_MISSED',
      target: 'CODING_LANE',
      needsRelease: false,
      activeClaim: null,
      failureCount: failedObjectives.size,
      latest,
    };
  }
  if (latest.kind === 'failed' && !latest.terminalFailure
      && failedObjectives.size < NV02_TAKEOVER_NO_PROGRESS_ROUNDS && !stale) {
    return { eligible: false, reason: 'INDEPENDENT_CODING_LANE_RETRY_BUDGET_OPEN', latest, failureCount: failedObjectives.size };
  }
  return {
    eligible: true,
    reason: latest.terminalFailure
      ? 'INDEPENDENT_CODING_LANE_TERMINAL_FAILED'
      : failedObjectives.size >= NV02_TAKEOVER_NO_PROGRESS_ROUNDS
        ? 'INDEPENDENT_CODING_LANE_RETRIES_EXHAUSTED'
        : 'INDEPENDENT_CODING_LANE_FAILED_STALE',
    target: 'CODING_LANE',
    needsRelease: false,
    activeClaim: null,
    failureCount: failedObjectives.size,
    latest,
  };
}
export function nv02TakeoverStatus(issue, comments = [], {
  nowMs = Date.now(),
  staleMs = NV02_TAKEOVER_STALE_MS,
  noProgressThreshold = NV02_TAKEOVER_NO_PROGRESS_ROUNDS,
} = {}) {
  const meta = nv02WorkOrderMeta(issue);
  const target = nv02AssignedWorker(issue);
  const capability = String(meta.CAPABILITY || 'general').toLowerCase();
  const resourceScope = String(meta.RESOURCE_SCOPE || '').trim();
  if (selfReviewConflict(meta, capability)) return { eligible: false, reason: 'SELF_REVIEW_FORBIDDEN', target, resourceScope };
  if (!capabilityDirectPath(meta, capability)) return { eligible: false, reason: 'NO_NV02_DIRECT_EXECUTION_PATH', target, resourceScope };

  const scopeClaim = activeResourceClaims(comments, nowMs)
    .find((claim) => claim.resourceScope === resourceScope && claim.worker && claim.worker !== 'NV02') || null;
  const codingFallback = codingLaneFallbackStatus(meta, comments, { nowMs, staleMs });
  if (codingFallback?.eligible) return {
    ...codingFallback,
    resourceScope,
    activeClaim: scopeClaim || codingFallback.activeClaim || null,
    needsRelease: Boolean(scopeClaim || codingFallback.needsRelease),
  };

  if (codingFallback && !['INDEPENDENT_CODING_LANE_HARD_BLOCKED','INDEPENDENT_CODING_LANE_COMPLETED'].includes(codingFallback.reason)) {
    const hardWait = /owner|hold|dependency|production|paid|credential|security|destructive|irreversible|external[_ -]?wait|browser[_ -]?auth|authorization|required|human[_ -]?policy|scope[_ -]?violation|out[_ -]?of[_ -]?scope|policy[_ -]?(?:block|reject)/i;
    const workerWait = /worker|transport|timeout|stall|retry|offline|unavailable|no[_ -]?heartbeat|capabil/i;
    let override = null;
    const consider = (text, at) => {
      const body = String(text || '');
      const state = String(body.match(/^(?:STATE|CURRENT_STATE)=(.+)$/mi)?.[1] || '').trim().toUpperCase();
      const reason = String(body.match(/^(?:BLOCKER|BLOCKED_REASON|REASON)=(.+)$/mi)?.[1] || '').trim();
      const rounds = Number(body.match(/^(?:NO_PROGRESS_ROUNDS|STALL_COUNT|STALLED_ROUNDS)=(\d+)$/mi)?.[1] || 0);
      let reasonCode = '';
      if (state === 'STALLED') reasonCode = 'ASSIGNEE_STALLED';
      else if (state === 'BLOCKED' && !hardWait.test(reason) && workerWait.test(reason || body)) reasonCode = 'ASSIGNEE_BLOCKED_WORKER_OR_TRANSPORT';
      else if (rounds >= noProgressThreshold) reasonCode = 'NO_PROGRESS_ROUNDS_EXHAUSTED';
      if (!reasonCode) return;
      const atMs = Number(at) || 0;
      if (!override || atMs >= override.at) override = { reason: reasonCode, at: atMs, rounds };
    };
    const issueAt = Date.parse(String(issue?.updated_at || issue?.created_at || ''));
    consider(String(issue?.body || ''), Number.isFinite(issueAt) ? issueAt : 0);
    for (const comment of comments) consider(comment?.body, commentAtMs(comment));
    const latestLaneAt = Number(codingFallback?.latest?.at || 0);
    if (override && (!latestLaneAt || override.at >= latestLaneAt)) {
      return {
        eligible: true,
        reason: override.reason,
        target: target || 'CODING_LANE',
        resourceScope,
        activeClaim: scopeClaim,
        needsRelease: Boolean(scopeClaim),
        latestProgressAt: latestLaneAt,
        rounds: override.rounds,
        codingFallback,
      };
    }
  }

  // Independent Coding Lane reservation is authoritative until its own evidence,
  // or newer explicit C16 stall/block/no-progress evidence, opens fallback.
  if (codingFallback) return { ...codingFallback, target, resourceScope };
  if (!target || target === 'NV02') return { eligible: false, reason: 'NO_FOREIGN_ASSIGNEE', target, resourceScope };

  const rounds = noProgressRounds(issue, comments);
  const explicitStalled = [String(issue?.body || ''), ...comments.map((x) => String(x?.body || ''))]
    .some((text) => /^(?:STATE|CURRENT_STATE)=STALLED$/mi.test(text));
  const workerBlocked = takeoverWorkerBlocked(issue, comments, target);
  const activeClaim = activeResourceClaims(comments, nowMs)
    .find((claim) => claim.resourceScope === resourceScope && claim.worker === target);

  let latestProgressAt = 0;
  for (const comment of comments) {
    if (workerMentioned(comment?.body, target) && progressMarker(comment?.body)) {
      latestProgressAt = Math.max(latestProgressAt, commentAtMs(comment));
    }
  }
  const assignedAt = Date.parse(String(meta.ASSIGNED_AT || issue?.updated_at || issue?.created_at || ''));
  const claimAt = Number(activeClaim?.createdAtMs || 0);
  const baseline = Math.max(latestProgressAt, claimAt, Number.isFinite(assignedAt) ? assignedAt : 0);
  const stale = baseline > 0 && nowMs - baseline >= staleMs;
  const evidenced = explicitStalled || workerBlocked || rounds >= noProgressThreshold || stale;

  if (!evidenced) return {
    eligible: false,
    reason: activeClaim ? 'ASSIGNEE_LEASE_FRESH' : 'ASSIGNEE_STALE_UNPROVEN',
    target, resourceScope, activeClaim: activeClaim || null, latestProgressAt, rounds,
  };

  return {
    eligible: true,
    reason: explicitStalled ? 'ASSIGNEE_STALLED'
      : workerBlocked ? 'ASSIGNEE_BLOCKED_WORKER_OR_TRANSPORT'
        : rounds >= noProgressThreshold ? 'NO_PROGRESS_ROUNDS_EXHAUSTED'
          : 'ASSIGNEE_HEARTBEAT_STALE',
    target,
    resourceScope,
    activeClaim: activeClaim || null,
    needsRelease: Boolean(activeClaim),
    latestProgressAt,
    rounds,
  };
}
export async function releaseStaleAssigneeLease({ issue, takeover, postComment, nowMs = Date.now() }) {
  if (!takeover?.eligible || !takeover?.needsRelease || !takeover?.activeClaim) return { released: false, reason: 'NO_RELEASE_REQUIRED' };
  const resourceScope = String(nv02WorkOrderMeta(issue).RESOURCE_SCOPE || '').trim();
  const claim = takeover.activeClaim;
  if (!resourceScope || claim.resourceScope !== resourceScope || !claim.worker || claim.worker === 'NV02') {
    throw new Error('NV02_TAKEOVER_RELEASE_INVALID');
  }
  await postComment(issue.number, `[TIGERIQ_ROLE_RELEASE_V1]\nWORKER=${claim.worker}\nRESOURCE_SCOPE=${resourceScope}\nSTATE=STALE_TAKEOVER_BY_NV02\nTAKEOVER_REASON=${takeover.reason}\nRELEASED_AT=${new Date(nowMs).toISOString()}`);
  return { released: true, worker: claim.worker, resourceScope, reason: takeover.reason };
}

export function nv02EligibleWorkOrder(issue, { heldScopes = new Set(), dependencies = new Map(), activeOwners = new Set(), allowFallback = true, takeoverStatuses = new Map() } = {}) {
  const meta = nv02WorkOrderMeta(issue);
  if (meta.METADATA_CONFLICT === 'true') return { eligible: false, reason: 'CURRENT_METADATA_CONFLICT' };
  const priority = nv02PrioritySummary(issue) || String(meta.PRIORITY || '').toUpperCase();
  if (!PRIORITIES.has(priority)) return { eligible: false, reason: priority === 'P0' ? 'P0_FORBIDDEN' : 'PRIORITY_OUT_OF_RANGE' };
  if (issue?.state === 'closed') return { eligible: false, reason: 'WORK_ORDER_CLOSED' };
  const lifecycleState = `${meta.CURRENT_STATE || ''} ${meta.STATE || ''}`.toUpperCase();
  if (/SUPERSEDED|CANCELLED|CANCELED|RETIRED/.test(lifecycleState)) return { eligible: false, reason: 'WORK_ORDER_SUPERSEDED_OR_CANCELLED' };
  if (/^(?:true|yes|1)$/i.test(String(meta.DONE || '')) && !/REARM|READY/.test(lifecycleState)) return { eligible: false, reason: 'WORK_ORDER_TERMINAL' };
  if (meta.TIGERIQ_EXECUTABLE !== 'true') return { eligible: false, reason: 'NOT_EXECUTABLE' };
  if (/^EXCLUDED(?:_|$)/i.test(String(meta.AUTO_QUEUE || ''))) return { eligible: false, reason: 'AUTO_QUEUE_EXCLUDED' };
  if (meta.OWNER_HOLD === 'true') return { eligible: false, reason: 'OWNER_HOLD' };
  if (!dependenciesReady(meta, dependencies)) return { eligible: false, reason: 'DEPENDENCY_NOT_READY' };
  const capability = String(meta.CAPABILITY || 'general').toLowerCase();
  const primary = NV02_PRIMARY_CAPABILITIES.has(capability);
  const target = explicitTarget(meta);
  const takeover = takeoverStatuses instanceof Map ? takeoverStatuses.get(Number(issue?.number)) : takeoverStatuses?.[Number(issue?.number)];
  if (independentCodingLaneReservation(meta) && !takeover?.eligible) {
    return { eligible: false, reason: takeover?.reason || 'INDEPENDENT_CODING_LANE_RESERVED' };
  }
  if (target && !/^NV02$/i.test(target) && !takeover?.eligible) return { eligible: false, reason: takeover?.reason || 'TARGET_EMPLOYEE_LOCKED' };
  const gateFields = hardGateFields(meta);
  if (HARD_GATE_MARKERS.test(capability)) gateFields.push('CAPABILITY');
  if (gateFields.length) return { eligible: false, reason: 'HARD_GATE_UNSAFE', gateFields };
  if (selfReviewConflict(meta, capability)) return { eligible: false, reason: 'SELF_REVIEW_FORBIDDEN' };
  if (!capabilityDirectPath(meta, capability)) return { eligible: false, reason: 'NO_NV02_DIRECT_EXECUTION_PATH' };
  if ([...activeOwners].some((owner) => String(owner).toLowerCase() === String(meta.MUTATION_OWNER || '').toLowerCase())) return { eligible: false, reason: 'ACTIVE_OWNER_HELD' };
  const resourceScope = String(meta.RESOURCE_SCOPE || '').trim();
  if (!resourceScope) return { eligible: false, reason: 'RESOURCE_SCOPE_REQUIRED' };
  if (heldScopes.has(resourceScope) && !(takeover?.eligible && takeover?.needsRelease && takeover?.activeClaim?.resourceScope === resourceScope)) {
    return { eligible: false, reason: 'RESOURCE_SCOPE_HELD' };
  }
  return {
    eligible: true, priority, capability, resourceScope, takeover: takeover?.eligible ? takeover : null,
    mode: /^NV02$/i.test(target) ? 'EXPLICIT_TARGET'
      : takeover?.eligible ? 'STALE_ASSIGNEE_TAKEOVER'
        : primary ? 'PRIMARY_ROLE' : 'SAFE_FALLBACK',
  };
}

export function selectNv02WorkOrder(issues, options = {}) {
  const eligible = (Array.isArray(issues) ? issues : [])
    .map((issue) => {
      // P0 summaries must not trigger detail reads or claim callbacks.
      const result = nv02PrioritySummary(issue) === 'P0'
        ? { eligible: false, reason: 'P0_FORBIDDEN' }
        : options.terminalIssueNumbers?.has(Number(issue.number))
          ? { eligible: false, reason: 'TERMINAL_EVIDENCE_VERIFIED' }
          : nv02EligibleWorkOrder(issue, options);
      // Diagnostic fields only: never log body, comment text or metadata values.
      options.onEligibility?.({
        issue: Number(issue.number),
        eligible: result.eligible,
        reason: result.eligible ? result.mode : result.reason,
        ...(result.gateFields ? { gateFields: result.gateFields } : {}),
      });
      return { issue, result };
    })
    .filter(({ result }) => result.eligible);
  const rank = { EXPLICIT_TARGET: 0, STALE_ASSIGNEE_TAKEOVER: 1, PRIMARY_ROLE: 2, SAFE_FALLBACK: 3 };
  return eligible
    .sort((a, b) => rank[a.result.mode] - rank[b.result.mode]
      || a.result.priority.localeCompare(b.result.priority)
      || Number(a.issue.number) - Number(b.issue.number))[0] || null;
}

export function nv02AuthorityRevision(issue) {
  const meta = nv02WorkOrderMeta(issue);
  const authority = {
    workOrder: workOrderRef(issue),
    resourceScope: String(meta.RESOURCE_SCOPE || '').trim(),
    issueState: String(issue?.state || '').trim().toLowerCase(),
    stateReason: String(issue?.state_reason || '').trim().toLowerCase(),
    currentState: String(meta.CURRENT_STATE || meta.STATE || '').trim().toUpperCase(),
    done: String(meta.DONE || '').trim().toLowerCase(),
    executable: String(meta.TIGERIQ_EXECUTABLE || '').trim().toLowerCase(),
    autoQueue: String(meta.AUTO_QUEUE || '').trim().toUpperCase(),
    mutationOwner: String(meta.MUTATION_OWNER || '').trim().toUpperCase(),
  };
  return createHash('sha256').update(JSON.stringify(authority)).digest('hex').slice(0, 16);
}

export function nv02AuthoritativeResumeGuard({
  currentWorkOrder,
  currentResourceScope = '',
  currentSourceRevision = '',
  chatState = '',
  chatBlocker = '',
  authoritativeIssue,
  authoritativeComments = [],
} = {}) {
  if (!currentWorkOrder) return {
    valid: false, action: 'SELF_PULL', reason: 'CURRENT_WORK_ORDER_MISSING',
    archiveAllowed: false,
  };
  if (!authoritativeIssue) return {
    valid: false, action: 'REFRESH_REQUIRED', reason: 'AUTHORITATIVE_ISSUE_REQUIRED',
    archiveAllowed: false,
  };

  const expectedScope = String(nv02WorkOrderMeta(authoritativeIssue).RESOURCE_SCOPE || '').trim();
  const authority = nv02LeaseAuthority(authoritativeIssue, {
    workOrder: currentWorkOrder,
    resourceScope: currentResourceScope || expectedScope,
  });
  const authoritativeRevision = nv02AuthorityRevision(authoritativeIssue);
  if (!authority.valid) return {
    valid: false, action: 'REFRESH_REQUIRED', reason: authority.reason,
    archiveAllowed: false, authoritativeRevision,
  };

  const meta = nv02WorkOrderMeta(authoritativeIssue);
  const durableTerminal = nv02HasTerminalEvidence(authoritativeIssue, authoritativeComments);
  const declaredTerminal = /^(?:true|yes|1)$/i.test(String(meta.DONE || ''))
    || /^(?:DONE|COMPLETED)$/i.test(String(meta.CURRENT_STATE || meta.STATE || ''));
  const terminal = durableTerminal || declaredTerminal;
  const sourceRevisionMissing = !String(currentSourceRevision || '').trim();
  const revisionMismatch = !sourceRevisionMissing && currentSourceRevision !== authoritativeRevision;
  const staleChatState = terminal && /WAIT(?:ING)?|BLOCKED|WORKING|MERGE|APPROVAL/i.test(`${chatState} ${chatBlocker}`);

  if (terminal || sourceRevisionMissing || revisionMismatch || staleChatState) {
    return {
      valid: false,
      action: 'REFRESH_REQUIRED',
      reason: terminal ? 'AUTHORITATIVE_TERMINAL'
        : sourceRevisionMissing ? 'SOURCE_REVISION_REQUIRED'
          : 'SOURCE_REVISION_MISMATCH',
      archiveAllowed: durableTerminal,
      authoritativeRevision,
      next: 'SELF_PULL',
    };
  }
  return {
    valid: true, action: 'RESUME', reason: 'AUTHORITATIVE_STATE_CURRENT',
    archiveAllowed: false, authoritativeRevision,
  };
}

export function resolveNv02Command02State({
  currentWorkOrder,
  currentCheckpoint,
  currentResourceScope = '',
  currentSourceRevision = '',
  chatState = '',
  chatBlocker = '',
  authoritativeIssue,
  authoritativeComments = [],
  active = true,
} = {}) {
  if (currentWorkOrder && active) {
    const guard = nv02AuthoritativeResumeGuard({
      currentWorkOrder,
      currentResourceScope,
      currentSourceRevision,
      chatState,
      chatBlocker,
      authoritativeIssue,
      authoritativeComments,
    });
    if (!guard.valid) return { state: 'REFRESH_REQUIRED', workOrder: currentWorkOrder, checkpoint: currentCheckpoint || null, ...guard };
    return {
      state: 'ACTIVE_RESUME', workOrder: currentWorkOrder, checkpoint: currentCheckpoint || null,
      authoritativeRevision: guard.authoritativeRevision,
    };
  }
  return { state: 'SELF_PULL', policy: NV02_LOCAL_GITHUB_SELF_PULL };
}
export function noEligibleNv02Work() { return { state: NV02_READY_NO_ELIGIBLE_WORK, policy: NV02_LOCAL_GITHUB_SELF_PULL }; }

export function resolveNv02ContextualSkills(issue) {
  const text = `${issue?.title || ''} ${issue?.body || ''} ${(issue?.labels || []).map(l => typeof l === 'string' ? l : l?.name).join(' ')}`.toLowerCase();
  const skills = [
    'TIGERIQ_ACTIVE_SKILLS_INJECTED:',
    '- CONTEXT_BUDGET: Giữ context gọn; không lặp lại toàn văn prompt cũ; chỉ cập nhật delta/evidence.',
  ];
  const isCoding = /code|bug|fix|feat|test|ci|script|app|pr|pipeline|patch|typescript|javascript/i.test(text);
  if (isCoding) {
    skills.push('- SPEC_FIRST_TDD: Xác định scope, tiêu chí nghiệm thu và bất biến trước khi code; với lỗi tái hiện được phải chứng minh đỏ trước xanh.');
    skills.push('- MINIMAL_CHANGE_OUTPUT: Chỉ sửa tối thiểu đúng phạm vi (scoped diff); tuyệt đối không regenerate cả file gây ghi đè phá hủy.');
  }
  const isReviewOrMultiRole = /review|kiem tra|độc lập|judge|gate/i.test(text);
  if (isReviewOrMultiRole) {
    skills.push('- ROLE_SEPARATED_EXECUTION: Tách bạch vai trò lập kế hoạch, thực thi và kiểm tra; cấm tự phê duyệt (self-approval) việc mình làm.');
  }
  const isFailureOrRegression = /fail|lỗi|regression|stuck|block/i.test(text);
  if (isFailureOrRegression) {
    skills.push('- LEARN_FROM_FAILURE: Phân tích root cause từ bằng chứng thật; không retry mù quáng quá 2 lần cùng một lỗi.');
  }
  return skills.join('\n');
}

export function buildNv02LocalSelfPullPrompt(issue, lease) {
  const sourceRevision = nv02AuthorityRevision(issue);
  const contextualSkills = resolveNv02ContextualSkills(issue);
  return [
    'LÀM — NO YAPPING.', `NV02_LOCAL_GITHUB_SELF_PULL=${NV02_LOCAL_GITHUB_SELF_PULL}`,
    contextualSkills,
    `CURRENT_WORK_ORDER=#${issue.number} - ${issue.title}`, `WORK_ORDER=#${issue.number}`, `RESOURCE_SCOPE=${lease.resourceScope}`, `LEASE_ID=${lease.leaseId}`, `SOURCE_REVISION=${sourceRevision}`,
    'Core không assign/route NV02. App Chrome chỉ là UI continuity/transport.',
    'P0 tuyệt đối không đọc, nhận, claim hoặc execute. Làm đúng một Work Order này đến DONE hoặc BLOCKED.',
    'Trước mỗi lần tiếp tục hoặc mutation: đọc lại WORK_ORDER authoritative trên GitHub. Nếu terminal hoặc SOURCE_REVISION/state lệch context hiện tại thì dừng continuation cũ, refresh context có giới hạn và self-pull lại; không archive nếu chưa có durable terminal evidence.',
    lease.takeoverFrom ? `TAKEOVER_FROM=${lease.takeoverFrom}; TAKEOVER_REASON=${lease.takeoverReason || 'STALE_ASSIGNEE'}; lease cũ đã release trước claim.` : 'TAKEOVER_FROM=NONE',
    'Không tự tạo, mở rộng, claim hoặc allocate scope/resource ngoài Work Order này. Chỉ dùng đúng WORK_ORDER, RESOURCE_SCOPE và LEASE_ID đã cấp.',
    'REVIEW CANONICAL GUARD: mỗi TARGET_HEAD/REVIEW_TARGET_HEAD chỉ có ĐÚNG 01 Work Order review canonical. KHÔNG tạo Work Order mới theo từng reviewer và KHÔNG tạo failover child reviewer.',
    'Review canonical phải dùng CAPABILITY=review, EXECUTION_SURFACE=CORE_REVIEW, TARGET_EMPLOYEE=AUTO hoặc bỏ TARGET_EMPLOYEE; RESOURCE_SCOPE không chứa mã NV/reviewer. Core tự chọn/failover resource review khỏe.',
    'Reviewer unavailable/rate-limited/offline/timeout chỉ là execution attempt của Work Order review canonical. Retry bounded trên cùng Work Order; hết budget thì park EXTERNAL_WAIT/REVIEW_RESOURCE_WAIT, release lease và self-pull việc hợp lệ kế tiếp.',
    'Không đổi RESOURCE_SCOPE, title suffix, version hoặc reviewer để né dedupe. Chỉ tạo review Work Order mới khi TARGET_HEAD thay đổi hoặc acceptance/review scope thay đổi thực chất.',
    'Nếu review trả CHANGES_REQUIRED thì quay lại implementation trên cùng canonical parent/PR; nếu PASS thì tiếp tục gate kế tiếp. Không sinh review-on-review.',
    'Đọc checklist STRUCTURED_PROGRESS_CHECKLIST theo thứ tự. Mỗi bước phải có biên nhận nguồn thật, đối chiếu lại và chỉ sửa [ ] thành [x] trên GitHub khi đã xác minh bản ghi và lease duy nhất. Sau mỗi cập nhật, đọc lại Issue để xác nhận bước đã được ghi; không lấy comment/chat làm % tự động.',
    'Khi một bước được nghiệm thu thật: gửi comment bằng chứng riêng chứa WORK_ORDER, RESOURCE_SCOPE, STEP_ID, ACCEPTANCE=PASS, CI_RUN_ID và CI_HEAD_SHA khớp TARGET_HEAD đang khóa (nếu là bước có CI); sau đó gửi [TIGERIQ_NV02_ACCEPTED_STEP_V1] với WORK_ORDER, RESOURCE_SCOPE, LEASE_ID, STEP_ID và EVIDENCE_URL trỏ tới chính comment biên nhận. NV02 sẽ tự cập nhật [x] và đọc lại GitHub. Không tạo event nếu thiếu CI đúng HEAD hoặc người nghiệm thu hợp lệ. Thiếu biên nhận → CHỜ, cấm báo DONE.',
    'Còn bước hợp pháp → thực thi bước kế. Bị chặn một bước nhưng có bước độc lập → ghi WAIT cho bước bị chặn và làm tiếp bước độc lập; hết bước khả thi → ghi [TIGERIQ_NV02_STEP_CHECKPOINT_V1] với WORK_ORDER, LEASE_ID, RESOURCE_SCOPE, STATE=BLOCKED hoặc EXTERNAL_WAIT, BLOCKER, EVIDENCE_URL và EVIDENCE_READBACK_VERIFIED=true chỉ khi thật đã đối chiếu.',
    'Chỉ ghi DONE=true, FINISHED_AT, FINISH_RECEIPT_URL và đóng GitHub completed sau khi tất cả checklist có biên nhận thật, CI đúng HEAD, rà soát độc lập/miễn đúng phạm vi, nghiệm thu runtime khi áp dụng và readback đóng thẻ. Không tự đánh dấu DONE từ câu trả lời/chat hoặc một bình luận STATE=DONE.',
    'Giới hạn 2 lượt thử cùng lỗi và HEAD; không kiểm thử lặp vô hạn. Sau DONE hoặc BLOCKED/EXTERNAL_WAIT đã có biên nhận → nhả lease an toàn, tự chọn một Work Order P1–P5 khác không trùng scope; không chờ Core giao việc.',
    'Ghi evidence vào GitHub trước khi release lease; terminal xong mới tự lấy việc P1-P5 kế tiếp.', String(issue.body || ''),
  ].join('\n');
}

function leaseFields(body, marker) {
  const text = String(body || '');
  return fields(text.slice(text.indexOf(marker)));
}

export function activeResourceClaims(comments = [], nowMs = Date.now()) {
  const active = new Map();
  for (const comment of [...comments].sort((a, b) => Number(a.id) - Number(b.id))) {
    const body = String(comment?.body || '');
    const claim = body.match(/\[(?:TIGERIQ_NV02_LEASE_V1|TIGERIQ_ROLE_CLAIM_V1|APP_CHROME_CLAIM)\]/i);
    const release = body.match(/\[(?:TIGERIQ_NV02_RELEASE_V1|TIGERIQ_NV02_LEASE_RELEASE_V1|TIGERIQ_ROLE_RELEASE_V1|APP_CHROME_RELEASE)\]/i);
    const marker = claim || release;
    if (!marker) continue;
    const meta = fields(body.slice(marker.index));
    const resourceScope = String(meta.RESOURCE_SCOPE || meta.SCOPE || '').trim();
    const worker = String(meta.WORKER || '').trim().toUpperCase();
    const explicitIdentity = String(meta.LEASE_ID || meta.CLAIM_ID || '').trim();
    const identity = explicitIdentity || (claim && worker && resourceScope ? `WORKER:${worker}:${resourceScope}` : '');
    if (claim) {
      const expiry = Date.parse(meta.EXPIRES_AT || meta.LEASE_UNTIL || '');
      if (resourceScope && identity && expiry > nowMs) {
        active.set(identity, {
          resourceScope, worker, identity, expiry, commentId: Number(comment.id) || 0,
          createdAtMs: commentAtMs(comment), meta,
        });
      }
      continue;
    }
    if (explicitIdentity) {
      active.delete(explicitIdentity);
      continue;
    }
    if (resourceScope) {
      for (const [id, current] of active) {
        if (current.resourceScope === resourceScope && (!worker || !current.worker || current.worker === worker)) active.delete(id);
      }
    }
  }
  return [...active.values()].sort((a, b) => a.commentId - b.commentId);
}

export function activeResourceScopes(comments = [], nowMs = Date.now()) {
  return new Set(activeResourceClaims(comments, nowMs).map((claim) => claim.resourceScope));
}

export function resourceOwnershipConflict(issue, comments = [], { leaseId = '', nowMs = Date.now() } = {}) {
  const resourceScope = String(nv02WorkOrderMeta(issue).RESOURCE_SCOPE || '').trim();
  if (!resourceScope) return { reason: 'RESOURCE_SCOPE_REQUIRED', resourceScope: '' };
  const conflict = activeResourceClaims(comments, nowMs)
    .find((claim) => claim.resourceScope === resourceScope && claim.identity !== leaseId);
  return conflict ? { reason: 'RESOURCE_SCOPE_HELD', resourceScope, claim: conflict } : null;
}

export function activeNv02Lease(comments = [], nowMs = Date.now()) {
  let active = null;
  for (const comment of [...comments].sort((a, b) => Number(a.id) - Number(b.id))) {
    const body = String(comment?.body || '');
    const marker = body.includes(NV02_LEASE_MARKER) ? NV02_LEASE_MARKER : body.includes(NV02_RELEASE_MARKER) ? NV02_RELEASE_MARKER : '';
    const meta = marker ? leaseFields(body, marker) : null;
    if (body.includes(NV02_LEASE_MARKER) && meta?.LEASE_ID && Date.parse(meta.EXPIRES_AT) > nowMs) active = meta;
    if (body.includes(NV02_RELEASE_MARKER) && meta?.LEASE_ID === active?.LEASE_ID) active = null;
  }
  return active;
}

export async function claimNv02WorkOrder({
  issue,
  comments = [],
  allComments = comments,
  refreshAllComments,
  postComment,
  ttlMs = 2 * 60 * 60 * 1000,
  claimSettleMs = 250,
  nowMs = Date.now(),
}) {
  const resourceScope = String(nv02WorkOrderMeta(issue).RESOURCE_SCOPE || '').trim();
  const workOrder = workOrderRef(issue);
  const lockKey = resourceScope;
  const before = refreshAllComments ? await refreshAllComments() : allComments;
  if (!workOrder || !resourceScope || resourceOwnershipConflict(issue, before, { nowMs }) || localClaimLocks.has(lockKey)
      || !(await acquireLocalClaimLock(lockKey, ttlMs)) || activeNv02Lease(comments, nowMs)) {
    await releaseLocalClaimLock(lockKey);
    return null;
  }
  try {
    const refreshedBeforeWrite = refreshAllComments ? await refreshAllComments() : before;
    if (resourceOwnershipConflict(issue, refreshedBeforeWrite, { nowMs })) {
      await releaseLocalClaimLock(lockKey);
      return null;
    }
    const lease = {
      leaseId: `NV02-${issue.number}-${randomUUID()}`, workOrder, resourceScope,
      sourceRevision: nv02AuthorityRevision(issue),
      expiresAt: new Date(nowMs + ttlMs).toISOString(),
    };
    await postComment(issue.number, `${NV02_LEASE_MARKER}\nWORK_ORDER=${workOrder}\nLEASE_ID=${lease.leaseId}\nWORKER=NV02\nRESOURCE_SCOPE=${resourceScope}\nSOURCE_REVISION=${lease.sourceRevision}\nEXPIRES_AT=${lease.expiresAt}`);
    // GitHub comment creation is not a transaction. Let concurrent cross-issue
    // claims become visible, then elect the earliest still-live lease per scope.
    await new Promise((resolve) => setTimeout(resolve, claimSettleMs));
    const afterGlobal = refreshAllComments ? await refreshAllComments() : await postComment(issue.number, null);
    const winner = activeResourceClaims(afterGlobal, nowMs).find((claim) => claim.resourceScope === resourceScope);
    const winnerAuthority = nv02LeaseAuthority(issue, winner?.meta || {});
    if (winner?.identity !== lease.leaseId || !winnerAuthority.valid) {
      await postComment(issue.number, `${NV02_RELEASE_MARKER}\nWORK_ORDER=${workOrder}\nLEASE_ID=${lease.leaseId}\nWORKER=NV02\nRESOURCE_SCOPE=${resourceScope}\nSTATE=CLAIM_LOST\nRELEASED_AT=${new Date().toISOString()}`);
      await releaseLocalClaimLock(lockKey);
      return null;
    }
    return lease;
  } catch (error) {
    await releaseLocalClaimLock(lockKey);
    throw error;
  }
}
export async function releaseNv02WorkOrder({ issue, issueNumber, leaseId, resourceScope = '', state, postComment }) {
  const number = Number(issue?.number ?? issueNumber);
  const workOrder = workOrderRef(number);
  if (!issue || !workOrder || Number(issue.number) !== number) throw new Error('NV02_RELEASE_WORK_ORDER_REQUIRED');
  const authority = nv02LeaseAuthority(issue, { workOrder, resourceScope });
  if (!authority.valid) throw new Error(`NV02_RELEASE_AUTHORITY_INVALID:${authority.reason}`);
  // Keep the local mutex until GitHub has accepted the durable release marker.
  // A failed post must not make the resource appear free in this process.
  const receipt=await postComment(number, `${NV02_RELEASE_MARKER}\nWORK_ORDER=${authority.workOrder}\nLEASE_ID=${leaseId}\nWORKER=NV02\nRESOURCE_SCOPE=${authority.resourceScope}\nSTATE=${state}\nRELEASED_AT=${new Date().toISOString()}`);
  await releaseLocalClaimLock(authority.resourceScope);
  return receipt;
}
