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
_OPEN_SUPPORTS_DIR_FD = os.open in getattr(os, "supports_dir_fd", set())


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


def windows_handle_metadata_is_safe(attributes: int, is_directory: bool,
                                     want_directory: bool, size: int) -> bool:
    """Validate metadata obtained from an already-opened Windows handle."""
    if attributes & FILE_ATTRIBUTE_REPARSE_POINT:
        return False
    if bool(is_directory) != want_directory:
        return False
    if want_directory:
        return bool(attributes & 0x0010)
    return size == len(b"NORMAL")


def normalize_windows_final_path(path: str) -> str:
    import ntpath

    if path.startswith("\\\\?\\UNC\\"):
        path = "\\\\" + path[8:]
    elif path.startswith("\\\\?\\"):
        path = path[4:]
    return ntpath.normcase(ntpath.normpath(path))


def windows_final_path_is_direct_child(final_path: str, parent_path: str) -> bool:
    import ntpath

    return normalize_windows_final_path(ntpath.dirname(final_path)) == normalize_windows_final_path(parent_path)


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


def _windows_open_verified_sentinel(destination: pathlib.Path) -> bool:
    """Open and validate each Windows path component by handle, failing closed.

    OPEN_REPARSE_POINT prevents following the final component. Handles are kept
    open with read-only sharing so a concurrent writer/renamer cannot replace
    an already-validated directory or sentinel during the verification window.
    """
    import ctypes
    import ntpath
    from ctypes import wintypes

    FILE_READ_ATTRIBUTES = 0x0080
    GENERIC_READ = 0x80000000
    FILE_SHARE_READ = 0x00000001
    OPEN_EXISTING = 3
    FILE_FLAG_BACKUP_SEMANTICS = 0x02000000
    FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000
    FILE_ATTRIBUTE_DIRECTORY = 0x0010
    FILE_ATTRIBUTE_REPARSE_POINT = 0x0400
    FILE_ATTRIBUTE_TAG_INFO = 9
    FILE_STANDARD_INFO = 1
    INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

    class FILE_ATTRIBUTE_TAG_INFO_STRUCT(ctypes.Structure):
        _fields_ = [("FileAttributes", wintypes.DWORD), ("ReparseTag", wintypes.DWORD)]

    class FILE_STANDARD_INFO_STRUCT(ctypes.Structure):
        _fields_ = [
            ("AllocationSize", ctypes.c_longlong),
            ("EndOfFile", ctypes.c_longlong),
            ("NumberOfLinks", wintypes.DWORD),
            ("DeletePending", wintypes.BOOLEAN),
            ("Directory", wintypes.BOOLEAN),
        ]

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    create_file = kernel32.CreateFileW
    create_file.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
        wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    ]
    create_file.restype = wintypes.HANDLE
    get_info = kernel32.GetFileInformationByHandleEx
    get_info.argtypes = [wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD]
    get_info.restype = wintypes.BOOL
    get_final = kernel32.GetFinalPathNameByHandleW
    get_final.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
    get_final.restype = wintypes.DWORD
    read_file = kernel32.ReadFile
    read_file.argtypes = [wintypes.HANDLE, wintypes.LPVOID, wintypes.DWORD,
                          ctypes.POINTER(wintypes.DWORD), wintypes.LPVOID]
    read_file.restype = wintypes.BOOL
    close_handle = kernel32.CloseHandle
    close_handle.argtypes = [wintypes.HANDLE]
    close_handle.restype = wintypes.BOOL

    handles = []

    def open_component(path: pathlib.Path, want_directory: bool,
                       expected_parent: str | None = None,
                       share_mode: int = FILE_SHARE_READ):
        access = FILE_READ_ATTRIBUTES | (0 if want_directory else GENERIC_READ)
        flags = FILE_FLAG_OPEN_REPARSE_POINT | (
            FILE_FLAG_BACKUP_SEMANTICS if want_directory else 0
        )
        handle = create_file(str(path), access, share_mode, None,
                             OPEN_EXISTING, flags, None)
        if handle == INVALID_HANDLE_VALUE:
            return None
        handles.append(handle)
        tag = FILE_ATTRIBUTE_TAG_INFO_STRUCT()
        standard = FILE_STANDARD_INFO_STRUCT()
        if not get_info(handle, FILE_ATTRIBUTE_TAG_INFO, ctypes.byref(tag), ctypes.sizeof(tag)):
            return None
        if not get_info(handle, FILE_STANDARD_INFO, ctypes.byref(standard), ctypes.sizeof(standard)):
            return None
        if not windows_handle_metadata_is_safe(
            tag.FileAttributes, bool(standard.Directory), want_directory,
            standard.EndOfFile
        ):
            return None
        buffer = ctypes.create_unicode_buffer(32768)
        length = get_final(handle, buffer, len(buffer), 0)
        if not length or length >= len(buffer):
            return None
        final_path = buffer.value
        if expected_parent is not None and not windows_final_path_is_direct_child(
            final_path, expected_parent
        ):
            return None
        return final_path

    try:
        # Walk from the volume root, pinning every ancestor handle. This avoids
        # trusting an unverified pathname ancestor and avoids comparing a drive
        # letter spelling with a volume-GUID final path.
        absolute = ntpath.abspath(str(destination))
        drive, tail = ntpath.splitdrive(absolute)
        if not drive or not tail.startswith("\\"):
            return False
        drive_root = pathlib.Path(drive + "\\")
        current_final = open_component(
            drive_root, True, share_mode=FILE_SHARE_READ | 0x00000002
        )
        if current_final is None:
            return False
        components = [part for part in tail.strip("\\").split("\\") if part]
        for component in components:
            child_path = pathlib.Path(ntpath.join(current_final, component))
            child_final = open_component(child_path, True, expected_parent=current_final)
            if child_final is None:
                return False
            current_final = child_final

        package_path = pathlib.Path(ntpath.join(current_final, "package"))
        package_final = open_component(
            package_path, True, expected_parent=current_final
        )
        if package_final is None:
            return False
        marker_path = pathlib.Path(ntpath.join(package_final, "normal.txt"))
        marker_final = open_component(
            marker_path, False, expected_parent=package_final
        )
        if marker_final is None:
            return False
        data = ctypes.create_string_buffer(len(b"NORMAL") + 1)
        bytes_read = wintypes.DWORD()
        if not read_file(handles[-1], data, len(data), ctypes.byref(bytes_read), None):
            return False
        return bytes_read.value == len(b"NORMAL") and data.raw[:len(b"NORMAL")] == b"NORMAL"
    except (OSError, ValueError):
        return False
    finally:
        for handle in reversed(handles):
            close_handle(handle)


