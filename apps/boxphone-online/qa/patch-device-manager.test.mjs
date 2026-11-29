import test from 'node:test';
import assert from 'node:assert/strict';
import {boxPhoneUsbTargetDeclaration,removeAdbPermissionMutationBlock} from './patch-device-manager.mjs';

const start='            if (type == "wifi" && Store.Settings.LanAuto)';
const end='            ChooseTransport(d);';

test('removes the exact ADB permission mutation block and preserves transport selection',()=>{
  const source=[
    '    async void Connect(string addr) {',
    start,
    '                SetGlobal("adb_allowed_connection_time", 0);',
    '                Store.Settings.AutoPersistKey = false;',
    end,
    '                RegisterDevice(d);',
    '    }'
  ].join('\n');
  const output=removeAdbPermissionMutationBlock(source);
  assert.ok(!output.toLowerCase().includes('adb_allowed_connection_time'));
  assert.ok(output.includes(end));
  assert.ok(output.includes('RegisterDevice(d);'));
});

test('fails closed if the ADB permission mutation is outside the removed range',()=>{
  const source=[
    '    SetGlobal("adb_allowed_connection_time", 0);',
    start,
    '                if (Store.Settings.LanAuto) DiscoverLan();',
    end
  ].join('\n');
  assert.throws(()=>removeAdbPermissionMutationBlock(source),{message:'ADB_MUTATION_NOT_IN_REMOVED_BLOCK'});
});

test('fails closed if the exact source anchors are missing or duplicated',()=>{
  assert.throws(()=>removeAdbPermissionMutationBlock('no upstream anchors'),{message:'PATCH_RANGE_MISMATCH'});
  const duplicate=[start,'x',end,start,'y',end].join('\n');
  assert.throws(()=>removeAdbPermissionMutationBlock(duplicate),{message:'PATCH_RANGE_MISMATCH'});
});

test('fails closed if the removed range does not contain the required ADB mutation marker',()=>{
  const source=[start,'                Store.Settings.LanAuto = false;',end].join('\n');
  assert.throws(()=>removeAdbPermissionMutationBlock(source),{message:'ADB_MUTATION_NOT_IN_REMOVED_BLOCK'});
});

test('emits a correctly anchored C# USB serial regex with one backslash per anchor',()=>{
  assert.equal(boxPhoneUsbTargetDeclaration(),String.raw`    readonly string? boxPhoneUsbAddr = SingleAddr;
    bool BoxPhoneUsbTarget(string addr) =>
        boxPhoneUsbAddr != null && Regex.IsMatch(boxPhoneUsbAddr, @"\A[A-Za-z0-9]{6,64}\z") &&
        !AdbClient.IsWifiSerial(boxPhoneUsbAddr) &&
        string.Equals(addr, boxPhoneUsbAddr, StringComparison.Ordinal);`)+ '\n');
});
