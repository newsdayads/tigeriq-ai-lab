'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const spec = fs.readFileSync(path.join(__dirname, '..', 'AGENT-TRUST-ENROLLMENT-SPEC.md'), 'utf8');
const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));

test('records the exact pinned MeshCentral and Node runtime baseline', () => {
  assert.match(spec, /MeshCentral[\s\S]{0,80}1\.3\.2/);
  assert.match(spec, /Node[\s\S]{0,120}>=22\.21\.1/);
  assert.match(spec, /v24\.20\.0/);
  assert.match(spec, /selfUpdate:false/);
});

test('pins the Windows x64 upstream agent by exact size and SHA-384', () => {
  assert.match(spec, /3,444,736/);
  assert.match(spec, /319d3ad514173be85838bf7ba5995e11671d8f8e6df8e51b74c8304c3caf70e754e69db74b1baec1a6430ece213ab293/);
});

test('distinguishes artifact integrity, Authenticode, server pin and agent identity', () => {
  assert.match(spec, /Manifest size\/SHA-384 verifies/);
  assert.match(spec, /Authenticode publisher\/signature verification/);
  assert.match(spec, /server certificate pin/);
  assert.match(spec, /agent identity certificate/);
});

test('fails closed on unsigned agents and forbids trust-store or AV bypasses', () => {
  assert.match(spec, /TigerIQ decision: fail closed/);
  assert.match(spec, /self-generating or self-signing/);
  assert.match(spec, /AV\/Defender exclusions/);
  assert.match(spec, /agentDownloads\.enabled:false/);
});

test('distinguishes Android APK signers from Windows Authenticode signing', () => {
  assert.match(spec, /Android APK\/JKS signing/);
  assert.match(spec, /not Windows PE Authenticode signers/);
  assert.match(spec, /no `signtool` workflow/);
});

test('records first-account administrator and MFA recovery hazards', () => {
  assert.match(spec, /first user account created becomes server administrator/);
  assert.match(spec, /password recovery disables 2FA/);
  assert.match(spec, /force2factor:true/);
});

test('separates PC01 and Phone Farm permissions and protects issue 5833 scope', () => {
  assert.match(spec, /PC01 full remote control/);
  assert.match(spec, /Phone Farm \/ ControlPhone/);
  assert.match(spec, /#5833/);
  assert.match(spec, /must not modify its code, lease, branch, PR or device scope/);
});

test('does not claim Safari, runtime, signer, writer or public-release acceptance', () => {
  assert.match(spec, /No claim is made here that iPhone Safari/);
  assert.match(spec, /AGENT_ENROLLMENT=BLOCKED/);
  assert.match(spec, /PC01_WRITER=NOT_VERIFIED/);
  assert.match(spec, /NATIVE_CANARY=NOT_RUN/);
  assert.match(spec, /PUBLIC_RELEASE=NOT_AUTHORIZED/);
  assert.match(spec, /DONE=false/);
});

test('contains no embedded private-key material', () => {
  assert.doesNotMatch(spec, /-----BEGIN (?:RSA )?PRIVATE KEY-----/);
});


test('records the urgent 1.3.1 security floor and 1.3.2 security hardening without claiming risk elimination', () => {
  assert.match(spec, /1\.3\.1 release notes explicitly label that release an urgent security update/);
  assert.match(spec, /MeshCentral 1\.3\.2 was published on 2026-11-25/);
  assert.match(spec, /hardening for 2FA, SAML\/OIDC, device rights/);
  assert.match(spec, /does not prove that every deployment-specific risk is eliminated/);
});

test('keeps the CVE-2026-87776 compression fix pinned at 1.8.2 in the actual lockfile', () => {
  assert.match(spec, /CVE-2026-87776/);
  assert.equal(lock.packages['node_modules/compression'].version, '1.8.2');
});

test('records the Windows installer firewall side effects and prohibits inheriting them', () => {
  assert.match(spec, /automatically configures Windows Defender Firewall/);
  assert.match(spec, /must not use that installer or inherit its firewall behavior/);
});

test('keeps Safari and reverse-proxy behavior explicitly unaccepted pending real-client tests', () => {
  assert.match(spec, /do not infer support from a generic browser UI or claim Safari PASS/);
});
