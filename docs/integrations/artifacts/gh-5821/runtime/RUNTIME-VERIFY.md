# Biên nhận kiểm thử — TigerIQ Offline Evidence Viewer

Date: 2026-12-02
Artifact: `index.html`
Current SHA-256: `f4b00fe76bd2c5cee35757a9cb95fc7e5ab5089811149300b16dbb7c31fb946e`
Current size: 24140 bytes

Behavioral test source SHA-256: `55ad7c3abac905e1507e6d7a12ebdc8307113fabfb750305c6b2a3fd00a0c7ba` (23,634 bytes; pre-label-correction test artifact)

## Environment
- Chromium 144.0.7559.96
- Playwright Python 1.57.0
- Python 3.13.5
- The exact pre-correction HTML bytes above were loaded into an isolated Chromium document context.

## Results
- Initial overview screen: PASS
- Four top-level screens (overview, incident, timeline, readiness): 4/4 PASS
- Three-scene selection and `aria-pressed` state: 3/3 PASS
- Incident evidence receipts displayed: 2/2 PASS
- Markdown report download: PASS; expected filename and report content verified
- Keyboard-only navigation: PASS; Tab/Enter switches top-level views and scene selection
- Desktop viewport overflow: none
- Mobile viewport (390×844) overflow: none; scene 3 interaction PASS
- JavaScript page errors: 0
- External HTTP(S) requests: 0

## Post-test source correction
Five visible OpenSRE labels were corrected after the behavioral test. No JavaScript, CSS, navigation, scene, or export logic changed. The corrected source was re-read and its SHA-256 manifest verified, but Chromium interaction tests were not rerun after this text-only correction.

## Limitation
The host browser policy rejects direct `file://` navigation with `ERR_BLOCKED_BY_ADMINISTRATOR`; the test therefore loaded the exact file bytes into Chromium's isolated document context. This verifies the application DOM, JavaScript interactions, responsive layout and export behavior, but is not a native Windows file-open acceptance test. PC01 authenticated Windows runtime verification remains pending.

## Security boundary
Single HTML file; embedded CSS, SVG and JavaScript; no third-party packages, remote fonts, external scripts, service workers, telemetry, network API, credentials, background scheduler or repair loop. HyperFrames remains `DEFAULT_DENY`; OpenSRE runtime is not imported or invoked.

## R05 version-label correction — 2026-12-02

The readiness view's package label and scene caption were corrected from the superseded `0.9.105` reference to the current Work Order target `0.9.106`. The footer snapshot date and source list were refreshed. This is a visible-text-only change: no JavaScript, CSS, navigation, scene interaction, or report-export logic changed. The previously recorded Chromium interaction evidence still applies to the unchanged behavior; the exact post-correction bytes were not rerun in Chromium. Native Windows file-open and PC01 acceptance remain pending.

The footer link now opens the authoritative Work Order #5821 rather than the already-merged static-pilot PR; the source list includes the current evidence-correction PR #5887. Visible-text/link-only update; no application logic changed and no new Chromium run is claimed.

R05 security-path correction — exact 0.9.106 source audit confirms the Windows install path invokes `@puppeteer/browsers@3.2.4` default unpack; the non-Windows custom `unzip` fallback does not protect Windows. Viewer notice/gate and exported report were updated to name the required >=3.2.5 hardening. Text-only UI/report update; no JavaScript control flow changed and no new Chromium run is claimed.

Correction: 3.2.5 is the minimum fixed floor. Exact `fileUtil.ts` blob `e529ad0a67d48f0fc9fad3b6d399eb223b75d80` is present in both tags `browsers-v3.2.5` and `browsers-v3.2.7`, confirming the component-wise `lstat` guard already exists in 3.2.5. This is a text-only correction; no executable behavior changed.

Viewer evidence source list now includes PR #5888, which carries the byte-identical, previously self-tested offline npm tarball auditor. Footer/report text only; no application logic changed and no new Chromium run is claimed.
