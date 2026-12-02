# GH-5821 — R05 dependency and extraction audit update
Date: 2026-12-02
Scope: read-only review of the exact HyperFrames CLI 0.9.106 release and its locked dependency closure.
Disposition: evidence update only; no package install, extraction, execution, lock mutation, runtime activation, payment or Production action.

This report supersedes earlier checkpoint statements that the 0.9.106 tarball bytes, cryptographic provenance verification, or transitive archive intake were still missing. It does not supersede the outstanding Windows/Bun/license/runtime gates.

## 1. Exact published artifact

- Target: `hyperframes@0.9.106`; upstream source commit `c740a5048dc3764bfa0baf5e761d12786a198e54`.
- Official npm metadata and exact 8,759,250-byte tarball acquired in bounded memory.
- SHA-1: `eee9f72355bd3477ced03c974fe40e0b4e0f3ee8`.
- SHA-256: `eabb115d6f1f21446b4a0e2d3d7246f223532e972f465183f91c584027fb1e44`.
- SHA-512 SRI: `sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw==`.
- Exact main auditor `verify_npm_tarball.py`, blob `ebc439600447adf7c3ae6080842ffdc56536afad`, ran against those actual bytes in memory with only the disk-input adapter replaced. Result: 764 members, 26,829,613 unpacked bytes, Apache-2.0 manifest, 18 direct dependencies plus optional `sharp`, no top-level `preinstall`/`install`/`postinstall`/`prepare` hooks. No extraction, install or package execution occurred.

## 2. Provenance

- npm publish and SLSA attestations: both DSSE signatures and Rekor inclusion checks PASS using the installed npm Sigstore verifier and its embedded trust root.
- Both statements bind `pkg:npm/hyperframes@0.9.106` to the verified tarball SHA-512. SLSA source commit and workflow identity match the pinned source.
- Fresh TUF metadata and trusted-root rotation were subsequently validated in memory with the installed TUF verifier: root versions 14→16, timestamp 849, snapshot 166, delegated registry target signatures, hashes, expiry and target length all PASS; fresh trusted_root.json and registry keys bytes exactly match the bytes used for the 2/2 DSSE/Rekor verification. This is PASS relative to the installed npm trust anchor; independent provenance of the installed verifier and independent durable rollback history remain NOT VERIFIED.

## 3. Transitive package-byte and lifecycle audit

- Exact lock closure: 125 package records / 146 dependency edges. All 125 actual registry tarballs were fetched and SHA-512 verified against exact lock entries: 234,110,421 compressed bytes, 4,942 members, 590,726,411 summed member bytes.
- All 125 package identities, license metadata and selected lifecycle fields match registry metadata. No package was extracted or executed.
- Lifecycle inventory: 19 packages have selected lifecycle hooks; `esbuild@0.28.2` has `postinstall=node install.js`; 18 packages have `prepare`, `prepublish` or `prepublishOnly` hooks. No lifecycle hook was run. This is an inventory, not a code-level proof that every hook is harmless.
- License metadata: MIT 82; Apache-2.0 19; LGPL-3.0-or-later 10; Apache-2.0 AND LGPL-3.0-or-later AND MIT 1; Apache-2.0 AND LGPL-3.0-or-later 3; ISC 6; BSD-3-Clause 2; CC0-1.0 1; 0BSD 1.
- Forty-one archives had no top-level `LICENSE`/`COPYING`/`NOTICE` filename matching the detector. This does not prove license text is absent elsewhere. LGPL obligations and redistribution compliance remain OPEN.

## 4. Newly identified HIGH advisory: ws

- The pinned lock contains `ws@8.22.1`, affected by HIGH advisory [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr): memory-exhaustion DoS via unbounded automatic pong responses; affected range `>=8.0.0 <8.23.0`.
- Candidate `ws@8.23.0` tarball independently fetched and SHA-512 verified: 35,696 bytes; SRI `sha512-wCkmX8QMOrKjgO8HW2WyDbTSGeqkocxgDzS9iR79rEAexty6/2qzilx3Ag8Tqf9ykop3irLKle0MtVn5qjVnoQ==`.
- Candidate satisfies all three parent lock ranges, including runtime `puppeteer-core@25.13.0` `^8.21.3`.
- Candidate only: upstream `bun.lock` remains pinned to 8.22.1. No dependency or lock mutation has been made. Do not activate with the affected version.

## 5. adm-zip advisory reachability review

