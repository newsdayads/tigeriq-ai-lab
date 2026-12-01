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


## Embedded-content and URL-scheme hardening — 2026-12-02

Verifier source: PR #5897, branch `fix/gh5821-offline-verifier-active-content-20261202`.
Current verifier blob: `8349188086fa0ab8351dc9dfc3d45fbd0b1d8d3c`.

Additional checks now reject:
- Inline SVG and active embedded HTML tags (`iframe`, `object`, `embed`, `applet`, `portal`, `frame`, `frameset`).
- `srcdoc`, object `data`, HTML meta refresh, and HTML import links.
- Any explicit URL scheme (including `file:`, `data:`, `javascript:`, and `blob:`) in checked HTML URL attributes and CSS URL references.
- SVG CSS `url()` references with explicit schemes, including `file:`.

New self-test fixtures cover inline SVG, iframe srcdoc, object data, file-scheme HTML URL, meta refresh, and file-scheme SVG CSS. They are part of the source test suite but have **not** been run as a full exact-branch suite in this session.

Isolated scanner-logic tests run in this session:
- HTML parser: 1 benign fixture accepted; 8 active/embedded/scheme fixtures rejected.
- SVG parser/CSS checks: 1 benign fixture accepted; 5 active/scheme fixtures rejected.
- These tests exercise the scanner logic in isolation. They do **not** constitute `python -m py_compile verify_bundle.py` or `python verify_bundle.py --self-test` against the exact GitHub branch file.

PR #5897 remains Draft pending exact-source full-suite execution and independent review. No package execution, HyperFrames runtime activation, Windows extraction, network canary, merge, or publication is claimed.


## Strict parser hardening — 2026-12-02

Verifier source blob: `4a558146677860f24b5689ea030437f6cddcc0e0`.

Three additional fail-closed checks and regression fixtures were added to the Draft PR:
- Reject duplicate HTML attributes before building the attribute map, preventing parser/browser first-vs-last attribute interpretation differences.
- Reject CSS backslash escapes in HTML style attributes/style blocks and SVG style attributes/style blocks. This deliberately uses a conservative rejection rule rather than attempting CSS escape decoding.
- Require balanced, correctly nested HTML start/end tags and reject unclosed elements. This is a strict accepted-markup subset check using Python HTMLParser; it is not a WHATWG HTML5 parser and does not claim full browser-equivalent parsing.

Added self-test fixtures: duplicate `http-equiv` attributes, escaped CSS `url()`, and malformed HTML nesting. The source test suite now contains 26 adversarial cases by static count. **The exact-source `py_compile` and full `--self-test` have NOT been run in this session**, so no PASS is claimed. These changes remain pending local exact-source execution and independent review.


## Self-closing HTML compatibility correction — 2026-12-02

- Follow-up static review found that Python HTMLParser routes self-closing tags through start/end callbacks. The strict nesting guard now handles self-closing tags explicitly and does not misclassify valid void elements as malformed.
- The positive synthetic fixture now uses a self-closing `img` element to cover this path.
- Updated verifier blob: `284a51753cb96a10c12bb067c523ba5c7a3dc6f3`.
- This correction has only been statically read back; exact-source compile and full self-test remain NOT RUN.


## Self-test source-boundary repair — 2026-12-02

- Static review of the exact branch readback found a missing newline between `write(base,blobs)` and the following `with zipfile.ZipFile(...)` statement in the self-test setup.
- Corrected the statement boundary on this branch. Current verifier blob: `9137b8b7d0b2fddf8517120a6bc72a319dca409f`.
- GitHub readback confirms the corrected newline and the prior malformed join is absent.
- Exact-source `py_compile` and `--self-test` have **NOT RUN** after this correction; no automated test pass is claimed. Keep PR Draft and do not merge until exact-source tests reach 100%.


## Exact-source verifier acceptance retest — 2026-12-02

- Exact source was retrieved through the GitHub connector and materialized byte-for-byte in the local Python runner. Git object hash computed from the local bytes matches the current GitHub source blob exactly: `361f4a489c90ce10e1c0b5ef19b15ab5409b70b6`.
- Runtime: Python 3.13.5, Linux x86_64; standard-library-only execution with `-S` (site startup disabled).
- `python -S -m py_compile verify_bundle.py`: **PASS**.
- `python -S verify_bundle.py --self-test`: **PASS**, 36/36 adversarial archive cases rejected as expected; positive synthetic bundle accepted. Positive control includes local fragment-only CSS references in HTML and SVG.
- New regressions cover relative/backslash HTML paths, `<base>` URL override, relative CSS URLs, SVG XML stylesheet processing instruction, relative SVG href, relative SVG CSS URL, DTD/entity declarations, non-SVG root names, and `xml:base`.
- During this exact-source run, earlier defects were found and corrected: missing `__main__` entrypoint (previous invocation exited 0 without executing tests), malformed `ffprobe` block indentation, and scanner gaps for local path/stylesheet resolution. This retest supersedes prior statements that the exact-source suite was not run.
- The only self-test stderr is Python's expected `zipfile.UserWarning: Duplicate name: 'README.md'` while constructing the duplicate-member adversarial fixture; process exit is 0 and the duplicate archive is rejected as expected.
- This verifies the TigerIQ offline bundle verifier and synthetic fixtures only. It does **not** verify the actual HyperFrames package, `adm-zip` extraction, the delivered ZIP bytes, Bun dependency resolution, Windows/NTFS/ACL behavior, or the OS-level outbound-network-deny canary.
- No npm install, package execution, Windows runtime activation, network request, GitHub Actions, merge, or publication occurred.

