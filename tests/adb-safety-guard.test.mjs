import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAdbCommandAllowed } from '../apps/tigeriq-core/adb-safety-guard.mjs';

test('ADB Safety Guard (#504): denies disruptive ADB, USB/PnP, keystore, and mass-reconnect commands by default', () => {
  const denied = [
    'adb kill-server',
    'adb start-server',
    'adb reconnect offline',
    'adb -s ce0216024c10d33405 reboot',
    'pnputil /restart-device "USB\\VID_04E8&PID_6860&ADB\\B&10A1B5A0&2&0003"',
    'Disable-PnpDevice -InstanceId USB\\VID_04E8 -Confirm:$false',
    'rm -f ~/.android/adbkey',
    'adb shell settings put global adb_enabled 0',
    'adb -s ce0216024c10d33405 install foo.apk',
    'taskkill /F /IM adb.exe',
  ];
  for (const cmd of denied) {
    assert.throws(() => assertAdbCommandAllowed(cmd), /ADB_SAFETY_GUARD:/, `Expected deny for: ${cmd}`);
  }
});

test('ADB Safety Guard (#504): allows read-only ADB inspection commands', () => {
  const allowed = [
    'D:\\TigerIQ\\Tools\\Android\\platform-tools\\adb.exe devices -l',
    'adb -s ce0216024c10d33405 get-state',
    'adb -s ce0216024c10d33405 shell echo OK',
    'adb -s ce0216024c10d33405 shell df -k /data/local/tmp',
    'adb -s ce0216024c10d33405 shell sha256sum /data/local/tmp/model.gguf',
  ];
  for (const cmd of allowed) {
    const res = assertAdbCommandAllowed(cmd);
    assert.equal(res.allowed, true);
  }
});

test('ADB Safety Guard (#504): single-device exception requires explicit Owner approval, screenVerified, baseline, and rollbackPlan', () => {
  assert.throws(
    () => assertAdbCommandAllowed('adb -s ce0216024c10d33405 reboot', { ownerApproved: true, singleDeviceSerial: 'ce0216024c10d33405' }),
    /ADB_SAFETY_GUARD:/,
  );
  const ok = assertAdbCommandAllowed('adb -s ce0216024c10d33405 reboot', {
    ownerApproved: true,
    singleDeviceSerial: 'ce0216024c10d33405',
    screenVerified: true,
    preBaseline: { state: 'device' },
    rollbackPlan: 'physical_restore',
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.reason, 'OWNER_SINGLE_DEVICE_EXCEPTION');
});
