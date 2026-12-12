import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { promises as fs, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import pg from 'pg';
import { z } from 'zod';
import { authorizeVerifiedTool } from './pc-operator-oauth-policy.mjs';
import { observeMcpToolCall } from './token-economizer.mjs';
import { executePcAction } from '../openclaw-tigeriq-runtime/operator.mjs';
import {
  acquireSharedResourceLease,
  heartbeatSharedResourceLease,
  releaseSharedResourceLease,
} from './shared-resource-lease.mjs';
import { executeNv21WithSingleLease } from '../tigeriq-coding-lane/nv21-opencode-adapter.mjs';
import { probeS7Fleet, runS7LocalInference } from './s7-local-inference.mjs';
import { evaluateSpecPreflight, evaluateSpecIntegrity } from './spec-integrity-gate.mjs';
import { assertAdbCommandAllowed } from './adb-safety-guard.mjs';
import { executeLifeRelease } from './life-release.mjs';
import { executeApkStartAdb } from './apkstart-adb.mjs';

const { Pool } = pg;
const win = path.win32;

export const PC_OPERATOR_ROOTS = Object.freeze([
  'D:\\TigerIQ',
  'D:\\OpenClaw',
  'D:\\TigerIQ-OpenClaw',
]);

const DEFAULT_ROOT = PC_OPERATOR_ROOTS[0];
const MAX_READ_BYTES = 1024 * 1024; // 1MB
const MAX_WRITE_BYTES = 2 * 1024 * 1024; // 2MB
const MAX_OUTPUT_CHARS = 64 * 1024;
const MAX_TIMEOUT_SEC = 300;

const DENIED_PATH_FRAGMENTS = [
  '\\secrets\\',
  '\\.ssh\\',
  '\\windows\\system32\\config\\',
  '\\appdata\\local\\google\\chrome\\user data\\',
  '\\appdata\\local\\microsoft\\edge\\user data\\',
];

const LOCAL_ONLY_BOUNDARY = 'D:\\TigerIQ\\Apps\\ChromeController\\LocalOnly';

export const PC_OPERATOR_MCP_TOOLS = Object.freeze([
  // Files & Directories
  'file_read',
  'file_write',
  'file_list',
  'file_stat',
  'file_search',
  'writer_create_odt',
  // Terminal & Shell
  'shell_exec',
  // Processes, Tasks & Services
  'process_list',
  'task_list',
  'task_action',
  'service_status',
  'docker_status',
  'wsl_status',
  // Desktop & UI
  'ui_window_list',
  'ui_screenshot',
  'ui_action',
  // Subsystems & Diagnostics
  'core_status',
  'ollama_status',
  'log_read',
  'test_run',
  'evidence_record',
  // Coordination & Workforce
  'rdc_pool_status',
  'work_order_status',
  'nv21_typed_dispatch',
  's7_fleet_status',
  's7_local_inference',
  'spec_gate_verify',
  'life_release',
  'apkstart_adb',
]);

const NV06_RESOURCE_ID = 'res:openclaw:operator-local:default:pc01';
const GENERAL_OPERATOR_SCOPE = 'TIGERIQ_PC_OPERATOR_MCP_AUTHENTICATED_MUTATION';
const MUTATING_GENERAL_TOOLS = new Set([
  'file_write', 'shell_exec', 'task_action', 'ui_screenshot',
  'ui_action', 'test_run', 'evidence_record', 'writer_create_odt',
  'life_release', 'apkstart_adb',
]);
const leaseApiDefault = {
  acquire: acquireSharedResourceLease,
  heartbeat: heartbeatSharedResourceLease,
  release: releaseSharedResourceLease,
};
let existingLeasePool;

function existingCoreLeaseDb() {
  const connectionString = String(process.env.DATABASE_URL || '').trim();
  if (!connectionString) return null;
  if (!existingLeasePool) existingLeasePool = new Pool({ connectionString, max: 2 });
  return existingLeasePool;
}

function allowMcpMutation(headers = {}, secret = '') {
  const a = Buffer.from(String(headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const b = Buffer.from(String(secret || ''));
  return b.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}

function mcpReply(value) {
  return {
    ...(value.ok ? {} : { isError: true }),
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  };
}

// Anti-duplicate / Idempotency Cache (5 minutes TTL)
const deduplicationCache = new Map();
const DEDUP_TTL_MS = 5 * 60 * 1000;

function cleanExpiredDedup() {
  const now = Date.now();
  for (const [k, v] of deduplicationCache.entries()) {
    if (now - v.timestamp > DEDUP_TTL_MS) deduplicationCache.delete(k);
  }
}

function normalizePath(value) {
  return win.resolve(String(value || DEFAULT_ROOT).replaceAll('/', '\\'));
}

function assertPathSafety(candidatePath, { forWrite = false } = {}) {
  const normalized = normalizePath(candidatePath);
  const lower = normalized.toLowerCase();

  const isInsideRoots = PC_OPERATOR_ROOTS.some((root) => {
    const base = normalizePath(root).toLowerCase();
    return lower === base || lower.startsWith(base + '\\');
  });

  if (!isInsideRoots) {
    throw new Error(`TIGERIQ_PC_PATH_NOT_ALLOWED:${normalized}`);
  }

  for (const fragment of DENIED_PATH_FRAGMENTS) {
    if (lower.includes(fragment.toLowerCase())) {
      throw new Error(`TIGERIQ_PC_SENSITIVE_PATH_BLOCKED:${normalized}`);
    }
  }

  if (forWrite && lower.startsWith(LOCAL_ONLY_BOUNDARY.toLowerCase())) {
    throw new Error(`TIGERIQ_PC_LOCAL_ONLY_BOUNDARY_PROTECTED:${normalized}`);
  }

  return normalized;
}

function boundedText(value, maxChars = MAX_OUTPUT_CHARS) {
  const text = String(value || '');
  return text.length <= maxChars ? text : text.slice(0, maxChars) + '\n[TRUNCATED]';
}

async function spawnProcess(exe, args, { cwd = DEFAULT_ROOT, timeoutSec = 60, env = {} } = {}) {
  const safeCwd = assertPathSafety(cwd);
  const effectiveCwd = (process.platform === 'win32' || existsSync(safeCwd)) ? safeCwd : process.cwd();
  const timeout = Math.max(1, Math.min(MAX_TIMEOUT_SEC, Number(timeoutSec) || 60));
  const childEnv = { ...process.env, ...env };

  return await new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      cwd: effectiveCwd,
      windowsHide: true,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > MAX_OUTPUT_CHARS * 2) stdout = stdout.slice(-MAX_OUTPUT_CHARS);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > MAX_OUTPUT_CHARS * 2) stderr = stderr.slice(-MAX_OUTPUT_CHARS);
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout * 1000);

    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: typeof code === 'number' ? code : -1,
        timedOut,
        stdout: boundedText(stdout),
        stderr: boundedText(stderr),
        cwd: safeCwd,
      });
    });
  });
}

function wrapTool(server, name, description, schemaObj, handler) {
  const schema = {
    ...(schemaObj || {}),
    idempotencyKey: z.string().optional().describe('Khóa chống thực thi trùng lặp'),
    jobId: z.string().optional().describe('Mã định danh công việc (jobId) tùy chọn'),
  };

  server.tool(name, description, schema, async (args = {}) => {
    cleanExpiredDedup();
    const jobId = String(args.jobId || `JOB-MCP-${randomUUID()}`);
    const dedupKey = args.idempotencyKey ? `${name}:${args.idempotencyKey}` : null;

    if (dedupKey && deduplicationCache.has(dedupKey)) {
      const cached = deduplicationCache.get(dedupKey);
      return cached.result;
    }

    try {
      const started = Date.now();
      const rawReceipt = await handler(args, jobId);
      let mcpImage = null;
      let receipt = rawReceipt;
      if (rawReceipt && typeof rawReceipt === 'object' && rawReceipt.__mcpImage) {
        const { __mcpImage, ...rest } = rawReceipt;
        mcpImage = __mcpImage;
        receipt = rest;
      }
      const content = [{
        type: 'text',
        text: JSON.stringify({
          ok: true,
          jobId,
          leasePolicy: 'PC_OPERATOR_DIRECT_FENCE',
          completedStepId: name,
          elapsedMs: Date.now() - started,
          receipt,
        }, null, 2),
      }];
      if (mcpImage?.data) {
        content.push({
          type: 'image',
          data: mcpImage.data,
          mimeType: mcpImage.mimeType || 'image/png',
        });
      }
      const result = { content };
      if (dedupKey) deduplicationCache.set(dedupKey, { timestamp: Date.now(), result });
      return result;
    } catch (error) {
      return {
        isError: true,
        content: [{
          type: 'text',
          text: JSON.stringify({
            ok: false,
            jobId,
            leasePolicy: 'PC_OPERATOR_DIRECT_FENCE',
            completedStepId: name,
            error: String(error?.message || error),
          }, null, 2),
        }],
      };
    }
  });
}

