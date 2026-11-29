# GH-5821 — Environment recovery and R05 retest

Date: 2026-11-29
Branch: `vy/5821-diagram-sre-video-pilot`

## Environment audit

| Component | Observed |
|---|---|
| Node.js | v22.16.0 |
| npm | 10.9.2 |
| Python | 3.13.5 |
| Chromium | 144.0.7559.96 |
| FFmpeg | available |
| Bun | not present on PATH or filesystem search |

A full executable-file search for `bun` returned no binary. The prior attempt to fetch official Bun 1.4.4 from GitHub failed at DNS resolution (`curl exit 6`). A new read-only GET probe against `registry.npmjs.org` also failed before HTTP/TLS with `Could not resolve host` (`curl exit 6`). No binary/package was installed and no repository files were changed by these probes.

The pinned lock graph remains statically verified: 125 reachable package records, 146 dependency edges, 0 unresolved, 0 unsupported ranges, 0 semver mismatches, and 125/125 SHA-512 integrity fields. This does **not** replace the required Bun 1.4.4 frozen-lockfile dry-run. Bun 1.3.x or a different runtime is not an acceptable substitute for this exact gate.

## Public release and security retest

- npm's live [HyperFrames versions page](https://www.npmjs.com/package/hyperframes?activeTab=versions) still lists **0.9.104** as latest; the pinned source manifest says 0.9.105. No matching public 0.9.105 tarball, SRI or npm provenance is evidenced. Do not substitute 0.9.104.
- Puppeteer's [browser package changelog](https://github.com/puppeteer/puppeteer/blob/main/packages/browsers/CHANGELOG.md) records ZIP symlink-chain and buildId path-traversal hardening in 3.2.5. The pilot lock still pins 3.2.4. A newer release is not a safe drop-in without compatibility, lock/SRI and adversarial extraction tests; no blind dependency update was made.
- [CVE-2026-116137 / GHSA-MV5W-H6HM-QCP7](https://github.com/advisories/GHSA-MV5W-H6HM-QCP7) affects adm-zip through 0.6.1 via canonically equivalent duplicate ZIP entry names bypassing validation. Static call-site reachability review reduces exposure confidence but does not clear the vulnerability or replace adversarial tests.

## Runtime availability

No PC01/RDC OAuth MCP, authenticated Windows runner, or approved device/shell tool is exposed in this session. The authenticated Windows runtime and outbound-deny canary therefore cannot be executed here. No attempt was made to simulate device identity or bypass the host's network policy.

## Safety and disposition

- HyperFrames remains `DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`.
- No npm/Bun install, package execution, telemetry, browser download, external upload, payment/checkout, credential/security mutation, GitHub Actions, merge, or runtime activation.
- Environment blocker is DNS/no approved authenticated runner, not a demonstrated lockfile failure.
- Remaining R05 gates: Bun 1.4.4 frozen dry-run; exact HyperFrames 0.9.105 release artifact/SRI/provenance; complete package-byte/lifecycle/advisory/license audit; actual-package adversarial ZIP tests; authenticated Windows runtime and outbound-deny canary.

**Result:** environment discovery and safe recovery attempts completed; required toolchain/runtime gates remain unverified. Work Order #5821 stays open; PR #5822 stays Draft.
