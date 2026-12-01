# GH-5821 — POSIX safe ZIP extraction prototype receipt

Date: 2026-12-02
Branch: `tigeriq/vy/gh-5821-safe-zip-prototype-v1`
Source: `docs/integrations/artifacts/gh-5821/verify_safe_zip_extractor.py`
Git blob: `cddf2afd9a1e623b7943d36b315baa7febc7032a`
SHA-256: `79911e0ee45aa09d5387334dab9df6552b16e4ebdf652c70bdf87f29019122e3`

## Exact-source local execution

- Environment: Python 3.13.5, Linux x86_64; system Info-ZIP 6.00.
- Recomputed Git blob SHA-1 from the executed local source equals the GitHub source blob exactly.
- `python -m py_compile`: PASS.
- `python verify_safe_zip_extractor.py --self-test`: PASS, 14/14 cases:
  1. Valid nested ZIP extracted with expected bytes.
  2. Pre-existing same-UID symlink rejected; no outside write.
  3. The actual system Info-ZIP 6.00 reproduced the same-UID symlink write-through.
  4. The no-follow prototype rejected the identical symlink fixture; no outside write.
  5. Parent traversal rejected.
  6. Archive-provided symlink rejected.
  7. Duplicate/dot-segment alias rejected.
  8. File/directory collision rejected.
  9. Path-depth limit rejected.
  10. Archive member-count limit rejected.
  11. Directory-mode entry without a directory path rejected.
  12. Regular-file mode with a directory path rejected.
  13. Compressed archive larger than 128 MiB rejected before central-directory parsing.
  14. Pre-existing destination file rejected without overwriting original bytes.
- Implementation uses directory file descriptors, `O_NOFOLLOW`, exclusive file creation, private-stage ownership/mode checks, a bounded 128 MiB archive snapshot before ZIP central-directory parsing, and consistent ZIP file-type/path metadata.

## Scope and limits

- This is a standalone POSIX reference prototype and reproducible regression test. It demonstrates a safer alternative to invoking Info-ZIP against a stage containing a same-UID planted symlink.
- It is **not wired into HyperFrames**, does not modify upstream HyperFrames, and does not prove that HyperFrames calls this implementation.
- Windows intentionally returns BLOCKED; native Windows extraction, reparse-point/ACL behavior and PC01 acceptance remain untested.
- Does not clear exact npm tarball/SRI/provenance, actual `adm-zip@0.6.1` package execution, full dependency/lifecycle/advisory/license audit, Bun frozen-lockfile, or outbound-deny gates.
- No npm package was installed or executed. No network, telemetry, credential, payment, GitHub Actions, merge or runtime activation occurred.

`PROTOTYPE=POSIX_PASS_11_OF_11|INFOZIP_6.00_VULNERABILITY=REPRODUCED|NOFOLLOW_FIX=PASS|HYPERFRAMES_INTEGRATION=NOT_DONE|WINDOWS=BLOCKED|R05=OPEN|DONE=false`
