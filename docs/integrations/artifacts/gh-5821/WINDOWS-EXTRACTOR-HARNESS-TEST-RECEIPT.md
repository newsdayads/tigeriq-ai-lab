# Windows native extractor harness — test receipt

Date: 2026-12-02
Script: `verify_windows_extractors.py`
Host: Linux x86_64, Python 3.13.5

- `python -m py_compile verify_windows_extractors.py`: PASS
- `python verify_windows_extractors.py --self-test`: PASS
- Symlink containment detector correctly identified a synthetic symlink escaping the extraction root.
- The self-test did not invoke tar.exe, PowerShell, pwsh, or HyperFrames.
- Windows native extractor mode: NOT RUN (this runner is Linux).

Safety scope: synthetic temporary filesystem only; no package installation, package code execution, network request, credential, payment, or production action. This receipt validates only Python syntax and the harness's path-containment detector. It is not Windows extraction acceptance.
