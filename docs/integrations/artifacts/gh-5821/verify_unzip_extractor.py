#!/usr/bin/env python3
"""Adversarially test the exact Info-ZIP command used by HyperFrames on POSIX.

Runs only in a fresh temporary directory, never installs packages, and asserts
that hostile ZIP entries cannot write outside the selected extraction root.
Windows is intentionally out of scope: HyperFrames uses Puppeteer's native
Windows extraction path there, which requires a Windows runner for acceptance.
"""
from __future__ import annotations
import argparse, json, os, shutil, stat, subprocess, sys, tempfile, zipfile
from pathlib import Path

def _symlink(archive: zipfile.ZipFile, name: str, target: str) -> None:
    info = zipfile.ZipInfo(name)
    info.create_system = 3
    info.external_attr = (stat.S_IFLNK | 0o777) << 16
    archive.writestr(info, target)

def run_self_test(unzip: str | None = None) -> dict:
    binary = unzip or shutil.which("unzip")
    if not binary:
        return {"result": "BLOCKED", "reason": "unzip executable not found"}
    version = subprocess.run([binary, "-v"], capture_output=True, text=True, timeout=5)
    if version.returncode not in (0, 1):
        raise AssertionError(f"cannot identify unzip executable: {version.stderr}")
    version_line = next((line.strip() for line in version.stdout.splitlines() if "UnZip" in line), "unknown")
    results = {}
    with tempfile.TemporaryDirectory(prefix="tigeriq-unzip-audit-") as tmp:
        root = Path(tmp)

        # Traversal names must not create files adjacent to the extraction root.
        stage = root / "traversal-stage"
        archive_path = root / "traversal.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.writestr("../escape.txt", "TRAVERSAL")
            archive.writestr("safe/../../escape2.txt", "TRAVERSAL2")
        run = subprocess.run([binary, "-q", "-o", str(archive_path), "-d", str(stage)], capture_output=True, text=True, timeout=5)
        escaped = [p.name for p in root.iterdir() if p.is_file() and p not in (archive_path,)]
        if (root / "escape.txt").exists() or (root / "escape2.txt").exists() or escaped:
            raise AssertionError(f"path traversal escaped extraction root: {escaped}; {run.stderr}")
        results["path_traversal"] = {"exit_code": run.returncode, "outside_files": escaped, "rejected_or_contained": True}

        # Symlink followed by a child path must not write through the link outside stage.
        stage = root / "symlink-stage"
        outside = root / "outside"
        outside.mkdir()
        archive_path = root / "symlink.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            _symlink(archive, "safe/link", "../../outside")
            archive.writestr("safe/link/pwn.txt", "SYMLINK_CHAIN")
        run = subprocess.run([binary, "-q", "-o", str(archive_path), "-d", str(stage)], capture_output=True, text=True, timeout=5)
        if (outside / "pwn.txt").exists():
            raise AssertionError("symlink-chain entry wrote outside extraction root")
        results["symlink_chain"] = {"exit_code": run.returncode, "symlink_created": (stage / "safe/link").is_symlink(),
                                    "outside_write": False, "stderr": run.stderr.strip()[:400]}

        # A pre-existing symlink inside the staging tree is followed by Info-ZIP 6.00.
        # This is reported as a hard warning: production callers must keep the stage private.
        stage = root / "preexisting-link-stage"
        outside = root / "preexisting-link-outside"
        (stage / "safe").mkdir(parents=True)
        outside.mkdir()
        (stage / "safe" / "link").symlink_to(outside, target_is_directory=True)
        archive_path = root / "preexisting-link.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.writestr("safe/link/pwn.txt", "PREEXISTING_SYMLINK")
        run = subprocess.run([binary, "-q", "-o", str(archive_path), "-d", str(stage)], capture_output=True, text=True, timeout=5)
        preexisting_write = (outside / "pwn.txt").exists()
        results["preexisting_symlink"] = {"exit_code": run.returncode, "outside_write": preexisting_write,
                                          "requires_private_staging": preexisting_write, "stderr": run.stderr.strip()[:400]}

        # Duplicate names are deterministic overwrite behavior; file/directory collision must not escape.
        stage = root / "collision-stage"
        archive_path = root / "collision.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.writestr("dup/file.txt", "FIRST")
            archive.writestr("dup/file.txt", "SECOND")
            archive.writestr("collision", "FILE")
            archive.writestr("collision/child.txt", "CHILD")
        run = subprocess.run([binary, "-q", "-o", str(archive_path), "-d", str(stage)], capture_output=True, text=True, timeout=5)
        duplicate = stage / "dup/file.txt"
        collision = stage / "collision"
        if not duplicate.exists() or duplicate.read_text() != "SECOND":
            raise AssertionError("duplicate-member overwrite behavior changed unexpectedly")
        if not collision.is_file() or (collision / "child.txt").exists():
            raise AssertionError("file/directory collision was not contained")
        results["duplicate_and_collision"] = {"exit_code": run.returncode, "duplicate_final": duplicate.read_text(),
                                              "collision_remained_file": collision.is_file(),
                                              "child_written": False, "stderr": run.stderr.strip()[:400]}

    preexisting_write = results["preexisting_symlink"]["outside_write"]
    return {"result": "VULNERABLE_PREEXISTING_SYMLINK_FOLLOWED" if preexisting_write else "PASS",
            "extractor": version_line, "command": [binary, "-q", "-o", "<archive>", "-d", "<stage>"],
            "cases": results, "scope": "POSIX Info-ZIP binary only; pre-existing symlink escape requires private staging; not Windows tar.exe/Puppeteer extractor or package-level acceptance"}

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--unzip", help="explicit unzip executable; defaults to PATH lookup")
    args = parser.parse_args()
    try:
        result = run_self_test(args.unzip)
    except (OSError, subprocess.SubprocessError, AssertionError) as exc:
        print(json.dumps({"result":"FAIL","error":str(exc)}, indent=2), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result["result"] in ("PASS", "BLOCKED") else 1

if __name__ == "__main__":
    raise SystemExit(main())
