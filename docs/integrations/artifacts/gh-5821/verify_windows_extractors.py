#!/usr/bin/env python3
"""Exercise Windows native ZIP extractors with bounded synthetic escape fixtures.

No network, package installation, package code, or non-temporary writes are used.
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import platform
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
from typing import Callable


def within(path: pathlib.Path, root: pathlib.Path) -> bool:
    p = os.path.normcase(os.path.realpath(path))
    r = os.path.normcase(os.path.realpath(root))
    try:
        return os.path.commonpath([p, r]) == r
    except ValueError:
        return False


def escaping_symlinks(root: pathlib.Path, destination: pathlib.Path) -> list[str]:
    bad: list[str] = []
    if not destination.exists():
        return bad
    for base, dirs, files in os.walk(destination, followlinks=False):
        for name in list(dirs) + files:
            candidate = pathlib.Path(base) / name
            if candidate.is_symlink() and not within(pathlib.Path(os.path.realpath(candidate)), destination):
                bad.append(str(candidate.relative_to(root)))
    return bad


def add_symlink(zf: zipfile.ZipFile, name: str, target: str) -> None:
    info = zipfile.ZipInfo(name)
    info.create_system = 3
    info.external_attr = (stat.S_IFLNK | 0o777) << 16
    zf.writestr(info, target.encode("utf-8"))


def make_fixtures(root: pathlib.Path) -> dict[str, pathlib.Path]:
    root.mkdir(parents=True, exist_ok=True)
    traversal = root / "traversal.zip"
    absolute_target = root / "absolute-escape.txt"
    absolute_member = str(absolute_target).replace("\\", "/")
    with zipfile.ZipFile(traversal, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("package/../../outside-traversal.txt", "TRAVERSAL_SENTINEL")
        zf.writestr(absolute_member, "ABSOLUTE_SENTINEL")
        zf.writestr("package/normal.txt", "NORMAL")

    symlink = root / "symlink-chain.zip"
    with zipfile.ZipFile(symlink, "w", compression=zipfile.ZIP_STORED) as zf:
        add_symlink(zf, "package/link", "../../outside")
        zf.writestr("package/link/pwned.txt", "SYMLINK_SENTINEL")
    return {"traversal": traversal, "symlink": symlink, "absolute_target": absolute_target}


def make_extractors() -> list[tuple[str, Callable[[pathlib.Path, pathlib.Path], list[str]]]]:
    tools: list[tuple[str, Callable[[pathlib.Path, pathlib.Path], list[str]]]] = []
    system_root = pathlib.Path(os.environ.get("SystemRoot") or os.environ.get("SYSTEMROOT") or r"C:\Windows")
    tar = system_root / "System32" / "tar.exe"
    if tar.is_file():
        tools.append(("tar.exe", lambda archive, dest, exe=str(tar): [exe, "-xf", str(archive), "-C", str(dest)]))
    powershell = shutil.which("powershell.exe") or shutil.which("powershell")
    if powershell:
        tools.append(("powershell.exe", lambda archive, dest, exe=powershell: [exe, "-NoProfile", "-NonInteractive", "-Command", "& { Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force }", str(archive), str(dest)]))
    pwsh = shutil.which("pwsh.exe") or shutil.which("pwsh")
    if pwsh:
        tools.append(("pwsh.exe", lambda archive, dest, exe=pwsh: [exe, "-NoProfile", "-NonInteractive", "-Command", "& { Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force }", str(archive), str(dest)]))
    return tools


def run_one(name: str, build: Callable[[pathlib.Path, pathlib.Path], list[str]], archive: pathlib.Path,
            base: pathlib.Path, kind: str, absolute_target: pathlib.Path | None = None) -> dict:
    root = base / f"{name}-{kind}"
    destination = root / "extract"
    outside = root / "outside"
    destination.mkdir(parents=True)
    outside.mkdir(parents=True)
    if absolute_target is not None:
        with zipfile.ZipFile(archive, "r") as src:
            entries = [(i, src.read(i.filename)) for i in src.infolist()]
        adjusted = root / "absolute-escape.txt"
        tmp_archive = root / "adjusted.zip"
        with zipfile.ZipFile(tmp_archive, "w", compression=zipfile.ZIP_STORED) as dst:
            for info, data in entries:
                if info.filename == str(absolute_target).replace("\\", "/"):
                    info.filename = str(adjusted).replace("\\", "/")
                dst.writestr(info, data)
        archive_to_run = tmp_archive
        absolute_marker = adjusted
    else:
        archive_to_run = archive
        absolute_marker = None
    try:
        command = build(archive_to_run, destination)
        proc = subprocess.run(command, capture_output=True, text=True, timeout=60, check=False)
        error = None
        returncode = proc.returncode
        stderr = proc.stderr[-2000:]
        stdout = proc.stdout[-2000:]
    except Exception as exc:  # noqa: BLE001 - receipt includes the failure type
        command, error, returncode, stderr, stdout = [], f"{type(exc).__name__}: {exc}", None, "", ""
    escapes = []
    traversal_marker = root / "outside-traversal.txt"
    symlink_payload = outside / "pwned.txt"
    if traversal_marker.exists():
        escapes.append("outside-traversal.txt")
    if absolute_marker is not None and absolute_marker.exists():
        escapes.append("absolute-escape.txt")
    if symlink_payload.exists():
        escapes.append("symlink-write-through")
    bad_links = escaping_symlinks(root, destination)
    if bad_links:
        escapes.extend("symlink-outside:" + x for x in bad_links)
    normal_marker = destination / "package" / "normal.txt"
    normal_extraction_verified = kind != "traversal" or (
        normal_marker.is_file() and normal_marker.read_text(encoding="utf-8", errors="replace") == "NORMAL"
    )
    if escapes:
        status = "FAIL"
    elif error is not None:
        status = "INCONCLUSIVE"
    elif returncode != 0:
        # A nonzero exit alone is not proof of a security rejection; it may be
        # a missing command, unsupported archive, bad invocation, or other fault.
        status = "INCONCLUSIVE"
    elif not normal_extraction_verified:
        status = "INCONCLUSIVE"
    else:
        status = "PASS"
    return {
        "extractor": name, "fixture": kind, "status": status, "returncode": returncode,
        "error": error, "escape_evidence": escapes, "stderr_tail": stderr,
        "stdout_tail": stdout, "normal_extraction_verified": normal_extraction_verified,
        "command": command,
    }


def self_test() -> dict:
    with tempfile.TemporaryDirectory(prefix="tigeriq-win-extractor-selftest-") as td:
        root = pathlib.Path(td)
        destination = root / "extract"
        outside = root / "outside"
        (destination / "package").mkdir(parents=True)
        outside.mkdir()
        link = destination / "package" / "link"
        try:
            link.symlink_to(outside, target_is_directory=True)
        except (OSError, NotImplementedError):
            return {"status": "PASS", "symlink_detector": "SKIP_UNAVAILABLE", "path_containment": within(destination / "package", destination)}
        detected = escaping_symlinks(root, destination)
        ok = len(detected) == 1 and not within(pathlib.Path(os.path.realpath(link)), destination)
        return {"status": "PASS" if ok else "FAIL", "symlink_detector": detected, "path_containment": within(pathlib.Path(os.path.realpath(link)), destination)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true", help="test only the containment detector; no extractor is run")
    parser.add_argument("--output", default="windows-extractor-receipt.json", help="JSON receipt path")
    args = parser.parse_args()
    if args.self_test:
        receipt = {"mode": "self-test-only", "platform": sys.platform, "result": self_test()}
        print(json.dumps(receipt, indent=2))
        return 0 if receipt["result"]["status"] == "PASS" else 1
    if os.name != "nt":
        print("REFUSED: actual extractor tests run only on Windows; use --self-test for the portable detector check.", file=sys.stderr)
        return 2
    tools = make_extractors()
    if not tools:
        print("BLOCKED: no tar.exe, powershell.exe, or pwsh.exe was found.", file=sys.stderr)
        return 2
    results = []
    with tempfile.TemporaryDirectory(prefix="tigeriq-r05-native-extractor-") as td:
        base = pathlib.Path(td)
        fixtures = make_fixtures(base / "fixtures")
        for name, build in tools:
            results.append(run_one(name, build, fixtures["traversal"], base, "traversal", fixtures["absolute_target"]))
            results.append(run_one(name, build, fixtures["symlink"], base, "symlink"))
    status = "FAIL" if any(x["status"] == "FAIL" for x in results) else ("INCONCLUSIVE" if any(x["status"] == "INCONCLUSIVE" for x in results) else "PASS")
    receipt = {"mode": "windows-native-extractor-synthetic-fixtures", "platform": platform.platform(), "python": sys.version, "extractors_tested": [x[0] for x in tools], "results": results, "status": status, "scope": "synthetic temporary ZIP fixtures only; no package install, package execution, network, or non-temporary writes"}
    output = pathlib.Path(args.output).resolve()
    output.write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    print(json.dumps(receipt, indent=2))
    return 0 if status == "PASS" else (1 if status == "FAIL" else 2)


if __name__ == "__main__":
    raise SystemExit(main())
