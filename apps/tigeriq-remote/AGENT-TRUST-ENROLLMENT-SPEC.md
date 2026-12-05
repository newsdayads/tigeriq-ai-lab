# TigerIQ Remote — Agent Trust & Enrollment Specification

**Work Order:** GH-5853  
**Resource scope:** `TIGERIQ_REMOTE_PLATFORM_PC01`  
**Status:** `R01C_SPEC_DRAFT`  
**Decision:** `BLOCKED_NOT_AUTHORIZED_FOR_AGENT_ENROLLMENT`  
**Authority:** Owner-approved Work Order #5853, current `main` source, and upstream MeshCentral 1.3.2 documentation  
**Last audited:** 2026-11-30

> This is a security specification and a gate record, not permission to install an agent, create an account, generate/import a certificate, configure a signer, change host/network security, or publish a public endpoint.

## 1. Pinned implementation baseline

| Item | Current source evidence | Decision |
|---|---|---|
| MeshCentral | `1.3.2`, npm package | Keep pinned; no self-update |
| Core license | Apache-2.0 | Core license identified; transitive dependency license review remains separate |
| Node engine | Upstream package requires `>=22.21.1` | Canary runner pins Node `v24.20.0`, which satisfies the declared range |
| Node self-update | Canary config sets `selfUpdate:false` | Keep disabled; updates must be explicit, lockfile-pinned and locally tested |
| Agent downloads | Canary config sets `agentDownloads.enabled:false` | Keep disabled until all signer and enrollment gates pass |
| Agent update | `noAgentUpdate:1`, `lockAgentDownload:true` | Keep locked; no unattended agent replacement |
| Network | Canary binds HTTPS to `127.0.0.1:18943`; auxiliary ports are disabled | Loopback-only; no public listener, tunnel, DNS, firewall or route change |

The current TigerIQ lockfile also carries explicit dependency overrides. Those are TigerIQ-pinned values, not the upstream package's exact dependency set; do not silently remove or refresh them. Any dependency change requires a separate exact-lock audit and local regression run.

## 1.1 Upstream security and platform audit — 2026-11-30

The upstream release history makes the version floor security-relevant, not merely a compatibility choice:

- The MeshCentral 1.3.1 release notes explicitly label that release an urgent security update and warn of active exploitation targeting MeshCentral servers and remote clients. Do not use a pre-1.3.1 server baseline.
- MeshCentral 1.3.2 was published on 2026-11-25. Its release notes include hardening for 2FA, SAML/OIDC, device rights, file-download sharing, delegated permissions and domain boundaries. This supports keeping 1.3.2 pinned; it does not prove that every deployment-specific risk is eliminated.
- The same 1.3.2 release upgrades `compression` to 1.8.2 for CVE-2026-87776. That advisory describes unauthenticated remote denial of service through leaked zlib streams when clients abort compressed responses; versions before 1.8.2 are affected. The current TigerIQ `package-lock.json` pins `node_modules/compression` to **1.8.2**. Keep that exact lockfile evidence and add a regression assertion; do not downgrade below 1.8.2.
- The 1.3.2 release history raises the Node engine floor to 22.21.1. The canary's exact Node v24.20.0 satisfies that requirement. The runtime version must still be verified on PC01 before a native run.
- Upstream Windows installation guidance covers Windows 10, but its installer automatically configures Windows Defender Firewall and default inbound ports (TCP 80/443/4433 and UDP 16990). TigerIQ must not use that installer or inherit its firewall behavior for this loopback-only canary. PC01 Windows 10 compatibility is a documented platform match, not proof of installation or runtime acceptance.
- The upstream published security-advisory page includes a high-severity cross-site WebSocket hijacking advisory (GHSA-cp68-qrhr-g9h8). The pinned release and current config are not a substitute for checking current upstream advisories before any network exposure.

**Browser/proxy boundary:** the upstream sources reviewed here do not establish iPhone Safari input/reconnect acceptance or TigerIQ's reverse-proxy/WebSocket behavior. Those remain real-client tests; do not infer support from a generic browser UI or claim Safari PASS.

