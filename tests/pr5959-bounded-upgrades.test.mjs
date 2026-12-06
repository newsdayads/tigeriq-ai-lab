import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateEventReconcile,
  validateParallelScopeAndReview,
  auditOpenWorkerReceipt,
  sanitizeAndAuditBoundary,
  evaluateBoundedPilotGate,
} from '../apps/tigeriq-core/pr5959-bounded-upgrades.mjs';

test('PR #5959 Group 01: DeepSeek DSH dedupe, stale revision, eligibility, and retry on changed condition', () => {
  const state = new Map();
  assert.equal(evaluateEventReconcile({ id: 'e1', kind: 'issue', revision: 1, condition: { a: 1 } }, state).reason, 'ADMITTED');
  assert.equal(evaluateEventReconcile({ id: 'e1', kind: 'issue', revision: 1, condition: { a: 1 } }, state).reason, 'DUPLICATE_UNCHANGED');
  assert.equal(evaluateEventReconcile({ id: 'e1', kind: 'issue', revision: 0, condition: { a: 2 } }, state).reason, 'STALE_REVISION');
  assert.equal(evaluateEventReconcile({ id: 'e1', kind: 'issue', revision: 2, condition: { a: 2 } }, state).reason, 'CONDITION_CHANGED_RETRY');
  assert.equal(evaluateEventReconcile({ id: 'e2', kind: 'issue', revision: 1, hold: true }, state).reason, 'ELIGIBILITY_DENIED');
});

test('PR #5959 Group 02: Orca parallel scope conflict and exact-head independent review', () => {
  const active = [{ ownerId: 'NV02', scope: 'apps/tigeriq-core' }];
  assert.equal(validateParallelScopeAndReview({ ownerId: 'NV21', scope: 'apps/tigeriq-core/sub', activeClaims: active }).reason, 'CONFLICTING_SCOPE_CLAIM');
  assert.equal(validateParallelScopeAndReview({ ownerId: 'NV02', scope: 'apps/tigeriq-core', reviewerId: 'NV02', headSha: 'abc', reviewedSha: 'abc' }).reason, 'SELF_REVIEW_FORBIDDEN');
  assert.equal(validateParallelScopeAndReview({ ownerId: 'NV02', scope: 'apps/tigeriq-core', reviewerId: 'NV03', headSha: 'abc', reviewedSha: 'def' }).reason, 'EXACT_HEAD_MISMATCH');
  assert.equal(validateParallelScopeAndReview({ ownerId: 'NV02', scope: 'apps/tigeriq-core', reviewerId: 'NV03', headSha: 'abc', reviewedSha: 'abc' }).ok, true);
});

test('PR #5959 Group 03: OpenWorker receipt audit enforces cleanup, zero cost, hash, no token', () => {
  const validHash = 'a'.repeat(64);
  assert.equal(auditOpenWorkerReceipt({ cleanup: 'removed', cost: 0, outputHash: validHash }).ok, true);
  assert.equal(auditOpenWorkerReceipt({ cleanup: 'kept', cost: 0, outputHash: validHash }).reason, 'CLEANUP_NOT_CONFIRMED_BEFORE_RELEASE');
  assert.equal(auditOpenWorkerReceipt({ cleanup: 'removed', cost: 0, outputHash: validHash, token: 'Bearer secret_token_123456' }).reason, 'SECRET_LEAK_IN_RECEIPT');
});

test('PR #5959 Group 04: Infisical synthetic canary secret redaction', () => {
  const canary = 'CANARY_SECRET_XYZ_987654';
  const res = sanitizeAndAuditBoundary({ msg: `leaked ${canary}` }, [canary]);
  assert.equal(res.clean, false);
  assert.equal(res.redactedText.includes(canary), false);
});

test('PR #5959 Groups 05-10: Bounded pilot gates', () => {
  assert.equal(evaluateBoundedPilotGate('05_web_cwv', { lcpMs: 1800, inpMs: 120, cls: 0.05 }).ok, true);
  assert.equal(evaluateBoundedPilotGate('06_edge_health', { tempC: 48, freeMb: 1000, batteryPct: 80 }).ok, false);
  assert.equal(evaluateBoundedPilotGate('08_clearcam_eval', { syntheticOrConsented: true, noFaceId: true, paidSpendUsd: 0 }).ok, true);
  assert.equal(evaluateBoundedPilotGate('09_inkling_eval', { syntheticOrConsented: true, noFaceId: true, paidSpendUsd: 0 }).ok, true);
  assert.equal(evaluateBoundedPilotGate('10_data_ingest', { sourceUrl: 'https://example.com', sha256: 'b'.repeat(64) }).ok, true);
});
