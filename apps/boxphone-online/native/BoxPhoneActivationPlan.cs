// Local-only activation inputs. Hashes must be supplied by an already authorized
// release/provisioning caller, never by HTTP, an untrusted manifest or the device.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace ControlPhone;

internal sealed class BoxPhoneActivationPlan
{
    internal string Root {get;}
    internal string DeviceId {get;}
    internal string AndroidId {get;}
    internal string GoogleClientId {get;}
    internal int Port {get;}
    private readonly Dictionary<string,string> pins;
    private static readonly string[] Files={
        "node/node.exe",
        "apps/boxphone-online/local-host.mjs",
        "apps/boxphone-online/server.mjs",
        "apps/boxphone-online/owner-auth.mjs",
        "apps/boxphone-online/native-pipe.mjs",
        "apps/boxphone-online/input-controller.mjs",
        "apps/boxphone-online/window-scope.mjs",
        "apps/boxphone-online/request-preflight.mjs",
        "apps/boxphone-online/web-ui.mjs",
        "apps/phonebox-web/google-oauth.mjs"
    };
    internal BoxPhoneActivationPlan(string root,string deviceId,string androidId,
        string clientId,int port,IReadOnlyDictionary<string,string> expectedSha256)
    {
        if(!Path.IsPathFullyQualified(root)||!Regex.IsMatch(deviceId,@"\A[A-Za-z0-9]{6,64}\z")||
           !Regex.IsMatch(androidId,@"\A[a-fA-F0-9]{16}\z")||
           !Regex.IsMatch(clientId,@"\A[A-Za-z0-9_-]+\.apps\.googleusercontent\.com\z")||
           port<0||port>65535||expectedSha256.Count!=Files.Length||
           Files.Any(f=>!expectedSha256.TryGetValue(f,out var h)||h==null||
             !Regex.IsMatch(h,@"\A[a-fA-F0-9]{64}\z")))
            throw new InvalidOperationException("ACTIVATION_CONFIG_DENIED");
        Root=Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
        // Only a local drive, not a UNC/device path.
        if(Root.Length<4||Root[1]!=':'||Root[2]!=Path.DirectorySeparatorChar)
            throw new InvalidOperationException("ACTIVATION_ROOT_DENIED");
        DeviceId=deviceId;AndroidId=androidId.ToLowerInvariant();GoogleClientId=clientId;Port=port;
        pins=Files.ToDictionary(f=>f,f=>expectedSha256[f],StringComparer.Ordinal);
    }
    internal bool MatchesDevice(string id,string serial,string androidId)=>
        string.Equals(id,DeviceId,StringComparison.Ordinal)&&
        string.Equals(serial,DeviceId,StringComparison.Ordinal)&&
        string.Equals(androidId,AndroidId,StringComparison.OrdinalIgnoreCase);

    private string FilePath(string rel)=>Path.Combine(Root,rel.Replace('/',Path.DirectorySeparatorChar));
    internal string NodeExe=>FilePath(Files[0]);
    internal string Script=>FilePath(Files[1]);
    private static void RejectReparse(string path)
    {
        if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
            throw new InvalidOperationException("ACTIVATION_REPARSE_DENIED");
    }
    // Retain the exact files and their package directories for the whole child
    // lifetime. This blocks ordinary Windows write/delete/rename sharing races.
    // A trusted caller must still provision an ACL-protected package/root and
    // independently approved pins; privileged writers are outside this guarantee.
    internal IDisposable AcquirePackage()
    {
        if(!OperatingSystem.IsWindows())throw new InvalidOperationException("WINDOWS_REQUIRED");
        var lease=new PackageLease();
        try
        {
            for(var d=new DirectoryInfo(Root);d!=null;d=d.Parent)RejectReparse(d.FullName);
            var dirs=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            void LockDir(string path)
            {
                if(!dirs.Add(path))return;
                var handle=CreateFileW(path,0x80,1,IntPtr.Zero,3,0x02200000,IntPtr.Zero);
                if(handle.IsInvalid){handle.Dispose();throw new IOException("ACTIVATION_DIRECTORY_LOCK_DENIED",new Win32Exception());}
                lease.Add(handle);
                if(!GetFileInformationByHandle(handle,out var info)||
                   (info.Attributes&0x410)!=0x10)
                    throw new InvalidOperationException("ACTIVATION_DIRECTORY_DENIED");
            }
            LockDir(Root);
            foreach(var f in Files)
            {
                var path=FilePath(f);
                var parent=new Stack<string>();
                for(var d=new FileInfo(path).Directory;d!=null&&
                    !string.Equals(d.FullName,Root,StringComparison.OrdinalIgnoreCase);d=d.Parent)
                    parent.Push(d.FullName);
                foreach(var dir in parent)LockDir(dir);
                var file=CreateFileW(path,0x80000000,1,IntPtr.Zero,3,0x00200000,IntPtr.Zero);
                if(file.IsInvalid){file.Dispose();throw new IOException("ACTIVATION_FILE_LOCK_DENIED",new Win32Exception());}
                lease.Add(file);
                if(!GetFileInformationByHandle(file,out var fileInfo)||
                   (fileInfo.Attributes&0x410)!=0)
                    throw new InvalidOperationException("ACTIVATION_FILE_DENIED");
                // FileStream takes ownership of the SafeFileHandle; both are
                // retained in the lease and disposed idempotently in reverse order.
                var stream=new FileStream(file,FileAccess.Read);
                lease.Add(stream);
                var actual=Convert.ToHexString(SHA256.HashData(stream));
                if(!string.Equals(actual,pins[f],StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("ACTIVATION_HASH_MISMATCH");
            }
            return lease;
        }
        catch{lease.Dispose();throw;}
    }
    internal void VerifyPackage(){using var lease=AcquirePackage();}

    private sealed class PackageLease:IDisposable
    {
        private readonly List<IDisposable> handles=new();
        internal void Add(IDisposable handle)=>handles.Add(handle);
        public void Dispose()
        {
            for(int i=handles.Count-1;i>=0;i--)handles[i].Dispose();
            handles.Clear();
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct FileInformation
    {
        public uint Attributes;
        public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write;
        public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)]
    private static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr security,
        uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle handle,out FileInformation info);
}