`SOURCE_BLOB=361f4a489c90ce10e1c0b5ef19b15ab5409b70b6|PY_COMPILE=PASS|SELF_TEST=36_OF_36|INDEPENDENT_REVIEW=NOT_YET|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`


## Script egress/navigation hardening retest — 2026-12-02

- Further static adversarial review found the HTML inline-script scanner did not explicitly reject static module imports, `new Image()` network loads, or location/window navigation APIs.
- The scanner now rejects import/export tokens, Worker/SharedWorker/Image/Audio constructors, `window.open`, location navigation, document.location, and explicit URL schemes in inline script blocks.
- Added three regressions: static module import, `new Image()` with remote URL, and `window.location` navigation.
- Exact source Git blob: `d3c05d30067737b24649215b49ea89960b754030`; local Git object hash matched byte-for-byte.
- Python 3.13.5: `python -S -m py_compile verify_bundle.py` **PASS**; `python -S verify_bundle.py --self-test` **PASS 39/39** with positive synthetic fixture accepted.
- This remains verifier-only synthetic evidence; package extraction and R05 runtime gates remain untested.

`SOURCE_BLOB=d3c05d30067737b24649215b49ea89960b754030|PY_COMPILE=PASS|SELF_TEST=39_OF_39|INDEPENDENT_REVIEW=NOT_YET|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|DONE=false`


## SVG presentation-attribute CSS escape hardening — 2026-12-02

- Root cause: the SVG verifier applied CSS URL/escape checks to `style=` and `<style>` content, but SVG presentation attributes such as `fill`, `filter`, `clip-path`, `mask`, and `marker-*` can also carry CSS `url()` references.
- RED reproduction against the exact pre-fix main source blob `d3c05d30067737b24649215b49ea89960b754030`: a valid synthetic bundle containing `fill="url(\\68ttps://attacker.invalid/x)"` was incorrectly accepted (`verify()` returned PASS).
- Fix: apply the existing conservative `css_reference_errors()` policy to every SVG attribute value, retaining fragment-only CSS references and rejecting escapes/imports/non-fragment URL references.
- Added exact regression fixture `svg_presentation_css_escape`.
- Exact patched source Git blob: `b66c72873690da8904242d50fc32cfce36b7f71e`; matches the local byte-for-byte file.
- Python 3.13.5: `py_compile PASS`; full verifier self-test `40/40 PASS`; valid synthetic positive fixture accepted. The new hostile fixture is rejected as expected.
- This closes the SVG presentation-attribute CSS gap only. The separate static-review finding about arbitrary inline JavaScript regex denylisting remains OPEN; no browser execution or arbitrary-script safety claim is made.
- No package install/execution, extraction, network, GitHub Actions, runtime activation, credentials, billing, or Production action.

`SVG_PRESENTATION_CSS=RED_REPRODUCED_THEN_REJECTED|SOURCE_BLOB=b66c72873690da8904242d50fc32cfce36b7f71e|PY_COMPILE=PASS|SELF_TEST=40_OF_40|INLINE_JS_STATIC_REVIEW=OPEN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`


## Pinned inline player-script hardening — 2026-12-02

- RED reproduction against the exact post-PR-5898 main verifier: an inline script using `new globalThis["Web"+"Socket"]("wss://attacker.invalid/socket")` bypassed the regex denylist and the valid synthetic archive was accepted.
- Root cause: regex token denylisting cannot prove arbitrary JavaScript inert; identifiers can be assembled dynamically and WebSocket uses the `wss:` scheme.
- Fix: remove arbitrary inline-script acceptance. The verifier now accepts exactly one inline script whose SHA-256 equals the pinned local scene-selector script digest `2452c098fcc268bcc994a22fbf14f472a8bec0781b07b9938e03d9155262f3b4`. The allowlisted script selects only one of three literal local scene files after numeric range validation. Any additional, modified, or unknown inline script fails closed.
- Added regression fixture `inline_obfuscated_websocket`; updated positive and existing adversarial fixtures to use the exact allowlisted selector.
- Exact patched source blob: `0f57907e9854799e435268680b818d559583b6bd`; matches local bytes.
- Python 3.13.5 `py_compile PASS`; full self-test `41/41 PASS`; positive synthetic fixture accepted and obfuscated WebSocket fixture rejected.
- Compatibility boundary: the actual historical delivered ZIP is not available in this session. Its HTML must match the pinned script exactly to pass; if it differs, it will be rejected until the intended player script is independently reviewed and pinned. No actual bundle acceptance is claimed.
- No arbitrary JavaScript execution, browser runtime, package install/execution, extraction, network, Actions, credentials, billing, or Production action.

`INLINE_JS=EXACT_HASH_ALLOWLIST|OBFUSCATED_WEBSOCKET=REJECTED|SOURCE_BLOB=0f57907e9854799e435268680b818d559583b6bd|PY_COMPILE=PASS|SELF_TEST=41_OF_41|ACTUAL_BUNDLE_REPLAY=NOT_RUN|R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`
