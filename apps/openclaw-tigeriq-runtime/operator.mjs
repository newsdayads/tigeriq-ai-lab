import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { NV07_PROPOSAL_SCHEMA, verifyNv07CliProposal } from '../shared/nv07-headless-proposal-adapter.mjs';
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { PAD_UI_ACTIONS, executePadUiAction, executePadV020Signer, probeNv07NativeUserSession } from './pad-ui.mjs';

const win = path.win32;
export const PC_OPERATOR_ROOTS = Object.freeze([
  'D:\\TigerIQ',
  'D:\\OpenClaw',
  'D:\\TigerIQ-OpenClaw',
]);
const DEFAULT_ROOT = PC_OPERATOR_ROOTS[0];
const MAX_READ_BYTES = 256 * 1024;
const MAX_WRITE_BYTES = 512 * 1024;
const MAX_OUTPUT_CHARS = 64 * 1024;
const MAX_TIMEOUT_SEC = 120;
const ALLOWED_TCP_HOSTS = new Set(['127.0.0.1', 'localhost', '100.97.23.87']);
const ALLOWED_TCP_PORTS = new Set([8793, 8794, 8795, 8796, 8797, 8798, 8799, 11434, 18789]);
const CORE_TASK_NAME = 'TigerIQ Core 24x7';

const DENIED_PATH_FRAGMENTS = [
  '\\secrets\\',
  '\\.ssh\\',
  '\\windows\\system32\\config\\',
  '\\appdata\\local\\google\\chrome\\user data\\',
  '\\appdata\\local\\microsoft\\edge\\user data\\',
];

export const PC_WRITE_ROOTS = Object.freeze([
  'D:\\TigerIQ\\State',
  'D:\\TigerIQ\\Evidence',
  'D:\\TigerIQ\\Logs',
  'D:\\TigerIQ-OpenClaw\\state',
]);

const SAFE_SHELL_PATTERNS = [
  /^git\s+status(?:\s+--short|\s+--porcelain(?:=v1)?)?$/i,
  /^git\s+branch\s+--show-current$/i,
  /^git\s+rev-parse\s+(?:HEAD|--show-toplevel|--is-inside-work-tree)$/i,
  /^git\s+log\s+-[1-9]\d?(?:\s+--oneline)?$/i,
  /^git\s+show\s+--stat(?:\s+[0-9a-f]{7,40})?$/i,
  /^ollama\s+(?:list|ps)$/i,
  /^(?:"?D:\\OpenClaw\\npm-global\\openclaw\.cmd"?|openclaw(?:\.cmd)?)\s+--version$/i,
  /^(?:"?D:\\OpenClaw\\npm-global\\openclaw\.cmd"?|openclaw(?:\.cmd)?)\s+plugins\s+(?:list|inspect\s+tigeriq-runtime)(?:\s+--json)?$/i,
  /^(?:"?D:\\OpenClaw\\npm-global\\openclaw\.cmd"?|openclaw(?:\.cmd)?)\s+agents\s+list\s+--json$/i,
];

function normalizeWinPath(value) {
  return win.resolve(String(value || DEFAULT_ROOT).replaceAll('/', '\\'));
}

function fencedPath(value) {
  const lower = normalizeWinPath(value).toLowerCase();
  return '\\' + lower.replaceAll('/', '\\') + (lower.endsWith('\\') ? '' : '\\');
}

function isInsideRoots(candidate, roots) {
  const lower = normalizeWinPath(candidate).toLowerCase();
  return roots.some((root) => {
    const base = normalizeWinPath(root).toLowerCase();
    return lower === base || lower.startsWith(base + '\\');
  });
}

function isInsideAllowedRoot(candidate) {
  return isInsideRoots(candidate, PC_OPERATOR_ROOTS);
}

function assertNotSensitive(candidate) {
  const fenced = fencedPath(candidate);
  if (DENIED_PATH_FRAGMENTS.some((fragment) => fenced.includes(fragment))) {
    throw new Error('TIGERIQ_PC_SENSITIVE_PATH_BLOCKED');
  }
}

export function resolveOperatorPath(value, { allowRoot = true } = {}) {
  const raw = String(value || DEFAULT_ROOT).trim();
  const candidate = normalizeWinPath(win.isAbsolute(raw) ? raw : win.join(DEFAULT_ROOT, raw));
  if (!isInsideAllowedRoot(candidate) || (!allowRoot && PC_OPERATOR_ROOTS.some((root) => normalizeWinPath(root).toLowerCase() === candidate.toLowerCase()))) {
    throw new Error('TIGERIQ_PC_PATH_NOT_ALLOWED');
  }
  assertNotSensitive(candidate);
  return candidate;
}

export function assertWritePathAllowed(value) {
  const candidate = resolveOperatorPath(value, { allowRoot: false });
  if (!isInsideRoots(candidate, PC_WRITE_ROOTS)) {
    throw new Error('TIGERIQ_PC_WRITE_PATH_NOT_ALLOWED');
  }
  return candidate;
}

async function realPathInsideRoots(candidate, { forWrite = false } = {}) {
  const lexical = forWrite ? assertWritePathAllowed(candidate) : resolveOperatorPath(candidate);
  let probe = lexical;
  if (forWrite) {
    while (true) {
      try {
        await fs.stat(probe);
        break;
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
        const parent = win.dirname(probe);
        if (parent === probe) throw new Error('TIGERIQ_PC_PATH_NOT_ALLOWED');
        probe = parent;
      }
    }
  }
  const realProbe = normalizeWinPath(await fs.realpath(probe));
  if (!isInsideAllowedRoot(realProbe)) throw new Error('TIGERIQ_PC_REALPATH_ESCAPE_BLOCKED');
  assertNotSensitive(realProbe);
  return lexical;
}

export function assertShellCommandAllowed(command) {
  const text = String(command || '').trim();
  if (!text || text.length > 8000) throw new Error('TIGERIQ_PC_COMMAND_INVALID');
  if (/[\r\n;&|><\x60$(){}[\]]/.test(text)) throw new Error('TIGERIQ_PC_COMMAND_NOT_ALLOWLISTED');
  if (!SAFE_SHELL_PATTERNS.some((pattern) => pattern.test(text))) {
    throw new Error('TIGERIQ_PC_COMMAND_NOT_ALLOWLISTED');
  }
  return text;
}

function boundedText(value) {
  const text = String(value || '');
  return text.length <= MAX_OUTPUT_CHARS ? text : text.slice(0, MAX_OUTPUT_CHARS) + '\n[TRUNCATED]';
}

function safeChildEnv(extraKeys = []) {
  const env = {};
  const keys = [...new Set(['SystemRoot', 'WINDIR', 'ComSpec', 'PATH', 'PATHEXT', 'TEMP', 'TMP', ...(Array.isArray(extraKeys) ? extraKeys : [])])];
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === 'string' && value) env[key] = value;
  }
  return env;
}

async function spawnBounded(exe, args, { cwd = DEFAULT_ROOT, timeoutSec = 60, extraEnvKeys = [] } = {}) {
  const safeCwd = await realPathInsideRoots(cwd || DEFAULT_ROOT);
  const timeout = Math.max(1, Math.min(MAX_TIMEOUT_SEC, Number(timeoutSec) || 60));
  return await new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      cwd: safeCwd,
      windowsHide: true,
      env: safeChildEnv(extraEnvKeys),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); if (stdout.length > MAX_OUTPUT_CHARS * 2) stdout = stdout.slice(-MAX_OUTPUT_CHARS); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); if (stderr.length > MAX_OUTPUT_CHARS * 2) stderr = stderr.slice(-MAX_OUTPUT_CHARS); });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout * 1000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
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

async function runShell({ command, cwd, shell = 'powershell', timeoutSec = 60 }) {
  const safeCommand = assertShellCommandAllowed(command);
  const useCmd = shell === 'cmd';
  const result = await spawnBounded(
    useCmd ? 'cmd.exe' : 'powershell.exe',
    useCmd
      ? ['/d', '/s', '/c', safeCommand]
      : ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', safeCommand],
    { cwd, timeoutSec },
  );
  return { ...result, shell: useCmd ? 'cmd' : 'powershell' };
}


const AUTHENTICODE_CODE_SIGNING_EKU = '1.3.6.1.5.5.7.3.3';
const AUTHENTICODE_INVENTORY_SCHEMA = 'TIGERIQ_AUTHENTICODE_SIGNER_INVENTORY_V1';
const AUTHENTICODE_INVENTORY_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$now = [DateTime]::UtcNow",
  "$storePaths = @('Cert:\\CurrentUser\\My', 'Cert:\\LocalMachine\\My')",
  "$storeResults = foreach ($storePath in $storePaths) {",
  "  try {",
  "    $allCertificates = @(Get-ChildItem -LiteralPath $storePath -ErrorAction Stop)",
  "    $signers = @($allCertificates | Where-Object {",
  "      $ekuExtension = $_.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' } | Select-Object -First 1",
  "      $ekuOids = @()",
  "      if ($ekuExtension) {",
  "        $typedEku = New-Object System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension",
  "        $typedEku.CopyFrom($ekuExtension)",
  "        $ekuOids = @($typedEku.EnhancedKeyUsages | ForEach-Object { [string]$_.Value })",
  "      }",
  "      $ekuOids -contains '1.3.6.1.5.5.7.3.3'",
  "    })",
  "    $metadata = @($signers | Select-Object -First 20 | ForEach-Object {",
  "      [pscustomobject]@{",
  "        thumbprint = [string]$_.Thumbprint",
  "        subject = [string]$_.Subject",
  "        issuer = [string]$_.Issuer",
  "        notBefore = $_.NotBefore.ToUniversalTime().ToString('o')",
  "        notAfter = $_.NotAfter.ToUniversalTime().ToString('o')",
  "        currentlyValid = ($_.NotBefore.ToUniversalTime() -le $now -and $_.NotAfter.ToUniversalTime() -ge $now)",
  "        hasPrivateKey = [bool]$_.HasPrivateKey",
  "      }",
  "    })",
  "    [pscustomobject]@{",
  "      path = $storePath",
  "      accessible = $true",
  "      certificateCount = $signers.Count",
  "      currentlyValidCount = @($signers | Where-Object { $_.NotBefore.ToUniversalTime() -le $now -and $_.NotAfter.ToUniversalTime() -ge $now }).Count",
  "      truncated = ($signers.Count -gt 20)",
  "      certificates = $metadata",
  "    }",
  "  } catch {",
  "    [pscustomobject]@{",
  "      path = $storePath",
  "      accessible = $false",
  "      certificateCount = 0",
  "      currentlyValidCount = 0",
  "      truncated = $false",
  "      certificates = @()",
  "    }",
  "  }",
  "}",
  "[pscustomobject]@{",
  "  schema = 'TIGERIQ_AUTHENTICODE_SIGNER_INVENTORY_V1'",
  "  executionIdentity = [Security.Principal.WindowsIdentity]::GetCurrent().Name",
  "  stores = @($storeResults)",
  "} | ConvertTo-Json -Depth 6 -Compress",
].join('\n');

export function authenticodeSignerInventorySpec() {
  return Object.freeze({
    exe: 'powershell.exe',
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-Command', AUTHENTICODE_INVENTORY_SCRIPT],
    cwd: DEFAULT_ROOT,
    timeoutSec: 20,
    shell: false,
    userInputAccepted: false,
    readsPrivateKeyMaterial: false,
  });
}

function exactObjectKeys(value, expected) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function canonicalAuthenticodeUtcTimestamp(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,7}))?Z$/.exec(value);
  if (!match || match[1].startsWith('0000-')) return null;
  const fraction = (match[2] || '').padEnd(7, '0');
  const date = new Date(match[1] + '.' + fraction.slice(0, 3) + 'Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== match[1]) return null;
  return match[1] + '.' + fraction + 'Z';
}

export function evaluateAuthenticodeSignerInventory({ exitCode, timedOut = false, stdout = '' } = {}) {
  if (timedOut) throw new Error('AUTHENTICODE_INVENTORY_TIMEOUT');
  if (exitCode !== 0) throw new Error('AUTHENTICODE_INVENTORY_FAILED');
  let payload;
  try { payload = JSON.parse(String(stdout || '').trim()); }
  catch { throw new Error('AUTHENTICODE_INVENTORY_INVALID_JSON'); }
  if (!exactObjectKeys(payload, ['schema', 'executionIdentity', 'stores'])
    || payload.schema !== AUTHENTICODE_INVENTORY_SCHEMA
    || typeof payload.executionIdentity !== 'string'
    || !payload.executionIdentity.trim() || payload.executionIdentity.length > 256
    || !Array.isArray(payload.stores) || payload.stores.length !== 2) {
    throw new Error('AUTHENTICODE_INVENTORY_SCHEMA_INVALID');
  }
  const expectedPaths = ['Cert:\\CurrentUser\\My', 'Cert:\\LocalMachine\\My'];
  const stores = payload.stores.map((store, index) => {
    if (!exactObjectKeys(store, ['path', 'accessible', 'certificateCount', 'currentlyValidCount', 'truncated', 'certificates'])
      || store.path !== expectedPaths[index]
      || typeof store.accessible !== 'boolean'
      || !Number.isSafeInteger(store.certificateCount) || store.certificateCount < 0
      || !Number.isSafeInteger(store.currentlyValidCount) || store.currentlyValidCount < 0
      || store.currentlyValidCount > store.certificateCount
      || typeof store.truncated !== 'boolean'
      || !Array.isArray(store.certificates) || store.certificates.length > 20
      || (!store.truncated && store.certificates.length !== store.certificateCount)
      || (store.truncated && (store.certificateCount <= 20 || store.certificates.length !== 20))
      || (!store.accessible && (store.certificateCount !== 0 || store.currentlyValidCount !== 0 || store.certificates.length !== 0 || store.truncated))) {
      throw new Error('AUTHENTICODE_INVENTORY_STORE_INVALID');
    }
    const certificates = store.certificates.map((certificate) => {
      const notBefore = canonicalAuthenticodeUtcTimestamp(certificate?.notBefore);
      const notAfter = canonicalAuthenticodeUtcTimestamp(certificate?.notAfter);
      if (!exactObjectKeys(certificate, ['thumbprint', 'subject', 'issuer', 'notBefore', 'notAfter', 'currentlyValid', 'hasPrivateKey'])
        || typeof certificate.thumbprint !== 'string' || !/^[A-Fa-f0-9]{40}$/.test(certificate.thumbprint)
        || typeof certificate.subject !== 'string' || certificate.subject.length > 512
        || typeof certificate.issuer !== 'string' || certificate.issuer.length > 512
        || notBefore === null || notAfter === null || notAfter < notBefore
        || typeof certificate.currentlyValid !== 'boolean'
        || typeof certificate.hasPrivateKey !== 'boolean') {
        throw new Error('AUTHENTICODE_INVENTORY_CERTIFICATE_INVALID');
      }
      return {
        thumbprint: certificate.thumbprint.toUpperCase(),
        subject: certificate.subject,
        issuer: certificate.issuer,
        notBefore: certificate.notBefore,
        notAfter: certificate.notAfter,
        currentlyValid: certificate.currentlyValid,
        hasPrivateKey: certificate.hasPrivateKey,
      };
    });
    const visibleValidCount = certificates.filter(c => c.currentlyValid).length;
    const hiddenCount = store.certificateCount - certificates.length;
    if (store.currentlyValidCount < visibleValidCount || store.currentlyValidCount > visibleValidCount + hiddenCount) {
      throw new Error('AUTHENTICODE_INVENTORY_STORE_INVALID');
    }
    return {
      path: store.path,
      accessible: store.accessible,
      certificateCount: store.certificateCount,
      currentlyValidCount: store.currentlyValidCount,
      truncated: store.truncated,
      certificates,
    };
  });
  const complete = stores.every(store => store.accessible && !store.truncated);
  return {
    schema: AUTHENTICODE_INVENTORY_SCHEMA,
    status: complete ? 'COMPLETE' : 'PARTIAL',
    complete,
    executionIdentity: payload.executionIdentity.trim(),
    ekuOid: AUTHENTICODE_CODE_SIGNING_EKU,
    trustAssessment: 'NOT_PERFORMED',
    stores,
  };
}

export async function readAuthenticodeSignerInventory({
  platform = process.platform,
  spawnImpl = spawnBounded,
} = {}) {
  if (platform !== 'win32') throw new Error('AUTHENTICODE_INVENTORY_WINDOWS_REQUIRED');
  const spec = authenticodeSignerInventorySpec();
  const result = await spawnImpl(spec.exe, spec.args, {
    cwd: spec.cwd,
    timeoutSec: spec.timeoutSec,
  });
  return evaluateAuthenticodeSignerInventory(result);
}

const CLI_ANYTHING_WRITER_ROOT = 'D:\\TigerIQ\\State\\cli-anything-writer';
const CLI_ANYTHING_WRITER_UPSTREAM_BLOB = '59a50348b33c878dec576f4e8d6b7591d0a420d5';
const CLI_ANYTHING_WRITER_GIT_BLOB_SHA = 'b6d0fa5a7265c15b0ec8fc0c15ec1b871c0abdb3';

export function validateCliAnythingWriterRequest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== 'id,paragraphs,title') {
    throw new Error('CLI_ANYTHING_WRITER_INVALID_REQUEST');
  }
  const id = value.id;
  const title = value.title;
  const paragraphs = value.paragraphs;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)
    || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) {
    throw new Error('CLI_ANYTHING_WRITER_INVALID_ID');
  }
  const validText = (text, max) => typeof text === 'string' && text.trim().length > 0
    && text.length <= max
    && [...text].every(character => {
      const cp = character.codePointAt(0);
      return cp === 9 || cp === 10 || cp === 13
        || (cp >= 32 && cp <= 0xD7FF)
        || (cp >= 0xE000 && cp <= 0xFFFD)
        || (cp >= 0x10000 && cp <= 0x10FFFF);
    });
  if (!validText(title, 200)) throw new Error('CLI_ANYTHING_WRITER_INVALID_TITLE');
  if (!Array.isArray(paragraphs) || paragraphs.length < 1 || paragraphs.length > 30
    || paragraphs.some(p => !validText(p, 2000))) {
    throw new Error('CLI_ANYTHING_WRITER_INVALID_PARAGRAPHS');
  }
  const encoded = Buffer.from(JSON.stringify(value), 'utf8');
  if (encoded.length > 65536) throw new Error('CLI_ANYTHING_WRITER_INPUT_TOO_LARGE');
  return { id, title, paragraphs: [...paragraphs] };
}

export function cliAnythingWriterSpec(request, {
  runtimeRoot = 'D:\\TigerIQ\\Runtime\\CoreSource',
  outputRoot = CLI_ANYTHING_WRITER_ROOT,
  pythonLauncher = 'py.exe',
} = {}) {
  const normalized = validateCliAnythingWriterRequest(request);
  const scriptPath = win.join(runtimeRoot, 'apps', 'openclaw-tigeriq-runtime', 'cli-anything-writer.py');
  const outputPath = win.join(outputRoot, normalized.id + '.odt');
  return Object.freeze({
    exe: pythonLauncher,
    args: ['-3.12', scriptPath],
    cwd: runtimeRoot,
    scriptPath,
    outputRoot,
    outputPath,
    scriptGitBlobSha: CLI_ANYTHING_WRITER_GIT_BLOB_SHA,
    request: normalized,
    shell: false,
    callerOutputPath: false,
  });
}

