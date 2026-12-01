# Windows native extractor harness — test receipt

Date: 2026-12-02
Script: `verify_windows_extractors.py`
Host: Linux x86_64, Python 3.13.5

- Exact Git blob: `3bb5be81b56e1d68fb19733f1d3369c7fad5076c`; SHA-256: `e4ad669f79cd9f089445611a511b14495e5eb99f6f9f304517dcc42926a9c160`.
- `python -m py_compile verify_windows_extractors.py`: PASS on the exact GitHub source bytes.
- `python verify_windows_extractors.py --self-test`: PASS on the exact GitHub source bytes.
- Symlink containment detector correctly identified a synthetic symlink escaping the extraction root.
- Fixture-builder smoke test: traversal/absolute-path ZIP members were read back; symlink fixture has Unix mode `0120777` and target `../../outside` as expected. This validates fixture construction only, not native extraction.
- The self-test did not invoke tar.exe, PowerShell, pwsh, or HyperFrames.
- Actual mode on Linux: safely refused with exit code 2 and message `actual extractor tests run only on Windows`; no native extractor was invoked.
- Windows native extractor mode: NOT RUN (this runner is Linux).

Safety scope: synthetic temporary filesystem only; no package installation, package code execution, network request, credential, payment, or production action. This receipt validates only Python syntax and the harness's path-containment detector. It is not Windows extraction acceptance.
