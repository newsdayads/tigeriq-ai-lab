// GH-5833: in-process dispatcher integration; explicitly activated only by
// trusted local composition root. No automatic startup or public route.
using System;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;

namespace ControlPhone;

public partial class MainWindow
{
    private BoxPhonePipe? boxPhoneBridge;
    private readonly string boxPhoneGeneration=Guid.NewGuid().ToString("N");
    private readonly string boxPhoneProcessStart=Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString(CultureInfo.InvariantCulture);

    internal void StartBoxPhoneBridge(string pipeName, byte[] capability, string locallyApprovedDeviceId)
    {
        if(!Dispatcher.CheckAccess() || boxPhoneBridge!=null ||
           boxPhoneActivation?.DeviceId!=locallyApprovedDeviceId ||
           !BoxPhoneTarget(locallyApprovedDeviceId,out _,out _))
            throw new InvalidOperationException("BRIDGE_SCOPE_DENIED");
        boxPhoneBridge=new BoxPhonePipe(pipeName,capability,async (request,ct)=>
        {
            // DispatcherOperation<Task<object?>> must be awaited twice: first marshal
            // onto WPF, then await the async handler's actual result.
            var operation=Dispatcher.InvokeAsync(
                ()=>HandleBoxPhoneRequest(request,ct,locallyApprovedDeviceId),
                DispatcherPriority.Normal,ct);
            var handlerTask=await operation.Task;
            return await handlerTask;
        });
        Closed+=async (_,_)=>await StopBoxPhoneBridgeAsync();
    }

    private async Task StopBoxPhoneBridgeAsync()
    {
        boxPhonePending=null;
        var bridge=boxPhoneBridge;boxPhoneBridge=null;
        if(bridge!=null)await bridge.DisposeAsync();
    }

    private object BoxPhoneWindowInfo(BoxPhonePending f)=>new {
        hwnd=f.Hwnd.ToInt64().ToString(CultureInfo.InvariantCulture),
        pid=Environment.ProcessId,processStartId=boxPhoneProcessStart,generation=boxPhoneGeneration,
        frameId=f.Id,width=f.Width,height=f.Height,visible=true,minimized=false,
        occluded=false,systemDialog=false,clientVerified=true
    };

    private bool BoxPhoneObserved(BoxPhonePending f,string session,string id,string approved)
    {
        if(f.OwnerSession!=session||f.Id!=id||
           Stopwatch.GetElapsedTime(f.CapturedAt).TotalMilliseconds>=750||
           !BoxPhoneTarget(approved,out var d,out var control)||
           !ReferenceEquals(d,f.Device)||!ReferenceEquals(control,f.Control)||
           Content is not FrameworkElement root||vBmp==null||
           vBmp.PixelWidth!=f.ImageWidth||vBmp.PixelHeight!=f.ImageHeight) return false;
        return new WindowInteropHelper(this).Handle==f.Hwnd&&BoxPhoneRect(root)==f.Client&&
               BoxPhoneRect(VScreen)==f.Screen&&BoxPhoneUnobscured(f.Hwnd,f.Client);
    }

