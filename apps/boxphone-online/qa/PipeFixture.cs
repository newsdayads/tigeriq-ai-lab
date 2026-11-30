// QA-only process. Fixed synthetic key; never use in product.
using System;
using System.Linq;
using System.Threading.Tasks;
using System.Text.Json;
using ControlPhone;
if(args.Length!=1)return;
int count=0;
await using var pipe=new BoxPhonePipe(args[0],Convert.FromHexString(new string('a',64)),(q,ct)=>{
    ct.ThrowIfCancellationRequested();
    var op=q.GetProperty("op").GetString();
    if(op=="capture")
    {
        var png=Convert.ToBase64String(new byte[]{1,2,3});
        return Task.FromResult<object?>(new {id="fixture",png,count=++count});
    }
    if(op=="observe")return Task.FromResult<object?>(new {count=++count});
    if(op is "tap" or "swipe" or "scroll" or "text")
    {
        var expected=op switch {
            "tap"=>new[]{"op","sessionId","deviceId","frameId","sequence","point","expiresAt"},
            "swipe"=>new[]{"op","sessionId","deviceId","frameId","sequence","start","end","durationMs","expiresAt"},
            "scroll"=>new[]{"op","sessionId","deviceId","frameId","sequence","point","deltaX","deltaY","expiresAt"},
            "text"=>new[]{"op","sessionId","deviceId","frameId","sequence","text","expiresAt"},
            _=>Array.Empty<string>()
        };
        var names=q.EnumerateObject().Select(p=>p.Name).ToArray();
        if(names.Length!=expected.Length||names.Distinct(StringComparer.Ordinal).Count()!=expected.Length||
           names.Any(n=>!expected.Contains(n,StringComparer.Ordinal))||
           q.GetProperty("deviceId").GetString()!="s7"||
           q.GetProperty("sessionId").GetString()?.Length!=43||
           q.GetProperty("expiresAt").GetInt64()<=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
            throw new InvalidOperationException("FIXTURE_SCOPE_DENIED");
        if(op=="swipe")
        {
            var duration=q.GetProperty("durationMs").GetInt32();
            if(duration<80||duration>500)throw new InvalidOperationException("FIXTURE_SWIPE_DENIED");
        }
        if(op=="scroll")
        {
            var dx=q.GetProperty("deltaX").GetSingle();var dy=q.GetProperty("deltaY").GetSingle();
            if(!float.IsFinite(dx)||!float.IsFinite(dy)||Math.Abs(dx)>1||Math.Abs(dy)>1||(dx==0&&dy==0))
                throw new InvalidOperationException("FIXTURE_SCROLL_DENIED");
        }
        if(op=="text")
        {
            var value=q.GetProperty("text").GetString();
            if(string.IsNullOrEmpty(value)||value.Length>300||value.Any(c=>c<' '||c>'~'))
                throw new InvalidOperationException("FIXTURE_TEXT_DENIED");
        }
        return Task.FromResult<object?>(new {
            frameId=q.GetProperty("frameId").GetString(),
            sequence=q.GetProperty("sequence").GetInt64(),
            outcome="queued",op,count=++count
        });
    }
    return Task.FromResult<object?>(null);
});
Console.WriteLine("READY");
await Console.In.ReadLineAsync();
