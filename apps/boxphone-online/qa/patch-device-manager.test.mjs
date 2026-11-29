import test from 'node:test';
import assert from 'node:assert/strict';
import {boxPhoneUsbTargetDeclaration,removeAdbPermissionMutationBlock,replaceExpectedCount} from './patch-device-manager.mjs';

const xwMutation='        try { await AdbClient.ShellAsync(xw, "settings put global adb_allowed_connection_time 0", 8000); } catch { }';
const lanStart='            if (type == "wifi" && Store.Settings.LanAuto)';
const lanEnd='            ChooseTransport(d);';
const api30Mutation='                        try { await AdbClient.ShellAsync(addr, "[ \\"$(settings get global adb_allowed_connection_time)\\" = 0 ] || settings put global adb_allowed_connection_time 0", 10000); } catch { }';

function realisticSource({api30Inside=true,includeXw=true,duplicateLanStart=false,duplicateLanEnd=false}={}){
  return [
    'static async Task<string> FixKeyViaXwdbAsync(string xw){',
    ...(includeXw?[xwMutation]:[]),
    '}',
    'async Task ProbeAsync(string addr){',
    '    if (!d.Root || !Store.Settings.AutoPersistKey) return;',
    lanStart,
    '                _ = Task.Run(async () => {',
    '                    if (Store.Settings.LanAuto) await PrepareLanAsync(d, addr);',
    '                });',
    ...(api30Inside?['                    if (d.Sdk >= 30)',api30Mutation]:[]),
    ...(duplicateLanStart?[lanStart]:[]),
    lanEnd,
    ...(duplicateLanEnd?[lanEnd]:[]),
    '            RefreshInfo(d);',
    '}'
  ].join('\n');
}

test('removes the exact API30 and xwdb ADB permission mutations while preserving transport selection',()=>{
  const output=removeAdbPermissionMutationBlock(realisticSource());
  assert.ok(!output.includes('settings put global adb_allowed_connection_time'));
  assert.ok(output.includes('BoxPhone: xwdb authorization mutation disabled.'));
  assert.ok(output.includes(lanEnd));
  assert.ok(output.includes('RefreshInfo(d);'));
});

test('fails closed if the API30 mutation is outside the removed startup block',()=>{
  assert.throws(()=>removeAdbPermissionMutationBlock(realisticSource({api30Inside:false}).replace(lanStart,api30Mutation+'\n'+lanStart)),{message:'API30_ADB_MUTATION_NOT_IN_REMOVED_BLOCK'});
});

test('fails closed if the exact xwdb mutation anchor is missing',()=>{
  assert.throws(()=>removeAdbPermissionMutationBlock(realisticSource({includeXw:false})),{message:'XWDB_ADB_MUTATION_ANCHOR_MISMATCH'});
});

test('fails closed if the LAN block is missing or duplicated',()=>{
  const missing=realisticSource().replace(lanStart,'');
  assert.throws(()=>removeAdbPermissionMutationBlock(missing),{message:'LAN_BLOCK_RANGE_MISMATCH'});
  assert.throws(()=>removeAdbPermissionMutationBlock(realisticSource({duplicateLanStart:true})),{message:'LAN_BLOCK_RANGE_MISMATCH'});
  assert.throws(()=>removeAdbPermissionMutationBlock(realisticSource({duplicateLanEnd:true})),{message:'LAN_BLOCK_RANGE_MISMATCH'});
});

test('fails closed if the removed LAN block does not contain the API30 mutation',()=>{
  const source=realisticSource().replace(api30Mutation,'');
  assert.throws(()=>removeAdbPermissionMutationBlock(source),{message:'API30_ADB_MUTATION_NOT_IN_REMOVED_BLOCK'});
});

test('emits a correctly anchored C# USB serial regex with one backslash per anchor',()=>{
  assert.equal(boxPhoneUsbTargetDeclaration(),[
    '    readonly string? boxPhoneUsbAddr = SingleAddr;',
    '    bool BoxPhoneUsbTarget(string addr) =>',
    '        boxPhoneUsbAddr != null && Regex.IsMatch(boxPhoneUsbAddr, @"\\A[A-Za-z0-9]{6,64}\\z") &&',
    '        !AdbClient.IsWifiSerial(boxPhoneUsbAddr) &&',
    '        string.Equals(addr, boxPhoneUsbAddr, StringComparison.Ordinal);'
  ].join('\n')+'\n');
});

test('replaces both PowerOn settings only when the pinned upstream count is exactly two',()=>{
  assert.equal(replaceExpectedCount('PowerOn = a; PowerOn = b;','PowerOn =','PowerOn = false;',2),'PowerOn = false; a; PowerOn = false; b;');
  assert.throws(()=>replaceExpectedCount('PowerOn = a;','PowerOn =','PowerOn = false;',2),{message:'PATCH_ANCHOR_COUNT_MISMATCH'});
  assert.throws(()=>replaceExpectedCount('PowerOn = a; PowerOn = b; PowerOn = c;','PowerOn =','PowerOn = false;',2),{message:'PATCH_ANCHOR_COUNT_MISMATCH'});
});
