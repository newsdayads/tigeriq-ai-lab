import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHumanWorkPrompt, resolveV73Role } from '../apps/chrome-controller/human-work-prompt.mjs';

test('resolveV73Role assigns NV02 as primary Coder, NV03 as QA Reviewer, and NV04 as Read-Only Auditor', () => {
  assert.equal(resolveV73Role('NV02', 5999), 'CODER_EXECUTOR');
  assert.equal(resolveV73Role('NV02', 5935), 'CODER_EXECUTOR');
  assert.equal(resolveV73Role('NV02', 5999, 5995), 'INDEPENDENT_REVIEWER_QA');
  assert.equal(resolveV73Role('NV03', 5999), 'INDEPENDENT_REVIEWER_QA');
  assert.equal(resolveV73Role('NV03', 5935), 'INDEPENDENT_REVIEWER_QA');
  assert.equal(resolveV73Role('NV04', 5999), 'READ_ONLY_AUDITOR');
});

test('buildHumanWorkPrompt generates human-like task, self-questioning, unblock, and ACTIVE skill context', () => {
  const nv02New = buildHumanWorkPrompt({
    workerId: 'NV02',
    mode: 'NEW_TASK',
    issueNumber: 5990,
    title: 'Fix Core routing SPEC TDD',
    nextStep: 'Create PR and verify tests',
  });
  assert.match(nv02New, /NV02 — Là AI Coder chính thức thay thế anh Sơn/);
  assert.match(nv02New, /tự chất vấn 3 điểm/);
  assert.match(nv02New, /Skills ACTIVE áp dụng:/);

  const nv03Qa = buildHumanWorkPrompt({
    workerId: 'NV03',
    mode: 'NEW_TASK',
    prNumber: 5991,
    issueNumber: 5990,
    title: 'Code review PR 5991',
  });
  assert.match(nv03Qa, /NV03 — Kiểm duyệt độc lập \/ QA cho PR #5991/);

  const nv04Audit = buildHumanWorkPrompt({
    workerId: 'NV04',
    mode: 'NEW_TASK',
    title: 'Audit backlog P1-P5',
  });
  assert.match(nv04Audit, /NV04 — Kiểm toán \/ Nghiên cứu độc lập/);

  const unblock = buildHumanWorkPrompt({ workerId: 'NV02', mode: 'UNBLOCK', issueNumber: 5935 });
  assert.match(unblock, /Khoan dừng: chỉ đúng 1 nút thắt kỹ thuật/);
});
