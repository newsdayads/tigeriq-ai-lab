import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatPipelineAuditEntry, redactSensitiveText, writePipelineAuditLog } from '../apps/tigeriq-core/pipeline-audit-log.mjs';

test('redactSensitiveText masks tokens, keys, and bearer secrets', () => {
  const raw = 'token=abc123secret Bearer eyJhbGciOiJIUzI1NiJ9.payload ghp_1234567890abcdef sk-proj1234567890';
  const cleaned = redactSensitiveText(raw);
  assert.doesNotMatch(cleaned, /abc123secret|eyJhbGciOiJIUzI1NiJ9|ghp_1234567890abcdef|sk-proj1234567890/);
  assert.match(cleaned, /\[REDACTED\]/);
});

test('writePipelineAuditLog writes JSONL with required fields and rotates at maxBytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tigeriq-audit-log-'));
  const logPath = path.join(dir, 'pipeline-events.jsonl');
  const e1 = writePipelineAuditLog({
    event: 'scan',
    workOrder: 5827,
    objectiveId: 'OBJ-1',
    jobId: 'JOB-1',
    employeeId: 'NV09',
    model: 'tiel-coder-35b-a3b-ud-iq3-xxs',
    durationMs: 1200,
    cost: 0,
    reason: 'RESOURCE_RECOVERED',
    evidenceId: 'EV-1',
  }, { logPath, maxBytes: 220 });
  assert.equal(e1.workOrder, 5827);
  assert.equal(e1.cost, 0);
  writePipelineAuditLog({ event: 'assignment', workOrder: 5853, employeeId: 'NV06', reason: 'ASSIGNED' }, { logPath, maxBytes: 220 });
  assert.ok(fs.existsSync(logPath));
  assert.ok(fs.existsSync(`${logPath}.1`));
  const parsed = formatPipelineAuditEntry({ event: 'qa', workOrder: 5814 });
  assert.equal(parsed.event, 'qa');
  assert.equal(parsed.workOrder, 5814);
  fs.rmSync(dir, { recursive: true, force: true });
});
