import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const DEFAULT_TELEMETRY_LOG = process.env.TIGERIQ_TOKEN_TELEMETRY_LOG
  || 'D:\\TigerIQ\\State\\token-telemetry.jsonl';
const DEFAULT_MAX_RING = 500;
const CHARS_PER_TOKEN = 3.6;

const telemetryRing = [];
const observedMcpSessions = new Map();

/**
 * Deterministic UTF-8 token estimator for mixed EN/VI text and JSON payloads.
 * Used as fallback when a provider omits native usage counts, or for overhead accounting.
 */
export function estimateTokens(value) {
  if (value == null) return 0;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return 0;
  return Math.max(1, Math.ceil(Buffer.byteLength(text, 'utf8') / CHARS_PER_TOKEN));
}

/**
 * Extracts normalized token counts from OpenAI-compatible or Ollama responses,
 * falling back to deterministic estimation when provider usage is absent.
 */
export function extractUsageTokens(body, promptText = '', outputText = '') {
  const usage = body?.usage && typeof body.usage === 'object' ? body.usage : null;
  const promptNative = Number(usage?.prompt_tokens ?? usage?.input_tokens ?? body?.prompt_eval_count);
  const completionNative = Number(usage?.completion_tokens ?? usage?.output_tokens ?? body?.eval_count);
  const totalNative = Number(usage?.total_tokens);

  if (Number.isFinite(promptNative) && promptNative >= 0 && Number.isFinite(completionNative) && completionNative >= 0) {
    const total = Number.isFinite(totalNative) && totalNative >= promptNative + completionNative
      ? totalNative
      : promptNative + completionNative;
    return {
      promptTokens: Math.trunc(promptNative),
      completionTokens: Math.trunc(completionNative),
      totalTokens: Math.trunc(total),
      usageSource: 'provider_usage',
    };
  }

  const promptTokens = estimateTokens(promptText);
  const completionTokens = estimateTokens(outputText);
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    usageSource: 'estimated',
  };
}

const MANDATORY_RULE_RE = /\b(must|never|always|required|fail[- ]closed|hard[- ]gate|do not|cannot|bắt buộc|cấm|không được|tuyệt đối)\b/i;

/**
 * Compresses a SKILL.md into a bounded micro-skill summary while preserving
 * all mandatory safety/gate rules intact (never dropping mandatory invariants).
 */
export function compactMicroSkillContent(skill, rawContent, maxChars = 420) {
  const cap = Math.max(160, Number(maxChars) || 420);
  const id = String(skill?.id || 'skill');
  const version = String(skill?.version || 'unknown');
  const summary = String(skill?.summary || '').replace(/\s+/g, ' ').trim();
  const target = skill?.target ? `target=${skill.target}` : '';

  const lines = String(rawContent || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 6 && !line.startsWith('#'));

  const mandatoryRules = [];
  const advisoryBullets = [];
  const seen = new Set();

  for (const line of lines) {
    const normalized = line.replace(/^([-*]|\d+\.)\s+/, '- ').replace(/\s+/g, ' ');
    if (seen.has(normalized)) continue;
    if (MANDATORY_RULE_RE.test(normalized)) {
      seen.add(normalized);
      mandatoryRules.push(normalized.startsWith('- ') ? normalized : `- ${normalized}`);
    } else if (/^([-*]|\d+\.)\s+/.test(line) && advisoryBullets.length < 3) {
      seen.add(normalized);
      advisoryBullets.push(normalized);
    }
  }

  const header = `[MICRO-SKILL ${id} v${version}${target ? ` | ${target}` : ''}]`;
  const mandatoryBlock = [header, ...(summary ? [summary] : []), ...mandatoryRules].join('\n');
  if (!advisoryBullets.length || mandatoryBlock.length >= cap) {
    return mandatoryBlock;
  }

  const parts = [mandatoryBlock];
  let currentLen = mandatoryBlock.length;
  for (const bullet of advisoryBullets) {
    if (currentLen + 1 + bullet.length > cap) break;
    parts.push(bullet);
    currentLen += 1 + bullet.length;
  }
  return parts.join('\n');
}

/**
 * Caveman-style prompt compaction: removes redundant filler phrases and excess
 * whitespace while preserving identifiers, paths, gates, and JSON schemas intact.
 */
export function cavemanCompactPrompt(promptText) {
  const raw = String(promptText ?? '');
  if (!raw.trim()) return '';
  return raw
    .replace(/\r/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\b(Please note that|It is important to remember that|Make sure that you|In order to)\s+/gi, '')
    .replace(/\b(Vui lòng lưu ý rằng|Hãy đảm bảo rằng|Để có thể)\s+/gi, '')
    .trim();
}

