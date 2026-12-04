'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateCanaryConfig } = require('../canary-config-policy.cjs');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'canary-config.json'), 'utf8'));
const clone = () => structuredClone(config);

test('baseline canary config passes every required security invariant', () => {
  assert.equal(config.settings.agentSignLock, true);
  assert.deepEqual(validateCanaryConfig(config), []);
});

const negativeFixtures = [
  ['Agent server signing lock disabled', c => { c.settings.agentSignLock = false; }],
  ['Agent server signing lock omitted', c => { delete c.settings.agentSignLock; }],
  ['Agent server signing lock is not boolean', c => { c.settings.agentSignLock = 'true'; }],
  ['TLS agent pin bypass', c => { c.settings.ignoreAgentHashCheck = true; }],
  ['MFA disabled globally', c => { c.settings.no2FactorAuth = true; }],
  ['RDP client enabled', c => { c.domains[''].mstsc = true; }],
  ['trusted proxy introduced', c => { c.settings.trustedProxy = '127.0.0.1'; }],
  ['MFA exception introduced', c => { c.domains[''].skip2factor = true; }],
  ['Agent admission widened', c => { c.settings.agentAllowedIP = '0.0.0.0/0'; }],
  ['guest device sharing enabled', c => { c.domains[''].guestDeviceSharing = true; }],
  ['server bind widened', c => { c.settings.portBind = '0.0.0.0'; }]
];

for (const [name, mutate] of negativeFixtures) {
  test('rejects negative fixture: ' + name, () => {
    const candidate = clone();
    mutate(candidate);
    assert.notDeepEqual(validateCanaryConfig(candidate), []);
  });
}

test('rejects a missing domain instead of accepting defaults', () => {
  const candidate = clone();
  delete candidate.domains[''];
  assert.notDeepEqual(validateCanaryConfig(candidate), []);
});

test('rejects an absent settings object', () => {
  assert.notDeepEqual(validateCanaryConfig({ domains: config.domains }), []);
});

const malformedNestedFixtures = [
  ['agentDownloads is not an object', c => { c.settings.agentDownloads = false; }],
  ['plugins is not an object', c => { c.settings.plugins = false; }],
  ['passwordRequirements is not an object', c => { c.domains[''].passwordRequirements = false; }],
  ['deviceMeshRouterLinks is not an object', c => { c.domains[''].deviceMeshRouterLinks = false; }]
];

for (const [name, mutate] of malformedNestedFixtures) {
  test('rejects malformed nested object: ' + name, () => {
    const candidate = clone();
    mutate(candidate);
    assert.notDeepEqual(validateCanaryConfig(candidate), []);
  });
}

const newlyFoundNegativeFixtures = [
  ['nested MFA skip2factor enabled', c => { c.domains[''].passwordRequirements.skip2factor = true; }],
  ['additional domain added', c => { c.domains.untrusted = { newAccounts: true }; }],
  ['Agent invite codes enabled', c => { c.domains[''].agentInviteCodes = true; }],
  ['self update enabled', c => { c.settings.selfUpdate = true; }],
  ['portbind alias introduced', c => { c.settings.portbind = '0.0.0.0'; }],
  ['domain Agent download lock disabled', c => { c.domains[''].lockAgentDownload = false; }],
  ['domain user allowlist widened', c => { c.domains[''].userAllowedIP = '0.0.0.0/0'; }],
  ['certificate changed', c => { c.settings.cert = 'attacker.invalid'; }],
  ['plugins Enabled alias introduced', c => { c.settings.plugins.Enabled = true; }],
  ['unknown top-level field introduced', c => { c.unexpected = true; }],
  ['Agent downloads enabled', c => { c.settings.agentDownloads.enabled = true; }],
  ['automatic Agent update enabled', c => { c.settings.noAgentUpdate = 0; }],
  ['server Agent download lock disabled', c => { c.settings.lockAgentDownload = false; }],
  ['new-Agent admission widened', c => { c.settings.agentAllowedIPNewAgents = '0.0.0.0/0'; }],
  ['MPS listener enabled', c => { c.settings.mpsPort = 4433; }],
  ['relay listener enabled', c => { c.settings.relayPort = 4434; }],
  ['swarm listener enabled', c => { c.settings.swarmPort = 4435; }],
  ['WebRTC enabled', c => { c.settings.webRTC = true; }],
  ['AMT manager enabled', c => { c.settings.amtManager = true; }],
  ['AMT scanner enabled', c => { c.settings.amtScanner = true; }],
  ['Mesh scanner enabled', c => { c.settings.meshScanner = true; }],
  ['plugin enabled', c => { c.settings.plugins.enabled = true; }],
  ['TLS offload enabled', c => { c.settings.tlsOffload = true; }]
];

for (const [name, mutate] of newlyFoundNegativeFixtures) {
  test('rejects newly found fail-open fixture: ' + name, () => {
    const candidate = clone();
    mutate(candidate);
    assert.notDeepEqual(validateCanaryConfig(candidate), []);
  });
}

test('accepts equivalent JSON object with reordered keys', () => {
  const reorder = value => Array.isArray(value) ? value.map(reorder) :
    value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().reverse().map(key => [key, reorder(value[key])])) : value;
  assert.deepEqual(validateCanaryConfig(reorder(config)), []);
});