### Upstream evidence

- [MeshCentral 1.3.2 release history](https://github.com/Ylianst/MeshCentral/releases) — 1.3.2 security hardening, Node 22.21.1 floor, and compression 1.8.2 update.
- [MeshCentral 1.3.1 release history](https://github.com/Ylianst/MeshCentral/releases) — urgent active-exploitation warning.
- [CVE-2026-87776 advisory](https://github.com/advisories/GHSA-vc2v-76pw-4v95) — affected compression versions and patched 1.8.2.
- [MeshCentral Windows installation guide](https://docs.meshcentral.com/install/windows/) — supported Windows versions and installer firewall behavior.
- [MeshCentral published security advisories](https://github.com/Ylianst/MeshCentral/security/advisories?state=published) — CSWSH advisory.

This audit remains **static research only**. It does not complete dependency vulnerability scanning on PC01, prove browser compatibility, authorize Windows installation, or clear the Agent signer / enrollment / native-canary gates.

## 2. Agent artifact integrity is not publisher trust

The MeshCentral 1.3.2 upstream manifest pins the Windows x64 legacy agent as:

- Asset: `MeshService64.exe`
- Release: `Ylianst/MeshAgent@legacy-1.2.6`
- Size: `3,444,736` bytes
- SHA-384: `319d3ad514173be85838bf7ba5995e11671d8f8e6df8e51b74c8304c3caf70e754e69db74b1baec1a6430ece213ab293`

The prior GH-5853 artifact inspection recorded that this upstream file matches the manifest SHA-384 but has **Authenticode = NotSigned**. These facts answer different questions:

1. Manifest size/SHA-384 verifies that the downloaded bytes match the upstream-pinned release asset.
2. Authenticode publisher/signature verification establishes the Windows publisher and signature trust chain.
3. MeshCentral's agent-server certificate pin authenticates the MeshCentral server to the agent.
4. The agent's own root certificate authenticates the agent identity to the server.

None of these checks substitutes for another. A matching SHA-384 does not turn an unsigned PE into a trusted Authenticode-signed executable. The MeshCentral server certificate and the agent identity certificate are not Windows Authenticode publisher certificates.

### Signing decision

Upstream documentation describes:
- MeshCentral customization and automatic/self-signing of Windows agents;
- an external signing job, including hardware-token or separate signing-host integration;
- a failure mode where an unsigned release file may remain available if signing fails.

**TigerIQ decision: fail closed.** Do not enable agent downloads or enrollment unless the exact final customized Windows agent is verified as Authenticode-signed by an Owner-approved trusted publisher and the signature chain, timestamp (if required), file hash, publisher identity and final served bytes are read back.

The following are explicitly not approved workarounds:
- self-generating or self-signing a certificate;
- importing a new root/intermediate CA or changing trust stores;
- AV/Defender exclusions, quarantine restoration or security-policy weakening;
- substituting a different unsigned binary or changing the upstream manifest to make it pass;
- creating new credentials, buying a signing service/certificate, or moving a private key to an unapproved host.

An existing Owner-approved signing identity and protected signing path may be evaluated only after Owner supplies/authorizes that exact path. The upstream external-signing feature is a technical integration option, not current authorization.

### Existing repository signer audit

The existing repository signer scripts and documents under `scripts/pc-worker/sign-*`, `docs/work-orders/WO-037-ANDROID-WORKER-STABLE-SIGNING.md`, and UltraCar V1/V2 local signer documentation describe **Android APK/JKS signing** with a Windows user-scoped DPAPI path. They are not Windows PE Authenticode signers and are not interchangeable. Do not reuse, repurpose or expose those Android signing keys for MeshAgent.

The archived Phone Farm supply-chain audit records the TigerIQ-authored Windows package as unsigned; the signed Node.js/OpenJS and WebView2/Microsoft dependencies do not establish a TigerIQ Windows publisher identity. The current GitHub source audit found no `signtool` workflow or approved PE Authenticode signing path. This repository finding does not prove whether a certificate exists on PC01; that requires an authenticated, authorized PC01 inspection. Until then, the signer gate remains blocked.

## 3. MeshCentral identity and data protection

The upstream architecture distinguishes server identity from agent identity:

- The server's agent certificate is pinned into the agent installation material; agents use it to authenticate the expected server.
- The agent creates its own root identity certificate; its public-key SHA-384 identifies the agent to the server.
- The server's `meshcentral-data` contains critical private keys and certificates. It must be access-controlled and backed up before any authorized runtime rollout.
- The agent's `meshagent.db` contains sensitive agent identity material and must not be copied into logs, source control or general-purpose evidence.

The browser-to-agent relay is server-mediated. Upstream architecture documentation says the server terminates and re-establishes TLS for the relay; it is not end-to-end encrypted between browser and agent. Therefore:
- treat the server as trusted with access to remote-session contents;
- do not claim E2E encryption;
- never log screen contents, keystrokes, files or credentials;
- protect the server host, data directory, backups and administrative session accordingly.

The upstream architecture also notes that agents do not hold server-management rights, but an agent connection can claim device-group membership. Keep agent admission restricted and do not expose an agent listener to an untrusted network.

## 4. Initial account, MFA and recovery

The upstream Quickstart states that the **first user account created becomes server administrator**. Therefore `newAccounts:false` is not a substitute for safe first-account bootstrap.

Before any listener is reachable beyond the local Owner-controlled session:
1. Owner must approve the bootstrap sequence and the exact Owner-controlled identity.
2. The first account must be created only by the Owner through the approved local-only path.
3. Verify the resulting site-admin identity and MFA before any wider network exposure.
4. Keep subsequent account creation disabled unless separately authorized.

The current canary contract forces 2FA (`force2factor:true`) and does not disable 2FA globally. However, upstream documentation warns that email password recovery disables 2FA. Accordingly:
- do not configure SMTP/email recovery until an Owner-approved recovery design is recorded;
- do not treat `force2factor` alone as proof of a secure recovery path;
- do not run account reset/recovery commands as a convenience path because reset operations can clear 2FA;
- do not put passwords, TOTP seeds, login keys, tokens or recovery material in GitHub, logs or test fixtures.

## 5. One login, separate authorization scopes

The Owner's one-login goal does not mean one broad authorization group.

| Scope | Required authorization boundary | Current status |
|---|---|---|
| PC01 full remote control | Owner-controlled site-admin identity only until least-privilege roles are proven | Not enrolled |
| PC01 view-only | Explicit view-only device/group right; no terminal, file, console or power rights | Not tested |
| Phone Farm / ControlPhone | Separate group and authorization boundary; use existing ControlPhone/scrcpy | Depends on #5833; do not write to its resource scope |
| App-only window control | Must be proven by the native window bridge; MeshCentral full-PC remote desktop is not app isolation | Not accepted |

Do not grant `fullrights` to an operator as a shortcut. Where a non-Owner operator is later approved, map only the exact required group rights (for example, view-only desktop versus remote-control) and test negative access across all other groups. The Owner account remains separate from routine operator use.

#5833 is the existing native window/app-scope work order. GH-5853 may link to its accepted capability but must not modify its code, lease, branch, PR or device scope.

## 6. Browser and platform claims

MeshCentral is browser/WebSocket/WebRTC based, but that does not establish TigerIQ acceptance on every client. No claim is made here that iPhone Safari, Android browsers, multi-monitor, Windows lock/UAC or Phone Farm app-only behavior has passed.

Required real-device acceptance remains:
- PC browser: login/MFA, desktop view/control, keyboard/mouse, file transfer only if separately authorized, reconnect and lock/UAC behavior;
- iPhone Safari: actual login, viewport, touch/input and reconnect tests;
- Android browser: actual login, touch/input and reconnect tests;
- network boundaries: only the approved LAN/private path until public routing is separately authorized;
- performance: measure FPS, click-to-photon p50/p95, CPU/GPU/RAM, bandwidth and reconnect against the Work Order's stated targets.

A desktop browser test or mocked lifecycle test is not a substitute for iPhone Safari or Android device acceptance.

## 7. Release and rollback gates

No agent enrollment, public release or architecture switch until every applicable gate is evidenced:

| Gate | Required evidence | Current state |
|---|---|---|
| G1 — exact source | Pinned MeshCentral/package-lock, config-policy and exact-main readback | Source baseline present |
| G2 — signer trust | Final customized Windows agent, approved Authenticode publisher, valid signature chain/timestamp and served-byte readback | **BLOCKED** |
| G3 — Owner bootstrap | Explicit Owner-approved first-account and MFA/recovery procedure | **NOT APPROVED / NOT RUN** |
| G4 — exclusive PC01 writer | Authenticated device identity, exact resource scope, exclusive writer lease and stage path | **NOT VERIFIED in this session** |
| G5 — isolated runtime | Stage sync from exact main SHA, bounded local canary, auth/MFA/ACL negative tests and rollback proof | **NOT RUN** |
| G6 — real clients | PC + iPhone Safari + Android + reconnect + performance evidence | **NOT RUN** |
| G7 — Owner acceptance | Explicit acceptance of full scope and DeskIn keep/retire decision | **PENDING** |

Before an authorized runtime test, preserve the existing DeskIn/ControlPhone/cloudflared/PhoneBox state. Create a fresh, access-controlled backup of only the approved MeshCentral stage data. Rollback must stop only the stage process and remove only the stage directory; do not touch shared services or another work order's resource.

## 8. Current decision and next action

`R01C_SPEC_DRAFT=RECORDED`  
`AGENT_DOWNLOADS=DISABLED`  
`AGENT_ENROLLMENT=BLOCKED`  
`PC01_WRITER=NOT_VERIFIED`  
`NATIVE_CANARY=NOT_RUN`  
`PUBLIC_RELEASE=NOT_AUTHORIZED`  
`DONE=false`

Next action: obtain an Owner-approved existing Authenticode signer/trust path and an authenticated exclusive PC01 writer for `TIGERIQ_REMOTE_PLATFORM_PC01`. Then stage-sync the exact main SHA and run the bounded native canary. If either gate is unavailable, preserve the current safe loopback-only source state; do not substitute self-signing, AV exceptions, Guacamole/RDP, public routing or a different agent binary.

## 9. Upstream references

- [MeshCentral 1.3.2 package manifest](https://github.com/Ylianst/MeshCentral/blob/1.3.2/package.json) — version, Apache-2.0 license, Node engine.
- [MeshCentral 1.3.2 agent defaults](https://github.com/Ylianst/MeshCentral/blob/1.3.2/agents/agent-defaults.json) — pinned release assets, sizes and SHA-384 values.
- [Agent Downloads](https://docs.meshcentral.com/meshcentral/agent-downloads/) — manifest verification, cache and signing behavior.
- [Code Signing](https://docs.meshcentral.com/meshcentral/codesigning/) — automatic/self-signing and external signing job.
- [Quickstart](https://docs.meshcentral.com/install/quickstart/) — first account becomes server administrator.
- [Design and Architecture](https://docs.meshcentral.com/design/) — server/agent certificates, agent handshake and browser relay.
- [Security](https://docs.meshcentral.com/meshcentral/security/) — login rate limiting and MFA integrations.
- [MeshCentral Guide](https://docs.meshcentral.com/meshcentral/) — two-step authentication and account recovery caveat.
- [MeshCtrl](https://docs.meshcentral.com/meshctrl/) — account/device-group operations and individual group rights.
- [Node engine self-update issue #8372](https://github.com/Ylianst/MeshCentral/issues/8372) — documented failure risk when self-update runs below the required Node engine.
