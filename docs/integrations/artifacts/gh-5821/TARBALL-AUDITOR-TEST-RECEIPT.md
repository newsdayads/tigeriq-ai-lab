# Tarball auditor test receipt — 2026-12-02

- Source: `docs/integrations/artifacts/gh-5821/verify_npm_tarball.py`
- Python: `3.13.5`
- Git blob SHA-1: `30fe290885fd3d910b77a7fbbed79cc291fe54ff` (byte-identical to the exact-source-tested implementation from PR #5848)
- SHA-256: `b66818553161b038d8034ec8fa93650598ace945d6a0800ed38dc6c045a286e0`
- `python -m py_compile verify_npm_tarball.py`: **PASS**
- `python verify_npm_tarball.py --self-test`: **PASS**
- Valid synthetic tarball: accepted.
- Adversarial fixtures: **10/10 rejected**:
  1. path traversal
  2. member outside `package/`
  3. symlink
  4. duplicate member
  5. wrong version
  6. wrong package name
  7. wrong SHA-512 SRI
  8. wrong SHA-1 shasum
  9. gzip expansion limit
  10. excessive member count
- Execution scope: temporary synthetic archives only; no real npm package tarball, package install, package code execution, filesystem extraction, or network access.

This receipt proves the offline auditor's synthetic self-tests only. It does **not** verify the missing `hyperframes-0.9.106.tgz` bytes, official npm SRI, provenance, dependency tarballs, Windows extraction, NTFS ACLs, or OS-level network denial.
