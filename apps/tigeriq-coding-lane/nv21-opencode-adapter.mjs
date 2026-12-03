import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const NV21_WORKER_PATH = '/home/tigeriq/.local/share/opencode-worker-v1/worker.py';
export const NV21_WORKER_EXPECTED_SHA256 = '4f5091005e4fbcbd690e0d80eda83bd04312334f46ae867f5b0ace91fa05df7d';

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

export async function runNv21TypedWorker(request, {
  execImpl = execFileAsync,
  fetchImpl = fetch,
  bridgeUrl = process.env.TIGERIQ_NV21_BRIDGE_URL ?? 'http://127.0.0.1:8082',
  expectedSha256 = NV21_WORKER_EXPECTED_SHA256,
  timeoutMs = 180000,
} = {}) {
  const validReq = validateNv21TypedRequest(request);
  if (bridgeUrl && !process.env.NODE_ENV?.includes('test')) {
    try {
      const health = await fetchImpl(`${bridgeUrl.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(2000) });
      if (health.ok) {
        const res = await fetchImpl(`${bridgeUrl.replace(/\/$/, '')}/execute`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(validReq),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) throw new Error(data?.error || `NV21_BRIDGE_HTTP_${res.status}`);
        return data;
      }
    } catch (err) {
      if (String(err?.message || '').startsWith('NV21_')) throw err;
    }
  }
  const startedAt = Date.now();
  const shaRes = await execImpl('wsl', ['-u', 'tigeriq', '--', 'sha256sum', NV21_WORKER_PATH], { timeout: 15000 });
  const actualSha = String(shaRes?.stdout || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
  if (expectedSha256 && actualSha !== expectedSha256.toLowerCase()) {
    throw new Error(`NV21_WORKER_SHA256_MISMATCH:${actualSha}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tigeriq-nv21-'));
  const reqFile = path.join(tmpDir, 'request.json');
  try {
    fs.writeFileSync(reqFile, JSON.stringify(validReq), 'utf8');
    const wslReqPath = windowsPathToWsl(reqFile);
    const runRes = await execImpl('wsl', ['-u', 'tigeriq', '--', 'python3', NV21_WORKER_PATH, wslReqPath], { timeout: timeoutMs });
    const parsed = JSON.parse(String(runRes?.stdout || '{}'));
    if (parsed.status !== 'PASS') {
      throw new Error(`NV21_WORKER_FAILED:${parsed.reason || parsed.status || 'UNKNOWN'}`);
    }
    if (parsed.cleanup !== 'removed') {
      throw new Error(`NV21_CLEANUP_UNVERIFIED:${parsed.cleanup || 'unknown'}`);
    }
    const attempts = Array.isArray(parsed.attempts) ? parsed.attempts : [];
    if (attempts.some((a) => Number(a?.cost || 0) !== 0)) {
      throw new Error('NV21_NONZERO_COST_REJECTED');
    }
    return {
      ok: true,
      employeeId: 'NV21',
      workerSha256: actualSha,
      job: parsed.job || null,
      model: parsed.model || null,
      status: parsed.status,
      cleanup: parsed.cleanup,
      receipt: parsed.receipt || null,
      attempts: attempts.length,
      cost: 0,
      latencyMs: Date.now() - startedAt,
      requestHash: createHash('sha256').update(JSON.stringify(validReq)).digest('hex'),
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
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
