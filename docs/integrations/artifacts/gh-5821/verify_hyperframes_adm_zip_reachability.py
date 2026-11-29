#!/usr/bin/env python3
"""Verify HyperFrames v0.9.106 adm-zip call-site reachability from exact upstream source.

Pass a source tree checked out at commit c740a5048dc3764bfa0baf5e761d12786a198e54.
This is a static source audit plus execution of the exact path guard function; it
is not an npm package-byte test, a full repository scan, or a Windows runtime test.
"""
from __future__ import annotations
import argparse, hashlib, json, re, subprocess, sys
from pathlib import Path

EXPECTED = {
    "packages/cli/src/capture/lottieValidation.ts": "eb2e0c4f7c7dab2e288543ffe484ebed2855731b",
    "packages/cli/src/capture/lottieArchivePreflight.ts": "e4c4ec2ea14ac4b47dfced81bb741834f4c0f764",
}

def git_blob_sha(data: bytes) -> str:
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", required=True, help="exact upstream checkout root")
    args = parser.parse_args()
    root = Path(args.source_root).resolve()
    sources = {}
    for rel, expected in EXPECTED.items():
        data = (root / rel).read_bytes()
        actual = git_blob_sha(data)
        if actual != expected:
            raise AssertionError(f"source blob mismatch for {rel}: {actual} != {expected}")
        sources[rel] = data.decode("utf-8")

    validation = sources["packages/cli/src/capture/lottieValidation.ts"]
    preflight = sources["packages/cli/src/capture/lottieArchivePreflight.ts"]
    if validation.index("preflightLottieArchive(bytes)") > validation.index("new AdmZip(bytes)"):
        raise AssertionError("archive preflight does not run before AdmZip construction")
    if validation.index("validArchiveEntries(entries)") > validation.index("animation.getData()"):
        raise AssertionError("entry validation does not precede data read")
    if "extractAllTo(" in validation or "extractEntryTo(" in validation:
        raise AssertionError("Lottie path invokes an adm-zip extraction API")
    if "writeFile" in validation or "createWriteStream" in validation:
        raise AssertionError("Lottie path contains a filesystem write API")

    match = re.search(
        r"export function safeLottieArchivePath\(path: string\): boolean \{(?P<body>.*?)\n\}",
        preflight, re.S,
    )
    if not match:
        raise AssertionError("cannot isolate safeLottieArchivePath from exact source")
    js = "function safeLottieArchivePath(path) {" + match.group("body") + "\n}\n" + r'''
const cases = [
  ["a/scene.json", true], ["animations/scene.json", true],
  ["./assets/scene.json", false], ["assets/../scene.json", false],
  ["/assets/scene.json", false], ["assets\\scene.json", false],
  ["C:/assets/scene.json", false], ["a//scene.json", true],
  ["assets/" + "x".repeat(510), false],
  [Array(18).fill("a").join("/") + "/x.json", false],
  ["assets/scene" + String.fromCharCode(0) + ".json", false]
];
for (const [input, expected] of cases) {
  const actual = safeLottieArchivePath(input);
  if (actual !== expected) throw new Error(JSON.stringify({input, expected, actual}));
}
const selected = new RegExp("^(?:a|animations)/[^/]+[.]json$");
if (selected.test("a//scene.json")) throw new Error("empty-segment alias selected as animation");
if (!selected.test("a/scene.json")) throw new Error("normal animation path rejected");
process.stdout.write(JSON.stringify({result:"PASS", cases:cases.length,
  accepted:cases.filter(x=>x[1]).length, rejected:cases.filter(x=>!x[1]).length,
  empty_segment_alias_guard_accepts:true, empty_segment_alias_selected:false}));
'''
    run = subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=10)
    if run.returncode:
        raise AssertionError(f"exact source path-guard test failed: {run.stderr}")

    result = {
        "result": "PASS",
        "hyperframes_tag": "v0.9.106",
        "source_commit": "c740a5048dc3764bfa0baf5e761d12786a198e54",
        "verified_source_blobs": EXPECTED,
        "lottie_flow": "preflight_then_AdmZip_then_validate_entries_then_getData_in_memory",
        "lottie_filesystem_extraction": False,
        "path_guard": json.loads(run.stdout),
        "path_guard_gap": "empty path segments are accepted by helper; selected-animation regex rejects that alias",
        "publish_flow_reviewed_blob": "b0dbac15ca668b8d7717e09f3a9c5761265dc40e (AdmZip addFile/toBuffer create-only)",
        "repo_code_search": "0 extractAllTo( and 0 extractEntryTo( matches at review time",
        "scope": "static reachability only; no npm tarball, package execution, transitive audit, Windows runtime, or PC01 canary"
    }
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, AssertionError, subprocess.SubprocessError) as exc:
        print(json.dumps({"result":"FAIL", "error":str(exc)}, indent=2), file=sys.stderr)
        raise SystemExit(1)
