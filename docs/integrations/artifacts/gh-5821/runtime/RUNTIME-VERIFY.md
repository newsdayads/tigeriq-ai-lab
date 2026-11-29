# Biên nhận kiểm thử — TigerIQ Offline Evidence Viewer

Date: 2026-11-29
Artifact: `index.html`
Current SHA-256: `87e3dd2f757e1a9cea5fda6a98f5c199cdb21153f04bb5eaebc098752d3452a0`
Current size: 23,593 bytes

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
