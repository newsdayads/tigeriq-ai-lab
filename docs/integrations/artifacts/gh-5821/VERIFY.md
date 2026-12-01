# GH-5821 — Offline bundle verifier receipt

## Current exact-head verifier hardening — 2026-11-29

Verifier source: [verify_bundle.py](verify_bundle.py)  
Verifier blob SHA-1: `e8e2eafa3c5dda6c926033ff658a22f7499b4a01`

### Executed locally against the exact source bytes

```sh
python -m py_compile verify_bundle.py
python verify_bundle.py --self-test
```

- Python 3.13.5 syntax compilation: PASS.
- Verifier self-test: PASS.
- Adversarial fixtures: **12/12 rejected as expected**:
  1. POSIX path traversal
  2. Duplicate ZIP member
  3. Symlink member
  4. SHA-256 tampering
  5. External HTML URL
  6. Inline `fetch()` network API
  7. Remote `srcset`
  8. Excess ZIP entry count
  9. Unsupported compression
  10. Encrypted member
  11. Corrupt member CRC
  12. Oversized compressed archive
- ZIP size and central-directory limits are checked before `ZipFile.infolist()`: 32 MiB compressed archive, 256 KiB central directory, and exact 12-entry cap. ZIP64 and multi-disk archives are rejected.
- Member-read exceptions are converted to structured `Reject` failures; CLI emits JSON `FAIL` instead of an uncaught traceback for expected malformed-member errors.
- HTML audit now checks `src`, `href`, `poster`, `action`, `formaction`, `srcset`, `xlink:href`, CSS URL/import references and common inline network/worker APIs.
- No ZIP extraction, package install, network call or external dependency was used by these tests.

### Scope of these tests

These 12 adversarial fixtures test the TigerIQ **bundle verifier only**. They do not test `adm-zip`, `@puppeteer/browsers`, HyperFrames, Windows extraction, or upstream package vulnerability reachability. The static HTML scan is not a substitute for the required OS-level outbound-network-deny canary.

## Prior delivered-bundle receipt (previous verifier revision; not rerun with the hardened verifier)

Input bundle SHA-256: `2006851fb6ac06a0d8ce77ed10145f93545bae2c902b2318b358badaf2fa9758`

The previous recorded run reported:
- Exact expected 12-file set and 11 SHA-256 manifest entries verified.
- Four SVG XML/dimension checks; three HTML scene references.
- MP4 H.264 960x540, 12 fps, 72 frames, 6.000 seconds.
- No ZIP extraction.

The bundle bytes were not present in this session, so that prior artifact-level result was not replayed against the new verifier revision. Do not conflate the prior bundle receipt with the 12/12 verifier-only tests above.

## Remaining R05 gates — NOT PASS

1. Exact HyperFrames 0.9.106 tarball bytes + full official npm SHA-512 SRI/provenance (upstream publish confirmed; bytes/SRI still missing).
2. Bun 1.4.4 frozen-lockfile dry-run.
3. Full transitive package-byte, lifecycle, advisory and license audit.
4. Adversarial archive tests against actual package extraction code.
5. Authenticated Windows runtime test and outbound-network-deny canary.

HyperFrames remains `DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`; Work Order #5821 remains `DONE=false`. No package execution, telemetry, external upload, credentials/security mutation, payment/checkout, GitHub Actions, merge or runtime activation is claimed by this receipt.


## Active-content rejection hardening — 2026-12-02

Verifier source change: PR #5897, branch `fix/gh5821-offline-verifier-active-content-20261202`.

- HTML parser now rejects event-handler attributes (`onerror`, `onload`, and the `on[a-z]*` family).
- SVG validation rejects `<script>`, `<foreignObject>`, event-handler attributes, and CSS `url()` references using network, data, or javascript schemes.
- Five new adversarial self-test fixtures cover HTML event handlers, SVG script, SVG foreignObject, SVG event handlers, and SVG data CSS.
- Isolated local logic test: one benign HTML fixture accepted; all five active-content fixtures rejected (5/5). This exercises the added HTML/SVG scanner logic, **not** the full exact-branch `verify_bundle.py --self-test` suite.
- Exact full-file compile/self-test is not claimed: this runner cannot resolve `raw.githubusercontent.com` to retrieve the branch file. GitHub Actions remain RETIRED_DEFAULT_DENY.

This is verifier-only hardening. It does not test HyperFrames, adm-zip, Windows extraction, or the R05 external acceptance gates. HyperFrames remains `DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`; `DONE=false`.