def benign_extraction_verified(destination: pathlib.Path) -> bool:
    """Verify the sentinel through pinned, no-follow handles; never reopen by pathname."""
    if os.name == "nt":
        return _windows_open_verified_sentinel(destination)

    # POSIX: walk from the filesystem root using directory descriptors. O_NOFOLLOW
    # is applied to every component; dir_fd-relative opens prevent pathname swaps
    # between validation and use. Keep all descriptors alive until the bounded read.
    required = ("O_NOFOLLOW", "O_DIRECTORY")
    if any(not hasattr(os, flag) for flag in required) or not _OPEN_SUPPORTS_DIR_FD:
        return False
    flags_dir = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    flags_file = os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_CLOEXEC", 0)
    descriptors: list[int] = []
    try:
        absolute = pathlib.Path(os.path.abspath(destination))
        current_fd = os.open("/", flags_dir)
        descriptors.append(current_fd)
        for component in absolute.parts[1:]:
            next_fd = os.open(component, flags_dir, dir_fd=current_fd)
            descriptors.append(next_fd)
            current_fd = next_fd
            if not stat.S_ISDIR(os.fstat(current_fd).st_mode):
                return False
        package_fd = os.open("package", flags_dir, dir_fd=current_fd)
        descriptors.append(package_fd)
        if not stat.S_ISDIR(os.fstat(package_fd).st_mode):
            return False
        marker_fd = os.open("normal.txt", flags_file, dir_fd=package_fd)
        descriptors.append(marker_fd)
        marker_stat = os.fstat(marker_fd)
        if not stat.S_ISREG(marker_stat.st_mode) or marker_stat.st_size != len(b"NORMAL"):
            return False
        data = os.read(marker_fd, len(b"NORMAL") + 1)
        return data == b"NORMAL"
    except (OSError, ValueError):
        return False
    finally:
        for descriptor in reversed(descriptors):
            try:
                os.close(descriptor)
            except OSError:
                pass


