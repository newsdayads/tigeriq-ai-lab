import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import {
  acquireSharedResourceLease,
  heartbeatSharedResourceLease,
  releaseSharedResourceLease,
} from './shared-resource-lease.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_ADB_PATH = process.env.TIGERIQ_ADB_PATH || 'D:\\TigerIQ\\Tools\\Android\\platform-tools\\adb.exe';
export const S7_DEVICE_DIR = '/data/local/tmp/tigeriq-s7-local-ai-20261205';
export const S7_BINARY_PATH = `${S7_DEVICE_DIR}/llama-simple`;
export const S7_MODEL_PATH = `${S7_DEVICE_DIR}/model.gguf`;
export const S7_BINARY_SHA256 = '5db2a96ed015f9464bb2201999e49dad5844ca8c7f8f4bf9a5d11b547032fff0';
export const S7_MODEL_SHA256 = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db';
export const S7_MIN_FREE_KIB = 1048576; // 1 GiB

export const S7_APPROVED_SERIALS = Object.freeze([
  'ce0216024c10d33405',
  'ce0516058a29d52305',
  'ce051715682c560505',
  'ce061606d83ab53304',
  'ce07160722efe01904',
  'ce0817182b157e3603',
  'ce11160b129c184005',
]);

const APPROVED_SET = new Set(S7_APPROVED_SERIALS);
const SENSITIVE_PATTERN = /\b(gh[pousr]_[A-Za-z0-9_]{12,}|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]+|DATABASE_URL|TIGERIQ_.*TOKEN|ProgramData\\TigerIQ)\b/i;

export function s7ResourceId(serial) {
  const s = String(serial || '').trim();
  if (!APPROVED_SET.has(s)) throw new Error(`S7_SERIAL_NOT_APPROVED:${s}`);
  return `res:s7:llama-cpp:${s}:usb`;
}

export function s7EmployeeId(serial) {
  const s = String(serial || '').trim();
  if (!APPROVED_SET.has(s)) throw new Error(`S7_SERIAL_NOT_APPROVED:${s}`);
  return `S7-${s.slice(-6).toUpperCase()}`;
}

export function s7ResourceList() {
  return S7_APPROVED_SERIALS.map((serial, idx) => ({
    id: s7EmployeeId(serial),
    employeeId: s7EmployeeId(serial),
    resourceId: s7ResourceId(serial),
    name: `S7 Local CPU AI · ${serial.slice(-6)}`,
    provider: 's7_llamacpp',
    model: 'qwen2.5-0.5b-instruct-q4_k_m',
    req: [],
    rank: 95 + idx,
    accountBinding: serial,
    runtimeBinding: 'pc01_adb_usb',
    costTier: 'LOCAL',
    zeroOutOfPocket: true,
    capabilities: ['local_cpu_inference'],
  }));
}

export function validateS7InferenceRequest(req = {}) {
  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    throw new Error('S7_REQUEST_OBJECT_REQUIRED');
  }
  if (req.data_class !== 'public-or-synthetic') {
    throw new Error('S7_DATA_CLASS_DENIED');
  }
  const prompt = String(req.prompt || '').trim();
  if (!prompt || prompt.length > 1024 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(prompt)) {
    throw new Error('S7_PROMPT_INVALID');
  }
  if (SENSITIVE_PATTERN.test(prompt)) {
    throw new Error('S7_SENSITIVE_PROMPT_DENIED');
  }
  const maxTokens = Math.max(1, Math.min(128, Math.floor(Number(req.maxTokens || 32))));
  return { data_class: 'public-or-synthetic', prompt, maxTokens };
}

