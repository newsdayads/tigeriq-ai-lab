using System;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Threading;
using ControlPhone.Adb;
using ControlPhone.Core;

internal static class StartupGuardFixture
{
    static int passed;
    static void Check(bool value,string name)
    {
        if(!value)throw new Exception("FAIL "+name);
        ++passed;Console.WriteLine("PASS "+name);
    }
    static MethodInfo Method(string name)=>typeof(DeviceManager).GetMethod(name,BindingFlags.NonPublic|BindingFlags.Instance)
        ?? throw new Exception("MISSING "+name);
    [STAThread]
    static void Main()
    {
        const string id="TESTS70001";
        DeviceManager.SingleAddr=null;
        using(var noScope=new DeviceManager(Dispatcher.CurrentDispatcher))
        {
            try { noScope.Start(); throw new Exception("UNSCOPED_START_ALLOWED"); }
            catch(InvalidOperationException e) when(e.Message=="BOXPHONE_SINGLE_USB_REQUIRED")
            {Check(true,"all mode rejected before start");}
        }
        DeviceManager.SingleAddr="127.0.0.1:5555";
        using(var wifi=new DeviceManager(Dispatcher.CurrentDispatcher))
        {
            try { wifi.Start();throw new Exception("NETWORK_START_ALLOWED"); }
            catch(InvalidOperationException e) when(e.Message=="BOXPHONE_SINGLE_USB_REQUIRED")
            {Check(true,"network mode rejected before start");}
        }
        DeviceManager.SingleAddr=id;
        using var dm=new DeviceManager(Dispatcher.CurrentDispatcher);
        bool Target(string a)=>(bool)Method("BoxPhoneUsbTarget").Invoke(dm,new object[]{a})!;
        Check(Target(id),"exact USB target");
        Check(!Target(id+"@t42")&&!Target("OTHER0001")&&!Target(id.ToLowerInvariant()),"other or ambiguous transport rejected");
        DeviceManager.SingleAddr="OTHER0001";
        Check(Target(id)&&!Target("OTHER0001"),"scope captured before startup");
        void Track(params AdbDevice[] devices)=>Method("OnTrack").Invoke(dm,new object[]{devices});
        Track(new AdbDevice(id,"unauthorized","1"));
        Check(dm.Devices.Count==0,"unauthorized transport never registered");
        Track(new AdbDevice(id,"recovery","1"));
        Check(dm.Devices.Count==0,"recovery never registered");
        Track(new AdbDevice("OTHER0001","device","1"));
        Check(dm.Devices.Count==0,"unapproved device ignored");
        Track(new AdbDevice(id,"device","1"),new AdbDevice(id,"device","2"));
        Check(dm.Devices.Count==0,"duplicate exact transport ignored before probe");
        Check(!(bool)Method("TryHealViaXwdb").Invoke(dm,new object[]{id})!,"automatic ADB healing disabled");
        var allowlist=typeof(ControlPhone.MainWindow).GetMethod("BoxPhoneIsApprovedS7",BindingFlags.NonPublic|BindingFlags.Static)
            ??throw new Exception("MISSING BoxPhoneIsApprovedS7");
        bool Approved(string? model,int sdk)=>(bool)allowlist.Invoke(null,new object?[]{model,sdk})!;
        Check(Approved("SM-G930S",26)&&Approved("SM-G935F",26),"exact approved S7 models accepted at API 26");
        Check(!Approved("SM-G930F",26)&&!Approved("SM-G935S",26)&&!Approved("SM-G930",26)&&!Approved("SM-G935",26),
            "non-approved S7 model variants rejected");
        Check(!Approved("SM-G930S",27)&&!Approved("SM-G935F",27)&&!Approved("SM-G930S",30),
            "non-API-26 targets rejected");
        var scrollGuard=typeof(ControlPhone.MainWindow).GetMethod("BoxPhoneValidScroll",BindingFlags.NonPublic|BindingFlags.Static)
            ??throw new Exception("MISSING BoxPhoneValidScroll");
        bool ValidScroll(float dx,float dy)=>(bool)scrollGuard.Invoke(null,new object[]{dx,dy})!;
        Check(ValidScroll(0,1)&&ValidScroll(-1,0)&&ValidScroll(0.25f,-0.5f),
            "normalized non-zero scroll deltas accepted");
        Check(!ValidScroll(0,0)&&!ValidScroll(1.01f,0)&&!ValidScroll(0,float.NaN)&&
            !ValidScroll(float.PositiveInfinity,0)&&!ValidScroll(0,-1.01f),
            "zero, out-of-range and non-finite scroll deltas rejected");
        var probe=(Task)Method("ProbeAsync").Invoke(dm,new object[]{"OTHER0001"})!;
        Check(probe.IsCompletedSuccessfully&&dm.Devices.Count==0,"unapproved direct probe rejected synchronously");
        Console.WriteLine("PASS_TOTAL="+passed);
    }
}