async function runCliAnythingWriter(request, { spawnImpl = spawn, timeoutSec = 30 } = {}) {
  if (process.platform !== 'win32') throw new Error('CLI_ANYTHING_WRITER_WINDOWS_PC01_REQUIRED');
  const spec = cliAnythingWriterSpec(request);
  const scriptPath = await realPathInsideRoots(spec.scriptPath);
  const runtimeRoot = await realPathInsideRoots(spec.cwd);
  const outputRoot = await realPathInsideRoots(spec.outputRoot);
  if (normalizeWinPath(scriptPath).toLowerCase() !== normalizeWinPath(spec.scriptPath).toLowerCase()
    || normalizeWinPath(runtimeRoot).toLowerCase() !== normalizeWinPath(spec.cwd).toLowerCase()
    || normalizeWinPath(outputRoot).toLowerCase() !== normalizeWinPath(spec.outputRoot).toLowerCase()) {
    throw new Error('CLI_ANYTHING_WRITER_PATH_REDIRECTED');
  }
  const [scriptStat, rootStat, scriptReal, runtimeReal, outputRootReal] = await Promise.all([
    fs.lstat(scriptPath), fs.lstat(outputRoot),
    fs.realpath(scriptPath), fs.realpath(runtimeRoot), fs.realpath(outputRoot),
  ]);
  const scriptBytes = await fs.readFile(scriptPath);
  const normalizedScript = Buffer.from(scriptBytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  const scriptGitBlobSha = createHash('sha1')
    .update(Buffer.from('blob ' + normalizedScript.length + '\0', 'utf8'))
    .update(normalizedScript)
    .digest('hex');
  if (normalizeWinPath(scriptReal).toLowerCase() !== normalizeWinPath(spec.scriptPath).toLowerCase()
    || normalizeWinPath(runtimeReal).toLowerCase() !== normalizeWinPath(spec.cwd).toLowerCase()
    || normalizeWinPath(outputRootReal).toLowerCase() !== normalizeWinPath(spec.outputRoot).toLowerCase()
    || !scriptStat.isFile() || scriptStat.isSymbolicLink()
    || !rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('CLI_ANYTHING_WRITER_RUNTIME_LAYOUT_INVALID');
  }
  if (scriptGitBlobSha !== CLI_ANYTHING_WRITER_GIT_BLOB_SHA) {
    throw new Error('CLI_ANYTHING_WRITER_SOURCE_BLOB_MISMATCH');
  }
  const timeout = Math.max(1, Math.min(60, Number(timeoutSec) || 30));
  const result = await new Promise((resolve, reject) => {
    const child = spawnImpl(spec.exe, spec.args, {
      cwd: runtimeRoot,
      windowsHide: true,
      env: safeChildEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    child.stdout.on('data', chunk => {
      stdout += chunk.toString();
      if (stdout.length > 65536) stdout = stdout.slice(0, 65536);
    });
    child.stderr.on('data', chunk => {
      stderr += chunk.toString();
      if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout * 1000);
    child.once('error', error => finish(reject, error));
    child.once('close', code => finish(resolve, {
      exitCode: typeof code === 'number' ? code : -1,
      timedOut, stdout, stderr,
    }));
    child.stdin.on('error', error => {
      if (error?.code !== 'EPIPE') finish(reject, error);
    });
    child.stdin.end(JSON.stringify(spec.request), 'utf8');
  });
  if (result.timedOut) throw new Error('CLI_ANYTHING_WRITER_TIMEOUT');
  const scriptBytesAfter = await fs.readFile(scriptPath);
  const normalizedScriptAfter = Buffer.from(scriptBytesAfter.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  const scriptGitBlobShaAfter = createHash('sha1')
    .update(Buffer.from('blob ' + normalizedScriptAfter.length + '\0', 'utf8'))
    .update(normalizedScriptAfter)
    .digest('hex');
  if (scriptGitBlobShaAfter !== scriptGitBlobSha) {
    throw new Error('CLI_ANYTHING_WRITER_SOURCE_CHANGED_DURING_EXECUTION');
  }
  let receipt;
  try { receipt = JSON.parse(result.stdout); }
  catch { throw new Error('CLI_ANYTHING_WRITER_INVALID_PROCESS_RECEIPT'); }
  if (result.exitCode !== 0 || receipt?.ok !== true) {
    const code = typeof receipt?.error === 'string' && /^[A-Z0-9_]{1,80}$/.test(receipt.error)
      ? receipt.error : 'PROCESS_FAILED';
    throw new Error('CLI_ANYTHING_WRITER_' + code);
  }
  if (receipt.format !== 'odt' || receipt.path !== spec.outputPath
    || !Number.isInteger(receipt.bytes) || receipt.bytes < 1
    || !/^[0-9a-f]{64}$/.test(String(receipt.sha256 || ''))
    || receipt.verification !== 'zip_xml_content_readback'
    || receipt.upstream_blob !== CLI_ANYTHING_WRITER_UPSTREAM_BLOB) {
    throw new Error('CLI_ANYTHING_WRITER_RECEIPT_CONTRACT_INVALID');
  }
  const outputPath = await realPathInsideRoots(spec.outputPath);
  const outputReal = await fs.realpath(outputPath);
  if (normalizeWinPath(outputReal).toLowerCase() !== normalizeWinPath(spec.outputPath).toLowerCase()) {
    throw new Error('CLI_ANYTHING_WRITER_OUTPUT_PATH_REDIRECTED');
  }
  const outputStat = await fs.lstat(outputPath);
  if (!outputStat.isFile() || outputStat.isSymbolicLink() || outputStat.size !== receipt.bytes) {
    throw new Error('CLI_ANYTHING_WRITER_OUTPUT_STAT_MISMATCH');
  }
  const bytes = await fs.readFile(outputPath);
  const readbackSha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== receipt.bytes || readbackSha256 !== receipt.sha256) {
    throw new Error('CLI_ANYTHING_WRITER_OUTPUT_HASH_MISMATCH');
  }
  return {
    ...receipt,
    readbackBytes: bytes.length,
    readbackSha256,
    readbackVerified: true,
    sourceGitBlobSha: scriptGitBlobSha,
    execution: 'PYTHON_3_12_FIXED_PATH_NO_SHELL',
  };
}

export function assertTigerIQTaskName(value) {
  const taskName = String(value || '').trim();
  if (!/^TigerIQ [A-Za-z0-9 ._()#-]{1,100}$/.test(taskName)) throw new Error('TIGERIQ_PC_TASK_NOT_ALLOWED');
  return taskName;
}

function successfulTaskProcessResult(result) {
  return Boolean(
    result
    && typeof result === 'object'
    && result.timedOut === false
    && typeof result.exitCode === 'number'
    && Number.isInteger(result.exitCode)
    && result.exitCode === 0
  );
}

function trustedTaskVerification(action, taskName, verification) {
  if (!verification || typeof verification !== 'object' || Array.isArray(verification)) return false;
  if (verification.taskName !== taskName) return false;
  const state = String(verification.state || '').trim().toLowerCase();
  if (!state) return false;
  if (action === 'task_stop') return state !== 'running';
  if (state === 'running') return true;
  const lastRun = String(verification.lastRun ?? '').trim();
  const previousLastRun = String(verification.previousLastRun ?? '').trim();
  return state === 'ready'
    && String(verification.lastResult ?? '').trim() === '0'
    && Boolean(lastRun)
    && Boolean(previousLastRun)
    && lastRun !== previousLastRun;
}

export function taskActionSuccessStatus(action) {
  const kind = String(action || '').toLowerCase();
  if (!['task_start', 'task_stop', 'task_restart'].includes(kind)) throw new Error('TIGERIQ_PC_TASK_STATUS_ACTION_NOT_ALLOWED');
  return `TASK_${kind.slice('task_'.length).toUpperCase()}_VERIFIED`;
}

export function trustedTigerIQTaskActionData(action, data) {
  const kind = String(action || '').toLowerCase();
  if (!['task_start', 'task_stop', 'task_restart'].includes(kind) || !data || typeof data !== 'object' || Array.isArray(data)) return false;
  let taskName;
  try { taskName = assertTigerIQTaskName(data.taskName); } catch { return false; }
  const subprocessOk = kind === 'task_restart'
    ? successfulTaskProcessResult(data.stopped) && successfulTaskProcessResult(data.started)
    : successfulTaskProcessResult(data);
  if (!subprocessOk || !trustedTaskVerification(kind, taskName, data.verification)) return false;
  if (kind === 'task_restart' && taskName === CORE_TASK_NAME) {
    const coreProcess = data.coreProcess;
    if (!coreProcess || typeof coreProcess !== 'object' || Array.isArray(coreProcess)) return false;
    return coreRestartReplacementAccepted(coreProcess);
  }
  return true;
}

function assertTaskProcessSuccess(result, phase) {
  if (result?.timedOut === true) throw new Error(`TIGERIQ_PC_TASK_${phase}_TIMEOUT`);
  if (!result || Number(result.exitCode) !== 0) throw new Error(`TIGERIQ_PC_TASK_${phase}_FAILED`);
  return result;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const input = String(text || '');

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field.replace(/\r$/, ''));
      if (row.some((value) => String(value).length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/, ''));
    if (row.some((value) => String(value).length > 0)) rows.push(row);
  }
  if (quoted) throw new Error('TIGERIQ_PC_TASK_LIST_CSV_INVALID');
  return rows;
}

function nullableCell(row, index) {
  const value = String(row[index] ?? '').trim();
  return value || null;
}

export function parseTaskListCsv(text) {
  const tasks = [];
  for (const row of parseCsvRows(text)) {
    if (row.length < 9) continue;
    const rawName = String(row[1] ?? '').trim();
    const taskName = rawName.replace(/^\\+/, '');
    if (!taskName.startsWith('TigerIQ ')) continue;

    assertTigerIQTaskName(taskName);
    const triggerParts = row
      .slice(17)
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);

    tasks.push({
      taskName,
      state: nullableCell(row, 3),
      lastRun: nullableCell(row, 5),
      lastResult: nullableCell(row, 6),
      action: nullableCell(row, 8),
      trigger: triggerParts.length > 0 ? triggerParts.join(' | ') : null,
    });
  }
  return tasks;
}

export function parseCompactTaskListCsv(text) {
  const tasks = [];
  for (const row of parseCsvRows(text)) {
    const rawName = String(row[0] ?? '').trim();
    const taskName = rawName.replace(/^\\+/, '');
    if (!taskName.startsWith('TigerIQ ')) continue;
    tasks.push({ taskName: assertTigerIQTaskName(taskName) });
  }
  return tasks;
}

async function listTigerIQTasks() {
  const result = await spawnBounded(
    'schtasks.exe',
    ['/Query', '/FO', 'CSV', '/NH'],
    { timeoutSec: 30 },
  );
  if (result.timedOut) throw new Error('TIGERIQ_PC_TASK_LIST_TIMEOUT');
  if (result.exitCode !== 0) throw new Error('TIGERIQ_PC_TASK_LIST_FAILED');
  if (result.stdout.includes('[TRUNCATED]')) throw new Error('TIGERIQ_PC_TASK_LIST_TRUNCATED');
  const tasks = parseCompactTaskListCsv(result.stdout);
  return {
    readOnly: true,
    scope: 'TigerIQ',
    count: tasks.length,
    taskNames: tasks.map((task) => task.taskName),
    releaseTaskNames: tasks.map((task) => task.taskName).filter((name) => /(?:android|worker|release|sign|apk|build|stable|elevated)/i.test(name)),
    tasks,
  };
}

async function queryTigerIQTaskVerification(taskName) {
  const name = assertTigerIQTaskName(taskName);
  const result = await spawnBounded('schtasks.exe', ['/Query', '/TN', name, '/FO', 'CSV', '/V', '/NH'], { timeoutSec: 15 });
  assertTaskProcessSuccess(result, 'VERIFY');
  if (result.stdout.includes('[TRUNCATED]')) throw new Error('TIGERIQ_PC_TASK_VERIFY_TRUNCATED');
  const task = parseTaskListCsv(result.stdout).find((item) => item.taskName === name);
  if (!task) throw new Error('TIGERIQ_PC_TASK_VERIFY_MISSING');
  return {
    taskName: name,
    state: task.state,
    lastRun: task.lastRun,
    lastResult: task.lastResult,
  };
}

export function coreRestartReplacementAccepted({ previousPid = null, newPid = null, oldPidAlive = false, healthOk = false } = {}) {
  const previous = Number(previousPid);
  const current = Number(newPid);
  const hasPrevious = Number.isInteger(previous) && previous > 0;
  if (!Number.isInteger(current) || current <= 0 || healthOk !== true || oldPidAlive === true) return false;
  if (hasPrevious && previous === current) return false;
  return true;
}

async function coreHealthSnapshot() {
  try {
    const health = await boundedLocalJson('http://127.0.0.1:8795/health');
    const pid = Number(health?.pid);
    return { ok: health?.ok === true, pid: Number.isInteger(pid) && pid > 0 ? pid : null };
  } catch {
    return { ok: false, pid: null };
  }
}

async function isWindowsProcessAlive(pid) {
  const numericPid = Number(pid);
  if (!Number.isInteger(numericPid) || numericPid <= 0) return false;
  const result = await spawnBounded(
    'tasklist.exe',
    ['/FI', `PID eq ${numericPid}`, '/FO', 'CSV', '/NH'],
    { timeoutSec: 15 },
  );
  assertTaskProcessSuccess(result, 'CORE_PROCESS_VERIFY');
  const text = String(result.stdout || '').trim();
  if (!text || /^INFO:/i.test(text)) return false;
  return text.split(/\r?\n/).some((line) => {
    const fields = parseCsvRows(line);
    const row = fields[0] || [];
    const rowPid = Number(String(row[1] || '').replace(/[^0-9]/g, ''));
    return rowPid === numericPid;
  });
}

async function sleepMs(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function restartTigerIQCoreTask(name, before) {
  const previousHealth = await coreHealthSnapshot();
  const previousPid = previousHealth.pid;

  const stopped = await spawnBounded('schtasks.exe', ['/End', '/TN', name], { timeoutSec: 15 });
  assertTaskProcessSuccess(stopped, 'RESTART_STOP');

  if (previousPid && await isWindowsProcessAlive(previousPid)) {
    const killed = await spawnBounded('taskkill.exe', ['/PID', String(previousPid), '/F'], { timeoutSec: 15 });
    assertTaskProcessSuccess(killed, 'CORE_PROCESS_TERMINATE');
  }

  const stopDeadline = Date.now() + 10000;
  while (previousPid && Date.now() < stopDeadline && await isWindowsProcessAlive(previousPid)) {
    await sleepMs(250);
  }
  if (previousPid && await isWindowsProcessAlive(previousPid)) {
    throw new Error('TIGERIQ_PC_CORE_OLD_PID_STILL_ALIVE');
  }

  const started = await spawnBounded('schtasks.exe', ['/Run', '/TN', name], { timeoutSec: 15 });
  assertTaskProcessSuccess(started, 'RESTART_START');

  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const health = await coreHealthSnapshot();
    const oldPidAlive = previousPid ? await isWindowsProcessAlive(previousPid) : false;
    const coreProcess = {
      previousPid,
      newPid: health.pid,
      oldPidAlive,
      oldPidGone: !oldPidAlive,
      healthOk: health.ok,
      replaced: coreRestartReplacementAccepted({ previousPid, newPid: health.pid, oldPidAlive, healthOk: health.ok }),
    };
    if (coreProcess.replaced) {
      const verification = { ...(await queryTigerIQTaskVerification(name)), previousLastRun: before.lastRun };
      return { taskName: name, stopped, started, verification, coreProcess };
    }
    await sleepMs(1000);
  }
  throw new Error('TIGERIQ_PC_CORE_RESTART_REPLACEMENT_NOT_VERIFIED');
}

async function runTaskAction(action, taskName) {
  const name = assertTigerIQTaskName(taskName);
  if (action === 'task_status') {
    return { taskName: name, ...(await spawnBounded('schtasks.exe', ['/Query', '/TN', name, '/FO', 'LIST', '/V'], { timeoutSec: 15 })) };
  }
  if (action === 'task_start') {
    const before = await queryTigerIQTaskVerification(name);
    const result = await spawnBounded('schtasks.exe', ['/Run', '/TN', name], { timeoutSec: 15 });
    assertTaskProcessSuccess(result, 'START');
    const verification = { ...(await queryTigerIQTaskVerification(name)), previousLastRun: before.lastRun };
    return { status: taskActionSuccessStatus(action), taskName: name, ...result, verification };
  }
  if (action === 'task_stop') {
    const result = await spawnBounded('schtasks.exe', ['/End', '/TN', name], { timeoutSec: 15 });
    assertTaskProcessSuccess(result, 'STOP');
    return { status: taskActionSuccessStatus(action), taskName: name, ...result, verification: await queryTigerIQTaskVerification(name) };
  }
  if (action === 'task_restart') {
    const before = await queryTigerIQTaskVerification(name);
    if (name === CORE_TASK_NAME) return { status: taskActionSuccessStatus(action), ...(await restartTigerIQCoreTask(name, before)) };
    const stopped = await spawnBounded('schtasks.exe', ['/End', '/TN', name], { timeoutSec: 15 });
    assertTaskProcessSuccess(stopped, 'RESTART_STOP');
    const started = await spawnBounded('schtasks.exe', ['/Run', '/TN', name], { timeoutSec: 15 });
    assertTaskProcessSuccess(started, 'RESTART_START');
    const verification = { ...(await queryTigerIQTaskVerification(name)), previousLastRun: before.lastRun };
    return { status: taskActionSuccessStatus(action), taskName: name, stopped, started, verification };
  }
  throw new Error('TIGERIQ_PC_TASK_ACTION_NOT_ALLOWED');
}

export async function readOllamaStatus({ fetchImpl = fetch } = {}) {
  const baseUrl = 'http://127.0.0.1:11434';
  const getJson = async (pathname) => {
    const res = await fetchImpl(baseUrl + pathname, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
    });
    if (!res?.ok) throw new Error(`TIGERIQ_OLLAMA_STATUS_HTTP_${Number(res?.status || 0)}:${pathname}`);
    return await res.json();
  };
  const [version, tags, running] = await Promise.all([
    getJson('/api/version'),
    getJson('/api/tags'),
    getJson('/api/ps'),
  ]);
  const installedModels = (Array.isArray(tags?.models) ? tags.models : []).slice(0, 64).map((model) => ({
    name: String(model?.name || model?.model || ''),
    digest: String(model?.digest || ''),
    size: Number(model?.size || 0),
    parameterSize: String(model?.details?.parameter_size || ''),
    quantizationLevel: String(model?.details?.quantization_level || ''),
  }));
  const runningModels = (Array.isArray(running?.models) ? running.models : []).slice(0, 64).map((model) => ({
    name: String(model?.name || model?.model || ''),
    digest: String(model?.digest || ''),
    size: Number(model?.size || 0),
    sizeVram: Number(model?.size_vram || 0),
    contextLength: Number(model?.context_length || 0),
    expiresAt: String(model?.expires_at || ''),
  }));
  return {
    status: 'OLLAMA_STATUS_READ',
    endpoint: baseUrl,
    version: String(version?.version || ''),
    installedModels,
    runningModels,
  };
}

async function tcpProbe(host, port, timeoutMs = 2500) {
  const safeHost = String(host || '127.0.0.1').toLowerCase();
  const safePort = Number(port);
  if (!ALLOWED_TCP_HOSTS.has(safeHost) || !ALLOWED_TCP_PORTS.has(safePort)) {
    throw new Error('TIGERIQ_PC_TCP_TARGET_NOT_ALLOWED');
  }
  return await new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok, reason) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ host: safeHost, port: safePort, reachable: ok, reason });
    };
    socket.setTimeout(Math.max(250, Math.min(5000, Number(timeoutMs) || 2500)));
    socket.once('connect', () => finish(true, 'connected'));
    socket.once('timeout', () => finish(false, 'timeout'));
    socket.once('error', (error) => finish(false, error.code || 'error'));
    socket.connect(safePort, safeHost);
  });
}

async function readTextFile(filePath) {
  const safePath = await realPathInsideRoots(filePath);
  const stat = await fs.stat(safePath);
  if (!stat.isFile()) throw new Error('TIGERIQ_PC_NOT_A_FILE');
  if (stat.size > MAX_READ_BYTES) throw new Error('TIGERIQ_PC_FILE_TOO_LARGE');
  return { path: safePath, size: stat.size, content: await fs.readFile(safePath, 'utf8') };
}

