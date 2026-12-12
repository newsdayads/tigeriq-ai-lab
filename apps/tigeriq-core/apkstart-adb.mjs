/**
 * Dedicated ApkStart Research Emulator ADB controller for TigerIQ PC Operator MCP.
 * Uses a dedicated ADB server with USB and discovery disabled.
 * Binds operations to the research AVD and verifies ro.kernel.qemu before guest actions.
 */
import { createHash } from 'node:crypto';
import { promises as fs, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createConnection } from 'node:net';
import path from 'node:path';

const win = path.win32;

export const APKSTART_ROOT = 'D:\\TigerIQ\\Tools\\ApkStart\\v0.6.4';
export const APKSTART_ADB_EXE = win.join(APKSTART_ROOT, 'runtime', 'platform-tools', 'adb.exe');
export const APKSTART_EMU_EXE = win.join(APKSTART_ROOT, 'runtime', 'emulator', 'emulator.exe');
export const APKSTART_AVD_HOME = win.join(APKSTART_ROOT, 'qa-avd');
export const APKSTART_ADB_PORT = 5055;
export const APKSTART_DEFAULT_SERIAL = 'emulator-5562';
const APKSTART_AVD_NAME = 'apkstart_clean';
const APKSTART_CONSOLE_PORT = 5562;
// An even transport port is skipped by ADB's default odd-port emulator scan.
const APKSTART_TRANSPORT_PORT = 5586;
const APKSTART_PORTS = `${APKSTART_CONSOLE_PORT},${APKSTART_TRANSPORT_PORT}`;
// The emulator's native announcement derives the wrong serial for nonadjacent ports.
// Send it to an unused loopback port and register the actual pair explicitly on 5055.
const APKSTART_ANNOUNCEMENT_PORT = 5057;
const bootTimeoutSec = 180;
let emulatorStart;
export const APKSTART_ARTIFACT_DIR = 'D:\\TigerIQ\\Temp\\apkstart-artifacts';
export const APKSTART_REA_DIR = 'D:\\TigerIQ\\Temp\\apkstart-rea';

const ALLOWED_HOST_ROOTS = ['D:\\TigerIQ'];
const DENIED_HOST_FRAGMENTS = [
  '\\secrets\\',
  '\\.ssh\\',
  '\\windows\\system32\\config\\',
  '\\appdata\\local\\google\\chrome\\user data\\',
  '\\appdata\\local\\microsoft\\edge\\user data\\',
  '\\chromecontroller\\localonly\\',
];

