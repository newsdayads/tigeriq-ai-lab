import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APKSTART_ADB_PORT,
  APKSTART_DEFAULT_SERIAL,
  assertEmulatorSerial,
  assertSafeHostPath,
  assertReaShellSafe,
  escapeAndroidInputText,
  parseUiDumpNodes,
  executeApkStartAdb,
} from '../apps/tigeriq-core/apkstart-adb.mjs';

test('assertEmulatorSerial rejects physical device serials and accepts emulator-*', () => {
  assert.equal(assertEmulatorSerial(), APKSTART_DEFAULT_SERIAL);
  assert.equal(assertEmulatorSerial('emulator-5562'), 'emulator-5562');
  assert.throws(() => assertEmulatorSerial('ce0517156834cb3f05'), /APKSTART_REAL_DEVICE_DENIED/);
  assert.throws(() => assertEmulatorSerial('192.168.1.50:5555'), /APKSTART_REAL_DEVICE_DENIED/);
});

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
          runBin: async () => ({ exitCode: 0, timedOut: false, stdout: '0\n', stderr: '' }),
        },
      ),
    /APKSTART_TARGET_NOT_READY_OR_NOT_EMULATOR/,
  );
});

test('executeApkStartAdb uses isolated port 5055 and emulator-5560 for tap, text, launch, logcat', async () => {
  const calls = [];
  const runBin = async (exe, args) => {
    calls.push({ exe, args });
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
    assert.equal(c.args[2], '-s');
    assert.equal(c.args[3], APKSTART_DEFAULT_SERIAL);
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

test('emulator_start passes custom serial to startEmu and ui_dump fails on ERROR output', async () => {
  let startedSerial = null;
  let booted = false;
  const runBin = async (exe, args) => {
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

test('auto-recovers isolated 5055 ADB server and emulator when initial probe times out', async () => {
  const calls = [];
  let recovered = false;
  const runBin = async (exe, args) => {
    calls.push(args);
    if (args.includes('ro.kernel.qemu')) {
      return recovered
        ? { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' }
        : { exitCode: 124, timedOut: true, stdout: '', stderr: '' };
    }
    if (args.includes('sys.boot_completed')) {
      return recovered
        ? { exitCode: 0, timedOut: false, stdout: '1\n', stderr: '' }
        : { exitCode: 1, timedOut: false, stdout: '', stderr: '' };
    }
    if (args.includes('packages')) {
      return { exitCode: 0, timedOut: false, stdout: 'package:com.bookmark.money\n', stderr: '' };
    }
    return { exitCode: 0, timedOut: false, stdout: '', stderr: '' };
  };
  const res = await executeApkStartAdb(
    { action: 'list_packages' },
    {
      runBin,
      startEmu: () => {
        recovered = true;
        return 43210;
      },
      sleep: async () => {},
    },
  );
  assert.ok(calls.some((a) => a[0] === '-P' && a[1] === String(APKSTART_ADB_PORT) && a[2] === 'kill-server'));
  assert.ok(calls.some((a) => a[0] === '-P' && a[1] === String(APKSTART_ADB_PORT) && a[2] === 'start-server'));
  assert.deepEqual(res.packages, ['com.bookmark.money']);
});