async function writeTextFile(filePath, content) {
  const safePath = await realPathInsideRoots(filePath, { forWrite: true });
  const text = String(content ?? '');
  if (Buffer.byteLength(text, 'utf8') > MAX_WRITE_BYTES) throw new Error('TIGERIQ_PC_WRITE_TOO_LARGE');
  await fs.mkdir(win.dirname(safePath), { recursive: true });
  await fs.writeFile(safePath, text, 'utf8');
  const stat = await fs.stat(safePath);
  return { path: safePath, size: stat.size };
}

async function listPath(dirPath) {
  const safePath = await realPathInsideRoots(dirPath || DEFAULT_ROOT);
  const entries = await fs.readdir(safePath, { withFileTypes: true });
  return {
    path: safePath,
    entries: entries.slice(0, 250).map((entry) => ({
      name: entry.name,
      type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other',
    })),
    truncated: entries.length > 250,
  };
}

async function statPath(targetPath) {
  const safePath = await realPathInsideRoots(targetPath);
  const stat = await fs.stat(safePath);
  return {
    path: safePath,
    type: stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other',
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
  };
}


export function androidReleaseBuildFailureClass(result = {}) {
  const text = `${String(result?.stderr || '')}\n${String(result?.stdout || '')}`.toUpperCase();
  const allowed = [
    'STABLE_SIGNING_DIR_REQUIRED',
    'STABLE_SIGNING_ALIAS_REQUIRED',
    'STABLE_SIGNING_NOT_PROVISIONED',
    'CANONICAL_SIGNING_IDENTITY_MISMATCH',
    'UNSIGNED_APK_SHA256_MISMATCH',
    'CANONICAL_SIGNING_IDENTITY_RECOVERY_REQUIRED',
    'OUTPUT_APK_MUST_DIFFER_FROM_UNSIGNED_APK',
    'DPAPI_PASSWORD_DECRYPT_FAILED',
    'V020_USER_CONTEXT_UNAVAILABLE',
    'V020_USER_CONTEXT_RUNNER_MISSING',
    'V020_USER_CONTEXT_TASK_COLLISION',
    'V020_USER_CONTEXT_TASK_REGISTER_FAILED',
    'V020_USER_CONTEXT_TASK_USER_MISMATCH',
    'V020_USER_CONTEXT_TASK_LOGON_MISMATCH',
    'V020_USER_CONTEXT_TASK_RUNLEVEL_MISMATCH',
    'V020_USER_CONTEXT_TASK_START_FAILED',
    'V020_USER_CONTEXT_TASK_TIMEOUT',
    'V020_USER_CONTEXT_RECEIPT_MISSING',
    'V020_USER_CONTEXT_RECEIPT_INVALID',
    'V020_USER_CONTEXT_IDENTITY_MISMATCH',
    'V020_USER_CONTEXT_TASK_CLEANUP_FAILED',
    'V020_USER_CONTEXT_SIGN_FAILED',
    'V020_USER_CONTEXT_ARTIFACT_READ_DENIED',
    'V020_USER_CONTEXT_SIGNING_BUNDLE_READ_DENIED',
    'V020_USER_CONTEXT_RELEASE_WRITE_DENIED',
    'V020_USER_CONTEXT_WRAPPER_UNCLASSIFIED',
    'KEYTOOL_MISSING',
    'KEYSTORE_VERIFY_FAILED',
    'KEYSTORE_CERTIFICATE_FINGERPRINT_NOT_FOUND',
    'KEYSTORE_SIGNING_IDENTITY_MISMATCH',
    'GRADLE_WRAPPER_MISSING',
    'GRADLE_COMMAND_MISSING',
    'ANDROID_RELEASE_BUILD_FAILED',
    'UNSIGNED_APK_NOT_FOUND',
    'DPAPI_SIGNER_HELPER_MISSING',
    'DPAPI_SIGNER_RECEIPT_MISSING',
    'DPAPI_SIGNER_RECEIPT_INVALID',
    'DPAPI_SIGNER_STATUS_INVALID',
    'SIGNING_SECRET_SAFETY_VIOLATION',
    'SIGNED_APK_SHA256_MISMATCH',
    'ANDROID_APKSIGNER_DISCOVERY_NO_SDK_ROOT',
    'ANDROID_APKSIGNER_DISCOVERY_NO_BUILD_TOOLS_DIR',
    'ANDROID_APKSIGNER_DISCOVERY_BINARY_MISSING',
    'ANDROID_ZIPALIGN_DISCOVERY_NO_SDK_ROOT',
    'ANDROID_ZIPALIGN_DISCOVERY_NO_BUILD_TOOLS_DIR',
    'ANDROID_ZIPALIGN_DISCOVERY_BINARY_MISSING',
    'APKSIGNER_JAR_SHA256_REQUIRED',
    'APKSIGNER_JAR_SHA256_MISMATCH',
    'JAVA_RUNTIME_REQUIRED',
    'ANDROID_BUILD_TOOL_REQUIRED',
    'ANDROID_BUILD_TOOL_FAILED',
    'APKSIGNER_FAILED',
    'SIGNED_APK_NOT_FOUND',
    'APKSIGNER_MISSING',
    'APK_SIGNATURE_VERIFY_FAILED',
    'APK_CERTIFICATE_FINGERPRINT_NOT_FOUND',
    'APK_SIGNING_IDENTITY_MISMATCH',
    'APK_V2_SIGNATURE_REQUIRED',
    'APK_V3_SIGNATURE_REQUIRED',
    'WORKER_VERSION_NOT_FOUND',
    'CURRENT_CI_USER_CONTEXT_UNAVAILABLE',
    'CURRENT_CI_USER_CONTEXT_RUNNER_MISSING',
    'CURRENT_CI_USER_CONTEXT_TASK_COLLISION',
    'CURRENT_CI_USER_CONTEXT_TASK_REGISTER_FAILED',
    'CURRENT_CI_USER_CONTEXT_TASK_USER_MISMATCH',
    'CURRENT_CI_USER_CONTEXT_TASK_LOGON_MISMATCH',
    'CURRENT_CI_USER_CONTEXT_TASK_RUNLEVEL_MISMATCH',
    'CURRENT_CI_USER_CONTEXT_TASK_START_FAILED',
    'CURRENT_CI_USER_CONTEXT_TASK_TIMEOUT',
    'CURRENT_CI_USER_CONTEXT_RECEIPT_INVALID',
    'CURRENT_CI_USER_CONTEXT_IDENTITY_MISMATCH',
    'CURRENT_CI_USER_CONTEXT_TASK_CLEANUP_FAILED',
    'CURRENT_CI_USER_CONTEXT_SIGN_FAILED',
    'CURRENT_CI_SIGN_INPUT_MISSING',
    'CURRENT_CI_METADATA_INVALID',
    'CURRENT_CI_VERSION_MISMATCH',
    'CURRENT_CI_UNSIGNED_SHA256_MISMATCH',
    'CURRENT_CI_APKSIGNER_JAR_SHA256_MISMATCH',
    'CURRENT_CI_ANDROID_SOURCE_DRIFT',
    'CURRENT_CI_SOURCE_ANCESTRY_MISMATCH',
    'CURRENT_CI_SIGNER_IDENTITY_MISMATCH',
    'CURRENT_CI_SIGNATURE_SCHEME_INVALID',
    'CURRENT_CI_PASSWORD_TRANSPORT_INVALID',
    'CURRENT_CI_SECRET_SAFETY_VIOLATION',
    'CURRENT_CI_SIGNER_MODE_INVALID',
    'CURRENT_CI_SIGNED_SHA256_MISMATCH',
  ];
  return allowed.find((code) => text.includes(code)) || 'UNCLASSIFIED';
}

async function buildAndroidWorkerStableRelease() {
  const repoRoot = 'D:\\TigerIQ\\Runtime\\CoreSource';
  const script = 'D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\build-android-worker-release.ps1';
  const secretsDir = 'D:\\TigerIQ\\Secrets\\AndroidSigning';
  const releaseRoot = 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed';
  const runtimeStatePath = 'D:\\TigerIQ\\State\\core-runtime-updater.json';
  await realPathInsideRoots(script);
  const runtimeState = JSON.parse(await fs.readFile(await realPathInsideRoots(runtimeStatePath), 'utf8'));
  const installedSha = String(runtimeState?.installedSha || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(installedSha)) throw new Error('TIGERIQ_ANDROID_RELEASE_INSTALLED_SHA_MISSING');
  const result = await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-RepoRoot',repoRoot,'-SecretsDir',secretsDir,'-ReleaseRoot',releaseRoot],
    { cwd: repoRoot, timeoutSec: 120, extraEnvKeys: ['USERPROFILE','GRADLE_HOME'] },
  );
  if (result.timedOut) throw new Error('TIGERIQ_ANDROID_RELEASE_BUILD_TIMEOUT');
  if (Number(result.exitCode) !== 0) {
    throw new Error(`TIGERIQ_ANDROID_RELEASE_BUILD_FAILED:${androidReleaseBuildFailureClass(result)}`);
  }
  const lines = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let receipt = null;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed && parsed.status === 'ANDROID_WORKER_STABLE_RELEASE_READY') { receipt = parsed; break; }
    } catch {}
  }
  if (!receipt) throw new Error('TIGERIQ_ANDROID_RELEASE_RECEIPT_MISSING');
  const expectedSigner = '63E027C013222139982B4F4FF43AFF8734EAC4B249FE85E94A3EADFDE19C8293';
  if (String(receipt.certificateSha256 || '').replaceAll(':','').toUpperCase() !== expectedSigner) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_MISMATCH');
  }
  if (receipt.secretsPrinted !== false) throw new Error('TIGERIQ_ANDROID_RELEASE_SECRET_OUTPUT_UNSAFE');
  const sourceSha = String(receipt.sourceSha || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(sourceSha)) throw new Error('TIGERIQ_ANDROID_RELEASE_SOURCE_SHA_MISSING');
  if (sourceSha !== installedSha) throw new Error('TIGERIQ_ANDROID_RELEASE_SOURCE_SHA_MISMATCH');
  return {
    status: receipt.status,
    version: String(receipt.version || ''),
    apk: String(receipt.apk || ''),
    manifest: String(receipt.manifest || ''),
    apkSha256: String(receipt.apkSha256 || '').toUpperCase(),
    certificateSha256: expectedSigner,
    sourceSha,
    installedSha,
    secretsPrinted: false,
  };
}


const ANDROID_V020_CI_ARTIFACT = Object.freeze({
  repo: 'newsdayads/tigeriq-ai-lab',
  runId: '37119358164',
  artifactName: 'tigeriq-worker-unsigned-release-apk',
  artifactId: '11273046069',
  sourceHead: '8364e79ef5a03d5d95663e511c076f5be4f5003a',
  expectedUnsignedSha256: 'BDC32789297BB5304AE423476D8C4170C9D17C0B9AC2D7C5533DA42FBA82F598',
  expectedApkSignerJarSha256: '00EF9948F843FE395D2440AE3EF41405B8040A6D5D46493BD1902AC0EE6DEAE7',
  expectedVersion: '0.20.0-update-lease-guard',
  expectedSignerSha256: '63E027C013222139982B4F4FF43AFF8734EAC4B249FE85E94A3EADFDE19C8293',
});

async function signAndroidWorkerV020CiArtifact() {
  const spec = ANDROID_V020_CI_ARTIFACT;
  const repoRoot = 'D:\\TigerIQ\\Runtime\\CoreSource';
  const wrapper = 'D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\sign-v020-reviewed-artifact.ps1';
  const downloadDir = 'D:\\TigerIQ\\Releases\\AndroidWorker\\ci-artifact\\v0.20';
  const releaseDir = 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.20.0-update-lease-guard';
  const unsignedApk = win.join(downloadDir, 'tigeriq-worker-unsigned-release.apk');
  const apksignerJar = win.join(downloadDir, 'apksigner.jar');
  const outputApk = win.join(releaseDir, 'TIQ Worker v0.20.apk');
  const manifestPath = win.join(releaseDir, 'release-manifest.json');

  await realPathInsideRoots(wrapper);
  await fs.rm(downloadDir, { recursive: true, force: true });
  await fs.mkdir(downloadDir, { recursive: true });
  await fs.mkdir(releaseDir, { recursive: true });

  const githubToken = String(process.env.TIGERIQ_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (!githubToken) throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  const artifactZip = win.join(downloadDir, 'artifact.zip');
  const artifactUrl = `https://api.github.com/repos/${spec.repo}/actions/artifacts/${spec.artifactId}/zip`;
  let response;
  try {
    response = await fetch(artifactUrl, {
      method: 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${githubToken}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'TigerIQ-Core',
      },
      redirect: 'follow',
    });
  } catch {
    throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_FAILED');
  }
  if (response.status === 401 || response.status === 403) throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  if (!response.ok) throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_FAILED');
  const archive = Buffer.from(await response.arrayBuffer());
  if (!archive.length || archive.length > 250 * 1024 * 1024) throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');
  const zipMagic = archive.subarray(0,4).toString('hex').toLowerCase();
  if (!['504b0304','504b0506','504b0708'].includes(zipMagic)) throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');
  await fs.writeFile(artifactZip, archive);
  const extract = await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',
      '& { param([string]$zip,[string]$dest) Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force }',
      artifactZip,downloadDir],
    { cwd: repoRoot, timeoutSec: 120 },
  );
  if (extract.timedOut) throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_TIMEOUT');
  if (Number(extract.exitCode) !== 0) throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');

  await realPathInsideRoots(unsignedApk);
  await realPathInsideRoots(apksignerJar);
  const actualUnsignedSha256 = createHash('sha256')
    .update(await fs.readFile(unsignedApk))
    .digest('hex')
    .toUpperCase();
  if (actualUnsignedSha256 !== spec.expectedUnsignedSha256) {
    throw new Error('TIGERIQ_ANDROID_CI_ARTIFACT_SHA256_MISMATCH');
  }
  const actualApkSignerJarSha256 = createHash('sha256')
    .update(await fs.readFile(apksignerJar))
    .digest('hex')
    .toUpperCase();
  if (actualApkSignerJarSha256 !== spec.expectedApkSignerJarSha256) {
    throw new Error('TIGERIQ_ANDROID_APKSIGNER_JAR_SHA256_MISMATCH');
  }

  const signed = await executePadV020Signer();
  if (!signed?.broker?.available) throw new Error('TIGERIQ_V020_USER_SESSION_BROKER_UNAVAILABLE');
  const receipt = signed?.result;
  if (!receipt) throw new Error('TIGERIQ_ANDROID_CI_ARTIFACT_SIGN_RECEIPT_MISSING');
  if (String(receipt.version || '') !== spec.expectedVersion) throw new Error('TIGERIQ_ANDROID_RELEASE_VERSION_MISMATCH');
  if (String(receipt.unsignedApkSha256 || '').replaceAll(':','').toUpperCase() !== actualUnsignedSha256) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_UNSIGNED_SHA256_MISMATCH');
  }
  if (String(receipt.certificateSha256 || '').replaceAll(':','').toUpperCase() !== spec.expectedSignerSha256) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_MISMATCH');
  }
  if (String(receipt.sourceSha || '').toLowerCase() !== spec.sourceHead
      || String(receipt.sourceWorkflowRunId || '') !== spec.runId
      || String(receipt.sourceArtifactId || '') !== spec.artifactId) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SOURCE_ARTIFACT_MISMATCH');
  }
  if (receipt.passwordTransport !== 'stdin-only' || receipt.secretsPrinted !== false
      || receipt.apksignerMode !== 'portable-pinned-jar' || receipt.prealignedInput !== true) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_RECEIPT_UNSAFE');
  }
  const signedSha256 = String(receipt.apkSha256 || '').replaceAll(':','').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(signedSha256)) throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNED_SHA256_INVALID');
  await realPathInsideRoots(outputApk);
  await realPathInsideRoots(manifestPath);

  return {
    status: 'ANDROID_WORKER_STABLE_RELEASE_READY',
    version: spec.expectedVersion,
    apk: outputApk,
    manifest: manifestPath,
    apkSha256: signedSha256,
    unsignedApkSha256: actualUnsignedSha256,
    apksignerJarSha256: actualApkSignerJarSha256,
    signerTool: 'portable-pinned-jar',
    inputAlignment: 'ci-verified-prealigned',
    certificateSha256: spec.expectedSignerSha256,
    sourceSha: spec.sourceHead,
    sourceWorkflowRunId: spec.runId,
    sourceArtifactId: spec.artifactId,
    signingIdentity: 'stable-private-pc01-dpapi-stdin',
    passwordTransport: 'stdin-only',
    secretsPrinted: false,
  };
}


const ANDROID_V021_CI_ARTIFACT = Object.freeze({
  repo: 'newsdayads/tigeriq-ai-lab',
  runId: '37167530454',
  artifactName: 'tigeriq-worker-unsigned-release-apk',
  artifactId: '11290356482',
  sourceArtifactHead: '1f80bc5c86a855b7a88f13e6d6e89d8035437f4c',
  sourceArtifactAndroidTreeSha: '34334f3707240974ca78bad14f85935a5205f267',
  expectedUnsignedSha256: 'B43A938A9EDC35C20652E516BF1E476D005F8D0A42655F2BB6C55643FE65BC3F',
  expectedApkSignerJarSha256: '00EF9948F843FE395D2440AE3EF41405B8040A6D5D46493BD1902AC0EE6DEAE7',
  expectedVersion: '0.21.0-packageinstaller-stream-fix',
  expectedSignerSha256: '63E027C013222139982B4F4FF43AFF8734EAC4B249FE85E94A3EADFDE19C8293',
});

