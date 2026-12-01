# GH-5821 — POSIX safe ZIP extraction prototype receipt

Date: 2026-12-02
Branch: `tigeriq/vy/gh-5821-safe-zip-prototype-v1`
Source: `docs/integrations/artifacts/gh-5821/verify_safe_zip_extractor.py`
Git blob: `59076f1a313c224dd47145eae82a3a56ef8dbc29`
SHA-256: `54da3a2692e4cdefbdc5eeaa57e89010540eec8aed2253ac350ec73a7b53caa7`

## Exact-source local execution

- Environment: Python 3.13.5, Linux x86_64; system Info-ZIP 6.00.
- Recomputed Git blob SHA-1 from the executed local source equals the GitHub source blob exactly.
- `python -m py_compile`: PASS.
- `python verify_safe_zip_extractor.py --self-test`: PASS, 11/11 cases:
  1. Valid nested ZIP extracted with expected bytes.
  2. Pre-existing same-UID symlink rejected; no outside write.
  3. The actual system Info-ZIP 6.00 reproduced the same-UID symlink write-through.
  4. The no-follow prototype rejected the identical symlink fixture; no outside write.
  5. Parent traversal rejected.
  6. Archive-provided symlink rejected.
  7. Duplicate/dot-segment alias rejected.
  8. File/directory collision rejected.
  9. Path-depth limit rejected.\n  10. Archive member-count limit rejected.\n  11. Pre-existing destination file rejected without overwriting original bytes.
- Implementation uses directory file descriptors, `O_NOFOLLOW`, exclusive file creation, and private-stage ownership/mode checks.

## Scope and limits

- This is a standalone POSIX reference prototype and reproducible regression test. It demonstrates a safer alternative to invoking Info-ZIP against a stage containing a same-UID planted symlink.
- It is **not wired into HyperFrames**, does not modify upstream HyperFrames, and does not prove that HyperFrames calls this implementation.
- Windows intentionally returns BLOCKED; native Windows extraction, reparse-point/ACL behavior and PC01 acceptance remain untested.
- Does not clear exact npm tarball/SRI/provenance, actual `adm-zip@0.6.1` package execution, full dependency/lifecycle/advisory/license audit, Bun frozen-lockfile, or outbound-deny gates.
- No npm package was installed or executed. No network, telemetry, credential, payment, GitHub Actions, merge or runtime activation occurred.

`PROTOTYPE=POSIX_PASS_11_OF_11|INFOZIP_6.00_VULNERABILITY=REPRODUCED|NOFOLLOW_FIX=PASS|HYPERFRAMES_INTEGRATION=NOT_DONE|WINDOWS=BLOCKED|R05=OPEN|DONE=false`
