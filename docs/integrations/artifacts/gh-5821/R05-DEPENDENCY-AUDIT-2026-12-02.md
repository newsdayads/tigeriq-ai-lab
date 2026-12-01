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
