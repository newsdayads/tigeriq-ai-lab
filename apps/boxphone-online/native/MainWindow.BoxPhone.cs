// GH-5833: compiled against ControlPhone v2.2.5, upstream a0462c9.
// Internal native adapter only: no listener, authentication, or activation.
// A future authenticated bridge must marshal calls onto this window's Dispatcher.
// Initial slice is one locally approved, non-root USB Galaxy S7 in single view.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using ControlPhone.Core;
using ControlPhone.Scrcpy;

namespace ControlPhone;

public partial class MainWindow
{
    internal sealed record BoxPhoneFrame(string Id, int Width, int Height, byte[] Png);
    private sealed record BoxPhonePending(string Id, string OwnerSession, string DeviceId,
        long CapturedAt, long CapturedAtUnixMs, IntPtr Hwnd, Rect Client, Rect Screen, int Width, int Height, int ImageWidth, int ImageHeight,
        PhoneDevice Device, ScrcpySession Control);
    private BoxPhonePending? boxPhonePending;
    private bool boxPhoneFault;

    private static Rect BoxPhoneRect(FrameworkElement element)
    {
        var p = element.PointToScreen(new Point(0, 0));
        var q = element.PointToScreen(new Point(element.ActualWidth, element.ActualHeight));
        return new Rect(p, q);
    }

    private bool BoxPhoneTarget(string approvedId, out PhoneDevice device, out ScrcpySession control)
    {
        device = null!; control = null!;
        if (!Dispatcher.CheckAccess() || boxPhoneFault || string.IsNullOrWhiteSpace(approvedId) ||
            !IsLoaded || !IsVisible || !IsActive || WindowState == WindowState.Minimized ||
            single == null || viewerId != approvedId || touch != null || drag != null ||
            Mouse.Captured != null || Keyboard.Modifiers != ModifierKeys.None ||
            !VScreen.IsVisible || !VImg.IsVisible || VOv.Visibility == Visibility.Visible ||
            vBmp == null || !ReferenceEquals(VImg.Source, vBmp)) return false;
        var d = ViewerDev;
        if (d == null || boxPhoneActivation is not { } activation || activation.DeviceId != approvedId ||
            !activation.MatchesDevice(d.Id,d.Serial,d.AndroidId) || d.Serial != single || d.Pending || d.Root ||
            d.InRecovery || !d.IsOnline || !d.UsbActive || d.Sdk is not (26 or 27) ||
            !(d.Model.StartsWith("SM-G930", StringComparison.OrdinalIgnoreCase) ||
              d.Model.StartsWith("SM-G935", StringComparison.OrdinalIgnoreCase))) return false;
        var targets = TargetsFor(d);
        if (targets.Count != 1 || !ReferenceEquals(targets[0], d) ||
            d.ControlSession is not { Running: true } s) return false;
        device = d; control = s; return true;
    }

    private static bool BoxPhoneUnobscured(IntPtr hwnd, Rect rect)
    {
        if (hwnd == IntPtr.Zero || rect.IsEmpty ||
            BoxPhoneWin.GetForegroundWindow() != hwnd) return false;
        // Conservative top-level Z-order check: any visible overlap rejects the frame.
        // No desktop capture or desktop input is used.
        var w = BoxPhoneWin.GetTopWindow(IntPtr.Zero);
        for (var i = 0; i < 4096 && w != IntPtr.Zero; i++, w = BoxPhoneWin.GetWindow(w, 2))
        {
            if (w == hwnd) return true;
            if (!BoxPhoneWin.IsWindowVisible(w) || BoxPhoneWin.IsIconic(w)) continue;
            if (!BoxPhoneWin.GetWindowRect(w, out var r)) return false;
            if (r.Right > r.Left && r.Bottom > r.Top &&
                rect.IntersectsWith(new Rect(r.Left, r.Top, r.Right-r.Left, r.Bottom-r.Top)))
                return false;
        }
        return false;
    }