- `adm-zip@0.6.1` remains advisory-present under CVE-2026-116137 / GHSA-MV5W-H6HM-QCP7; no fixed version is listed.
- Exact pinned source review narrows direct reachability:
  - `lottieValidation.ts` blob `eb2e0c4f7c7dab2e288543ffe484ebed2855731b` uses bounded raw-name preflight (`lottieArchivePreflight.ts` blob `e4c4ec2ea14ac4b47dfced81bb741834f4c0f764`), `getEntries()` and `getData()` in memory.
  - `publishProject.ts` blob `b0dbac15ca668b8d7717e09f3a9c5761265dc40e` uses `addFile()` to create archives.
  - No `extractAllTo()` or `extractEntryTo()` sink was found in these reviewed call paths.
- Disposition: `ADVISORY_PRESENT|DIRECT_SINK_NOT_FOUND_IN_REVIEWED_CALLSITES|REACHABILITY_REDUCED_NOT_DISMISSED`. Do not mark clean/not-affected.

## 6. Windows browser extraction remains the decisive security gate

- Exact upstream `@puppeteer/browsers` `fileUtil.ts` blobs: 3.2.4 `576395864b7443b85e2852a890ea734ab0313555`; 3.2.5 `e529ad0a67d48f0fc9fad3b6d399eb223b75d80`; 3.3.0 `66873e064701bf5e9d944538b7c7fcfcf7752973`.
- The 3.2.5 component-wise `lstat`/symlink-chain hardening is in `extractZipWithYauzl`. Exact 3.3.0 source still selects `[extractZipWithCli, extractZipWithYauzl]` in that order.
- On Windows, the CLI path invokes `%SystemRoot%\\System32\\tar.exe`, then PowerShell `Expand-Archive`, then `pwsh.exe`; the Yauzl guard is reached only when native archivers are unavailable. Upgrading to 3.2.5 or 3.3.0 alone does not prove the normal Windows path safe.
- Actual adversarial tests of native Windows tar/PowerShell, NTFS reparse points/junctions, ACL behavior and OS-level outbound denial remain NOT RUN. Require tests against the actual native path or a separately reviewed fail-closed route before runtime activation.

## 7. Remaining acceptance gates

- Bun 1.4.4 is absent from the available runner; `bun install --frozen-lockfile --dry-run` remains NOT RUN. Bun 1.4.5 was published 2026-11-19 as a separate security release, but it does not replace the explicit 1.4.4 compatibility test; assess 1.4.5 separately before adoption.
- Offline Evidence Viewer post-label-correction Chromium rerun and native Windows `file://` open acceptance remain NOT RUN. Actual historical delivered ZIP replay remains NOT RUN.
- Fresh TUF metadata/trusted-root rotation: PASS relative to the installed npm trust anchor (see §2); independent provenance of the installed verifier remains NOT VERIFIED.
- Follow-up actual LGPL/compound-license archive document inventory: 14/14 pinned tarball SRI matches; 32 candidate manifest/README/license documents hashed. Four platform LICENSE files (three Windows sharp builds and wasm32) contain Apache markers but no full LGPL/GPL text; the 10 libvips platform archives contain no standalone LICENSE/COPYING/NOTICE. The Windows x64 README enumerates bundled LGPL components (fribidi, glib, libexif, libheif, librsvg, libvips, pango, proxy-libintl). This is not a binary-embedded notice audit or legal determination; source/notice availability, redistribution/linking model and legal obligations remain OPEN.
- Bun 1.4.4 frozen dry-run, actual Windows native extraction/NTFS/ACL/egress acceptance, Viewer native Windows acceptance and historical ZIP replay remain OPEN.
- No package install/execution, lifecycle scripts, GitHub Actions, telemetry, external upload, payment/checkout, credential/security mutation or runtime activation occurred.

## 8. Exact-main verifier fix merged after this audit

- PR #5901 merged to `main` at `dab72714f339e220541c5279dc1e284e50a1f2bc`; `verify_npm_tarball.py` main blob is `ee94dcc31326f1c60f9dcabac38eb5d18394f61d`.
- The fix rejects Windows reserved device names, alternate data streams, invalid characters, trailing dots/spaces, case/Unicode-normalized aliases (including implicit parent directories), and file/directory prefix conflicts. Exact committed source verification reported 35/35 negative cases plus valid fixture PASS and the official HyperFrames tarball audit PASS in memory; no package extraction or execution.
- Evidence report PR #5900 merged to `main` at `562b73258036848f3fcba73fa287821d33b3447c`; both report blob `a16eba8805932f2d79b566b9dc11f214aa8e6cec` and verifier blob above were read back from `main` exactly.


