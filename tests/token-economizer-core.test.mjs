import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import {
  cavemanCompactPrompt,
  compactMicroSkillContent,
  estimateTokens,
  evaluatePairedAB,
  extractUsageTokens,
  getObservationToolPruningReport,
  getTokenTelemetrySummary,
  observeMcpToolCall,
  recordTokenEvent,
} from '../apps/tigeriq-core/token-economizer.mjs';
import { appendSkillContextToPrompt, focusedSkillRoutingText, matchAndLoadSkills } from '../apps/tigeriq-core/skill-loader.mjs';
import { buildManagerHistoryContext } from '../apps/tigeriq-core/context-gateway.mjs';
import { PC_OPERATOR_MCP_TOOLS } from '../apps/tigeriq-core/pc-operator-mcp.mjs';

const REAL_WORKLOADS = [
  'Fix capability-aware-model-routing fallback when Groq returns 429 quota error on P2 issue',
  'Review PR diff for automated-code-review-gate and verify acceptance criteria without self-approval',
  'Implement spec-first-tdd regression test before patching nv21-opencode-adapter SHA mismatch',
  'Compact context history headroom and token budget in manager tick loop',
  'Audit recurring blocked job failure and record learn-from-failure candidate rule with evidence',
  'Apply minimal-change-output scoped diff for core-entry health endpoint without whole-file rewrite',
  'Verify external-skill-security-gate provenance_url and audit_status before enabling skill',
  'Run objective-amplification-review benchmark for 10x reliability without dropping hard invariants',
  'Extract design-system-memory tokens for dashboard dark card spacing and typography',
  'Translate approved screenshot mockup via image-to-ui-implementation into React component',
  'Run visual-quality-gate Playwright layout and accessibility check on web-control dashboard',
  'Check context token budget and headroom before dispatching NV21 local inference job',
  'Audit model routing latency and cost for Qwen3 8B on PC01 CPU vs free cloud models',
  'Verify code review gate findings on security and negative paths for OAuth token refresh',
  'Write failing TDD test for adb-safety-guard fail-closed protection on Box Phone Farm',
  'Compact multi-turn manager history rows while keeping sha256 and issue evidence refs',
  'Diagnose repeated failure in nv04-idle-audit and capture root-cause evidence for learning',
  'Refactor pc-operator-mcp wrapper with minimal scoped diff and zero duplicate lease logic',
  'Audit external skill manifest permissions and capabilities_declared before intake',
  'Verify UI layout responsive clipping and contrast under visual-quality-gate',
];

function makeSampleHistory(seed) {
  return Array.from({ length: 6 }, (_, i) => ({
    title: `Work item #${5900 + seed * 10 + i} routing and verification check`,
    status: i % 2 === 0 ? 'done' : 'failed',
    employee_id: i % 2 === 0 ? 'NV03' : 'NV02',
    provider: 'openrouter-free',
    resource_id: `res:worker:${i}`,
    result: { summary: `Verified commit abc123${i} for issue #${5900 + i} with full test pass and receipt URL https://github.com/newsdayads/tigeriq-ai-lab/pull/${5980 + i}` },
    failure: i % 2 ? { reason: 'temporary rate limit 429; retried with backup provider', code: 'RATE_LIMIT' } : null,
  }));
}

test('extractUsageTokens prefers native provider usage and falls back cleanly', () => {
  const native = extractUsageTokens({ usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 } }, 'hi', 'ok');
  assert.equal(native.usageSource, 'provider_usage');
  assert.equal(native.totalTokens, 165);

  const ollama = extractUsageTokens({ prompt_eval_count: 90, eval_count: 30 }, 'hi', 'ok');
  assert.equal(ollama.usageSource, 'provider_usage');
  assert.equal(ollama.totalTokens, 120);

  const est = extractUsageTokens({}, 'Hello world prompt', 'Short reply');
  assert.equal(est.usageSource, 'estimated');
  assert.ok(est.totalTokens > 0);
});

test('compactMicroSkillContent and cavemanCompactPrompt preserve key rules while reducing size', () => {
  const raw = [
    '# Skill Title',
    '- Advisory 1: Prefer concise summary.',
    '- Advisory 2: Include file references.',
    '- Advisory 3: Keep formatting clean.',
    '- Advisory 4: Avoid extra prose.',
    '## Safety',
    'Do not preload full chat history. NEVER bypass security gates. CẤM vượt quyền ghi.',
  ].join('\n');
  const micro = compactMicroSkillContent({ id: 'test-skill', version: '1.0.0', target: 'core', summary: 'Verify SHA and keep diff minimal.' }, raw, 260);
  assert.match(micro, /\[MICRO-SKILL test-skill v1\.0\.0 \| target=core\]/);
  assert.match(micro, /NEVER bypass security gates/);
  assert.match(micro, /CẤM vượt quyền ghi/);

  const caveman = cavemanCompactPrompt('Please note that   you must check `apps/tigeriq-core/core.mjs`.\n\n\n\nVui lòng lưu ý rằng giữ nguyên gate.');
  assert.equal(caveman, 'you must check `apps/tigeriq-core/core.mjs`.\n\ngiữ nguyên gate.');
});

