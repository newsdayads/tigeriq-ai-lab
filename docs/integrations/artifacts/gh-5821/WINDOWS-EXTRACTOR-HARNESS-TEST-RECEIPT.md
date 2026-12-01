# Windows native extractor harness — test receipt

Date: 2026-12-02
Script: `verify_windows_extractors.py`
Host: Linux x86_64, Python 3.13.5

- Exact Git blob: `6caae3b8fc131cb333efd38afddaf5711fff7c92`; SHA-256: `e688fe23471912a6b4c054c1b076a081eca3d630baa3dbe1dd2c0c2b97aedc43`.
- `python -m py_compile verify_windows_extractors.py`: PASS on exact source bytes.
- `python verify_windows_extractors.py --self-test`: PASS; detector identified the synthetic symlink escaping the extraction root.
- Logic regression tests: a simulated extractor returning nonzero is **INCONCLUSIVE**; a simulated zero-exit no-op is **INCONCLUSIVE**; a positive-control extractor that writes the expected normal fixture is **PASS**.
- The harness no longer treats arbitrary nonzero exit codes as a security rejection. For traversal fixtures, it requires the benign `package/normal.txt` sentinel to be extracted correctly before PASS.
- Actual mode on Linux: safely refused with exit code 2; no native extractor was invoked.
- Windows native `tar.exe` / PowerShell / `pwsh.exe` mode: NOT RUN (this runner is Linux).

Safety scope: synthetic temporary filesystem only; no package installation, package code execution, network request, credential, payment, or production action. This receipt is not Windows extraction acceptance.
