# GH-5821 R05 — local verification receipt
Date: 2026-11-30
PR: #5848

## Branch and exact source
- Main: `26770cfccb22ab0b1aa473d1802f92f53b792217`
- HyperFrames tag: `v0.9.106`
- HyperFrames source commit: `c740a5048dc3764bfa0baf5e761d12786a198e54`
- HyperFrames lock pins `adm-zip@0.6.1` with SRI `sha512-Xwrja8nx9e5o2N1my4DsKCeKpdrnACyr1wtbPxBDgGzKzKyE9kRtBFA8mWldI+RVlD7CBZNWY/wQ2+ydwOR6kQ==`.

## Exact PR source blobs retested locally
- `verify_npm_tarball.py`: `30fe290885fd3d910b77a7fbbed79cc291fe54ff` — synthetic self-test PASS; valid fixture accepted, 10/10 invalid/adversarial fixtures rejected. No real npm tarball supplied.
- `verify_adm_zip_duplicate_paths.js`: `f3f36df96653dcf278e756cd169d977a9892960c` — fixture PASS; 304-byte ZIP uses advisory alias pair `./assets/scene.json` and `assets/scene.json`. Package code not executed.
- `verify_unzip_extractor.py`: `9a73789341e5f20f419f2ed8fdb90a3940d53a68` — `CONDITIONAL_SAME_UID_SYMLINK_FOLLOWED`. Traversal and archive-created symlink-chain writes were contained. Stage mode was 0700 and a separate `nobody` UID write probe was denied. A same-UID process could still plant a pre-existing symlink and make Info-ZIP write outside the stage.
- `verify_hyperframes_adm_zip_reachability.py`: `fe2543a7790324db412e9180856c6d3f514d9c57` — exact upstream source blobs matched; 11 path-guard cases executed. It found that the helper accepts empty path segments, but the selected-animation expression rejects that alias and the reviewed callsite does not extract to disk.
- Python 3.13.5 `py_compile` and Node v22.16.0 `--check` passed for changed scripts.

## HyperFrames v0.9.106 source reachability
- `lottieValidation.ts` blob `eb2e0c4f7c7dab2e288543ffe484ebed2855731b`: preflight → in-memory AdmZip parse → bounded entry validation → `getData()`; no extraction API or filesystem write.
- `lottieArchivePreflight.ts` blob `e4c4ec2ea14ac4b47dfced81bb741834f4c0f764`: rejects dot/dot-dot segments, absolute paths, backslashes, colons, control characters and excessive path length/depth; accepts empty path segments, but the selected-animation expression rejects the ambiguous alias.
- `publishProject.ts` blob `b0dbac15ca668b8d7717e09f3a9c5761265dc40e`: AdmZip adds files and creates an archive buffer; it does not extract.
- GitHub source search returned 0 matches for `extractAllTo(` and 0 for `extractEntryTo(` at review time.
- Disposition: GHSA-mv5w-h6hm-qcp7 remains an upstream API-level advisory for `adm-zip<=0.6.1`; no vulnerable extraction callsite was found in the reviewed HyperFrames v0.9.106 production source. This is static reachability evidence, not package-byte acceptance.

## Still not proven
- HyperFrames npm tarball bytes and complete official npm SHA-512 SRI. Official publish workflow evidence has shasum `eee9f72355bd3477ced03c974fe40e0b4e0f3ee8`, size 8,759,250 bytes, but tarball bytes and full SRI are unavailable here.
- Actual `adm-zip@0.6.1` package-level execution against integrity-verified npm bytes.
- Full transitive package-byte/lifecycle/advisory/licence audit.
- Bun 1.4.4 frozen-lockfile dry-run.
- Windows native extraction, authenticated PC01 runtime and OS-level outbound-deny canary.

No package installation, lifecycle execution, browser download, telemetry, external publish, payment, credential/security mutation, GitHub Actions, merge or runtime activation occurred.

`R05=OPEN | HYPERFRAMES=DEFAULT_DENY | TIGERIQ_EXECUTABLE=false | DONE=false`


## Exit-status correctness fix — 2026-11-30

- Found a test-contract defect in `verify_unzip_extractor.py`: the probe correctly reported `CONDITIONAL_SAME_UID_SYMLINK_FOLLOWED` but returned process exit code 0, allowing a security finding to be consumed as a successful test step.
- Corrected the CLI result contract: a same-UID write-through now emits `result=FAIL` plus `finding=CONDITIONAL_SAME_UID_SYMLINK_FOLLOWED`; only `PASS` and `BLOCKED` return 0. Latest exact branch blob: `a3045d9296efffcb357eb8ef7dcff7852bb813f4`; preceding exit-code-only commit: `26e37f7cc28a1d1b46a5fc11b2342db6e099bbf0`.
- Local regression reproduction on Info-ZIP 6.00 confirmed the same four outcomes: traversal contained; archive-created symlink-chain write blocked; foreign UID write denied by mode-0700 staging; pre-existing same-UID symlink writes outside. With the corrected exit contract, the finding now exits 1 (rather than false-success 0). Python compile passed. The local reproduction was not a byte-for-byte execution of the complete GitHub script; exact branch readback verifies the one-line exit-contract change.
- This correction does NOT fix Info-ZIP's same-UID behavior. Do not weaken/remove the finding or relabel it PASS. A real mitigation requires a trusted extraction boundary that prevents untrusted same-UID processes from writing the staging tree, or avoiding this CLI extraction path. Windows native extraction still requires authenticated PC01.

`EXIT_CONTRACT=FIXED|RESULT_CONTRACT=FAIL_WITH_FINDING|LOCAL_REPRODUCTION_EXIT=1|EXACT_SCRIPT_RERUN=NOT_VERIFIED`
`R05=OPEN|HYPERFRAMES=DEFAULT_DENY|TIGERIQ_EXECUTABLE=false|DONE=false`