    internal BoxPhoneFrame? CaptureBoxPhoneFrame(string ownerSession, string locallyApprovedDeviceId)
    {
        if (!Dispatcher.CheckAccess()) return null;
        boxPhonePending = null;
        if (string.IsNullOrWhiteSpace(ownerSession) ||
            !BoxPhoneTarget(locallyApprovedDeviceId, out var d, out var s) ||
            Content is not FrameworkElement root || !root.IsVisible) return null;
        try
        {
            var hwnd = new WindowInteropHelper(this).Handle;
            var client = BoxPhoneRect(root);
            var screen = BoxPhoneRect(VScreen);
            if (!client.Contains(screen) || !BoxPhoneUnobscured(hwnd, client)) return null;
            var dpi = VisualTreeHelper.GetDpi(root);
            var width = (int)Math.Ceiling(root.ActualWidth * dpi.DpiScaleX);
            var height = (int)Math.Ceiling(root.ActualHeight * dpi.DpiScaleY);
            if (width <= 0 || height <= 0 || width > 4096 || height > 2160 ||
                Math.Abs(client.Width-width) > 1 || Math.Abs(client.Height-height) > 1) return null;
            var stamp = Stopwatch.GetTimestamp();
            var capturedAtUnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var bitmap = new RenderTargetBitmap(width, height, dpi.PixelsPerInchX,
                dpi.PixelsPerInchY, PixelFormats.Pbgra32);
            bitmap.Render(root);
            var encoder = new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(bitmap));
            using var stream = new MemoryStream();
            encoder.Save(stream);
            if (Stopwatch.GetElapsedTime(stamp).TotalMilliseconds >= 750 ||
                !BoxPhoneUnobscured(hwnd, client)) return null;
            var id = Guid.NewGuid().ToString("N");
            boxPhonePending = new BoxPhonePending(id, ownerSession, d.Id, stamp, capturedAtUnixMs, hwnd,
                client, screen, width, height, vBmp!.PixelWidth, vBmp.PixelHeight, d, s);
            return new BoxPhoneFrame(id, width, height, stream.ToArray());
        }
        catch { boxPhonePending = null; return null; }
    }

    // "Queued" only means the existing scrcpy control queue accepted down/up.
    // It is not proof that Android performed the requested operation.
    internal string ApplyBoxPhoneTap(string ownerSession, string frameId, int x, int y, long expiresAt)
    {
        if (!Dispatcher.CheckAccess()) return "REJECTED";
        var frame = boxPhonePending;
        boxPhonePending = null; // Single use; consume even if rejected.
        if (frame == null || frame.OwnerSession != ownerSession || frame.Id != frameId ||
            Stopwatch.GetElapsedTime(frame.CapturedAt).TotalMilliseconds >= 750 ||
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= expiresAt ||
            !BoxPhoneTarget(frame.DeviceId, out var d, out var s) ||
            !ReferenceEquals(d, frame.Device) || !ReferenceEquals(s, frame.Control) ||
            Content is not FrameworkElement root || vBmp == null ||
            vBmp.PixelWidth != frame.ImageWidth || vBmp.PixelHeight != frame.ImageHeight)
            return "REJECTED";
        try
        {
            if (new WindowInteropHelper(this).Handle != frame.Hwnd ||
                BoxPhoneRect(root) != frame.Client || BoxPhoneRect(VScreen) != frame.Screen ||
                !BoxPhoneUnobscured(frame.Hwnd, frame.Client)) return "REJECTED";
            if (x < 0 || y < 0 || x >= frame.Client.Width || y >= frame.Client.Height)
                return "REJECTED";
            var p = new Point(frame.Client.X+x, frame.Client.Y+y);
            if (!frame.Screen.Contains(p) ||
                BoxPhoneWin.WindowFromPoint(new BoxPhoneWin.Pt { X=(int)p.X, Y=(int)p.Y }) != frame.Hwnd ||
                !ReferenceEquals(root.InputHitTest(root.PointFromScreen(p)), VImg)) return "REJECTED";
            var norm = VNorm(VScreen.PointFromScreen(p), clamp:false);
            if (!double.IsFinite(norm.X) || !double.IsFinite(norm.Y) ||
                norm.X < 0 || norm.X >= 1 || norm.Y < 0 || norm.Y >= 1)
                return "REJECTED";
            // Never generate global OS input; send only to the exact existing native
            // control session already verified for this one selected S7.
            if (Stopwatch.GetElapsedTime(frame.CapturedAt).TotalMilliseconds >= 750 ||
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= expiresAt) return "REJECTED";
            if (!s.Touch(ControlMessages.ActionDown, norm.X, norm.Y))
            { boxPhoneFault = true; return "OUTCOME_UNKNOWN"; }
            if (!s.Touch(ControlMessages.ActionUp, norm.X, norm.Y))
            { boxPhoneFault = true; return "OUTCOME_UNKNOWN"; }
            return "QUEUED";
        }
        catch { boxPhoneFault = true; return "OUTCOME_UNKNOWN"; }
    }

    private static class BoxPhoneWin
    {
        [StructLayout(LayoutKind.Sequential)] internal struct R { public int Left,Top,Right,Bottom; }
        [StructLayout(LayoutKind.Sequential)] internal struct Pt { public int X,Y; }
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] internal static extern IntPtr GetTopWindow(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
        [DllImport("user32.dll")] [return:MarshalAs(UnmanagedType.Bool)]
        internal static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] [return:MarshalAs(UnmanagedType.Bool)]
        internal static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] [return:MarshalAs(UnmanagedType.Bool)]
        internal static extern bool GetWindowRect(IntPtr hwnd,out R rect);
        [DllImport("user32.dll")] internal static extern IntPtr WindowFromPoint(Pt point);
    }
}
