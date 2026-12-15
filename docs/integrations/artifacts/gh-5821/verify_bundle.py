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

def safe_member(info):
    name = info.filename
    if not name or name.startswith(("/", "\\")) or "\\" in name:
        raise Reject(f"unsafe archive path: {name!r}")
    if PurePosixPath(name).is_absolute() or any(p in ("", ".", "..") for p in name.split("/")):
        raise Reject(f"unsafe archive path: {name!r}")
    if stat.S_ISLNK((info.external_attr >> 16) & 0xffff):
        raise Reject(f"symlink member forbidden: {name!r}")

def css_reference_errors(value):
    errors = []
    if "\\" in value:
        errors.append("CSS escapes are forbidden")
    if re.search(r"(?i)@import\b", value):
        errors.append("CSS imports are forbidden")
    starts = len(re.findall(r"(?i)url\s*\(", value))
    matches = list(re.finditer(r"(?is)url\s*\(([^)]*?)\)", value))
    if starts != len(matches):
        errors.append("malformed CSS URL")
    for match in matches:
        target = match.group(1).strip().strip("'\"").strip()
        if not target.startswith("#"):
            errors.append("non-fragment CSS URL")
    return errors

class HTMLAudit(HTMLParser):
    URL_ATTRIBUTES = {"src", "href", "poster", "action", "formaction", "srcset", "xlink:href"}
    REMOTE_URL = re.compile(r"(?i)^(?:[a-z][a-z0-9+.-]*:|//)")
    ACTIVE_TAGS = {"svg", "iframe", "object", "embed", "applet", "portal", "frame", "frameset"}
    VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
    def __init__(self):
        super().__init__(); self.errors=[]; self.refs=set(); self.stack=[]; self.css_depth=0
    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        keys = [key.lower() for key, _ in attrs]
        if len(keys) != len(set(keys)):
            self.errors.append(f"{tag}=duplicate HTML attribute")
        attr_map = {key.lower(): value for key, value in attrs}
        if tag in self.ACTIVE_TAGS:
            self.errors.append(f"{tag}=active embedded content")
        if tag == "base":
            self.errors.append("base=base URL override forbidden")
        if "srcdoc" in attr_map:
            self.errors.append(f"{tag}[srcdoc]=embedded HTML")
        if tag == "object" and attr_map.get("data"):
            self.errors.append("object[data]=embedded content")
        if tag == "meta" and attr_map.get("http-equiv", "").strip().lower() == "refresh":
            self.errors.append("meta[http-equiv]=refresh navigation")
        if tag == "link" and "import" in attr_map.get("rel", "").lower().split():
            self.errors.append("link[rel]=HTML import")
        if tag == "style": self.css_depth += 1
        if tag not in self.VOID_TAGS: self.stack.append(tag)
        for key, value in attrs:
            key = key.lower()
            if re.match(r"(?i)^on[a-z]", key):
                self.errors.append(f"{tag}[{key}]=active event handler")
            if not value: continue
            if key in self.URL_ATTRIBUTES:
                candidates = value.split(",") if key == "srcset" else [value]
                for candidate in candidates:
                    url = candidate.strip().split()[0] if candidate.strip() else ""
                    if self.REMOTE_URL.match(url) or not (url.startswith("#") or re.fullmatch(r"scene-0[1-3]\.svg", url)):
                        self.errors.append(f"{tag}[{key}]=unsafe local or external URL")
            if key == "style":
                for error in css_reference_errors(value):
                    self.errors.append(f"{tag}[style]={error}")
            if key == "src" and re.fullmatch(r"scene-0[1-3]\.svg", value): self.refs.add(value)
    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID_TAGS and self.stack and self.stack[-1] == tag:
            self.stack.pop()
        if tag == "style": self.css_depth = max(0, self.css_depth - 1)
    def handle_endtag(self, tag):
        tag = tag.lower()
        if not self.stack or self.stack[-1] != tag:
            self.errors.append(f"{tag}=malformed HTML nesting")
            return
        self.stack.pop()
        if tag == "style": self.css_depth = max(0, self.css_depth - 1)
    def handle_data(self, data):
        if self.css_depth:
            for error in css_reference_errors(data):
                self.errors.append(f"style={error}")
    def close(self):
        super().close()
        if self.stack: self.errors.append("HTML=unclosed element")

