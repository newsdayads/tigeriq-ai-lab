import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHumanWorkPrompt, resolveV73Role } from '../apps/chrome-controller/human-work-prompt.mjs';

test('resolveV73Role follows Registry V73 for new vs grandfathered Work Orders', () => {
  assert.equal(resolveV73Role('NV03', 5999), 'CODER_EXECUTOR');
  assert.equal(resolveV73Role('NV02', 5999), 'INDEPENDENT_REVIEWER_QA');
  assert.equal(resolveV73Role('NV02', 5935), 'CODER_EXECUTOR');
  assert.equal(resolveV73Role('NV03', 5935), 'INDEPENDENT_REVIEWER_QA');
  assert.equal(resolveV73Role('NV04', 5999), 'READ_ONLY_AUDITOR');
});

test('buildHumanWorkPrompt generates human-like task, self-questioning, unblock, and ACTIVE skill context', () => {
  const nv03New = buildHumanWorkPrompt({
    workerId: 'NV03',
    mode: 'NEW_TASK',
    issueNumber: 5990,
    title: 'Fix Core routing SPEC TDD',
    nextStep: 'Create PR and verify tests',
  });
  assert.match(nv03New, /NV03 — Làm dứt điểm Issue #5990/);
  assert.match(nv03New, /tự chất vấn 3 điểm/);
  assert.match(nv03New, /Skills ACTIVE áp dụng:/);

  const nv02Qa = buildHumanWorkPrompt({
    workerId: 'NV02',
    mode: 'NEW_TASK',
    prNumber: 5991,
    issueNumber: 5990,
    title: 'Code review PR 5991',
  });
  assert.match(nv02Qa, /NV02 — Kiểm duyệt độc lập \(Registry V73\) cho PR #5991/);

  const unblock = buildHumanWorkPrompt({ workerId: 'NV02', mode: 'UNBLOCK', issueNumber: 5935 });
  assert.match(unblock, /Khoan dừng: chỉ đúng 1 nút thắt kỹ thuật/);
});
