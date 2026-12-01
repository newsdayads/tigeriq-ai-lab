#!/usr/bin/env python3
"""POSIX ZIP extraction reference using dir_fd + O_NOFOLLOW.

Standalone GH-5821 security prototype; NOT integrated into HyperFrames.
Windows fails closed and requires separate native acceptance.
"""
from __future__ import annotations
import argparse, io, json, os, shutil, stat, subprocess, sys, tempfile, zipfile
from pathlib import Path

class Reject(ValueError):
    pass

DIR_FLAGS = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
FILE_FLAGS = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
MAX_ARCHIVE_BYTES = 128 * 1024 * 1024
MAX_ENTRIES = 10_000
MAX_PATH_BYTES = 4_096
MAX_PATH_DEPTH = 32
MAX_MEMBER_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 256 * 1024 * 1024

def parts(name: str) -> tuple[str, ...]:
    if not name or "\\" in name or name.startswith("/") or "\x00" in name:
        raise Reject(f"unsafe path: {name!r}")
    if len(name.encode("utf-8")) > MAX_PATH_BYTES:
        raise Reject("path length limit exceeded")
    raw = name[:-1] if name.endswith("/") else name
    result = tuple(raw.split("/"))
    if len(result) > MAX_PATH_DEPTH:
        raise Reject("path depth limit exceeded")
    if not result or any(p in ("", ".", "..") for p in result) or any(":" in p for p in result):
        raise Reject(f"unsafe path segment: {name!r}")
    return result

def open_child_dir(parent_fd: int, name: str) -> int:
    try:
        os.mkdir(name, 0o700, dir_fd=parent_fd)
    except FileExistsError:
        pass
    try:
        return os.open(name, DIR_FLAGS, dir_fd=parent_fd)
    except OSError as exc:
        raise Reject(f"not a real no-follow directory: {name}: {exc}") from exc

def extract_zip_safe(archive_path: str, destination: str) -> dict:
    if (os.name != "posix" or not hasattr(os, "O_NOFOLLOW")
            or os.open not in os.supports_dir_fd or os.mkdir not in os.supports_dir_fd):
        return {"result": "BLOCKED", "reason": "POSIX dir_fd + O_NOFOLLOW required; Windows needs native implementation"}
    dest = Path(destination)
    dst = dest.lstat()
    if not stat.S_ISDIR(dst.st_mode) or stat.S_ISLNK(dst.st_mode):
        raise Reject("destination must be an existing real directory")
    root_fd = os.open(dest, DIR_FLAGS)
    try:
        root = os.fstat(root_fd)
        if (not stat.S_ISDIR(root.st_mode) or root.st_uid != os.getuid()
                or stat.S_IMODE(root.st_mode) & 0o077):
            raise Reject("destination ownership/mode invariant failed")
        try:
            with open(archive_path, "rb") as source:
                archive_bytes = source.read(MAX_ARCHIVE_BYTES + 1)
        except OSError as exc:
            raise Reject(f"cannot read archive: {exc}") from exc
        if len(archive_bytes) > MAX_ARCHIVE_BYTES:
            raise Reject("compressed archive size limit exceeded")
        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
            entries = archive.infolist()
            if len(entries) > MAX_ENTRIES:
                raise Reject("archive member-count limit exceeded")
            seen: dict[tuple[str, ...], bool] = {}
            total = 0
            for info in entries:
                path_parts = parts(info.filename)
                is_dir = info.is_dir()
                mode_type = stat.S_IFMT(info.external_attr >> 16)
                if stat.S_ISLNK(info.external_attr >> 16):
                    raise Reject(f"symlink member rejected: {info.filename}")
                if mode_type not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise Reject(f"special member type rejected: {info.filename}")
                if mode_type == stat.S_IFDIR and not is_dir:
                    raise Reject(f"directory mode/path mismatch: {info.filename}")
                if mode_type == stat.S_IFREG and is_dir:
                    raise Reject(f"file mode/path mismatch: {info.filename}")
                if info.flag_bits & 1:
                    raise Reject(f"encrypted member rejected: {info.filename}")
                if path_parts in seen:
                    raise Reject(f"duplicate normalized path: {info.filename}")
                seen[path_parts] = is_dir
                total += info.file_size
                if info.file_size > MAX_MEMBER_BYTES or total > MAX_TOTAL_BYTES:
                    raise Reject("size limit exceeded")
            for path_parts in seen:
                for index in range(1, len(path_parts)):
                    if seen.get(path_parts[:index]) is False:
                        raise Reject("file/directory path collision")
            for info in entries:
                path_parts = parts(info.filename)
                is_dir = info.is_dir()
                parent_fd = os.dup(root_fd)
                try:
                    for component in path_parts if is_dir else path_parts[:-1]:
                        child_fd = open_child_dir(parent_fd, component)
                        os.close(parent_fd)
                        parent_fd = child_fd
                    if is_dir:
                        continue
                    leaf = path_parts[-1]
                    try:
                        fd = os.open(leaf, FILE_FLAGS, 0o600, dir_fd=parent_fd)
                    except FileExistsError as exc:
                        raise Reject(f"pre-existing destination entry: {info.filename}") from exc
                    try:
                        with os.fdopen(fd, "wb") as output, archive.open(info) as source:
                            shutil.copyfileobj(source, output, 1024 * 1024)
                    except Exception:
                        try:
                            os.unlink(leaf, dir_fd=parent_fd)
                        except OSError:
                            pass
                        raise
                finally:
                    os.close(parent_fd)
        return {"result": "PASS", "entries": len(entries), "bytes": total,
                "no_follow_dirfd": True,
                "scope": "POSIX prototype only; not HyperFrames integration or Windows acceptance"}
    finally:
        os.close(root_fd)

