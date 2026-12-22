import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
test('malformed bootstrap fails closed and exits without listener', {timeout:10000},async()=>{
  const p=spawn(process.execPath,[fileURLToPath(new URL('./local-host.mjs',import.meta.url))],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  let out='';p.stdout.on('data',b=>out+=b);p.stderr.resume();
  const exit=once(p,'exit');p.stdin.end('{"pipeName":"invalid"}\n');
  try{await exit;assert.match(out,/FAILED/);assert.doesNotMatch(out,/READY/);}
  finally{if(p.exitCode===null)p.kill();}
});