async function signAndroidWorkerV021CiArtifact() {
  const spec = ANDROID_V021_CI_ARTIFACT;
  const repoRoot = 'D:\\TigerIQ\\Runtime\\CoreSource';
  const bridge = 'D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\run-v021-user-context-signer-task.ps1';
  const runtimeStatePath = 'D:\\TigerIQ\\State\\core-runtime-updater.json';
  const downloadDir = 'D:\\TigerIQ\\Releases\\AndroidWorker\\ci-artifact\\v0.21';
  const releaseDir = 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.21.0-packageinstaller-stream-fix';
  const unsignedApk = win.join(downloadDir, 'tigeriq-worker-unsigned-release.apk');
  const apksignerJar = win.join(downloadDir, 'apksigner.jar');
  const outputApk = win.join(releaseDir, 'tigeriq-worker-0.21.0-packageinstaller-stream-fix.apk');
  const manifestPath = win.join(releaseDir, 'release-manifest.json');
  const expectedUser = 'pc01\\wdragons12x';
  const expectedTask = 'TigerIQ Android v0.21 OneShot Signer';

  await realPathInsideRoots(bridge);
  await realPathInsideRoots(runtimeStatePath);
  const runtimeState = JSON.parse(await fs.readFile(runtimeStatePath, 'utf8'));
  const installedSha = String(runtimeState?.installedSha || '').trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(installedSha)) throw new Error('TIGERIQ_ANDROID_V021_INSTALLED_SHA_MISSING');

  await fs.rm(downloadDir, { recursive: true, force: true });
  await fs.mkdir(downloadDir, { recursive: true });
  await fs.mkdir(releaseDir, { recursive: true });

  const githubToken = String(process.env.TIGERIQ_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (!githubToken) throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  const artifactZip = win.join(downloadDir, 'artifact.zip');
  const artifactUrl = `https://api.github.com/repos/${spec.repo}/actions/artifacts/${spec.artifactId}/zip`;
  let response;
  try {
    response = await fetch(artifactUrl, {
      method: 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${githubToken}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'TigerIQ-Core',
      },
      redirect: 'follow',
    });
  } catch {
    throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_FAILED');
  }
  if (response.status === 401 || response.status === 403) throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  if (!response.ok) throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_FAILED');
  const archive = Buffer.from(await response.arrayBuffer());
  if (!archive.length || archive.length > 250 * 1024 * 1024) throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');
  const zipMagic = archive.subarray(0,4).toString('hex').toLowerCase();
  if (!['504b0304','504b0506','504b0708'].includes(zipMagic)) throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');
  await fs.writeFile(artifactZip, archive);
  const extract = await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',
      '& { param([string]$zip,[string]$dest) Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force }',
      artifactZip, downloadDir],
    { cwd: repoRoot, timeoutSec: 120 },
  );
  if (extract.timedOut) throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_TIMEOUT');
  if (Number(extract.exitCode) !== 0) throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');

  await realPathInsideRoots(unsignedApk);
  await realPathInsideRoots(apksignerJar);
  const actualUnsignedSha256 = createHash('sha256').update(await fs.readFile(unsignedApk)).digest('hex').toUpperCase();
  if (actualUnsignedSha256 !== spec.expectedUnsignedSha256) throw new Error('TIGERIQ_ANDROID_CI_ARTIFACT_SHA256_MISMATCH');
  const actualApkSignerJarSha256 = createHash('sha256').update(await fs.readFile(apksignerJar)).digest('hex').toUpperCase();
  if (actualApkSignerJarSha256 !== spec.expectedApkSignerJarSha256) throw new Error('TIGERIQ_ANDROID_APKSIGNER_JAR_SHA256_MISMATCH');

  const signed = await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',bridge],
    { cwd: repoRoot, timeoutSec: 120 },
  );
  if (signed.timedOut) throw new Error('TIGERIQ_ANDROID_V021_USER_CONTEXT_SIGN_TIMEOUT');
  if (Number(signed.exitCode) !== 0) {
    throw new Error('TIGERIQ_ANDROID_V021_USER_CONTEXT_SIGN_FAILED:' + androidReleaseBuildFailureClass(signed));
  }

  const lines = String(signed.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let receipt = null;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed?.status === 'ANDROID_WORKER_STABLE_RELEASE_READY') { receipt = parsed; break; }
    } catch {}
  }
  if (!receipt) throw new Error('TIGERIQ_ANDROID_V021_SIGN_RECEIPT_MISSING');
  if (String(receipt.version || '') !== spec.expectedVersion) throw new Error('TIGERIQ_ANDROID_RELEASE_VERSION_MISMATCH');
  if (String(receipt.unsignedApkSha256 || '').replaceAll(':','').toUpperCase() !== actualUnsignedSha256) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_UNSIGNED_SHA256_MISMATCH');
  }
  if (String(receipt.certificateSha256 || '').replaceAll(':','').toUpperCase() !== spec.expectedSignerSha256) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_MISMATCH');
  }
  const sourceSha = String(receipt.sourceSha || '').trim().toLowerCase();
  if (sourceSha !== installedSha) throw new Error('TIGERIQ_ANDROID_V021_SOURCE_SHA_MISMATCH');
  if (String(receipt.sourceArtifactSha || '').toLowerCase() !== spec.sourceArtifactHead
      || String(receipt.sourceArtifactAndroidTreeSha || '').toLowerCase() !== spec.sourceArtifactAndroidTreeSha
      || String(receipt.sourceWorkflowRunId || '') !== spec.runId
      || String(receipt.sourceArtifactId || '') !== spec.artifactId) {
    throw new Error('TIGERIQ_ANDROID_V021_SOURCE_ARTIFACT_MISMATCH');
  }
  if (receipt.passwordTransport !== 'stdin-only' || receipt.secretsPrinted !== false
      || receipt.apksignerMode !== 'portable-pinned-jar' || receipt.prealignedInput !== true) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_RECEIPT_UNSAFE');
  }
  if (String(receipt.executionIdentity || '').toLowerCase() !== expectedUser
      || String(receipt.taskPrincipal || '').toLowerCase() !== expectedUser
      || String(receipt.taskName || '') !== expectedTask
      || String(receipt.taskLogonType || '') !== 'InteractiveToken'
      || String(receipt.taskRunLevel || '') !== 'Highest'
      || receipt.taskDeleted !== true) {
    throw new Error('TIGERIQ_ANDROID_V021_USER_CONTEXT_IDENTITY_CONTRACT_FAILED');
  }
  const signedSha256 = String(receipt.apkSha256 || '').replaceAll(':','').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(signedSha256)) throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNED_SHA256_INVALID');
  await realPathInsideRoots(outputApk);
  await realPathInsideRoots(manifestPath);

  return {
    status: 'ANDROID_WORKER_STABLE_RELEASE_READY',
    version: spec.expectedVersion,
    apk: outputApk,
    manifest: manifestPath,
    apkSha256: signedSha256,
    unsignedApkSha256: actualUnsignedSha256,
    apksignerJarSha256: actualApkSignerJarSha256,
    certificateSha256: spec.expectedSignerSha256,
    sourceSha,
    installedSha,
    sourceArtifactSha: spec.sourceArtifactHead,
    sourceArtifactAndroidTreeSha: spec.sourceArtifactAndroidTreeSha,
    sourceWorkflowRunId: spec.runId,
    sourceArtifactId: spec.artifactId,
    signingIdentity: 'stable-private-pc01-dpapi-stdin',
    passwordTransport: 'stdin-only',
    executionIdentity: expectedUser,
    taskName: expectedTask,
    taskLogonType: 'InteractiveToken',
    taskRunLevel: 'Highest',
    taskDeleted: true,
    secretsPrinted: false,
  };
}


async function loadAndroidWorkerCurrentCiArtifactSpec() {
  const repoRoot='D:\\TigerIQ\\Runtime\\CoreSource';
  const metadataPath=win.join(repoRoot,'apps','android-worker','release','current-ci-artifact.json');
  const raw=await fs.readFile(await realPathInsideRoots(metadataPath),'utf8');
  let meta;
  try{meta=JSON.parse(String(raw).replace(/^\uFEFF/,''));}catch{throw new Error('TIGERIQ_ANDROID_CURRENT_CI_METADATA_INVALID');}
  const spec={
    repo:'newsdayads/tigeriq-ai-lab',
    repoRoot,
    metadataPath,
    versionCode:Number(meta?.versionCode||0),
    versionName:String(meta?.versionName||'').trim(),
    applicationId:String(meta?.applicationId||'').trim(),
    runId:String(meta?.workflowRunId||'').trim(),
    artifactId:String(meta?.artifactId||'').trim(),
    artifactName:String(meta?.artifactName||'').trim(),
    sourceArtifactHead:String(meta?.sourceArtifactHead||'').trim().toLowerCase(),
    sourceArtifactAndroidTreeSha:String(meta?.sourceArtifactAndroidTreeSha||'').trim().toLowerCase(),
    sourceArtifactAppTreeSha:String(meta?.sourceArtifactAppTreeSha||'').trim().toLowerCase(),
    expectedUnsignedSha256:String(meta?.unsignedApkSha256||'').replaceAll(':','').toUpperCase(),
    expectedApkSignerJarSha256:String(meta?.apksignerJarSha256||'').replaceAll(':','').toUpperCase(),
    expectedSignerSha256:String(meta?.signerSha256||'').replaceAll(':','').toUpperCase(),
  };
  if(String(meta?.schema||'')!=='tigeriq.android-worker.ci-artifact.v1'
      ||!Number.isInteger(spec.versionCode)||spec.versionCode<1
      ||!spec.versionName||spec.applicationId!=='ai.tigeriq.worker'
      ||!/^\d+$/.test(spec.runId)||!/^\d+$/.test(spec.artifactId)
      ||spec.artifactName!=='tigeriq-worker-unsigned-release-apk'
      ||!/^[0-9a-f]{40}$/.test(spec.sourceArtifactHead)
      ||!/^[0-9a-f]{40}$/.test(spec.sourceArtifactAndroidTreeSha)
      ||!/^[0-9a-f]{40}$/.test(spec.sourceArtifactAppTreeSha)
      ||!/^[0-9A-F]{64}$/.test(spec.expectedUnsignedSha256)
      ||!/^[0-9A-F]{64}$/.test(spec.expectedApkSignerJarSha256)
      ||spec.expectedSignerSha256!=='63E027C013222139982B4F4FF43AFF8734EAC4B249FE85E94A3EADFDE19C8293'){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_METADATA_INVALID');
  }
  return spec;
}

async function signAndroidWorkerCurrentCiArtifact() {
  const spec=await loadAndroidWorkerCurrentCiArtifactSpec();
  const current=await currentAndroidWorkerVersionSpec();
  if(current.versionCode!==spec.versionCode||current.versionName!==spec.versionName){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_VERSION_MISMATCH');
  }
  const treeResult=await spawnBounded(
    'git.exe',['-C',spec.repoRoot,'rev-parse','HEAD:apps/android-worker/app'],
    {cwd:spec.repoRoot,timeoutSec:15},
  );
  if(treeResult.timedOut||Number(treeResult.exitCode)!==0)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ANDROID_TREE_READ_FAILED');
  const currentAppTree=String(treeResult.stdout||'').trim().toLowerCase();
  if(currentAppTree!==spec.sourceArtifactAppTreeSha)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ANDROID_SOURCE_DRIFT');

  const ancestry=await spawnBounded(
    'git.exe',['-C',spec.repoRoot,'merge-base','--is-ancestor',spec.sourceArtifactHead,current.installedSha],
    {cwd:spec.repoRoot,timeoutSec:15},
  );
  if(ancestry.timedOut||Number(ancestry.exitCode)!==0)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_SOURCE_ANCESTRY_MISMATCH');

  const githubToken=String(process.env.TIGERIQ_GITHUB_TOKEN||process.env.GITHUB_TOKEN||'').trim();
  if(!githubToken)throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  const ghHeaders={
    accept:'application/vnd.github+json',
    authorization:`Bearer ${githubToken}`,
    'x-github-api-version':'2022-11-28',
    'user-agent':'TigerIQ-Core',
  };
  let artifactMetaResponse;
  try{
    artifactMetaResponse=await fetch(`https://api.github.com/repos/${spec.repo}/actions/artifacts/${spec.artifactId}`,{
      method:'GET',headers:ghHeaders,redirect:'follow',
    });
  }catch{throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ARTIFACT_METADATA_FAILED');}
  if(artifactMetaResponse.status===401||artifactMetaResponse.status===403)throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  if(!artifactMetaResponse.ok)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ARTIFACT_METADATA_FAILED');
  let artifactMeta;
  try{artifactMeta=await artifactMetaResponse.json();}catch{throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ARTIFACT_METADATA_INVALID');}
  if(String(artifactMeta?.id||'')!==spec.artifactId
      ||String(artifactMeta?.name||'')!==spec.artifactName
      ||String(artifactMeta?.workflow_run?.id||'')!==spec.runId
      ||String(artifactMeta?.workflow_run?.head_sha||'').toLowerCase()!==spec.sourceArtifactHead
      ||artifactMeta?.expired===true){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ARTIFACT_METADATA_MISMATCH');
  }

  const downloadDir='D:\\TigerIQ\\Releases\\AndroidWorker\\ci-artifact\\current';
  const unsignedApk=win.join(downloadDir,'tigeriq-worker-unsigned-release.apk');
  const apksignerJar=win.join(downloadDir,'apksigner.jar');
  const artifactZip=win.join(downloadDir,'artifact.zip');
  await fs.rm(downloadDir,{recursive:true,force:true});
  await fs.mkdir(downloadDir,{recursive:true});
  let response;
  try{
    response=await fetch(`https://api.github.com/repos/${spec.repo}/actions/artifacts/${spec.artifactId}/zip`,{
      method:'GET',headers:ghHeaders,redirect:'follow',
    });
  }catch{throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_FAILED');}
  if(response.status===401||response.status===403)throw new Error('TIGERIQ_GH_AUTH_REQUIRED');
  if(!response.ok)throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_FAILED');
  const archive=Buffer.from(await response.arrayBuffer());
  if(!archive.length||archive.length>250*1024*1024)throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');
  const zipMagic=archive.subarray(0,4).toString('hex').toLowerCase();
  if(!['504b0304','504b0506','504b0708'].includes(zipMagic))throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');
  await fs.writeFile(artifactZip,archive);
  const extract=await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-Command',
      '& { param([string]$zip,[string]$dest) Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force }',
      artifactZip,downloadDir],
    {cwd:spec.repoRoot,timeoutSec:120},
  );
  if(extract.timedOut)throw new Error('TIGERIQ_GH_ARTIFACT_DOWNLOAD_TIMEOUT');
  if(Number(extract.exitCode)!==0)throw new Error('TIGERIQ_GH_ARTIFACT_ARCHIVE_INVALID');

  await realPathInsideRoots(unsignedApk);
  await realPathInsideRoots(apksignerJar);
  const actualUnsignedSha256=createHash('sha256').update(await fs.readFile(unsignedApk)).digest('hex').toUpperCase();
  if(actualUnsignedSha256!==spec.expectedUnsignedSha256)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_ARTIFACT_SHA256_MISMATCH');
  const actualApkSignerJarSha256=createHash('sha256').update(await fs.readFile(apksignerJar)).digest('hex').toUpperCase();
  if(actualApkSignerJarSha256!==spec.expectedApkSignerJarSha256)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_APKSIGNER_JAR_SHA256_MISMATCH');

  const bridge='D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\run-current-user-context-signer-task.ps1';
  await realPathInsideRoots(bridge);
  const signed=await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',bridge],
    {cwd:spec.repoRoot,timeoutSec:120},
  );
  if(signed.timedOut)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_USER_CONTEXT_SIGN_TIMEOUT');
  if(Number(signed.exitCode)!==0){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_USER_CONTEXT_SIGN_FAILED:'+androidReleaseBuildFailureClass(signed));
  }
  const lines=String(signed.stdout||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  let receipt=null;
  for(let i=lines.length-1;i>=0;i-=1){
    try{const parsed=JSON.parse(lines[i]);if(parsed?.status==='ANDROID_WORKER_STABLE_RELEASE_READY'){receipt=parsed;break;}}catch{}
  }
  if(!receipt)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_SIGN_RECEIPT_MISSING');
  const expectedUser='pc01\\wdragons12x';
  const expectedTask='TigerIQ Android Current CI OneShot Signer';
  if(String(receipt.version||'')!==spec.versionName||Number(receipt.versionCode)!==spec.versionCode){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_VERSION_MISMATCH');
  }
  if(String(receipt.unsignedApkSha256||'').replaceAll(':','').toUpperCase()!==actualUnsignedSha256
      ||String(receipt.certificateSha256||'').replaceAll(':','').toUpperCase()!==spec.expectedSignerSha256){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_SIGNER_RECEIPT_MISMATCH');
  }
  const sourceSha=String(receipt.sourceSha||'').trim().toLowerCase();
  if(sourceSha!==current.installedSha)throw new Error('TIGERIQ_ANDROID_CURRENT_CI_SOURCE_SHA_MISMATCH');
  if(String(receipt.sourceArtifactSha||'').toLowerCase()!==spec.sourceArtifactHead
      ||String(receipt.sourceArtifactAndroidTreeSha||'').toLowerCase()!==spec.sourceArtifactAndroidTreeSha
      ||String(receipt.sourceArtifactAppTreeSha||'').toLowerCase()!==spec.sourceArtifactAppTreeSha
      ||String(receipt.sourceWorkflowRunId||'')!==spec.runId
      ||String(receipt.sourceArtifactId||'')!==spec.artifactId
      ||String(receipt.sourceArtifactName||'')!==spec.artifactName){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_SOURCE_ARTIFACT_MISMATCH');
  }
  if(receipt.passwordTransport!=='stdin-only'||receipt.secretsPrinted!==false
      ||receipt.apksignerMode!=='portable-pinned-jar'||receipt.prealignedInput!==true){
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_RECEIPT_UNSAFE');
  }
  if(String(receipt.executionIdentity||'').toLowerCase()!==expectedUser
      ||String(receipt.taskPrincipal||'').toLowerCase()!==expectedUser
      ||String(receipt.taskName||'')!==expectedTask
      ||String(receipt.taskLogonType||'')!=='InteractiveToken'
      ||String(receipt.taskRunLevel||'')!=='Highest'
      ||receipt.taskDeleted!==true){
    throw new Error('TIGERIQ_ANDROID_CURRENT_CI_USER_CONTEXT_IDENTITY_CONTRACT_FAILED');
  }
  const signedSha256=String(receipt.apkSha256||'').replaceAll(':','').toUpperCase();
  if(!/^[0-9A-F]{64}$/.test(signedSha256))throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNED_SHA256_INVALID');
  const outputApk=win.join(current.releaseDir,current.expectedApkName);
  const manifestPath=current.releaseReceiptPath;
  await realPathInsideRoots(outputApk);
  await realPathInsideRoots(manifestPath);
  return {
    status:'ANDROID_WORKER_STABLE_RELEASE_READY',
    version:spec.versionName,
    versionCode:spec.versionCode,
    apk:outputApk,
    manifest:manifestPath,
    apkSha256:signedSha256,
    unsignedApkSha256:actualUnsignedSha256,
    apksignerJarSha256:actualApkSignerJarSha256,
    certificateSha256:spec.expectedSignerSha256,
    sourceSha,
    installedSha:current.installedSha,
    sourceArtifactSha:spec.sourceArtifactHead,
    sourceArtifactAndroidTreeSha:spec.sourceArtifactAndroidTreeSha,
    sourceWorkflowRunId:spec.runId,
    sourceArtifactId:spec.artifactId,
    sourceArtifactName:spec.artifactName,
    signingIdentity:'stable-private-pc01-dpapi-stdin',
    passwordTransport:'stdin-only',
    executionIdentity:expectedUser,
    taskName:expectedTask,
    taskLogonType:'InteractiveToken',
    taskRunLevel:'Highest',
    taskDeleted:true,
    secretsPrinted:false,
  };
}


async function signAndroidWorkerV020UserContext() {
  const spec = ANDROID_V020_CI_ARTIFACT;
  const repoRoot = 'D:\\TigerIQ\\Runtime\\CoreSource';
  const bridge = 'D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\run-v020-user-context-signer-task.ps1';
  const downloadDir = 'D:\\TigerIQ\\Releases\\AndroidWorker\\ci-artifact\\v0.20';
  const releaseDir = 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.20.0-update-lease-guard';
  const unsignedApk = win.join(downloadDir, 'tigeriq-worker-unsigned-release.apk');
  const apksignerJar = win.join(downloadDir, 'apksigner.jar');
  const outputApk = win.join(releaseDir, 'TIQ Worker v0.20.apk');
  const manifestPath = win.join(releaseDir, 'release-manifest.json');
  const expectedUser = 'pc01\\wdragons12x';
  const expectedTask = 'TigerIQ Android v0.20 OneShot Signer';

  await realPathInsideRoots(bridge);
  await realPathInsideRoots(unsignedApk);
  await realPathInsideRoots(apksignerJar);

  const actualUnsignedSha256 = createHash('sha256')
    .update(await fs.readFile(unsignedApk))
    .digest('hex')
    .toUpperCase();
  if (actualUnsignedSha256 !== spec.expectedUnsignedSha256) {
    throw new Error('TIGERIQ_ANDROID_CI_ARTIFACT_SHA256_MISMATCH');
  }
  const actualApkSignerJarSha256 = createHash('sha256')
    .update(await fs.readFile(apksignerJar))
    .digest('hex')
    .toUpperCase();
  if (actualApkSignerJarSha256 !== spec.expectedApkSignerJarSha256) {
    throw new Error('TIGERIQ_ANDROID_APKSIGNER_JAR_SHA256_MISMATCH');
  }

  const signed = await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',bridge],
    { cwd: repoRoot, timeoutSec: 120 },
  );
  if (signed.timedOut) throw new Error('TIGERIQ_ANDROID_USER_CONTEXT_SIGN_TIMEOUT');
  if (Number(signed.exitCode) !== 0) {
    throw new Error('TIGERIQ_ANDROID_USER_CONTEXT_SIGN_FAILED:' + androidReleaseBuildFailureClass(signed));
  }

  const lines = String(signed.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let receipt = null;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed?.status === 'ANDROID_WORKER_STABLE_RELEASE_READY') { receipt = parsed; break; }
    } catch {}
  }
  if (!receipt) throw new Error('TIGERIQ_ANDROID_USER_CONTEXT_SIGN_RECEIPT_MISSING');
  if (String(receipt.version || '') !== spec.expectedVersion) throw new Error('TIGERIQ_ANDROID_RELEASE_VERSION_MISMATCH');
  if (String(receipt.unsignedApkSha256 || '').replaceAll(':','').toUpperCase() !== actualUnsignedSha256) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_UNSIGNED_SHA256_MISMATCH');
  }
  if (String(receipt.certificateSha256 || '').replaceAll(':','').toUpperCase() !== spec.expectedSignerSha256) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_MISMATCH');
  }
  if (String(receipt.sourceSha || '').toLowerCase() !== spec.sourceHead
      || String(receipt.sourceWorkflowRunId || '') !== spec.runId
      || String(receipt.sourceArtifactId || '') !== spec.artifactId) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SOURCE_ARTIFACT_MISMATCH');
  }
  if (receipt.passwordTransport !== 'stdin-only' || receipt.secretsPrinted !== false
      || receipt.apksignerMode !== 'portable-pinned-jar' || receipt.prealignedInput !== true) {
    throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNER_RECEIPT_UNSAFE');
  }
  if (String(receipt.executionIdentity || '').toLowerCase() !== expectedUser
      || String(receipt.taskPrincipal || '').toLowerCase() !== expectedUser
      || String(receipt.taskName || '') !== expectedTask
      || String(receipt.taskLogonType || '') !== 'InteractiveToken'
      || String(receipt.taskRunLevel || '') !== 'Highest'
      || receipt.taskDeleted !== true) {
    throw new Error('TIGERIQ_ANDROID_USER_CONTEXT_IDENTITY_CONTRACT_FAILED');
  }
  const signedSha256 = String(receipt.apkSha256 || '').replaceAll(':','').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(signedSha256)) throw new Error('TIGERIQ_ANDROID_RELEASE_SIGNED_SHA256_INVALID');
  await realPathInsideRoots(outputApk);
  await realPathInsideRoots(manifestPath);

  return {
    status: 'ANDROID_WORKER_STABLE_RELEASE_READY',
    version: spec.expectedVersion,
    apk: outputApk,
    manifest: manifestPath,
    apkSha256: signedSha256,
    unsignedApkSha256: actualUnsignedSha256,
    apksignerJarSha256: actualApkSignerJarSha256,
    certificateSha256: spec.expectedSignerSha256,
    sourceSha: spec.sourceHead,
    sourceWorkflowRunId: spec.runId,
    sourceArtifactId: spec.artifactId,
    signingIdentity: 'stable-private-pc01-dpapi-stdin',
    passwordTransport: 'stdin-only',
    executionIdentity: expectedUser,
    taskName: expectedTask,
    taskLogonType: 'InteractiveToken',
    taskRunLevel: 'Highest',
    taskDeleted: true,
    secretsPrinted: false,
  };
}


