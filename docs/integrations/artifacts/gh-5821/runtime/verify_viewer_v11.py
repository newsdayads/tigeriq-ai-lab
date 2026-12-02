#!/usr/bin/env python3
"""Verify the published Viewer v1.1 ZIP offline, without extracting or executing it."""
import argparse
import hashlib
import io
import json
import stat
import sys
import zipfile
from pathlib import Path

RELEASE_SHA256 = "33a94d92b6528fdaff2c9abfb28494fd50d97834c7af5c2dacab0ac1682e253f"
RELEASE_SIZE = 13364
RELEASE_FILES = {
    "index.html": "dc548a6d08195839467ca42bb5979aebba129d54b0750bf126f1824b96c0f44f",
    "README.md": "4322599305b5451a2f4a6f125c50debfac736c3114b95eafa2bca8c89e195594",
    "RUNTIME-VERIFY.md": "bdad4951c81da5eab39bfc255f6d2eb067ed1c48c53bc0156e2ede823b5527e4",
}
MAX_MEMBER = 128 * 1024
MAX_TOTAL = 512 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify_bytes(data, expected_size, expected_sha, expected_files):
    if len(data) != expected_size or digest(data) != expected_sha:
        raise ValueError("archive size/SHA-256 mismatch")
    expected_names = set(expected_files) | {"SHA256SUMS"}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) != len(expected_names) or {i.filename for i in entries} != expected_names:
            raise ValueError("unexpected, missing or duplicate member")
        if sum(i.file_size for i in entries) > MAX_TOTAL:
            raise ValueError("archive expanded size exceeds limit")
        for item in entries:
            mode = item.external_attr >> 16
            if (item.is_dir() or item.file_size > MAX_MEMBER or item.flag_bits & 1
                    or item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or (stat.S_IFMT(mode) not in (0, stat.S_IFREG))):
                raise ValueError("unsafe archive member")
        if archive.testzip() is not None:
            raise ValueError("ZIP CRC failure")
        manifest = {}
        for line in archive.read("SHA256SUMS").decode("ascii").splitlines():
            sha, name = line.split("  ", 1)
            if name in manifest:
                raise ValueError("duplicate manifest entry")
            manifest[name] = sha
        if manifest != expected_files:
            raise ValueError("manifest does not match pinned release")
        for name, expected in expected_files.items():
            if digest(archive.read(name)) != expected:
                raise ValueError("member SHA-256 mismatch: " + name)
    return {"status": "PASS", "bytes": len(data), "sha256": digest(data),
            "members": len(expected_names), "manifest_entries": len(expected_files),
            "extracted": False, "executed": False}


def verify_release(path):
    with Path(path).open("rb") as stream:
        data = stream.read(RELEASE_SIZE + 1)
    return verify_bytes(data, RELEASE_SIZE, RELEASE_SHA256, RELEASE_FILES)


def self_test():
    files = {"index.html": b"test", "README.md": b"readme", "RUNTIME-VERIFY.md": b"receipt"}
    hashes = {n: digest(b) for n, b in files.items()}
    manifest = "".join(h + "  " + n + "\n" for n, h in hashes.items()).encode("ascii")

    def build(contents, extra=(), symlink=False):
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as z:
            for n, b in list(contents.items()) + list(extra):
                item = zipfile.ZipInfo(n)
                item.create_system = 3
                item.external_attr = (0o120777 if symlink and n == "index.html" else 0o100644) << 16
                z.writestr(item, b)
        return out.getvalue()

    good = dict(files, SHA256SUMS=manifest)
    data = build(good)
    checks = {"valid": verify_bytes(data, len(data), digest(data), hashes)["status"] == "PASS"}

    def reject(name, candidate, expected_sha=None, expected_size=None):
        try:
            verify_bytes(candidate, len(candidate) if expected_size is None else expected_size,
                         digest(candidate) if expected_sha is None else expected_sha, hashes)
        except (ValueError, zipfile.BadZipFile, UnicodeError):
            checks[name] = True
        else:
            checks[name] = False

    reject("tamper", data[:-1] + bytes([data[-1] ^ 1]), digest(data))
    reject("size", data, digest(data), len(data) + 1)
    reject("malformed_zip", b"not a zip")
    reject("extra_member", build(good, [("extra.txt", b"x")]))
    reject("traversal_member", build(good, [("../outside", b"x")]))
    reject("missing_member", build({k: v for k, v in good.items() if k != "README.md"}))
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        reject("duplicate_member", build(good, [("index.html", b"x")]))
    reject("symlink", build(good, symlink=True))
    reject("wrong_manifest", build(dict(good, SHA256SUMS=b"wrong")))
    reject("duplicate_manifest", build(dict(good, SHA256SUMS=manifest + manifest)))
    reject("modified_member", build(dict(good, **{"index.html": b"changed"})))
    reject("expanded_member_limit", build(dict(good, **{"index.html": b"x" * (MAX_MEMBER + 1)})))
    result = {"status": "PASS" if all(checks.values()) else "FAIL",
              "tests": checks, "passed": sum(checks.values()), "total": len(checks)}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", nargs="?", type=Path)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    try:
        if args.self_test and args.archive is None:
            result = self_test()
        elif args.archive is not None and not args.self_test:
            result = verify_release(args.archive)
        else:
            parser.error("provide an archive path or --self-test")
    except (OSError, ValueError, zipfile.BadZipFile, RuntimeError, UnicodeError) as exc:
        result = {"status": "FAIL", "error": str(exc)}
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0 if result["status"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
