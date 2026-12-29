import sys,json,urllib.request,urllib.error,subprocess,time,datetime,threading,http.client,socket,select
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import local_ai_client as local
BASE="http://127.0.0.1:11435"
MODELS={"tigeriq-agent-8b:16k","tigeriq-agent-4b:16k","gemma3:4b"}
READ={"/api/tags","/api/version","/v1/models","/api/show"}
INFER={"/api/chat","/api/generate","/v1/chat/completions"}
def request(path,data=None,timeout=180):
    return local._OPENER.open(urllib.request.Request(BASE+path,data=data,headers={"Content-Type":"application/json"}),timeout=timeout)
def shorts_busy():
    try:
        p=subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-Command","(Get-ScheduledTask -TaskName 'TSMedia-ShortsHourly-Pilot').State"],capture_output=True,text=True,timeout=8)
        return p.returncode!=0 or p.stdout.strip()=="Running" or datetime.datetime.now().minute>=54
    except Exception:return True
class H(BaseHTTPRequestHandler):
    protocol_version="HTTP/1.0"
    def log_message(self,*a):pass
    def out(self,status,obj):
        raw=json.dumps(obj).encode();self.send_response(status);self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw)
    def do_GET(self):self.handle_req()
    def do_POST(self):self.handle_req()
    def handle_req(self):
        path=self.path.split("?",1)[0]
        if self.path!=path or path not in READ|INFER:
            return self.out(404,{"error":"route not allowed"})
        body=None;model=None
        if self.command=="POST":
            try:
                length=int(self.headers.get("Content-Length","0"));assert 0<length<=20*1024*1024
                body=json.loads(self.rfile.read(length));assert isinstance(body,dict)
                model=body.get("model") or body.get("name")
                if model not in MODELS:return self.out(400,{"error":"model not allowed on GPU router"})
            except Exception:return self.out(400,{"error":"invalid JSON or size"})
        elif path in INFER or path=="/api/show":return self.out(405,{"error":"POST required"})
        if path in READ:
            try:
                with request(path,json.dumps(body).encode() if body is not None else None,10) as resp:
                    j=json.load(resp)
                if path=="/api/tags":j["models"]=[m for m in j.get("models",[]) if m.get("name") in MODELS]
                if path=="/v1/models":j["data"]=[m for m in j.get("data",[]) if m.get("id") in MODELS]
                return self.out(200,j)
            except Exception:return self.out(503,{"error":"local model catalog unavailable"})
        if shorts_busy():return self.out(503,{"error":"GPU reserved for scheduled Shorts; try local CPU provider"})
        sent=False;start=time.monotonic()
        try:
            with local.gpu_slot(60):
                if shorts_busy():return self.out(503,{"error":"GPU reserved for scheduled Shorts"})
                if local.request(local.GPU,"/api/ps",timeout=5).get("models"):return self.out(503,{"error":"GPU model busy"})
                if path.startswith("/api/"):
                    body["keep_alive"]=0
                    opts=body.setdefault("options",{})
                    opts["num_ctx"]=min(int(opts.get("num_ctx",16384 if 'agent-' in model else 8192)),16384 if 'agent-' in model else 8192)
                    opts["num_predict"]=min(max(int(opts.get("num_predict",1536)),1),1536)
                else:
                    body["max_tokens"]=min(max(int(body.get("max_tokens") or 1536),1),1536)
                if path.startswith("/api/") and "agent-" in model:
                    body.setdefault("think",False)
                if path.startswith("/v1/"):
                    if "agent-" in model: body.setdefault("reasoning_effort","none")
                    if body.get("max_completion_tokens"): body["max_completion_tokens"]=min(int(body["max_completion_tokens"]),1536)
                print(json.dumps({"model":model,"path":path,"status":"start","message_chars":sum(len(str(x.get("content",""))) for x in body.get("messages",[])),"tools":len(body.get("tools") or [])}),flush=True)
                conn=http.client.HTTPConnection("127.0.0.1",11435,timeout=210)
                stop=threading.Event()
                try:
                    conn.connect()
                    upstream=conn.sock
                    def monitor():
                        deadline=time.monotonic()+210
                        while not stop.wait(.25):
                            try:
                                disconnected=bool(select.select([self.connection],[],[],0)[0]) and self.connection.recv(1,socket.MSG_PEEK)==b""
                                if disconnected or time.monotonic()>deadline:
                                    upstream.shutdown(socket.SHUT_RDWR);return
                            except OSError:return
                    threading.Thread(target=monitor,daemon=True).start()
                    conn.request("POST",path,json.dumps(body).encode(),{"Content-Type":"application/json"})
                    resp=conn.getresponse()
                    self.send_response(resp.status)
                    self.send_header("Content-Type",resp.headers.get("Content-Type","application/json"))
                    self.end_headers();sent=True
                    for line in resp:
                        self.wfile.write(line);self.wfile.flush()
                    print(json.dumps({"model":model,"path":path,"status":"ok","seconds":round(time.monotonic()-start,2)}),flush=True)
                finally:
                    stop.set()
                    conn.close()
                    try:local.request(local.GPU,"/api/generate",{"model":model,"keep_alive":0},timeout=15)
                    except Exception:pass
        except Exception as e:
            print(json.dumps({"model":model,"path":path,"status":type(e).__name__}),flush=True)
            if not sent:
                try:self.out(503,{"error":"local GPU busy or unavailable"})
                except Exception:pass
ThreadingHTTPServer(("127.0.0.1",11438),H).serve_forever()