// #5417: Execute the installed source's Vitest CLI with node.exe directly.
// Windows child_process.spawn of an .cmd wrapper may fail with spawn EINVAL;
// never shell out, download packages via npx, or run outside tests/**.
export function pcOperatorTestRunSpec(testPath, {
  runtimeRoot = 'D:\\TigerIQ\\Runtime\\CoreSource',
  nodeExecutable = process.execPath,
  testSource = '',
} = {}) {
  const normalized = String(testPath || '').replaceAll('\\', '/');
  const segments = normalized.split('/');
  if (!normalized.startsWith('tests/') || segments.some(p => !p || p === '.' || p === '..')
    || !segments.slice(1, -1).every(p => /^[A-Za-z0-9_.-]+$/.test(p))
    || !/^[A-Za-z0-9_.-]+$/.test(segments.at(-1))
    || !['.test.mjs', '.test.js', '.test.ts', '.test.tsx'].some(ext => segments.at(-1).endsWith(ext)))
    throw new Error('MCP_TEST_PATH_NOT_ALLOWED');

  const source = String(testSource || '');
  // Match actual import statements, not quoted examples in Vitest fixtures.
  // A node:test string anywhere in a Vitest suite must not change the runner.
  const usesNodeTest = /^\s*import\s+(?:[^\r\n;]*?\bfrom\s+)?['"]node:test['"]\s*;?/m.test(source)
    || /^\s*(?:const|let|var)\s+[^\r\n=]+\s*=\s*require\s*\(\s*['"]node:test['"]\s*\)/m.test(source);
  const vitestPath = win.join(runtimeRoot, 'node_modules', 'vitest', 'vitest.mjs');
  return {
    exe: nodeExecutable,
    args: usesNodeTest ? ['--test', normalized] : [vitestPath, 'run', normalized],
    cwd: runtimeRoot,
    testPath: normalized,
    runner: usesNodeTest ? 'node:test' : 'vitest',
    runnerPath: usesNodeTest ? nodeExecutable : vitestPath,
  };
}

export async function pcOperatorWorkOrderResponse(res, workOrder) {
  // /api/status is the Core runtime snapshot. It is NOT the canonical GitHub
  // issue store, and its bounded objectives list cannot prove source absence.
  const key = typeof workOrder === 'string' ? workOrder.trim() || null : null;
  if (res.status === 404) return { workOrder: key, found: false, status: 404, reason: 'CORE_STATUS_ROUTE_NOT_FOUND' };
  if (!res.ok) return { workOrder: key, found: false, status: res.status, reason: 'CORE_WORK_ORDER_HTTP_ERROR' };
  try {
    const data = await res.json();
    if (!data || data.ok !== true) return { workOrder: key, found: false, status: res.status, reason: 'CORE_STATUS_UNHEALTHY' };
    if (!key || data.workOrderId === key) return { workOrder: key, found: true, data };
    const issueNumber = key.match(/^(?:GH-|#)?([1-9]\d{0,7})$/i)?.[1] || '';
    const objectives = (Array.isArray(data.objectives) ? data.objectives : []).filter((objective) => {
      const meta = objective?.metadata || {};
      if (issueNumber) return meta.source === 'github' && String(meta.issueNumber || '') === issueNumber;
      return String(objective?.id || '') === key || String(meta.workOrderId || '') === key;
    }).slice(0, 5).map((objective) => ({
      id: objective.id, status: objective.status,
      issueNumber: objective.metadata?.issueNumber || null,
      issueUrl: objective.metadata?.issueUrl || null,
      resourceScope: objective.metadata?.resourceScope || null,
    }));
    return {
      workOrder: key, found: objectives.length > 0, status: 200,
      source: 'CORE_STATUS_BOUNDED_SNAPSHOT', objectives,
      ...(objectives.length ? {} : { reason: 'NOT_VISIBLE_IN_CORE_SNAPSHOT' }),
    };
  } catch {
    return { workOrder: key, found: false, status: res.status, reason: 'CORE_WORK_ORDER_INVALID_JSON' };
  }
}

// The bounded runtime objectives and current open-work projection are distinct.
// A projection match is visibility only; it never establishes job ownership or acceptance.
export async function pcOperatorWorkOrderLookup(workOrder, fetchImpl = fetch, now = () => Date.now()) {
  const res = await fetchImpl('http://127.0.0.1:8795/api/status', { signal: AbortSignal.timeout(5000), redirect: 'error' });
  const result = await pcOperatorWorkOrderResponse(res, workOrder);
  const numberText = /^(?:GH-|#)?([1-9]\d{0,7})$/i.exec(String(workOrder ?? '').trim())?.[1];
  if (!numberText || result.reason !== 'NOT_VISIBLE_IN_CORE_SNAPSHOT') return result;
  const number = Number(numberText);
  const fail = (status, reason) => ({ workOrder: result.workOrder, found: false, status, reason });
  // This projection composes the local bridge and multiple GitHub reads.
  // Its cold path exceeded the 5s status deadline on PC01. Keep one bounded
  // request (no retry storm), with a separate deadline and explicit timeout.
  const projectionSignal = AbortSignal.timeout(20000);
  let projected;
  try {
    projected = await fetchImpl('http://127.0.0.1:8795/api/health-live-work', { signal: projectionSignal, redirect: 'error' });
  } catch (error) {
    return fail(503, projectionSignal.aborted || error?.name === 'TimeoutError' ? 'CORE_WORK_PROJECTION_TIMEOUT' : 'CORE_WORK_PROJECTION_UNAVAILABLE');
  }
  if (!projected.ok) return fail(projected.status, 'CORE_WORK_PROJECTION_HTTP_ERROR');
  let data;
  try { data = await projected.json(); } catch (error) {
    if (projectionSignal.aborted || error?.name === 'TimeoutError') return fail(503, 'CORE_WORK_PROJECTION_TIMEOUT');
    return fail(502, 'CORE_WORK_PROJECTION_INVALID_JSON');
  }
  const projection = data?.projection;
  if (data?.ok !== true || !Array.isArray(projection?.openWork)) return fail(503, 'CORE_WORK_PROJECTION_UNAVAILABLE');
  const generated = Date.parse(String(projection.generatedAt || ''));
  if (!Number.isFinite(generated) || Math.abs(now() - generated) > 120000 || projection.stale === true || projection.workProjection?.stale === true) return fail(503, 'CORE_WORK_PROJECTION_STALE');
  const rows = projection.openWork.filter(row => Number(row?.number) === number);
  if (!rows.length) return fail(404, 'WORK_ORDER_NOT_VISIBLE_IN_OPEN_PROJECTION');
  if (rows.length !== 1) return fail(409, 'CORE_WORK_PROJECTION_AMBIGUOUS');
  const row = rows[0];
  if (row.url !== 'https://github.com/newsdayads/tigeriq-ai-lab/issues/' + number || typeof row.title !== 'string' || !row.title.trim()) return fail(502, 'CORE_WORK_PROJECTION_SOURCE_INVALID');
  return { ...result, found: true, source: 'CORE_OPEN_WORK_PROJECTION', reason: undefined, data: { number, title: row.title, status: String(row.status ?? ''), jobId: String(row.jobId ?? ''), url: row.url }, generatedAt: projection.generatedAt, leaseVerified: false, acceptanceVerified: false };
}

const PC_OPERATOR_ADMIN_VERIFY_TASK = 'TigerIQ PC Operator Admin Verify';

export function pcOperatorAdminVerifySpec({
  runtimeRoot = 'D:\\TigerIQ\\Runtime\\CoreSource',
  evidenceRoot = 'D:\\TigerIQ\\Evidence',
  nonce = randomUUID(),
} = {}) {
  const safeNonce = String(nonce || '').trim();
  if (!/^[A-Za-z0-9-]{16,64}$/.test(safeNonce)) throw new Error('MCP_SCOPED_ADMIN_NONCE_INVALID');
  const root = normalizePath(runtimeRoot);
  const evidence = normalizePath(evidenceRoot);
  if (!root.toLowerCase().startsWith(normalizePath(DEFAULT_ROOT).toLowerCase() + '\\')) {
    throw new Error('MCP_SCOPED_ADMIN_RUNTIME_ROOT_INVALID');
  }
  if (evidence.toLowerCase() !== normalizePath('D:\\TigerIQ\\Evidence').toLowerCase()) {
    throw new Error('MCP_SCOPED_ADMIN_EVIDENCE_ROOT_INVALID');
  }
  return Object.freeze({
    action: 'verify_admin',
    taskName: PC_OPERATOR_ADMIN_VERIFY_TASK,
    bridgePath: win.join(root, 'scripts', 'pc-worker', 'run-pc-operator-admin-verify-task.ps1'),
    receiptPath: win.join(evidence, `gh5365-admin-verify-${safeNonce}.json`),
    runtimeRoot: root,
  });
}

async function runPcOperatorAdminVerify() {
  if (process.platform !== 'win32') throw new Error('MCP_SCOPED_ADMIN_WINDOWS_REQUIRED');
  const spec = pcOperatorAdminVerifySpec();
  if (!existsSync(spec.bridgePath)) throw new Error('MCP_SCOPED_ADMIN_BROKER_SCRIPT_MISSING');
  const result = await spawnProcess('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned',
    '-File', spec.bridgePath, '-ReceiptPath', spec.receiptPath,
  ], { cwd: spec.runtimeRoot, timeoutSec: 90 });
  if (result.timedOut) throw new Error('MCP_SCOPED_ADMIN_BROKER_TIMEOUT');
  if (result.exitCode !== 0) throw new Error('MCP_SCOPED_ADMIN_BROKER_FAILED');
  let receipt;
  try {
    receipt = JSON.parse(String(result.stdout || '').trim());
  } catch {
    throw new Error('MCP_SCOPED_ADMIN_BROKER_RECEIPT_INVALID');
  }
  if (receipt?.accepted !== true || receipt?.taskPersistent !== true
      || receipt?.requestDeleted !== true
      || receipt?.receipt?.schema !== 'TIGERIQ_PC_OPERATOR_ADMIN_VERIFY_V1'
      || receipt?.receipt?.action !== 'verify_elevation'
      || receipt?.receipt?.elevated !== true || receipt?.receipt?.isSystem !== false
      || Number(receipt?.receipt?.fltmcExitCode) !== 0) {
    throw new Error('MCP_SCOPED_ADMIN_BROKER_NOT_ACCEPTED');
  }
  return {
    action: 'verify_admin',
    scope: 'pc01:admin',
    taskName: spec.taskName,
    receiptPath: spec.receiptPath,
    elevated: true,
    isSystem: false,
    fltmcExitCode: 0,
    taskPersistent: true,
    requestDeleted: true,
  };
}

export function registerPcOperatorTools(server, executePcActionImpl = executePcAction, {
  allowMutation = false, leaseDb, leaseApi = leaseApiDefault, now = () => Date.now(),
  verifiedPrincipal = null, issuerUrl, resourceUrl,
} = {}) {
  // The gateway's bearer is a server-side authorization gate, not a ChatGPT
  // "allow all actions" preference. Never expose host files/shell/UI without authorization.
  const authorizedTools = {
    tool(name, description, schema, handler) {
      server.tool(name, description, schema, async (args = {}) => {
        const sessionId = verifiedPrincipal?.sub || verifiedPrincipal?.client_id || 'local';
        const argsBytes = Buffer.byteLength(JSON.stringify(args || {}), 'utf8');
        if (verifiedPrincipal) {
          const decision = authorizeVerifiedTool({ verifiedPrincipal, toolName: name, issuerUrl, resourceUrl });
          if (!decision.ok) return mcpReply({
            ok: false, action: name, reason: decision.reason, missing: decision.missing || [],
          });
        }
        const isMutating = MUTATING_GENERAL_TOOLS.has(name);
        const requiresAuth = isMutating || name === 'nv21_typed_dispatch' || name === 's7_local_inference';
        if (requiresAuth && !allowMutation) return mcpReply({
          ok: false, action: name, reason: 'MCP_EXISTING_AUTH_REQUIRED',
        });
        if (!isMutating) {
          const res = await handler(args);
          observeMcpToolCall({ toolName: name, sessionId, argsBytes, resultBytes: Buffer.byteLength(JSON.stringify(res || {}), 'utf8') });
          return res;
        }
        // All mutations share the existing NV06 PC01 operator resource.
        // A new bearer request is not an exclusive Core lease.
        const db = leaseDb === undefined ? existingCoreLeaseDb() : leaseDb;
        if (!db) {
          if (name === 'writer_create_odt') return mcpReply({
            ok: false, action: name, reason: 'PC_OPERATOR_WRITER_CORE_LEASE_DB_UNAVAILABLE',
          });
          return handler(args);
        }
        const workId = 'JOB-MCP-' + randomUUID();
        let lease = null, timer = null, leaseLost = false, released = false;
        let reply = null, reason = null;
        try {
          lease = await leaseApi.acquire(db, {
            employeeId: 'NV06', resourceId: NV06_RESOURCE_ID,
            workId, role: 'operator', lane: 'mcp_pc_operator', ttlMs: 600000,
            metadata: { resourceScope: name === 'writer_create_odt' ? 'TIGERIQ_CLI_ANYTHING_SELECTIVE_ADOPTION' : GENERAL_OPERATOR_SCOPE, action: name },
          });
          if (!lease) reason = 'PC_OPERATOR_SHARED_LEASE_BUSY';
          else if (!lease.lease_token || lease.resource_id !== NV06_RESOURCE_ID
              || lease.work_id !== workId || new Date(lease.lease_until).getTime() <= now() + 30000) {
            reason = 'PC_OPERATOR_SHARED_LEASE_INVALID';
          } else if (!(await leaseApi.heartbeat(db, {
            resourceId: lease.resource_id, leaseToken: lease.lease_token, ttlMs: 600000,
          }))) {
            reason = 'PC_OPERATOR_SHARED_LEASE_NOT_FENCED';
          } else {
            timer = setInterval(() => {
              void leaseApi.heartbeat(db, {
                resourceId: lease.resource_id, leaseToken: lease.lease_token, ttlMs: 600000,
              }).then(ok => { if (!ok) leaseLost = true; })
                .catch(() => { leaseLost = true; });
            }, 30000);
            timer.unref?.();
            reply = await handler(args);
            observeMcpToolCall({ toolName: name, sessionId, argsBytes, resultBytes: Buffer.byteLength(JSON.stringify(reply || {}), 'utf8') });
            const stillOwned = await leaseApi.heartbeat(db, {
              resourceId: lease.resource_id, leaseToken: lease.lease_token, ttlMs: 600000,
            });
            if (leaseLost || !stillOwned) reason = 'PC_OPERATOR_SHARED_LEASE_LOST';
          }
        } catch {
          reason = 'PC_OPERATOR_MUTATION_OR_LEASE_ERROR';
        } finally {
          if (timer) clearInterval(timer);
          if (lease?.lease_token) {
            try {
              released = await leaseApi.release(db, {
                resourceId: lease.resource_id, leaseToken: lease.lease_token,
              });
            } catch { released = false; }
            if (!released) reason = 'PC_OPERATOR_SHARED_LEASE_RELEASE_UNVERIFIED';
          }
        }
        if (reason || !released || !reply) return mcpReply({
          ok: false, action: name, reason: reason || 'PC_OPERATOR_MUTATION_NOT_ACCEPTED',
        });
        return reply;
      });
    },
  };
  // 2. file_read
  wrapTool(
    authorizedTools,
    'file_read',
    'Đọc nội dung tệp văn bản từ PC01 (giới hạn an toàn trong các thư mục được phép).',
    {
      path: z.string().describe('Đường dẫn tệp trên PC01'),
      offset: z.number().optional().describe('Byte offset bắt đầu đọc'),
      limit: z.number().optional().describe('Số byte tối đa cần đọc (mặc định 256KB, tối đa 1MB)'),
    },
    async ({ path: targetPath, offset = 0, limit = 256 * 1024 }) => {
      const safePath = assertPathSafety(targetPath);
      const stat = await fs.stat(safePath);
      if (!stat.isFile()) throw new Error('TIGERIQ_PC_NOT_A_FILE');
      const maxLimit = Math.min(MAX_READ_BYTES, Math.max(1, Number(limit) || 256 * 1024));
      const fileHandle = await fs.open(safePath, 'r');
      try {
        const buffer = Buffer.alloc(maxLimit);
        const { bytesRead } = await fileHandle.read(buffer, 0, maxLimit, offset);
        const content = buffer.subarray(0, bytesRead).toString('utf8');
        return {
          path: safePath,
          size: stat.size,
          offset,
          bytesRead,
          content,
          truncated: stat.size > (offset + bytesRead),
        };
      } finally {
        await fileHandle.close();
      }
    }
  );

  // 3. file_write
  wrapTool(
    authorizedTools,
    'file_write',
    'Ghi nội dung văn bản vào tệp trên PC01 (tự tạo thư mục cha nếu chưa có; bảo vệ biên giới Local-Only).',
    {
      path: z.string().describe('Đường dẫn tệp cần ghi trên PC01'),
      content: z.string().describe('Nội dung văn bản cần ghi'),
      append: z.boolean().optional().describe('Nối vào cuối tệp thay vì ghi đè (mặc định false)'),
    },
    async ({ path: targetPath, content, append = false }) => {
      const safePath = assertPathSafety(targetPath, { forWrite: true });
      const text = String(content ?? '');
      if (Buffer.byteLength(text, 'utf8') > MAX_WRITE_BYTES) {
        throw new Error('TIGERIQ_PC_WRITE_TOO_LARGE');
      }
      await fs.mkdir(win.dirname(safePath), { recursive: true });
      if (append) {
        await fs.appendFile(safePath, text, 'utf8');
      } else {
        await fs.writeFile(safePath, text, 'utf8');
      }
      const stat = await fs.stat(safePath);
      return {
        path: safePath,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        mode: append ? 'append' : 'overwrite',
      };
    }
  );

  // 4. file_list
  wrapTool(
    authorizedTools,
    'file_list',
    'Liệt kê danh sách tệp và thư mục trong đường dẫn trên PC01.',
    {
      path: z.string().optional().describe('Đường dẫn thư mục (mặc định D:\\TigerIQ)'),
      maxEntries: z.number().optional().describe('Số lượng mục tối đa trả về (mặc định 200)'),
    },
    async ({ path: dirPath = DEFAULT_ROOT, maxEntries = 200 }) => {
      const safePath = assertPathSafety(dirPath);
      const entries = await fs.readdir(safePath, { withFileTypes: true });
      const limit = Math.min(500, Math.max(1, Number(maxEntries) || 200));
      return {
        path: safePath,
        totalEntries: entries.length,
        entries: entries.slice(0, limit).map((entry) => ({
          name: entry.name,
          type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other',
        })),
        truncated: entries.length > limit,
      };
    }
  );

  // 5. file_stat
  wrapTool(
    authorizedTools,
    'file_stat',
    'Xem thông tin chi tiết (kích thước, loại, thời gian sửa) của tệp hoặc thư mục.',
    {
      path: z.string().describe('Đường dẫn tệp hoặc thư mục cần kiểm tra'),
    },
    async ({ path: targetPath }) => {
      const safePath = assertPathSafety(targetPath);
      const stat = await fs.stat(safePath);
      return {
        path: safePath,
        type: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        createdAt: stat.birthtime.toISOString(),
      };
    }
  );

  // 6. file_search
  wrapTool(
    authorizedTools,
    'file_search',
    'Tìm kiếm tệp theo tên hoặc phần mở rộng trong thư mục PC01.',
    {
      path: z.string().optional().describe('Thư mục gốc tìm kiếm (mặc định D:\\TigerIQ)'),
      pattern: z.string().describe('Mẫu tên tệp cần tìm (ví dụ: *.log, *mcp*, package.json)'),
      maxResults: z.number().optional().describe('Số kết quả tối đa (mặc định 50)'),
    },
    async ({ path: dirPath = DEFAULT_ROOT, pattern, maxResults = 50 }) => {
      const safePath = assertPathSafety(dirPath);
      const results = [];
      const limit = Math.min(200, Math.max(1, Number(maxResults) || 50));
      const regex = new RegExp('^' + pattern.replaceAll('.', '\\.').replaceAll('*', '.*').replaceAll('?', '.') + '$', 'i');

      async function scan(currentDir, depth) {
        if (depth > 4 || results.length >= limit) return;
        try {
          const items = await fs.readdir(currentDir, { withFileTypes: true });
          for (const item of items) {
            const full = win.join(currentDir, item.name);
            if (regex.test(item.name)) {
              results.push({ name: item.name, path: full, isDirectory: item.isDirectory() });
              if (results.length >= limit) return;
            }
            if (item.isDirectory() && !item.name.startsWith('.') && item.name !== 'node_modules') {
              await scan(full, depth + 1);
            }
          }
        } catch {}
      }

      await scan(safePath, 1);
      return {
        root: safePath,
        pattern,
        count: results.length,
        results,
      };
    }
  );

  // 7. shell_exec
  wrapTool(
    authorizedTools,
    'shell_exec',
    'Chạy lệnh PowerShell hoặc CMD có kiểm soát trên PC01 với giới hạn thời gian và đầu ra.',
    {
      command: z.string().describe('Lệnh cần thực thi'),
      cwd: z.string().optional().describe('Thư mục thực thi (mặc định D:\\TigerIQ)'),
      shell: z.enum(['powershell', 'cmd']).optional().describe('Trình bao thực thi (mặc định powershell)'),
      timeoutSec: z.number().optional().describe('Thời gian chờ tối đa (giây, mặc định 60, tối đa 300)'),
    },
    async ({ command, cwd = DEFAULT_ROOT, shell = 'powershell', timeoutSec = 60 }) => {
      assertAdbCommandAllowed(command);
      const safeCwd = assertPathSafety(cwd);
      const isCmd = shell === 'cmd';
      const isWin = process.platform === 'win32';
      const bin = isWin ? (isCmd ? 'cmd.exe' : 'powershell.exe') : (isCmd ? 'sh' : 'bash');
      const binArgs = isWin
        ? (isCmd ? ['/d', '/s', '/c', command] : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command])
        : ['-c', command];
      const result = await spawnProcess(bin, binArgs, { cwd: safeCwd, timeoutSec });
      return {
        shell,
        command,
        cwd: safeCwd,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }
  );

  // 8. process_list
  wrapTool(
    authorizedTools,
    'process_list',
    'Liệt kê các tiến trình đang chạy trên Windows PC01.',
    {
      filter: z.string().optional().describe('Bộ lọc tên tiến trình (ví dụ: node, ollama, chrome)'),
    },
    async ({ filter }) => {
      const args = ['/FO', 'CSV', '/NH'];
      if (filter) {
        args.unshift('/FI', `IMAGENAME eq ${filter}*`);
      }
      const result = await spawnProcess('tasklist.exe', args, { timeoutSec: 15 });
      const lines = result.stdout.split(/\r?\n/).filter(Boolean);
      const processes = lines.map((line) => {
        const parts = line.split('","').map((p) => p.replaceAll('"', '').trim());
        return {
          name: parts[0] || '',
          pid: parts[1] || '',
          sessionName: parts[2] || '',
          sessionNum: parts[3] || '',
          memUsage: parts[4] || '',
        };
      }).filter((p) => p.name);
      return {
        count: processes.length,
        processes: processes.slice(0, 150),
        truncated: processes.length > 150,
      };
    }
  );

  // 9. task_list
  wrapTool(
    authorizedTools,
    'task_list',
    'Liệt kê danh sách Scheduled Tasks trên PC01.',
    {
      filter: z.string().optional().describe('Lọc theo tên tác vụ (mặc định TigerIQ)'),
    },
    async ({ filter = 'TigerIQ' }) => {
      const result = await spawnProcess('schtasks.exe', ['/Query', '/FO', 'CSV', '/NH'], { timeoutSec: 20 });
      const lines = result.stdout.split(/\r?\n/).filter(Boolean);
      const tasks = [];
      for (const line of lines) {
        const parts = line.split('","').map((p) => p.replaceAll('"', '').trim());
        const taskName = parts[0]?.replace(/^\\+/, '') || '';
        if (!filter || taskName.toLowerCase().includes(filter.toLowerCase())) {
          tasks.push({
            taskName,
            nextRunTime: parts[1] || '',
            status: parts[2] || '',
          });
        }
      }
      return { count: tasks.length, tasks };
    }
  );

  // 10. task_action
  wrapTool(
    authorizedTools,
    'task_action',
    'Thực hiện tác vụ Windows đã giới hạn; verify_admin chỉ chạy canary quản trị one-shot cố định.',
    {
      action: z.enum(['status', 'start', 'stop', 'restart', 'verify_admin']).describe('Hành động cần thực hiện'),
      taskName: z.string().optional().describe('Tên tác vụ; bỏ trống khi action=verify_admin'),
    },
    async ({ action, taskName }) => {
      if (action === 'verify_admin') {
        if (!verifiedPrincipal) throw new Error('MCP_OAUTH_ADMIN_PRINCIPAL_REQUIRED');
        if (taskName) throw new Error('MCP_SCOPED_ADMIN_TASKNAME_NOT_ALLOWED');
        return await runPcOperatorAdminVerify();
      }
      const name = String(taskName || '').trim();
      if (!name) throw new Error('MCP_TASK_NAME_REQUIRED');
      if (action === 'status') {
        const res = await spawnProcess('schtasks.exe', ['/Query', '/TN', name, '/FO', 'LIST', '/V'], { timeoutSec: 15 });
        return { taskName: name, action, output: res.stdout };
      }
      if (action === 'start') {
        const res = await spawnProcess('schtasks.exe', ['/Run', '/TN', name], { timeoutSec: 15 });
        return { taskName: name, action, success: res.exitCode === 0, output: res.stdout };
      }
      if (action === 'stop') {
        const res = await spawnProcess('schtasks.exe', ['/End', '/TN', name], { timeoutSec: 15 });
        return { taskName: name, action, success: res.exitCode === 0, output: res.stdout };
      }
      if (action === 'restart') {
        await spawnProcess('schtasks.exe', ['/End', '/TN', name], { timeoutSec: 15 });
        const res = await spawnProcess('schtasks.exe', ['/Run', '/TN', name], { timeoutSec: 15 });
        return { taskName: name, action, success: res.exitCode === 0, output: res.stdout };
      }
      throw new Error(`UNKNOWN_TASK_ACTION:${action}`);
    }
  );

  // 11. service_status
  wrapTool(
    authorizedTools,
    'service_status',
    'Kiểm tra trạng thái các Windows Service trên PC01.',
    {
      serviceName: z.string().optional().describe('Tên dịch vụ cụ thể hoặc để trống để xem các dịch vụ chính'),
    },
    async ({ serviceName }) => {
      if (serviceName) {
        const res = await spawnProcess('sc.exe', ['query', serviceName], { timeoutSec: 10 });
        return { serviceName, output: res.stdout, exitCode: res.exitCode };
      }
      const res = await spawnProcess('powershell.exe', [
        '-NoProfile', '-Command',
        "Get-Service | Where-Object { $_.DisplayName -match 'Docker|WSL|Ollama|TigerIQ|Cloudflare' } | Select-Object -Property Name, DisplayName, Status | ConvertTo-Json -Compress",
      ], { timeoutSec: 15 });
      try {
        const services = JSON.parse(res.stdout || '[]');
        return { services: Array.isArray(services) ? services : [services] };
      } catch {
        return { raw: res.stdout };
      }
    }
  );

  // 12. docker_status
  wrapTool(
    authorizedTools,
    'docker_status',
    'Kiểm tra tình trạng Docker daemon và các container trên PC01.',
    {},
    async () => {
      let psRes = null;
      let source = 'windows';
      const isWin = process.platform === 'win32';
      const dockerBin = isWin ? 'docker.exe' : 'docker';
      try {
        psRes = await spawnProcess(dockerBin, ['ps', '-a', '--format', '{{json .}}'], { timeoutSec: 20 });
      } catch (err) {
        psRes = { exitCode: -1, stdout: '', stderr: String(err?.message || err), timedOut: false, error: err?.code || 'ENOENT' };
      }

      if ((psRes.exitCode !== 0 || !psRes.stdout) && isWin) {
        // Fallback to WSL Ubuntu Docker Engine
        try {
          const wslRes = await spawnProcess('wsl.exe', ['-d', 'Ubuntu', 'docker', 'ps', '-a', '--format', '{{json .}}'], { timeoutSec: 20 });
          if (wslRes.exitCode === 0) {
            psRes = wslRes;
            source = 'wsl-ubuntu';
          } else {
            const wslGen = await spawnProcess('wsl.exe', ['docker', 'ps', '-a', '--format', '{{json .}}'], { timeoutSec: 20 });
            if (wslGen.exitCode === 0) {
              psRes = wslGen;
              source = 'wsl';
            }
          }
        } catch {}
      }

      let containers = [];
      if (psRes.exitCode === 0 && psRes.stdout) {
        containers = psRes.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
          try { return JSON.parse(line); } catch { return { raw: line }; }
        });
      }
      return {
        dockerAvailable: psRes.exitCode === 0,
        containerCount: containers.length,
        containers,
        source: psRes.exitCode === 0 ? source : null,
        error: psRes.exitCode !== 0 ? (psRes.stderr || psRes.error || null) : null,
      };
    }
  );

  // 13. wsl_status
  wrapTool(
    authorizedTools,
    'wsl_status',
    'Kiểm tra trạng thái các bản phân phối WSL trên PC01.',
    {},
    async () => {
      const res = await spawnProcess('wsl.exe', ['-l', '-v'], { timeoutSec: 15 });
      return {
        exitCode: res.exitCode,
        output: res.stdout,
      };
    }
  );

  // 14. ui_window_list
  wrapTool(
    authorizedTools,
    'ui_window_list',
    'Liệt kê cửa sổ Windows trên PC01 qua Agent Desktop và bộ điều khiển MCP hiện hữu.',
    {},
    async () => {
      try {
        const brokerRes = await executePcActionImpl({ action: 'pad_windows' });
        const dataResult = brokerRes?.data?.result || brokerRes?.result;
        const windows = Array.isArray(dataResult) ? dataResult : [];
        if (windows.length > 0) {
          return { brokerAvailable: true, count: windows.length, windows, brokerRes };
        }
      } catch {}
      const ps = `Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Id, ProcessName, MainWindowTitle | ConvertTo-Json -Compress`;
      const res = await spawnProcess('powershell.exe', ['-NoProfile', '-Command', ps], { timeoutSec: 10 });
      try {
        const raw = JSON.parse(res.stdout || '[]');
        const windows = Array.isArray(raw) ? raw : [raw];
        return { brokerAvailable: false, fallback: true, count: windows.length, windows };
      } catch {
        return { brokerAvailable: false, fallback: true, count: 0, windows: [] };
      }
    }
  );

  // 15. ui_screenshot
  wrapTool(
    authorizedTools,
    'ui_screenshot',
    'Chụp ảnh màn hình máy tính PC01 và lưu vào thư mục Evidence.',
    {
      label: z.string().optional().describe('Nhãn nhận diện ảnh chụp (mặc định mcp-screen)'),
    },
    async ({ label = 'mcp-screen' }) => {
      const evidenceDir = 'D:\\TigerIQ\\Evidence';
      await fs.mkdir(evidenceDir, { recursive: true });
      const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
      const filename = `${label}-${timestamp}.png`;
      const fullPath = win.join(evidenceDir, filename);

      const psScript = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save('${fullPath.replaceAll('\\', '\\\\')}')
$g.Dispose()
$bmp.Dispose()
Write-Output "SAVED:$($b.Width)x$($b.Height)"
`;
      const res = await spawnProcess('powershell.exe', ['-NoProfile', '-Command', psScript], { timeoutSec: 20 });
      if (res.exitCode !== 0) throw new Error(`SCREENSHOT_FAILED:${res.stderr}`);

      const stat = await fs.stat(fullPath);
      return {
        path: fullPath,
        sizeBytes: stat.size,
        savedAt: new Date().toISOString(),
        info: res.stdout.trim(),
      };
    }
  );

  // 16. ui_action
  wrapTool(
    authorizedTools,
    'ui_action',
    'Thực hiện thao tác giao diện PC01 qua Agent Desktop (giữ tên lệnh pad_* tương thích hệ thống cũ).',
    {
      action: z.enum([
        'pad_health',
        'pad_launch',
        'pad_windows',
        'pad_tree',
        'pad_invoke',
        'pad_set_value',
        'pad_click',
        'pad_keys',
      ]).describe('Hành động UI cần thực hiện'),
      windowName: z.string().optional().describe('Tên tiêu đề cửa sổ'),
      windowTitle: z.string().optional().describe('Bí danh tiêu đề cửa sổ (tương đương windowName)'),
      processId: z.number().int().positive().optional().describe('PID của tiến trình cửa sổ mục tiêu'),
      pid: z.number().int().positive().optional().describe('PID của tiến trình (bí danh processId)'),
      processName: z.string().optional().describe('Tên tiến trình (notepad, calc, chrome...)'),
      className: z.string().optional().describe('Tên lớp Win32 (Edit, Button...)'),
      name: z.string().optional().describe('Tên phần tử UI'),
      automationId: z.string().optional().describe('AutomationId của phần tử UI'),
      controlType: z.string().optional().describe('Loại phần tử UI (Button, Edit, Text...)'),
      index: z.number().int().min(0).max(20).optional().describe('Chỉ số phần tử khi selector khớp nhiều phần tử'),
      match: z.enum(['exact', 'contains']).optional().describe('Kiểu so khớp tên (exact/contains)'),
      value: z.string().optional().describe('Giá trị cần nhập khi action = pad_set_value'),
      key: z.string().optional().describe('Phím tắt cần bấm khi action = pad_keys (ENTER, ESC, TAB, CTRL+S, F5...)'),
    },
    async (args) => {
      return await executePcActionImpl(args);
    }
  );

  // 17. core_status
  wrapTool(
    authorizedTools,
    'core_status',
    'Xem tình trạng hoạt động của TigerIQ Core 24x7 trên PC01.',
    {},
    async () => {
      const res = await fetch('http://127.0.0.1:8795/health', { signal: AbortSignal.timeout(5000) });
      const health = await res.json();
      return { coreOnline: res.ok, health };
    }
  );

  // 18. ollama_status
  wrapTool(
    authorizedTools,
    'ollama_status',
    'Xem danh sách các mô hình Ollama cục bộ đã cài đặt và đang chạy trên PC01.',
    {},
    async () => {
      return await executePcActionImpl({ action: 'ollama_status_read' });
    }
  );

  // 19. log_read
  wrapTool(
    authorizedTools,
    'log_read',
    'Đọc log từ thư mục Logs trên PC01.',
    {
      logName: z.string().describe('Tên tệp log (ví dụ: core.log, supervisor.log, operator.log)'),
      lines: z.number().optional().describe('Số dòng cuối cần đọc (mặc định 100, tối đa 500)'),
    },
    async ({ logName, lines = 100 }) => {
      const logsDir = 'D:\\TigerIQ\\Logs';
      const target = win.join(logsDir, win.basename(logName));
      const safePath = assertPathSafety(target);
      const content = await fs.readFile(safePath, 'utf8');
      const allLines = content.split(/\r?\n/);
      const count = Math.min(500, Math.max(1, Number(lines) || 100));
      return {
        path: safePath,
        totalLines: allLines.length,
        lines: allLines.slice(-count),
      };
    }
  );

  // 20. test_run
  wrapTool(
    authorizedTools,
    'test_run',
    'Chạy bộ kiểm thử tự động (Vitest / Node Test) trên PC01.',
    {
      testPath: z.string().describe('Đường dẫn tệp kiểm thử (ví dụ: tests/pc-operator-mcp.test.mjs)'),
      timeoutSec: z.number().optional().describe('Thời gian chờ tối đa (giây, mặc định 120)'),
    },
    async ({ testPath, timeoutSec = 120 }) => {
      const validated = pcOperatorTestRunSpec(testPath);
      const testFilePath = win.join(validated.cwd, ...validated.testPath.split('/'));
      const testSource = await fs.readFile(testFilePath, 'utf8');
      const spec = pcOperatorTestRunSpec(testPath, {
        runtimeRoot: validated.cwd,
        nodeExecutable: validated.exe,
        testSource,
      });
      // The selected runner is already installed; do not fetch packages.
      if (!existsSync(spec.runnerPath)) throw new Error('MCP_TEST_RUNNER_NOT_INSTALLED');
      const result = await spawnProcess(spec.exe, spec.args, {
        cwd: spec.cwd,
        timeoutSec,
      });
      return {
        testPath: spec.testPath,
        sourceRoot: spec.cwd,
        runner: spec.runner,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        passed: result.exitCode === 0 && !result.timedOut,
        output: boundedText([result.stdout, result.stderr].filter(Boolean).join('\n')),
      };
    }
  );

  // 21. evidence_record
  wrapTool(
    authorizedTools,
    'evidence_record',
    'Ghi nhận biên nhận nghiệm thu hoặc bằng chứng vào thư mục Evidence với mã kiểm tra.',
    {
      category: z.string().describe('Phân loại biên nhận (ví dụ: mcp-acceptance, health-check)'),
      data: z.record(z.string(), z.any()).describe('Dữ liệu JSON của biên nhận'),
    },
    async ({ category, data }, jobId) => {
      const evidenceDir = 'D:\\TigerIQ\\Evidence';
      await fs.mkdir(evidenceDir, { recursive: true });
      const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
      const filename = `${category}-${jobId}-${timestamp}.json`;
      const fullPath = win.join(evidenceDir, filename);

      const record = {
        jobId,
        category,
        timestamp: new Date().toISOString(),
        host: 'PC01',
        data,
      };
      const json = JSON.stringify(record, null, 2);
      const sha256 = createHash('sha256').update(json).digest('hex');
      record.sha256 = sha256;

      await fs.writeFile(fullPath, JSON.stringify(record, null, 2), 'utf8');
      return {
        path: fullPath,
        sha256,
        record,
      };
    }
  );

  // 22. writer_create_odt — fixed-root Writer output via the existing authenticated PC01 route.
  wrapTool(
    authorizedTools,
    'writer_create_odt',
    'Tạo ODT Writer bằng adapter CLI-Anything đã pin; chỉ nhận nội dung có cấu trúc, không nhận đường dẫn hay lệnh.',
    {
      request: z.object({
        id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).max(64),
        title: z.string().min(1).max(200),
        paragraphs: z.array(z.string().min(1).max(2000)).min(1).max(30),
      }).strict().describe('Yêu cầu ODT có cấu trúc; id phải duy nhất, output path do runtime cố định'),
    },
    async ({ request }) => {
      const result = await executePcActionImpl({ action: 'cli_anything_writer_create', request });
      const data = result?.data;
      const expectedPath = win.join('D:\\TigerIQ\\State\\cli-anything-writer', request.id + '.odt');
      if (result?.ok !== true || result?.action !== 'cli_anything_writer_create'
        || data?.format !== 'odt' || data?.path !== expectedPath
        || !Number.isInteger(data?.bytes) || data.bytes < 1
        || data?.readbackBytes !== data.bytes
        || data?.sha256 !== data?.readbackSha256
        || !/^[0-9a-f]{64}$/.test(String(data?.readbackSha256 || ''))
        || data?.readbackVerified !== true
        || data?.sourceGitBlobSha !== 'b6d0fa5a7265c15b0ec8fc0c15ec1b871c0abdb3'
        || data?.upstream_blob !== '59a50348b33c878dec576f4e8d6b7591d0a420d5'
        || data?.verification !== 'zip_xml_content_readback'
        || data?.execution !== 'PYTHON_3_12_FIXED_PATH_NO_SHELL') {
        throw new Error('CLI_ANYTHING_WRITER_TYPED_RECEIPT_REQUIRED');
      }
      return result.data;
    }
  );

  // 23. rdc_pool_status
  wrapTool(
    authorizedTools,
    'rdc_pool_status',
    'Kiểm tra tình trạng điều phối và hạn mức của các tài khoản RDC dự phòng (RDC01..RDC05).',
    {},
    async () => {
      const res = await spawnProcess('powershell.exe', [
        '-NoProfile', '-Command',
        "Get-ScheduledTask | Where-Object { $_.TaskName -match '^RDC0[1-5]' } | Select-Object TaskName, State | ConvertTo-Json -Compress",
      ], { timeoutSec: 10 });
      let tasks = [];
      try { tasks = JSON.parse(res.stdout || '[]'); } catch {}
      return {
        poolPolicy: 'docs/RDC_REMOTE_POOL.md',
        sessions: Array.isArray(tasks) ? tasks : [tasks],
      };
    }
  );

  // 24. work_order_status
  wrapTool(
    authorizedTools,
    'work_order_status',
    'Kiểm tra tiến độ và trạng thái Work Order trên TigerIQ Core.',
    {
      workOrder: z.string().optional().describe('Mã Work Order (ví dụ: WO-060)'),
    },
    async ({ workOrder }) => {
      return pcOperatorWorkOrderLookup(workOrder);
    }
  );

  // 25. nv21_typed_dispatch
  wrapTool(
    authorizedTools,
    'nv21_typed_dispatch',
    'Thực thi tác vụ coding typed public-or-synthetic qua NV21 với một Core lease duy nhất.',
    {
      workOrder: z.string().min(1).describe('Mã Work Order gắn phạm vi (ví dụ: GH-5935)'),
      objectiveId: z.string().optional().describe('Mã objective nếu có'),
      sourceRevision: z.string().min(7).describe('Git SHA nguồn đang chạy'),
      resourceScope: z.string().min(1).describe('Phạm vi tài nguyên được duyệt'),
      data_class: z.literal('public-or-synthetic').describe('Chỉ cho phép public-or-synthetic'),
      prompt: z.string().min(1).max(12000),
      files: z.record(z.string(), z.string()),
      editable: z.array(z.string()).min(1),
      verify: z.string().min(1).max(32768),
    },
    async (args, jobId) => {
      const db = leaseDb === undefined ? existingCoreLeaseDb() : leaseDb;
      const workId = jobId || `JOB-NV21-MCP-${randomUUID()}`;
      const payload = {
        workId,
        workOrder: args.workOrder,
        objectiveId: args.objectiveId || null,
        sourceRevision: args.sourceRevision,
        resourceScope: args.resourceScope,
        lane: 'mcp_nv21_typed',
        request: {
          data_class: args.data_class,
          prompt: args.prompt,
          files: args.files,
          editable: args.editable,
          verify: args.verify,
        },
      };
      if (!db) {
        if (leaseDb === null) throw new Error('NV21_CORE_LEASE_DB_UNAVAILABLE');
        const coreBase = `http://127.0.0.1:${Number(process.env.TIGERIQ_CORE_PORT || 8795)}`;
        const r = await fetch(`${coreBase}/api/internal/mcp/nv21-dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(210000),
        });
        const data = await r.json().catch(() => ({ ok: false, error: `CORE_HTTP_${r.status}` }));
        if (!r.ok || data?.ok === false) throw new Error(data?.error || `NV21_CORE_HTTP_${r.status}`);
        return data;
      }
      return await executeNv21WithSingleLease({
        db,
        leaseApi,
        ...payload,
      });
    }
  );

  // 26. s7_fleet_status
  wrapTool(
    authorizedTools,
    's7_fleet_status',
    'Kiểm tra trạng thái 7 thiết bị S7 Local AI (dung lượng, binary/model SHA256).',
    {},
    async () => probeS7Fleet()
  );

  // 27. s7_local_inference
  wrapTool(
    authorizedTools,
    's7_local_inference',
    'Chạy suy luận CPU local trên một S7 thuộc allowlist với dữ liệu public-or-synthetic và một Core lease.',
    {
      serial: z.string().min(6).describe('Serial thiết bị S7 đã duyệt'),
      workOrder: z.string().min(1).describe('Mã Work Order (ví dụ: GH-5955)'),
      sourceRevision: z.string().min(7).describe('Git SHA nguồn'),
      data_class: z.literal('public-or-synthetic'),
      prompt: z.string().min(1).max(1024),
      maxTokens: z.number().int().min(1).max(128).optional(),
    },
    async (args, jobId) => {
      const db = leaseDb === undefined ? existingCoreLeaseDb() : leaseDb;
      const workId = jobId || `JOB-S7-MCP-${randomUUID()}`;
      if (!db) {
        if (leaseDb === null) throw new Error('S7_CORE_LEASE_DB_UNAVAILABLE');
        const coreBase = `http://127.0.0.1:${Number(process.env.TIGERIQ_CORE_PORT || 8795)}`;
        const r = await fetch(`${coreBase}/api/internal/mcp/s7-inference`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            serial: args.serial,
            workId,
            workOrder: args.workOrder,
            sourceRevision: args.sourceRevision,
            data_class: args.data_class,
            prompt: args.prompt,
            maxTokens: args.maxTokens,
          }),
          signal: AbortSignal.timeout(120000),
        });
        const data = await r.json().catch(() => ({ ok: false, error: `CORE_HTTP_${r.status}` }));
        if (!r.ok || data?.ok === false) throw new Error(data?.error || `S7_CORE_HTTP_${r.status}`);
        return data;
      }
      return await runS7LocalInference(
        { data_class: args.data_class, prompt: args.prompt, maxTokens: args.maxTokens },
        {
          serial: args.serial,
          db,
          leaseApi,
          workId,
          workOrder: args.workOrder,
          sourceRevision: args.sourceRevision,
        },
      );
    }
  );

  // 28. spec_gate_verify
  wrapTool(
    authorizedTools,
    'spec_gate_verify',
    'Đánh giá Spec Gate (#5948) ở chế độ preflight hoặc nghiệm thu cuối strict receipt/SHA.',
    {
      mode: z.enum(['preflight', 'strict']).default('preflight'),
      spec: z.record(z.string(), z.any()),
      plan: z.record(z.string(), z.any()),
      receipts: z.array(z.record(z.string(), z.any())).optional(),
      sourceHeadSha: z.string().optional(),
    },
    async ({ mode, spec, plan, receipts, sourceHeadSha }) => {
      if (mode === 'strict') {
        return evaluateSpecIntegrity(
          { spec, plan, receipts: receipts || [], sourceHeadSha },
          { require_plan: true, require_verified_receipts: true },
        );
      }
      return evaluateSpecPreflight({ spec, plan });
    }
  );

  // 29. life_release
  wrapTool(
    authorizedTools,
    'life_release',
    'Phát hành độc lập cho TigerIQ Life từ repo newsdayads/tigeriq-life: status, deploy (CODE->BACKUP->DEPLOY->LIVE lên Production), stage, promote, rollback.',
    {
      action: z.enum(['status', 'deploy', 'stage', 'promote', 'rollback']).default('status'),
      ref: z.string().optional().describe('Branch (mặc định main cho deploy), commit SHA 40 ký tự hoặc pr/<số> trên newsdayads/tigeriq-life'),
      env: z.enum(['staging', 'production']).optional().describe('Môi trường đích (mặc định production cho deploy/promote/rollback, staging cho stage)'),
    },
    async ({ action, ref, env }) => {
      const res = await executeLifeRelease({ action, ref, env });
      if (!res?.ok) {
        const err = new Error(res?.reason || 'LIFE_RELEASE_FAILED');
        err.code = res?.reason || 'LIFE_RELEASE_FAILED';
        err.details = res;
        throw err;
      }
      return res;
    }
  );

  // 30. apkstart_adb
  wrapTool(
    authorizedTools,
    'apkstart_adb',
    'Điều khiển ADB chuyên biệt trên máy ảo nghiên cứu ApkStart (cổng cô lập 5055, serial emulator-5560, cách ly hoàn toàn thiết bị thật): emulator_status/start/stop, install/install_multiple/uninstall/list_packages/package_info/clear_data/pull_apk/permissions, launch/force_stop/current_activity, tap/swipe/long_press/keyevent/text, ui_dump, screenshot, logcat/logcat_clear, rea_shell.',
    {
      action: z.enum([
        'emulator_status', 'emulator_start', 'emulator_stop',
        'install', 'install_multiple', 'uninstall', 'list_packages', 'package_info', 'clear_data', 'pull_apk', 'permissions',
        'launch', 'force_stop', 'current_activity',
        'tap', 'swipe', 'long_press', 'keyevent', 'text',
        'ui_dump', 'screenshot',
        'logcat', 'logcat_clear', 'rea_shell',
      ]).default('emulator_status'),
      serial: z.string().optional().describe('Serial máy ảo (mặc định emulator-5560, chỉ chấp nhận ^emulator-\\d+$)'),
      apkPath: z.string().optional().describe('Đường dẫn tệp .apk trên PC01 (trong D:\\TigerIQ) cho install'),
      apkPaths: z.array(z.string()).optional().describe('Danh sách tệp split .apk cho install_multiple'),
      packageName: z.string().optional().describe('Tên gói Android (ví dụ com.bookmark.money)'),
      component: z.string().optional().describe('Component pkg/activity cho launch'),
      intentAction: z.string().optional().describe('Intent action cho launch (am start -a)'),
      dataUri: z.string().optional().describe('Deep link / data URI cho launch (am start -d)'),
      keepData: z.boolean().optional().describe('Giữ dữ liệu khi uninstall (-k)'),
      thirdPartyOnly: z.boolean().optional().describe('Chỉ liệt kê app bên thứ 3 (mặc định true)'),
      filter: z.string().optional().describe('Bộ lọc tên package cho list_packages'),
      permission: z.string().optional().describe('Tên quyền Android cho permissions'),
      permissionOp: z.enum(['grant', 'revoke']).optional().describe('Thao tác quyền grant hoặc revoke'),
      x: z.number().optional().describe('Tọa độ X cho tap/long_press'),
      y: z.number().optional().describe('Tọa độ Y cho tap/long_press'),
      x1: z.number().optional().describe('Tọa độ X1 cho swipe'),
      y1: z.number().optional().describe('Tọa độ Y1 cho swipe'),
      x2: z.number().optional().describe('Tọa độ X2 cho swipe'),
      y2: z.number().optional().describe('Tọa độ Y2 cho swipe'),
      durationMs: z.number().optional().describe('Thời gian giữ/vuốt (ms)'),
      keycode: z.string().optional().describe('Mã phím Android cho keyevent (BACK, HOME, ENTER, 4, ...)'),
      text: z.string().optional().describe('Chuỗi văn bản nhập liệu cho text'),
      includeImage: z.boolean().optional().describe('Trả về ảnh PNG trực tiếp trong MCP content cho screenshot (mặc định true)'),
      lines: z.number().optional().describe('Số dòng logcat (mặc định 100, tối đa 1000)'),
      buffer: z.enum(['main', 'system', 'crash', 'events', 'all']).optional().describe('Buffer logcat'),
      tag: z.string().optional().describe('Lọc tag cho logcat'),
      level: z.enum(['V', 'D', 'I', 'W', 'E', 'F']).optional().describe('Mức log tối thiểu cho tag logcat'),
      command: z.string().optional().describe('Lệnh shell Android cho rea_shell (chỉ chạy trên emulator)'),
      timeoutSec: z.number().optional().describe('Timeout (giây) cho emulator_start hoặc rea_shell'),
    },
    async (args) => executeApkStartAdb(args)
  );
}

