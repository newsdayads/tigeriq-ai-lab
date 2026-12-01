# Tarball auditor test receipt — 2026-12-02

- Source: `docs/integrations/artifacts/gh-5821/verify_npm_tarball.py`
- Python: `3.13.5`
- Exact Git blob SHA-1: `5331496b2e5e21b702fe6bb44287771eeae24173`
- SHA-256: `34e14b468f5b64c524598575c362ba9aaaa2731de984db7a2be12c85f64dbbe4`
- `python -m py_compile verify_npm_tarball.py`: **PASS**
- `python verify_npm_tarball.py --self-test`: **PASS**
- Valid synthetic tarball: accepted.
- Adversarial fixtures: **18/18 rejected**:
  1. path traversal
  2. member outside `package/`
  3. symlink
  4. duplicate tar member
  5. wrong version
  6. wrong package name
  7. wrong SHA-512 SRI
  8. wrong SHA-1 shasum
  9. malformed `scripts: []` (previously accepted because empty list was coerced to an empty object)
  10. duplicate `package.json` key (prevents ambiguous lifecycle metadata)
  11. gzip expansion limit
  12. excessive member count
- Execution scope: temporary synthetic archives only; no real npm package tarball, package install, package code execution, filesystem extraction, or network access.

This receipt proves the offline auditor's synthetic self-tests only. It does **not** verify the real `hyperframes-0.9.106.tgz` bytes, official npm SRI, provenance, dependency tarballs, Windows extraction, NTFS ACLs, or OS-level network denial.
