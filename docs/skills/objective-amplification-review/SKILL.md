# Tối ưu mục tiêu có kiểm chứng — Objective Amplification Review

## Identity
- ID: objective-amplification-review
- Version: 0.2.0
- State: ACTIVE
- Provenance: ../learning-log/2026-12-07-owner-prompt-unity-stream-tube.md; Owner request 2026-12-07.
- Target: owner-interface/task specification. No new executable tool or authority.

## Trigger
Apply across Vy, eligible AI employees, Antigravity, Codex, Work and Core-managed tasks when a bounded goal has material optimization potential (latency, cost/token, complexity, reliability, manual work). Do not load unconditionally for routine small edits, fixed acceptance, or urgent safety fixes.

## Input
Original authorized objective, source revision, current evidence, measurable baseline or UNKNOWN, invariants and non-goals. Reuse the existing canonical registry and task scope.

## Steps
1. Measure baseline: recover canonical objective, scope, baseline metric/unit/direction, evidence and constraints. Unknown baseline stays UNKNOWN; measure before promising improvement.
2. State modest ceiling: identify the local optimum implied by the initial spec while keeping original minimum acceptance.
3. Propose order-of-magnitude lever (10–100x hypothesis, not mandatory multiplier): algorithmic change, removal, batching/systematization, or exhaustive proof. Record tradeoffs; retain strongest evidenced feasible target if 10x is infeasible.
4. Lock hard invariants: behavior, security/privacy, correctness, cost, ownership, production, non-goals, one-writer and authorization.
5. Set proof bar: same workload and units before/after, baseline revision, target, regression tests, actual measurement, negative/edge cases, and evidence destination.
6. Produce revised spec separating mandatory acceptance from proposed stretch. Reuse existing execution skills (`spec-first-tdd`, `minimal-change-output`, `automated-code-review-gate`, `learn-from-failure`). Preserve P0 one-line `/GOAL LÀM — NO YAPPING.` format.
7. Execute → verify → compare → record actual measured delta and unresolved gap; revert or retain original approach when invariants fail.

## Tools / Output
Original goal | baseline/source | modest ceiling | lever | proposed measurable stretch | hard invariants | proof bar | authorization decision | actual measurements (or NOT_MEASURED) | evidence/next.
No unverified guarantee, no arbitrary 10x on risk or privileged action, no new scheduler, no external install, no change to Production/security/cost.

## Acceptance
Architecture and dedupe checks; fixture pre-registration; three bounded A/B outcomes (performance, simplification, reliability); adversarial guardrails (unknown baseline, unsafe stretch, regression, rewrite-only, format, no guarantee); actual comparable measurements; independent/Owner review and promotion-queue acceptance; per-surface verification across Vy/ChatGPT, Work, Antigravity/Gemini, Codex static policy, and Core/Coding Lane without creating parallel registries or mutating native hosts.

## Evidence
- [Pre-registered fixture](canary/fixture.json), [reproducible runner](canary/run.mjs), [executed result](canary/evidence.json): 17/17 isolated checks.
- [Representative A/B runner](canary/representative-ab.mjs), [representative A/B evidence](canary/representative-evidence.json): 11.41x skill-loader speedup (`4299.03ms -> 376.72ms`, identical 1250 loaded outputs), 24->1 registry audit simplification, 40/40 duplicate + stale/hold rejection, and 5/5 AI surfaces verified.

## Fallback
Unknown baseline: measure first. Infeasible stretch: retain verified feasible or original target. Rewrite-only: review then stop. Unavailable representative evidence: stay VALIDATED.

## Safety
No authority increase, credentials, paid costs, security-boundary or Production changes. No external installation or GitHub Actions.

## Non-goals
No duplicate registry, scheduler, runtime policy, mandatory 10x guarantee, automatic host-wide activation or change to existing ACTIVE skill authority.
