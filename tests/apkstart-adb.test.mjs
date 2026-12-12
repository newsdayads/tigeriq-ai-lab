import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APKSTART_ADB_PORT,
  APKSTART_DEFAULT_SERIAL,
  apkStartEmulatorArgs,
  assertEmulatorSerial,
  assertSafeHostPath,
  assertReaShellSafe,
  escapeAndroidInputText,
  parseUiDumpNodes,
  executeApkStartAdb,
} from '../apps/tigeriq-core/apkstart-adb.mjs';

test('assertEmulatorSerial accepts only the research emulator serial', () => {
  assert.equal(assertEmulatorSerial(), APKSTART_DEFAULT_SERIAL);
  assert.equal(assertEmulatorSerial('emulator-5562'), 'emulator-5562');
  assert.throws(() => assertEmulatorSerial('ce0517156834cb3f05'), /APKSTART_REAL_DEVICE_DENIED/);
  assert.throws(() => assertEmulatorSerial('192.168.1.50:5555'), /APKSTART_REAL_DEVICE_DENIED/);
  assert.throws(() => assertEmulatorSerial('emulator-5560'), /APKSTART_REAL_DEVICE_DENIED/);
});

test('research launch pins the AVD, hardware profile and separate ADB transport', () => {
  const args = apkStartEmulatorArgs();
  for (const [flag, value] of Object.entries({
    '-avd': 'apkstart_clean',
    '-ports': '5562,5586',
    '-accel': 'on',
    '-gpu': 'host',
    '-memory': '12288',
    '-skin': '2560x1440',
  })) {
    assert.equal(args[args.indexOf(flag) + 1], value);
  }
  assert.deepEqual(args.slice(-3), ['-qemu', '-smp', 'cores=8']);
  assert.ok(args.includes('-no-snapshot'));
  assert.ok(!args.includes('-wipe-data'));
});

const onlineDevice = 'List of devices attached\nemulator-5562 device\n';
const reply = (stdout = '') => ({ exitCode: 0, timedOut: false, stdout, stderr: '' });

test('assertSafeHostPath enforces D:\\TigerIQ boundary and denies sensitive paths', () => {
  assert.equal(assertSafeHostPath('D:\\TigerIQ\\Temp\\app.apk'), 'D:\\TigerIQ\\Temp\\app.apk');
  assert.throws(() => assertSafeHostPath(''), /APKSTART_EMPTY_HOST_PATH/);
  assert.throws(() => assertSafeHostPath('C:\\Users\\wdragons12x\\secret.apk'), /APKSTART_PATH_OUT_OF_SCOPE/);
  assert.throws(() => assertSafeHostPath('D:\\TigerIQ\\Apps\\ChromeController\\LocalOnly\\x.apk'), /APKSTART_SENSITIVE_PATH_DENIED/);
  assert.throws(() => assertSafeHostPath('D:\\TigerIQ\\..\\secrets\\a.apk'), /APKSTART_PATH_OUT_OF_SCOPE/);
});

test('assertReaShellSafe allows REA commands and blocks destructive guest commands', () => {
  assert.equal(assertReaShellSafe('dumpsys package com.bookmark.money'), 'dumpsys package com.bookmark.money');
  assert.equal(assertReaShellSafe('run-as com.bookmark.money ls databases'), 'run-as com.bookmark.money ls databases');
  assert.throws(() => assertReaShellSafe('reboot -p'), /APKSTART_REA_SHELL_FORBIDDEN_OP/);
  assert.throws(() => assertReaShellSafe('svc usb setFunctions mtp'), /APKSTART_REA_SHELL_FORBIDDEN_OP/);
  assert.throws(() => assertReaShellSafe('rm -rf /'), /APKSTART_REA_SHELL_FORBIDDEN_OP/);
});

test('escapeAndroidInputText escapes spaces, newlines, and shell metacharacters', () => {
  assert.equal(escapeAndroidInputText('hello world!'), 'hello%sworld\\!');
  assert.equal(escapeAndroidInputText('line1\nline2'), 'line1%sline2');
  assert.equal(escapeAndroidInputText('a&b;c$d'), 'a\\&b\\;c\\$d');
});

