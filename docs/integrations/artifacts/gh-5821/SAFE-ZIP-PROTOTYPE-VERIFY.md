# GH-5821 — POSIX safe ZIP extraction prototype receipt

Date: 2026-12-02
Branch: `tigeriq/vy/gh-5821-safe-zip-prototype-v1`
Source: `docs/integrations/artifacts/gh-5821/verify_safe_zip_extractor.py`
Git blob: `dbd6dd0b1bb33f18008dad5f62a0c84853f68574`
SHA-256: `6234282a44054c6c2be2dd3a38e929d2d17ebfa2696e5c260c40e470665d0852`

## Local exact-source execution

- Environment: Python 3.13.5, Linux x86_64.
- Git blob SHA-1 recomputed from the executed local source equals the GitHub source blob exactly.
- `python -m py_compile`: PASS.
- `python verify_safe_zip_extractor.py --self-test`: PASS, 7/7 cases:
  1. Valid nested ZIP extracted with expected bytes.
  2. Pre-existing same-UID symlink in staging rejected; no outside file created.
  3. Parent traversal rejected.
  4. Archive-provided symlink rejected.
  5. Duplicate/dot-segment alias rejected.
  6. File/directory collision rejected.
  7. Pre-existing destination file rejected without overwriting original bytes.
- Implementation uses directory file descriptors, `O_NOFOLLOW`, exclusive file creation, and private-stage ownership/mode checks.

## Scope and limits

- This is a standalone POSIX reference prototype and reproducible regression test. It demonstrates a safer alternative to invoking Info-ZIP against a stage that can contain same-UID planted symlinks.
- It is **not wired into HyperFrames**, does not modify upstream HyperFrames, and does not prove that HyperFrames uses this implementation.
- Windows intentionally returns BLOCKED; native Windows extraction, reparse-point/ACL behavior and PC01 acceptance remain untested.
- Does not clear exact npm tarball/SRI/provenance, actual `adm-zip@0.6.1` package execution, full dependency/lifecycle/advisory/license audit, Bun frozen-lockfile, or outbound-deny gates.
- No npm package was installed or executed. No network, telemetry, credential, payment, GitHub Actions, merge or runtime activation occurred.

`PROTOTYPE=POSIX_PASS_7_OF_7|HYPERFRAMES_INTEGRATION=NOT_DONE|WINDOWS=BLOCKED|R05=OPEN|DONE=false`
