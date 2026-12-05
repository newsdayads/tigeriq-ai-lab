#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /home/tigeriq/tigeriq-remote-canary-5853
node_bin=/home/tigeriq/.nvm/versions/node/v24.20.0/bin/node
test -x "$node_bin" || { echo CANARY_NODE_MISSING; exit 1; }
if ! node_version=$("$node_bin" --version); then echo CANARY_NODE_VERSION_CHECK_FAILED; exit 1; fi
test "$node_version" = v24.20.0 || { echo CANARY_NODE_VERSION_MISMATCH; exit 1; }
export PATH="${node_bin%/*}:$PATH"
export npm_config_offline=true npm_config_ignore_scripts=true
# Fail closed unless the exact config policy and its negative fixtures are present and green.
test -f canary-config-policy.cjs || { echo CANARY_POLICY_MISSING; exit 1; }
test -f test/canary-config.test.cjs || { echo CANARY_POLICY_TESTS_MISSING; exit 1; }
"$node_bin" --test test/canary-config.test.cjs
port=18943
if ! listeners=$(ss -H -ltn "sport = :$port"); then echo PORT_CHECK_FAILED; exit 1; fi
if test -n "$listeners"; then echo PORT_BUSY; exit 1; fi
test -f node_modules/meshcentral/meshcentral.js || { echo CANARY_RUNTIME_MISSING; exit 1; }
data=$(mktemp -d "$PWD/smoke-data.XXXXXX")
pid=
cleanup() {
  if test -n "${pid:-}"; then
    kill -TERM -- "-$pid" 2>/dev/null || true
    for i in 1 2 3 4 5; do
      if ! kill -0 -- "-$pid" 2>/dev/null; then break; fi
      sleep 1
    done
    if kill -0 -- "-$pid" 2>/dev/null; then
      kill -KILL -- "-$pid" 2>/dev/null || true
    fi
    wait "$pid" 2>/dev/null || true
    pid=
  fi
  if test -n "${data:-}" && test -d "$data"; then
    case "$data" in
      "$PWD"/smoke-data.*) ;;
      *) echo CANARY_DATA_PATH_UNSAFE; return 1 ;;
    esac
    if ! rm -rf -- "$data"; then echo CANARY_DATA_CLEANUP_FAILED; return 1; fi
    data=
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cp canary-config.json "$data/config.json"
"$node_bin" - "$data/config.json" <<'NODE'
const fs = require('node:fs');
const { validateCanaryConfig } = require('./canary-config-policy.cjs');
const errors = validateCanaryConfig(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
if (errors.length) { console.error('CANARY_CONFIG_REJECTED', errors); process.exit(1); }
console.log('CANARY_CONFIG_POLICY_PASS');
NODE
log="$data/startup.log"
setsid "$node_bin" node_modules/meshcentral/meshcentral.js --datapath "$data" >"$log" 2>&1 &
pid=$!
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
if ! listeners=$(ss -H -ltn "sport = :$port"); then echo PORT_CHECK_FAILED; exit 1; fi
printf '%s\n' "$listeners"
test "$(printf '%s\n' "$listeners" | wc -l)" = 1
printf '%s\n' "$listeners" | grep -q "127.0.0.1:$port"
echo LOOPBACK_ONLY_OK
"$node_bin" - "$data" "$port" <<'NODE'
const fs=require('fs'), WebSocket=require('ws'), assert=require('node:assert/strict');
const [data,port]=process.argv.slice(2);
const ws=new WebSocket('wss://127.0.0.1:'+port+'/control.ashx',{ca:fs.readFileSync(data+'/root-cert-public.crt'),servername:'localhost.localdomain',headers:{Host:'localhost.localdomain:'+port},origin:'https://localhost.localdomain:'+port,handshakeTimeout:5000});
let done=false;
const timer=setTimeout(()=>finish(false,'UNAUTH_RESULT_UNKNOWN'),6000);
function finish(ok, msg) {if(done)return;done=true;clearTimeout(timer);console.log(msg);if(!ok)process.exitCode=1;ws.terminate()}
ws.on('unexpected-response',(_,r)=>{r.resume();finish(false,'UNEXPECTED_HTTP_'+r.statusCode)});
ws.on('message',data=>{try {const m=JSON.parse(data.toString());if(m.action==='close'&&m.cause==='noauth'&&m.msg==='noauth'){finish(true,'UNAUTH_NOAUTH_CONFIRMED_CLIENT_TERMINATED');return}}catch{}finish(false,'UNEXPECTED_UNAUTH_MESSAGE')});
ws.on('close',()=>finish(false,'UNAUTH_CLOSED_WITHOUT_EXPECTED_REJECTION'));
ws.on('error',e=>finish(false,'UNAUTH_TRANSPORT_ERROR_'+e.code));
NODE
cleanup
trap - EXIT
trap - INT TERM
if ! listeners=$(ss -H -ltn "sport = :$port"); then echo CLEANUP_PORT_CHECK_FAILED; exit 1; fi
if test -n "$listeners"; then echo CLEANUP_FAILED; exit 1; fi
echo CANARY_STOPPED_PORT_FREE
