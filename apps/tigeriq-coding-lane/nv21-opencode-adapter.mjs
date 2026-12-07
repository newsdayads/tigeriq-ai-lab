import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  acquireSharedResourceLease,
  heartbeatSharedResourceLease,
  releaseSharedResourceLease,
} from '../tigeriq-core/shared-resource-lease.mjs';

const execFileAsync = promisify(execFile);

export const NV21_RESOURCE_ID = 'res:opencode:worker-v1:default:pc01-wsl';
export const NV21_WORKER_PATH = '/home/tigeriq/.local/share/opencode-worker-v1/worker.py';
export const NV21_WORKER_EXPECTED_SHA256 = '3e3e1d12152b63affb00660a71a9e542ca5ead5c57ada368d9582f1420c86936';

const SENSITIVE_PATTERN = /\b(gh[pousr]_[A-Za-z0-9_]{12,}|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]+|DATABASE_URL|TIGERIQ_.*TOKEN|ProgramData\\TigerIQ)\b/i;

function isSafeRelativePath(name) {
  const s = String(name || '');
  if (!s || s.length > 200 || s.startsWith('/') || s.startsWith('\\') || /^[A-Za-z]:/.test(s)) return false;
  if (s.includes('..') || s.includes('\0')) return false;
  return /^[A-Za-z0-9._/-]+$/.test(s);
}

export function validateNv21TypedRequest(req = {}) {
  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    throw new Error('NV21_REQUEST_OBJECT_REQUIRED');
  }
  if (req.data_class !== 'public-or-synthetic') {
    throw new Error('NV21_DATA_CLASS_DENIED');
  }
  const prompt = String(req.prompt || '');
  if (!prompt || prompt.length > 12000) {
    throw new Error('NV21_PROMPT_INVALID');
  }
  if (SENSITIVE_PATTERN.test(prompt)) {
    throw new Error('NV21_SENSITIVE_PROMPT_DENIED');
  }
  const files = req.files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw new Error('NV21_FILES_REQUIRED');
  }
  const entries = Object.entries(files);
  if (entries.length < 1 || entries.length > 40) {
    throw new Error('NV21_FILE_COUNT_INVALID');
  }
  let totalBytes = 0;
  for (const [name, content] of entries) {
    if (!isSafeRelativePath(name) || typeof content !== 'string') {
      throw new Error(`NV21_INVALID_FILE:${name}`);
    }
    if (SENSITIVE_PATTERN.test(content)) {
      throw new Error(`NV21_SENSITIVE_FILE_DENIED:${name}`);
    }
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > 65536) throw new Error(`NV21_FILE_TOO_LARGE:${name}`);
    totalBytes += bytes;
  }
  if (totalBytes > 1048576) {
    throw new Error('NV21_INPUT_BUDGET_EXCEEDED');
  }
  const verify = String(req.verify || '');
  if (!verify || Buffer.byteLength(verify, 'utf8') > 32768) {
    throw new Error('NV21_VERIFIER_REQUIRED');
  }
  const editable = req.editable;
  if (!Array.isArray(editable) || !editable.length || new Set(editable).size !== editable.length) {
    throw new Error('NV21_EDITABLE_REQUIRED');
  }
  if (!editable.every((n) => Object.prototype.hasOwnProperty.call(files, n))) {
    throw new Error('NV21_EDITABLE_NOT_IN_FILES');
  }
  return { data_class: 'public-or-synthetic', prompt, files, editable, verify };
}

export function windowsPathToWsl(winPath) {
  const normalized = path.resolve(winPath).replace(/\\/g, '/');
  const m = normalized.match(/^([A-Za-z]):\/(.*)$/);
  if (!m) return normalized;
  return `/mnt/${m[1].toLowerCase()}/${m[2]}`;
}

export function verifyNv21WorkerReceipt(data, { expectedSha256 = NV21_WORKER_EXPECTED_SHA256, expectedRequestHash } = {}) {
  if (!data || typeof data !== 'object') {
    throw new Error('NV21_RECEIPT_INVALID');
  }
  if (data.status !== 'PASS') {
    throw new Error(`NV21_WORKER_FAILED:${data.reason || data.status || 'UNKNOWN'}`);
  }
  if (data.cleanup !== 'removed') {
    throw new Error(`NV21_CLEANUP_UNVERIFIED:${data.cleanup || 'unknown'}`);
  }
  const workerSha = String(data.workerSha256 || '').trim().toLowerCase();
  if (expectedSha256 && workerSha !== expectedSha256.toLowerCase()) {
    throw new Error(`NV21_WORKER_SHA256_MISMATCH:${workerSha || 'missing'}`);
  }
  if (expectedRequestHash && String(data.requestHash || '') !== expectedRequestHash) {
    throw new Error('NV21_REQUEST_HASH_MISMATCH');
  }
  if (Number(data.cost ?? -1) !== 0) {
    throw new Error('NV21_NONZERO_COST_REJECTED');
  }
  const attempts = Array.isArray(data.attempts) ? data.attempts : [];
  if (attempts.some((a) => Number(a?.cost || 0) !== 0 || a?.cost_complete === false)) {
    throw new Error('NV21_NONZERO_COST_REJECTED');
  }
  return data;
}

