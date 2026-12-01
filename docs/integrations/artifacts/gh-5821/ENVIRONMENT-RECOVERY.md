# GH-5821 — Environment recovery and R05 retest

Date: 2026-11-29
Last updated: 2026-12-02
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

- The exact Work Order target is HyperFrames CLI **0.9.106** at upstream source commit `c740a5048dc3764bfa0baf5e761d12786a198e54`. Read-only upstream logs confirm build/publish, an 8,759,250-byte `hyperframes-0.9.106.tgz`, npm SHA-1 `eee9f72355bd3477ced03c974fe40e0b4e0f3ee8`, and Sigstore entry `4171491342`. The live npm versions page now lists `0.10.4` as latest and `0.9.106` in version history; do not substitute `0.10.4` for the pinned target.
- Puppeteer's [browser package changelog](https://github.com/puppeteer/puppeteer/blob/main/packages/browsers/CHANGELOG.md) records ZIP symlink-chain and buildId path-traversal hardening in 3.2.5. The pilot lock still pins 3.2.4. Exact source call-path audit: on Windows, `unzipMayAskOnInput=false`, so `installInChild` delegates to `runBrowserInstall`, which invokes `@puppeteer/browsers.install(options)` with default unpack; the custom system-`unzip` fallback is non-Windows only. **The vulnerable 3.2.4 extraction path is reachable on Windows.** 3.2.5 contains the Yauzl fallback hardening, but Windows 0.9.106 uses native tar/PowerShell extraction rather than that guarded path. Require tests against the actual Windows native extractor or a reviewed fail-closed route; do not infer Windows safety from the version bump alone. No blind dependency update was made.
- [CVE-2026-116137 / GHSA-MV5W-H6HM-QCP7](https://github.com/advisories/GHSA-MV5W-H6HM-QCP7) affects adm-zip through 0.6.1 via canonically equivalent duplicate ZIP entry names bypassing validation. Static call-site reachability review reduces exposure confidence but does not clear the vulnerability or replace adversarial tests.

## Runtime availability

No PC01/RDC OAuth MCP, authenticated Windows runner, or approved device/shell tool is exposed in this session. The authenticated Windows runtime and outbound-deny canary therefore cannot be executed here. No attempt was made to simulate device identity or bypass the host's network policy.

## Safety and disposition

- HyperFrames remains `DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`.
- No npm/Bun install, package execution, telemetry, browser download, external upload, payment/checkout, credential/security mutation, GitHub Actions, merge, or runtime activation.
- Environment blocker is DNS/no approved authenticated runner, not a demonstrated lockfile failure.
- Remaining R05 gates: acquire exact `0.9.106.tgz` on PC01 and compare live `npm view` SRI against independently corroborated value `sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw==`; Bun 1.4.4 frozen dry-run; complete package-byte/lifecycle/advisory/license audit; actual-package adversarial ZIP tests; Windows native-extractor/NTFS runtime and outbound-deny canary. The 549,583,398-byte release-bundle exceeds the connector's 536,870,912-byte limit; no separate CLI tarball artifact exists.

**Result:** environment discovery and safe recovery attempts completed; required toolchain/runtime gates remain unverified. Work Order #5821 stays open; PR #5822 is merged for the static pilot only; PR #5887 carries this documentation/UI correction; PR #5888 carries the offline npm tarball auditor and Windows native-extractor acceptance harness.
