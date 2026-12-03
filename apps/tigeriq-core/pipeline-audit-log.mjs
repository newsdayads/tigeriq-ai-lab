import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_LOG_PATH = process.env.TIGERIQ_PIPELINE_AUDIT_LOG || 'D:\\TigerIQ\\Logs\\Core24x7\\pipeline-events.jsonl';
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_EVENTS = new Set([
  'scan',
  'reject',
  'manager_decision',
  'assignment',
  'claim',
  'execution',
  'retry',
  'qa',
  'release',
  'handoff',
]);

export function redactSensitiveText(value) {
  let text = String(value ?? '');
  text = text.replace(/\b(gh[pousr]_[A-Za-z0-9_]{12,}|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]+)\b/gi, '[REDACTED]');
  text = text.replace(/((?:token|secret|password|api_?key|authorization)\s*[:=]\s*)([^\s,;]+)/gi, '$1[REDACTED]');
  return text;
}

export function formatPipelineAuditEntry(input = {}) {
  const event = ALLOWED_EVENTS.has(String(input.event || '').toLowerCase())
    ? String(input.event).toLowerCase()
    : 'execution';
  return {
    timestamp: input.timestamp || new Date().toISOString(),
    event,
    workOrder: input.workOrder != null ? Number(input.workOrder) || String(input.workOrder) : null,
    objectiveId: input.objectiveId ? String(input.objectiveId) : null,
    jobId: input.jobId ? String(input.jobId) : null,
    employeeId: input.employeeId ? String(input.employeeId) : null,
    model: input.model ? String(input.model) : null,
    durationMs: Number.isFinite(Number(input.durationMs)) ? Number(input.durationMs) : null,
    cost: Number.isFinite(Number(input.cost)) ? Number(input.cost) : 0,
    reason: input.reason ? redactSensitiveText(input.reason).slice(0, 500) : null,
    evidenceId: input.evidenceId ? String(input.evidenceId) : null,
  };
}

export function writePipelineAuditLog(input = {}, { logPath = DEFAULT_LOG_PATH, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const entry = formatPipelineAuditEntry(input);
  try {
    const dir = path.dirname(logPath);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(logPath)) {
      const stat = fs.statSync(logPath);
      if (stat.size >= maxBytes) {
        const rotated = `${logPath}.1`;
        try { if (fs.existsSync(rotated)) fs.unlinkSync(rotated); } catch {}
        fs.renameSync(logPath, rotated);
      }
    }
    fs.appendFileSync(logPath, JSON.stringify(entry) + '\n', 'utf8');
  } catch {}
  return entry;
}
