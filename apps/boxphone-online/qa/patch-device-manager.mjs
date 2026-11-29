import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Only for the isolated BoxPhone candidate based on upstream v2.2.5.
// Never modify the installed application or relax ADB authorization.
const expected='f31d8c05c42af0a3d70e334d71f75a487abcb3f0';
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export function removeAdbPermissionMutationBlock(input){
  if(typeof input!=='string')throw Error('PATCH_SOURCE_INVALID');
  const xwMutation='        try { await AdbClient.ShellAsync(xw, "settings put global adb_allowed_connection_time 0", 8000); } catch { }';
  if(input.split(xwMutation).length!==2)throw Error('XWDB_ADB_MUTATION_ANCHOR_MISMATCH');
  let source=input.replace(xwMutation,'        // BoxPhone: xwdb authorization mutation disabled.');
  const start='            if (type == "wifi" && Store.Settings.LanAuto)';
  const end='            ChooseTransport(d);';
  const a=source.indexOf(start),b=source.indexOf(end,a);
  if(a<0||b<a||source.split(start).length!==2||source.split(end).length!==2)throw Error('LAN_BLOCK_RANGE_MISMATCH');
  const removed=source.slice(a,b);
  if(!removed.includes('settings put global adb_allowed_connection_time'))
    throw Error('API30_ADB_MUTATION_NOT_IN_REMOVED_BLOCK');
  source=source.slice(0,a)+source.slice(b);
  if(source.includes('settings put global adb_allowed_connection_time'))
    throw Error('ADB_MUTATION_REMAINS');
  return source;
}
export function replaceExpectedCount(input,from,to,expectedCount){
  if(typeof input!=='string'||typeof from!=='string'||!from||!Number.isSafeInteger(expectedCount)||expectedCount<0||
     input.split(from).length-1!==expectedCount)throw Error('PATCH_ANCHOR_COUNT_MISMATCH');
  return input.split(from).join(to);
}
export function boxPhoneUsbTargetDeclaration(){
  return String.raw`    readonly string? boxPhoneUsbAddr = SingleAddr;
    bool BoxPhoneUsbTarget(string addr) =>
        boxPhoneUsbAddr != null && Regex.IsMatch(boxPhoneUsbAddr, @"\A[A-Za-z0-9]{6,64}\z") &&
        !AdbClient.IsWifiSerial(boxPhoneUsbAddr) &&
        string.Equals(addr, boxPhoneUsbAddr, StringComparison.Ordinal);
`;
}
export function patchDeviceManager(bytes){
  if(!Buffer.isBuffer(bytes)||hash(bytes)!==expected)throw Error('UPSTREAM_BLOB_MISMATCH');
  let source=bytes.toString('utf8');
  const replace=(from,to)=>{
    if(source.split(from).length!==2)throw Error('PATCH_ANCHOR_MISMATCH');
    source=source.replace(from,()=>to);
  };
  source=removeAdbPermissionMutationBlock(source);
  replace('    readonly Dispatcher ui;',`    readonly Dispatcher ui;\n${boxPhoneUsbTargetDeclaration()}`);
  replace('    public void Start()\n    {',`    public void Start()
    {
        if (boxPhoneUsbAddr == null || !BoxPhoneUsbTarget(boxPhoneUsbAddr))
            throw new InvalidOperationException("BOXPHONE_SINGLE_USB_REQUIRED");`);
  replace('        if (SingleAddr != null) list = list.Where(x => IsSingleTarget(x.Addr)).ToList();',
    `        // Exact, unique, already-authorized USB transport; never heal or attach recovery.
        list = list.Where(x => BoxPhoneUsbTarget(x.Addr) && x.State == "device").ToList();
        if (list.Count != 1) list = [];`);
  replace('    async Task ProbeAsync(string addr)\n    {','    async Task ProbeAsync(string addr)\n    {\n        if (!BoxPhoneUsbTarget(addr)) return;');
  replace('            var hwId = ResolveId(', `            // Reject unexpected SDK/model/root before any device registration or automatic action.
            if (type != "usb" || !BoxPhoneUsbTarget(addr) ||
                !int.TryParse(lines.ElementAtOrDefault(4), out var boxSdk) || boxSdk is not (26 or 27) ||
                !(lines.ElementAtOrDefault(1)?.StartsWith("SM-G930", StringComparison.OrdinalIgnoreCase) == true ||
                  lines.ElementAtOrDefault(1)?.StartsWith("SM-G935", StringComparison.OrdinalIgnoreCase) == true) ||
                !lines.Contains("SU=") || !lines.Contains("UID=2000") || !lines.Contains("BOOT=1")) return;
            var hwId = ResolveId(`);
  // Remove the entire automatic privilege persistence, LAN, autoboot, keyboard
  // and power-setting block from this candidate, even if config changes.

  replace('    public static async Task<string> HealViaXwdbAsync(string usbAddr, string xw, string? expectAid)\n    {','    public static async Task<string> HealViaXwdbAsync(string usbAddr, string xw, string? expectAid)\n    {\n        if (SingleAddr != null) return "BOXPHONE_XWDB_DISABLED";');
  replace('    bool TryHealViaXwdb(string addr)\n    {','    bool TryHealViaXwdb(string addr)\n    {\n        if (boxPhoneUsbAddr != null) return false;');
  replace('        infoTimer.Start(); wifiTimer.Start();','        infoTimer.Start(); // no WiFi reconnect or LAN discovery timer');
  replace('        if (Store.Settings.LanAuto) _ = Task.Delay(4000).ContinueWith(_ => ui.BeginInvoke(() => _ = LanDiscoverAsync()), TaskScheduler.Default);','        // no automatic LAN discovery');
  source=replaceExpectedCount(source,'PowerOn = s.PowerOnConnect','PowerOn = false',2);
  replace('if (Store.Settings.ScreenOffOnConnect) { await Task.Delay(600); sess.Send(ControlMessages.DisplayPower(false)); }','// no automatic display power change');
  return source;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==4||process.argv[2]===process.argv[3])throw Error('USE_DISTINCT_INPUT_OUTPUT');
  const output=patchDeviceManager(readFileSync(process.argv[2]));
  writeFileSync(process.argv[3],output,{flag:'wx'});
}