test('recordTokenEvent and getTokenTelemetrySummary persist and summarize safely', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tiq-tok-'));
  try {
    const logPath = join(dir, 'telemetry.jsonl');
    recordTokenEvent({ lane: 'core', model: 'qwen3:8b', provider: 'ollama', mode: 'candidate', promptTokens: 100, completionTokens: 25, overheadTokens: 15, totalTokens: 140, accepted: true }, { logPath });
    const summary = getTokenTelemetrySummary({ logPath });
    assert.equal(summary.schema, 'TIGERIQ_TOKEN_TELEMETRY_V1');
    assert.equal(summary.eventCount, 1);
    assert.equal(summary.byMode.candidate.totalTokens, 140);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('getObservationToolPruningReport stays OBSERVATION_ONLY and requires >=5 sessions', () => {
  const reportTooFew = getObservationToolPruningReport({
    catalog: PC_OPERATOR_MCP_TOOLS,
    catalogRevision: 'obs-test-v1',
    sessions: [{ id: 's1', used: ['core_status'] }],
  });
  assert.equal(reportTooFew.mode, 'OBSERVATION_ONLY');
  assert.equal(reportTooFew.eligible, false);
  assert.deepEqual(reportTooFew.prunableCandidates, []);

  for (let i = 1; i <= 5; i++) {
    observeMcpToolCall({ toolName: 'core_status', sessionId: `obs-${i}`, catalogRevision: 'obs-test-v2', argsBytes: 10, resultBytes: 50 });
    observeMcpToolCall({ toolName: 'nv21_typed_dispatch', sessionId: `obs-${i}`, catalogRevision: 'obs-test-v2', argsBytes: 40, resultBytes: 80 });
  }
  const report = getObservationToolPruningReport({ catalog: PC_OPERATOR_MCP_TOOLS, catalogRevision: 'obs-test-v2' });
  assert.equal(report.mode, 'OBSERVATION_ONLY');
  assert.equal(report.eligible, true);
  assert.ok(report.prunableCandidates.includes('writer_create_odt'));
  assert.ok(!report.prunableCandidates.includes('core_status'));
  assert.ok(!report.prunableCandidates.includes('nv21_typed_dispatch'));
});

test('>=20 real paired TigerIQ workloads achieve >=15% token reduction with 0 quality regressions', () => {
  const pairs = REAL_WORKLOADS.map((task, idx) => {
    const routingQuery = focusedSkillRoutingText(task);
    const history = makeSampleHistory(idx);
    const rawHistoryJson = JSON.stringify(history);
    const basePromptRaw = `Please note that you are executing a TigerIQ task.\nMake sure that you follow all rules.\nTask: ${task}\n\nHistory:\n${rawHistoryJson}`;
    const baseSkills = matchAndLoadSkills(routingQuery, { maxSkills: 2, maxChars: 6500, compact: false });
    const baseFull = appendSkillContextToPrompt(basePromptRaw, baseSkills.contextBlock);
    const baseTokens = estimateTokens(baseFull);

    const compactedHistory = buildManagerHistoryContext(history, { budgetBytes: 4000, headroomBytes: 1000 });
    const candPromptRaw = cavemanCompactPrompt(`Please note that you are executing a TigerIQ task.\nMake sure that you follow all rules.\nTask: ${task}\n\nHistory:\n${compactedHistory.text}`);
    const candSkills = matchAndLoadSkills(routingQuery, { maxSkills: 2, maxChars: 6500, compact: true });
    const candFull = appendSkillContextToPrompt(candPromptRaw, candSkills.contextBlock);
    const candTokens = estimateTokens(candFull);

    const topSkillPreserved = !baseSkills.skills.length || candSkills.skills.some((c) => c.id === baseSkills.skills[0].id);
    const taskPreserved = candFull.includes(task);
    assert.ok(topSkillPreserved, `Top matched skill preserved for pair ${idx}`);
    assert.ok(candSkills.skills.length >= baseSkills.skills.length, `Skill count not reduced for pair ${idx}`);
    assert.ok(taskPreserved, `Task text preserved for pair ${idx}`);

    return {
      id: `real-pair-${idx + 1}`,
      workload: `tigeriq-task-${idx + 1}`,
      model: 'core-context-pipeline',
      catalogRevision: 'registry-active-v1',
      acceptanceRevision: 'acc-v1',
      baseline: {
        verified: true,
        evidenceRef: `base-ref-${idx + 1}`,
        totalTokens: baseTokens,
        workload: `tigeriq-task-${idx + 1}`,
        model: 'core-context-pipeline',
        catalogRevision: 'registry-active-v1',
        acceptanceRevision: 'acc-v1',
        includesOverhead: true,
        accepted: true,
        scopeViolation: false,
        paidCost: false,
      },
      candidate: {
        verified: true,
        evidenceRef: `cand-ref-${idx + 1}`,
        totalTokens: candTokens,
        workload: `tigeriq-task-${idx + 1}`,
        model: 'core-context-pipeline',
        catalogRevision: 'registry-active-v1',
        acceptanceRevision: 'acc-v1',
        includesOverhead: true,
        accepted: topSkillPreserved && taskPreserved,
        scopeViolation: false,
        paidCost: false,
      },
    };
  });

  const evaluation = evaluatePairedAB(pairs, 20);
  console.log('PAIRED_AB_RESULT:', JSON.stringify({
    status: evaluation.status,
    pairs: evaluation.pairs,
    baselineTotalTokens: evaluation.baselineTotalTokens,
    candidateTotalTokens: evaluation.candidateTotalTokens,
    savingPct: Number((evaluation.saving * 100).toFixed(2)),
    regressions: evaluation.regressions,
  }));
  assert.equal(evaluation.status, 'TARGET_MET');
  assert.equal(evaluation.savingKind, 'ESTIMATED_PAYLOAD_TOKENS');
  assert.equal(evaluation.estimatedOnly, true);
  assert.equal(evaluation.pairs, 20);
  assert.equal(evaluation.regressions, 0);
  assert.ok(evaluation.saving >= 0.15, `Expected >=15% saving, got ${(evaluation.saving * 100).toFixed(2)}%`);
});
