import json,urllib.request,subprocess,threading,datetime
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
BASE="http://127.0.0.1:11436"; MODEL="qwen3:0.6b"
LOCK=threading.Lock()
class H(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def out(self,status,j,nd=False):
        b=(json.dumps(j,ensure_ascii=False)+"\n").encode()
        self.send_response(status);self.send_header("Content-Type","application/x-ndjson" if nd else "application/json");self.send_header("Content-Length",str(len(b)));self.end_headers();self.wfile.write(b)
    def do_GET(self):
        if self.path not in ("/api/tags","/api/version"):return self.out(404,{"error":"not allowed"})
        try:
            with urllib.request.urlopen(BASE+self.path,timeout=5) as r:j=json.load(r)
            if self.path=="/api/tags":j["models"]=[m for m in j.get("models",[]) if m.get("name")==MODEL]
            return self.out(200,j)
        except Exception:return self.out(503,{"error":"MSI worker unavailable"})
    def do_POST(self):
        try:
            n=int(self.headers.get("Content-Length","0"));assert 0<n<=16384
            j=json.loads(self.rfile.read(n));assert j.get("model",j.get("name"))==MODEL
        except Exception:return self.out(400,{"error":"invalid request or model"})
        if self.path=="/api/show":
            try:
                with urllib.request.urlopen(urllib.request.Request(BASE+self.path,data=json.dumps(j).encode(),headers={"Content-Type":"application/json"}),timeout=5) as r:return self.out(200,json.load(r))
            except Exception:return self.out(503,{"error":"MSI model unavailable"})
        if self.path!="/api/chat":return self.out(404,{"error":"not allowed"})
        if j.get("tools"):return self.out(400,{"error":"Micro worker supports short JSON classification only; no tools"})
        try:
            messages=j["messages"]; assert isinstance(messages,list) and 1<=len(messages)<=4
            parts=[]
            for m in messages:
                assert m["role"] in ("system","user") and isinstance(m["content"],str) and not m.get("images")
                parts.append(m["role"]+": "+m["content"])
            prompt="\n".join(parts); assert 0<len(prompt)<=1500
        except Exception:return self.out(400,{"error":"Use short text only; no tools, images, long history, code or financial decisions"})
        if not LOCK.acquire(False):return self.out(503,{"error":"micro worker busy"})
        try:
            cmd='[Console]::InputEncoding=[Text.Encoding]::UTF8; $p=[Console]::In.ReadToEnd(); & "D:\\TigerIQ\\Runtime\\ollama-runtime\\Invoke-MsiMicro.ps1" -Prompt $p'
            r=subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-Command",cmd],input=prompt.encode("utf8"),capture_output=True,timeout=70)
            if r.returncode!=0:return self.out(503,{"error":"MSI worker busy, unavailable, or output failed QA"})
            result=json.loads(r.stdout.decode("utf-8-sig",errors="replace"))
            print("MSI micro PASS",flush=True)
            return self.out(200,{"model":MODEL,"created_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),"message":{"role":"assistant","content":json.dumps(result,ensure_ascii=False)},"done":True,"done_reason":"stop"},bool(j.get("stream",True)))
        except Exception:return self.out(503,{"error":"MSI micro failed"})
        finally:LOCK.release()
ThreadingHTTPServer(("127.0.0.1",11439),H).serve_forever()
