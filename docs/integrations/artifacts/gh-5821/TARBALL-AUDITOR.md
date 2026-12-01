# GH-5821 — offline npm tarball auditor

This standalone Python 3 verifier is copied byte-for-byte from the exact-source-tested implementation in PR #5848.

## Purpose

Verify a caller-supplied npm package tarball without installing or extracting it. The auditor:
- verifies caller-supplied SHA-512 SRI and optional SHA-1 shasum;
- enforces compressed, decompressed, member-count and member-size limits;
- streams tar metadata and rejects unsafe paths, duplicate names, unsafe member types and package-root escapes;
- reads `package/package.json` in memory and reports name/version, lifecycle scripts, dependencies, optional dependencies, license and executable entrypoints;
- never writes package members to disk, runs lifecycle scripts, imports package code or makes network requests.

## Run

From this directory, the PC01 intake flow is read-only against npm and does not install the package:

```powershell
$dist = npm view hyperframes@0.9.106 dist --json | ConvertFrom-Json
$dist | Select-Object tarball, integrity, shasum
$dist | ConvertTo-Json -Depth 5 | Set-Content .\npm-dist-0.9.106.json -Encoding utf8
Invoke-WebRequest -Uri $dist.tarball -OutFile .\hyperframes-0.9.106.tgz
python .\verify_npm_tarball.py .\hyperframes-0.9.106.tgz --integrity $dist.integrity --shasum $dist.shasum --name hyperframes --version 0.9.106
Get-FileHash .\hyperframes-0.9.106.tgz -Algorithm SHA256
```

```powershell
python .\verify_npm_tarball.py --self-test
python .\verify_npm_tarball.py .\hyperframes-0.9.106.tgz --integrity "<official npm dist.integrity>" --shasum "eee9f72355bd3477ced03c974fe40e0b4e0f3ee8" --name hyperframes --version 0.9.106
```

The real-package command is intentionally unusable until the exact tarball bytes and complete authoritative `dist.integrity` are obtained. Do not replace the official SRI with a third-party SHA-256 report.

## Limits

- This verifies the supplied bytes against caller-supplied digests and inspects archive metadata; it does not establish provenance by itself.
- It does not install dependencies, execute package code, validate runtime behavior, test Windows native extraction/NTFS ACLs, or prove OS-level network denial.
- Fresh local verification on 2026-12-02: Python 3.13.5; `python -m py_compile` PASS; `python verify_npm_tarball.py --self-test` PASS; valid synthetic tarball accepted; 10/10 adversarial fixtures rejected. The copied source Git blob is exactly `30fe290885fd3d910b77a7fbbed79cc291fe54ff` and its SHA-256 is `b66818553161b038d8034ec8fa93650598ace945d6a0800ed38dc6c045a286e0`. See `TARBALL-AUDITOR-TEST-RECEIPT.md`.
- No GitHub Actions, npm install, package execution, credential, payment, or production action is involved.
