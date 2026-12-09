# 2026-12-09 — TokenEconomizer Core Integration & Verified 20-Pair A/B Acceptance

## Corrections & Metric Separation
- Previous draft figure `48.94%` (`38,858 -> 19,842`) was **estimated payload tokens** (`ESTIMATED_PAYLOAD_TOKENS`) prior to hardening `compactMicroSkillContent` to preserve all mandatory safety/gate rules.
- After hardening `compactMicroSkillContent` to preserve all mandatory invariants (`MUST|NEVER|CẤM|BẮT BUỘC|FAIL-CLOSED|...`), the two metrics are strictly separated:
  1. **Context Payload Estimator (`ESTIMATED_PAYLOAD_TOKENS`)**: `38,994 -> 24,457` estimated tokens (**37.28% saving**, `20/20` pairs, `0` regressions) via `node --test tests/token-economizer-core.test.mjs`.
  2. **Live Provider Usage (`MEASURED_PROVIDER_TOKENS`)**: `34,132 -> 24,854` real Ollama `qwen3:4b-tigeriq` tokens (`prompt_eval_count + eval_count`, `usageSource: 'provider_usage'`, **27.18% saving**, `20/20` accepted, `0` regressions, `$0` cost).

## Hardening & Compatibility Fixes
- Synced `docs/skills/context-budget-compaction/SKILL.md` Identity (`Version: 1.1.0`) with `docs/skills/registry.yaml` (`version: 1.1.0`) so `NV21_SKILL_AUTOLOAD` passes `SKILL_IDENTITY_MISMATCH` check.
- Hardened `compactMicroSkillContent` in `apps/tigeriq-core/token-economizer.mjs` to always preserve mandatory rules before filling remaining budget with advisory bullets.
- Updated `evaluatePairedAB` to report `savingKind` (`MEASURED_PROVIDER_TOKENS` vs `ESTIMATED_PAYLOAD_TOKENS` vs `MIXED`), `providerVerifiedPairs`, and `estimatedPairs`.
