using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using ControlPhone;
if(args.Length!=1)throw new Exception("STAGE_REQUIRED");
var root=Path.Combine(Path.GetFullPath(args[0]),"local-fixture-"+Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
var package=Path.Combine(root,"web");Directory.CreateDirectory(package);
var conf=Path.Combine(root,"config");Directory.CreateDirectory(conf);
var path=Path.Combine(conf,"boxphone-local.json");
var files=new[]{"node/node.exe","apps/boxphone-online/local-host.mjs","apps/boxphone-online/server.mjs",
"apps/boxphone-online/owner-auth.mjs","apps/boxphone-online/native-pipe.mjs","apps/boxphone-online/input-controller.mjs",
"apps/boxphone-online/window-scope.mjs","apps/boxphone-online/request-preflight.mjs","apps/boxphone-online/web-ui.mjs",
"apps/phonebox-web/google-oauth.mjs"};
var pins=new Dictionary<string,string>(StringComparer.Ordinal);
foreach(var f in files)pins.Add(f,new string('a',64));
var json=JsonSerializer.Serialize(new{schema="boxphone-local-v1",packageRoot=package,deviceId="FIXTURES7001",
androidId="1234567890abcdef",googleClientId="fixture.apps.googleusercontent.com",port=0,sha256=pins});
string[] Write(string content){File.WriteAllText(path,content);return new[]{"--boxphone-local",path,Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path)))};}
int count=0;
void Check(bool ok,string name){if(!ok)throw new Exception("FAIL "+name);count++;Console.WriteLine("PASS "+name);}
void Denied(Action a,string name){try{a();}catch(Exception e) when(e is InvalidOperationException or IOException or JsonException or ArgumentException or KeyNotFoundException){Check(true,name);return;}throw new Exception("FAIL "+name);}
var valid=Write(json);
var a=BoxPhoneLocalLaunch.Parse(valid);var b=BoxPhoneLocalLaunch.Parse(valid);
Check(a.Plan.DeviceId=="FIXTURES7001"&&a.Plan.Port==0,"explicit pinned config parsed");
Check(a.DataDir!=b.DataDir&&Path.GetDirectoryName(a.DataDir)==conf&&!Directory.Exists(a.DataDir),"fresh isolated data path without writing");
Denied(()=>BoxPhoneLocalLaunch.Parse(Array.Empty<string>()),"implicit launch denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(new[]{"--restart",path,valid[2]}),"restart denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(new[]{"--mode","all",valid[2]}),"all mode denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(new[]{"--boxphone-local",path,new string('b',64)}),"wrong config hash denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(new[]{"--boxphone-local","boxphone-local.json",valid[2]}),"relative path denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace("FIXTURES7001","127.0.0.1:5555"))),"network target denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace("\"port\":0","\"port\":0,\"port\":0"))),"duplicate field denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace("\"port\":0","\"port\":0,\"extra\":true"))),"unknown field denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace("boxphone-local-v1","qa-only"))),"QA manifest schema denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace("1234567890abcdef",""))),"missing Android ID denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace("\"port\":0","\"port\":65536"))),"invalid port denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json.Replace(JsonSerializer.Serialize(package),JsonSerializer.Serialize(conf)))),"data and package overlap denied");
Denied(()=>BoxPhoneLocalLaunch.Parse(Write(json+new string(' ',16384))),"oversized config denied");
Console.WriteLine("PASS_TOTAL="+count);