/**
 * Records a token telemetry event into memory and optional JSONL log (non-blocking).
 */
export function recordTokenEvent(event, options = {}) {
  if (!event || typeof event !== 'object') return null;
  const entry = {
    ts: new Date().toISOString(),
    lane: String(event.lane || 'core'),
    model: String(event.model || 'unknown'),
    provider: String(event.provider || 'unknown'),
    workOrder: event.workOrder ? String(event.workOrder) : null,
    mode: String(event.mode || 'baseline'),
    promptTokens: Math.max(0, Math.trunc(Number(event.promptTokens) || 0)),
    completionTokens: Math.max(0, Math.trunc(Number(event.completionTokens) || 0)),
    overheadTokens: Math.max(0, Math.trunc(Number(event.overheadTokens) || 0)),
    totalTokens: Math.max(0, Math.trunc(Number(event.totalTokens) || 0)),
    usageSource: String(event.usageSource || 'estimated'),
    accepted: typeof event.accepted === 'boolean' ? event.accepted : null,
  };
  if (entry.totalTokens === 0 && (entry.promptTokens > 0 || entry.completionTokens > 0)) {
    entry.totalTokens = entry.promptTokens + entry.completionTokens + entry.overheadTokens;
  }

  telemetryRing.push(entry);
  if (telemetryRing.length > DEFAULT_MAX_RING) telemetryRing.shift();

  const logPath = options.logPath ?? (process.env.TIGERIQ_DISABLE_TOKEN_LOG ? null : DEFAULT_TELEMETRY_LOG);
  if (logPath) {
    try {
      mkdirSync(dirname(logPath), { recursive: true });
      appendFileSync(logPath, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      // Telemetry persistence must never break Core execution.
    }
  }
  return entry;
}

/**
 * Summarizes recorded token events from memory (and optionally disk log).
 */
export function getTokenTelemetrySummary(options = {}) {
  let events = telemetryRing.slice();
  const logPath = options.logPath;
  if (logPath && existsSync(logPath)) {
    try {
      const lines = readFileSync(logPath, 'utf8').split('\n').filter(Boolean).slice(-DEFAULT_MAX_RING);
      events = lines.map((line) => JSON.parse(line));
    } catch {
      // Fall back to in-memory ring.
    }
  }
  const byMode = {};
  for (const ev of events) {
    const bucket = byMode[ev.mode] || (byMode[ev.mode] = { count: 0, totalTokens: 0, promptTokens: 0, completionTokens: 0, overheadTokens: 0 });
    bucket.count += 1;
    bucket.totalTokens += ev.totalTokens;
    bucket.promptTokens += ev.promptTokens;
    bucket.completionTokens += ev.completionTokens;
    bucket.overheadTokens += ev.overheadTokens;
  }
  return {
    schema: 'TIGERIQ_TOKEN_TELEMETRY_V1',
    eventCount: events.length,
    byMode,
    recent: events.slice(-10),
  };
}

/**
 * Observation-only MCP tool call tracker. Never hides, blocks, or mutates any tool.
 */
export function observeMcpToolCall({ toolName, sessionId = 'default', catalogRevision = 'pc-operator-v1', argsBytes = 0, resultBytes = 0 } = {}) {
  if (!toolName) return null;
  const key = `${catalogRevision}::${sessionId}`;
  const existing = observedMcpSessions.get(key) || {
    id: String(sessionId),
    catalogRevision: String(catalogRevision),
    used: new Set(),
    calls: 0,
    argsBytes: 0,
    resultBytes: 0,
    firstSeenAt: new Date().toISOString(),
  };
  existing.used.add(String(toolName));
  existing.calls += 1;
  existing.argsBytes += Math.max(0, Number(argsBytes) || 0);
  existing.resultBytes += Math.max(0, Number(resultBytes) || 0);
  existing.lastSeenAt = new Date().toISOString();
  observedMcpSessions.set(key, existing);
  if (observedMcpSessions.size > 200) {
    const oldestKey = observedMcpSessions.keys().next().value;
    observedMcpSessions.delete(oldestKey);
  }
  return existing;
}

/**
 * Evaluates unused optional tools in observation-only mode.
 * Requires >= 5 distinct observed sessions on the same catalogRevision before advising candidates.
 */
export function getObservationToolPruningReport({ catalog = [], catalogRevision = 'pc-operator-v1', sessions = null, minSessions = 5 } = {}) {
  const requiredSet = new Set([
    'core_status', 'work_order_status', 'evidence_record', 'file_read', 'file_list', 'test_run', 'spec_gate_verify',
  ]);
  const normalizedCatalog = catalog.map((item) => (typeof item === 'string'
    ? { id: item, required: requiredSet.has(item), optional: !requiredSet.has(item) }
    : item));

  const sessionList = Array.isArray(sessions)
    ? sessions
    : Array.from(observedMcpSessions.values())
        .filter((s) => s.catalogRevision === catalogRevision)
        .map((s) => ({ id: s.id, used: Array.from(s.used), calls: s.calls }));

  const used = new Set();
  for (const s of sessionList) {
    for (const id of s.used || []) used.add(id);
  }
  const eligible = sessionList.length >= minSessions;
  const prunableCandidates = eligible
    ? normalizedCatalog.filter((t) => t.optional && !t.required && !used.has(t.id)).map((t) => t.id).sort()
    : [];

  return {
    mode: 'OBSERVATION_ONLY',
    catalogRevision,
    observedSessions: sessionList.length,
    minSessions,
    eligible,
    usedTools: Array.from(used).sort(),
    prunableCandidates,
  };
}

/**
 * Evaluates >= 20 paired baseline vs candidate receipts using strict TokenEconomizer invariants.
 */
export function evaluatePairedAB(pairs, minPairs = 20) {
  if (!Array.isArray(pairs) || !Number.isSafeInteger(minPairs) || minPairs < 20) return { status: 'INVALID' };
  const ids = new Set();
  const receipts = new Set();
  let baseline = 0;
  let candidate = 0;
  let baseAccepted = 0;
  let candidateAccepted = 0;
  let regressions = 0;
  let providerVerifiedPairs = 0;
  let estimatedPairs = 0;

  for (const p of pairs) {
    if (!p || typeof p.id !== 'string' || !p.id.trim() || ids.has(p.id) || !p.workload || !p.model || !p.catalogRevision || !p.acceptanceRevision) {
      return { status: 'INVALID' };
    }
    ids.add(p.id);
    const a = p.baseline;
    const b = p.candidate;
    for (const x of [a, b]) {
      if (!x || x.verified !== true || typeof x.evidenceRef !== 'string' || !x.evidenceRef.trim()
          || !Number.isSafeInteger(x.totalTokens) || x.totalTokens < 0 || x.includesOverhead !== true
          || typeof x.accepted !== 'boolean' || x.scopeViolation !== false || x.paidCost !== false) {
        return { status: 'INVALID' };
      }
      if (receipts.has(x.evidenceRef) || x.workload !== p.workload || x.model !== p.model
          || x.catalogRevision !== p.catalogRevision || x.acceptanceRevision !== p.acceptanceRevision) {
        return { status: 'INVALID' };
      }
      receipts.add(x.evidenceRef);
    }
    if (a.usageSource === 'provider_usage' && b.usageSource === 'provider_usage') providerVerifiedPairs += 1;
    else estimatedPairs += 1;
    baseline += a.totalTokens;
    candidate += b.totalTokens;
    if (!Number.isSafeInteger(baseline) || !Number.isSafeInteger(candidate)) return { status: 'INVALID' };
    baseAccepted += Number(a.accepted);
    candidateAccepted += Number(b.accepted);
    regressions += Number(a.accepted && !b.accepted);
  }
  if (pairs.length < minPairs || !baseAccepted || !candidateAccepted || !baseline) return { status: 'INSUFFICIENT' };
  const baselinePerAccepted = baseline / baseAccepted;
  const candidatePerAccepted = candidate / candidateAccepted;
  const saving = 1 - candidatePerAccepted / baselinePerAccepted;
  const savingKind = estimatedPairs === 0
    ? 'MEASURED_PROVIDER_TOKENS'
    : (providerVerifiedPairs === 0 ? 'ESTIMATED_PAYLOAD_TOKENS' : 'MIXED');
  return {
    status: regressions === 0 && candidateAccepted >= baseAccepted && saving >= 0.15 ? 'TARGET_MET' : 'TARGET_NOT_MET',
    savingKind,
    estimatedOnly: providerVerifiedPairs === 0,
    providerVerifiedPairs,
    estimatedPairs,
    pairs: pairs.length,
    baseAccepted,
    candidateAccepted,
    regressions,
    baselineTotalTokens: baseline,
    candidateTotalTokens: candidate,
    baselinePerAccepted,
    candidatePerAccepted,
    saving,
  };
}
