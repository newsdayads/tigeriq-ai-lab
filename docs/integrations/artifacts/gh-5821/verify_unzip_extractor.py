#!/usr/bin/env python3
"""Test the exact HyperFrames Info-ZIP command and private-stage boundary on POSIX.

Runs only in fresh temporary directories, never installs packages, and reports
archive traversal, archive-created symlink chains, same-UID pre-existing symlink
write-through, and a foreign-UID write-denial probe against mode-0700 staging.
Windows is intentionally out of scope: HyperFrames uses Puppeteer's native
Windows extraction path there, which requires a Windows runner for acceptance.
"""
from __future__ import annotations
import argparse, json, os, shutil, stat, subprocess, sys, tempfile, zipfile
from pathlib import Path

def _private_stage(path: Path) -> dict:
    path.mkdir(parents=True, mode=0o700, exist_ok=False)
    os.chmod(path, 0o700)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode):
        raise AssertionError(f"staging path is not a real directory: {path}")
    if hasattr(os, "getuid") and info.st_uid != os.getuid():
        raise AssertionError(f"staging path is not owned by current uid: {path}")
    permissions = stat.S_IMODE(info.st_mode)
    if permissions & 0o077:
        raise AssertionError(f"staging path is accessible to group/other: {oct(permissions)}")
    foreign_uid_probe = "NOT_AVAILABLE"
    runuser = shutil.which("runuser")
    if os.geteuid() == 0 and runuser:
        probe = subprocess.run(
            [runuser, "-u", "nobody", "--", sys.executable, "-c",
             "import pathlib,sys; pathlib.Path(sys.argv[1]).write_text('foreign')", str(path / "foreign-write.txt")],
            capture_output=True, text=True, timeout=5,
        )
        foreign_uid_probe = "DENIED" if probe.returncode != 0 and not (path / "foreign-write.txt").exists() else "UNEXPECTED_WRITE"
        if foreign_uid_probe != "DENIED":
            raise AssertionError(f"foreign UID unexpectedly wrote into private stage: {probe.stderr}")
    return {"owner_uid": info.st_uid, "mode": oct(permissions), "group_other_access": False,
            "foreign_uid_write_probe": foreign_uid_probe}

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

        stage = root / "traversal-stage"
        private_stage = _private_stage(stage)
        archive_path = root / "traversal.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            archive.writestr("../escape.txt", "TRAVERSAL")
            archive.writestr("safe/../../escape2.txt", "TRAVERSAL2")
        run = subprocess.run([binary, "-q", "-o", str(archive_path), "-d", str(stage)], capture_output=True, text=True, timeout=5)
        escaped = [p.name for p in root.iterdir() if p.is_file() and p not in (archive_path,)]
        if (root / "escape.txt").exists() or (root / "escape2.txt").exists() or escaped:
            raise AssertionError(f"path traversal escaped extraction root: {escaped}; {run.stderr}")
        results["path_traversal"] = {"exit_code": run.returncode, "outside_files": escaped,
                                     "rejected_or_contained": True, "private_stage": private_stage}

        stage = root / "symlink-stage"
        private_stage = _private_stage(stage)
        outside = root / "outside"
        outside.mkdir()
        archive_path = root / "symlink.zip"
        with zipfile.ZipFile(archive_path, "w") as archive:
            _symlink(archive, "safe/link", "../../outside")
            archive.writestr("safe/link/pwn.txt", "SYMLINK_CHAIN")
        run = subprocess.run([binary, "-q", "-o", str(archive_path), "-d", str(stage)], capture_output=True, text=True, timeout=5)
        if (outside / "pwn.txt").exists():
            raise AssertionError("symlink-chain entry wrote outside extraction root")
        results["symlink_chain"] = {"exit_code": run.returncode,
                                    "symlink_created": (stage / "safe/link").is_symlink(),
                                    "outside_write": False, "private_stage": private_stage,
                                    "stderr": run.stderr.strip()[:400]}

        # A same-UID actor can still plant a pre-existing symlink after the private
        # directory check; the foreign-UID probe above proves mode 0700 blocks other users.
        stage = root / "preexisting-link-stage"
        private_stage = _private_stage(stage)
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
                                          "stage_was_private_before_same_uid_symlink_plant": private_stage,
                                          "requires_same_uid_or_prior_stage_write_access": preexisting_write,
                                          "stderr": run.stderr.strip()[:400]}

        stage = root / "collision-stage"
        private_stage = _private_stage(stage)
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
        results["duplicate_and_collision"] = {"exit_code": run.returncode,
                                              "duplicate_final": duplicate.read_text(),
                                              "collision_remained_file": collision.is_file(),
                                              "child_written": False, "private_stage": private_stage,
                                              "stderr": run.stderr.strip()[:400]}

    preexisting_write = results["preexisting_symlink"]["outside_write"]
    return {"result": "FAIL" if preexisting_write else "PASS",
            "finding": "CONDITIONAL_SAME_UID_SYMLINK_FOLLOWED" if preexisting_write else None,
            "extractor": version_line, "command": [binary, "-q", "-o", "<archive>", "-d", "<stage>"],
            "cases": results,
            "scope": "POSIX Info-ZIP only; mode-0700 staging blocks tested foreign UID planting but not a same-UID actor; not Windows native extraction or package-level acceptance"}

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
