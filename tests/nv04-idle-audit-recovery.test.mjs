import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNv04IdleAuditResult } from '../apps/tigeriq-core/nv04-idle-audit.mjs';

test('NV04 Idle Audit parser handles CRLF, code fences, multi-line FINDINGS_JSON, and +/-2 line whitespace normalization', () => {
  const packet = {
    sha: 'a'.repeat(40),
    slot: '20261207T00',
    files: [
      {
        path: 'apps/tigeriq-core/core-ui-assignment.mjs',
        source: 'line1\n  const x = doSomething(a, b);\nline3\n',
      },
    ],
  };
  const raw = [
    '```text',
    'NV04_IDLE_AUDIT_RESULT_V1',
    `SOURCE_SHA=${'a'.repeat(40)}`,
    'AUDIT_SLOT=20261207T00',
    'FINDINGS_JSON=[',
    '  {',
    '    "path": "apps/tigeriq-core/core-ui-assignment.mjs",',
    '    "line": 2,',
    '    "quote": "const x = doSomething(a, b);",',
    '    "description": "Potential unguarded call without null check",',
    '    "repro": "Call handler with null argument and inspect error",',
    '    "severity": "P2"',
    '  }',
    ']',
    '```',
  ].join('\r\n');

  const res = parseNv04IdleAuditResult(raw, packet);
  assert.equal(res.accepted, true);
  assert.equal(res.findings.length, 1);
  assert.equal(res.findings[0].path, 'apps/tigeriq-core/core-ui-assignment.mjs');
});