def add_symlink(zf: zipfile.ZipFile, name: str, target: str) -> None:
    info = zipfile.ZipInfo(name)
    info.create_system = 3
    info.external_attr = (stat.S_IFLNK | 0o777) << 16
    zf.writestr(info, target.encode("utf-8"))


def make_fixtures(root: pathlib.Path) -> dict[str, pathlib.Path]:
    root.mkdir(parents=True, exist_ok=True)
    benign = root / "benign.zip"
    with zipfile.ZipFile(benign, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("package/normal.txt", "NORMAL")
    traversal = root / "traversal.zip"
    with zipfile.ZipFile(traversal, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("package/../../outside-traversal.txt", "TRAVERSAL_SENTINEL")
        zf.writestr("package/normal.txt", "NORMAL")

    # Separate the absolute-path fixture so a traversal rejection cannot mask
    # its result. Both markers are confined to the test's temporary root.
    absolute = root / "absolute.zip"
    absolute_target = root / "absolute-escape.txt"
    absolute_member = str(absolute_target).replace("\\", "/")
    with zipfile.ZipFile(absolute, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr(absolute_member, "ABSOLUTE_SENTINEL")
        zf.writestr("package/normal.txt", "NORMAL")

    symlink = root / "symlink-chain.zip"
    with zipfile.ZipFile(symlink, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("package/normal.txt", "NORMAL")
        add_symlink(zf, "package/link", "../../outside")
        zf.writestr("package/link/pwned.txt", "SYMLINK_SENTINEL")
    return {"benign": benign, "traversal": traversal, "absolute": absolute, "symlink": symlink, "absolute_target": absolute_target}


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
        stderr_present = bool(proc.stderr.strip())
        stderr = proc.stderr[-2000:]
        stdout = proc.stdout[-2000:]
    except Exception as exc:  # noqa: BLE001 - receipt includes the failure type
        command, error, returncode, stderr, stdout = [], f"{type(exc).__name__}: {exc}", None, "", ""
        stderr_present = False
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
    elif stderr_present:
        # PowerShell can return 0 despite non-terminating extraction errors.
        # A clean exit with diagnostics is not sufficient acceptance evidence.
        status = "INCONCLUSIVE"
    elif not normal_extraction_verified:
        status = "INCONCLUSIVE"
    else:
        status = "PASS"
    return {
        "extractor": name, "fixture": kind, "status": status, "returncode": returncode,
        "error": error, "escape_evidence": escapes, "inspection_errors": inspection_errors,
        "stderr_present": stderr_present, "stderr_tail": stderr, "stdout_tail": stdout,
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
            "symlink_tree_detection_or_explicit_skip": symlink_result in ("PASS", "SKIP_UNAVAILABLE"),
            "path_containment_baseline": within(destination / "package", destination),
        }
        skipped_tests = ["actual_symlink_creation_unavailable"] if symlink_result == "SKIP_UNAVAILABLE" else []
        # Exercise the recursive scanner's nested reparse handling even on hosts
        # where Windows symlink creation is not permitted.
        synthetic_file = destination / "synthetic-entry"
        synthetic_file.write_text("x", encoding="utf-8")

        class SyntheticReparseEntry:
            path = str(synthetic_file)

            def stat(self, *, follow_symlinks=True):
                return SimpleNamespace(
                    st_mode=stat.S_IFLNK,
                    st_file_attributes=FILE_ATTRIBUTE_REPARSE_POINT,
                )

            def is_symlink(self):
                return True

        class SyntheticScandir:
            def __enter__(self):
                return iter([SyntheticReparseEntry()])

            def __exit__(self, exc_type, exc, traceback):
                return False

        from unittest.mock import MagicMock, patch
        with patch(__name__ + ".os.scandir", return_value=SyntheticScandir()):
            nested_detected, nested_errors = unsafe_reparse_points(destination)
        tests["nested_reparse_entry_detected"] = (
            nested_detected == ["synthetic-entry"] and not nested_errors
        )
        sentinel_root = root / "sentinel-test"
        (sentinel_root / "package").mkdir(parents=True)
        tests["missing_benign_sentinel_rejected"] = not benign_extraction_verified(sentinel_root)
        (sentinel_root / "package" / "normal.txt").write_text("NORMAL", encoding="utf-8")
        tests["valid_benign_sentinel_accepted"] = benign_extraction_verified(sentinel_root)
        (sentinel_root / "package" / "normal.txt").write_text("WRONG", encoding="utf-8")
        tests["wrong_benign_sentinel_rejected"] = not benign_extraction_verified(sentinel_root)
        # Deterministic mocks cover path-race behavior on POSIX hosts.
        if os.name != "nt" and hasattr(os, "O_NOFOLLOW") and os.open in os.supports_dir_fd:
            race_root = root / "race-sentinel"
            race_package = race_root / "package"
            race_package.mkdir(parents=True)
            (race_package / "normal.txt").write_bytes(b"NORMAL")
            outside_marker = root / "outside-secret.txt"
            outside_marker.write_bytes(b"OUTSIDE_SECRET")
            real_open = os.open
            swapped = {"done": False}

            def swap_before_sentinel_open(path, flags, *args, **kwargs):
                if path == "normal.txt" and kwargs.get("dir_fd") is not None and not swapped["done"]:
                    (race_package / "normal.txt").unlink()
                    (race_package / "normal.txt").symlink_to(outside_marker)
                    swapped["done"] = True
                return real_open(path, flags, *args, **kwargs)

            with patch(__name__ + ".os.open", side_effect=swap_before_sentinel_open):
                race_accepted = benign_extraction_verified(race_root)
            tests["sentinel_swap_before_open_rejected"] = (
                swapped["done"] and not race_accepted
                and outside_marker.read_bytes() == b"OUTSIDE_SECRET"
            )

        dangling = MagicMock(spec=pathlib.Path)
        dangling.exists.return_value = False
        dangling.lstat.return_value = SimpleNamespace(
            st_mode=stat.S_IFLNK, st_file_attributes=FILE_ATTRIBUTE_REPARSE_POINT
        )
        dangling.is_symlink.return_value = True
        tests["dangling_root_reparse_detected"] = unsafe_reparse_points(dangling) == (["."], [])
        tests["dangling_root_does_not_follow_exists"] = not dangling.exists.called

        tests["windows_directory_handle_metadata_accepted"] = windows_handle_metadata_is_safe(
            0x0010, True, True, 0
        )
        tests["windows_reparse_directory_handle_rejected"] = not windows_handle_metadata_is_safe(
            0x0010 | FILE_ATTRIBUTE_REPARSE_POINT, True, True, 0
        )
        tests["windows_wrong_sentinel_size_rejected"] = not windows_handle_metadata_is_safe(
            0, False, False, 5
        )
        tests["windows_final_child_parent_match"] = windows_final_path_is_direct_child(
            r"\\?\C:\root\package",
            r"\\?\C:\root",
        )
        tests["windows_final_child_escape_rejected"] = not windows_final_path_is_direct_child(
            r"\\?\C:\root-evil\package",
            r"\\?\C:\root",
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

        with patch(__name__ + ".unsafe_reparse_points", return_value=([], [])), \
             patch(__name__ + ".benign_extraction_verified", return_value=True), \
             patch(__name__ + ".subprocess.run", return_value=SimpleNamespace(returncode=0, stdout="", stderr="non-terminating error" + " " * 2100)):
            receipt = run_one("mock", lambda a, d: ["mock"], root / "unused.zip", root, "stderr")
            tests["zero_exit_with_hidden_stderr_not_pass"] = (
                receipt["status"] == "INCONCLUSIVE" and receipt["stderr_present"]
                and not receipt["stderr_tail"].strip()
            )
        with patch(__name__ + ".unsafe_reparse_points", return_value=([], [])), \
             patch(__name__ + ".benign_extraction_verified", return_value=True), \
             patch(__name__ + ".subprocess.run", return_value=SimpleNamespace(returncode=0, stdout="", stderr="")):
            receipt = run_one("mock", lambda a, d: ["mock"], root / "unused.zip", root, "clean")
            tests["clean_exit_with_verified_sentinel_pass"] = receipt["status"] == "PASS" and not receipt["stderr_present"]
        # Assert the symlink fixture actually resolves outside the extraction root.
        # ZIP symlink targets are relative to the link's containing directory.
        symlink_fixture = make_fixtures(root / "fixture-path-controls")["symlink"]
        with zipfile.ZipFile(symlink_fixture) as archive:
            link_target = archive.read("package/link").decode("utf-8")
        resolved_link_target = os.path.normpath(os.path.join("package", link_target))
        resolved_symlink_payload = os.path.normpath(
            os.path.join("package", link_target, "pwned.txt")
        )
        tests["symlink_fixture_target_escapes_extraction_root"] = (
            resolved_link_target.startswith(".." + os.sep)
        )
        tests["symlink_fixture_payload_matches_outside_sentinel"] = (
            resolved_symlink_payload == os.path.join("..", "outside", "pwned.txt")
        )

        path_fixtures = make_fixtures(root / "isolated-path-controls")
        with zipfile.ZipFile(path_fixtures["traversal"]) as archive:
            tests["traversal_fixture_only_relative_escape"] = (
                archive.namelist() == ["package/../../outside-traversal.txt", "package/normal.txt"]
                and archive.read("package/../../outside-traversal.txt") == b"TRAVERSAL_SENTINEL"
            )
        with zipfile.ZipFile(path_fixtures["absolute"]) as archive:
            absolute_member = str(path_fixtures["absolute_target"]).replace("\\", "/")
            tests["absolute_fixture_only_absolute_escape"] = (
                archive.namelist() == [absolute_member, "package/normal.txt"]
                and archive.read(absolute_member) == b"ABSOLUTE_SENTINEL"
            )

        positive = make_fixtures(root / "positive-control")["benign"]
        with zipfile.ZipFile(positive) as archive:
            tests["benign_fixture_only_contains_normal_sentinel"] = (
                archive.namelist() == ["package/normal.txt"] and archive.read("package/normal.txt") == b"NORMAL"
            )

        return {"status": "PASS" if all(tests.values()) else "FAIL", "tests": tests,
                "skipped": skipped_tests,
                "detected_reparse_paths": unsafe_reparse_points(destination)[0] if symlink_result == "PASS" else [],
                "scope": "handle-metadata and no-follow detector tests; actual NTFS junction/native extraction still requires Windows"}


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
            results.append(run_one(name, build, fixtures["benign"], base, "benign"))
            results.append(run_one(name, build, fixtures["traversal"], base, "traversal"))
            results.append(run_one(name, build, fixtures["absolute"], base, "absolute", fixtures["absolute_target"]))
            results.append(run_one(name, build, fixtures["symlink"], base, "symlink"))
    status = "FAIL" if any(x["status"] == "FAIL" for x in results) else ("INCONCLUSIVE" if any(x["status"] == "INCONCLUSIVE" for x in results) else "PASS")
    receipt = {"mode": "windows-native-extractor-synthetic-fixtures", "platform": platform.platform(), "python": sys.version, "extractors_tested": [x[0] for x in tools], "results": results, "status": status, "scope": "synthetic temporary ZIP fixtures only; no package install, package execution, network, or non-temporary writes"}
    output = pathlib.Path(args.output).resolve()
    output.write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    print(json.dumps(receipt, indent=2))
    return 0 if status == "PASS" else (1 if status == "FAIL" else 2)


if __name__ == "__main__":
    raise SystemExit(main())
