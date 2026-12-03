---
mode: opt_out_p1_p5
priorities: [P1, P2, P3, P4, P5]
hard_holds: [P0, OWNER_HOLD, tigeriq:hold, tigeriq:terminal-blocked]
deferred_issues: [5135, 5611, 5612, 5615, 5616]
sandbox:
  isolation: git_worktree
  no_direct_main: true
  no_pc01_shell: true
  no_github_actions: true
  zero_cost: true
  no_credential_or_payment_mutation: true
execution:
  max_retries: 2
  auto_merge_on_green_local_ci: true
  local_ci:
    - npm run typecheck
    - npm run build
---

# TigerIQ Autonomous Work Order Policy (`WORKFLOW.md`)

All open P1–P5 GitHub Issues are **auto-admitted by default (Opt-Out)** unless explicitly held (`P0`, `OWNER_HOLD=true`, `tigeriq:hold`, `tigeriq:terminal-blocked`, App Chrome local-only, or Owner-deferred list).

Safety invariants are enforced at the **Runner / Git Worktree sandbox layer**, not by requiring 20 manual flags inside each issue body.
