'use strict';

function validateCanaryConfig(config) {
  const errors = [];
  const settings = config && config.settings;
  const domain = config && config.domains && config.domains[''];

  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return ['settings must be an object'];
  }
  if (!domain || typeof domain !== 'object' || Array.isArray(domain)) {
    return ['domains[""] must be an object'];
  }

  const expect = (actual, expected, path) => {
    if (actual !== expected) errors.push(path + ' must equal ' + JSON.stringify(expected));
  };
  const expectObject = (value, path) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) errors.push(path + ' must be an object');
  };

  expectObject(settings.agentDownloads, 'settings.agentDownloads');
  expectObject(settings.plugins, 'settings.plugins');
  expectObject(domain.passwordRequirements, 'domains[\"\"].passwordRequirements');
  expectObject(domain.deviceMeshRouterLinks, 'domains[\"\"].deviceMeshRouterLinks');

  // Explicit fail-closed invariants for the isolated loopback canary only.
  expect(settings.WANonly, true, 'settings.WANonly');
  expect(settings.portBind, '127.0.0.1', 'settings.portBind');
  expect(settings.port, 18943, 'settings.port');
  expect(settings.exactPorts, true, 'settings.exactPorts');
  expect(settings.mpsPort, 0, 'settings.mpsPort');
  expect(settings.redirPort, 0, 'settings.redirPort');
  expect(settings.relayPort, 0, 'settings.relayPort');
  expect(settings.swarmPort, 0, 'settings.swarmPort');
  expect(settings.webRTC, false, 'settings.webRTC');
  expect(settings.noAgentUpdate, 1, 'settings.noAgentUpdate');
  expect(settings.lockAgentDownload, true, 'settings.lockAgentDownload');
  expect(settings.agentDownloads && settings.agentDownloads.enabled, false, 'settings.agentDownloads.enabled');
  expect(settings.agentAllowedIP, '127.0.0.1', 'settings.agentAllowedIP');
  expect(settings.agentAllowedIPNewAgents, '127.0.0.1', 'settings.agentAllowedIPNewAgents');
  expect(settings.ignoreAgentHashCheck, false, 'settings.ignoreAgentHashCheck');
  expect(settings.no2FactorAuth, false, 'settings.no2FactorAuth');
  expect(settings.tlsOffload, false, 'settings.tlsOffload');
  expect(settings.amtManager, false, 'settings.amtManager');
  expect(settings.amtScanner, false, 'settings.amtScanner');
  expect(settings.meshScanner, false, 'settings.meshScanner');
  expect(settings.plugins && settings.plugins.enabled, false, 'settings.plugins.enabled');
  expect(domain.newAccounts, false, 'domains[""].newAccounts');
  expect(domain.guestDeviceSharing, false, 'domains[""].guestDeviceSharing');
  expect(domain.mstsc, false, 'domains[""].mstsc');
  expect(domain.ssh, false, 'domains[""].ssh');
  expect(domain.deviceMeshRouterLinks && domain.deviceMeshRouterLinks.rdp, false, 'domains[""].deviceMeshRouterLinks.rdp');
  expect(domain.deviceMeshRouterLinks && domain.deviceMeshRouterLinks.ssh, false, 'domains[""].deviceMeshRouterLinks.ssh');
  expect(domain.deviceMeshRouterLinks && domain.deviceMeshRouterLinks.scp, false, 'domains[""].deviceMeshRouterLinks.scp');
  expect(domain.passwordRequirements && domain.passwordRequirements.force2factor, true, 'domains[""].passwordRequirements.force2factor');
  expect(domain.passwordRequirements && domain.passwordRequirements.loginTokens, false, 'domains[""].passwordRequirements.loginTokens');

  if (Object.prototype.hasOwnProperty.call(settings, 'trustedProxy')) errors.push('settings.trustedProxy must be absent');
  if (Object.prototype.hasOwnProperty.call(domain, 'skip2factor')) errors.push('domains[""].skip2factor must be absent');

  return errors;
}

module.exports = { validateCanaryConfig };
