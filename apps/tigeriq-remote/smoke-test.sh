#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /home/tigeriq/tigeriq-remote-canary-5853
export PATH=/home/tigeriq/.nvm/versions/node/v24.20.0/bin:$PATH
export npm_config_offline=true npm_config_ignore_scripts=true
port=18943
if ss -H -ltn "sport = :$port" | grep -q .; then echo PORT_BUSY; exit 1; fi
data=$(mktemp -d "$PWD/smoke-data.XXXXXX")
cp canary-config.json "$data/config.json"
log="$data/startup.log"
setsid node node_modules/meshcentral/meshcentral.js --datapath "$data" >"$log" 2>&1 &
pid=$!
cleanup() {
  kill -TERM -- "-$pid" 2>/dev/null || true
  sleep 1
  kill -KILL -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}
trap cleanup EXIT
ready=0
for i in $(seq 1 45); do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  if test -f "$data/root-cert-public.crt" && curl -fsS --noproxy '*' --max-time 2 --resolve "localhost.localdomain:$port:127.0.0.1" --cacert "$data/root-cert-public.crt" "https://localhost.localdomain:$port/" -o "$data/login.html" 2>/dev/null; then ready=1; break; fi
  sleep 1
done
if test "$ready" != 1; then echo STARTUP_FAILED; tail -n 25 "$log"; exit 1; fi
grep -qi 'TigerIQ Remote' "$data/login.html"
grep -qi 'login' "$data/login.html"
echo HTTPS_LOGIN_PAGE_OK
listeners=$(ss -H -ltn "sport = :$port")
printf '%s\n' "$listeners"
test "$(printf '%s\n' "$listeners" | wc -l)" = 1
printf '%s\n' "$listeners" | grep -q "127.0.0.1:$port"
echo LOOPBACK_ONLY_OK
node - "$data" "$port" <<'NODE'
const fs=require('fs'), WebSocket=require('ws'), assert=require('node:assert/strict');
const [data,port]=process.argv.slice(2);
const ws=new WebSocket('wss://127.0.0.1:'+port+'/control.ashx',{ca:fs.readFileSync(data+'/root-cert-public.crt'),servername:'localhost.localdomain',headers:{Host:'localhost.localdomain:'+port},origin:'https://localhost.localdomain:'+port,handshakeTimeout:5000});
const timer=setTimeout(()=>{console.error('UNAUTH_RESULT_UNKNOWN');ws.terminate();process.exitCode=1},6000);
let done=false, rejected=false;
function finish(ok, msg) {if(done)return;done=true;clearTimeout(timer);console.log(msg);if(!ok)process.exitCode=1;ws.terminate()}
ws.on('unexpected-response',(_,r)=>{r.resume();finish([401,403,404,302].includes(r.statusCode),'UNAUTH_HTTP_'+r.statusCode)});
ws.on('message',data=>{try {const m=JSON.parse(data.toString());if(m.action==='close'&&m.cause==='noauth'&&m.msg==='noauth'){rejected=true;return}}catch{}finish(false,'UNEXPECTED_UNAUTH_MESSAGE')});
ws.on('close',()=>finish(rejected,rejected?'UNAUTH_NOAUTH_CONFIRMED':'UNAUTH_CLOSED_WITHOUT_EXPECTED_REJECTION'));
ws.on('error',e=>finish(false,'UNAUTH_TRANSPORT_ERROR_'+e.code));
NODE
cleanup
trap - EXIT
if ss -H -ltn "sport = :$port" | grep -q .; then echo CLEANUP_FAILED; exit 1; fi
echo CANARY_STOPPED_PORT_FREE
