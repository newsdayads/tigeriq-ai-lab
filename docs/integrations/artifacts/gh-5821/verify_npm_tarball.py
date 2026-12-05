#!/usr/bin/env python3
"""Offline, non-extracting npm tarball auditor for the GH-5821 R05 gate.

Verifies caller-supplied npm SHA-512 SRI (and optional SHA-1 shasum), validates
bounded gzip/tar metadata, rejects unsafe member types/paths/duplicates, and
reports package.json lifecycle/dependency metadata. It never writes extracted
files to disk or runs package code.
"""
from __future__ import annotations
import argparse, base64, gzip, hashlib, io, json, os, re, sys, tarfile, unicodedata
from pathlib import PurePosixPath

MAX_ARCHIVE_BYTES = 128 * 1024 * 1024
MAX_MEMBERS = 10_000
MAX_MEMBER_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 256 * 1024 * 1024
MAX_UNCOMPRESSED_TAR_BYTES = 320 * 1024 * 1024
LIFECYCLE = ("preinstall", "install", "postinstall", "prepare")

class Reject(ValueError):
    pass

def _reject_duplicate_json_keys(pairs: list[tuple[str, object]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise Reject(f"duplicate package.json key: {key}")
        result[key] = value
    return result

def _read_archive(path: str) -> bytes:
    try:
        size = os.path.getsize(path)
        if size > MAX_ARCHIVE_BYTES:
            raise Reject("compressed archive size limit exceeded")
        with open(path, "rb") as stream:
            raw = stream.read(MAX_ARCHIVE_BYTES + 1)
    except OSError as exc:
        raise Reject(f"cannot read archive: {exc}") from exc
    if len(raw) > MAX_ARCHIVE_BYTES:
        raise Reject("compressed archive size limit exceeded")
    if not raw.startswith(b"\x1f\x8b"):
        raise Reject("npm tarball must be gzip-compressed")
    return raw

def _verify_integrity(raw: bytes, expected: str, expected_shasum: str | None) -> dict:
    match = re.fullmatch(r"sha512-([A-Za-z0-9+/]+={0,2})", expected or "")
    if not match:
        raise Reject("expected SRI must be a single sha512-<base64> value")
    actual_sha512 = hashlib.sha512(raw).digest()
    actual_sri = "sha512-" + base64.b64encode(actual_sha512).decode("ascii")
    if actual_sri != expected:
        raise Reject("npm SHA-512 SRI mismatch")
    actual_sha1 = hashlib.sha1(raw).hexdigest()
    if expected_shasum is not None and actual_sha1.lower() != expected_shasum.lower():
        raise Reject("npm SHA-1 shasum mismatch")
    return {"sri": actual_sri, "sha1": actual_sha1, "sha256": hashlib.sha256(raw).hexdigest()}

def _safe_name(name: str, is_dir: bool) -> str:
    if not name or "\\" in name or name.startswith("/"):
        raise Reject(f"unsafe tar path: {name!r}")
    if name.endswith("/"):
        if not is_dir:
            raise Reject(f"file member has directory path: {name!r}")
        name = name[:-1]
    path = PurePosixPath(name)
    if path.is_absolute() or any(part in ("", ".", "..") for part in name.split("/")):
        raise Reject(f"unsafe tar path: {name!r}")
    if not (name == "package" or name.startswith("package/")):
        raise Reject(f"tar member outside package/: {name!r}")
    return name

def _register_portable_path(name: str, is_dir: bool, paths: dict) -> None:
    """Conservative Windows-compatible path collision check; no extraction."""
    parts = name.split("/")
    reserved = re.compile(r"(?i)(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])\Z")
    if name == "package" and not is_dir:
        raise Reject("package root must be a directory")
    normalized = []
    for i, part in enumerate(parts):
        if (part.endswith((".", " ")) or
                any(c in '<>:"|?*' or ord(c) < 32 or ord(c) == 127 or
                    unicodedata.category(c) == "Cs" for c in part) or
                reserved.fullmatch(part.split(".", 1)[0].rstrip(" "))):
            raise Reject(f"unsafe Windows tar path component: {name!r}")
        normalized.append(unicodedata.normalize("NFC", unicodedata.normalize("NFC", part).casefold()))
        key = tuple(normalized)
        spelling = "/".join(parts[:i + 1])
        directory = i < len(parts) - 1 or is_dir
        previous = paths.get(key)
        if previous is not None:
            old_spelling, old_directory = previous
            if old_spelling != spelling:
                raise Reject(f"portable tar path alias: {old_spelling!r} and {spelling!r}")
            if old_directory != directory:
                raise Reject(f"tar file/directory path conflict: {spelling!r}")
        else:
            paths[key] = (spelling, directory)


def _decompress_tar(raw: bytes, limit: int = MAX_UNCOMPRESSED_TAR_BYTES) -> bytes:
    output = bytearray()
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(raw), mode="rb") as stream:
            while True:
                chunk = stream.read(1024 * 1024)
                if not chunk:
                    break
                output.extend(chunk)
                if len(output) > limit:
                    raise Reject("uncompressed tar stream size limit exceeded")
    except (OSError, EOFError) as exc:
        raise Reject(f"invalid gzip stream: {exc}") from exc
    return bytes(output)

def _validate_tar_end_marker(unpacked_tar: bytes, end_offset: int) -> None:
    if len(unpacked_tar) % 512 != 0:
        raise Reject("tar stream is not aligned to 512-byte blocks")
    if end_offset % 512 != 0:
        raise Reject("tar end offset is not aligned to 512-byte blocks")
    marker_end = end_offset + 1024
    if marker_end > len(unpacked_tar) or unpacked_tar[end_offset:marker_end] != b"\0" * 1024:
        raise Reject("tar end-of-archive marker is missing or truncated")
    if any(unpacked_tar[marker_end:]):
        raise Reject("non-zero data follows tar end-of-archive marker")


def _read_member_payload(archive: tarfile.TarFile, member: tarfile.TarInfo,
                         name: str, collect: bool = False) -> bytes | None:
    try:
        handle = archive.extractfile(member)
    except (tarfile.TarError, OSError, EOFError) as exc:
        raise Reject(f"cannot read tar member {name}: {exc}") from exc
    if handle is None:
        raise Reject(f"cannot read tar member: {name}")
    remaining = member.size
    payload = bytearray() if collect else None
    while remaining:
        try:
            chunk = handle.read(min(1024 * 1024, remaining))
        except (tarfile.TarError, OSError, EOFError) as exc:
            raise Reject(f"truncated tar member payload: {name}: {exc}") from exc
        if not chunk:
            raise Reject(f"truncated tar member payload: {name}")
        if payload is not None:
            payload.extend(chunk)
        remaining -= len(chunk)
    return bytes(payload) if payload is not None else None


def audit(path: str, expected_sri: str, expected_name: str, expected_version: str,
          expected_shasum: str | None = None) -> dict:
    raw = _read_archive(path)
    digests = _verify_integrity(raw, expected_sri, expected_shasum)
    unpacked_tar = _decompress_tar(raw)
    try:
        archive = tarfile.open(fileobj=io.BytesIO(unpacked_tar), mode="r|")
    except (tarfile.TarError, OSError, EOFError) as exc:
        raise Reject(f"invalid tar archive: {exc}") from exc
    with archive:
        names, total, member_count = set(), 0, 0
        package_json = None
        portable_paths = {}
        for member in archive:
            member_count += 1
            if member_count > MAX_MEMBERS:
                raise Reject("tar member-count limit exceeded")
            name = _safe_name(member.name, member.isdir())
            if name in names:
                raise Reject(f"duplicate tar member: {name}")
            names.add(name)
            _register_portable_path(name, member.isdir(), portable_paths)
            if member.issym() or member.islnk() or member.isdev() or member.isfifo():
                raise Reject(f"unsafe tar member type: {name}")
            if not (member.isfile() or member.isdir()):
                raise Reject(f"unsupported tar member type: {name}")
            if member.size < 0 or member.size > MAX_MEMBER_BYTES:
                raise Reject(f"tar member size limit exceeded: {name}")
            total += member.size
            if total > MAX_TOTAL_BYTES:
                raise Reject("total uncompressed size limit exceeded")
            if name == "package/package.json":
                if not member.isfile():
                    raise Reject("package/package.json must be a regular file")
                if member.size > 2 * 1024 * 1024:
                    raise Reject("package.json size limit exceeded")
                manifest_bytes = _read_member_payload(archive, member, name, collect=True)
                try:
                    package_json = json.loads(
                        manifest_bytes.decode("utf-8"),
                        object_pairs_hook=_reject_duplicate_json_keys,
                    )
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    raise Reject(f"invalid package.json: {exc}") from exc
            elif member.isfile():
                _read_member_payload(archive, member, name)
        _validate_tar_end_marker(unpacked_tar, archive.offset)
        if member_count == 0:
            raise Reject("empty tar archive")
        if package_json is None:
            raise Reject("package/package.json missing")
    if not isinstance(package_json, dict):
        raise Reject("package.json root must be an object")
    if package_json.get("name") != expected_name:
        raise Reject(f"package name mismatch: {package_json.get('name')!r}")
    if package_json.get("version") != expected_version:
        raise Reject(f"package version mismatch: {package_json.get('version')!r}")
    scripts = package_json.get("scripts", {})
    if not isinstance(scripts, dict):
        raise Reject("package.json scripts must be an object")
    lifecycle = {key: scripts[key] for key in LIFECYCLE if key in scripts}
    for script_name, command in scripts.items():
        if not isinstance(script_name, str) or not isinstance(command, str):
            raise Reject(f"package.json scripts.{script_name} must be a string")
    for field in ("dependencies", "optionalDependencies"):
        values = package_json.get(field)
        if field in package_json and not isinstance(values, dict):
            raise Reject(f"package.json {field} must be an object")
        if isinstance(values, dict):
            for dependency, version_range in values.items():
                if not isinstance(dependency, str) or not dependency or not isinstance(version_range, str) or not version_range:
                    raise Reject(f"package.json {field} entries must map non-empty package names to non-empty version strings")
    return {
        "result": "PASS", "package": package_json["name"], "version": package_json["version"],
        "license": package_json.get("license"), "bin": package_json.get("bin"),
        "scripts": scripts, "lifecycle_hooks": lifecycle,
        "dependencies": package_json.get("dependencies", {}),
        "optional_dependencies": package_json.get("optionalDependencies", {}),
        "archive": {"bytes": len(raw), "member_count": member_count,
                    "unpacked_bytes": total, "filesystem_extraction_performed": False},
        "digests": digests,
        "scope": "tarball-integrity-and-package-manifest-only; not-provenance-or-transitive-audit"
    }

def self_test() -> dict:
    def build(path: str, entries: list[tuple[str, bytes, str]]) -> bytes:
        with tarfile.open(path, "w:gz") as tf:
            for name, data, kind in entries:
                info = tarfile.TarInfo(name)
                info.size = len(data)
                if kind == "symlink":
                    info.type = tarfile.SYMTYPE; info.linkname = "../../escape"; info.size = 0
                    tf.addfile(info)
                elif kind == "dir":
                    info.type = tarfile.DIRTYPE; info.size = 0
                    tf.addfile(info)
                else:
                    tf.addfile(info, io.BytesIO(data))
        with open(path, "rb") as stream:
            return stream.read()
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        pkg = json.dumps({"name":"hyperframes","version":"0.9.106","license":"Apache-2.0",
                          "scripts":{"install":"node setup.js"},"dependencies":{"adm-zip":"^0.6.1"}}).encode()
        path = os.path.join(tmp, "valid.tgz")
        raw = build(path, [("package/", b"", "dir"), ("package/package.json", pkg, "file"), ("package/README.md", b"ok", "file")])
        sri = "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode()
        assert audit(path, sri, "hyperframes", "0.9.106")["lifecycle_hooks"] == {"install":"node setup.js"}
        cases = {}
        def reject(name, entries, expected_sri=None, expected_name="hyperframes", expected_version="0.9.106", expected_shasum=None):
            p = os.path.join(tmp, name + ".tgz")
            data = build(p, entries)
            supplied = expected_sri or ("sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode())
            try: audit(p, supplied, expected_name, expected_version, expected_shasum)
            except Reject as exc: cases[name] = str(exc)
            else: raise AssertionError(f"{name}: malicious fixture unexpectedly accepted")
        reject("path_traversal", [("package/package.json",pkg,"file"),("package/../escape",b"x","file")])
        reject("outside_root", [("package/package.json",pkg,"file"),("other/file",b"x","file")])
        reject("symlink", [("package/package.json",pkg,"file"),("package/link",b"","symlink")])
        reject("duplicate", [("package/package.json",pkg,"file"),("package/package.json",pkg,"file")])
        reject("windows_case_alias", [("package/package.json",pkg,"file"),("package/Foo",b"x","file"),("package/foo",b"x","file")])
        reject("windows_directory_case_alias", [("package/package.json",pkg,"file"),("package/Foo/a",b"x","file"),("package/foo/b",b"x","file")])
        reject("windows_unicode_alias", [("package/package.json",pkg,"file"),("package/caf\u00e9",b"x","file"),("package/cafe\u0301",b"x","file")])
        reject("windows_trailing_dot", [("package/package.json",pkg,"file"),("package/name.",b"x","file")])
        reject("windows_trailing_space", [("package/package.json",pkg,"file"),("package/name ",b"x","file")])
        reject("windows_reserved_device", [("package/package.json",pkg,"file"),("package/NUL.txt",b"x","file")])
        reject("windows_reserved_directory", [("package/package.json",pkg,"file"),("package/COM1/a",b"x","file")])
        reject("windows_alternate_stream", [("package/package.json",pkg,"file"),("package/file:stream",b"x","file")])
        reject("windows_invalid_character", [("package/package.json",pkg,"file"),("package/a?b",b"x","file")])
        reject("file_parent_conflict", [("package/package.json",pkg,"file"),("package/parent",b"x","file"),("package/parent/child",b"x","file")])
        reject("child_before_parent_conflict", [("package/package.json",pkg,"file"),("package/parent/child",b"x","file"),("package/parent",b"x","file")])
        reject("package_root_file", [("package",b"x","file"),("package/package.json",pkg,"file")])
        reject("wrong_version", [("package/package.json",pkg,"file")], expected_version="9.9.9")
        reject("wrong_name", [("package/package.json",pkg,"file")], expected_name="other")
        reject("bad_integrity", [("package/package.json",pkg,"file")], expected_sri="sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==")
        reject("bad_shasum", [("package/package.json",pkg,"file")], expected_shasum="0" * 40)
        def reject_manifest(name: str, manifest: bytes):
            p = os.path.join(tmp, name + ".tgz")
            data = build(p, [("package/package.json", manifest, "file")])
            supplied = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()
            try: audit(p, supplied, "hyperframes", "0.9.106")
            except Reject as exc: cases[name] = str(exc)
            else: raise AssertionError(f"{name}: malformed package.json unexpectedly accepted")
        def reject_raw_archive(name: str, raw_archive: bytes):
            p = os.path.join(tmp, name + ".tgz")
            with open(p, "wb") as stream:
                stream.write(raw_archive)
            supplied = "sha512-" + base64.b64encode(hashlib.sha512(raw_archive).digest()).decode()
            try: audit(p, supplied, "hyperframes", "0.9.106")
            except Reject as exc: cases[name] = str(exc)
            else: raise AssertionError(f"{name}: malformed tar archive unexpectedly accepted")
        malformed_scripts = b'{"name":"hyperframes","version":"0.9.106","scripts":[]}'
        reject_manifest("scripts_wrong_type_empty_array", malformed_scripts)
        malformed_lifecycle = b'{"name":"hyperframes","version":"0.9.106","scripts":{"install":[]}}'
        reject_manifest("lifecycle_script_wrong_type", malformed_lifecycle)
        malformed_dependencies = b'{"name":"hyperframes","version":"0.9.106","dependencies":{"left-pad":1}}'
        reject_manifest("dependency_version_wrong_type", malformed_dependencies)
        malformed_optional = b'{"name":"hyperframes","version":"0.9.106","optionalDependencies":[]}'
        reject_manifest("optional_dependencies_wrong_type", malformed_optional)
        null_dependencies = b'{"name":"hyperframes","version":"0.9.106","dependencies":null}'
        reject_manifest("dependencies_null", null_dependencies)
        null_optional = b'{"name":"hyperframes","version":"0.9.106","optionalDependencies":null}'
        reject_manifest("optional_dependencies_null", null_optional)
        empty_dependency_range = b'{"name":"hyperframes","version":"0.9.106","dependencies":{"left-pad":""}}'
        reject_manifest("dependency_version_empty", empty_dependency_range)
        duplicate_keys = b'{"name":"hyperframes","version":"0.9.106","scripts":{},"scripts":{"install":"node hidden.js"}}'
        reject_manifest("duplicate_package_json_key", duplicate_keys)
        bomb_path = os.path.join(tmp, "gzip-bomb.tgz")
        bomb = build(bomb_path, [("package/large.bin", b"A" * (2 * 1024 * 1024), "file"), ("package/package.json", pkg, "file")])
        try: _decompress_tar(bomb, limit=1024 * 1024)
        except Reject as exc: cases["gzip_expansion_limit"] = str(exc)
        else: raise AssertionError("gzip_expansion_limit: oversized decompressed stream accepted")
        oversized_count = os.path.join(tmp, "too-many.tgz")
        many = [("package/package.json", pkg, "file")] + [(f"package/f{i}", b"x", "file") for i in range(MAX_MEMBERS)]
        build(oversized_count, many)
        with open(oversized_count, "rb") as stream:
            data = stream.read()
        many_sri = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()
        try: audit(oversized_count, many_sri, "hyperframes", "0.9.106")
        except Reject as exc:
            if "member-count limit" not in str(exc): raise AssertionError(f"too_many_members: wrong rejection: {exc}")
            cases["too_many_members"] = str(exc)
        else: raise AssertionError("too_many_members: oversized tar unexpectedly accepted")
        payload_path = os.path.join(tmp, "truncated-member.tgz")
        complete = build(payload_path, [("package/package.json", pkg, "file"),
                                        ("package/late.bin", b"Z" * 5000, "file")])
        complete_tar = gzip.decompress(complete)
        with tarfile.open(fileobj=io.BytesIO(complete_tar), mode="r|") as check_tar:
            late_member = None
            for checked_member in check_tar:
                if checked_member.name == "package/late.bin":
                    late_member = checked_member
            end_offset = check_tar.offset
        truncated_payload = complete_tar[:late_member.offset_data + late_member.size - 100]
        reject_raw_archive("truncated_member_payload", gzip.compress(truncated_payload))
        reject_raw_archive("missing_tar_end_marker", gzip.compress(complete_tar[:end_offset]))
        reject_raw_archive("single_tar_end_marker", gzip.compress(complete_tar[:end_offset + 512]))
        reject_raw_archive("misaligned_zero_padding", gzip.compress(complete_tar + b"\0"))
        reject_raw_archive("nonzero_after_tar_end_marker", gzip.compress(complete_tar + b"junk"))
        return {"result":"PASS","valid_fixture":"PASS","rejected_cases":cases,
                "case_count":len(cases),"scope":"synthetic-tarballs-only; no package installation or filesystem extraction"}

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tarball", nargs="?")
    parser.add_argument("--integrity")
    parser.add_argument("--shasum")
    parser.add_argument("--name", default="hyperframes")
    parser.add_argument("--version", default="0.9.106")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    try:
        result = self_test() if args.self_test else audit(args.tarball, args.integrity, args.name, args.version, args.shasum) if args.tarball and args.integrity else parser.error("tarball and --integrity are required")
    except Reject as exc:
        print(json.dumps({"result":"FAIL","error":str(exc)}, indent=2), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
