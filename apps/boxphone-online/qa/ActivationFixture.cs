using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using ControlPhone;
if(args.Length!=1)throw new Exception("STAGE_REQUIRED");
var root=Path.Combine(Path.GetFullPath(args[0]),"activation-fixture-"+Guid.NewGuid().ToString("N"));
var files=new[]{
    "node/node.exe","apps/boxphone-online/local-host.mjs","apps/boxphone-online/server.mjs",
    "apps/boxphone-online/owner-auth.mjs","apps/boxphone-online/native-pipe.mjs",
    "apps/boxphone-online/input-controller.mjs","apps/boxphone-online/window-scope.mjs",
    "apps/boxphone-online/request-preflight.mjs","apps/boxphone-online/web-ui.mjs",
    "apps/phonebox-web/google-oauth.mjs"
};
var pins=new Dictionary<string,string>(StringComparer.Ordinal);
string P(string f)=>Path.Combine(root,f.Replace('/',Path.DirectorySeparatorChar));
foreach(var f in files){
    Directory.CreateDirectory(Path.GetDirectoryName(P(f))!);
    File.WriteAllText(P(f),"synthetic fixture "+f);
    pins.Add(f,Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(P(f)))));
}
const string dev="TESTS70001",aid="1234567890abcdef",client="fixture.apps.googleusercontent.com";
int count=0;
void Check(bool b,string name){if(!b)throw new Exception("FAIL "+name);count++;Console.WriteLine("PASS "+name);}
void Denied(Action run,string name){try{run();}catch(Exception e) when(e is InvalidOperationException or IOException){Check(true,name);return;}throw new Exception("FAIL "+name);}
BoxPhoneActivationPlan Plan(string id=dev,string android=aid,int port=0,IReadOnlyDictionary<string,string>? map=null)=>
    new(root,id,android,client,port,map??pins);
var plan=Plan();
plan.VerifyPackage();Check(true,"all ten pinned synthetic files accepted");
Check(plan.MatchesDevice(dev,dev,aid.ToUpperInvariant()),"exact identity accepted");
Check(!plan.MatchesDevice(dev,dev,"1234567890abcdee"),"substituted Android ID denied");
Check(!plan.MatchesDevice(dev,dev+"@t2",aid)&&!plan.MatchesDevice("OTHER0001",dev,aid),"transport or device mismatch denied");
Denied(()=>Plan("127.0.0.1:5555"),"network target denied");
Denied(()=>Plan(android:""),"missing Android identity denied");
Denied(()=>Plan(port:65536),"invalid port denied");
var partial=new Dictionary<string,string>(pins);partial.Remove(files[2]);Denied(()=>Plan(map:partial),"incomplete pin set denied");
var extra=new Dictionary<string,string>(pins);extra.Add("extra.mjs",new string('a',64));Denied(()=>Plan(map:extra),"unexpected pin denied");
var original=File.ReadAllBytes(P(files[2]));File.AppendAllText(P(files[2]),"tampered");Denied(plan.VerifyPackage,"changed module denied");
File.WriteAllBytes(P(files[2]),original);File.AppendAllText(P(files[0]),"tampered");Denied(plan.VerifyPackage,"changed executable denied");
File.WriteAllText(P(files[0]),"synthetic fixture "+files[0]);File.Delete(P(files[9]));Denied(plan.VerifyPackage,"missing transitive import denied");
File.WriteAllText(P(files[9]),"synthetic fixture "+files[9]);plan.VerifyPackage();Check(true,"restored package verified");
// Regression: verification alone must not leave the module writable before launch.
using(var package=plan.AcquirePackage())
{
    Denied(()=>File.AppendAllText(P(files[2]),"late tamper"),"verified module write blocked during lease");
    Denied(()=>File.Delete(P(files[0])),"verified executable delete blocked during lease");
    Denied(()=>File.Move(P(files[9]),P(files[9])+".old"),"verified import rename blocked during lease");
    Denied(()=>Directory.Move(Path.GetDirectoryName(P(files[2]))!,Path.GetDirectoryName(P(files[2]))!+".old"),"module directory rename blocked during lease");
    Check(File.ReadAllBytes(P(files[2])).AsSpan().SequenceEqual(original),"verified content remains readable");
}
File.AppendAllText(P(files[2]),"released");File.WriteAllBytes(P(files[2]),original);
Check(true,"lease releases handles after shutdown");
using(var writer=new FileStream(P(files[2]),FileMode.Open,FileAccess.Write,FileShare.ReadWrite))
    Denied(()=>{using var p=plan.AcquirePackage();},"existing writer denies activation");
File.WriteAllBytes(P(files[2]),original);
using(var package=plan.AcquirePackage())Check(true,"partial acquisition failure releases locks");
Console.WriteLine("PASS_TOTAL="+count);