async function grantAndroidWorkerV020SignerReadAcl() {
  const repoRoot = 'D:\\TigerIQ\\Runtime\\CoreSource';
  const script = 'D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\grant-v020-signer-read-acl.ps1';
  await realPathInsideRoots(script);
  const applied = await spawnBounded(
    'powershell.exe',
    ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script],
    { cwd: repoRoot, timeoutSec: 30 },
  );
  if (applied.timedOut) throw new Error('TIGERIQ_ANDROID_SIGNER_ACL_TIMEOUT');
  if (Number(applied.exitCode) !== 0) throw new Error('TIGERIQ_ANDROID_SIGNER_ACL_APPLY_FAILED');
  const lines = String(applied.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let receipt = null;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed?.status === 'ANDROID_V020_SIGNER_ACL_READY') { receipt = parsed; break; }
    } catch {}
  }
  if (!receipt) throw new Error('TIGERIQ_ANDROID_SIGNER_ACL_RECEIPT_MISSING');
  if (String(receipt.account || '').toLowerCase() !== 'pc01\\wdragons12x'
      || Number(receipt.filesGranted) !== 3
      || String(receipt.rights || '') !== 'Read'
      || String(receipt.inheritance || '') !== 'None'
      || receipt.secretsPrinted !== false) {
    throw new Error('TIGERIQ_ANDROID_SIGNER_ACL_RECEIPT_INVALID');
  }
  return {
    status: receipt.status,
    account: 'pc01\\wdragons12x',
    sid: String(receipt.sid || ''),
    filesGranted: 3,
    changed: Number(receipt.changed || 0),
    rights: 'Read',
    inheritance: 'None',
    secretsPrinted: false,
  };
}

export function assertTigerIQLive3150DeployRequest(input = {}) {
  const expectedSha = String(input?.expectedSha || '').trim().toLowerCase();
  const artifactSha = String(input?.artifactSha || expectedSha).trim().toLowerCase();
  const releaseIssue = String(input?.releaseIssue || '').trim();
  const releaseClass = String(input?.releaseClass || '').trim().toUpperCase();
  const ownerAuthorized = input?.ownerAuthorized === true;
  const releaseReason = String(input?.releaseReason || '').trim();
  if (!/^[0-9a-f]{40}$/.test(expectedSha)) throw new Error('TIGERIQ_VERCEL_EXPECTED_SHA_INVALID');
  if (!/^[0-9a-f]{40}$/.test(artifactSha)) throw new Error('TIGERIQ_VERCEL_ARTIFACT_SHA_INVALID');
  if (!/^\d+$/.test(releaseIssue)) throw new Error('TIGERIQ_VERCEL_RELEASE_ISSUE_INVALID');
  if (releaseClass !== 'WEB_LIVE') throw new Error('TIGERIQ_VERCEL_RELEASE_CLASS_INVALID');
  if (!ownerAuthorized) throw new Error('TIGERIQ_VERCEL_OWNER_AUTH_REQUIRED');
  if (!releaseReason) throw new Error('TIGERIQ_VERCEL_RELEASE_REASON_REQUIRED');
  return { expectedSha, artifactSha, releaseIssue, releaseClass, ownerAuthorized, releaseReason };
}

async function deployTigerIQLive3150(input = {}) {
  const { expectedSha, artifactSha, releaseIssue, releaseClass, ownerAuthorized, releaseReason } = assertTigerIQLive3150DeployRequest(input);
  const repoRoot = 'D:\\TigerIQ\\Runtime\\CoreSource';
  const script = 'D:\\TigerIQ\\Runtime\\CoreSource\\scripts\\pc-worker\\vercel-tigeriq-live-3150-deploy.mjs';
  await realPathInsideRoots(script);
  const result = await spawnBounded(
    process.execPath,
    [
      script,
      '--sha', expectedSha,
      '--artifact-sha', artifactSha,
      '--issue', releaseIssue,
      '--release-class', releaseClass,
      '--owner-authorized', ownerAuthorized ? 'true' : 'false',
      '--release-reason', releaseReason,
    ],
    {
      cwd: repoRoot,
      timeoutSec: 120,
      extraEnvKeys: ['APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOME'],
    },
  );
  if (result.timedOut) throw new Error('TIGERIQ_VERCEL_DEPLOY_TIMEOUT');
  if (Number(result.exitCode) !== 0) {
    const code = String(result.stderr || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) || 'VERCEL_DEPLOY_FAILED';
    if (!/^VERCEL_[A-Z0-9_]+$/.test(code)) throw new Error('TIGERIQ_VERCEL_DEPLOY_FAILED');
    throw new Error(code);
  }
  const lines = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let receipt = null;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed?.status === 'TIGERIQ_LIVE_3150_PRODUCTION_DEPLOYED') { receipt = parsed; break; }
    } catch {}
  }
  if (!receipt) throw new Error('TIGERIQ_VERCEL_DEPLOY_RECEIPT_MISSING');
  if (receipt.projectId !== 'prj_gg7AuV6y62TALzEpby8XUAFisLKw'
      || receipt.teamId !== 'team_K8HIG7zmwu0ZjCINX1VhlGiT'
      || receipt.repo !== 'newsdayads/tigeriq-ai-lab'
      || receipt.branch !== 'main'
      || receipt.issue !== releaseIssue
      || receipt.releaseClass !== 'WEB_LIVE'
      || receipt.target !== 'production'
      || receipt.exactSha !== expectedSha
      || receipt.artifactSha !== artifactSha
      || receipt.maxAttempts !== 1
      || receipt.secretsPrinted !== false
      || !/^https:\/\/[^\s]+\.vercel\.app$/i.test(String(receipt.deploymentUrl || ''))) {
    throw new Error('TIGERIQ_VERCEL_DEPLOY_RECEIPT_INVALID');
  }
  return {
    status: receipt.status,
    deploymentUrl: receipt.deploymentUrl,
    projectId: receipt.projectId,
    teamId: receipt.teamId,
    repo: receipt.repo,
    branch: receipt.branch,
    target: receipt.target,
    exactSha: receipt.exactSha,
    artifactSha: receipt.artifactSha,
    issue: receipt.issue,
    maxAttempts: 1,
    secretsPrinted: false,
  };
}

const ANDROID_V020_SIGNED_APK_EXPORT = Object.freeze({
  path: 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.20.0-update-lease-guard\\TIQ Worker v0.20.apk',
  sha256: 'F2A8F279033EC832764370A50A34B51B8D29586AF6D9AE7B8957EA81E563A04D',
  chunkBytes: 3000,
});

const ANDROID_V020_RELEASE_MANIFEST = Object.freeze({
  manifestPath: 'D:\\TigerIQ\\Runtime\\MobileWorker\\release.json',
  apkPath: ANDROID_V020_SIGNED_APK_EXPORT.path,
  apkSha256: ANDROID_V020_SIGNED_APK_EXPORT.sha256,
  apkBytes: 62002,
  versionCode: 20,
  versionName: '0.20.0-update-lease-guard',
  signerSha256: ANDROID_V020_CI_ARTIFACT.expectedSignerSha256,
  fileName: 'TIQ Worker v0.20.apk',
  releaseNotes: 'Gate C v0.20 update lease guard',
  channel: 'STABLE',
  driveUrl: 'https://drive.google.com/file/d/1qnz93uptTfj3tpJYLU7AN5P1KCu4Z_3a/view?usp=drivesdk',
});

async function publishAndroidWorkerV020Manifest() {
  const spec = ANDROID_V020_RELEASE_MANIFEST;
  await realPathInsideRoots(spec.apkPath);
  const apk = await fs.readFile(spec.apkPath);
  const actualSha256 = createHash('sha256').update(apk).digest('hex').toUpperCase();
  if (apk.length !== spec.apkBytes) throw new Error('TIGERIQ_ANDROID_V020_MANIFEST_APK_SIZE_MISMATCH');
  if (actualSha256 !== spec.apkSha256) throw new Error('TIGERIQ_ANDROID_V020_MANIFEST_APK_SHA256_MISMATCH');

  const manifestDir = win.dirname(spec.manifestPath);
  if (normalizeWinPath(manifestDir).toLowerCase() !== normalizeWinPath('D:\\TigerIQ\\Runtime\\MobileWorker').toLowerCase()) {
    throw new Error('TIGERIQ_ANDROID_V020_MANIFEST_PATH_INVALID');
  }
  await fs.mkdir(manifestDir, { recursive: true });
  const manifest = {
    versionCode: spec.versionCode,
    versionName: spec.versionName,
    sha256: spec.apkSha256.toLowerCase(),
    signerSha256: spec.signerSha256,
    fileName: spec.fileName,
    releaseNotes: spec.releaseNotes,
    channel: spec.channel,
    publishedAt: new Date().toISOString(),
    apkPath: spec.apkPath,
    driveUrl: spec.driveUrl,
  };
  const tempPath = spec.manifestPath + '.v020.tmp';
  await fs.writeFile(tempPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  await fs.rename(tempPath, spec.manifestPath);

  const readback = JSON.parse(await fs.readFile(spec.manifestPath, 'utf8'));
  const expected = {
    versionCode: spec.versionCode,
    versionName: spec.versionName,
    sha256: spec.apkSha256.toLowerCase(),
    signerSha256: spec.signerSha256,
    fileName: spec.fileName,
    channel: spec.channel,
    apkPath: spec.apkPath,
    driveUrl: spec.driveUrl,
  };
  for (const [key,value] of Object.entries(expected)) {
    if (readback?.[key] !== value) throw new Error('TIGERIQ_ANDROID_V020_MANIFEST_READBACK_MISMATCH');
  }
  if (!String(readback.publishedAt || '').trim()) throw new Error('TIGERIQ_ANDROID_V020_MANIFEST_READBACK_MISMATCH');
  return {
    status: 'ANDROID_V020_RELEASE_MANIFEST_PUBLISHED',
    manifestPath: spec.manifestPath,
    apkPath: spec.apkPath,
    apkBytes: apk.length,
    apkSha256: actualSha256,
    signerSha256: spec.signerSha256,
    versionCode: spec.versionCode,
    versionName: spec.versionName,
    driveUrl: spec.driveUrl,
    publishedAt: readback.publishedAt,
  };
}

async function exportAndroidWorkerV020SignedApkChunk(input = {}) {
  const chunkIndex = Number(input?.chunkIndex);
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 31) {
    throw new Error('TIGERIQ_ANDROID_V020_EXPORT_CHUNK_INDEX_INVALID');
  }
  await realPathInsideRoots(ANDROID_V020_SIGNED_APK_EXPORT.path);
  const bytes = await fs.readFile(ANDROID_V020_SIGNED_APK_EXPORT.path);
  const apkSha256 = createHash('sha256').update(bytes).digest('hex').toUpperCase();
  if (apkSha256 !== ANDROID_V020_SIGNED_APK_EXPORT.sha256) {
    throw new Error('TIGERIQ_ANDROID_V020_EXPORT_APK_SHA256_MISMATCH');
  }
  const chunkCount = Math.ceil(bytes.length / ANDROID_V020_SIGNED_APK_EXPORT.chunkBytes);
  if (chunkIndex >= chunkCount) throw new Error('TIGERIQ_ANDROID_V020_EXPORT_CHUNK_INDEX_RANGE');
  const start = chunkIndex * ANDROID_V020_SIGNED_APK_EXPORT.chunkBytes;
  const chunk = bytes.subarray(start, Math.min(bytes.length, start + ANDROID_V020_SIGNED_APK_EXPORT.chunkBytes));
  return {
    status: 'ANDROID_V020_EXPORT_CHUNK_READY',
    apkSha256,
    totalBytes: bytes.length,
    chunkIndex,
    chunkCount,
    chunkBytes: chunk.length,
    chunkSha256: createHash('sha256').update(chunk).digest('hex').toUpperCase(),
    chunkBase64: chunk.toString('base64'),
  };
}


const ANDROID_V021_RELEASE = Object.freeze({
  versionCode: 21,
  versionName: '0.21.0-packageinstaller-stream-fix',
  signerSha256: '63E027C013222139982B4F4FF43AFF8734EAC4B249FE85E94A3EADFDE19C8293',
  sourceArtifactSha: '1f80bc5c86a855b7a88f13e6d6e89d8035437f4c',
  sourceArtifactAndroidTreeSha: '34334f3707240974ca78bad14f85935a5205f267',
  apkSha256: '1E27C82C9A8AC4ED09ADA80D3CEFBEF93303F90B0FE8F5B84337D5838CADDEF8',
  repoRoot: 'D:\\TigerIQ\\Runtime\\CoreSource',
  releaseDir: 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.21.0-packageinstaller-stream-fix',
  apkPath: 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.21.0-packageinstaller-stream-fix\\tigeriq-worker-0.21.0-packageinstaller-stream-fix.apk',
  releaseReceiptPath: 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed\\0.21.0-packageinstaller-stream-fix\\release-manifest.json',
  runtimeStatePath: 'D:\\TigerIQ\\State\\core-runtime-updater.json',
  runtimeManifestPath: 'D:\\TigerIQ\\Runtime\\MobileWorker\\release.json',
  fileName: 'TIQ Worker v0.21.apk',
  releaseNotes: 'Gate C v0.21 PackageInstaller stream-close fix',
  channel: 'STABLE',
  chunkBytes: 3000,
});

async function runAndroidV021GitCheck(spec,args,errorCode){
  const result=await spawnBounded('git.exe',['-C',spec.repoRoot,...args],{cwd:spec.repoRoot,timeoutSec:15});
  if(result.timedOut||Number(result.exitCode)!==0)throw new Error(errorCode);
  return String(result.stdout||'').trim().toLowerCase();
}

async function verifyAndroidWorkerV021SignedRelease() {
  const spec=ANDROID_V021_RELEASE;
  await realPathInsideRoots(spec.apkPath);
  await realPathInsideRoots(spec.releaseReceiptPath);
  await realPathInsideRoots(spec.runtimeStatePath);
  await realPathInsideRoots(spec.repoRoot);
  const [apk,receiptRaw,stateRaw]=await Promise.all([
    fs.readFile(spec.apkPath),
    fs.readFile(spec.releaseReceiptPath,'utf8'),
    fs.readFile(spec.runtimeStatePath,'utf8'),
  ]);
  let receipt,state;
  try{receipt=JSON.parse(receiptRaw.replace(/^\uFEFF/,''));state=JSON.parse(stateRaw.replace(/^\uFEFF/,''));}catch{throw new Error('TIGERIQ_ANDROID_V021_RELEASE_RECEIPT_INVALID');}
  const installedSha=String(state?.installedSha||'').trim().toLowerCase();
  if(!/^[0-9a-f]{40}$/.test(installedSha))throw new Error('TIGERIQ_ANDROID_V021_INSTALLED_SHA_MISSING');

  const runtimeHead=await runAndroidV021GitCheck(spec,['rev-parse','HEAD'],'TIGERIQ_ANDROID_V021_RUNTIME_SOURCE_READ_FAILED');
  if(runtimeHead!==installedSha)throw new Error('TIGERIQ_ANDROID_V021_RUNTIME_SOURCE_SHA_MISMATCH');
  const currentAndroidTree=await runAndroidV021GitCheck(spec,['rev-parse','HEAD:apps/android-worker'],'TIGERIQ_ANDROID_V021_ANDROID_TREE_READ_FAILED');
  if(currentAndroidTree!==spec.sourceArtifactAndroidTreeSha)throw new Error('TIGERIQ_ANDROID_V021_ANDROID_SOURCE_DRIFT');

  const sourceSha=String(receipt?.sourceSha||'').trim().toLowerCase();
  if(!/^[0-9a-f]{40}$/.test(sourceSha))throw new Error('TIGERIQ_ANDROID_V021_SOURCE_SHA_MISSING');
  if(String(receipt?.sourceArtifactSha||'').trim().toLowerCase()!==spec.sourceArtifactSha
      || String(receipt?.sourceArtifactAndroidTreeSha||'').trim().toLowerCase()!==spec.sourceArtifactAndroidTreeSha){
    throw new Error('TIGERIQ_ANDROID_V021_SOURCE_ARTIFACT_MISMATCH');
  }
  const ancestry=await spawnBounded(
    'git.exe',
    ['-C',spec.repoRoot,'merge-base','--is-ancestor',sourceSha,installedSha],
    {cwd:spec.repoRoot,timeoutSec:15},
  );
  if(ancestry.timedOut||Number(ancestry.exitCode)!==0)throw new Error('TIGERIQ_ANDROID_V021_SOURCE_ANCESTRY_MISMATCH');

  if(String(receipt?.schema||'')!=='tigeriq.android-worker.release.v1'
      || String(receipt?.version||'')!==spec.versionName
      || String(receipt?.applicationId||'')!=='ai.tigeriq.worker'
      || String(receipt?.apk||'')!==win.basename(spec.apkPath)
      || String(receipt?.certificateSha256||'').replaceAll(':','').toUpperCase()!==spec.signerSha256
      || String(receipt?.signingIdentity||'')!=='stable-private-pc01-dpapi-stdin'
      || receipt?.secretsIncluded!==false){
    throw new Error('TIGERIQ_ANDROID_V021_RELEASE_RECEIPT_MISMATCH');
  }
  const apkSha256=createHash('sha256').update(apk).digest('hex').toUpperCase();
  if(apkSha256!==spec.apkSha256
      || apkSha256!==String(receipt?.apkSha256||'').replaceAll(':','').toUpperCase()){
    throw new Error('TIGERIQ_ANDROID_V021_APK_SHA256_MISMATCH');
  }
  return {spec,apk,apkSha256,installedSha,sourceSha,currentAndroidTree};
}