## 9. Windows x64 LGPL source and binary chain (NV02 continuation)

- Actual checksum-verified `@img/sharp-win32-x64@0.35.5` tarball `versions.json` SHA256 `e2611d5d854815a8b33c8a3d2ec649511a9596ccf16844e8eae7cf81e79881c4`: eight LGPL components and versions fribidi 1.0.17, glib 2.90.0, libexif 0.6.26, libheif 1.23.5, librsvg 2.63.2, libvips 8.18.7, pango 1.58.2, proxy-libintl 0.5. All eight match the official sharp-libvips v1.3.4 release/version properties. Receipt JOB-MCP-4be499c5-456f-4116-a7d6-0d29b8b98191.
- [sharp-libvips v1.3.4 exact source](https://github.com/lovell/sharp-libvips/tree/ebb95f8add54eee8bed840e3fb587e4cbec857d7): `versions.properties` blob c1fbc154d9ea9fece19f3a08a335709c18b3ca5e, `THIRD-PARTY-NOTICES.md` blob e6e343ff638ba6d444e1b5b2d66098bf0e9df098, `build/win.sh` blob a92043f73d342c76722065378a9f800b1769414f. Build script downloads versioned static Windows asset, removes its original C++ DLL, and fetches notices from floating main (not a reproducible pin).
- [Windows libvips builder v8.18.7 exact source](https://github.com/libvips/build-win64-mxe/tree/ef19ca09af2453d127453d677c849ccb37cf5694) provides build scripts and patches including GLib, libheif, librsvg, libvips and proxy-libintl. Release asset `vips-dev-x64-web-8.18.7-static.zip` fetched in memory, 9,398,858 bytes, SHA256 `a736af61d3b46499760efa606e469cb14e060445b1f6fd36a1fa2e75009e1197` matches release metadata. JOB-MCP-64b1134f-bdf3-48b5-a670-aae319f0f759 and JOB-MCP-1f302dad-acad-4ff0-b593-4c371daa8d44.
- Actual npm `libvips-42.dll` (19,018,240 bytes, SHA256 `06dab07cc386748513337a31672b1d5269fbc770a14ff403080575665bf0813f`) matches the DLL in that official upstream ZIP byte-for-byte. Actual npm `libvips-cpp-8.18.7.dll` (333,312 bytes, SHA256 `25001dbd05305a0a29119ab49933622c70b4a20ea12ef1d5d20ca40181db53bf`) does NOT match upstream ZIP DLLs. This is consistent with the pinned sharp-libvips Windows script removing the upstream C++ DLL and [sharp v0.35.5 src/binding.gyp](https://github.com/lovell/sharp/blob/v0.35.5/src/binding.gyp) blob 71b2c92f00fd4b028fb4cb05221102af88862192 building the C++ binding on Windows for MSVC ABI changes. No reproducible rebuild or binary-source identity claim for the C++ DLL.
- Source/build-chain mapping is now grounded for the Windows x64 target; this does not establish availability of all eight exact corresponding source archives, all build inputs/patches, source offer, relinking rights, distribution model, or license compliance. No decision to redistribute binaries; maintain DEFAULT_DENY and obtain qualified review before distribution. No extraction to disk, package execution, installation, security changes, Actions or cost.

`LGPL_WIN_X64_VERSION_MAPPING=8_OF_8_MATCH|LIBVIPS_C_DLL=EXACT_UPSTREAM_MATCH|CPP_DLL=SEPARATE_BUILD_NOT_REPRODUCED|CORRESPONDING_SOURCE_COMPLETENESS=OPEN|DISTRIBUTION_COMPLIANCE=OPEN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|DONE=false`


`TRANSITIVE_TARBALLS=125_OF_125_SRI_PASS|LIFECYCLE_INVENTORY=125_OF_125|LICENSE_OBLIGATIONS=OPEN|WS_8_22_1=HIGH_ADVISORY|WS_8_23_0=CANDIDATE_VERIFIED_NOT_LOCKED|ADM_ZIP=ADVISORY_PRESENT_DIRECT_SINK_NOT_FOUND_IN_REVIEWED_CALLSITES|PROVENANCE_SIGNATURES=2_OF_2_PASS|FRESH_TUF=PASS_RELATIVE_INSTALLED_TRUST_ANCHOR|INDEPENDENT_VERIFIER_PROVENANCE=NOT_VERIFIED|BUN_1_4_4=NOT_RUN|WINDOWS_NATIVE_ACL_EGRESS=NOT_RUN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`


## 10. Corresponding-source license text and Windows x64 build-input audit — NV03/NV02, 2026-12-02

### Source archive license-text candidates — 8/8 identified

NV02 inspected the eight SHA-256-matched source archives listed in the preceding source-archive receipt. Seven archives contain direct regular-file license text candidates; GLib's root `COPYING` is a symlink, so its target member `LICENSES/LGPL-2.1-or-later.txt` was read directly from the archive without extracting the link. The candidate texts and hashes are:

| Component | Version | Archive member | License marker | SHA-256 |
|---|---:|---|---|---|
| fribidi | 1.0.17 | `COPYING` | LGPL 2.1 | `20e50fe7aae3e56378ebf0417d9de904f55a0e61e4df315333e632a4d3555d95` |
| glib | 2.90.0 | `LICENSES/LGPL-2.1-or-later.txt` | LGPL 2.1 or later | `fa6f36630bb1e0c571d34b2bbdf188d08495c9dbf58f28cac112f303fc1f58fb` |
| libexif | 0.6.26 | `COPYING` | LGPL 2.1 | `36b6d3fa47916943fd5fec313c584784946047ec1337a78b440e5992cb595f89` |
| libheif | 1.23.5 | `COPYING` | LGPL 3 | `fa81ce652315b013359d6e8e4744335f31a50c7c192907176d3632f78a3b4596` |
| librsvg | 2.63.2 | `COPYING.LIB` | LGPL 2.1 | `dc626520dcd53a22f727af3ee42c770e56c97a64fe3adb063799d8ab032fe551` |
| libvips | 8.18.7 | `LICENSE` | LGPL 2.1 | `dc626520dcd53a22f727af3ee42c770e56c97a64fe3adb063799d8ab032fe551` |
| pango | 1.58.2 | `COPYING` | GNU Library GPL 2 | `d245807f90032872d1438d741ed21e2490e1175dc8aa3afa5ddb6c8e529b58e5` |
| proxy-libintl | 0.5 | `COPYING` | GNU Library GPL 2 | `d245807f90032872d1438d741ed21e2490e1175dc8aa3afa5ddb6c8e529b58e5` |

This is archive-member evidence, not a legal conclusion that every component's complete corresponding-source, notice, relinking or distribution obligations have been satisfied. The upstream `sharp-libvips` third-party notice identifies these libraries as LGPLv3 and states its later-version notice; retain the component-level license texts above and obtain qualified legal review for the actual distribution model.

### Exact Windows x64 build-source mapping

Pinned source references inspected read-only:

- `lovell/sharp-libvips` commit `ebb95f8add54eee8bed840e3fb587e4cbec857d7`: `versions.properties` blob `c1fbc154d9ea9fece19f3a08a335709c18b3ca5e`, `build/win.sh` blob `a92043f73d342c76722065378a9f800b1769414f`, third-party notice blob `e6e343ff638ba6d444e1b5b2d66098bf0e9df098`.
- `libvips/build-win64-mxe` commit `ef19ca09af2453d127453d677c849ccb37cf5694`: build overrides blob `e25d7d0749f63dae8b55b950ccb52bd51d5d00f0`; `build/libheif.mk` blob `a91bae55d5c899d0f369604bc676bf263968966c`; `build/vips.mk` blob `cfb0098181e98a8bd36a4dcea87beee2196b2bdb`; proxy-libintl recipe blob `d1104817084bb3094a0da4160da0e6cd3d901be1`; build script blob `b10ea5320d61fdddebadad48ff8c6d92ff8dabc8`; packaging script blob `41d74b41b07def298b95905f448f521af600ceaf`.
- MXE branch `llvm-mingw-20260924` was resolved in the earlier receipt to commit `c36160b231e66e1cbe032ed54aef7617e8b259da`; relevant base recipe blobs: GLib `a62a1f7a24a58713f011618bbd8f3ed2b988470b`, Pango `f53e4fcdb2235f550ee0b41d27d1e57f75b06af5`, FriBidi `de6d79f7e09b9734d74f598dbda33226a987318c`, libexif `0f777e15994a53086b8e11772ab4915d978351b9`, librsvg `1b85cb9c592bbbf8b30ed4f9593edc64838015d0`.

The effective recipe/patch mapping at the pinned build-win64-mxe tree is:

| Component | Effective version source | Build-specific patch files found | Build behavior relevant to the artifact |
|---|---|---|---|
| fribidi | `build/overrides.mk`, 1.0.17 + SHA-256 | none matching the configured `fribidi-[0-9]*.patch` glob | Meson build, tests/docs disabled |
| glib | MXE pinned recipe, 2.90.0 + SHA-256 | four: `glib-2-dllexport-static`, `glib-2-fixes`, `glib-2-without-gregex`, `glib-2-without-win32appinfo` | custom Meson build; sets `MXE_ENABLE_NETWORK=1` for WrapDB `gvdb` |
| libexif | `build/overrides.mk`, 0.6.26 + SHA-256 | none matching configured `libexif-[0-9]*.patch` glob | custom configure build; NLS disabled |
| libheif | `build/libheif.mk`, 1.23.5 + SHA-256 | one: `libheif-1-fixes.patch` | plugin loading/tests/examples disabled; HEVC dependencies not enabled by default |
| librsvg | `build/overrides.mk`, 2.63.2 + SHA-256 | one file, `librsvg-2-fixes.patch` (contains five patch sections) | Rust/Meson build; sets `MXE_ENABLE_NETWORK=1` during build |
| libvips | `build/vips.mk`, 8.18.7 + SHA-256 | no matching `vips-[0-9]*.patch` in the pinned tree | shared-library build; web-deps plugin disables numerous optional loaders/features |
| pango | MXE pinned recipe, 1.58.2 + SHA-256 | none matching configured `pango-[0-9]*.patch` glob | custom Meson build disables docs/tests/examples/introspection and removes utils subdirectory |
| proxy-libintl | pinned plugin recipe, 0.5 + SHA-256 | one: `proxy-libintl-1-fixes.patch` | static dummy gettext replacement; gettext build disabled and GLib dependency redirected |

The Windows packaging script consumes the `vips-dev-x64-web-8.18.7-static.zip` asset, copies DLLs into the package layout and includes `THIRD-PARTY-NOTICES.md`. The pinned sharp build script removes `libvips-cpp-42.dll` and downloads that notice file from the floating `lovell/sharp-libvips/main` URL. The exact notice blob reviewed for this source snapshot is recorded above, but the build script does not pin that notice URL to the commit.

### Reproducibility and completeness result — still OPEN

The component source versions, checksums, license-text candidates, primary recipes and visible patch sets are now mapped for all eight LGPL components. This materially narrows the source-chain gap, but it is **not** a complete reproducible-build or legal-compliance proof:

1. `container/base.Dockerfile` starts from floating `buildpack-deps:trixie`, installs unversioned apt packages, and clones MXE by branch name rather than immutable commit.
2. The build uses `ghcr.io/libvips/build-win64-mxe:latest`; the OCI publish workflow updates that mutable tag.
3. GLib and librsvg recipes explicitly enable network during build (WrapDB/Cargo-related inputs); those fetched inputs are not all independently pinned and hashed in this source-chain pass.
4. The sharp packaging script fetches `THIRD-PARTY-NOTICES.md` from floating `main`, rather than the reviewed pinned blob.
5. The C++ DLL is a separate build product; the source-to-binary reproduction is not complete for it.
6. Corresponding-source completeness, source-offer/relinking duties, exact distribution/linking model and legal approval remain OPEN.

No source/lock mutation, package extraction/install/execution, runtime activation, telemetry, external upload, Actions, cost or security change was performed. Maintain `HYPERFRAMES=DEFAULT_DENY`, `TIGERIQ_EXECUTABLE=false`, `R05=OPEN`, `DONE=false`.

`SOURCE_LICENSE_TEXT_CANDIDATES=8_OF_8|SOURCE_RECIPE_MAPPING=8_OF_8|PATCH_SET_INVENTORY=8_OF_8|REPRODUCIBLE_BUILD=OPEN_FLOATING_BASE_AND_NETWORK_INPUTS|CPP_DLL=NOT_REPRODUCED|DISTRIBUTION_LEGAL_REVIEW=OPEN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|DONE=false`


## 11. WebSocket advisory fix-source verification and adm-zip disposition — NV03, 2026-12-02

### `ws@8.22.1` HIGH advisory — fix source verified, lock not changed

- The pinned HyperFrames lock still resolves `ws@8.22.1`, inside the affected range `>=8.0.0 <8.23.0` for GHSA-37g9-w4hg-h9qr. A malicious WebSocket peer can send Ping frames while the receiver stops reading, causing automatic Pong responses to accumulate without a bound and exhaust process memory. The advisory identifies `ws@8.23.0` as the fixed 8.x release: https://github.com/advisories/GHSA-37g9-w4hg-h9qr
- Read-only exact upstream fix review: `websockets/ws@ace7248f685b10a87eff882e66c5b37fbee03d63`. The patch adds `maxPendingAutoPongs` (default 60), counts automatic Pong callbacks in flight, terminates the connection when the cap is reached, and decrements the count when each automatic Pong completes. New client and server regression tests assert termination at the configured cap.
- The exact `ws@8.23.0` candidate tarball was previously acquired and SHA-512 verified: 35,696 bytes; SRI `sha512-wCkmX8QMOrKjgO8HW2WyDbTSGeqkocxgDzS9iR79rEAexty6/2qzilx3Ag8Tqf9ykop3irLKle0MtVn5qjVnoQ==`. It satisfies all three parent lock ranges, including runtime `puppeteer-core@25.13.0` `^8.21.3`.
- This is fix-source and candidate-artifact evidence only. The upstream `heygen-com/hyperframes@c740a5048dc3764bfa0baf5e761d12786a198e54` lock still pins `ws@8.22.1`; no upstream lock mutation or frozen Bun install was performed. Do not describe the advisory as remediated until the exact runtime lock resolves 8.23.0 (or later), the frozen-lockfile compatibility test passes, and the resulting package graph is read back. HyperFrames remains DEFAULT_DENY.

### `adm-zip@0.6.1` — evidence-based reachability disposition, not cleared

- GHSA-mv5w-h6hm-qcp7 / CVE-2026-116137 reports canonical ZIP-name collision validation bypass through `adm-zip@0.6.1`; GitHub's advisory currently supplies no supported affected-version range or patched version: https://github.com/advisories/GHSA-mv5w-h6hm-qcp7
- Exact pinned HyperFrames CLI source review at commit `c740a5048dc3764bfa0baf5e761d12786a198e54` found the reviewed Lottie path uses bounded raw ZIP preflight followed by in-memory `getEntries()` / `getData()`; the reviewed project-publish path uses `addFile()` to create ZIPs. No `extractAllTo()` or `extractEntryTo()` sink was found in those reviewed CLI paths.
- This reduces direct reachability for the described extraction-based bypass but does not prove zero reachability across every call path, nor does it prove the package is safe. Exact-package adversarial canonical-collision execution and a vendor fix remain outstanding.
- Disposition remains `ADVISORY_PRESENT|REACHABILITY_REDUCED_NOT_CLEARED|NO_FIXED_VERSION_LISTED|DEFAULT_DENY`. Do not mark clean/not-affected or silently remove the advisory.

`WS_FIX_SOURCE=VERIFIED|WS_8_23_0_CANDIDATE_SRI=VERIFIED|UPSTREAM_LOCK=8.22.1_UNCHANGED|WS_REMEDIATED=false|ADM_ZIP=REACHABILITY_REDUCED_NOT_CLEARED|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|DONE=false`

No dependency/lock mutation, package extraction/install/execution, runtime activation, Actions, telemetry, credential/security change, payment, or Production action occurred.


## 12. Upstream adm-zip canonical-collision patch review — NV03, 2026-12-02

### Upstream PR #588 is a candidate patch, not a released fix

- Upstream repository: `cthackers/adm-zip`, PR #588, title: `fix(#587): reject archive when entry names differ textually but resolve to the same path on disk`. GitHub readback on 2026-12-02 reports the PR as OPEN; npm and upstream release listings still identify v0.6.1 as the latest release. Do not treat this PR as a published package or a fixed version.
- The proposed patch adds archive-load rejection for normalized duplicate names and file/ancestor collisions in `zipFile.js`; it adds per-extraction `dev:ino` tracking for filesystem-level collisions in synchronous `extractAllTo`.
- Exact current PR patch was read for `adm-zip.js`, `zipFile.js`, and `test/issue_587/issue_587.test.js`. No patch was applied to TigerIQ or the pinned HyperFrames dependency.

### Independent upstream reviewer found a concrete false-positive defect

- Upstream review comment #7286591699 reports a Windows 11 / NTFS reproduction: `fileId()` returns `null` when `stat.ino` is zero, but the patch still inserts that `null` into `written` and checks it for later entries. A custom filesystem returning `ino=0` therefore causes unrelated files to be treated as duplicate identities on a subsequent `overwrite=true` extraction. The reviewer supplied a concrete guard: only add/check non-null file IDs.
- The same reviewer reports the PR's focused suite at 18 passing / 1 skipped on Windows with a minimal test harness, not a full Mocha suite; existing test files were unchanged, while `test/mbcs` was not run. This is useful upstream evidence, not TigerIQ exact-package acceptance.
- Additional boundaries explicitly noted in the PR description/review: the case-insensitive `A`/`a` identity check is synchronous-`extractAllTo` only; `extractAllToAsync` and the directory branch of `extractEntryTo` retain collision/overwrite gaps. The reviewer also identifies a pre-existing partial-load hazard: `readEntries()` sets `loadedEntries=true` before validation completes, so a caller that catches a read error may subsequently operate on a partially loaded archive instance.
- The current PR patch still contains `fileId = (st) => (st && st.ino ? st.dev + ":" + st.ino : null)` and unconditionally calls `written.add(fileId(...))`; no follow-up correction is present in the exact patch readback.

### TigerIQ disposition

- Do not vendor or rely on PR #588 as a mitigation in its current state. It is unmerged/unreleased and has a reviewer-confirmed false-positive defect plus documented async/API coverage gaps.
- Keep the existing HyperFrames call-site assessment narrow: reviewed pinned CLI paths did not expose `extractAllTo()` / `extractEntryTo()`; this reduces the described extraction-path reachability but does not clear the advisory or prove no alternate path exists.
- Required before reconsideration: upstream maintainer fixes the null-identity defect; tests cover zero/missing inode identity and exact behavior on NTFS plus async and single-entry extraction; a released artifact is independently SRI-verified; then TigerIQ tests the exact locked package and re-reads the resulting dependency graph. Do not change the lock based on an open PR branch.

`ADM_ZIP_PR588=OPEN_UNRELEASED|UPSTREAM_REVIEW_FALSE_POSITIVE=CONFIRMED_REPORT|ASYNC_AND_SINGLE_ENTRY_GAPS=OPEN|VENDOR_PATCH_ACCEPTED=false|ADM_ZIP_ADVISORY=OPEN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`


## 13. `ws@8.23.1` release and SRI corroboration — NV03, 2026-12-02

- Fresh public npm version history identifies `ws@8.23.1` as the latest 8.x release, published 2026-11-27; its release notes include stricter RFC 7692 window-bits and RFC 6455 WebSocket-Version validation. The prior verified `8.23.0` candidate remains the first fixed 8.x release for GHSA-37g9-w4hg-h9qr; `8.23.1` is a newer candidate that includes the later protocol-validation changes.
- Exact registry tarball URL corroborated in two independently maintained public lockfiles:
  - Leaflet `package-lock.json`, commit `5ae575c8110fa2b2599fd5d76f893f0027668a7e`, Git blob `a48776cd63e570a269a61951af2f6cc50065ed34`.
  - Logseq `codemirror-upstream-npm-lock.json`, commit `4417595351738975b5ca301670cff81d53ca652f`, Git blob `abd9d0a3f29a87d0a24a078e792d61ad6ce135b6`.
- Both independently record:
  - Tarball: `https://registry.npmjs.org/ws/-/ws-8.23.1.tgz`
  - SRI: `sha512-1rzWDSN0NOi3tpwgHsQExjWRoKUGtjCkJ2gZRaaRtzhYLboMytOI9pj9PU7yCgY37auqdd4OyLofZDbkeuZmPA==`
- This materially improves candidate integrity corroboration beyond the prior 8.23.0-only receipt. It is still **not** direct acquisition/hash verification of the 8.23.1 tarball bytes, nor publisher provenance, nor a Bun 1.4.4 frozen-lockfile result.
- `8.23.1` satisfies the previously audited HyperFrames parent range `^8.21.3`, but the upstream HyperFrames lock remains unchanged at `8.22.1`. Do not edit the dependency lock until exact artifact bytes/provenance and the authorized Bun 1.4.4 frozen dry-run are available; then read back the resolved graph and rerun exact-scope tests.

`WS_8_23_1=PUBLIC_RELEASE|SRI_CORROBORATED_2_LOCKFILES|TARBALL_BYTES=NOT_ACQUIRED|PROVENANCE=NOT_VERIFIED|HYPERFRAMES_LOCK=8.22.1_UNCHANGED|BUN_1_4_4_DRY_RUN=NOT_RUN|WS_REMEDIATED=false|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`


## 14. Bun 1.4.4 Windows artifact digest preflight — NV03, 2026-12-02

- Exact Windows x64 release asset URL: `https://github.com/oven-sh/bun/releases/download/bun-v1.4.4/bun-windows-x64.zip`.
- SHA-256 for Windows x64: `cd2c0fccc78f3ede1f50ca827a15f063eda13d4d150a3d0674f4f6e323d864a5`.
- SHA-256 for Windows x64 baseline: `0f20ce6674d4f2dbcc8c5d59fdf99f7ba45f8c3b367e0f5781cbfa30a1c78d99`.
- Primary source: official `oven-sh/bun` repository file `scripts/build/ci-images/spec.ts`, blob `067b9de1a0df6af89b4ebf7c6f721aad273b1fb9`; its Bun release section identifies version 1.4.4 and maps the Windows hashes.
- Independent corroboration: `supabase/cli` `mise.lock`, blob `02276b46ba9e79c0cfc66d0da291983126548c40`, pins the same official Windows x64 and baseline URLs to identical SHA-256 values. The public Bun 1.4.4 release page identifies tag commit `38afee6` as GitHub-verified signed.
- This closes the **digest identification** substep only. No Windows ZIP bytes were acquired or hashed in this session; no detached release-signature verification, isolated extraction, executable version check, or Bun 1.4.4 frozen-lockfile dry-run was performed. The session still has no authenticated Windows/PC01 executor.
- When the isolated runner is available, select the architecture-appropriate asset, verify the exact SHA-256 before extraction, separately verify the official release signature/trust chain as required by the acceptance procedure, extract to a disposable isolated location, confirm `bun --version` is exactly `1.4.4`, and run the frozen-lockfile dry-run without lifecycle execution. Continue to require native Windows extraction/NTFS/ACL/egress acceptance independently.

`BUN_1_4_4_WIN_X64_SHA256=CORROBORATED|BASELINE_SHA256=CORROBORATED|RELEASE_BYTES=NOT_ACQUIRED|DETACHED_SIGNATURE=NOT_VERIFIED|EXTRACTION=NOT_RUN|VERSION_EXECUTION=NOT_RUN|FROZEN_DRY_RUN=NOT_RUN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`


## 15. Bun 1.4.4 detached checksum-signature procedure identified — NV03, 2026-12-02

- Read the exact-version upstream file `oven-sh/bun` tag `bun-v1.4.4`, `dockerhub/debian/Dockerfile`, blob `af6f21e3bef30121bb497b0c3c5068c7e5839530`.
- The release's own Docker build procedure embeds the Robobun public key, downloads `SHASUMS256.txt.asc`, verifies the detached signature with:
  `gpg --batch --assert-signer F3DCC08A8572C0749B3E18888EAB4D40A7B22B59 --verify --output SHASUMS256.verified.txt SHASUMS256.txt.asc`
  and only then checks the selected archive with `sha256sum -c` before unzip.
- The detached-manifest signer fingerprint is `F3DCC08A8572C0749B3E18888EAB4D40A7B22B59`. Do not confuse it with the separate GitHub-verified release-tag signing key ID `B5690EEEBB952194`.
- This establishes the exact upstream verification mechanism and trust fingerprint for the future runner. It is **not** a completed signature check in this session: neither `SHASUMS256.txt.asc` nor the Windows ZIP bytes were acquired here, and GPG verification / checksum validation were not executed.
- Runner acceptance sequence is now precise: obtain the exact v1.4.4 signature manifest and Windows ZIP from the official release; import the pinned Robobun key; assert the exact fingerprint and verify the detached signature; verify the Windows x64 SHA-256 from the signed manifest against `cd2c0fccc78f3ede1f50ca827a15f063eda13d4d150a3d0674f4f6e323d864a5`; only then extract in a disposable isolated directory and confirm `bun --version` = `1.4.4`. Follow with frozen-lockfile dry-run and native Windows acceptance.

`BUN_1_4_4_SIGNATURE_PROCEDURE=EXACT_TAG_SOURCE_VERIFIED|SIGNER_FINGERPRINT=F3DCC08A8572C0749B3E18888EAB4D40A7B22B59|DETACHED_SIGNATURE_EXECUTION=NOT_RUN|RELEASE_BYTES=NOT_ACQUIRED|FROZEN_DRY_RUN=NOT_RUN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`
