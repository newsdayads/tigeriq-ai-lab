#!/usr/bin/env python3
"""Offline GH-5821 bundle verifier. Standard library only; never extracts ZIP members."""
import argparse, hashlib, json, re, shutil, stat, subprocess, sys, tempfile, zipfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import PurePosixPath

FILES = {"README.md", "architecture.svg", "architecture.png", "incident-5820-evidence.md", "pilot-video.html", "pilot-video.mp4", "scene-01.svg", "scene-02.svg", "scene-03.svg", "video-contact-sheet.png", "verification.json", "SHA256SUMS"}
SCENES = {"scene-01.svg", "scene-02.svg", "scene-03.svg"}

class Reject(ValueError): pass

def safe_member(info):
    name = info.filename
    if not name or name.startswith(("/", "\\")) or "\\" in name:
        raise Reject(f"unsafe archive path: {name!r}")
    if PurePosixPath(name).is_absolute() or any(p in ("", ".", "..") for p in name.split("/")):
        raise Reject(f"unsafe archive path: {name!r}")
    if stat.S_ISLNK((info.external_attr >> 16) & 0xffff):
        raise Reject(f"symlink member forbidden: {name!r}")

class HTMLAudit(HTMLParser):
    def __init__(self): super().__init__(); self.errors=[]; self.refs=set()
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("src", "href", "poster", "action") and value:
                if re.match(r"(?i)^(https?:)?//|^(data|javascript):", value.strip()): self.errors.append(f"{tag}[{key}]={value}")
                if key == "src" and re.fullmatch(r"scene-0[1-3]\.svg", value): self.refs.add(value)

def verify(path, require_ffprobe=False):
    try: z = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as e: raise Reject(f"invalid ZIP: {e}")
    with z:
        infos=z.infolist(); listed=[i.filename for i in infos]
        if len(listed)!=len(set(listed)): raise Reject("duplicate ZIP member names")
        for i in infos: safe_member(i)
        if sum(i.file_size for i in infos)>16*1024*1024 or any(i.file_size>8*1024*1024 for i in infos): raise Reject("archive/member size limit exceeded")
        names=set(listed)
        if names!=FILES: raise Reject(f"file set mismatch; missing={sorted(FILES-names)}, extra={sorted(names-FILES)}")
        # Read validated members into memory; intentionally do not extract.
        data={n:z.read(n) for n in names}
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
        try: root=ET.fromstring(data[n])
        except ET.ParseError as e: raise Reject(f"invalid SVG XML {n}: {e}")
        expected=("1600","900") if n=="architecture.svg" else ("960","540")
        if not root.tag.endswith("svg") or (root.attrib.get("width"),root.attrib.get("height"))!=expected: raise Reject(f"invalid SVG root/dimensions: {n}")
        for el in root.iter():
            for key,value in el.attrib.items():
                if (key=="href" or key.endswith("}href")) and re.match(r"(?i)^(https?:)?//|^(data|javascript):",value.strip()): raise Reject(f"remote SVG href: {n}")
                if key=="style" and re.search(r"(?i)@import\s|url\(\s*['\"]?https?://",value): raise Reject(f"remote SVG style: {n}")
        if re.search(r"(?i)@import\s|url\(\s*['\"]?https?://|fonts\.googleapis\.com|fonts\.gstatic\.com",data[n].decode("utf-8","replace")): raise Reject(f"remote SVG style/font: {n}")
    html=data["pilot-video.html"].decode("utf-8")
    audit=HTMLAudit(); audit.feed(html); audit.close()
    if audit.errors: raise Reject("HTML external/active references: "+"; ".join(audit.errors))
    if audit.refs!={"scene-01.svg"} or "scene-0${n}.svg" not in html: raise Reject("HTML scene references mismatch")
    if re.search(r"(?i)@import\s|url\(\s*['\"]?https?://|fonts\.googleapis\.com|fonts\.gstatic\.com|<script\b[^>]*\bsrc\s*=",html): raise Reject("HTML remote CSS/font/script reference")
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
        for n in SCENES: blobs[n]=b'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'
        blobs["pilot-video.html"]=b'<img src="scene-01.svg"><script>img.src=`scene-0${n}.svg`</script>'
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
        cases=[
            ("traversal",mutated("traversal",lambda z:z.writestr("../escape",b"x")),"unsafe archive path"),
            ("duplicate",mutated("duplicate",lambda z:z.writestr("README.md",b"x")),"duplicate ZIP member"),
            ("symlink",mutated("symlink",lambda z:(lambda i:(setattr(i,"create_system",3),setattr(i,"external_attr",(stat.S_IFLNK|0o777)<<16),z.writestr(i,b"../outside")))(zipfile.ZipInfo("link"))),"symlink member"),
            ("hash",mutated("hash",change=lambda x:x.update({"README.md":b"tampered"})),"SHA-256 mismatch"),
            ("remote",mutated("remote",change=lambda x:x.update({"pilot-video.html":b'<img src="https://example.invalid/x"><img src="scene-01.svg"><script>img.src=`scene-0${n}.svg`</script>'}),refresh=True),"HTML external/active")
        ]
        results={}
        for name,path,needle in cases:
            try: verify(path)
            except Reject as e:
                if needle not in str(e): raise AssertionError(f"{name}: wrong rejection: {e}")
            else: raise AssertionError(f"{name}: malicious fixture unexpectedly accepted")
            results[name]="REJECTED_AS_EXPECTED"
        return {"result":"PASS","cases":results,"synthetic_fixture":"PASS","scope":"verifier_only_not_adm_zip_or_hyperframes"}

def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument("bundle",nargs="?"); p.add_argument("--require-ffprobe",action="store_true"); p.add_argument("--self-test",action="store_true"); a=p.parse_args()
    try: result=self_test() if a.self_test else verify(a.bundle,a.require_ffprobe) if a.bundle else p.error("bundle path required")
    except Reject as e: print(json.dumps({"result":"FAIL","error":str(e)},indent=2),file=sys.stderr); return 1
    print(json.dumps(result,indent=2)); return 0

if __name__=="__main__": raise SystemExit(main())