const PACKAGE_NAME_RE = /^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/;
const SAFE_COMPONENT_RE = /^[a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+$/;
const SAFE_PERMISSION_RE = /^[a-zA-Z0-9_.]+$/;
const SAFE_TAG_RE = /^[a-zA-Z0-9_.:-]+$/;

const FORBIDDEN_REA_SHELL_PATTERNS = [
  /\breboot\b/i,
  /\bsvc\s+usb\b/i,
  /\bfactory\s*reset\b/i,
  /\bwipe\s*data\b/i,
  /\brm\s+-(?:[a-z]*r[a-z]*f|[a-z]*f[a-z]*r)\s+\/(?:\s|$)/i,
  /\bmkfs\b/i,
  /\bshutdown\b/i,
];

export function assertEmulatorSerial(serial = APKSTART_DEFAULT_SERIAL) {
  const s = String(serial || APKSTART_DEFAULT_SERIAL).trim();
  if (s !== APKSTART_DEFAULT_SERIAL) {
    const err = new Error(`APKSTART_REAL_DEVICE_DENIED: Only ${APKSTART_DEFAULT_SERIAL} is allowed.`);
    err.code = 'APKSTART_REAL_DEVICE_DENIED';
    throw err;
  }
  return s;
}

export function assertSafeHostPath(targetPath) {
  const raw = String(targetPath || '').trim();
  if (!raw) {
    const err = new Error('APKSTART_EMPTY_HOST_PATH');
    err.code = 'APKSTART_EMPTY_HOST_PATH';
    throw err;
  }
  const resolved = win.resolve(raw);
  const lower = resolved.toLowerCase();
  const inAllowed = ALLOWED_HOST_ROOTS.some(
    (root) => lower === root.toLowerCase() || lower.startsWith(`${root.toLowerCase()}\\`),
  );
  if (!inAllowed) {
    const err = new Error(`APKSTART_PATH_OUT_OF_SCOPE: ${resolved}`);
    err.code = 'APKSTART_PATH_OUT_OF_SCOPE';
    throw err;
  }
  for (const frag of DENIED_HOST_FRAGMENTS) {
    if (lower.includes(frag)) {
      const err = new Error(`APKSTART_SENSITIVE_PATH_DENIED: ${resolved}`);
      err.code = 'APKSTART_SENSITIVE_PATH_DENIED';
      throw err;
    }
  }
  return resolved;
}

export function assertReaShellSafe(shellCommand) {
  const cmd = String(shellCommand || '').trim();
  if (!cmd) {
    const err = new Error('APKSTART_EMPTY_SHELL_COMMAND');
    err.code = 'APKSTART_EMPTY_SHELL_COMMAND';
    throw err;
  }
  for (const re of FORBIDDEN_REA_SHELL_PATTERNS) {
    if (re.test(cmd)) {
      const err = new Error('APKSTART_REA_SHELL_FORBIDDEN_OP');
      err.code = 'APKSTART_REA_SHELL_FORBIDDEN_OP';
      throw err;
    }
  }
  return cmd;
}

export function escapeAndroidInputText(text) {
  // Android `input text` passes through `sh -c` inside the guest.
  // Strip CR/LF so newlines cannot split the shell command, convert spaces to `%s`,
  // and backslash-escape shell metacharacters.
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/ /g, '%s')
    .replace(/([&|;()<>$`"'*?~#!{}[\]])/g, '\\$1');
}

export function escapeAndroidShellArg(value) {
  return String(value ?? '').replace(/([\\&|;()<>$`"'*?~#!{}[\]])/g, '\\$1');
}

export function parseUiDumpNodes(xml, maxNodes = 120) {
  const nodes = [];
  const nodeRe = /<node\b([^>]+?)\/?>/g;
  let match;
  while ((match = nodeRe.exec(String(xml || ''))) !== null) {
    const attrs = match[1];
    const getAttr = (name) => {
      const m = new RegExp(`\\b${name}="([^"]*)"`) .exec(attrs);
      return m ? m[1] : '';
    };
    const text = getAttr('text');
    const contentDesc = getAttr('content-desc');
    const resourceId = getAttr('resource-id');
    const className = getAttr('class');
    const clickable = getAttr('clickable') === 'true';
    const enabled = getAttr('enabled') === 'true';
    const bounds = getAttr('bounds');
    if (!text && !contentDesc && !clickable && !resourceId) continue;
    let center = null;
    const bm = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(bounds);
    if (bm) {
      center = {
        x: Math.round((Number(bm[1]) + Number(bm[3])) / 2),
        y: Math.round((Number(bm[2]) + Number(bm[4])) / 2),
      };
    }
    nodes.push({
      text: text || undefined,
      contentDesc: contentDesc || undefined,
      resourceId: resourceId || undefined,
      className: className ? className.split('.').pop() : undefined,
      clickable,
      enabled,
      bounds,
      center,
    });
    if (nodes.length >= maxNodes) break;
  }
  return nodes;
}

function apkStartEnvironment(adbPort = APKSTART_ADB_PORT) {
  const env = {
    ...process.env,
    ANDROID_ADB_SERVER_PORT: String(adbPort),
    ANDROID_AVD_HOME: APKSTART_AVD_HOME,
    ANDROID_SDK_HOME: APKSTART_AVD_HOME,
    ADB_USB: '0',
    ADB_EMU: '0',
    ADB_MDNS: '0',
  };
  delete env.ADB_SERVER_SOCKET;
  delete env.ANDROID_ADB_SERVER_ADDRESS;
  delete env.ADBHOST;
  return env;
}

function defaultSpawnBinary(exe, args, { env = {}, timeoutMs = 60000, binaryStdout = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      shell: false,
      windowsHide: true,
      env: { ...apkStartEnvironment(), ...env },
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
    }, timeoutMs);

    child.stdout?.on('data', (d) => stdoutChunks.push(d));
    child.stderr?.on('data', (d) => stderrChunks.push(d));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdoutBuf = Buffer.concat(stdoutChunks);
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      resolve({
        exitCode: code ?? (timedOut ? 124 : 1),
        timedOut,
        stdoutBuf,
        stdout: binaryStdout ? '' : stdoutBuf.toString('utf8'),
        stderr,
      });
    });
  });
}

