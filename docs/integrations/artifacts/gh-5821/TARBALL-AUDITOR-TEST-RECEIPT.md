# Tarball auditor test receipt — 2026-12-02

- Source: `docs/integrations/artifacts/gh-5821/verify_npm_tarball.py`
- Python: `3.13.5`
- Exact Git blob SHA-1: `ebc439600447adf7c3ae6080842ffdc56536afad`
- SHA-256: `17c9cc1a593cd840aecf8d0b2da73678911cdcb1043bae876b9635fc99f26e40`
- `python -m py_compile verify_npm_tarball.py`: **PASS**
- `python verify_npm_tarball.py --self-test`: **PASS**
- Valid synthetic tarball: accepted.
- Adversarial fixtures: **23/23 rejected**:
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

Additional positive control: GNU tar 1.35 generated a separate synthetic `package/` archive; the exact auditor accepted it after SRI verification and reported the expected package metadata. This remains a synthetic compatibility test, not the official npm artifact.

Regression red/green: pre-fix auditor blob `5331496b2e5e21b702fe6bb44287771eeae24173` returned PASS for a synthetic tar missing both tar end-of-archive blocks. Fixed blob `c99364dc0d63d5ce133830425e625a96a8c34ee4` rejects the same fixture with `tar end-of-archive marker is missing or truncated`. A truncated regular-file payload is also rejected as `truncated tar member payload`.

This receipt proves the offline auditor's synthetic self-tests only. It does **not** verify the real `hyperframes-0.9.106.tgz` bytes, official npm SRI, provenance, dependency tarballs, Windows extraction, NTFS ACLs, or OS-level network denial.
