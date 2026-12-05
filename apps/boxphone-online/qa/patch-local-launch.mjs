import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function source(bytes,expected){
  if(!Buffer.isBuffer(bytes)||blob(bytes)!==expected)throw Error('UPSTREAM_BLOB_MISMATCH');
  return bytes.toString('utf8');
}
function one(s,a,b){if(s.split(a).length!==2)throw Error('PATCH_ANCHOR_MISMATCH');return s.replace(a,()=>b);}
export function patchApp(bytes){
  let s=source(bytes,'f8a9d12086135d560f17010726c4ce90e8c40938');
  s=one(s,'    static Mutex? single;','    static Mutex? single;\n    bool boxPhoneStoreLoaded;');
  const start=s.indexOf('        // chỉ chạy 1 bản:'),end=s.indexOf('        main.Show();',start);
  if(start<0||end<start)throw Error('APP_STARTUP_ANCHOR_MISMATCH');
  s=s.slice(0,start)+`        // Candidate-only launch; never disturb or bypass the installed app mutex.
        single = new Mutex(true, "ControlPhone.Native.SingleInstance", out bool first);
        if (!first) { Shutdown(2); return; }
        BoxPhoneLocalLaunch launch;
        try
        {
            if (SelfTest.On) throw new InvalidOperationException("SELFTEST_DENIED");
            launch = BoxPhoneLocalLaunch.Parse(e.Args);
            launch.Plan.VerifyPackage();
            if (System.IO.Directory.Exists(launch.DataDir)) throw new InvalidOperationException("DATA_ALREADY_EXISTS");
            System.IO.Directory.CreateDirectory(launch.DataDir);
            Environment.SetEnvironmentVariable("CP_DATA_DIR", launch.DataDir);
            if (!string.Equals(Store.DataDir, launch.DataDir, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("DATA_SCOPE_DENIED");
            Store.Load();
            if (Store.LoadError != null) throw new InvalidOperationException("DATA_LOAD_DENIED");
            boxPhoneStoreLoaded = true;
            var settings = Store.Settings;
            settings.AutoPersistKey = settings.LanAuto = settings.AutoReconnectWifi = false;
            settings.PowerOnConnect = settings.ScreenOffOnConnect = settings.KillAdbOnExit = false;
            settings.PreferTransport = "usb";
            Store.Ui.SyncOff = true;
            I18n.Init(Store.Ui.Lang);
            Theme.Apply(Store.Ui.Theme);
            base.OnStartup(e);
            var main = new MainWindow(launch.Plan.DeviceId);
            main.ConfigureBoxPhoneLocal(launch.Plan);
            MainWindow = main;
            ShutdownMode = ShutdownMode.OnMainWindowClose;
            main.Show();
        }
        catch { Shutdown(3); }
`+s.slice(end+'        main.Show();'.length);
  s=one(s,'Process.Start(new ProcessStartInfo(Environment.ProcessPath!, "--restart --mode " + modeArgs) { UseShellExecute = false });','throw new InvalidOperationException("BOXPHONE_RESTART_DENIED");');
  s=one(s,'        Store.Flush();\n        Store.FlushUi();','        if (boxPhoneStoreLoaded) { Store.Flush(); Store.FlushUi(); }');
  return s;
}
export function patchWindow(bytes){
  let s=source(bytes,'8af615d8fe449361c3bc9ce1f3fa29f7483cf514');
  const a=s.indexOf('            if (!SelfTest.On)\n            {\n                otherAdbTimer.Tick');
  const b=s.indexOf('            RenderAll();',a);
  if(a<0||b<a)throw Error('OTHER_ADB_ANCHOR_MISMATCH');
  s=s.slice(0,a)+'            // Candidate must never release another ADB server.\n'+s.slice(b);
  const closeStart=s.indexOf('        if (Store.Settings.KillAdbOnExit && !SelfTest.On)');
  const closeEnd=s.indexOf('        closingDone = true;',closeStart);
  if(closeStart<0||closeEnd<closeStart)throw Error('CLOSE_ANCHOR_MISMATCH');
  s=s.slice(0,closeStart)+'        // Never stop the shared ADB server.\n        await Task.Delay(800);\n'+s.slice(closeEnd);
  return s;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==5||process.argv[3]===process.argv[4])throw Error('USE_MODE_AND_DISTINCT_PATHS');
  const fn=({app:patchApp,window:patchWindow})[process.argv[2]];
  if(!fn)throw Error('PATCH_MODE_DENIED');
  writeFileSync(process.argv[4],fn(readFileSync(process.argv[3])),{flag:'wx'});
}