def symlink_info(name: str, target: str):
    item = zipfile.ZipInfo(name)
    item.create_system = 3
    item.external_attr = (stat.S_IFLNK | 0o777) << 16
    return item, target

def self_test() -> dict:
    outcomes = {}
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        valid = root / "valid.zip"
        with zipfile.ZipFile(valid, "w") as archive:
            archive.writestr("assets/a.txt", "ok")
            archive.writestr("nested/b.txt", "b")
        output = root / "valid-out"
        output.mkdir(mode=0o700)
        outcomes["valid_archive"] = extract_zip_safe(str(valid), str(output))["result"]
        assert (output / "assets/a.txt").read_text() == "ok"
        assert (output / "nested/b.txt").read_text() == "b"

        outside = root / "outside"
        outside.mkdir()
        stage = root / "stage"
        stage.mkdir(mode=0o700)
        (stage / "safe").mkdir()
        (stage / "safe" / "link").symlink_to(outside, target_is_directory=True)
        prelink = root / "prelink.zip"
        with zipfile.ZipFile(prelink, "w") as archive:
            archive.writestr("safe/link/pwn.txt", "PWN")
        try:
            extract_zip_safe(str(prelink), str(stage))
        except Reject:
            outcomes["preexisting_same_uid_symlink"] = "REJECTED"
        else:
            raise AssertionError("pre-existing symlink unexpectedly accepted")
        assert not (outside / "pwn.txt").exists()

        # Reproduce the same-UID write-through in the real system Info-ZIP binary,
        # then prove this dir_fd/O_NOFOLLOW extractor rejects the identical layout.
        unzip = shutil.which("unzip")
        if unzip:
            vulnerable_stage = root / "infozip-stage"
            vulnerable_stage.mkdir(mode=0o700)
            (vulnerable_stage / "safe").mkdir()
            (vulnerable_stage / "safe" / "link").symlink_to(outside, target_is_directory=True)
            probe = subprocess.run([unzip, "-q", "-o", str(prelink), "-d", str(vulnerable_stage)],
                                   capture_output=True, text=True, timeout=10)
            if not (outside / "pwn.txt").exists():
                raise AssertionError(f"Info-ZIP write-through was not reproduced: {probe.stderr}")
            outcomes["infozip_same_uid_write_through"] = "REPRODUCED"
            (outside / "pwn.txt").unlink()

            protected_stage = root / "protected-stage"
            protected_stage.mkdir(mode=0o700)
            (protected_stage / "safe").mkdir()
            (protected_stage / "safe" / "link").symlink_to(outside, target_is_directory=True)
            try:
                extract_zip_safe(str(prelink), str(protected_stage))
            except Reject:
                outcomes["no_follow_prototype_blocks_same_fixture"] = "PASS"
            else:
                raise AssertionError("safe prototype accepted the Info-ZIP symlink fixture")
            assert not (outside / "pwn.txt").exists()
        else:
            outcomes["infozip_comparison"] = "BLOCKED_UNZIP_NOT_INSTALLED"

        def must_reject(key, filename, entries, destination=None):
            archive_path = root / filename
            with zipfile.ZipFile(archive_path, "w") as archive:
                for entry in entries:
                    if isinstance(entry, tuple):
                        archive.writestr(*entry)
                    else:
                        archive.writestr(entry[0], entry[1])
            destination = destination or (root / (key + "-out"))
            if not destination.exists():
                destination.mkdir(mode=0o700)
            try:
                extract_zip_safe(str(archive_path), str(destination))
            except (Reject, zipfile.BadZipFile):
                outcomes[key] = "REJECTED"
            else:
                raise AssertionError(f"{key} unexpectedly accepted")

        must_reject("traversal", "traversal.zip", [("../escape.txt", "x")])
        must_reject("archive_symlink", "symlink.zip", [symlink_info("link", "../../outside")])
        must_reject("duplicate_alias", "duplicate.zip", [("a/./b", "1"), ("a/b", "2")])
        must_reject("file_directory_collision", "collision.zip", [("node", "x"), ("node/child", "y")])
        must_reject("path_depth_limit", "deep.zip", [("/".join(["d"] * (MAX_PATH_DEPTH + 1)) + "/file", "x")])
        many_members = [(f"f{i}.txt", "x") for i in range(MAX_ENTRIES + 1)]
        must_reject("member_count_limit", "many.zip", many_members)

        dir_mode_as_file = zipfile.ZipInfo("dir-mode-as-file")
        dir_mode_as_file.create_system = 3
        dir_mode_as_file.external_attr = (stat.S_IFDIR | 0o755) << 16
        must_reject("directory_mode_without_directory_path", "dir-mode-as-file.zip", [(dir_mode_as_file, b"")])
        file_mode_as_dir = zipfile.ZipInfo("file-mode-as-dir/")
        file_mode_as_dir.create_system = 3
        file_mode_as_dir.external_attr = (stat.S_IFREG | 0o644) << 16
        must_reject("file_mode_with_directory_path", "file-mode-as-dir.zip", [(file_mode_as_dir, b"")])

        oversized = root / "oversized.zip"
        with open(oversized, "wb") as stream:
            stream.truncate(MAX_ARCHIVE_BYTES + 1)
        oversized_out = root / "oversized-out"
        oversized_out.mkdir(mode=0o700)
        try:
            extract_zip_safe(str(oversized), str(oversized_out))
        except Reject as exc:
            if "compressed archive size limit" not in str(exc):
                raise AssertionError(f"oversized_archive: wrong rejection: {exc}") from exc
            outcomes["compressed_archive_size_limit"] = "REJECTED"
        else:
            raise AssertionError("oversized_archive unexpectedly accepted")

        existing = root / "existing-out"
        existing.mkdir(mode=0o700)
        (existing / "taken.txt").write_text("original")
        must_reject("preexisting_file", "existing.zip", [("taken.txt", "overwrite")], destination=existing)
        assert (existing / "taken.txt").read_text() == "original"
    return {"result": "PASS", "cases": outcomes, "case_count": len(outcomes),
            "scope": "synthetic ZIPs; POSIX only; standalone prototype; not HyperFrames runtime"}

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("archive", nargs="?")
    parser.add_argument("destination", nargs="?")
    args = parser.parse_args()
    try:
        result = self_test() if args.self_test else extract_zip_safe(args.archive, args.destination)
    except Exception as exc:
        print(json.dumps({"result": "FAIL", "error": str(exc)}))
        sys.exit(1)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["result"] == "PASS" else 2)
