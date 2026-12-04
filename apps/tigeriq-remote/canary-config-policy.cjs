'use strict';

const { isDeepStrictEqual } = require('node:util');

// Independent immutable contract for the isolated loopback canary.
// Do not derive expected values from the candidate config itself.
const EXPECTED = {
  settings: {
    cert: 'localhost.localdomain',
    WANonly: true,
    port: 18943,
    portBind: '127.0.0.1',
    redirPort: 0,
    mpsPort: 0,
    relayPort: 0,
    swarmPort: 0,
    exactPorts: true,
    webRTC: false,
    selfUpdate: false,
    agentDownloads: { enabled: false },
    noAgentUpdate: 1,
    agentSignLock: true,
    lockAgentDownload: true,
    agentAllowedIP: '127.0.0.1',
    agentAllowedIPNewAgents: '127.0.0.1',
    amtManager: false,
    ignoreAgentHashCheck: false,
    no2FactorAuth: false,
    tlsOffload: false,
    amtScanner: false,
    meshScanner: false,
    plugins: { enabled: false }
  },
  domains: {
    '': {
      title: 'TigerIQ Remote - Local Test',
      newAccounts: false,
      guestDeviceSharing: false,
      agentInviteCodes: false,
      lockAgentDownload: true,
      userAllowedIP: '127.0.0.1',
      passwordRequirements: { force2factor: true, loginTokens: false },
      mstsc: false,
      ssh: false,
      deviceMeshRouterLinks: { rdp: false, ssh: false, scp: false }
    }
  }
};

function validateCanaryConfig(config) {
  if (!isDeepStrictEqual(config, EXPECTED)) {
    return ['configuration must exactly match the approved loopback canary contract'];
  }
  return [];
}

module.exports = { validateCanaryConfig };