export function createPcOperatorMcpHandler({
  executePcActionImpl = executePcAction,
  existingSecret = process.env.TIGERIQ_HEALTH_VIEW_KEY,
  leaseDb,
  leaseApi,
  oauthVerifier = null,
  serverAuthorized = (process.env.TIGERIQ_MCP_SERVER_AUTHORIZED === 'true' || process.env.TIGERIQ_MCP_ALLOW_MUTATIONS === 'true'),
} = {}) {
  const sseTransports = new Map();

  function isAuthorizedCaller(headers = {}, principal = null) {
    // serverAuthorized is a legacy deployment hint, never a credential.
    // Every privileged request still needs a static bearer or verified OAuth principal.
    return allowMcpMutation(headers, existingSecret) || principal?.verified === true;
  }

  function createServerInstance(allowMutation = false, verifiedPrincipal = null) {
    const server = new McpServer({
      name: 'TigerIQ PC Operator',
      version: '2.0.0',
    });
    registerPcOperatorTools(server, executePcActionImpl, {
      allowMutation, leaseDb, leaseApi, verifiedPrincipal,
      issuerUrl: oauthVerifier?.config?.issuerUrl || process.env.TIGERIQ_OAUTH_ISSUER,
      resourceUrl: oauthVerifier?.config?.resourceUrl || process.env.TIGERIQ_OAUTH_RESOURCE,
    });
    return server;
  }

  return async function handlePcOperatorMcpRequest(req, res, url) {
    if (!url.pathname.startsWith('/mcp')) return false;

    // Health check endpoint: GET /mcp/health
    if (req.method === 'GET' && url.pathname === '/mcp/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        ok: true,
        service: 'TigerIQ PC Operator MCP Server',
        version: '2.0.0',
        toolsCount: PC_OPERATOR_MCP_TOOLS.length,
        tools: PC_OPERATOR_MCP_TOOLS,
        uptimeSec: process.uptime(),
      }));
      return true;
    }

    if (oauthVerifier) {
      const auth = await oauthVerifier.verifyBearer(req.headers);
      if (!auth.ok) {
        const status = auth.status === 503 ? 503 : (auth.status === 401 ? 401 : 403);
        const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
        if (status === 401) headers['WWW-Authenticate'] = oauthVerifier.challenge({ error: 'invalid_token' });
        res.writeHead(status, headers).end(JSON.stringify({ ok: false, reason: auth.reason }));
        return true;
      }
      req.__tigeriqOAuthPrincipal = auth.principal;
    }

    // Legacy Funnel gateway used serverAuthorized=true as a blanket bypass.
    // Fail closed instead: without OAuth middleware, require the existing
    // per-request static Bearer on every MCP transport request.
    if (!oauthVerifier && serverAuthorized && !allowMcpMutation(req.headers, existingSecret)) {
      res.writeHead(401, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'WWW-Authenticate': 'Bearer',
      }).end(JSON.stringify({ ok: false, reason: 'MCP_PER_REQUEST_AUTH_REQUIRED' }));
      return true;
    }

    // Route 1: Classic SSE GET /mcp or /mcp/sse
    const accept = String(req.headers['accept'] || '');
    if (req.method === 'GET' && (url.pathname === '/mcp' || url.pathname === '/mcp/sse') && accept.includes('text/event-stream')) {
      const principal = req.__tigeriqOAuthPrincipal || null;
      const sseTransport = new SSEServerTransport('/mcp/messages', res);
      const sseServer = createServerInstance(isAuthorizedCaller(req.headers, principal), principal);
      await sseServer.connect(sseTransport);
      sseTransports.set(sseTransport.sessionId, {
        transport: sseTransport,
        authorized: isAuthorizedCaller(req.headers, principal),
        principal,
      });
      res.on('close', () => {
        sseTransports.delete(sseTransport.sessionId);
      });
      return true;
    }

    // Route 2: Classic SSE POST /mcp/messages
    if (req.method === 'POST' && url.pathname === '/mcp/messages') {
      const sessionId = url.searchParams.get('sessionId');
      const session = sseTransports.get(sessionId);
      if (!session) {
        res.writeHead(404, { 'Content-Type': 'text/plain' }).end('SESSION_NOT_FOUND');
        return true;
      }
      // Do not let sessionId become a bearer credential for a privileged
      // SSE connection. The original owner token is mandatory on every POST.
      if (session.authorized && !isAuthorizedCaller(req.headers, session.principal)) {
        res.writeHead(401, { 'Content-Type': 'text/plain' }).end('MCP_AUTH_REQUIRED');
        return true;
      }
      await session.transport.handlePostMessage(req, res);
      return true;
    }

    // Route 3: Streamable HTTP (POST /mcp or GET /mcp)
    if (url.pathname === '/mcp') {
      if (!accept.includes('text/event-stream')) {
        req.headers['accept'] = (accept ? accept + ', ' : '') + 'text/event-stream, application/json';
      }
      const principal = req.__tigeriqOAuthPrincipal || null;
      const server = createServerInstance(isAuthorizedCaller(req.headers, principal), principal);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
      return true;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('NOT_FOUND');
    return true;
  };
}
