# GH-5821 — Offline bundle verifier receipt

Date: 2026-11-29
Verifier: [verify_bundle.py](verify_bundle.py)
Input bundle SHA-256: `2006851fb6ac06a0d8ce77ed10145f93545bae2c902b2318b358badaf2fa9758`

## Executed commands

```sh
python -m py_compile verify_bundle.py
python verify_bundle.py --self-test
python verify_bundle.py tigeriq-selective-pilot-deliverables.zip --require-ffprobe
```

## Results

- Python syntax compilation: PASS.
- Verifier self-test: PASS; synthetic valid ZIP accepted.
- Adversarial metadata fixtures: 5/5 rejected as expected — path traversal, duplicate member name, symlink entry, SHA-256 tampering, and remote HTML asset.
- Delivered ZIP: PASS — exact expected 12-file set, 11 SHA-256 manifest entries verified, 4 SVG XML/dimension checks, 3 HTML scene references, MP4 H.264 960x540 at 12 fps, 72 frames, 6.000 seconds.
- Archive handling: reads validated members into memory; no ZIP extraction is performed.
- Standard-library only; no package installation or network access.

## Scope boundary

These adversarial fixtures test the new TigerIQ *bundle verifier* only. They do **not** test adm-zip, @puppeteer/browsers, HyperFrames, Windows extraction, or the upstream package's vulnerability reachability. Those R05 gates remain open. HyperFrames remains `DEFAULT_DENY`; `TIGERIQ_EXECUTABLE=false`; Work Order #5821 remains `DONE=false`.

No dependency changes, package execution, telemetry, external upload, credentials/security mutation, payment/checkout, Actions, merge, or runtime activation.
