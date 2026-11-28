# GH-5821 — Offline HTML interaction verification

**Result:** PASS for the editable three-scene navigation behavior in an isolated Chromium harness.

## Exact inputs

- Delivery bundle: `tigeriq-selective-pilot-deliverables.zip`
- Bundle SHA-256: `2006851fb6ac06a0d8ce77ed10145f93545bae2c902b2318b358badaf2fa9758`
- `pilot-video.html` SHA-256: `cf9484b370a8c3eb81499a9ab220c2e564094502e9e9d4ea57f0d37c1da6d490`
- Scene SVGs were loaded as exact bytes from the same verified ZIP:
  - scene-01.svg: `aa9b445ddde5516a556b86712faa7fb6af7da0f75556018e7ec8275c8a01723d`
  - scene-02.svg: `e18051a7c7de6d65e65f6b94513d6e036c9e08466abcfed69c5ce76f7f287573`
  - scene-03.svg: `6f2bcff34335336429331b3d2ca68ca5de14ba4d1cd85d0420efa723681ce859`

## Harness

- Chromium 144.0.7559.96; Playwright Python 1.57.0.
- HTML was loaded into an isolated page. A virtual local origin was used only so relative SVG references could resolve; request interception served each SVG directly from the verified ZIP bytes. All other requests were aborted and counted.
- No external network request was made. No dependency was installed.

## Interaction assertions

Clicked scene sequence `1 → 2 → 3 → 1`.

Each of the four steps passed:
1. The image source changed to the selected `scene-0N.svg`.
2. The corresponding descriptive alt text updated.
3. Exactly one navigation button had `aria-current="true"`, matching the selected scene.
4. The SVG image decoded successfully with natural width 960 pixels.

All three SVG assets were served from the ZIP. External requests: **0**. Failed requests: **0**.

## Scope and limitations

This verifies the page's click handler, selection state, accessibility state and SVG decoding in the isolated Chromium harness. The sandbox browser policy blocked direct `file://` and localhost navigation, so this is **not** a native file-open test in the user's Windows browser. It does not test HyperFrames, Windows runtime behavior, or any R05 security gate.

**State:** `HTML_INTERACTION=PASS_ISOLATED_HARNESS`; `HYPERFRAMES=DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`; Work Order #5821 remains open and `DONE=false`.
