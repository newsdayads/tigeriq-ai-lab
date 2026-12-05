# GH-5821 — offline npm tarball auditor

This standalone Python 3 verifier is copied byte-for-byte from the exact-source-tested implementation in PR #5848.

## Purpose

Verify a caller-supplied npm package tarball without installing or extracting it. The auditor:
- verifies caller-supplied SHA-512 SRI and optional SHA-1 shasum;
- enforces compressed, decompressed, member-count and member-size limits;
- streams and verifies every regular-file payload, validates the two-block tar end marker and 512-byte stream alignment, and rejects truncated archives, unsafe paths, duplicate names, unsafe member types and package-root escapes;
- parses `package/package.json` while rejecting duplicate JSON keys and malformed lifecycle metadata;
- reports name/version, lifecycle scripts, dependencies, optional dependencies, license and executable entrypoints;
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

Four independent consumer lockfiles corroborate this exact npm registry URL and SRI: `sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw==`; the prefix/suffix also match the upstream publish log's truncated SRI. This is cross-corroboration, not a direct npm metadata response. The PC01 command fails closed unless live `npm view` returns the same SRI and upstream SHA-1, then verifies the downloaded tarball bytes. Do not replace these digests with a third-party SHA-256 report.

## Windows native extractor acceptance harness

The source audit found that HyperFrames 0.9.106 calls Windows native `tar.exe` first, then `powershell.exe Expand-Archive`, then `pwsh.exe Expand-Archive`. The 3.2.5 Yauzl fallback hardening does not cover those native commands. A bounded synthetic-fixture harness is included:

```powershell
python .\verify_windows_extractors.py --self-test
python .\verify_windows_extractors.py --output .\windows-extractor-receipt.json
```

- `--self-test` tests only the symlink-containment detector and does not run an extractor.
- Windows mode tests each available native extractor independently using synthetic ZIPs with path traversal, an absolute path redirected into its own temporary directory, and a symlink-chain write-through attempt. It checks for writes outside the extraction root and symlinks escaping the root.
- For traversal fixtures, the benign normal-file sentinel must also be extracted correctly before PASS. Arbitrary nonzero extractor exit codes are INCONCLUSIVE, not security PASS.
- Results are written to a JSON receipt. Exit code 0 = all tested extractors passed; 1 = an escape was observed; 2 = inconclusive/unsupported environment or timeout.
- This is a native-extractor acceptance harness, not a HyperFrames package execution test. It does not install anything, access the network, or write outside its temporary test directory (except the requested JSON receipt).

## Limits

- This verifies the supplied bytes against caller-supplied digests and inspects archive metadata; it does not establish provenance by itself.
- It does not install dependencies, execute package code, validate runtime behavior, test Windows native extraction/NTFS ACLs, or prove OS-level network denial.
- Exact-source local verification on 2026-12-02: auditor blob `ebc439600447adf7c3ae6080842ffdc56536afad`, SHA-256 `17c9cc1a593cd840aecf8d0b2da73678911cdcb1043bae876b9635fc99f26e40`, Python 3.13.5 py_compile PASS, valid synthetic tarball accepted, 23/23 adversarial fixtures rejected. The auditor now verifies regular-file payload completeness and the two-block tar terminator; manifest values are also type-checked. Windows harness blob `6caae3b8fc131cb333efd38afddaf5711fff7c92`, SHA-256 `e688fe23471912a6b4c054c1b076a081eca3d630baa3dbe1dd2c0c2b97aedc43`, py_compile and portable self-test PASS; actual Windows mode not run.
- No GitHub Actions, npm install, package execution, credential, payment, or production action is involved.
