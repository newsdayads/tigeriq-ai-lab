// GH-5833: local composition hook; never invoked by HTTP or automatic startup.
using System;
using System.ComponentModel;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;

namespace ControlPhone;
public partial class MainWindow
{
    private BoxPhoneWebHost? boxPhoneHost;
    private bool boxPhoneHostStarting,boxPhoneHostStopping;
    private IDisposable? boxPhonePackage;
    private BoxPhoneActivationPlan? boxPhoneActivation;
    // A trusted local caller supplies independently approved hashes, identity,
    // OAuth origin and exclusive writer. No remote activation path exists.
    internal async Task<int> StartBoxPhoneOnlineAsync(BoxPhoneActivationPlan plan,CancellationToken ct)
    {
        if(!Dispatcher.CheckAccess()||boxPhoneHostStarting||boxPhoneHostStopping||boxPhoneHost!=null||boxPhonePackage!=null||
           boxPhoneBridge!=null||boxPhoneActivation!=null||plan==null)
            throw new InvalidOperationException("HOST_SCOPE_DENIED");
        boxPhoneHostStarting=true;
        boxPhoneActivation=plan;
        var capability=RandomNumberGenerator.GetBytes(32);
        var pipeName="TigerIQ.BoxPhone."+Guid.NewGuid().ToString("N");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(ct);
        void OnClosing(object? s,CancelEventArgs e)
        {
            boxPhoneActivation=null;boxPhonePending=null;lifetime.Cancel();
        }
        Closing+=OnClosing;
        IDisposable? package=null;
        try
        {
            if(!BoxPhoneTarget(plan.DeviceId,out _,out _))
                throw new InvalidOperationException("HOST_SCOPE_DENIED");
            package=await Task.Run(plan.AcquirePackage,lifetime.Token);
            lifetime.Token.ThrowIfCancellationRequested();
            if(!BoxPhoneTarget(plan.DeviceId,out _,out _))
                throw new InvalidOperationException("HOST_SCOPE_CHANGED");
            StartBoxPhoneBridge(pipeName,capability,plan.DeviceId);
            var host=await BoxPhoneWebHost.StartAsync(plan.NodeExe,plan.Script,pipeName,capability,
                plan.DeviceId,plan.GoogleClientId,plan.Port,lifetime.Token);
            if(lifetime.IsCancellationRequested||!IsLoaded||!BoxPhoneTarget(plan.DeviceId,out _,out _))
            {await host.DisposeAsync();throw new InvalidOperationException("HOST_SCOPE_CHANGED");}
            boxPhoneHost=host;boxPhonePackage=package;package=null;
            Closing+=RevokeBoxPhoneOnClosing;
            Closed+=OnBoxPhoneClosed;
            _=ObserveBoxPhoneHostAsync(host);
            return host.Port;
        }
        catch{boxPhoneActivation=null;await StopBoxPhoneBridgeAsync();throw;}
        finally{package?.Dispose();Closing-=OnClosing;CryptographicOperations.ZeroMemory(capability);boxPhoneHostStarting=false;}
    }
    private void RevokeBoxPhoneOnClosing(object? sender,CancelEventArgs e)
    {
        // Invalidate the frame and target even before the asynchronous WPF
        // Closing handler finishes. No more capture/input may be accepted.
        boxPhoneActivation=null;boxPhonePending=null;
    }
    private async void OnBoxPhoneClosed(object? sender,EventArgs e)=>await StopBoxPhoneOnlineAsync();
    private async Task ObserveBoxPhoneHostAsync(BoxPhoneWebHost host)
    {
        try{await host.WaitForExitAsync();}
        catch{}
        if(ReferenceEquals(boxPhoneHost,host))await StopBoxPhoneOnlineAsync();
    }
    internal async Task StopBoxPhoneOnlineAsync()
    {
        if(!Dispatcher.CheckAccess())throw new InvalidOperationException("DISPATCHER_REQUIRED");
        boxPhoneActivation=null;boxPhonePending=null;
        Closing-=RevokeBoxPhoneOnClosing;Closed-=OnBoxPhoneClosed;
        if(boxPhoneHostStopping)return;
        boxPhoneHostStopping=true;
        var host=boxPhoneHost;boxPhoneHost=null;
        var package=boxPhonePackage;boxPhonePackage=null;
        try{try{await StopBoxPhoneBridgeAsync();}finally{if(host!=null)await host.DisposeAsync();}}
        finally{package?.Dispose();boxPhoneHostStopping=false;}
    }
}
