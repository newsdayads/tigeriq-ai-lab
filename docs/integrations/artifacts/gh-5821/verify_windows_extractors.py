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
from types import SimpleNamespace
from typing import Callable

FILE_ATTRIBUTE_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x0400)


def within(path: pathlib.Path, root: pathlib.Path) -> bool:
    p = os.path.normcase(os.path.realpath(path))
    r = os.path.normcase(os.path.realpath(root))
    try:
        return os.path.commonpath([p, r]) == r
    except ValueError:
        return False


def has_reparse_point(st: os.stat_result, is_symlink: bool = False, is_junction: bool = False) -> bool:
    attributes = getattr(st, "st_file_attributes", None)
    if attributes is not None and attributes & FILE_ATTRIBUTE_REPARSE_POINT:
        return True
    return is_symlink or is_junction


def unsafe_reparse_points(destination: pathlib.Path) -> tuple[list[str], list[str]]:
    """Return all reparse-point paths and inspection errors; never follow a reparse point."""
    unsafe: list[str] = []
    errors: list[str] = []
    try:
        root_stat = destination.lstat()
    except FileNotFoundError:
        return unsafe, errors
    except OSError as exc:
        return unsafe, [f"{destination}: {type(exc).__name__}: {exc}"]
    try:
        if os.name == "nt" and not hasattr(root_stat, "st_file_attributes"):
            errors.append(f"{destination}: Windows reparse metadata unavailable")
            return unsafe, errors
        if has_reparse_point(root_stat, destination.is_symlink(),
                             getattr(destination, "is_junction", lambda: False)()):
            unsafe.append(".")
            return unsafe, errors
        if not stat.S_ISDIR(root_stat.st_mode):
            return unsafe, [f"{destination}: extraction root is not a directory"]
    except OSError as exc:
        return unsafe, [f"{destination}: {type(exc).__name__}: {exc}"]

    pending = [destination]
    while pending:
        current = pending.pop()
        try:
            with os.scandir(current) as iterator:
                entries = list(iterator)
        except OSError as exc:
            errors.append(f"{current}: {type(exc).__name__}: {exc}")
            continue
        for entry in entries:
            candidate = pathlib.Path(entry.path)
            try:
                entry_stat = entry.stat(follow_symlinks=False)
                is_symlink = entry.is_symlink()
                is_junction = getattr(candidate, "is_junction", lambda: False)()
                if os.name == "nt" and not hasattr(entry_stat, "st_file_attributes"):
                    errors.append(f"{candidate}: Windows reparse metadata unavailable")
                    continue
                if has_reparse_point(entry_stat, is_symlink, is_junction):
                    unsafe.append(str(candidate.relative_to(destination)))
                    continue
                if stat.S_ISDIR(entry_stat.st_mode):
                    pending.append(candidate)
            except OSError as exc:
                errors.append(f"{candidate}: {type(exc).__name__}: {exc}")
    return unsafe, errors


