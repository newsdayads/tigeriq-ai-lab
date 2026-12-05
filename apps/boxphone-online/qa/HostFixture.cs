// QA only: real parent/child lifecycle with a locked, hash-verified test package.
// No device, actual OAuth login, trusted release manifest or production route.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using ControlPhone;
if(args.Length!=1)throw new Exception("PACKAGE_ROOT_REQUIRED");
var root=Path.GetFullPath(args[0]);
var paths=new[]{"node/node.exe","apps/boxphone-online/local-host.mjs",
    "apps/boxphone-online/server.mjs","apps/boxphone-online/owner-auth.mjs",
    "apps/boxphone-online/native-pipe.mjs","apps/boxphone-online/input-controller.mjs",
    "apps/boxphone-online/window-scope.mjs","apps/boxphone-online/request-preflight.mjs",
    "apps/boxphone-online/web-ui.mjs","apps/phonebox-web/google-oauth.mjs"};
var pins=new Dictionary<string,string>(StringComparer.Ordinal);
foreach(var p in paths)pins.Add(p,Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(root,p)))));
// Self-derived pins are ONLY suitable for this isolated fixture; release
// provisioning must independently pin the authorized package.
var plan=new BoxPhoneActivationPlan(root,"FIXTURES7001","1234567890abcdef","fixture.apps.googleusercontent.com",0,pins);
using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(15));
var pipeName="TigerIQ.BoxPhone."+Guid.NewGuid().ToString("N");
var key=RandomNumberGenerator.GetBytes(32);
int port=0;
using(var package=plan.AcquirePackage())
{
    // Poison this fixture process only, never the machine or installed app.
    var names=new[]{"NODE_TLS_REJECT_UNAUTHORIZED","NODE_OPTIONS","NODE_PATH","NODE_EXTRA_CA_CERTS",
        "NODE_USE_SYSTEM_CA","NODE_USE_ENV_PROXY","HTTPS_PROXY","SSL_CERT_FILE","BOXPHONE_FIXTURE_SECRET"};
    var prior=names.ToDictionary(n=>n,n=>Environment.GetEnvironmentVariable(n));
    try
    {
        foreach(var n in names)Environment.SetEnvironmentVariable(n,n=="NODE_TLS_REJECT_UNAUTHORIZED"?"0":"fixture-poison");
        var start=BoxPhoneWebHost.CreateStartInfo(plan.NodeExe,plan.Script);
        if(start.Environment.Count!=2||!start.Environment.ContainsKey("SystemRoot")||!start.Environment.ContainsKey("WINDIR"))
            throw new Exception("HOST_ENV_ALLOWLIST_FAILED");
        // Probe the actual child environment through the same process builder.
        // Only this QA process changes arguments; the application never exposes them.
        start.ArgumentList.Clear();
        start.ArgumentList.Add("-e");
        start.ArgumentList.Add("console.log(JSON.stringify({keys:Object.keys(process.env).filter(k=>/NODE_|PROXY|SSL_CERT|BOXPHONE_FIXTURE_SECRET/i.test(k)),root:!!process.env.SystemRoot}))");
        using var probe=Process.Start(start)??throw new Exception("PROBE_FAILED");
        probe.StandardInput.Close();
        var line=await probe.StandardOutput.ReadLineAsync(cts.Token);
        await probe.WaitForExitAsync(cts.Token);
        if(probe.ExitCode!=0||line==null)throw new Exception("PROBE_EXIT_FAILED");
        using var json=JsonDocument.Parse(line);
        if(json.RootElement.GetProperty("keys").GetArrayLength()!=0||!json.RootElement.GetProperty("root").GetBoolean())
            throw new Exception("CHILD_ENV_INHERITED");
        Console.WriteLine("CHILD_ENV_ISOLATION_PASS");
    }
    finally{foreach(var pair in prior)Environment.SetEnvironmentVariable(pair.Key,pair.Value);}
    BoxPhoneWebHost host;
    try{host=await BoxPhoneWebHost.StartAsync(plan.NodeExe,plan.Script,pipeName,key,plan.DeviceId,plan.GoogleClientId,plan.Port,cts.Token);}
    finally{CryptographicOperations.ZeroMemory(key);}
    port=host.Port;
    try
    {
        Console.WriteLine("LOCKED_NODE_START_PASS");
        using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false});
        http.Timeout=TimeSpan.FromSeconds(3);
        async Task<HttpResponseMessage> Request(HttpMethod method,string path){
            using var req=new HttpRequestMessage(method,"http://127.0.0.1:"+port+path);
            req.Headers.Host="boxphone.tigeriq.io.vn";
            return await http.SendAsync(req,cts.Token);
        }
        using var login=await Request(HttpMethod.Get,"/");
        if(login.StatusCode!=HttpStatusCode.SeeOther||login.Headers.Location?.OriginalString!="/__auth/google")throw new Exception("AUTH_REDIRECT_FAILED");
        using var frame=await Request(HttpMethod.Post,"/api/frame");
        if(frame.StatusCode!=HttpStatusCode.Forbidden)throw new Exception("UNAUTH_CAPTURE_FAILED");
        Console.WriteLine("HOST_AUTH_GATE_PASS");
        try{using var writer=new FileStream(plan.Script,FileMode.Open,FileAccess.Write,FileShare.ReadWrite);throw new Exception("LIVE_PACKAGE_WRITABLE");}
        catch(IOException){Console.WriteLine("LIVE_PACKAGE_WRITE_DENIED_PASS");}
    }
    finally{await host.DisposeAsync();}
    using var client=new HttpClient(new HttpClientHandler{UseProxy=false});
    client.Timeout=TimeSpan.FromSeconds(3);
    try{using var response=await client.GetAsync("http://127.0.0.1:"+port+"/",cts.Token);throw new Exception("HOST_STILL_LISTENING");}
    catch(HttpRequestException){Console.WriteLine("PARENT_EOF_SHUTDOWN_PASS");}
}
using(var writer=new FileStream(plan.Script,FileMode.Open,FileAccess.Write,FileShare.ReadWrite)){}
Console.WriteLine("PACKAGE_RELEASE_PASS");
