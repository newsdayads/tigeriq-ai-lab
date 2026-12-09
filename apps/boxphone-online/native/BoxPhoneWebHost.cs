// GH-5833: trusted local parent for the loopback web child. Not a remote API.
using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ControlPhone;

internal sealed class BoxPhoneWebHost : IAsyncDisposable
{
    private readonly Process child;
    private int disposed;
    internal int Port {get;}
    private BoxPhoneWebHost(Process child,int port){this.child=child;Port=port;}

    // Only the locally verified package composition root may supply executable
    // and script paths; neither path comes from a browser or phone request.
    internal static async Task<BoxPhoneWebHost> StartAsync(string nodeExe,string scriptPath,
        string pipeName,byte[] capability,string approvedDeviceId,string clientId,int port,
        CancellationToken cancellationToken)
    {
        if(!Path.IsPathFullyQualified(nodeExe)||!File.Exists(nodeExe)||
           !Path.IsPathFullyQualified(scriptPath)||!File.Exists(scriptPath)||
           !string.Equals(Path.GetFileName(scriptPath),"local-host.mjs",StringComparison.OrdinalIgnoreCase)||
           capability.Length!=32||string.IsNullOrWhiteSpace(approvedDeviceId)||
           !Regex.IsMatch(pipeName,@"\ATigerIQ\.BoxPhone\.[a-f0-9]{32}\z")||
           !Regex.IsMatch(clientId,@"\A[A-Za-z0-9_-]+\.apps\.googleusercontent\.com\z")||
           port<0||port>65535)throw new InvalidOperationException("HOST_CONFIG_DENIED");
        var start=CreateStartInfo(nodeExe,scriptPath);
        var child=Process.Start(start)??throw new InvalidOperationException("HOST_START_FAILED");
        // Drain diagnostics without retaining secrets, screen content or payloads.
        child.ErrorDataReceived+=(_,_)=>{};
        child.BeginErrorReadLine();
        try
        {
            using var deadline=CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            deadline.CancelAfter(TimeSpan.FromSeconds(8));
            var line=JsonSerializer.Serialize(new {pipeName,capability=Convert.ToHexString(capability).ToLowerInvariant(),approvedDeviceId,clientId,port});
            await child.StandardInput.WriteLineAsync(line.AsMemory(),deadline.Token);
            await child.StandardInput.FlushAsync(deadline.Token);
            line=string.Empty;
            var ready=await child.StandardOutput.ReadLineAsync(deadline.Token);
            if(ready==null||!ready.StartsWith("READY ",StringComparison.Ordinal)||
               !int.TryParse(ready.AsSpan(6),out int actual)||actual<1||actual>65535||
               (port!=0&&actual!=port)||child.HasExited)throw new InvalidOperationException("HOST_NOT_READY");
            return new BoxPhoneWebHost(child,actual);
        }
        catch{await StopAsync(child);throw;}
    }

    // Absolute executable and script; no inherited runtime flags, proxy settings,
    // CA overrides, credentials or PATH search from the invoking process.
    internal static ProcessStartInfo CreateStartInfo(string nodeExe,string scriptPath)
    {
        var windows=Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        if(!OperatingSystem.IsWindows()||!Path.IsPathFullyQualified(windows))
            throw new InvalidOperationException("HOST_OS_DENIED");
        var start=new ProcessStartInfo(nodeExe){
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true,
            WorkingDirectory=Path.GetDirectoryName(scriptPath)!
        };
        start.ArgumentList.Add(scriptPath);
        start.Environment.Clear();
        start.Environment["SystemRoot"]=windows;
        start.Environment["WINDIR"]=windows;
        return start;
    }

    internal Task WaitForExitAsync()=>child.WaitForExitAsync();
    private static async Task StopAsync(Process p)
    {
        try{p.StandardInput.Close();}catch{}
        try{
            if(!p.HasExited){
                using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(3));
                try{await p.WaitForExitAsync(deadline.Token);}
                catch(OperationCanceledException){if(!p.HasExited)p.Kill();await p.WaitForExitAsync();}
            }
        }finally{p.Dispose();}
    }
    public async ValueTask DisposeAsync()
    {
        if(Interlocked.Exchange(ref disposed,1)==0)await StopAsync(child);
    }
}
