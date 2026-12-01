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
$expected = 'sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw=='
$dist = npm view hyperframes@0.9.106 dist --json | ConvertFrom-Json
if ($dist.integrity -ne $expected) { throw "npm dist.integrity mismatch: expected corroborated value, got $($dist.integrity)" }
if ($dist.shasum -ne 'eee9f72355bd3477ced03c974fe40e0b4e0f3ee8') { throw "npm shasum mismatch: $($dist.shasum)" }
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

Four independent consumer lockfiles now corroborate this exact npm registry URL and SRI: `sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw==`; the prefix/suffix also match the upstream publish log's truncated SRI. This is cross-corroboration, not a direct npm metadata response. The PC01 command above fails closed unless live `npm view` returns the same SRI and upstream SHA-1, then verifies the downloaded tarball bytes. Do not replace these digests with a third-party SHA-256 report.

## Windows native extractor acceptance harness

The source audit found that HyperFrames 0.9.106 calls Windows native `tar.exe` first, then `powershell.exe Expand-Archive`, then `pwsh.exe Expand-Archive`. The 3.2.5 Yauzl fallback hardening does not cover those native commands. A bounded synthetic-fixture harness is included:

```powershell
python .\verify_windows_extractors.py --self-test
python .\verify_windows_extractors.py --output .\windows-extractor-receipt.json
```

- `--self-test` tests only the symlink-containment detector and does not run an extractor.
- Windows mode tests each available native extractor independently using synthetic ZIPs with path traversal, an absolute path redirected into its own temporary directory, and a symlink-chain write-through attempt. It checks for writes outside the extraction root and symlinks escaping the root.
- Results are written to a JSON receipt. Exit code 0 = all tested extractors passed; 1 = an escape was observed; 2 = inconclusive/unsupported environment or timeout.
- This is a native-extractor acceptance harness, not a HyperFrames package execution test. It does not install anything, access the network, or write outside its temporary test directory (except the requested JSON receipt).

## Limits

- This verifies the supplied bytes against caller-supplied digests and inspects archive metadata; it does not establish provenance by itself.
- It does not install dependencies, execute package code, validate runtime behavior, test Windows native extraction/NTFS ACLs, or prove OS-level network denial.
- Fresh local verification on 2026-12-02: Python 3.13.5; `python -m py_compile` PASS; `python verify_npm_tarball.py --self-test` PASS; valid synthetic tarball accepted; 10/10 adversarial fixtures rejected. The copied source Git blob is exactly `30fe290885fd3d910b77a7fbbed79cc291fe54ff` and its SHA-256 is `b66818553161b038d8034ec8fa93650598ace945d6a0800ed38dc6c045a286e0`. See `TARBALL-AUDITOR-TEST-RECEIPT.md`.
- No GitHub Actions, npm install, package execution, credential, payment, or production action is involved.