export async function runNv21TypedWorker(request, {
  execImpl = execFileAsync,
  fetchImpl = fetch,
  bridgeUrl = process.env.TIGERIQ_NV21_BRIDGE_URL ?? 'http://127.0.0.1:8082',
  expectedSha256 = NV21_WORKER_EXPECTED_SHA256,
  timeoutMs = 180000,
} = {}) {
  const validReq = validateNv21TypedRequest(request);
  const requestHash = createHash('sha256').update(JSON.stringify(validReq)).digest('hex');

  if (bridgeUrl && !process.env.NODE_ENV?.includes('test')) {
    let bridgeHealthy = false;
    try {
      const health = await fetchImpl(`${bridgeUrl.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(4000) });
      bridgeHealthy = Boolean(health?.ok);
    } catch {
      bridgeHealthy = false;
    }
    if (bridgeHealthy) {
      let res;
      let data;
      try {
        res = await fetchImpl(`${bridgeUrl.replace(/\/$/, '')}/execute`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(validReq),
          signal: AbortSignal.timeout(timeoutMs),
        });
        data = await res.json();
      } catch (err) {
        // Never fall back to local WSL exec after a bridge dispatch attempt whose outcome is uncertain.
        const e = new Error(`NV21_BRIDGE_EXECUTION_UNCERTAIN_RECONCILE_REQUIRED:${String(err?.message || err)}`);
        e.code = 'NV21_BRIDGE_EXECUTION_UNCERTAIN_RECONCILE_REQUIRED';
        throw e;
      }
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `NV21_BRIDGE_HTTP_${res.status}`);
      }
      return verifyNv21WorkerReceipt(data, { expectedSha256, expectedRequestHash: requestHash });
    }
    const winUser = String(process.env.USERNAME || '').toUpperCase();
    let osUser = '';
    try { osUser = String(os.userInfo()?.username || '').toUpperCase(); } catch {}
    if (winUser === 'SYSTEM' || osUser === 'SYSTEM' || winUser.endsWith('$') || /systemprofile/i.test(String(process.env.USERPROFILE || ''))) {
      throw new Error('NV21_BRIDGE_UNAVAILABLE');
    }
  }

  const startedAt = Date.now();
  const shaRes = await execImpl('wsl', ['-u', 'tigeriq', '--', 'sha256sum', NV21_WORKER_PATH], { timeout: 30000 });
  const actualSha = String(shaRes?.stdout || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
  if (expectedSha256 && actualSha !== expectedSha256.toLowerCase()) {
    throw new Error(`NV21_WORKER_SHA256_MISMATCH:${actualSha}`);
  }

  let baseTmp = os.tmpdir();
  try {
    baseTmp = fs.realpathSync.native(baseTmp);
  } catch {}
  const tmpDir = fs.mkdtempSync(path.join(baseTmp, 'tigeriq-nv21-'));
  const reqFile = path.join(tmpDir, 'request.json');
  try {
    fs.writeFileSync(reqFile, JSON.stringify(validReq), 'utf8');
    const wslReqPath = windowsPathToWsl(reqFile);
    const runRes = await execImpl('wsl', ['-u', 'tigeriq', '--', 'python3', NV21_WORKER_PATH, wslReqPath], { timeout: timeoutMs });
    const parsed = JSON.parse(String(runRes?.stdout || '{}'));
    const attempts = Array.isArray(parsed.attempts) ? parsed.attempts : [];
    const outputHash = createHash('sha256').update(JSON.stringify({
      job: parsed.job || null,
      model: parsed.model || null,
      status: parsed.status || null,
      cleanup: parsed.cleanup || null,
      receipt: parsed.receipt || null,
      requestHash,
    })).digest('hex');
    const receipt = {
      ok: true,
      employeeId: 'NV21',
      workerSha256: actualSha,
      job: parsed.job || null,
      model: parsed.model || null,
      status: parsed.status,
      cleanup: parsed.cleanup,
      receipt: parsed.receipt || null,
      attempts: attempts.length,
      cost: attempts.reduce((sum, a) => sum + Number(a?.cost || 0), 0),
      latencyMs: Date.now() - startedAt,
      requestHash,
      outputHash,
    };
    return verifyNv21WorkerReceipt({ ...receipt, attempts: parsed.attempts }, { expectedSha256, expectedRequestHash: requestHash }) && receipt;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

export async function executeNv21WithSingleLease({
  db,
  leaseApi = {
    acquire: acquireSharedResourceLease,
    heartbeat: heartbeatSharedResourceLease,
    release: releaseSharedResourceLease,
  },
  workId,
  workOrder = null,
  objectiveId = null,
  sourceRevision = null,
  resourceScope = 'CORE_CODING_LANE_NV21_TYPED_DISPATCH',
  lane = 'coding_lane',
  ttlMs = 600000,
  heartbeatMs = 30000,
  request,
  runWorker = (req) => runNv21TypedWorker(req),
  now = () => Date.now(),
} = {}) {
  if (!db) throw new Error('NV21_CORE_LEASE_DB_UNAVAILABLE');
  const normalizedWorkId = String(workId || '').trim();
  if (!normalizedWorkId) throw new Error('NV21_WORK_ID_REQUIRED');
  const validReq = validateNv21TypedRequest(request);

  let lease = null;
  let timer = null;
  let leaseLost = false;
  try {
    lease = await leaseApi.acquire(db, {
      employeeId: 'NV21',
      resourceId: NV21_RESOURCE_ID,
      workId: normalizedWorkId,
      role: 'coding',
      lane,
      ttlMs,
      metadata: {
        workOrder: workOrder || null,
        objectiveId: objectiveId || null,
        sourceRevision: sourceRevision || null,
        resourceScope,
        dataClass: validReq.data_class,
      },
    });
    if (!lease) throw new Error('NV21_SHARED_LEASE_BUSY');
    if (!lease.lease_token || lease.resource_id !== NV21_RESOURCE_ID || lease.work_id !== normalizedWorkId || new Date(lease.lease_until).getTime() <= now() + 30000) {
      throw new Error('NV21_SHARED_LEASE_INVALID');
    }
    const hbOk = await leaseApi.heartbeat(db, { resourceId: lease.resource_id, leaseToken: lease.lease_token, ttlMs });
    if (!hbOk) throw new Error('NV21_SHARED_LEASE_NOT_FENCED');

    timer = setInterval(() => {
      void leaseApi.heartbeat(db, { resourceId: lease.resource_id, leaseToken: lease.lease_token, ttlMs })
        .then((ok) => { if (!ok) leaseLost = true; })
        .catch(() => { leaseLost = true; });
    }, heartbeatMs);
    timer.unref?.();

    const workerReceipt = await runWorker(validReq);
    if (leaseLost) throw new Error('NV21_SHARED_LEASE_LOST_DURING_EXECUTION');
    const hbPost = await leaseApi.heartbeat(db, { resourceId: lease.resource_id, leaseToken: lease.lease_token, ttlMs });
    if (!hbPost) throw new Error('NV21_SHARED_LEASE_LOST_BEFORE_ACCEPT');

    return {
      ...workerReceipt,
      ok: true,
      employeeId: 'NV21',
      resourceId: NV21_RESOURCE_ID,
      lane,
      workId: normalizedWorkId,
      workOrder: workOrder || null,
      objectiveId: objectiveId || null,
      sourceRevision: sourceRevision || null,
      resourceScope,
      leaseToken: lease.lease_token,
      heartbeatVerified: true,
      released: true,
    };
  } finally {
    if (timer) clearInterval(timer);
    if (lease?.lease_token) {
      const released = await leaseApi.release(db, { resourceId: lease.resource_id, leaseToken: lease.lease_token }).catch(() => false);
      if (!released) {
        console.error(JSON.stringify({ event: 'NV21_SHARED_LEASE_RELEASE_FAILED', resourceId: lease.resource_id, workId: normalizedWorkId }));
      }
    }
  }
}

export function buildNv21SyntheticCanaryRequest() {
  return {
    data_class: 'public-or-synthetic',
    prompt: 'Update greet(name) in app.js so it returns "Hello, " + name + "!" instead of "Hi, " + name.',
    files: {
      'app.js': 'export function greet(name) {\n  return "Hi, " + name;\n}\n',
    },
    editable: ['app.js'],
    verify: 'import("./app.js").then(m => { if (m.greet("TigerIQ") !== "Hello, TigerIQ!") process.exit(1); });',
  };
}
