// QA only: exercise the actual local parent/child lifecycle; no Google login or devices.
using System;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using ControlPhone;
if(args.Length!=2)throw new Exception("ARGS_REQUIRED");
using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(15));
var pipeName="TigerIQ.BoxPhone."+Guid.NewGuid().ToString("N");
var key=new byte[32];
System.Security.Cryptography.RandomNumberGenerator.Fill(key);
var host=await BoxPhoneWebHost.StartAsync(args[0],args[1],pipeName,key,"fixture-s7","fixture.apps.googleusercontent.com",0,cts.Token);
System.Security.Cryptography.CryptographicOperations.ZeroMemory(key);
int port=host.Port;
using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false});
http.Timeout=TimeSpan.FromSeconds(3);
async Task<HttpResponseMessage> Request(HttpMethod method,string path){
    using var req=new HttpRequestMessage(method,"http://127.0.0.1:"+port+path);
    req.Headers.Host="boxphone.tigeriq.io.vn";
    return await http.SendAsync(req,cts.Token);
}
try{
    using var login=await Request(HttpMethod.Get,"/");
    if(login.StatusCode!=HttpStatusCode.SeeOther||login.Headers.Location?.OriginalString!="/__auth/google")throw new Exception("AUTH_REDIRECT_FAILED");
    using var frame=await Request(HttpMethod.Post,"/api/frame");
    if(frame.StatusCode!=HttpStatusCode.Forbidden)throw new Exception("UNAUTH_CAPTURE_FAILED");
    Console.WriteLine("HOST_AUTH_GATE_PASS");
}finally{await host.DisposeAsync();}
try{using var response=await Request(HttpMethod.Get,"/");throw new Exception("HOST_STILL_LISTENING");}
catch(HttpRequestException){Console.WriteLine("PARENT_EOF_SHUTDOWN_PASS");}