    private async Task<object?> HandleBoxPhoneRequest(JsonElement request,CancellationToken ct,string approved)
    {
        ct.ThrowIfCancellationRequested();
        if(request.ValueKind!=JsonValueKind.Object)return null;
        try
        {
            string? op=request.GetProperty("op").GetString();
            var fields=op switch{
                "capture"=>new[]{"op","sessionId","deviceId","expiresAt"},
                "observe"=>new[]{"op","sessionId","deviceId","frameId"},
                "tap"=>new[]{"op","sessionId","deviceId","frameId","sequence","point","expiresAt"},
                "swipe"=>new[]{"op","sessionId","deviceId","frameId","sequence","start","end","durationMs","expiresAt"},
                "scroll"=>new[]{"op","sessionId","deviceId","frameId","sequence","point","deltaX","deltaY","expiresAt"},
                "text"=>new[]{"op","sessionId","deviceId","frameId","sequence","text","expiresAt"},
                _=>Array.Empty<string>()};
            if(fields.Length==0||request.EnumerateObject().Count()!=fields.Length||
               request.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.Ordinal).Count()!=fields.Length||
               request.EnumerateObject().Any(p=>!fields.Contains(p.Name,StringComparer.Ordinal)))return null;
            string? session=request.GetProperty("sessionId").GetString();
            if(session==null||session.Length!=43||session.Any(c=>!(char.IsAsciiLetterOrDigit(c)||c=='_'||c=='-'))||
               request.GetProperty("deviceId").GetString()!=approved)return null;
            if(op=="capture")
            {
                long expires=request.GetProperty("expiresAt").GetInt64();
                long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if(expires<=now||expires-now>900000)return null;
                var frame=CaptureBoxPhoneFrame(session,approved);
                if(frame==null||boxPhonePending is not { } pending||ct.IsCancellationRequested||
                   DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()>=expires)return null;
                return new {id=frame.Id,capturedAt=pending.CapturedAtUnixMs,deviceIds=new[]{approved},
                    window=BoxPhoneWindowInfo(pending),png=frame.Png};
            }
            string? id=request.GetProperty("frameId").GetString();
            if(id==null||!Guid.TryParseExact(id,"N",out _))return null;
            if(op=="observe")
            {
                if(boxPhonePending is not { } pending||!BoxPhoneObserved(pending,session,id,approved))
                {boxPhonePending=null;return null;}
                return new {deviceIds=new[]{approved},window=BoxPhoneWindowInfo(pending)};
            }
            long seq=request.GetProperty("sequence").GetInt64();
            long deadline=request.GetProperty("expiresAt").GetInt64();
            if(seq<1||seq>9007199254740991L||boxPhonePending is not { } f||
               !BoxPhoneObserved(f,session,id,approved)||
               deadline>f.CapturedAtUnixMs+750||DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()>=deadline)
            {boxPhonePending=null;return new {frameId=id,sequence=seq,outcome="rejected"};}
            ct.ThrowIfCancellationRequested();
            string outcome;
            switch(op)
            {
                case "tap":
                {
                    var pt=request.GetProperty("point");
                    if(!TryPoint(pt,out int x,out int y))return new {frameId=id,sequence=seq,outcome="rejected"};
                    outcome=ApplyBoxPhoneTap(session,id,x,y,deadline) switch {
                        "QUEUED"=>"queued","REJECTED"=>"rejected",_=>"unknown"};
                    break;
                }
                case "swipe":
                {
                    if(!TryPoint(request.GetProperty("start"),out int sx,out int sy)||
                       !TryPoint(request.GetProperty("end"),out int ex,out int ey)||
                       !request.GetProperty("durationMs").TryGetInt32(out int duration)||
                       duration<80||duration>500)return new {frameId=id,sequence=seq,outcome="rejected"};
                    var swipeResult=await ApplyBoxPhoneSwipeAsync(session,id,sx,sy,ex,ey,duration,deadline,ct);
                    outcome=swipeResult switch {"QUEUED"=>"queued","REJECTED"=>"rejected",_=>"unknown"};
                    break;
                }
                case "scroll":
                {
                    if(!TryPoint(request.GetProperty("point"),out int x,out int y)||
                       !request.GetProperty("deltaX").TryGetSingle(out float dx)||
                       !request.GetProperty("deltaY").TryGetSingle(out float dy)||
                       !float.IsFinite(dx)||!float.IsFinite(dy)||Math.Abs(dx)>1||Math.Abs(dy)>1||
                       (dx==0&&dy==0))return new {frameId=id,sequence=seq,outcome="rejected"};
                    outcome=ApplyBoxPhoneScroll(session,id,x,y,dx,dy,deadline) switch {
                        "QUEUED"=>"queued","REJECTED"=>"rejected",_=>"unknown"};
                    break;
                }
                case "text":
                {
                    string? value=request.GetProperty("text").GetString();
                    if(!PrintableAscii(value))return new {frameId=id,sequence=seq,outcome="rejected"};
                    outcome=ApplyBoxPhoneText(session,id,value!,deadline) switch {
                        "QUEUED"=>"queued","REJECTED"=>"rejected",_=>"unknown"};
                    break;
                }
                default:return null;
            }
            return new {frameId=id,sequence=seq,outcome};
        }
        catch(OperationCanceledException){throw;}
        catch{boxPhonePending=null;return null;}
    }

    private static bool TryPoint(JsonElement value,out int x,out int y)
    {
        x=0;y=0;
        return value.ValueKind==JsonValueKind.Object&&value.EnumerateObject().Count()==2&&
            value.TryGetProperty("x",out var xx)&&value.TryGetProperty("y",out var yy)&&
            xx.TryGetInt32(out x)&&yy.TryGetInt32(out y)&&x>=0&&y>=0;
    }
    private static bool PrintableAscii(string? value)=>
        !string.IsNullOrEmpty(value)&&value.Length<=300&&value.All(c=>c>=' '&&c<='~');
}
