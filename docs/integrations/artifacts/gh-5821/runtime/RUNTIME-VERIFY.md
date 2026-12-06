# Biên nhận kiểm thử — TigerIQ Offline Evidence Viewer

Date: 2026-12-05 (exact final HTML verification)
Artifact: `index.html`
Current SHA-256: `de2dd04d14a0725249bad051eef00f2f401195b782322feb4e9f30bc7ef79ffb`
Current size: 26248 bytes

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

## R05 tarball SRI cross-corroboration — 2026-12-02

Four independent consumer lockfiles record the exact npm registry tarball URL and the same SHA-512 SRI for HyperFrames 0.9.106: `sha512-94MmU3aHP2qJz0PzEKg6NYUoyFCtVlOPpA7o0Zq0wrNCUEHiy+ceyNU5rlEbxy0LTSMBWg/BBzaK20+nSHFvYw==`. Their Git blobs are `86cac810aed0fb29ab36f548071b3eb22e2e5afc`, `160584e5b40cefe85a1ec84216825dc3c8ce2da2`, `69191f2cb6207d25d7de9f039615f4a7a32c918c`, and `386138b0f90be962f78257f9720980e4d4f6a2e3`. This matches the visible prefix/suffix in the upstream publish log's truncated SRI. It is cross-corroboration, not a direct registry metadata response; PC01 must compare live `npm view hyperframes@0.9.106 dist --json` before byte verification.

## Windows extraction scope correction — 2026-12-02

The 3.2.5 component-wise `lstat` hardening is in Puppeteer's Yauzl fallback. Exact HyperFrames 0.9.106 Windows source selects `extractZipWithCli` and delegates to native tar/PowerShell; do not treat the 3.2.5 bump alone as Windows acceptance. Test the actual native Windows extraction path (or enforce a reviewed fail-closed route), then verify NTFS and OS-level outbound denial. No package runtime was executed.


## R05 snapshot refresh — 2026-12-02 (PR #5913 merged)

The readiness panel and exported Markdown report were reconciled against Work Order #5821 after PR #5913 merged. The current panel now distinguishes bounded-memory package/provenance evidence, exact-source Windows harness results, and native/runtime gates that remain unaccepted.

- HyperFrames 0.9.106 tarball audit: 8,759,250 bytes; SHA-1/SHA-512 match; SLSA/DSSE + Rekor 2/2; no package install/execution.
- Transitive closure: 125/125 tarballs SHA-512 match; 19 selected lifecycle hooks inventoried and none executed.
- PC01 exact-source verifier: compile PASS, self-test 23/23 PASS; native benign controls 2/2 PASS; hostile fixtures 4/4 INCONCLUSIVE; NTFS junction probe PASS; actual symlink creation SKIP_UNAVAILABLE.
- Still open: Bun 1.4.4 detached-signature/frozen-lockfile dry-run; native Windows hostile extraction, ACL and OS outbound-deny; Chromium rerun after text update, native Windows file-open and historical ZIP replay; LGPL legal review; ws/adm-zip advisory disposition; independent TUF verifier provenance and durable rollback evidence.
- HyperFrames remains DEFAULT_DENY; TigerIQ executable=false; Work Order #5821 remains OPEN.

This is a content-only readiness/report update. No JavaScript, CSS, navigation, scene controls or export mechanics were changed. Static source assertions are recorded; no new Chromium, native Windows, Bun or runtime acceptance is claimed.

Current `index.html`: 25555 UTF-8 bytes; SHA-256 `dc548a6d08195839467ca42bb5979aebba129d54b0750bf126f1824b96c0f44f`.

## Superseding exact-byte Windows acceptance — 2026-12-02 (PR #5914)

The earlier browser/native-file limitations above are historical for prior snapshots. The current v1.1 HTML (25,555 bytes; SHA-256 `dc548a6d08195839467ca42bb5979aebba129d54b0750bf126f1824b96c0f44f`) was verified on authenticated PC01, Windows 10 build 19044, Chrome 159.0.8154.13 using CDP with Python websockets 15.0.1. Playwright was absent; no software was installed.

