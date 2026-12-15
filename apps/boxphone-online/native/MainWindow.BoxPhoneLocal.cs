// Visible local operator control only; never called by the HTTP/pipe handlers.
using System;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;

namespace ControlPhone;
public partial class MainWindow
{
    internal void ConfigureBoxPhoneLocal(BoxPhoneActivationPlan plan)
    {
        if(!Dispatcher.CheckAccess()||single!=plan.DeviceId||BtnSettings.Parent is not DockPanel bar)
            throw new InvalidOperationException("LOCAL_WINDOW_SCOPE_DENIED");
        // Mode changes, settings and other ADB recovery are outside this
        // candidate's single-device activation lane.
        foreach(var control in new Control[]{BtnSingleMode,BtnPickPhone,BtnAllMode,LangSel,
            BtnSettings,BtnOtherAdb,BtnConnect,BtnConnHist,ConnAddr})control.IsEnabled=false;
        var button=new Button{Content="BoxPhone: bật cục bộ",Margin=new Thickness(4,0,4,0),
            ToolTip="Chỉ bật cầu nối sau khi mở đúng S7 đã được phê duyệt.",Tag="no-i18n"};
        DockPanel.SetDock(button,Dock.Right);
        bar.Children.Add(button);
        var status=new TextBlock{Text="BoxPhone: TẮT",VerticalAlignment=VerticalAlignment.Center,
            Margin=new Thickness(4,0,4,0),Tag="no-i18n"};
        DockPanel.SetDock(status,Dock.Right);bar.Children.Add(status);
        button.Click+=async (_,_)=>{
            button.IsEnabled=false;
            try{
                if(boxPhoneHost!=null){
                    await StopBoxPhoneOnlineAsync();status.Text="BoxPhone: TẮT";
                }else{
                    // Wait until WPF has finished the local button event.
                    await Dispatcher.InvokeAsync(()=>{},DispatcherPriority.Background);
                    int port=await StartBoxPhoneOnlineAsync(plan,CancellationToken.None);
                    status.Text="BoxPhone: loopback "+port;
                }
            }catch{status.Text="BoxPhone: TỪ CHỐI"; }
            finally{button.Content=boxPhoneHost==null?"BoxPhone: bật cục bộ":"BoxPhone: tắt";
                button.IsEnabled=true;}
        };
        var timer=new DispatcherTimer{Interval=TimeSpan.FromSeconds(1)};
        timer.Tick+=(_,_)=>{
            if(button.IsEnabled&&boxPhoneHost==null&&status.Text.StartsWith("BoxPhone: loopback",StringComparison.Ordinal)){
                status.Text="BoxPhone: TẮT";button.Content="BoxPhone: bật cục bộ";
            }
        };
        Closed+=(_,_)=>timer.Stop();timer.Start();
    }
}
