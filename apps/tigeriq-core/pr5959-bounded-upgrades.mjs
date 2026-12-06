import { createHash } from 'node:crypto';

const SECRET_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9_]{12,}\b/g,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi,
  /\bpostgres(?:ql)?:\/\/[^\s'"]+/gi,
];

/**
 * Group 01 (DeepSeek DSH): Event identity, stale revision detection, dedupe,
 * eligibility-reason receipt, and retry only on changed condition.
 */
export function evaluateEventReconcile(event, state = new Map()) {
  const key = `${String(event?.kind || 'unknown')}:${String(event?.id || '')}`;
  const rev = Number(event?.revision ?? 0);
  const condHash = createHash('sha256').update(JSON.stringify(event?.condition ?? null)).digest('hex');
  if (!event?.id || !Number.isFinite(rev) || rev < 0) {
    return { admit: false, reason: 'INVALID_EVENT_IDENTITY', key };
  }
  if (event?.hold === true || event?.paid === true || event?.authValid === false) {
    return { admit: false, reason: 'ELIGIBILITY_DENIED', key, receipt: { hold: Boolean(event?.hold), paid: Boolean(event?.paid), authValid: event?.authValid !== false } };
  }
  const prev = state.get(key);
  if (prev) {
    if (rev < prev.rev) return { admit: false, reason: 'STALE_REVISION', key };
    if (rev === prev.rev && prev.condHash === condHash) return { admit: false, reason: 'DUPLICATE_UNCHANGED', key };
  }
  state.set(key, { rev, condHash });
  return { admit: true, reason: prev ? 'CONDITION_CHANGED_RETRY' : 'ADMITTED', key, rev };
}

/**
 * Group 02 (Orca): Non-overlapping parallel worktree scope and exact-head independent review guard.
 */
export function validateParallelScopeAndReview({ ownerId, scope, activeClaims = [], reviewerId = null, headSha = '', reviewedSha = '' } = {}) {
  const norm = (s) => String(s || '').trim().replaceAll('\\', '/').replace(/\/+$/, '');
  const target = norm(scope);
  if (!target) return { ok: false, reason: 'SCOPE_REQUIRED' };
  for (const c of activeClaims) {
    const claimed = norm(c?.scope);
    if (!claimed) continue;
    if (target === claimed || target.startsWith(claimed + '/') || claimed.startsWith(target + '/')) {
      if (String(c?.ownerId || '') !== String(ownerId || '')) {
        return { ok: false, reason: 'CONFLICTING_SCOPE_CLAIM', conflictOwner: c?.ownerId };
      }
    }
  }
  if (reviewerId) {
    if (String(reviewerId) === String(ownerId)) return { ok: false, reason: 'SELF_REVIEW_FORBIDDEN' };
    if (!headSha || String(headSha) !== String(reviewedSha)) return { ok: false, reason: 'EXACT_HEAD_MISMATCH' };
  }
  return { ok: true, reason: 'PARALLEL_SCOPE_VALID' };
}

/**
 * Group 03 (OpenWorker): NV21 fixed-argv, allowlisted I/O, cleanup before lease release, token-free receipt.
 */
export function auditOpenWorkerReceipt(receipt = {}) {
  const serialized = JSON.stringify(receipt);
  const hasSecret = SECRET_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(serialized);
  });
  if (hasSecret) return { ok: false, reason: 'SECRET_LEAK_IN_RECEIPT' };
  if (receipt.cleanup !== 'removed') return { ok: false, reason: 'CLEANUP_NOT_CONFIRMED_BEFORE_RELEASE' };
  if (Number(receipt.cost || 0) !== 0) return { ok: false, reason: 'NONZERO_COST_REJECTED' };
  if (!/^[a-f0-9]{64}$/i.test(String(receipt.outputHash || ''))) return { ok: false, reason: 'OUTPUT_HASH_INVALID' };
  return { ok: true, reason: 'OPENWORKER_RECEIPT_VALID' };
}

/**
 * Group 04 (Infisical): Secret-free inputs/logs/child-env audit & redaction.
 */
export function sanitizeAndAuditBoundary(input, canarySecrets = []) {
  let text = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  let leaked = false;
  for (const secret of canarySecrets) {
    if (secret && text.includes(secret)) {
      leaked = true;
      text = text.split(secret).join('[REDACTED]');
    }
  }
  for (const re of SECRET_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) {
      leaked = true;
      re.lastIndex = 0;
      text = text.replace(re, '[REDACTED]');
    }
  }
  return { clean: !leaked, redactedText: text };
}

/**
 * Groups 05-10: Bounded pilot contracts within existing authorized scope (no extra cost/daemon).
 */
export function evaluateBoundedPilotGate(group, metrics = {}) {
  switch (group) {
    case '05_web_cwv': {
      const lcp = Number(metrics.lcpMs ?? Infinity);
      const inp = Number(metrics.inpMs ?? Infinity);
      const cls = Number(metrics.cls ?? Infinity);
      const ok = lcp <= 2500 && inp <= 200 && cls <= 0.1;
      return { ok, group, reason: ok ? 'CWV_WITHIN_BUDGET' : 'CWV_BUDGET_EXCEEDED' };
    }
    case '06_edge_health': {
      const tempC = Number(metrics.tempC ?? 0);
      const freeMb = Number(metrics.freeMb ?? 0);
      const batteryPct = Number(metrics.batteryPct ?? 100);
      const ok = tempC <= 45 && freeMb >= 512 && batteryPct >= 15;
      return { ok, group, reason: ok ? 'EDGE_HEALTHY' : 'EDGE_SAFE_STOP_TRIGGERED' };
    }
    case '07_event_transport': {
      return evaluateEventReconcile(metrics.event, metrics.state);
    }
    case '08_clearcam_eval':
    case '09_inkling_eval': {
      const ok = metrics.syntheticOrConsented === true && metrics.noFaceId === true && Number(metrics.paidSpendUsd || 0) === 0;
      return { ok, group, reason: ok ? 'VISUAL_EVAL_BOUNDED' : 'VISUAL_EVAL_GATE_DENIED' };
    }
    case '10_data_ingest': {
      const ok = Boolean(metrics.sourceUrl) && Boolean(metrics.sha256) && metrics.accessControlBypass !== true;
      return { ok, group, reason: ok ? 'INGEST_PROVENANCE_OK' : 'INGEST_PROVENANCE_MISSING' };
    }
    default:
      return { ok: false, group, reason: 'UNKNOWN_PILOT_GROUP' };
  }
}
