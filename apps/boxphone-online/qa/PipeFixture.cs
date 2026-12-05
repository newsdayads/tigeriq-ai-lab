// QA-only process. Fixed synthetic key; never use in product.
using System;
using System.Threading.Tasks;
using ControlPhone;
if(args.Length!=1)return;
int count=0;
await using var pipe=new BoxPhonePipe(args[0],Convert.FromHexString(new string('a',64)),(q,ct)=>{
    ct.ThrowIfCancellationRequested();
    var op=q.GetProperty("op").GetString();
    if(op=="capture")return Task.FromResult<object?>(new {id="fixture",png=new byte[]{1,2,3},count=++count});
    if(op=="observe")return Task.FromResult<object?>(new {count=++count});
    if(op=="tap")return Task.FromResult<object?>(new {frameId=q.GetProperty("frameId").GetString(),sequence=q.GetProperty("sequence").GetInt64(),outcome="queued",count=++count});
    return Task.FromResult<object?>(null);
});
Console.WriteLine("READY");
await Console.In.ReadLineAsync();