test('parseUiDumpNodes extracts interactive nodes with computed center coordinates', () => {
  const xml = `
    <hierarchy rotation="0">
      <node index="0" text="Add Transaction" resource-id="com.bookmark.money:id/btn_add" class="android.widget.Button" content-desc="" clickable="true" enabled="true" bounds="[100,200][300,400]" />
      <node index="1" text="" resource-id="" class="android.widget.FrameLayout" content-desc="" clickable="false" enabled="true" bounds="[0,0][1920,1080]" />
    </hierarchy>
  `;
  const nodes = parseUiDumpNodes(xml);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].text, 'Add Transaction');
  assert.deepEqual(nodes[0].center, { x: 200, y: 300 });
});

test('executeApkStartAdb fails closed when ro.kernel.qemu is not 1', async () => {
  await assert.rejects(
    () =>
      executeApkStartAdb(
        { action: 'list_packages' },
        {
          runBin: async (_exe, args) => reply(args.includes('devices') ? onlineDevice : '0\n'),
        },
      ),
    /APKSTART_TARGET_NOT_READY_OR_NOT_EMULATOR/,
  );
});

test('executeApkStartAdb uses isolated port 5055 and emulator-5562 for tap, text, launch, logcat', async () => {
  const calls = [];
  const runBin = async (exe, args) => {
    calls.push({ exe, args });
    if (args.includes('devices')) return reply(onlineDevice);
    if (args.includes('ro.kernel.qemu')) return { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' };
    if (args.includes('pidof')) return { exitCode: 0, timedOut: false, stdout: '4321\n', stderr: '' };
    return { exitCode: 0, timedOut: false, stdout: 'ok\n', stderr: '' };
  };

  await executeApkStartAdb({ action: 'tap', x: 540, y: 960 }, { runBin });
  await executeApkStartAdb({ action: 'text', text: 'Cafe 50k' }, { runBin });
  await executeApkStartAdb({ action: 'launch', packageName: 'com.bookmark.money' }, { runBin });
  await executeApkStartAdb({ action: 'logcat', packageName: 'com.bookmark.money', lines: 50 }, { runBin });

  for (const c of calls) {
    assert.equal(c.args[0], '-P');
    assert.equal(c.args[1], String(APKSTART_ADB_PORT));
    if (c.args[2] !== 'devices') {
      assert.equal(c.args[2], '-s');
      assert.equal(c.args[3], APKSTART_DEFAULT_SERIAL);
    }
  }
  assert.ok(calls.some((c) => c.args.includes('input') && c.args.includes('tap') && c.args.includes('540') && c.args.includes('960')));
  assert.ok(calls.some((c) => c.args.includes('input') && c.args.includes('text') && c.args.includes('Cafe%s50k')));
  assert.ok(calls.some((c) => c.args.includes('monkey') && c.args.includes('com.bookmark.money')));
  assert.ok(calls.some((c) => c.args.includes('logcat') && c.args.includes('--pid=4321')));
});

test('launch escapes dataUri and rejects invalid intentAction', async () => {
  const calls = [];
  const runBin = async (exe, args) => {
    calls.push(args);
    if (args.includes('devices')) return reply(onlineDevice);
    if (args.includes('ro.kernel.qemu')) return { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' };
    return { exitCode: 0, timedOut: false, stdout: 'Starting: Intent\n', stderr: '' };
  };
  await executeApkStartAdb(
    {
      action: 'launch',
      intentAction: 'android.intent.action.VIEW',
      dataUri: 'moneylover://tx?a=1&b=2',
    },
    { runBin },
  );
  assert.ok(calls.some((a) => a.includes('moneylover://tx\\?a=1\\&b=2')));
  await assert.rejects(
    () => executeApkStartAdb({ action: 'launch', intentAction: 'VIEW;id' }, { runBin }),
    /APKSTART_INVALID_INTENT_ACTION/,
  );
});

test('emulator_start starts the research AVD and ui_dump fails on ERROR output', async () => {
  let startedSerial = null;
  let booted = false;
  const runBin = async (exe, args) => {
    if (args.includes('devices')) return reply(booted ? onlineDevice : 'List of devices attached');
    if (args.includes('ro.kernel.qemu')) return { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' };
    if (args.includes('sys.boot_completed')) {
      return booted ? { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' } : { exitCode: 1, timedOut: false, stdout: '', stderr: '' };
    }
    if (args.includes('uiautomator')) {
      return { exitCode: 0, timedOut: false, stdout: 'ERROR: could not get idle state.\n', stderr: '' };
    }
    return { exitCode: 0, timedOut: false, stdout: '', stderr: '' };
  };
  const res = await executeApkStartAdb(
    { action: 'emulator_start', serial: 'emulator-5562', timeoutSec: 15 },
    {
      runBin,
      startEmu: (s) => {
        startedSerial = s;
        booted = true;
        return 9999;
      },
      hasListener: async () => false,
      sleep: async () => {},
    },
  );
  assert.equal(startedSerial, 'emulator-5562');
  assert.equal(res.bootCompleted, true);
  await assert.rejects(
    () => executeApkStartAdb({ action: 'ui_dump', serial: 'emulator-5562' }, { runBin }),
    /APKSTART_UI_DUMP_FAILED/,
  );
});

test('screenshot returns __mcpImage and uninstall checks Failure string', async () => {
  const pngStub = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(128, 1)]);
  const runBin = async (exe, args) => {
    if (args.includes('devices')) return reply(onlineDevice);
    if (args.includes('ro.kernel.qemu')) return { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' };
    if (args.includes('screencap')) return { exitCode: 0, timedOut: false, stdoutBuf: pngStub, stdout: '', stderr: '' };
    if (args.includes('uninstall')) return { exitCode: 0, timedOut: false, stdout: 'Failure [DELETE_FAILED_INTERNAL_ERROR]\n', stderr: '' };
    return { exitCode: 0, timedOut: false, stdout: '', stderr: '' };
  };
  const shot = await executeApkStartAdb({ action: 'screenshot' }, { runBin });
  assert.equal(shot.__mcpImage?.mimeType, 'image/png');
  assert.ok(shot.__mcpImage?.data.length > 0);
  await assert.rejects(
    () => executeApkStartAdb({ action: 'uninstall', packageName: 'com.bookmark.money' }, { runBin }),
    /APKSTART_UNINSTALL_FAILED/,
  );
});

test('re-registers a running research AVD without restarting any ADB server', async () => {
  const calls = [];
  let registered = false;
  const runBin = async (_exe, args) => {
    calls.push(args);
    if (args.includes('devices')) return reply(registered ? onlineDevice : 'List of devices attached');
    if (args.includes('connect')) {
      assert.equal(args.at(-1), 'emu:5562,5586');
      registered = true;
    }
    if (args.includes('ro.kernel.qemu') || args.includes('sys.boot_completed')) return reply('1\n');
    if (args.includes('packages')) return reply('package:com.bookmark.money\n');
    return reply();
  };
  const res = await executeApkStartAdb({ action: 'list_packages' }, {
    runBin,
    startEmu: () => assert.fail('The existing AVD must not be spawned twice'),
    hasListener: async () => true,
    sleep: async () => {},
  });
  assert.ok(calls.every((args) => args[0] === '-P' && args[1] === '5055'));
  assert.ok(!calls.some((args) => args.includes('kill-server')));
  assert.deepEqual(res.packages, ['com.bookmark.money']);
});

test('refuses every guest action when a foreign transport is attached to 5055', async () => {
  const runBin = async (_exe, args) => {
    assert.deepEqual(args, ['-P', '5055', 'devices', '-l']);
    return reply(onlineDevice + 'emulator-5560 offline\n');
  };
  await assert.rejects(
    () => executeApkStartAdb({ action: 'emulator_stop' }, { runBin }),
    /APKSTART_ADB_FOREIGN_TRANSPORT_ON_5055/,
  );
});