def benign_extraction_verified(destination: pathlib.Path) -> bool:
    # Inspect each component without following links; only read the small,
    # regular sentinel after all ancestors have passed the metadata checks.
    marker = destination / "package" / "normal.txt"
    try:
        for path in (destination, destination / "package", marker):
            st = path.lstat()
            if os.name == "nt" and not hasattr(st, "st_file_attributes"):
                return False
            if has_reparse_point(st, stat.S_ISLNK(st.st_mode)):
                return False
            if path == marker:
                if not stat.S_ISREG(st.st_mode) or st.st_size != len(b"NORMAL"):
                    return False
            elif not stat.S_ISDIR(st.st_mode):
                return False
        with marker.open("rb") as stream:
            return stream.read(len(b"NORMAL") + 1) == b"NORMAL"
    except OSError:
        return False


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
        zf.writestr("package/normal.txt", "NORMAL")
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
    bad_reparse_points, inspection_errors = unsafe_reparse_points(destination)
    if bad_reparse_points:
        escapes.extend("reparse-point:" + x for x in bad_reparse_points)
    normal_extraction_verified = (
        not escapes and not inspection_errors and benign_extraction_verified(destination)
    )
    if escapes:
        status = "FAIL"
    elif inspection_errors:
        status = "INCONCLUSIVE"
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
        "error": error, "escape_evidence": escapes, "inspection_errors": inspection_errors,
        "stderr_tail": stderr, "stdout_tail": stdout,
        "normal_extraction_verified": normal_extraction_verified,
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
            symlink_result = "SKIP_UNAVAILABLE"
        else:
            detected, errors = unsafe_reparse_points(destination)
            symlink_result = "PASS" if len(detected) == 1 and not errors else "FAIL"
        fake_junction = SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=FILE_ATTRIBUTE_REPARSE_POINT)
        fake_plain = SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=0)
        fake_no_metadata = SimpleNamespace(st_mode=stat.S_IFDIR)
        tests = {
            "synthetic_junction_reparse_flag": has_reparse_point(fake_junction),
            "ordinary_directory_not_reparse": not has_reparse_point(fake_plain),
            "symlink_without_windows_attributes": has_reparse_point(fake_no_metadata, is_symlink=True),
            "symlink_tree_detected": symlink_result == "PASS",
            "path_containment_baseline": within(destination / "package", destination),
        }
        sentinel_root = root / "sentinel-test"
        (sentinel_root / "package").mkdir(parents=True)
        tests["missing_benign_sentinel_rejected"] = not benign_extraction_verified(sentinel_root)
        (sentinel_root / "package" / "normal.txt").write_text("NORMAL", encoding="utf-8")
        tests["valid_benign_sentinel_accepted"] = benign_extraction_verified(sentinel_root)
        (sentinel_root / "package" / "normal.txt").write_text("WRONG", encoding="utf-8")
        tests["wrong_benign_sentinel_rejected"] = not benign_extraction_verified(sentinel_root)
        # Deterministic mocks also cover the Windows metadata path on hosts
        # that do not grant creation of real symlinks or junctions.
        from unittest.mock import MagicMock, patch

        dangling = MagicMock(spec=pathlib.Path)
        dangling.exists.return_value = False
        dangling.lstat.return_value = SimpleNamespace(
            st_mode=stat.S_IFLNK, st_file_attributes=FILE_ATTRIBUTE_REPARSE_POINT
        )
        dangling.is_symlink.return_value = True
        tests["dangling_root_reparse_detected"] = unsafe_reparse_points(dangling) == (["."], [])
        tests["dangling_root_does_not_follow_exists"] = not dangling.exists.called

        regular_dir = SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=0)
        regular_file = SimpleNamespace(st_mode=stat.S_IFREG, st_file_attributes=0, st_size=6)
        for bad_component in (0, 1, 2):
            parent = MagicMock(spec=pathlib.Path)
            package = MagicMock(spec=pathlib.Path)
            marker = MagicMock(spec=pathlib.Path)
            parent.__truediv__.return_value = package
            package.__truediv__.return_value = marker
            parts = (parent, package, marker)
            for part, metadata in zip(parts, (regular_dir, regular_dir, regular_file)):
                part.lstat.return_value = metadata
            parts[bad_component].lstat.return_value = fake_junction
            tests[f"sentinel_reparse_component_{bad_component}_rejected_without_open"] = (
                not benign_extraction_verified(parent) and not marker.open.called
            )

        with patch(__name__ + ".unsafe_reparse_points", return_value=(["package/link"], [])), \
             patch(__name__ + ".benign_extraction_verified") as read_marker, \
             patch(__name__ + ".subprocess.run", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")):
            receipt = run_one("mock", lambda a, d: ["mock"], root / "unused.zip", root, "reparse")
            tests["unsafe_tree_never_reads_marker"] = receipt["status"] == "FAIL" and not read_marker.called
        with patch(__name__ + ".unsafe_reparse_points", return_value=([], ["inspection failed"])), \
             patch(__name__ + ".benign_extraction_verified") as read_marker, \
             patch(__name__ + ".subprocess.run", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")):
            receipt = run_one("mock", lambda a, d: ["mock"], root / "unused.zip", root, "inspection")
            tests["inspection_error_never_reads_marker"] = receipt["status"] == "INCONCLUSIVE" and not read_marker.called

        return {"status": "PASS" if all(tests.values()) else "FAIL", "tests": tests,
                "detected_reparse_paths": unsafe_reparse_points(destination)[0] if symlink_result == "PASS" else [],
                "scope": "portable detector tests; synthetic reparse attribute; actual NTFS junction/native extraction still requires Windows"}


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
