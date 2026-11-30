'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateCanaryConfig } = require('../canary-config-policy.cjs');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'canary-config.json'), 'utf8'));
const clone = () => structuredClone(config);

test('baseline canary config passes every required security invariant', () => {
  assert.deepEqual(validateCanaryConfig(config), []);
});

const negativeFixtures = [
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