async function exportAndroidWorkerV021SignedApkChunk(input = {}) {
  const chunkIndex=Number(input?.chunkIndex);
  if(!Number.isInteger(chunkIndex)||chunkIndex<0||chunkIndex>31){
    throw new Error('TIGERIQ_ANDROID_V021_EXPORT_CHUNK_INDEX_INVALID');
  }
  const verified=await verifyAndroidWorkerV021SignedRelease();
  const {spec,apk,apkSha256,sourceSha}=verified;
  const chunkCount=Math.ceil(apk.length/spec.chunkBytes);
  if(chunkIndex>=chunkCount)throw new Error('TIGERIQ_ANDROID_V021_EXPORT_CHUNK_INDEX_RANGE');
  const start=chunkIndex*spec.chunkBytes;
  const chunk=apk.subarray(start,Math.min(apk.length,start+spec.chunkBytes));
  return {
    status:'ANDROID_V021_EXPORT_CHUNK_READY',
    version:spec.versionName,
    sourceSha,
    apkSha256,
    totalBytes:apk.length,
    chunkIndex,
    chunkCount,
    chunkBytes:chunk.length,
    chunkSha256:createHash('sha256').update(chunk).digest('hex').toUpperCase(),
    chunkBase64:chunk.toString('base64'),
  };
}

async function publishAndroidWorkerV021Manifest(input = {}) {
  const driveFileId=String(input?.driveFileId||'').trim();
  if(!/^[A-Za-z0-9_-]{10,200}$/.test(driveFileId))throw new Error('TIGERIQ_ANDROID_V021_DRIVE_FILE_ID_INVALID');
  const verified=await verifyAndroidWorkerV021SignedRelease();
  const {spec,apk,apkSha256,sourceSha}=verified;
  const driveUrl='https://drive.google.com/file/d/'+driveFileId+'/view?usp=drivesdk';
  const manifestDir=win.dirname(spec.runtimeManifestPath);
  if(normalizeWinPath(manifestDir).toLowerCase()!==normalizeWinPath('D:\\TigerIQ\\Runtime\\MobileWorker').toLowerCase()){
    throw new Error('TIGERIQ_ANDROID_V021_MANIFEST_PATH_INVALID');
  }
  await fs.mkdir(manifestDir,{recursive:true});
  const manifest={
    versionCode:spec.versionCode,
    versionName:spec.versionName,
    sha256:apkSha256.toLowerCase(),
    signerSha256:spec.signerSha256,
    fileName:spec.fileName,
    releaseNotes:spec.releaseNotes,
    channel:spec.channel,
    publishedAt:new Date().toISOString(),
    apkPath:spec.apkPath,
    driveUrl,
  };
  const tempPath=spec.runtimeManifestPath+'.v021.tmp';
  await fs.writeFile(tempPath,JSON.stringify(manifest,null,2)+'\n','utf8');
  await fs.rename(tempPath,spec.runtimeManifestPath);
  const readback=JSON.parse(await fs.readFile(spec.runtimeManifestPath,'utf8'));
  const expected={
    versionCode:spec.versionCode,versionName:spec.versionName,sha256:apkSha256.toLowerCase(),
    signerSha256:spec.signerSha256,fileName:spec.fileName,channel:spec.channel,apkPath:spec.apkPath,driveUrl,
  };
  for(const [key,value] of Object.entries(expected)){
    if(readback?.[key]!==value)throw new Error('TIGERIQ_ANDROID_V021_MANIFEST_READBACK_MISMATCH');
  }
  if(!String(readback?.publishedAt||'').trim())throw new Error('TIGERIQ_ANDROID_V021_MANIFEST_READBACK_MISMATCH');
  return {
    status:'ANDROID_V021_RELEASE_MANIFEST_PUBLISHED',
    version:spec.versionName,
    versionCode:spec.versionCode,
    sourceSha,
    apkPath:spec.apkPath,
    apkBytes:apk.length,
    apkSha256,
    certificateSha256:spec.signerSha256,
    driveFileId,
    driveUrl,
    publishedAt:readback.publishedAt,
  };
}

const ANDROID_CURRENT_RELEASE = Object.freeze({
  repoRoot: 'D:\\TigerIQ\\Runtime\\CoreSource',
  releaseRoot: 'D:\\TigerIQ\\Releases\\AndroidWorker\\signed',
  runtimeStatePath: 'D:\\TigerIQ\\State\\core-runtime-updater.json',
  runtimeManifestPath: 'D:\\TigerIQ\\Runtime\\MobileWorker\\release.json',
  signerSha256: '63E027C013222139982B4F4FF43AFF8734EAC4B249FE85E94A3EADFDE19C8293',
  channel: 'STABLE',
  chunkBytes: 3000,
});

async function currentAndroidWorkerVersionSpec() {
  const spec=ANDROID_CURRENT_RELEASE;
  const gradlePath=win.join(spec.repoRoot,'apps','android-worker','app','build.gradle.kts');
  const versionPath=win.join(spec.repoRoot,'apps','android-worker','app','src','main','java','ai','tigeriq','worker','WorkerVersion.java');
  const [gradleRaw,versionRaw,stateRaw]=await Promise.all([
    fs.readFile(await realPathInsideRoots(gradlePath),'utf8'),
    fs.readFile(await realPathInsideRoots(versionPath),'utf8'),
    fs.readFile(await realPathInsideRoots(spec.runtimeStatePath),'utf8'),
  ]);
  const versionCode=Number(gradleRaw.match(/versionCode\s*=\s*(\d+)/)?.[1]||0);
  const versionName=String(gradleRaw.match(/versionName\s*=\s*"([^"]+)"/)?.[1]||'').trim();
  const workerVersion=String(versionRaw.match(/NAME\s*=\s*"([^"]+)"/)?.[1]||'').trim();
  if(!Number.isInteger(versionCode)||versionCode<1||!versionName||workerVersion!==versionName){
    throw new Error('TIGERIQ_ANDROID_CURRENT_VERSION_INVALID');
  }
  let state;
  try{state=JSON.parse(String(stateRaw).replace(/^\uFEFF/,''));}catch{throw new Error('TIGERIQ_ANDROID_CURRENT_RUNTIME_STATE_INVALID');}
  const installedSha=String(state?.installedSha||'').trim().toLowerCase();
  if(!/^[0-9a-f]{40}$/.test(installedSha))throw new Error('TIGERIQ_ANDROID_CURRENT_INSTALLED_SHA_MISSING');
  const runtimeHeadResult=await spawnBounded('git.exe',['-C',spec.repoRoot,'rev-parse','HEAD'],{cwd:spec.repoRoot,timeoutSec:15});
  if(runtimeHeadResult.timedOut||Number(runtimeHeadResult.exitCode)!==0)throw new Error('TIGERIQ_ANDROID_CURRENT_RUNTIME_SOURCE_READ_FAILED');
  const runtimeHead=String(runtimeHeadResult.stdout||'').trim().toLowerCase();
  if(runtimeHead!==installedSha)throw new Error('TIGERIQ_ANDROID_CURRENT_RUNTIME_SOURCE_SHA_MISMATCH');
  const shortVersion=versionName.match(/^(\d+\.\d+)/)?.[1]||String(versionCode);
  return {
    ...spec,versionCode,versionName,installedSha,
    releaseDir:win.join(spec.releaseRoot,versionName),
    releaseReceiptPath:win.join(spec.releaseRoot,versionName,'release-manifest.json'),
    expectedApkName:`tigeriq-worker-${versionName}.apk`,
    fileName:`TIQ Worker v${shortVersion}.apk`,
    releaseNotes:`TigerIQ Mobile Worker ${versionName}`,
  };
}

