# Windows native extractor harness — test receipt

Date: 2026-12-02
Script: `docs/integrations/artifacts/gh-5821/verify_windows_extractors.py`
Host: Linux x86_64, Python 3.13.5

## Exact-main source and test result

- Exact Git blob: `43e81adb3ac7d2d3a85fc83ca83d9efe8fc11953`.
- SHA-256: `cbbd4cc147680f062c4c01f3a9131d4ea5ff50e230a06f185d46a2a4b1764af3`.
- `python -m py_compile verify_windows_extractors.py`: **PASS** on the exact main source.
- `python verify_windows_extractors.py --self-test`: **PASS, 8/8** on the exact main source (per exact-head execution receipt recorded in Work Order #5821, comment 7323900235).
- The exact-main harness fails closed for NTFS reparse points (including symlinks and junctions) and inspection errors; it does not follow detected reparse points.
- Every malicious fixture requires the benign `package/normal.txt` sentinel to be extracted with exact expected bytes. A zero-exit no-op cannot be reported as PASS.
- Actual mode on Linux safely refuses with exit code 2; no native Windows extractor is invoked.

## Explicit limits

- Windows native `tar.exe` / PowerShell / `pwsh.exe` extraction, NTFS junction/reparse-point behavior on Windows, and ACL acceptance: **NOT RUN**.
- This is a synthetic harness self-test, not acceptance of HyperFrames' actual Windows extraction path.
- No package installation or package-code execution, network request, credential, payment, production action, or GitHub Actions run occurred.

This receipt supersedes the earlier receipt that referenced pre-hardening blob `6caae3b8fc131cb333efd38afddaf5711fff7c92`. The current exact-main source is `43e81adb3ac7d2d3a85fc83ca83d9efe8fc11953`; the old receipt must not be used to identify the current script.

`HARNESS_SELF_TEST=8_OF_8_PASS|EXACT_MAIN_BLOB=43e81adb3ac7d2d3a85fc83ca83d9efe8fc11953|WINDOWS_RUNTIME=NOT_RUN|R05=OPEN|DONE=false`
