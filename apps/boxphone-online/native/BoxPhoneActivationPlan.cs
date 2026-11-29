// Local-only activation inputs. Hashes must be supplied by an already authorized
// release/provisioning caller, never by HTTP, an untrusted manifest or the device.
using System;
using System.Collections.Generic;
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
    // Verify all executable imports before start. This is integrity verification,
    // not proof of ACL ownership/signature or a replacement for a writer grant.
    // The caller must keep the verified package immutable during its lifetime.
    internal void VerifyPackage()
    {
        for(var d=new DirectoryInfo(Root);d!=null;d=d.Parent)RejectReparse(d.FullName);
        foreach(var f in Files)
        {
            var path=FilePath(f);
            for(var d=new FileInfo(path).Directory;d!=null&&
                !string.Equals(d.FullName,Root,StringComparison.OrdinalIgnoreCase);d=d.Parent)
                RejectReparse(d.FullName);
            RejectReparse(path);
            using var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);
            var actual=Convert.ToHexString(SHA256.HashData(stream));
            if(!string.Equals(actual,pins[f],StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("ACTIVATION_HASH_MISMATCH");
        }
    }
}
