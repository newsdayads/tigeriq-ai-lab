// GH-5833: local composition hook, never invoked by HTTP or automatic startup.
using System;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;

namespace ControlPhone;
public partial class MainWindow
{
    private BoxPhoneWebHost? boxPhoneHost;
    private bool boxPhoneHostStarting;
    // Caller must verify package provenance, approved device, OAuth origin and
    // applicable exclusive writer before invoking this local activation hook.
    internal async Task<int> StartBoxPhoneOnlineAsync(string nodeExe,string verifiedScriptPath,
        string locallyApprovedDeviceId,string googleClientId,int port,CancellationToken ct)
    {
        if(!Dispatcher.CheckAccess()||boxPhoneHostStarting||boxPhoneHost!=null||boxPhoneBridge!=null||
           !BoxPhoneTarget(locallyApprovedDeviceId,out _,out _))
            throw new InvalidOperationException("HOST_SCOPE_DENIED");
        boxPhoneHostStarting=true;
        var capability=RandomNumberGenerator.GetBytes(32);
        var pipeName="TigerIQ.BoxPhone."+Guid.NewGuid().ToString("N");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(ct);
        void OnClosed(object? s,EventArgs e)=>lifetime.Cancel();
        Closed+=OnClosed;
        try
        {
            StartBoxPhoneBridge(pipeName,capability,locallyApprovedDeviceId);
            var host=await BoxPhoneWebHost.StartAsync(nodeExe,verifiedScriptPath,pipeName,capability,
                locallyApprovedDeviceId,googleClientId,port,lifetime.Token);
            if(lifetime.IsCancellationRequested||!IsLoaded||!BoxPhoneTarget(locallyApprovedDeviceId,out _,out _))
            {await host.DisposeAsync();throw new InvalidOperationException("HOST_SCOPE_CHANGED");}
            boxPhoneHost=host;
            Closed+=async (_,_)=>await StopBoxPhoneOnlineAsync();
            _=ObserveBoxPhoneHostAsync(host);
            return host.Port;
        }
        catch{await StopBoxPhoneBridgeAsync();throw;}
        finally{Closed-=OnClosed;CryptographicOperations.ZeroMemory(capability);boxPhoneHostStarting=false;}
    }
    private async Task ObserveBoxPhoneHostAsync(BoxPhoneWebHost host)
    {
        try{await host.WaitForExitAsync();}
        catch{}
        if(ReferenceEquals(boxPhoneHost,host))await StopBoxPhoneOnlineAsync();
    }
    internal async Task StopBoxPhoneOnlineAsync()
    {
        if(!Dispatcher.CheckAccess())throw new InvalidOperationException("DISPATCHER_REQUIRED");
        var host=boxPhoneHost;boxPhoneHost=null;
        await StopBoxPhoneBridgeAsync();
        if(host!=null)await host.DisposeAsync();
    }
}
