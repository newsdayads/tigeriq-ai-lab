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

## Remaining R05 gates — NOT PASS

1. Exact HyperFrames 0.9.106 tarball bytes + full official npm SHA-512 SRI/provenance (upstream publish confirmed; bytes/SRI still missing).
2. Bun 1.4.4 frozen-lockfile dry-run.
3. Full transitive package-byte, lifecycle, advisory and license audit.
4. Adversarial archive tests against actual package extraction code.
5. Authenticated Windows runtime test and outbound-network-deny canary.

HyperFrames remains `DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`; Work Order `DONE=false`. No dependency upgrade, install, telemetry, cloud render/upload, checkout/payment, credential/security mutation, GitHub Actions, merge or production action occurred.