function hasLoopbackListener(port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(1000, () => socket.destroy(new Error('APKSTART_TCP_PROBE_TIMEOUT')));
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', (err) => {
      if (err.code === 'ECONNREFUSED') resolve(false);
      else reject(err);
    });
  });
}

export function apkStartEmulatorArgs() {
  return [
    '-avd', APKSTART_AVD_NAME,
    '-ports', APKSTART_PORTS,
    '-no-audio',
    '-no-boot-anim',
    '-delay-adb',
    '-no-metrics',
    '-crash-report-mode', 'disabled',
    '-accel', 'on',
    '-gpu', 'host',
    '-memory', '12288',
    '-cores', '8',
    '-change-locale', 'en-US',
    '-skin', '2560x1440',
    '-no-window',
    '-no-snapshot',
    // Emulator 37 clamps -cores to six, so the final QEMU SMP argument sets eight.
    '-qemu', '-smp', 'cores=8',
  ];
}

async function defaultStartDetachedEmulator() {
  const avdIni = win.join(APKSTART_AVD_HOME, `${APKSTART_AVD_NAME}.ini`);
  const avdDir = win.join(APKSTART_AVD_HOME, `${APKSTART_AVD_NAME}.avd`);
  const ini = await fs.readFile(avdIni, 'utf8');
  const avdPath = /^path=(.+)$/m.exec(ini)?.[1]?.trim();
  if (!avdPath || win.normalize(avdPath).toLowerCase() !== avdDir.toLowerCase()) {
    throw new Error('APKSTART_UNEXPECTED_AVD_PATH');
  }
  const config = await fs.readFile(win.join(avdDir, 'config.ini'), 'utf8');
  const requiredSettings = [
    'hw.cpu.ncore=8', 'hw.ramSize=12288', 'hw.gpu.enabled=yes', 'hw.gpu.mode=host',
    'hw.lcd.width=2560', 'hw.lcd.height=1440', 'hw.lcd.density=240',
  ];
  const configLines = new Set(config.split(/\r?\n/));
  if (requiredSettings.some((setting) => !configLines.has(setting))) {
    throw new Error('APKSTART_AVD_PERFORMANCE_PROFILE_NOT_CONFIGURED');
  }
  if (await hasLoopbackListener(APKSTART_ANNOUNCEMENT_PORT)) {
    throw new Error('APKSTART_ANNOUNCEMENT_PORT_IN_USE');
  }
  const child = spawn(APKSTART_EMU_EXE, apkStartEmulatorArgs(), {
    cwd: APKSTART_ROOT,
    detached: true,
    stdio: 'ignore',
    shell: false,
    windowsHide: true,
    env: {
      ...apkStartEnvironment(APKSTART_ANNOUNCEMENT_PORT),
      // An explicit host prevents emulator-launched adb clients from starting a server there.
      ADB_SERVER_SOCKET: `tcp:127.0.0.1:${APKSTART_ANNOUNCEMENT_PORT}`,
    },
  });
  await once(child, 'spawn');
  child.unref();
  return child.pid;
}