def verify(path, require_ffprobe=False):
    preflight_archive(path)
    try: z = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile, EOFError) as e: raise Reject(f"invalid ZIP: {e}") from e
    with z:
        infos=z.infolist(); listed=[i.filename for i in infos]
        if len(listed)!=len(set(listed)): raise Reject("duplicate ZIP member names")
        for i in infos: safe_member(i)
        if sum(i.file_size for i in infos)>16*1024*1024 or any(i.file_size>8*1024*1024 for i in infos): raise Reject("archive/member size limit exceeded")
        names=set(listed)
        if names!=FILES: raise Reject(f"file set mismatch; missing={sorted(FILES-names)}, extra={sorted(names-FILES)}")
        # Read validated members into memory; intentionally do not extract.
        try:
            data={n:z.read(n) for n in names}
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
            if tag_name in {"script","foreignobject"}: raise Reject(f"active SVG element: {n}:{tag_name}")
            for key,value in el.attrib.items():
                if re.match(r"(?i)^on[a-z]",key): raise Reject(f"SVG event handler: {n}:{key}")
                if key.endswith("}base"): raise Reject(f"SVG xml:base is forbidden: {n}")
                if key=="href" or key.endswith("}href"):
                    if value.strip() and not value.strip().startswith("#"): raise Reject(f"non-fragment SVG href: {n}")
                # SVG presentation attributes (fill, filter, clip-path, mask, marker-*, etc.)
                # can carry CSS url() references just like style=. Apply the same strict
                # fragment-only CSS policy to every attribute, not only style=.
                errors=css_reference_errors(value)
                if errors: raise Reject(f"unsafe SVG attribute content: {n}:{key}: {errors}")
            if tag_name == "style" and el.text:
                errors=css_reference_errors(el.text)
                if errors: raise Reject(f"unsafe SVG CSS style block: {n}: {errors}")
        if re.search(r"(?i)@import\s|url\(\s*['\"]?(?:[a-z][a-z0-9+.-]*:|//)|fonts\.googleapis\.com|fonts\.gstatic\.com",svg_text): raise Reject(f"remote SVG style/font: {n}")
    try: html=data["pilot-video.html"].decode("utf-8")
    except UnicodeDecodeError as e: raise Reject(f"HTML is not UTF-8: {e}") from e
    audit=HTMLAudit(); audit.feed(html); audit.close()
    if audit.errors: raise Reject("HTML external/active references: "+"; ".join(audit.errors))
    if audit.refs!={"scene-01.svg"} or "scene-0${n}.svg" not in html: raise Reject("HTML scene references mismatch")
    script_blocks=re.findall(r"(?is)<script\b[^>]*>(.*?)</script\s*>",html)
    network_api=re.compile(r"(?i)\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import|export)\b|navigator\s*\.\s*serviceWorker|new\s+(?:Worker|SharedWorker|Image|Audio)\b|window\s*\.\s*open\b|(?:window\s*\.\s*)?location\b|document\s*\.\s*location|(?:https?|file|data|javascript|blob|ftp)\s*:")
    if any(network_api.search(block) for block in script_blocks): raise Reject("HTML inline script contains network/worker API")
    # Regex denylisting cannot establish that arbitrary JavaScript is inert. Accept only
    # the exact reviewed local scene selector; all other inline script bytes fail closed.
    if len(script_blocks) != 1 or hashlib.sha256(script_blocks[0].strip().encode("utf-8")).hexdigest() != SAFE_PLAYER_SCRIPT_SHA256:
        raise Reject("HTML inline script is not the pinned local scene selector")
    if re.search(r"""(?i)@import\s|url\(\s*['"]?(?:[a-z][a-z0-9+.-]*:|//)|fonts\.googleapis\.com|fonts\.gstatic\.com|<script\b[^>]*\bsrc\s*=""",html): raise Reject("HTML remote CSS/font/script reference")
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
        base=d+"/fixture.zip"
        blobs={n:b"fixture" for n in FILES-{"SHA256SUMS"}}
        blobs["architecture.svg"]=b'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"/>'
        for n in SCENES: blobs[n]=b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><defs><linearGradient id="local"/></defs><rect style="fill:url(#local)"/></svg>'
        blobs["pilot-video.html"]=b'<div style="background:url(#local)"></div><img src="scene-01.svg"/><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'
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
        with patch("shutil.which", return_value=None): assert verify(base)["result"]=="PASS"
        def mutated(name,extra=None,change=None,refresh=False):
            items=dict(full_blobs)
            if change: change(items)
            if refresh:
                body={k:v for k,v in items.items() if k!="SHA256SUMS"}
                items["SHA256SUMS"]="".join(f"{hashlib.sha256(v).hexdigest()}  {k}\n" for k,v in sorted(body.items())).encode()
            path=d+"/"+name+".zip"
            with zipfile.ZipFile(path,"w") as out:
                for n,v in items.items(): out.writestr(n,v)
                if extra: extra(out)
            return path
        # Archive-level SVG encoding regressions; refresh SHA256SUMS to reach parser.
        # Keep these cases in the same machine-readable ledger as legacy fixtures.
        results={}
        svg_sample='<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><text>é</text></svg>'
        svg_utf8=svg_sample.encode("utf-8")
        svg_good={
            "svg_utf8":svg_utf8,
            "svg_utf8_bom":b"\xef\xbb\xbf"+svg_utf8,
            "svg_utf8_decl":b'<?xml version="1.0" encoding="UTF-8"?>'+svg_utf8,
            "svg_utf8_bom_decl":b'\xef\xbb\xbf<?xml version="1.0" encoding="utf-8"?>'+svg_utf8,
        }
        for name,body in svg_good.items():
            path=mutated(name,change=lambda x,body=body:x.update({"scene-02.svg":body}),refresh=True)
            with patch("shutil.which", return_value=None):
                outcome=verify(path)
            if outcome.get("result")!="PASS":
                raise AssertionError(f"{name}: expected PASS, got {outcome!r}")
            results[name]="ACCEPTED_AS_EXPECTED"
        svg_bad=[
            ("svg_double_bom",b"\xef\xbb\xbf\xef\xbb\xbf"+svg_utf8,"SVG contains repeated UTF-8 BOM"),
            ("svg_double_bom_utf8_decl",b"\xef\xbb\xbf\xef\xbb\xbf<?xml version=\"1.0\" encoding=\"UTF-8\"?>"+svg_utf8,"SVG contains repeated UTF-8 BOM"),
            ("svg_double_bom_latin1_decl",b"\xef\xbb\xbf\xef\xbb\xbf<?xml version=\"1.0\" encoding=\"ISO-8859-1\"?>"+svg_utf8,"SVG contains repeated UTF-8 BOM"),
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
        unsupported=mutated("unsupported")
        patch_central(unsupported,"README.md",10,"<H",99)
        encrypted=mutated("encrypted")
        patch_central(encrypted,"README.md",8,"<H",1)
        crc=mutated("crc")
        with zipfile.ZipFile(crc) as zf:
            target=next(i for i in zf.infolist() if i.filename=="README.md")
            patch_central(crc,"README.md",16,"<I",(target.CRC ^ 1) & 0xffffffff)
        cases=[
            ("traversal",mutated("traversal",lambda z:z.writestr("../escape",b"x"),change=lambda x:x.pop("verification.json"),refresh=True),"unsafe archive path"),
            ("duplicate",mutated("duplicate",lambda z:z.writestr("README.md",b"x"),change=lambda x:x.pop("verification.json"),refresh=True),"duplicate ZIP member"),
            ("symlink",mutated("symlink",lambda z:(lambda i:(setattr(i,"create_system",3),setattr(i,"external_attr",(stat.S_IFLNK|0o777)<<16),z.writestr(i,b"../outside")))(zipfile.ZipInfo("link")),change=lambda x:x.pop("verification.json"),refresh=True),"symlink member"),
            ("hash",mutated("hash",change=lambda x:x.update({"README.md":b"tampered"})),"SHA-256 mismatch"),
            ("remote",mutated("remote",change=lambda x:x.update({"pilot-video.html":b'<img src="https://example.invalid/x"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"HTML external/active"),
            ("inline_network",mutated("inline_network",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>fetch("https://example.invalid")</script><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"inline script contains network"),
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
            ("malformed_html",mutated("malformed_html",change=lambda x:x.update({"pilot-video.html":b'<div><span></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"malformed HTML nesting"),
            ("srcset",mutated("srcset",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg" srcset="scene-01.svg 1x, //example.invalid/x 2x"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"HTML external/active"),
            ("html_relative_traversal",mutated("html_relative_traversal",change=lambda x:x.update({"pilot-video.html":b'<img src="../outside.svg"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"unsafe local or external URL"),
            ("html_backslash_path",mutated("html_backslash_path",change=lambda x:x.update({"pilot-video.html":b'<img src="..\\\\outside.svg"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"unsafe local or external URL"),
            ("html_base_override",mutated("html_base_override",change=lambda x:x.update({"pilot-video.html":b'<base href="../../outside/"><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"base URL override"),
            ("html_css_relative_url",mutated("html_css_relative_url",change=lambda x:x.update({"pilot-video.html":b'<div style="background:url(../outside.png)"></div><img src="scene-01.svg"><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_xml_stylesheet",mutated("svg_xml_stylesheet",change=lambda x:x.update({"scene-02.svg":b'<?xml-stylesheet type="text/css" href="file:///etc/passwd"?>\\n<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'}),refresh=True),"stylesheet processing instruction"),
            ("svg_relative_href",mutated("svg_relative_href",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><image href="../outside.png"/></svg>'}),refresh=True),"non-fragment SVG href"),
            ("svg_css_relative_url",mutated("svg_css_relative_url",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><style>.x{fill:url(../outside.svg)}</style></svg>'}),refresh=True),"non-fragment CSS URL"),
            ("svg_presentation_css_escape",mutated("svg_presentation_css_escape",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect fill="url(\\68ttps://attacker.invalid/x)"/></svg>'}),refresh=True),"CSS escapes are forbidden"),
            ("svg_doctype_entity",mutated("svg_doctype_entity",change=lambda x:x.update({"scene-02.svg":b'<!DOCTYPE svg [<!ENTITY x "x">]><svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'}),refresh=True),"DTD/entity/stylesheet"),
            ("svg_wrong_root_name",mutated("svg_wrong_root_name",change=lambda x:x.update({"scene-02.svg":b'<notsvg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'}),refresh=True),"invalid SVG namespace/root/dimensions"),
            ("svg_xml_base",mutated("svg_xml_base",change=lambda x:x.update({"scene-02.svg":b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xml="http://www.w3.org/XML/1998/namespace" width="960" height="540"><image xml:base="file:///etc/" href="#local"/></svg>'}),refresh=True),"xml:base is forbidden"),
            ("inline_module_import",mutated("inline_module_import",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>import "https://example.invalid/x";</script><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network/worker API"),
            ("inline_new_image",mutated("inline_new_image",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>const image = new Image(); image.src = "https://example.invalid/x";</script><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network/worker API"),
            ("inline_location_navigation",mutated("inline_location_navigation",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>window.location.href = "https://example.invalid";</script><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"network/worker API"),
            ("inline_obfuscated_websocket",mutated("inline_obfuscated_websocket",change=lambda x:x.update({"pilot-video.html":b'<img src="scene-01.svg"><script>new globalThis["Web"+"Socket"]("wss://attacker.invalid/socket")</script><script>const pattern="scene-0${n}.svg";const files=["scene-01.svg","scene-02.svg","scene-03.svg"];const i=Number(n)-1;img.src=Number.isInteger(i)&&i>=0&&i<files.length?files[i]:"scene-01.svg";</script>'}),refresh=True),"pinned local scene selector"),
            ("too_many_entries",mutated("too_many_entries",lambda z:z.writestr("extra.bin",b"x")),"entry-count"),
            ("unsupported_compression",unsupported,"cannot read ZIP member"),
            ("encrypted_member",encrypted,"cannot read ZIP member"),
            ("bad_crc",crc,"cannot read ZIP member")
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