- Exact-head manifest: 3/3 SHA-256 entries matched.
- Native Windows `file://` navigation in an isolated headless Chrome profile: PASS. Explorer double-click was not tested.
- Automated checks: 33/33 PASS (four views at both 1440×900 and 390×844, overflow checks, three scenes at both sizes, trusted Tab/Enter navigation, Markdown v1.1 download/content, readiness text, native open and initial view).
- JavaScript errors: 0; page external requests: 0 with browser-context offline blocking. This does not establish OS-level outbound denial.
- First driver run: 30/33; corrected Enter character event and readiness-text assertion without changing HTML. Final driver exit 0, no stderr or timeout.
- PR #5914 merged at `01a4fdd5d4c638cd29279f0d804987eafe7cf5ff`; MAIN readback matched all four runtime files.

Evidence: [exact-head test receipt](https://github.com/newsdayads/tigeriq-ai-lab/pull/5914#issuecomment-7330658863), [merge receipt](https://github.com/newsdayads/tigeriq-ai-lab/issues/5821#issuecomment-7330671653). Historical delivery ZIP replay remains NOT RUN; no matching ZIP was found in the scoped Library/Drive filename searches. Native hostile extraction, ACL, OS-level egress, Bun, dependency and license gates remain open. HyperFrames remains DEFAULT_DENY. No runtime release or Production activation.


## PR #5934 exact-byte reconciliation — 2026-12-05

This section supersedes stale status statements above only where explicitly stated. Historical receipts remain tied to their original immutable bytes.

### Candidate browser/keyboard evidence
- Pre-status-update candidate HTML: Git blob `f34a3ba2da0474b9ef2d3bb5c27f301c85da802b`, 25,862 UTF-8 bytes, SHA-256 `44fc5ab878e55f8285e8aca5a81aae97dcb4bbe2c1829e32d9617e2de4cc974e`.
- PC01 Chrome 159.0.8154.13, isolated headless profile, exact `git cat-file blob` bytes: 28/28 CDP/browser checks PASS (PR #5934 comment #7366303879).
- Additional trusted keyboard coverage: 5/5 new conditions PASS; 8/8 total included 3 duplicate controls and is not additive. The distinct total is 28 + 5 = 33 conditions (PR #5934 comment #7366397201).
- Separate integrity TEST package: 17/17 PASS, ZIP SHA-256 `a02dcb1051bf906e169a9642203241b5bf06ca2a85b6662b170a022955a2d96d` (PR #5934 comment #7373693015). This is a newly assembled TEST package, **not** replay of the historical delivered ZIP.
- The current HTML was subsequently changed only in visible Bun status/report text and snapshot date. Browser/keyboard receipts above do **not** apply to these final updated bytes; no browser rerun is claimed here.

### Bun 1.4.4 — bounded verification update
- GPG good signature, exit 0; fingerprint `F3DCC08A8572C0749B3E18888EAB4D40A7B22B59` was pinned from upstream oven-sh/bun Dockerfile, but GPG reports the key is not certified. No independent web-of-trust certification is claimed.
- Windows archive SHA-256 `cd2c0fccc78f3ede1f50ca827a15f063eda13d4d150a3d0674f4f6e323d864a5` matched the signed manifest; executable reported Bun 1.4.4.
- `bun install --frozen-lockfile --dry-run --ignore-scripts --no-save` exit 0. Lock blob `83775fa60853a8a7c0737c97c8a725186e33d007` unchanged; no node_modules, lifecycle execution, dependency mutation or runtime activation.
- Evidence: issue #5821 comment #7420936361; dry-run log SHA-256 `cf7585f1b091c3948e9587c3ad8d2d757242dc3bfd9f7769dab6bfd511779495`.

### Current integrity and outstanding boundaries
- This section is documentation evidence, not a fresh browser run. Recompute the manifest against the final exact branch bytes and read back all entries before treating artifact integrity as accepted.
- Native Windows hostile extraction/NTFS/ACL/OS outbound-deny remain blocked: PC01 folders have broad Everyone/Authenticated Users/BUILTIN Users Full Control and no Administrator; do not run hostile archive tests or alter ACLs.
- Historical delivered ZIP replay remains NOT RUN; the 17/17 test ZIP is not a substitute.
- Apache LICENSE distribution gap in HyperFrames 0.9.106 and LGPL corresponding-source/legal obligations remain for qualified review. `ws@8.22.1` HIGH advisory and `adm-zip@0.6.1` advisory remain open. `@puppeteer/browsers@3.3.1` remains HOLD due Windows native CLI extraction path and distribution-license gap; candidate yargs 18.2.0 graph is not the HyperFrames frozen lock.
- `HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|R05=OPEN|DONE=false`.


## Superseding exact-head review — 2026-12-05 (NV02 independent PC01 verification)

This section supersedes the earlier statement above that the final visible Bun-status HTML had not been rerun. It applies only to the immutable HTML bytes identified below; older receipts remain tied to their own snapshots.

- Reviewed PR #5934 HEAD: `203b8f90ed4d88db6c37b1b4ccb876c960a93183`.
- Exact `runtime/index.html`: 26,248 bytes; SHA-256 `de2dd04d14a0725249bad051eef00f2f401195b782322feb4e9f30bc7ef79ffb`.
- NV02 independent PC01 Chrome 159.0.8154.13 verification on those exact final bytes: browser suite 28/28 PASS; trusted keyboard suite 8/8 PASS. The 8/8 suite includes three duplicate controls; count only five additional distinct conditions, for 33 distinct conditions total (28 + 5), not 36. No JavaScript exceptions; no HTTP(S) requests under browser-context offline mode and URL blocking.
- Explorer double-click and OS-level outbound-deny remain NOT TESTED. Browser-context network blocking is not OS-level egress acceptance.
- Evidence: PR #5934 comment #7427197292; PC01 evidence `JOB-MCP-99f81a2c-5838-4ac8-8dc1-8c89e0a43699`, SHA-256 `24dbeaf35ac6f7d40203f92dc242203c401a5db61cd57524c63d824c0cf44fe4`, complete readback 4,998/4,998 bytes.

### Dependency candidate correction

- `ws@8.23.1` is the verified candidate, superseding the earlier `8.23.0` candidate wording: tarball 35,940 bytes; SRI `sha512-1rzWDSN0NOi3tpwgHsQExjWRoKUGtjCkJ2gZRaaRtzhYLboMytOI9pj9PU7yCgY37auqdd4OyLofZDbkeuZmPA==`; SHA-256 `86236e8c3cc4fd2d136d413670efb5b105ebddfbda975f1143b8b0429d584ade`; MIT; no runtime dependencies or lifecycle scripts. Six static source assertions passed. Source: #5821 comment #7426704840.
- This is artifact/source verification only. HyperFrames lock still pins `ws@8.22.1`; no lock refresh, install, package execution or runtime acceptance is claimed. The HIGH advisory remains open until a controlled lock change and exact dependency-graph verification are completed.
- `adm-zip@0.6.1` advisory remains present. `@puppeteer/browsers@3.3.1` remains HOLD because its package tarball omits the declared Apache LICENSE/NOTICE and its default Windows CLI extraction path has not passed native Windows acceptance.
- Historical delivered ZIP replay, native Windows hostile extraction/NTFS/ACL/OS-egress, qualified Apache/LGPL legal disposition, dependency remediation, and independent TUF verifier provenance remain OPEN.

`VIEWER_FINAL_HTML=28_OF_28_BROWSER+8_OF_8_KEYBOARD_ON_EXACT_SHA` | `WS_8_23_1=VERIFIED_CANDIDATE_NOT_LOCKED` | `HISTORICAL_ZIP_REPLAY=NOT_RUN` | `R05=OPEN` | `HYPERFRAMES=DEFAULT_DENY` | `TIGERIQ_EXECUTABLE=false` | `DONE=false`