export async function executeApkStartAdb(args = {}, deps = {}) {
  const action = String(args.action || 'emulator_status').trim();
  const serial = assertEmulatorSerial(args.serial || APKSTART_DEFAULT_SERIAL);
  const runBin = deps.runBin || defaultSpawnBinary;
  const startEmu = deps.startEmu || defaultStartDetachedEmulator;
  const adbExe = deps.adbExe || APKSTART_ADB_EXE;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const hasListener = deps.hasListener || hasLoopbackListener;

  async function runAdb(adbArgs, opts = {}) {
    const fullArgs = ['-P', String(APKSTART_ADB_PORT), ...adbArgs];
    const res = await runBin(adbExe, fullArgs, opts);
    if (res.timedOut) {
      throw new Error(`APKSTART_ADB_TIMEOUT: ${fullArgs.join(' ')}`);
    }
    return res;
  }

  async function runTarget(targetArgs, opts = {}) {
    return runAdb(['-s', serial, ...targetArgs], opts);
  }

  async function readDeviceState() {
    const result = await runAdb(['devices', '-l'], { timeoutMs: 5000 });
    if (result.exitCode !== 0) throw new Error(`APKSTART_ADB_LIST_FAILED: ${result.stderr}`);
    const lines = result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(
      (line) => line && line !== 'List of devices attached',
    );
    if (lines.some((line) => line.split(/\s+/, 1)[0] !== serial)) {
      throw new Error('APKSTART_ADB_FOREIGN_TRANSPORT_ON_5055');
    }
    return { online: lines[0]?.split(/\s+/)[1] === 'device', emulatorDevices: lines };
  }

  async function registerTarget() {
    return runAdb(['connect', `emu:${APKSTART_PORTS}`], { timeoutMs: 5000 });
  }

  async function ensureEmulatorTargetReady() {
    await readDeviceState();
    const qemu = await runTarget(['shell', 'getprop', 'ro.kernel.qemu'], { timeoutMs: 5000 });
    if (qemu.exitCode !== 0 || qemu.stdout.trim() !== '1') {
      throw new Error(`APKSTART_TARGET_NOT_READY_OR_NOT_EMULATOR: serial=${serial}`);
    }
  }

  async function bootEmulator(timeoutSec) {
    const server = await runAdb(['start-server'], { timeoutMs: 15000 });
    if (server.exitCode !== 0) throw new Error(`APKSTART_ADB_START_FAILED: ${server.stderr}`);
    const initial = await readDeviceState();
    const consoleOpen = await hasListener(APKSTART_CONSOLE_PORT);
    if (initial.online && !consoleOpen) throw new Error('APKSTART_UNEXPECTED_CONSOLE_STATE');
    const spawnedPid = consoleOpen ? null : await startEmu(serial);
    const boundedSec = Math.max(15, Math.min(300, Number(timeoutSec) || bootTimeoutSec));
    const deadline = Date.now() + boundedSec * 1000;
    let lastTransportState;
    while (Date.now() < deadline) {
      const state = await readDeviceState();
      lastTransportState = state.emulatorDevices[0]?.split(/\s+/)[1];
      if (!state.emulatorDevices.length) {
        await registerTarget();
      }
      if (state.online) {
        await ensureEmulatorTargetReady();
        const probe = await runTarget(['shell', 'getprop', 'sys.boot_completed'], { timeoutMs: 5000 });
        if (probe.exitCode === 0 && probe.stdout.trim() === '1') return spawnedPid;
      }
      await sleep(1000);
    }
    if (lastTransportState === 'unauthorized') throw new Error('APKSTART_ADB_AUTHORIZATION_REQUIRED');
    throw new Error(`APKSTART_EMULATOR_BOOT_TIMEOUT after ${boundedSec}s`);
  }

  async function startAndWaitEmulator(timeoutSec) {
    if (!emulatorStart) {
      emulatorStart = bootEmulator(timeoutSec).finally(() => { emulatorStart = undefined; });
    }
    return emulatorStart;
  }

  if (action === 'emulator_status') {
    const { online: isOnline, emulatorDevices: emulatorLines } = await readDeviceState();
    let bootCompleted = null;
    let androidVersion = null;
    let wmSize = null;
    let wmDensity = null;
    let qemuProp = null;
    if (isOnline) {
      await ensureEmulatorTargetReady();
      const [b, v, s, d, q] = await Promise.all([
        runTarget(['shell', 'getprop', 'sys.boot_completed']),
        runTarget(['shell', 'getprop', 'ro.build.version.release']),
        runTarget(['shell', 'wm', 'size']),
        runTarget(['shell', 'wm', 'density']),
        runTarget(['shell', 'getprop', 'ro.kernel.qemu']),
      ]);
      bootCompleted = b.stdout.trim() === '1';
      androidVersion = v.stdout.trim();
      wmSize = s.stdout.trim();
      wmDensity = d.stdout.trim();
      qemuProp = q.stdout.trim();
    }
    return {
      action,
      adbPort: APKSTART_ADB_PORT,
      serial,
      online: isOnline,
      bootCompleted,
      qemuProp,
      androidVersion,
      wmSize,
      wmDensity,
      emulatorDevices: emulatorLines,
      isolatedFromPhysicalPorts: [5037, 5044],
    };
  }

  if (action === 'emulator_start') {
    const spawnedPid = await startAndWaitEmulator(args.timeoutSec);
    return {
      action,
      adbPort: APKSTART_ADB_PORT,
      serial,
      spawnedPid,
      bootCompleted: true,
    };
  }

  if (action === 'emulator_stop') {
    await ensureEmulatorTargetReady();
    const res = await runTarget(['emu', 'kill'], { timeoutMs: 15000 });
    return {
      action,
      adbPort: APKSTART_ADB_PORT,
      serial,
      exitCode: res.exitCode,
      stdout: res.stdout.trim(),
      stderr: res.stderr.trim(),
    };
  }

  // Recover registration/boot on demand without restarting any ADB server.
  if (!(await readDeviceState()).online && deps.autoRecover !== false) {
    await startAndWaitEmulator(bootTimeoutSec);
  }
  await ensureEmulatorTargetReady();

  if (action === 'install') {
    if (!args.apkPath) throw new Error('APKSTART_MISSING_APK_PATH');
    const safeApk = assertSafeHostPath(args.apkPath);
    if (!existsSync(safeApk)) throw new Error(`APKSTART_APK_NOT_FOUND: ${safeApk}`);
    const flags = ['-r', '-d', '-g'];
    const res = await runTarget(['install', ...flags, safeApk], { timeoutMs: 120000 });
    if (res.exitCode !== 0 || /\bFailure\b/i.test(res.stdout + res.stderr)) {
      throw new Error(`APKSTART_INSTALL_FAILED: ${(res.stdout + '\n' + res.stderr).trim()}`);
    }
    return { action, serial, apkPath: safeApk, stdout: res.stdout.trim() };
  }

  if (action === 'install_multiple') {
    const list = Array.isArray(args.apkPaths) ? args.apkPaths : [];
    if (list.length === 0) throw new Error('APKSTART_MISSING_APK_PATHS');
    const safeList = list.map((p) => {
      const resolved = assertSafeHostPath(p);
      if (!existsSync(resolved)) throw new Error(`APKSTART_APK_NOT_FOUND: ${resolved}`);
      return resolved;
    });
    const res = await runTarget(['install-multiple', '-r', '-d', '-g', ...safeList], { timeoutMs: 180000 });
    if (res.exitCode !== 0 || /\bFailure\b/i.test(res.stdout + res.stderr)) {
      throw new Error(`APKSTART_INSTALL_MULTIPLE_FAILED: ${(res.stdout + '\n' + res.stderr).trim()}`);
    }
    return { action, serial, apkPaths: safeList, stdout: res.stdout.trim() };
  }

  if (action === 'uninstall') {
    const pkg = String(args.packageName || '').trim();
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    const cmd = args.keepData ? ['uninstall', '-k', pkg] : ['uninstall', pkg];
    const res = await runTarget(cmd, { timeoutMs: 30000 });
    if (res.exitCode !== 0 || /\bFailure\b/i.test(res.stdout + res.stderr)) {
      throw new Error(`APKSTART_UNINSTALL_FAILED: ${(res.stdout + res.stderr).trim()}`);
    }
    return { action, serial, packageName: pkg, stdout: res.stdout.trim() };
  }

  if (action === 'list_packages') {
    const thirdPartyOnly = args.thirdPartyOnly !== false;
    const cmd = thirdPartyOnly ? ['shell', 'pm', 'list', 'packages', '-3'] : ['shell', 'pm', 'list', 'packages'];
    const res = await runTarget(cmd, { timeoutMs: 20000 });
    if (res.exitCode !== 0) throw new Error(`APKSTART_LIST_PACKAGES_FAILED: ${res.stderr}`);
    let packages = res.stdout
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^package:/, ''))
      .filter(Boolean);
    if (args.filter) {
      const needle = String(args.filter).toLowerCase();
      packages = packages.filter((p) => p.toLowerCase().includes(needle));
    }
    return { action, serial, thirdPartyOnly, count: packages.length, packages };
  }

  if (action === 'package_info') {
    const pkg = String(args.packageName || '').trim();
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    const [pathRes, dumpRes] = await Promise.all([
      runTarget(['shell', 'pm', 'path', pkg], { timeoutMs: 15000 }),
      runTarget(['shell', 'dumpsys', 'package', pkg], { timeoutMs: 20000 }),
    ]);
    const apkPaths = pathRes.stdout
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^package:/, ''))
      .filter(Boolean);
    const dumpText = dumpRes.stdout;
    const versionName = /versionName=([^\s\r\n]+)/.exec(dumpText)?.[1] || null;
    const versionCode = /versionCode=(\d+)/.exec(dumpText)?.[1] || null;
    return {
      action,
      serial,
      packageName: pkg,
      apkPaths,
      versionName,
      versionCode,
      dumpsysPreview: dumpText.slice(0, 12000),
    };
  }

  if (action === 'clear_data') {
    const pkg = String(args.packageName || '').trim();
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    const res = await runTarget(['shell', 'pm', 'clear', pkg], { timeoutMs: 20000 });
    return { action, serial, packageName: pkg, stdout: res.stdout.trim() };
  }

  if (action === 'pull_apk') {
    const pkg = String(args.packageName || '').trim();
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    const pathRes = await runTarget(['shell', 'pm', 'path', pkg], { timeoutMs: 15000 });
    const remotePaths = pathRes.stdout
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^package:/, ''))
      .filter(Boolean);
    if (remotePaths.length === 0) {
      throw new Error(`APKSTART_PACKAGE_NOT_FOUND: ${pkg}`);
    }
    const outDir = win.join(APKSTART_REA_DIR, pkg);
    await fs.mkdir(outDir, { recursive: true });
    const pulledFiles = [];
    for (const remotePath of remotePaths) {
      const baseName = path.posix.basename(remotePath);
      if (!baseName || baseName.includes('\\') || baseName.includes('..')) {
        throw new Error(`APKSTART_UNSAFE_REMOTE_FILENAME: ${remotePath}`);
      }
      const localPath = assertSafeHostPath(win.join(outDir, baseName));
      const pullRes = await runTarget(['pull', remotePath, localPath], { timeoutMs: 60000 });
      if (pullRes.exitCode !== 0) {
        throw new Error(`APKSTART_PULL_FAILED: ${pullRes.stderr || pullRes.stdout}`);
      }
      const buf = await fs.readFile(localPath);
      pulledFiles.push({
        remotePath,
        localPath,
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
      });
    }
    return { action, serial, packageName: pkg, outputDir: outDir, files: pulledFiles };
  }

  if (action === 'permissions') {
    const pkg = String(args.packageName || '').trim();
    const perm = String(args.permission || '').trim();
    const op = args.permissionOp === 'revoke' ? 'revoke' : 'grant';
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    if (!SAFE_PERMISSION_RE.test(perm)) throw new Error('APKSTART_INVALID_PERMISSION');
    const res = await runTarget(['shell', 'pm', op, pkg, perm], { timeoutMs: 15000 });
    return { action, serial, packageName: pkg, permission: perm, op, exitCode: res.exitCode, stdout: res.stdout.trim(), stderr: res.stderr.trim() };
  }

  if (action === 'launch') {
    if (args.component || args.intentAction || args.dataUri) {
      const amArgs = ['shell', 'am', 'start'];
      if (args.component) {
        const comp = String(args.component).trim();
        if (!SAFE_COMPONENT_RE.test(comp)) throw new Error('APKSTART_INVALID_COMPONENT');
        amArgs.push('-n', comp);
      }
      if (args.intentAction) {
        const intentAction = String(args.intentAction).trim();
        if (!/^[a-zA-Z0-9_.-]+$/.test(intentAction)) throw new Error('APKSTART_INVALID_INTENT_ACTION');
        amArgs.push('-a', intentAction);
      }
      if (args.dataUri) {
        const dataUri = String(args.dataUri).trim();
        if (/[\s\x00-\x1f]/.test(dataUri)) throw new Error('APKSTART_INVALID_DATA_URI');
        amArgs.push('-d', escapeAndroidShellArg(dataUri));
      }
      const res = await runTarget(amArgs, { timeoutMs: 20000 });
      if (res.exitCode !== 0 || /\bError:/i.test(res.stdout + res.stderr)) {
        throw new Error(`APKSTART_LAUNCH_FAILED: ${(res.stdout + res.stderr).trim()}`);
      }
      return { action, serial, command: amArgs.join(' '), stdout: res.stdout.trim() };
    }
    const pkg = String(args.packageName || '').trim();
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    const res = await runTarget(['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1'], { timeoutMs: 20000 });
    if (res.exitCode !== 0 || /No activities found/i.test(res.stdout + res.stderr)) {
      throw new Error(`APKSTART_LAUNCH_FAILED: ${(res.stdout + res.stderr).trim()}`);
    }
    return { action, serial, packageName: pkg, stdout: res.stdout.trim() };
  }

  if (action === 'force_stop') {
    const pkg = String(args.packageName || '').trim();
    if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
    const res = await runTarget(['shell', 'am', 'force-stop', pkg], { timeoutMs: 15000 });
    return { action, serial, packageName: pkg, exitCode: res.exitCode };
  }

  if (action === 'current_activity') {
    const res = await runTarget(['shell', 'dumpsys', 'activity', 'activities'], { timeoutMs: 20000 });
    const lines = res.stdout.split(/\r?\n/);
    const resumedLine = lines.find((l) => /topResumedActivity=|mResumedActivity:/.test(l))?.trim() || '';
    const compMatch = /([a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+)/.exec(resumedLine);
    const component = compMatch ? compMatch[1] : null;
    const packageName = component ? component.split('/')[0] : null;
    return { action, serial, packageName, component, rawLine: resumedLine };
  }

  if (action === 'tap') {
    if (args.x == null || args.y == null) throw new Error('APKSTART_INVALID_COORDINATES');
    const x = Math.round(Number(args.x));
    const y = Math.round(Number(args.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('APKSTART_INVALID_COORDINATES');
    const res = await runTarget(['shell', 'input', 'tap', String(x), String(y)], { timeoutMs: 10000 });
    return { action, serial, x, y, exitCode: res.exitCode };
  }

  if (action === 'swipe' || action === 'long_press') {
    const rawX1 = args.x1 ?? args.x;
    const rawY1 = args.y1 ?? args.y;
    if (rawX1 == null || rawY1 == null) throw new Error('APKSTART_INVALID_COORDINATES');
    if (action === 'swipe' && (args.x2 == null || args.y2 == null)) throw new Error('APKSTART_INVALID_COORDINATES');
    const x1 = Math.round(Number(rawX1));
    const y1 = Math.round(Number(rawY1));
    const x2 = action === 'long_press' ? x1 : Math.round(Number(args.x2));
    const y2 = action === 'long_press' ? y1 : Math.round(Number(args.y2));
    const durationMs = Math.max(50, Math.min(10000, Math.round(Number(args.durationMs || (action === 'long_press' ? 800 : 300)))));
    if (![x1, y1, x2, y2].every(Number.isFinite)) throw new Error('APKSTART_INVALID_COORDINATES');
    const res = await runTarget(
      ['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(durationMs)],
      { timeoutMs: 15000 },
    );
    return { action, serial, x1, y1, x2, y2, durationMs, exitCode: res.exitCode };
  }

  if (action === 'keyevent') {
    const key = String(args.keycode ?? '').trim().toUpperCase();
    if (!/^(?:KEYCODE_)?[A-Z0-9_]+$|^\d+$/.test(key)) throw new Error('APKSTART_INVALID_KEYCODE');
    const normalized = /^\d+$/.test(key) || key.startsWith('KEYCODE_') ? key : `KEYCODE_${key}`;
    const res = await runTarget(['shell', 'input', 'keyevent', normalized], { timeoutMs: 10000 });
    return { action, serial, keycode: normalized, exitCode: res.exitCode };
  }

  if (action === 'text') {
    const rawText = String(args.text ?? '');
    if (!rawText) throw new Error('APKSTART_EMPTY_TEXT');
    const escaped = escapeAndroidInputText(rawText);
    const res = await runTarget(['shell', 'input', 'text', escaped], { timeoutMs: 15000 });
    return { action, serial, length: rawText.length, exitCode: res.exitCode };
  }

  if (action === 'ui_dump') {
    const remoteXml = '/sdcard/apkstart_ui_dump.xml';
    await runTarget(['shell', 'rm', '-f', remoteXml], { timeoutMs: 10000 });
    const dumpRes = await runTarget(['shell', 'uiautomator', 'dump', remoteXml], { timeoutMs: 25000 });
    if (dumpRes.exitCode !== 0 || /\bERROR:/i.test(dumpRes.stdout + dumpRes.stderr)) {
      throw new Error(`APKSTART_UI_DUMP_FAILED: ${(dumpRes.stdout + dumpRes.stderr).trim()}`);
    }
    const catRes = await runTarget(['exec-out', 'cat', remoteXml], { timeoutMs: 20000 });
    if (catRes.exitCode !== 0 || !catRes.stdout.includes('<hierarchy')) {
      throw new Error(`APKSTART_UI_READ_FAILED: ${catRes.stderr}`);
    }
    await fs.mkdir(APKSTART_ARTIFACT_DIR, { recursive: true });
    const xmlPath = win.join(APKSTART_ARTIFACT_DIR, `ui-${Date.now()}.xml`);
    await fs.writeFile(xmlPath, catRes.stdout, 'utf8');
    const nodes = parseUiDumpNodes(catRes.stdout);
    return {
      action,
      serial,
      xmlPath,
      bytes: Buffer.byteLength(catRes.stdout, 'utf8'),
      nodeCount: nodes.length,
      nodes,
      xmlPreview: catRes.stdout.slice(0, 16000),
    };
  }

  if (action === 'screenshot') {
    const res = await runTarget(['exec-out', 'screencap', '-p'], { timeoutMs: 20000, binaryStdout: true });
    if (res.exitCode !== 0 || !res.stdoutBuf || res.stdoutBuf.length < 100) {
      throw new Error(`APKSTART_SCREENSHOT_FAILED: ${res.stderr}`);
    }
    await fs.mkdir(APKSTART_ARTIFACT_DIR, { recursive: true });
    const filePath = win.join(APKSTART_ARTIFACT_DIR, `screen-${Date.now()}.png`);
    await fs.writeFile(filePath, res.stdoutBuf);
    const sha256 = createHash('sha256').update(res.stdoutBuf).digest('hex');
    const out = {
      action,
      serial,
      filePath,
      bytes: res.stdoutBuf.length,
      sha256,
    };
    if (args.includeImage !== false) {
      out.__mcpImage = {
        data: res.stdoutBuf.toString('base64'),
        mimeType: 'image/png',
      };
    }
    return out;
  }

  if (action === 'logcat') {
    const lines = Math.max(10, Math.min(1000, Math.round(Number(args.lines || 100))));
    const allowedBuffers = new Set(['main', 'system', 'crash', 'events', 'all']);
    const buffer = allowedBuffers.has(args.buffer) ? args.buffer : 'main';
    const logArgs = ['logcat', '-b', buffer, '-d', '-t', String(lines)];

    let pidFound = null;
    if (args.packageName) {
      const pkg = String(args.packageName).trim();
      if (!PACKAGE_NAME_RE.test(pkg)) throw new Error('APKSTART_INVALID_PACKAGE_NAME');
      const pidRes = await runTarget(['shell', 'pidof', pkg], { timeoutMs: 10000 });
      const pid = pidRes.stdout.trim().split(/\s+/)[0];
      if (pid && /^\d+$/.test(pid)) {
        pidFound = Number(pid);
        logArgs.push(`--pid=${pid}`);
      } else {
        pidFound = false;
      }
    }
    if (args.tag) {
      const tag = String(args.tag).trim();
      if (!SAFE_TAG_RE.test(tag)) throw new Error('APKSTART_INVALID_LOGCAT_TAG');
      const level = /^[VDIWEF]$/.test(String(args.level || '')) ? args.level : 'V';
      logArgs.push('-s', `${tag}:${level}`);
    }
    const res = await runTarget(logArgs, { timeoutMs: 20000 });
    return {
      action,
      serial,
      buffer,
      lines,
      pidFound,
      output: res.stdout.slice(-32000),
    };
  }

  if (action === 'logcat_clear') {
    const res = await runTarget(['logcat', '-c'], { timeoutMs: 10000 });
    return { action, serial, exitCode: res.exitCode };
  }

  if (action === 'rea_shell') {
    const safeCmd = assertReaShellSafe(args.command);
    const res = await runTarget(['shell', safeCmd], { timeoutMs: Math.max(5000, Math.min(120000, Number(args.timeoutSec || 30) * 1000)) });
    return {
      action,
      serial,
      command: safeCmd,
      exitCode: res.exitCode,
      stdout: res.stdout.slice(0, 32000),
      stderr: res.stderr.slice(0, 8000),
    };
  }

  throw new Error(`APKSTART_UNSUPPORTED_ACTION: ${action}`);
}
