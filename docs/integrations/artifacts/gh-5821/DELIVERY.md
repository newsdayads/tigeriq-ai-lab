# GH-5821 — Static pilot delivery receipt

**Scope:** Complete static/local pilot outputs only. This receipt does not close Work Order #5821 and does not authorize HyperFrames, OpenSRE, PC01 or production runtime activation.

## Verified source basis

- Work Order: [#5821](https://github.com/newsdayads/tigeriq-ai-lab/issues/5821)
- PR: [#5822](https://github.com/newsdayads/tigeriq-ai-lab/pull/5822)
- Incident source: [#5820](https://github.com/newsdayads/tigeriq-ai-lab/issues/5820)
- Source policy: [#504](https://github.com/newsdayads/tigeriq-ai-lab/issues/504)
- Pinned external references and security findings are documented in [the pilot review](../../diagram-sre-video.md).

## Deliverables in the handoff bundle

- `architecture.svg` and `architecture.png`: trust-boundary architecture diagram.
- `incident-5820-evidence.md`: source-grounded incident evidence brief. Two successful enumeration receipts are preserved; no root cause is inferred.
- `pilot-video.html`: editable offline three-scene timeline with local SVG scene assets and navigation.
- `pilot-video.mp4`: H.264, 960×540, 12 fps, 72 frames, 6.000 seconds.
- `scene-01.svg` through `scene-03.svg`: editable source scenes.
- `video-contact-sheet.png`: visual preview.
- `verification.json` and `SHA256SUMS`: render, media, local-only and integrity receipts.

## Local verification results

| Check | Result |
|---|---|
| SVG XML parse | 4/4 PASS |
| SVG renderer repeatability | 3/3 scenes byte-identical across two CairoSVG 2.8.2 passes |
| HTML local-only source scan | 5/5 PASS; no external URL, remote font, script source or image source |
| Source-frame repeatability | 3/3 scenes; 24 source PNG frames per scene identical |
| MP4 metadata | H.264, 960×540, 12 fps, 72 frames, 6.000 s |
| Decoded MP4 still-scene check | 3/3 PASS; per-scene mean absolute RGB delta ≤0.020541 against threshold 0.03 |
| Bundle integrity | ZIP test PASS; all SHA256SUMS entries PASS |

Renderer: CairoSVG 2.8.2 for SVG rasterization; FFmpeg 7.1.5/libx264 for MP4. No npm package was installed and no external network request was made by the render pipeline.

**Interactive browser click-through is NOT VERIFIED:** a bounded Chromium headless attempt did not exit in this container. The HTML source was checked for local-only asset references; the MP4 was generated directly from the exact SVG scene sources, not through HyperFrames.

## Bundle integrity

- ZIP: `tigeriq-selective-pilot-deliverables.zip`
- ZIP SHA-256: `2006851fb6ac06a0d8ce77ed10145f93545bae2c902b2318b358badaf2fa9758`
- MP4 SHA-256: `7e481c4d3a6cf12c7d4c22dbeeb0e625aec6e6fefd68e85fc9821295a55af9f5`
- Architecture SVG SHA-256: `c0b333bbc0a087c99080b48a885b95b80dab9b7dad12d2f1e05c1515d6cf38ee`
- Verification JSON SHA-256: `b6ad536d0de11950209738493f892a991057b6a6030e4ca47e28e6f0d94fceda`

Full per-file checksums are in `SHA256SUMS` inside the handoff bundle.

## R05 follow-up — current acceptance status (2026-12-02)

The static/local pilot deliverables above remain the completed product output of PR #5822. This delivery receipt does **not** mean HyperFrames/OpenSRE runtime activation or Work Order completion.

### Verified since the original pilot receipt
- Exact HyperFrames CLI 0.9.106 tarball was acquired and audited in bounded memory: 8,759,250 compressed bytes, 764 members, 26,829,613 summed member bytes; SHA-1 `eee9f72355bd3477ced03c974fe40e0b4e0f3ee8`, SHA-512 SRI `sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw==`. No package extraction, install or execution.
- npm publish/SLSA: 2/2 DSSE signatures + Rekor inclusion verified; fresh TUF root/metadata rotation validated relative to the installed npm trust anchor. Independent provenance of the installed verifier and durable rollback history remain unverified.
- Exact transitive lock closure: 125/125 actual registry tarballs SHA-512 matched; 125 package records / 146 dependency edges. 19 selected lifecycle hooks inventoried; none executed.
- Tarball auditor exact-main tests: 35/35 negative cases rejected, valid fixture accepted, official HyperFrames tarball audit passed in bounded memory. Portable-path validation does not prove native Windows extraction safe.
- Windows extractor harness self-test: 8/8 on Linux; actual Windows native extractor/NTFS behavior remains untested.
- Windows x64 LGPL component version mapping: 8/8 matches pinned sharp-libvips v1.3.4 source. C libvips DLL byte-match is reported from the cited artifact receipt; C++ DLL is a separate build and not reproduced. Corresponding-source completeness and distribution compliance remain OPEN.
- Offline bundle verifier: current exact-main blob `0f57907e9854799e435268680b818d559583b6bd`; Python 3.13.5 `py_compile` PASS and self-test 41/41 adversarial cases PASS. This validates the verifier and synthetic fixtures only, not the historical delivered ZIP or HyperFrames extraction.

### Remaining product/security acceptance — NOT PASS
1. Bun 1.4.4 GPG good signature and `bun install --frozen-lockfile --dry-run --ignore-scripts --no-save` both PASS (exit 0); Windows archive SHA-256 matched signed manifest. Fingerprint was pinned from upstream Dockerfile but is not independently GPG-certified. No package install, lifecycle execution, lock mutation or runtime activation occurred. Isolated executable extraction/install remain NOT RUN.
2. Actual Windows `tar.exe`/PowerShell extraction, NTFS junction/reparse-point behavior, ACL acceptance and OS-level outbound-deny canary remain NOT RUN.
3. Offline Viewer candidate HTML blob `f34a3ba2da0474b9ef2d3bb5c27f301c85da802b` (25,862 bytes; SHA-256 `44fc5ab878e55f8285e8aca5a81aae97dcb4bbe2c1829e32d9617e2de4cc974e`) received 28/28 browser checks plus 5 additional trusted-keyboard conditions (33 distinct conditions). The final visible Bun-status HTML (26,248 bytes; SHA-256 `de2dd04d14a0725249bad051eef00f2f401195b782322feb4e9f30bc7ef79ffb`) was independently verified on exact bytes: browser 28/28 PASS and trusted-keyboard 8/8 PASS, with five additional distinct keyboard conditions (33 distinct total); evidence is PR #5934 comment #7427197292. Historical delivered ZIP replay remains NOT RUN; the separate TEST ZIP integrity suite 17/17 is not historical replay. Explorer double-click remains NOT TESTED. Historical delivered ZIP replay remains NOT RUN; separate TEST ZIP integrity suite was 17/17, not historical replay. Explorer double-click: NOT TESTED.
4. LGPL corresponding-source availability, source-offer/relinking obligations and intended distribution model remain OPEN; obtain qualified legal review before redistributing binaries.
5. Pinned `ws@8.22.1` HIGH advisory remains open; `ws@8.23.1` is a checksum/SRI-verified candidate only; the lock remains at `ws@8.22.1` and is unchanged. `adm-zip@0.6.1` advisory remains present; reviewed direct extraction sinks were not found, so reachability is reduced, not dismissed.
6. Independent provenance of the installed TUF verifier and durable rollback history remain NOT VERIFIED.

`STATIC_PILOT=DELIVERED|HYPERFRAMES_TARBALL_AUDIT=PASS_IN_MEMORY|TRANSITIVE_TARBALLS=125_OF_125_SRI_PASS|TAR_PATH_TESTS=35_NEGATIVE_PLUS_VALID_PASS|BUNDLE_VERIFIER=41_OF_41_PASS|WINDOWS_HARNESS=8_OF_8_LINUX_ONLY|WINDOWS_NATIVE=NOT_RUN|BUN_1_4_4_SIGNATURE=GPG_GOOD_SIGNATURE_QUALIFIED|FROZEN_DRY_RUN=PASS_EXIT_0|VIEWER_CANDIDATE_BROWSER=28_OF_28|TRUSTED_KEYBOARD=5_ADDITIONAL|FINAL_STATUS_UPDATE_RERUN=PASS_EXACT_HTML_SHA|EXPLORER_DOUBLE_CLICK=NOT_TESTED|VIEWER_POST_LABEL_CHROMIUM_RERUN=PASS_EXACT_HTML_SHA|HISTORICAL_ZIP_REPLAY=NOT_RUN|LICENSE_OBLIGATIONS=OPEN|WS_HIGH=OPEN|ADM_ZIP=ADVISORY_PRESENT|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`

No package install/execution, telemetry, external upload, payment/checkout, credential/security mutation, GitHub Actions or runtime activation occurred.


## Superseding exact-head review update — 2026-12-05

NV02 independently verified the final HTML bytes on PR #5934 HEAD `203b8f90ed4d88db6c37b1b4ccb876c960a93183`:
- `runtime/index.html`: 26,248 bytes; SHA-256 `de2dd04d14a0725249bad051eef00f2f401195b782322feb4e9f30bc7ef79ffb`.
- Chrome browser suite: 28/28 PASS; trusted-keyboard suite: 8/8 PASS, of which five are additional distinct conditions. Total distinct conditions = 33, not 36.
- Evidence: PR #5934 comment #7427197292; PC01 evidence `JOB-MCP-99f81a2c-5838-4ac8-8dc1-8c89e0a43699`, SHA-256 `24dbeaf35ac6f7d40203f92dc242203c401a5db61cd57524c63d824c0cf44fe4`, readback 4,998/4,998 bytes.
- Explorer double-click and OS-level outbound-deny remain NOT TESTED. The browser's offline/URL-blocked context is not proof of OS-level egress denial.

Dependency status correction: `ws@8.23.1` is the verified candidate (35,940-byte tarball; SRI and SHA-256 verified; six static assertions PASS), superseding the earlier `8.23.0` candidate wording. HyperFrames lock remains at `ws@8.22.1`; no lock mutation or install occurred. The HIGH advisory remains open until controlled lock remediation and exact dependency-graph verification. See #5821 comment #7426704840.

All remaining R05 boundaries remain open: historical delivered ZIP replay; native Windows hostile extraction/NTFS/ACL/OS-egress; Apache/LGPL legal disposition; `adm-zip@0.6.1` advisory; `@puppeteer/browsers@3.3.1` HOLD; independent TUF verifier provenance. `HYPERFRAMES=DEFAULT_DENY`, `TIGERIQ_EXECUTABLE=false`, `R05=OPEN`, `DONE=false`.