export async function probeS7Device(serial, {
  adbPath = DEFAULT_ADB_PATH,
  execImpl = execFileAsync,
  timeoutMs = 10000,
} = {}) {
  if (!APPROVED_SET.has(String(serial || '').trim())) {
    return { serial, approved: false, online: false, ready: false, reason: 'S7_SERIAL_NOT_APPROVED' };
  }
  try {
    const stateRes = await execImpl(adbPath, ['-s', serial, 'get-state'], { timeout: timeoutMs });
    if (String(stateRes?.stdout || '').trim() !== 'device') {
      return { serial, approved: true, online: false, ready: false, reason: 'S7_DEVICE_OFFLINE' };
    }
    const checkCmd = `df -k /data/local/tmp | tail -n 1; sha256sum ${S7_BINARY_PATH} ${S7_MODEL_PATH} 2>/dev/null`;
    const res = await execImpl(adbPath, ['-s', serial, 'shell', checkCmd], { timeout: timeoutMs });
    const lines = String(res?.stdout || '').trim().split(/\r?\n/).filter(Boolean);
    const dfParts = (lines[0] || '').trim().split(/\s+/);
    const freeKib = Number(dfParts[3] || 0);
    const binHash = (lines.find((l) => l.includes('llama-simple')) || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
    const modHash = (lines.find((l) => l.includes('model.gguf')) || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
    const binaryOk = binHash === S7_BINARY_SHA256;
    const modelOk = modHash === S7_MODEL_SHA256;
    const storageOk = Number.isFinite(freeKib) && freeKib >= S7_MIN_FREE_KIB;
    const ready = binaryOk && modelOk && storageOk;
    return {
      serial,
      resourceId: s7ResourceId(serial),
      employeeId: s7EmployeeId(serial),
      approved: true,
      online: true,
      ready,
      freeKib,
      storageOk,
      binaryOk,
      modelOk,
      reason: ready ? 'OK' : (!binaryOk || !modelOk ? 'S7_ARTIFACT_MISSING_OR_HASH_MISMATCH' : 'S7_LOW_STORAGE'),
    };
  } catch (err) {
    return { serial, approved: true, online: false, ready: false, reason: String(err?.message || err) };
  }
}

export async function probeS7Fleet(opts = {}) {
  const results = await Promise.all(S7_APPROVED_SERIALS.map((serial) => probeS7Device(serial, opts)));
  return {
    totalApproved: S7_APPROVED_SERIALS.length,
    onlineCount: results.filter((r) => r.online).length,
    readyCount: results.filter((r) => r.ready).length,
    devices: results,
  };
}

export async function runS7LocalInference(request, {
  serial,
  db,
  leaseApi = {
    acquire: acquireSharedResourceLease,
    heartbeat: heartbeatSharedResourceLease,
    release: releaseSharedResourceLease,
  },
  workId,
  workOrder = null,
  sourceRevision = null,
  adbPath = DEFAULT_ADB_PATH,
  execImpl = execFileAsync,
  timeoutMs = 30000,
  now = () => Date.now(),
} = {}) {
  const validReq = validateS7InferenceRequest(request);
  const targetSerial = String(serial || '').trim();
  const resourceId = s7ResourceId(targetSerial);
  const employeeId = s7EmployeeId(targetSerial);
  if (!db) throw new Error('S7_CORE_LEASE_DB_UNAVAILABLE');
  const normalizedWorkId = String(workId || '').trim();
  if (!normalizedWorkId) throw new Error('S7_WORK_ID_REQUIRED');

  const probe = await probeS7Device(targetSerial, { adbPath, execImpl });
  if (!probe.ready) {
    throw new Error(`S7_DEVICE_NOT_READY:${probe.reason}`);
  }

  let lease = null;
  try {
    lease = await leaseApi.acquire(db, {
      employeeId,
      resourceId,
      workId: normalizedWorkId,
      role: 'local_cpu_inference',
      lane: 's7_local_ai',
      ttlMs: 120000,
      metadata: { workOrder, sourceRevision, dataClass: validReq.data_class },
    });
    if (!lease) throw new Error('S7_SHARED_LEASE_BUSY');
    if (!lease.lease_token || lease.resource_id !== resourceId || new Date(lease.lease_until).getTime() <= now() + 15000) {
      throw new Error('S7_SHARED_LEASE_INVALID');
    }
    const hbOk = await leaseApi.heartbeat(db, { resourceId, leaseToken: lease.lease_token, ttlMs: 120000 });
    if (!hbOk) throw new Error('S7_SHARED_LEASE_NOT_FENCED');

    const startedAt = Date.now();
    const safePromptB64 = Buffer.from(validReq.prompt, 'utf8').toString('base64');
    const shellCmd = `PROMPT=$(echo '${safePromptB64}' | base64 -d) && LD_LIBRARY_PATH=${S7_DEVICE_DIR} ${S7_BINARY_PATH} -m ${S7_MODEL_PATH} -n ${validReq.maxTokens} "$PROMPT"`;
    const runRes = await execImpl(adbPath, ['-s', targetSerial, 'shell', shellCmd], { timeout: timeoutMs });
    const rawOutput = String(runRes?.stdout || '');
    const cleanText = rawOutput
      .split(/\r?\n/)
      .filter((l) => !/^(llama_|print_info:|init_tokenizer:|load:|sched_reserve:|~llama_context:|main:)/.test(l.trim()))
      .join('\n')
      .trim()
      .slice(0, 4096);

    const hbPost = await leaseApi.heartbeat(db, { resourceId, leaseToken: lease.lease_token, ttlMs: 120000 });
    if (!hbPost) throw new Error('S7_SHARED_LEASE_LOST_BEFORE_ACCEPT');

    return {
      ok: true,
      schema: 'TIGERIQ_S7_LOCAL_INFERENCE_V1',
      serial: targetSerial,
      resourceId,
      employeeId,
      workId: normalizedWorkId,
      workOrder,
      sourceRevision,
      model: 'qwen2.5-0.5b-instruct-q4_k_m',
      binarySha256: S7_BINARY_SHA256,
      modelSha256: S7_MODEL_SHA256,
      leaseToken: lease.lease_token,
      released: true,
      cost: 0,
      latencyMs: Date.now() - startedAt,
      output: cleanText,
      outputHash: createHash('sha256').update(cleanText).digest('hex'),
    };
  } finally {
    if (lease?.lease_token) {
      await leaseApi.release(db, { resourceId, leaseToken: lease.lease_token }).catch(() => false);
    }
  }
}