async function verifyAndroidWorkerCurrentSignedRelease() {
  const spec=await currentAndroidWorkerVersionSpec();
  const receiptPath=await realPathInsideRoots(spec.releaseReceiptPath);
  const receiptRaw=await fs.readFile(receiptPath,'utf8');
  let receipt;
  try{receipt=JSON.parse(String(receiptRaw).replace(/^\uFEFF/,''));}catch{throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_RECEIPT_INVALID');}
  if(String(receipt?.schema||'')!=='tigeriq.android-worker.release.v1'
      ||String(receipt?.version||'')!==spec.versionName
      ||String(receipt?.applicationId||'')!=='ai.tigeriq.worker'
      ||String(receipt?.apk||'')!==spec.expectedApkName
      ||String(receipt?.certificateSha256||'').replaceAll(':','').toUpperCase()!==spec.signerSha256
      ||String(receipt?.signingIdentity||'')!=='stable-private-pc01-dpapi-stdin'
      ||receipt?.secretsIncluded!==false){
    throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_RECEIPT_MISMATCH');
  }
  const sourceSha=String(receipt?.sourceSha||'').trim().toLowerCase();
  if(!/^[0-9a-f]{40}$/.test(sourceSha))throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_SOURCE_SHA_MISMATCH');
  const sourceArtifactAppTreeSha=String(receipt?.sourceArtifactAppTreeSha||'').trim().toLowerCase();
  if(!/^[0-9a-f]{40}$/.test(sourceArtifactAppTreeSha))throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_APP_TREE_MISSING');
  const currentAppTreeResult=await spawnBounded(
    'git.exe',['-C',spec.repoRoot,'rev-parse','HEAD:apps/android-worker/app'],
    {cwd:spec.repoRoot,timeoutSec:15},
  );
  if(currentAppTreeResult.timedOut||Number(currentAppTreeResult.exitCode)!==0){
    throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_APP_TREE_READ_FAILED');
  }
  const currentAppTree=String(currentAppTreeResult.stdout||'').trim().toLowerCase();
  if(currentAppTree!==sourceArtifactAppTreeSha)throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_APP_SOURCE_DRIFT');
  const ancestry=await spawnBounded(
    'git.exe',['-C',spec.repoRoot,'merge-base','--is-ancestor',sourceSha,spec.installedSha],
    {cwd:spec.repoRoot,timeoutSec:15},
  );
  if(ancestry.timedOut||Number(ancestry.exitCode)!==0){
    throw new Error('TIGERIQ_ANDROID_CURRENT_RELEASE_SOURCE_ANCESTRY_MISMATCH');
  }
  const apkPath=win.join(spec.releaseDir,spec.expectedApkName);
  const apk=await fs.readFile(await realPathInsideRoots(apkPath));
  const apkSha256=createHash('sha256').update(apk).digest('hex').toUpperCase();
  if(apkSha256!==String(receipt?.apkSha256||'').replaceAll(':','').toUpperCase()){
    throw new Error('TIGERIQ_ANDROID_CURRENT_APK_SHA256_MISMATCH');
  }
  return {spec:{...spec,apkPath},apk,apkSha256,sourceSha};
}

async function exportAndroidWorkerCurrentSignedApkChunk(input={}) {
  const chunkIndex=Number(input?.chunkIndex);
  if(!Number.isInteger(chunkIndex)||chunkIndex<0||chunkIndex>255){
    throw new Error('TIGERIQ_ANDROID_CURRENT_EXPORT_CHUNK_INDEX_INVALID');
  }
  const {spec,apk,apkSha256,sourceSha}=await verifyAndroidWorkerCurrentSignedRelease();
  const chunkCount=Math.ceil(apk.length/spec.chunkBytes);
  if(chunkIndex>=chunkCount)throw new Error('TIGERIQ_ANDROID_CURRENT_EXPORT_CHUNK_INDEX_RANGE');
  const start=chunkIndex*spec.chunkBytes;
  const chunk=apk.subarray(start,Math.min(apk.length,start+spec.chunkBytes));
  return {
    status:'ANDROID_CURRENT_EXPORT_CHUNK_READY',
    versionCode:spec.versionCode,
    version:spec.versionName,
    sourceSha,apkSha256,totalBytes:apk.length,
    fileName:spec.fileName,chunkIndex,chunkCount,chunkBytes:chunk.length,
    chunkSha256:createHash('sha256').update(chunk).digest('hex').toUpperCase(),
    chunkBase64:chunk.toString('base64'),
  };
}

async function publishAndroidWorkerCurrentManifest(input={}) {
  const driveFileId=String(input?.driveFileId||'').trim();
  if(!/^[A-Za-z0-9_-]{10,200}$/.test(driveFileId))throw new Error('TIGERIQ_ANDROID_CURRENT_DRIVE_FILE_ID_INVALID');
  const {spec,apk,apkSha256,sourceSha}=await verifyAndroidWorkerCurrentSignedRelease();
  const driveUrl='https://drive.google.com/file/d/'+driveFileId+'/view?usp=drivesdk';
  const manifestDir=win.dirname(spec.runtimeManifestPath);
  if(normalizeWinPath(manifestDir).toLowerCase()!==normalizeWinPath('D:\\TigerIQ\\Runtime\\MobileWorker').toLowerCase()){
    throw new Error('TIGERIQ_ANDROID_CURRENT_MANIFEST_PATH_INVALID');
  }
  await fs.mkdir(manifestDir,{recursive:true});
  const manifest={
    versionCode:spec.versionCode,
    versionName:spec.versionName,
    sha256:apkSha256.toLowerCase(),
    signerSha256:spec.signerSha256,
    fileName:spec.fileName,
    releaseNotes:spec.releaseNotes,
    channel:spec.channel,
    publishedAt:new Date().toISOString(),
    apkPath:spec.apkPath,
    driveUrl,
  };
  const tempPath=spec.runtimeManifestPath+'.current.tmp';
  await fs.writeFile(tempPath,JSON.stringify(manifest,null,2)+'\n','utf8');
  await fs.rename(tempPath,spec.runtimeManifestPath);
  const readback=JSON.parse(String(await fs.readFile(spec.runtimeManifestPath,'utf8')).replace(/^\uFEFF/,''));
  const expected={
    versionCode:spec.versionCode,versionName:spec.versionName,sha256:apkSha256.toLowerCase(),
    signerSha256:spec.signerSha256,fileName:spec.fileName,channel:spec.channel,apkPath:spec.apkPath,driveUrl,
  };
  for(const [key,value] of Object.entries(expected)){
    if(readback?.[key]!==value)throw new Error('TIGERIQ_ANDROID_CURRENT_MANIFEST_READBACK_MISMATCH');
  }
  if(!String(readback?.publishedAt||'').trim())throw new Error('TIGERIQ_ANDROID_CURRENT_MANIFEST_READBACK_MISMATCH');
  return {
    status:'ANDROID_CURRENT_RELEASE_MANIFEST_PUBLISHED',
    version:spec.versionName,versionCode:spec.versionCode,sourceSha,
    apkPath:spec.apkPath,apkBytes:apk.length,apkSha256,
    certificateSha256:spec.signerSha256,driveFileId,driveUrl,publishedAt:readback.publishedAt,
  };
}

async function coreGateCV020Request(path,method='GET'){
  const token=String(process.env.TIGERIQ_CORE_TOKEN||'').trim();
  if(!token)throw new Error('TIGERIQ_GATE_C_V020_CORE_TOKEN_MISSING');
  const port=Number(process.env.TIGERIQ_CORE_PORT||8795);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('TIGERIQ_GATE_C_V020_CORE_PORT_INVALID');
  let response;
  try{
    response=await fetch(`http://127.0.0.1:${port}${path}`,{
      method,
      headers:{authorization:`Bearer ${token}`,accept:'application/json'},
    });
  }catch{
    throw new Error('TIGERIQ_GATE_C_V020_CORE_UNREACHABLE');
  }
  let payload={};
  try{payload=await response.json();}catch{throw new Error('TIGERIQ_GATE_C_V020_RESPONSE_INVALID');}
  if(!response.ok){
    const reason=String(payload?.error||'');
    const blockedStatus=Object.freeze({
      gate_c_v020_device_unavailable:'GATE_C_V020_DEVICE_UNAVAILABLE',
      gate_c_v020_device_ambiguous:'GATE_C_V020_DEVICE_AMBIGUOUS',
      gate_c_v020_device_stale:'GATE_C_V020_DEVICE_STALE',
    })[reason];
    if(!blockedStatus)throw new Error('TIGERIQ_GATE_C_V020_REQUEST_FAILED');
    return {status:blockedStatus,httpStatus:response.status};
  }
  if(!payload||payload.ok!==true)throw new Error('TIGERIQ_GATE_C_V020_RESPONSE_INVALID');
  return payload;
}
async function enqueueAndroidWorkerGateCV020(){
  return await coreGateCV020Request('/api/mobile/gate-c/v020/enqueue','POST');
}
async function readAndroidWorkerGateCV020Status(){
  return await coreGateCV020Request('/api/mobile/gate-c/v020/status','GET');
}

async function coreGateCV021Request(path,method='GET'){
  const token=String(process.env.TIGERIQ_CORE_TOKEN||'').trim();
  if(!token)throw new Error('TIGERIQ_GATE_C_V021_CORE_TOKEN_MISSING');
  const port=Number(process.env.TIGERIQ_CORE_PORT||8795);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('TIGERIQ_GATE_C_V021_CORE_PORT_INVALID');
  let response;
  try{
    response=await fetch(`http://127.0.0.1:${port}${path}`,{
      method,
      headers:{authorization:`Bearer ${token}`,accept:'application/json'},
    });
  }catch{
    throw new Error('TIGERIQ_GATE_C_V021_CORE_UNREACHABLE');
  }
  let payload={};
  try{payload=await response.json();}catch{throw new Error('TIGERIQ_GATE_C_V021_RESPONSE_INVALID');}
  if(!response.ok){
    const reason=String(payload?.error||'');
    const blockedStatus=Object.freeze({
      gate_c_v021_device_unavailable:'GATE_C_V021_DEVICE_UNAVAILABLE',
      gate_c_v021_device_ambiguous:'GATE_C_V021_DEVICE_AMBIGUOUS',
      gate_c_v021_device_stale:'GATE_C_V021_DEVICE_STALE',
    })[reason];
    if(!blockedStatus)throw new Error('TIGERIQ_GATE_C_V021_REQUEST_FAILED');
    return {status:blockedStatus,httpStatus:response.status};
  }
  if(!payload||payload.ok!==true)throw new Error('TIGERIQ_GATE_C_V021_RESPONSE_INVALID');
  return payload;
}
async function enqueueAndroidWorkerGateCV021(){
  return await coreGateCV021Request('/api/mobile/gate-c/v021/enqueue','POST');
}
async function readAndroidWorkerGateCV021Status(){
  return await coreGateCV021Request('/api/mobile/gate-c/v021/status','GET');
}

async function readAndroidWorkerLiveV022Status(){
  const token=String(process.env.TIGERIQ_CORE_TOKEN||'').trim();
  if(!token)throw new Error('TIGERIQ_MOBILE_LIVE_V022_CORE_TOKEN_MISSING');
  const port=Number(process.env.TIGERIQ_CORE_PORT||8795);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('TIGERIQ_MOBILE_LIVE_V022_CORE_PORT_INVALID');
  let response;
  try{
    response=await fetch(`http://127.0.0.1:${port}/api/mobile/live/v022/status`,{
      method:'GET',
      headers:{authorization:`Bearer ${token}`,accept:'application/json'},
    });
  }catch{
    throw new Error('TIGERIQ_MOBILE_LIVE_V022_CORE_UNREACHABLE');
  }
  let payload={};
  try{payload=await response.json();}catch{throw new Error('TIGERIQ_MOBILE_LIVE_V022_RESPONSE_INVALID');}
  if(!response.ok){
    const reason=String(payload?.error||'');
    const blockedStatus=Object.freeze({
      mobile_live_v022_device_unavailable:'MOBILE_LIVE_V022_DEVICE_UNAVAILABLE',
      mobile_live_v022_device_ambiguous:'MOBILE_LIVE_V022_DEVICE_AMBIGUOUS',
    })[reason];
    if(!blockedStatus)throw new Error('TIGERIQ_MOBILE_LIVE_V022_REQUEST_FAILED');
    return {status:blockedStatus,httpStatus:response.status,version:'0.22.0-live-worker'};
  }
  if(!payload||payload.ok!==true)throw new Error('TIGERIQ_MOBILE_LIVE_V022_RESPONSE_INVALID');
  return payload;
}

const CORE_UI_RECONCILE_WORKERS=new Set(['NV03','NV04']);
async function boundedLocalJson(url,{method='GET',payload,fetchImpl,httpRequestImpl=httpRequest}={}){
  const parsed=new URL(url);
  if(parsed.protocol!=='http:'||!['127.0.0.1','localhost','::1'].includes(parsed.hostname))throw new Error('TIGERIQ_CORE_UI_RECONCILE_LOOPBACK_ONLY');
  if(![8795,8797,8798].includes(Number(parsed.port)))throw new Error('TIGERIQ_CORE_UI_RECONCILE_PORT_INVALID');
  if(typeof fetchImpl==='function'){
    let response;
    try{
      response=await fetchImpl(parsed.toString(),{
        method,
        headers:payload===undefined?{accept:'application/json'}:{accept:'application/json','content-type':'application/json'},
        body:payload===undefined?undefined:JSON.stringify(payload),
        signal:AbortSignal.timeout(5000),
      });
    }catch(error){
      const code=String(error?.code||error?.cause?.code||'ERROR').replace(/[^A-Z0-9_]/gi,'_').toUpperCase().slice(0,40);
      throw new Error('TIGERIQ_CORE_UI_RECONCILE_TRANSPORT_'+code);
    }
    let data={};
    try{data=await response.json();}catch{throw new Error('TIGERIQ_CORE_UI_RECONCILE_RESPONSE_INVALID');}
    if(!response.ok)throw new Error('TIGERIQ_CORE_UI_RECONCILE_HTTP_'+response.status);
    return data;
  }
  const bodyText=payload===undefined?'':JSON.stringify(payload);
  return await new Promise((resolve,reject)=>{
    let settled=false;
    let req;
    const fail=(code)=>{
      if(settled)return;
      settled=true;
      reject(new Error(code));
    };
    try{
      req=httpRequestImpl(parsed,{
        method,
        headers:payload===undefined
          ?{accept:'application/json'}
          :{accept:'application/json','content-type':'application/json','content-length':Buffer.byteLength(bodyText)},
      },(res)=>{
        const chunks=[];
        let bytes=0;
        res.on('data',(chunk)=>{
          if(settled)return;
          const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
          bytes+=part.length;
          if(bytes>64*1024){
            fail('TIGERIQ_CORE_UI_RECONCILE_RESPONSE_TOO_LARGE');
            req.destroy();
            return;
          }
          chunks.push(part);
        });
        res.on('end',()=>{
          if(settled)return;
          const status=Number(res.statusCode||0);
          let data={};
          try{data=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}
          catch{fail('TIGERIQ_CORE_UI_RECONCILE_RESPONSE_INVALID');return;}
          if(status<200||status>=300){fail('TIGERIQ_CORE_UI_RECONCILE_HTTP_'+status);return;}
          settled=true;
          resolve(data);
        });
      });
      req.setTimeout(5000,()=>{
        fail('TIGERIQ_CORE_UI_RECONCILE_TIMEOUT');
        req.destroy();
      });
      req.on('error',(error)=>{
        const code=String(error?.code||'ERROR').replace(/[^A-Z0-9_]/gi,'_').toUpperCase().slice(0,40);
        fail('TIGERIQ_CORE_UI_RECONCILE_TRANSPORT_'+code);
      });
      if(bodyText)req.write(bodyText);
      req.end();
    }catch{
      fail('TIGERIQ_CORE_UI_RECONCILE_TRANSPORT_SETUP');
    }
  });
}

export async function readCodingIssueStatus(input={},options={}){
  const issueNumber=Number(input?.issueNumber);
  if(!Number.isInteger(issueNumber)||issueNumber<1||issueNumber>999999)throw new Error('TIGERIQ_CODING_ISSUE_NUMBER_INVALID');
  const payload=await boundedLocalJson('http://127.0.0.1:8797/api/issue-status?issue='+issueNumber,{fetchImpl:options?.fetchImpl,httpRequestImpl:options?.httpRequestImpl});
  const objective=payload?.objective&&typeof payload.objective==='object'?payload.objective:{};
  const job=payload?.job&&typeof payload.job==='object'?payload.job:{};
  return {
    status:'CODING_ISSUE_STATUS_READ',issueNumber,
    objectiveId:String(objective.id||''),objectiveStatus:String(objective.status||''),objectiveSummary:String(objective.summary||'').slice(0,2400),
    jobId:String(job.id||''),jobStatus:String(job.status||''),implementer:String(job.implementer||''),reviewer:String(job.reviewer||''),branch:String(job.branch||'').slice(0,180),prNumber:Number(job.prNumber)||null,headSha:String(job.headSha||'').slice(0,64),resultSummary:String(job.resultSummary||'').slice(0,2400),failureMessage:String(job.failureMessage||'').slice(0,1200),
  };
}

export async function readCoreStatus(options={}){
  const payload=await boundedLocalJson('http://127.0.0.1:8795/api/api-doctor-status',{fetchImpl:options?.fetchImpl,httpRequestImpl:options?.httpRequestImpl});
  const core=payload?.core&&typeof payload.core==='object'&&!Array.isArray(payload.core)?payload.core:{};
  const apiDoctor=payload?.apiDoctor&&typeof payload.apiDoctor==='object'&&!Array.isArray(payload.apiDoctor)?payload.apiDoctor:{};
  return {
    status:'CORE_STATUS_READ',
    core:{host:core.host||null,port:Number(core.port)||null,pid:Number(core.pid)||null,uptimeSec:Number(core.uptimeSec)||0,time:core.time||null},
    apiDoctor:{
      lastScanAt:apiDoctor.lastScanAt||null,
      degradedProviders:Array.isArray(apiDoctor.degradedProviders)?apiDoctor.degradedProviders:[],
      actions:Array.isArray(apiDoctor.actions)?apiDoctor.actions:[],
      postRepairValidations24h:Number(apiDoctor.postRepairValidations24h)||0,
    },
  };
}

export async function reconcileCancelledCoreUiJob(input={},options={}){
  const workerId=String(input?.workerId||'').trim().toUpperCase();
  if(!CORE_UI_RECONCILE_WORKERS.has(workerId))throw new Error('TIGERIQ_CORE_UI_RECONCILE_WORKER_INVALID');
  const transport={fetchImpl:options?.fetchImpl,httpRequestImpl:options?.httpRequestImpl};
  const controllerBase='http://127.0.0.1:8798';
  const coreBase='http://127.0.0.1:8795';
  const local=await boundedLocalJson(controllerBase+'/api/utility/workers/'+workerId+'/job/status',transport);
  const active=local?.active&&typeof local.active==='object'&&!Array.isArray(local.active)?local.active:null;
  if(!active)return {status:'CORE_UI_RECONCILE_NO_ACTIVE_JOB',workerId,clearedJobId:null,nextJobId:null};
  const jobId=String(active.jobId||'').trim();
  if(!/^GH-\d+(?:-R[a-f0-9]{12})?$/i.test(jobId))throw new Error('TIGERIQ_CORE_UI_RECONCILE_JOB_ID_INVALID');
  if(String(active.source||'')!=='CORE_UI')throw new Error('TIGERIQ_CORE_UI_RECONCILE_SOURCE_INVALID');
  const projected=await boundedLocalJson(coreBase+'/api/ui-assignment?previousJobId='+encodeURIComponent(jobId),transport);
  const previous=projected?.previousJob&&typeof projected.previousJob==='object'?projected.previousJob:null;
  if(!previous||String(previous.jobId||'')!==jobId)throw new Error('TIGERIQ_CORE_UI_RECONCILE_PREVIOUS_ID_MISMATCH');
  if(String(previous.status||'').toUpperCase()!=='CANCELLED')throw new Error('TIGERIQ_CORE_UI_RECONCILE_SOURCE_NOT_CANCELLED');
  await boundedLocalJson(controllerBase+'/api/utility/workers/'+workerId+'/job',{
    method:'POST',
    payload:{
      jobId,
      stage:'BLOCKED',
      blocker:'SOURCE_JOB_CANCELLED',
      result:'Core UI source is terminal CANCELLED; stale local ledger released for next assignment',
    },
    ...transport,
  });
  const after=await boundedLocalJson(coreBase+'/api/ui-assignment',transport);
  const candidates=Array.isArray(after?.nextJobs)?after.nextJobs:(after?.nextJob?[after.nextJob]:[]);
  const next=candidates.find((item)=>String(item?.workerId||'')===workerId&&item?.executable===true&&String(item?.status||'')==='READY')||null;
  return {
    status:'CORE_UI_CANCELLED_LEDGER_RECONCILED',
    workerId,
    clearedJobId:jobId,
    priorStatus:'CANCELLED',
    localStage:'BLOCKED',
    nextJobId:next?String(next.jobId||''):null,
  };
}


/**
 * #4532 diagnostic only. Never starts Cline, installs packages or runs
 * commands. Presence of binaries is NOT proof of OS/process isolation.
 */
export async function readClineBenchmarkPreflight({lstatImpl=fs.lstat,fetchImpl=fetch,env=process.env}={}){
  const checks=[];
  const candidates=[
    'D:\\OpenClaw\\npm-global\\cline.cmd',
    'D:\\TigerIQ\\Tools\\cline.cmd',
    ...(typeof env.APPDATA==='string'&&env.APPDATA?[win.join(env.APPDATA,'npm','cline.cmd')]:[]),
  ];
  let clineInstalled=false;
  for(const candidate of candidates){
    try{const stat=await lstatImpl(candidate);if(stat.isFile()&&!stat.isSymbolicLink()){clineInstalled=true;break;}}catch{}
  }
  const dockerCandidates=[
    'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe',
    'D:\\TigerIQ\\Tools\\docker.exe',
  ];
  let dockerBinaryDetected=false;
  for(const candidate of dockerCandidates){
    try{const stat=await lstatImpl(candidate);if(stat.isFile()&&!stat.isSymbolicLink()){dockerBinaryDetected=true;break;}}catch{}
  }
  let ollamaAvailable=false,models=[],ollamaCode='OLLAMA_NOT_REACHABLE';
  try{
    const response=await fetchImpl('http://127.0.0.1:11434/api/tags',{method:'GET',signal:AbortSignal.timeout(5000)});
    if(response?.ok){
      const value=await response.json();
      models=(Array.isArray(value?.models)?value.models:[]).slice(0,32)
        .map(x=>({name:String(x?.name||x?.model||'').slice(0,120),digest:String(x?.digest||'').slice(0,128)}));
      ollamaAvailable=true;ollamaCode='OLLAMA_LOCAL_READY';
    }else ollamaCode='OLLAMA_HTTP_'+Number(response?.status||0);
  }catch{}
  let nv09Available=false;
  try{
    const response=await fetchImpl('http://127.0.0.1:8797/health',{method:'GET',signal:AbortSignal.timeout(5000)});
    if(response?.ok){const data=await response.json();nv09Available=data?.ok===true&&String(data?.service||'')==='tigeriq-coding-lane';}
  }catch{}
  checks.push({name:'cline_cli_binary_present',pass:clineInstalled});
  checks.push({name:'docker_binary_present_not_runtime_attested',pass:dockerBinaryDetected});
  checks.push({name:'ollama_loopback',pass:ollamaAvailable});
  checks.push({name:'nv09_coding_lane_loopback',pass:nv09Available});
  return {
    status:'CLINE_BENCHMARK_PREFLIGHT_READ',
    workOrder:4532,
    diagnosticOnly:true,
    clineCliInstalled:clineInstalled,
    dockerBinaryDetected,
    dockerIsolationAttested:false,
    ollamaAvailable,
    ollamaCode,
    installedLocalModels:models,
    nv09CodingLaneOnline:nv09Available,
    checks,
    benchmarkRunAuthorized:false,
    readyForLiveBenchmark:false,
    gate:!clineInstalled?'CLINE_CLI_NOT_INSTALLED_OR_UNDETECTED':
      !ollamaAvailable?'LOCAL_OLLAMA_UNAVAILABLE':
      !nv09Available?'NV09_CODING_LANE_UNAVAILABLE':
      'ISOLATED_EXECUTOR_NOT_ATTESTED',
    cloudApiCalls:0,
    sourceMutations:0,
  };
}

const NV07_OWNER_WINDOWS_USER = 'wdragons12x';
const NV07_AGY_EXE = 'C:\\Users\\wdragons12x\\AppData\\Local\\agy\\bin\\agy.exe';

// Read-only diagnostic in the ACTUAL OpenClaw gateway logon context.
// It cannot create Core authority, configure CLI credentials, or enable NV07 routing.
export function nv07UserSessionPreflightIdentity({ platform, windowsUser } = {}) {
  return platform === 'win32' && String(windowsUser || '').toLowerCase() === NV07_OWNER_WINDOWS_USER;
}

export async function nv07UserSessionPreflight() {
  const windowsUser = os.userInfo().username;
  if (!nv07UserSessionPreflightIdentity({ platform: process.platform, windowsUser })) {
    return { ready: false, reason: 'NV07_WRONG_WINDOWS_LOGON', execution: 'NOT_RUN' };
  }
  try {
    const bin = await fs.stat(NV07_AGY_EXE);
    if (!bin.isFile() || bin.size < 1024 * 1024) {
      return { ready: false, reason: 'NV07_AGY_BINARY_INVALID', execution: 'NOT_RUN' };
    }
    // Model listing does not submit a prompt. Explicitly use the gateway user's
    // own profile variables; never read, return, or copy OAuth/token files.
    const out = await spawnBounded(NV07_AGY_EXE, ['models'], {
      cwd: 'D:\\TigerIQ', timeoutSec: 20,
      extraEnvKeys: ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA'],
    });
    if (out.timedOut) return { ready: false, reason: 'NV07_AGY_MODELS_TIMEOUT', execution: 'READ_ONLY' };
    if (out.exitCode !== 0) return { ready: false, reason: 'NV07_AGY_MODELS_UNAVAILABLE', execution: 'READ_ONLY' };
    const models = String(out.stdout || '').split(/\r?\n/).filter(line =>
      /^\s*[A-Za-z0-9_.:/ -]{2,120}\s*$/.test(line) && /gemini|claude|model/i.test(line)
    ).slice(0, 12).map(line => line.trim());
    return { ready: true, reason: 'NV07_AGY_MODELS_LISTED_IN_OWNER_SESSION',
      execution: 'READ_ONLY', windowsUser: NV07_OWNER_WINDOWS_USER, models };
  } catch {
    return { ready: false, reason: 'NV07_AGY_LOCAL_PREFLIGHT_ERROR', execution: 'NOT_VERIFIED' };
  }
}


export const NV07_CANARY_STATE_DIR = String.raw`D:\TigerIQ\State\NV07`;
export const NV07_CANARY_SANDBOX = String.raw`D:\TigerIQ\State\NV07\proposal-sandbox`;
export const NV07_CANARY_RECEIPT = String.raw`D:\TigerIQ\State\NV07\gateway-read-metadata-once.json`;
const NV07_CANARY_JOB = 'NV07-4783-GW-CANARY';
const NV07_CANARY_SOURCE_SHA = '83078f5c6dfc6a1abb2c14f225c747bb9dee97a8';

// Deliberately separate from S4b Core-lease acceptance. This fixed, single-use
// owner-authorized operation attests the user-session OpenClaw -> agy transport.
// It does not claim a Core resource, approve arbitrary prompts, write source,
// invoke a shell, enable a daemon or activate NV07.
export async function runNv07GatewayReadMetadataCanary() {
  const preflight = await nv07UserSessionPreflight();
  if (preflight.ready !== true) {
    return { accepted: false, state: 'DENIED_NOT_RUN', reason: preflight.reason };
  }
  await fs.mkdir(NV07_CANARY_STATE_DIR, { recursive: true });
  await fs.mkdir(NV07_CANARY_SANDBOX, { recursive: true });
  let handle;
  try {
    handle = await fs.open(NV07_CANARY_RECEIPT, 'wx');
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    // Replays only read the existing durable non-secret receipt.
    try {
      const existing = JSON.parse(await fs.readFile(NV07_CANARY_RECEIPT, 'utf8'));
      return { ...existing, replay: true };
    } catch {
      return { accepted: false, state: 'DENIED_PREVIOUS_ATTEMPT', replay: true };
    }
  }
  const startedAt = new Date().toISOString();
  try {
    await handle.writeFile(JSON.stringify({ schema: 'NV07_GATEWAY_CANARY_V1',
      state: 'STARTED_NOT_ACCEPTED', startedAt }));
    await handle.close();
    const prompt = {
      task: 'READ_METADATA',
      job_id: NV07_CANARY_JOB,
      pinned_source_sha: NV07_CANARY_SOURCE_SHA,
      paths: ['docs/implementation/nv07-proposal.md'],
      rules: [
        'Do not call tools, run terminal commands, or access files or credentials.',
        'Return a structured read-only metadata response with proposed_files exactly []; do not write files or source.',
        'This is a transport canary and does not approve or implement changes.',
      ],
    };
    const args = [
      '-p', JSON.stringify(prompt), '--output-format', 'json',
      '--json-schema', JSON.stringify(NV07_PROPOSAL_SCHEMA),
      '--print-timeout', '45s', '--sandbox',
      '--mode', 'plan', '--disable-slash-commands',
    ];
    const result = await spawnBounded(NV07_AGY_EXE, args, {
      cwd: NV07_CANARY_SANDBOX, timeoutSec: 60,
      extraEnvKeys: ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA'],
    });
    let response = null;
    try { response = JSON.parse(result.stdout || ''); } catch {}
    const valid = result.exitCode === 0 && !result.timedOut
      && response?.status === 'SUCCESS' && !response?.error
      && response?.structured_output?.job_id === NV07_CANARY_JOB
      && Array.isArray(response?.structured_output?.proposed_files)
      && response.structured_output.proposed_files.length === 0;
    const receipt = {
      schema: 'NV07_GATEWAY_CANARY_V1',
      accepted: valid,
      state: valid ? 'GATEWAY_USER_CLI_JSON_VERIFIED_NOT_CORE_LEASE' : 'GATEWAY_CANARY_FAILED',
      reason: valid ? 'NV07_READ_METADATA_TRANSPORT_OK' : 'NV07_READ_METADATA_OUTPUT_OR_PROCESS_DENIED',
      startedAt, completedAt: new Date().toISOString(),
      jobId: NV07_CANARY_JOB, exitCode: result.exitCode,
      timedOut: result.timedOut, sourceSha: NV07_CANARY_SOURCE_SHA,
      outputHash: createHash('sha256').update(result.stdout || '').digest('hex'),
      totalTokens: Number.isSafeInteger(response?.usage?.total_tokens)
        ? response.usage.total_tokens : null,
      coreLeaseVerified: false, nv07Active: false,
    };
    await fs.writeFile(NV07_CANARY_RECEIPT, JSON.stringify(receipt), 'utf8');
    return receipt;
  } catch {
    const receipt = {
      schema: 'NV07_GATEWAY_CANARY_V1', accepted: false,
      state: 'GATEWAY_CANARY_FAILED', reason: 'NV07_NATIVE_CANARY_ERROR',
      startedAt, completedAt: new Date().toISOString(),
      coreLeaseVerified: false, nv07Active: false,
    };
    await fs.writeFile(NV07_CANARY_RECEIPT, JSON.stringify(receipt), 'utf8').catch(() => {});
    return receipt;
  } finally {
    await handle?.close().catch(() => {});
  }
}

// V2 is a NEW one-shot transport job after the separate V1 (failed) receipt.
// Never delete or reinterpret the V1 evidence. Only the Owner-approved
// READ_METADATA action is exposed; this is not a Core lease or NV07 routing.
export const NV07_GATEWAY_V2_JOB = 'NV07-4783-GW-VALIDATED-V2';
export const NV07_GATEWAY_V2_RECEIPT = String.raw`D:\TigerIQ\State\NV07\gateway-read-metadata-v2.json`;
const NV07_GATEWAY_V2_SOURCE = '0da30d00a4d78c35d9f0d6f168474231f9083526';
const NV07_GATEWAY_V2_PATH = 'docs/implementation/nv07-proposal.md';

export function evaluateNv07GatewayV2Proposal({ exitCode = -1, stdout = '', stderr = '', timedOut = false } = {}) {
  const job = { jobId: NV07_GATEWAY_V2_JOB, sourceSha: NV07_GATEWAY_V2_SOURCE };
  const invocation = {
    accepted: true, executionState: 'PREPARED_NOT_RUN',
    jobId: job.jobId, sourceSha: job.sourceSha,
    allowedPaths: [NV07_GATEWAY_V2_PATH],
  };
  const verdict = verifyNv07CliProposal({ job, invocation, exitCode, stdout, stderr, timedOut });
  return Object.freeze({
    accepted: verdict.accepted === true,
    validationCode: String(verdict.code || 'NV07_PROPOSAL_INVALID').slice(0,80),
    proposedFileCount: verdict.accepted === true ? verdict.proposedFiles.length : null,
    riskCount: verdict.accepted === true ? verdict.risks.length : null,
    totalTokens: verdict.accepted === true ? verdict.usage?.total_tokens ?? null : null,
    outputHash: createHash('sha256').update(typeof stdout === 'string' ? stdout : '').digest('hex'),
  });
}

export async function runNv07GatewayReadMetadataV2() {
  const preflight = await nv07UserSessionPreflight();
  if (preflight.ready !== true)
    return { accepted: false, state: 'DENIED_NOT_RUN', reason: preflight.reason };
  await fs.mkdir(NV07_CANARY_STATE_DIR, { recursive: true });
  await fs.mkdir(NV07_CANARY_SANDBOX, { recursive: true });
  let handle;
  try { handle = await fs.open(NV07_GATEWAY_V2_RECEIPT, 'wx'); }
  catch(error) {
    if (error?.code !== 'EEXIST') throw error;
    try {
      const current = JSON.parse(await fs.readFile(NV07_GATEWAY_V2_RECEIPT, 'utf8'));
      return { ...current, replay: true };
    } catch { return { accepted: false, state: 'DENIED_PREVIOUS_V2_ATTEMPT', replay: true }; }
  }
  const startedAt = new Date().toISOString();
  try {
    await handle.writeFile(JSON.stringify({
      schema: 'NV07_GATEWAY_CANARY_V2', state: 'STARTED_NOT_ACCEPTED',
      jobId: NV07_GATEWAY_V2_JOB, startedAt,
    }));
    await handle.close();
    const prompt = {
      task: 'READ_METADATA', job_id: NV07_GATEWAY_V2_JOB,
      pinned_source_sha: NV07_GATEWAY_V2_SOURCE,
      paths: [NV07_GATEWAY_V2_PATH],
      rules: [
        'Return only a structured non-executable proposal using the JSON schema; no tool calls.',
        'Do not read or write files, use a browser or terminal, access secrets or modify Production.',
        'Proposed_files may contain only paths from the allowlist and must never be executed.',
        'Do not claim implementation, CI, commit or PR completion.',
      ],
    };
    const args = [
      '-p', JSON.stringify(prompt), '--output-format', 'json',
      '--json-schema', JSON.stringify(NV07_PROPOSAL_SCHEMA),
      '--print-timeout', '45s', '--sandbox', '--mode', 'plan', '--disable-slash-commands',
    ];
    const result = await spawnBounded(NV07_AGY_EXE, args, {
      cwd: NV07_CANARY_SANDBOX, timeoutSec: 60,
      extraEnvKeys: ['USERPROFILE','APPDATA','LOCALAPPDATA'],
    });
    const validation = evaluateNv07GatewayV2Proposal(result);
    const receipt = {
      schema: 'NV07_GATEWAY_CANARY_V2', accepted: validation.accepted,
      state: validation.accepted ? 'GATEWAY_USER_CLI_JSON_VERIFIED_NOT_CORE_LEASE'
        : 'GATEWAY_CANARY_FAILED',
      reason: validation.accepted ? 'NV07_READ_METADATA_TRANSPORT_OK'
        : validation.validationCode,
      jobId: NV07_GATEWAY_V2_JOB, sourceSha: NV07_GATEWAY_V2_SOURCE,
      startedAt, completedAt: new Date().toISOString(),
      exitCode: result.exitCode, timedOut: result.timedOut,
      proposedFileCount: validation.proposedFileCount, riskCount: validation.riskCount,
      totalTokens: validation.totalTokens, outputHash: validation.outputHash,
      coreLeaseVerified: false, nv07Active: false,
    };
    await fs.writeFile(NV07_GATEWAY_V2_RECEIPT, JSON.stringify(receipt), 'utf8');
    return receipt;
  } catch {
    const receipt = {
      schema: 'NV07_GATEWAY_CANARY_V2', accepted: false,
      state: 'GATEWAY_CANARY_FAILED', reason: 'NV07_V2_NATIVE_ERROR',
      jobId: NV07_GATEWAY_V2_JOB,
      startedAt, completedAt: new Date().toISOString(),
      coreLeaseVerified: false, nv07Active: false,
    };
    await fs.writeFile(NV07_GATEWAY_V2_RECEIPT, JSON.stringify(receipt), 'utf8').catch(()=>{});
    return receipt;
  } finally { await handle?.close().catch(()=>{}); }
}

// V3 is a distinct, owner-authorized one-shot diagnostic for the V2 JSON
// schema rejection. Never reuse/overwrite V1 or V2 receipts, and never log
// model text, stdout, stderr, account identifiers or secrets.
export const NV07_GATEWAY_V3_JOB='NV07-4783-GW-STRUCTURE-V3';
export const NV07_GATEWAY_V3_RECEIPT=String.raw`D:\TigerIQ\State\NV07\gateway-read-metadata-v3.json`;
const NV07_GATEWAY_V3_SOURCE='949c1b6ac3fefa21eea2f0be8505acc60d425d2';
const NV07_GATEWAY_V3_ALLOWPATH='docs/implementation/nv07-proposal.md';
const NV07_GATEWAY_V3_SCHEMA='NV07_GATEWAY_CANARY_V3';

export function evaluateNv07GatewayV3Envelope({exitCode=-1,stdout='',stderr='',timedOut=false}={}){
  let envelope=null;
  try { envelope=JSON.parse(stdout); }catch{}
  const structured=envelope?.structured_output;
  let responseParsed=null;
  if(typeof envelope?.response==='string'){
    try { responseParsed=JSON.parse(envelope.response); }catch{}
  }
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  // diagnostics contain presence/type/shape only; no field values from the model.
  const shape=v=>Object.freeze({
    isObject:object(v),
    hasJobId:typeof v?.job_id==='string',
    jobIdMatches:v?.job_id===NV07_GATEWAY_V3_JOB,
    hasSummary:typeof v?.summary==='string',
    hasFiles:Array.isArray(v?.proposed_files),
    fileCount:Array.isArray(v?.proposed_files)?v.proposed_files.length:null,
    hasRisks:Array.isArray(v?.risks),
    riskCount:Array.isArray(v?.risks)?v.risks.length:null,
  });
  const job={jobId:NV07_GATEWAY_V3_JOB,sourceSha:NV07_GATEWAY_V3_SOURCE};
  const invocation={accepted:true,executionState:'PREPARED_NOT_RUN',
    jobId:job.jobId,sourceSha:job.sourceSha,allowedPaths:[NV07_GATEWAY_V3_ALLOWPATH]};
  const fields=object(structured)?structured:(object(responseParsed)?responseParsed:null);
  const safeEnvelope=object(envelope)?{...envelope,structured_output:fields}:envelope;
  const verdict=verifyNv07CliProposal({
    job,invocation,exitCode,stdout:JSON.stringify(safeEnvelope),stderr,timedOut,
  });
  return Object.freeze({
    accepted:verdict.accepted===true,
    code:String(verdict.code||'NV07_V3_INVALID').slice(0,80),
    source:object(structured)?'structured_output':object(responseParsed)?'response_json':'none',
    topLevelJson:object(envelope),
    statusSuccess:envelope?.status==='SUCCESS',
    structuredShape:shape(structured),
    responseShape:shape(responseParsed),
    proposedFileCount:verdict.accepted===true?verdict.proposedFiles.length:null,
    totalTokens:Number.isSafeInteger(envelope?.usage?.total_tokens)?envelope.usage.total_tokens:null,
    outputHash:createHash('sha256').update(typeof stdout==='string'?stdout:'').digest('hex'),
  });
}

export async function runNv07GatewayReadMetadataV3(){
  const preflight=await nv07UserSessionPreflight();
  if(preflight.ready!==true)return{accepted:false,state:'DENIED_NOT_RUN',reason:preflight.reason};
  await fs.mkdir(NV07_CANARY_STATE_DIR,{recursive:true});
  await fs.mkdir(NV07_CANARY_SANDBOX,{recursive:true});
  let handle;
  try{handle=await fs.open(NV07_GATEWAY_V3_RECEIPT,'wx');}
  catch(error){
    if(error?.code!=='EEXIST')throw error;
    try{return{...JSON.parse(await fs.readFile(NV07_GATEWAY_V3_RECEIPT,'utf8')),replay:true};}
    catch{return{accepted:false,state:'DENIED_PREVIOUS_V3_ATTEMPT',replay:true};}
  }
  const startedAt=new Date().toISOString();
  try{
    await handle.writeFile(JSON.stringify({
      schema:NV07_GATEWAY_V3_SCHEMA,state:'STARTED_NOT_ACCEPTED',
      jobId:NV07_GATEWAY_V3_JOB,startedAt,
    }));
    await handle.close();
    const prompt=[
      'READ_METADATA transport check, no tools, no file reads/writes, no source changes.',
      'Return exactly one JSON object in the provided schema.',
      'Set job_id to exactly '+NV07_GATEWAY_V3_JOB+'.',
      'Set summary to a short nonempty description of a read-only proposal.',
      'Set proposed_files to [] (no modifications or file writes).',
      'Set risks to ["No implementation performed"].',
      'Do not include any extra fields. Use no shell, browser, credentials or Production.',
    ].join(' ');
    // '-p' LAST: protects the print-mode argument contract of agy 1.3.x.
    const args=['--output-format','json','--json-schema',JSON.stringify(NV07_PROPOSAL_SCHEMA),
      '--print-timeout','45s','--sandbox','--mode','plan',
      '--disable-slash-commands','-p',prompt];
    const result=await spawnBounded(NV07_AGY_EXE,args,{
      cwd:NV07_CANARY_SANDBOX,timeoutSec:60,
      extraEnvKeys:['USERPROFILE','APPDATA','LOCALAPPDATA'],
    });
    const v=evaluateNv07GatewayV3Envelope(result);
    const receipt={
      schema:NV07_GATEWAY_V3_SCHEMA,accepted:v.accepted,
      state:v.accepted?'GATEWAY_USER_CLI_JSON_VERIFIED_NOT_CORE_LEASE':'GATEWAY_CANARY_FAILED',
      reason:v.accepted?'NV07_READ_METADATA_TRANSPORT_OK':v.code,
      startedAt,completedAt:new Date().toISOString(),
      jobId:NV07_GATEWAY_V3_JOB,sourceSha:NV07_GATEWAY_V3_SOURCE,
      exitCode:result.exitCode,timedOut:result.timedOut,
      evidenceSource:v.source,topLevelJson:v.topLevelJson,
      statusSuccess:v.statusSuccess,structuredShape:v.structuredShape,
      responseShape:v.responseShape,
      proposedFileCount:v.proposedFileCount,totalTokens:v.totalTokens,
      outputHash:v.outputHash,coreLeaseVerified:false,nv07Active:false,
    };
    await fs.writeFile(NV07_GATEWAY_V3_RECEIPT,JSON.stringify(receipt),'utf8');
    return receipt;
  }catch{
    const receipt={schema:NV07_GATEWAY_V3_SCHEMA,accepted:false,
      state:'GATEWAY_CANARY_FAILED',reason:'NV07_V3_NATIVE_ERROR',
      startedAt,completedAt:new Date().toISOString(),
      coreLeaseVerified:false,nv07Active:false};
    await fs.writeFile(NV07_GATEWAY_V3_RECEIPT,JSON.stringify(receipt),'utf8').catch(()=>{});
    return receipt;
  }finally{await handle?.close().catch(()=>{});}
}

export async function executePcAction(input, options = {}) {
  const started = Date.now();
  const action = String(input?.action || '');
  let data;
  if (action === 'shell_exec') {
    data = await runShell(input || {});
  } else if (action === 'nv07_native_session_probe') {
    data = await probeNv07NativeUserSession();
  } else if (action === 'nv07_preflight') {
    data = await nv07UserSessionPreflight();
  } else if (action === 'nv07_read_metadata_canary') {
    data = await runNv07GatewayReadMetadataCanary();
  } else if (action === 'nv07_read_metadata_canary_v2') {
    data = await runNv07GatewayReadMetadataV2();
  } else if (action === 'nv07_read_metadata_canary_v3') {
    data = await runNv07GatewayReadMetadataV3();
  } else if (action === 'authenticode_signer_inventory') {
    data = await readAuthenticodeSignerInventory();
  } else if (action === 'task_list') {
    data = await listTigerIQTasks();
  } else if (action === 'android_worker_release_build') {
    data = await buildAndroidWorkerStableRelease();
  } else if (action === 'android_worker_sign_v020_ci_artifact') {
    data = await signAndroidWorkerV020CiArtifact();
  } else if (action === 'android_worker_sign_v021_ci_artifact') {
    data = await signAndroidWorkerV021CiArtifact();
  } else if (action === 'android_worker_sign_current_ci_artifact') {
    data = await signAndroidWorkerCurrentCiArtifact();
  } else if (action === 'android_worker_sign_v020_user_context') {
    data = await signAndroidWorkerV020UserContext();
  } else if (action === 'android_worker_grant_v020_signer_read_acl') {
    data = await grantAndroidWorkerV020SignerReadAcl();
  } else if (action === 'android_worker_export_v020_signed_apk_chunk') {
    data = await exportAndroidWorkerV020SignedApkChunk(input || {});
  } else if (action === 'android_worker_publish_v020_manifest') {
    data = await publishAndroidWorkerV020Manifest();
  } else if (action === 'android_worker_export_v021_signed_apk_chunk') {
    data = await exportAndroidWorkerV021SignedApkChunk(input || {});
  } else if (action === 'android_worker_publish_v021_manifest') {
    data = await publishAndroidWorkerV021Manifest(input || {});
  } else if (action === 'android_worker_export_current_signed_apk_chunk') {
    data = await exportAndroidWorkerCurrentSignedApkChunk(input || {});
  } else if (action === 'android_worker_publish_current_manifest') {
    data = await publishAndroidWorkerCurrentManifest(input || {});
  } else if (action === 'android_worker_gate_c_v020_enqueue_10') {
    data = await enqueueAndroidWorkerGateCV020();
  } else if (action === 'android_worker_gate_c_v020_status') {
    data = await readAndroidWorkerGateCV020Status();
  } else if (action === 'android_worker_gate_c_v021_enqueue_10') {
    data = await enqueueAndroidWorkerGateCV021();
  } else if (action === 'android_worker_gate_c_v021_status') {
    data = await readAndroidWorkerGateCV021Status();
  } else if (action === 'android_worker_live_v022_status') {
    data = await readAndroidWorkerLiveV022Status();
  } else if (action === 'coding_issue_status_read') {
    data = await readCodingIssueStatus(input || {}, { fetchImpl: options?.fetchImpl, httpRequestImpl: options?.httpRequestImpl });
  } else if (action === 'core_status_read') {
    data = await readCoreStatus({ fetchImpl: options?.fetchImpl, httpRequestImpl: options?.httpRequestImpl });
  } else if (action === 'ollama_status_read') {
    data = await readOllamaStatus({ fetchImpl: options?.fetchImpl || fetch });
  } else if (action === 'cline_benchmark_preflight') {
    data = await readClineBenchmarkPreflight({ fetchImpl: options?.fetchImpl || fetch });
  } else if (action === 'chrome_ui_reconcile_cancelled_job') {
    data = await reconcileCancelledCoreUiJob(input || {}, { fetchImpl: options?.fetchImpl });
  } else if (action === 'tigeriq_live_3150_production_deploy') {
    data = await deployTigerIQLive3150(input || {});
  } else if (['task_status', 'task_start', 'task_stop', 'task_restart'].includes(action)) {
    data = await runTaskAction(action, input?.taskName);
  } else if (action === 'process_list') {
    data = await spawnBounded('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeoutSec: 15 });
  } else if (action === 'tcp_probe') {
    data = await tcpProbe(input?.host, input?.port);
  } else if (action === 'file_read') {
    data = await readTextFile(input?.path);
  } else if (action === 'file_write') {
    data = await writeTextFile(input?.path, input?.content);
  } else if (action === 'cli_anything_writer_create') {
    data = await runCliAnythingWriter(input?.request, options?.writerOptions || {});
  } else if (action === 'file_list') {
    data = await listPath(input?.path);
  } else if (action === 'file_stat') {
    data = await statPath(input?.path);
  } else if (PAD_UI_ACTIONS.includes(action)) {
    data = await executePadUiAction(input || {});
  } else {
    throw new Error('TIGERIQ_PC_ACTION_NOT_ALLOWED');
  }
  return {
    ok: true,
    action,
    target: 'pc01-local',
    elapsedMs: Date.now() - started,
    data,
    evidence: {
      transport: 'local-process',
      shell: action === 'shell_exec',
      shellMode: action === 'shell_exec' ? 'strict-allowlist' : 'none',
      fileAccess: action.startsWith('file_'),
      cliAnythingWriter: action === 'cli_anything_writer_create',
      allowedRoots: PC_OPERATOR_ROOTS,
      inheritedSecretEnvironment: false,
      destructiveDelete: false,
      taskListReadOnly: action === 'task_list',
      authenticodeSignerInventoryReadOnly: action === 'authenticode_signer_inventory',
      androidReleaseBuild: ['android_worker_release_build','android_worker_sign_current_ci_artifact','android_worker_sign_v020_ci_artifact','android_worker_sign_v020_user_context','android_worker_sign_v021_ci_artifact'].includes(action),
      userContextSigner: ['android_worker_sign_current_ci_artifact','android_worker_sign_v020_user_context','android_worker_sign_v021_ci_artifact'].includes(action),
      signerAclBootstrap: action === 'android_worker_grant_v020_signer_read_acl',
      signedApkExport: ['android_worker_export_v020_signed_apk_chunk','android_worker_export_v021_signed_apk_chunk','android_worker_export_current_signed_apk_chunk'].includes(action),
      androidReleaseManifestPublish: ['android_worker_publish_v020_manifest','android_worker_publish_v021_manifest','android_worker_publish_current_manifest'].includes(action),
      androidGateCV020: ['android_worker_gate_c_v020_enqueue_10','android_worker_gate_c_v020_status'].includes(action),
      androidGateCV021: ['android_worker_gate_c_v021_enqueue_10','android_worker_gate_c_v021_status'].includes(action),
      androidLiveV022Status: action === 'android_worker_live_v022_status',
      coreUiCancelledReconcile: action === 'chrome_ui_reconcile_cancelled_job',
      taskListScope: action === 'task_list' ? 'TigerIQ only' : 'none',
      writeRoots: PC_WRITE_ROOTS,
      sourceWriteBlocked: true,
      sensitivePathsBlocked: true,
      productionMutationBlocked: action !== 'tigeriq_live_3150_production_deploy',
      productionMutationScope: action === 'tigeriq_live_3150_production_deploy' ? 'TigerIQ LIVE exact-SHA one-shot under validated release authority' : 'none',
      interactiveUiBroker: PAD_UI_ACTIONS.includes(action),
      interactiveUiScope: PAD_UI_ACTIONS.includes(action) ? 'Agent Desktop via existing Windows interactive broker' : 'none',
      arbitraryCoordinates: false,
    },
  };
}
