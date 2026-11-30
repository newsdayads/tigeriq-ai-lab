'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const source = fs.readFileSync(path.join(__dirname, '..', 'smoke-test.sh'), 'utf8');

function runEarlyFailure({ failCopy = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tigeriq-smoke-cleanup-'));
  const work = path.join(root, 'work');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(path.join(work, 'test'), { recursive: true });
  fs.mkdirSync(path.join(work, 'node_modules', 'meshcentral'), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(work, 'canary-config.json'), '{}');
  fs.writeFileSync(path.join(work, 'canary-config-policy.cjs'), '');
  fs.writeFileSync(path.join(work, 'test', 'canary-config.test.cjs'), '');
  fs.writeFileSync(path.join(work, 'node_modules', 'meshcentral', 'meshcentral.js'), '');

  const fakeNode = path.join(bin, 'node');
  fs.writeFileSync(fakeNode, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo v24.20.0; exit 0; fi\nif [ "$1" = "--test" ]; then exit 0; fi\nexit 1\n');
  fs.chmodSync(fakeNode, 0o755);
  const fakeSs = path.join(bin, 'ss');
  fs.writeFileSync(fakeSs, '#!/bin/sh\nexit 0\n');
  fs.chmodSync(fakeSs, 0o755);
  if (failCopy) {
    const fakeCp = path.join(bin, 'cp');
    fs.writeFileSync(fakeCp, '#!/bin/sh\nexit 1\n');
    fs.chmodSync(fakeCp, 0o755);
  }

  const script = source
    .replace('cd /home/tigeriq/tigeriq-remote-canary-5853', 'cd ' + work)
    .replace('node_bin=/home/tigeriq/.nvm/versions/node/v24.20.0/bin/node', 'node_bin=' + fakeNode);
  const scriptPath = path.join(root, 'smoke-test.sh');
  fs.writeFileSync(scriptPath, script, { mode: 0o700 });
  const result = spawnSync('/bin/bash', [scriptPath], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: bin + ':' + process.env.PATH }
  });
  const leftovers = fs.readdirSync(work).filter(name => name.startsWith('smoke-data.'));
  fs.rmSync(root, { recursive: true, force: true });
  return { result, leftovers };
}

test('installs EXIT cleanup before copying config or validating staged config', () => {
  assert.ok(source.indexOf('trap cleanup EXIT') < source.indexOf('cp canary-config.json'));
  assert.ok(source.indexOf('trap cleanup EXIT') < source.indexOf('CANARY_CONFIG_REJECTED'));
});

test('removes temporary certificates/data when staged config validation fails', () => {
  const { result, leftovers } = runEarlyFailure();
  assert.notEqual(result.status, 0, result.stderr);
  assert.deepEqual(leftovers, []);
});

test('removes temporary directory when config copy fails', () => {
  const { result, leftovers } = runEarlyFailure({ failCopy: true });
  assert.notEqual(result.status, 0, result.stderr);
  assert.deepEqual(leftovers, []);
});

function runSuccessfulMockCanary() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tigeriq-smoke-success-'));
  const work = path.join(root, 'work');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(path.join(work, 'test'), { recursive: true });
  fs.mkdirSync(path.join(work, 'node_modules', 'meshcentral'), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(work, 'canary-config.json'), '{}');
  fs.writeFileSync(path.join(work, 'canary-config-policy.cjs'), '');
  fs.writeFileSync(path.join(work, 'test', 'canary-config.test.cjs'), '');
  fs.writeFileSync(path.join(work, 'node_modules', 'meshcentral', 'meshcentral.js'), '');

  const fakeNode = path.join(bin, 'node');
  fs.writeFileSync(fakeNode, [
    '#!/bin/sh',
    'if [ "$1" = "--version" ]; then echo v24.20.0; exit 0; fi',
    'if [ "$1" = "--test" ]; then exit 0; fi',
    'if [ "$1" = "-" ] && [ "$2" = */config.json ]; then echo CANARY_CONFIG_POLICY_PASS; exit 0; fi',
    'if [ "$1" = "node_modules/meshcentral/meshcentral.js" ]; then touch "$3/root-cert-public.crt"; exec sleep 60; fi',
    'if [ "$1" = "-" ]; then echo UNAUTH_NOAUTH_CONFIRMED_CLIENT_TERMINATED; exit 0; fi',
    'exit 1'
  ].join('\n') + '\n');
  fs.chmodSync(fakeNode, 0o755);

  const ssState = path.join(root, 'ss-count');
  const fakeSs = path.join(bin, 'ss');
  fs.writeFileSync(fakeSs, [
    '#!/bin/sh',
    'n=0; [ -f "$SS_STATE" ] && n=$(cat "$SS_STATE")',
    'n=$((n + 1)); echo "$n" > "$SS_STATE"',
    'if [ "$n" -eq 2 ]; then echo "LISTEN 0 4096 127.0.0.1:18943 0.0.0.0:*"; fi',
    'exit 0'
  ].join('\n') + '\n');
  fs.chmodSync(fakeSs, 0o755);

  const fakeCurl = path.join(bin, 'curl');
  fs.writeFileSync(fakeCurl, [
    '#!/bin/sh',
    'while [ "$#" -gt 0 ]; do',
    '  if [ "$1" = "-o" ]; then shift; printf "TigerIQ Remote login\\n" > "$1"; fi',
    '  shift',
    'done',
    'exit 0'
  ].join('\n') + '\n');
  fs.chmodSync(fakeCurl, 0o755);

  const script = source
    .replace('cd /home/tigeriq/tigeriq-remote-canary-5853', 'cd ' + work)
    .replace('node_bin=/home/tigeriq/.nvm/versions/node/v24.20.0/bin/node', 'node_bin=' + fakeNode);
  const scriptPath = path.join(root, 'smoke-test.sh');
  fs.writeFileSync(scriptPath, script, { mode: 0o700 });
  const result = spawnSync('/bin/bash', [scriptPath], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: bin + ':' + process.env.PATH, SS_STATE: ssState }
  });
  const leftovers = fs.readdirSync(work).filter(name => name.startsWith('smoke-data.'));
  fs.rmSync(root, { recursive: true, force: true });
  return { result, leftovers };
}

test('stops the mock canary and removes temporary data on successful completion', () => {
  const { result, leftovers } = runSuccessfulMockCanary();
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
  assert.match(result.stdout, /CANARY_STOPPED_PORT_FREE/);
  assert.deepEqual(leftovers, []);
});
