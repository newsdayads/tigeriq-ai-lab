// Candidate-only startup configuration. A trusted local provisioner must
// independently authorize the package hash, OAuth origin, device and writer.
// A supplied hash is integrity input, not a credential or a lease.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ControlPhone;

internal sealed class BoxPhoneLocalLaunch
{
    internal BoxPhoneActivationPlan Plan {get;}
    internal string DataDir {get;}
    private BoxPhoneLocalLaunch(BoxPhoneActivationPlan plan,string dataDir)
    {Plan=plan;DataDir=dataDir;}
    private static void ExactFields(JsonElement obj,params string[] fields)
    {
        if(obj.ValueKind!=JsonValueKind.Object)throw new InvalidOperationException("LOCAL_CONFIG_DENIED");
        var props=obj.EnumerateObject().Select(p=>p.Name).ToArray();
        if(props.Length!=fields.Length||props.Distinct(StringComparer.Ordinal).Count()!=fields.Length||
           props.Any(p=>!fields.Contains(p,StringComparer.Ordinal)))
            throw new InvalidOperationException("LOCAL_CONFIG_DENIED");
    }
    private static string LocalPath(string path)
    {
        if(!Path.IsPathFullyQualified(path))throw new InvalidOperationException("LOCAL_PATH_DENIED");
        var full=Path.GetFullPath(path);
        if(full.Length<4||full[1]!=':'||full[2]!=Path.DirectorySeparatorChar||
           !string.Equals(full,path,StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("LOCAL_PATH_DENIED");
        for(var d=new DirectoryInfo(full);d!=null;d=d.Parent)
            if((File.Exists(d.FullName)||Directory.Exists(d.FullName))&&
                (File.GetAttributes(d.FullName)&FileAttributes.ReparsePoint)!=0)
                throw new InvalidOperationException("LOCAL_REPARSE_DENIED");
        return full;
    }
    internal static BoxPhoneLocalLaunch Parse(string[] args)
    {
        if(!OperatingSystem.IsWindows()||args.Length!=3||args[0]!="--boxphone-local"||
           !Regex.IsMatch(args[2],@"\A[a-fA-F0-9]{64}\z"))
            throw new InvalidOperationException("LOCAL_EXPLICIT_LAUNCH_REQUIRED");
        var manifest=LocalPath(args[1]);
        if(!string.Equals(Path.GetFileName(manifest),"boxphone-local.json",StringComparison.Ordinal))
            throw new InvalidOperationException("LOCAL_CONFIG_NAME_DENIED");
        byte[] bytes;
        using(var stream=new FileStream(manifest,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(stream.Length is <1 or >16384)throw new InvalidOperationException("LOCAL_CONFIG_SIZE_DENIED");
            bytes=new byte[(int)stream.Length];stream.ReadExactly(bytes);
        }
        if(!CryptographicOperations.FixedTimeEquals(SHA256.HashData(bytes),Convert.FromHexString(args[2])))
            throw new InvalidOperationException("LOCAL_CONFIG_HASH_DENIED");
        using var json=JsonDocument.Parse(bytes,new JsonDocumentOptions{MaxDepth=5});
        var o=json.RootElement;
        ExactFields(o,"schema","packageRoot","deviceId","androidId","googleClientId","port","sha256");
        string S(string name)=>o.GetProperty(name).GetString()??throw new InvalidOperationException("LOCAL_CONFIG_DENIED");
        if(S("schema")!="boxphone-local-v1")throw new InvalidOperationException("LOCAL_SCHEMA_DENIED");
        var pins=new Dictionary<string,string>(StringComparer.Ordinal);
        foreach(var p in o.GetProperty("sha256").EnumerateObject())
            if(!pins.TryAdd(p.Name,p.Value.GetString()??""))throw new InvalidOperationException("LOCAL_DUPLICATE_PIN");
        var package=LocalPath(S("packageRoot"));
        var plan=new BoxPhoneActivationPlan(package,S("deviceId"),S("androidId"),S("googleClientId"),
            o.GetProperty("port").GetInt32(),pins);
        // Never inherit or import existing ControlPhone data; the provisioning
        // directory must be independently ACL-protected. New session per launch.
        var parent=Path.GetDirectoryName(manifest)!;
        if(string.Equals(parent,package,StringComparison.OrdinalIgnoreCase)||
           parent.StartsWith(package+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("LOCAL_DATA_SCOPE_DENIED");
        return new BoxPhoneLocalLaunch(plan,Path.Combine(parent,"boxphone-session-"+Guid.NewGuid().ToString("N")));
    }
}
