// GH-5833: authenticated local-only transport; no OS/device operations here.
using System;
using System.Buffers.Binary;
using System.IO;
using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace ControlPhone;

internal sealed class BoxPhonePipe : IAsyncDisposable
{
    private readonly byte[] key;
    private readonly string name;
    private readonly Func<JsonElement,CancellationToken,Task<object?>> handler;
    private readonly CancellationTokenSource stop = new();
    private readonly Task loop;
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy=JsonNamingPolicy.CamelCase };
    internal BoxPhonePipe(string name, byte[] capability, Func<JsonElement,CancellationToken,Task<object?>> handler)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(name, @"\ATigerIQ\.BoxPhone\.[a-f0-9]{32}\z") ||
            capability.Length != 32) throw new ArgumentException("PIPE_CONFIG");
        this.name=name; key=(byte[])capability.Clone(); this.handler=handler;
        loop=Run();
    }
    private byte[] Mac(string label, byte[] client, byte[] server, byte[] payload)
    {
        using var h=IncrementalHash.CreateHMAC(HashAlgorithmName.SHA256,key);
        h.AppendData(Encoding.ASCII.GetBytes("boxphone-ipc-v1/"+label+"\0"));
        h.AppendData(client);h.AppendData(server);h.AppendData(payload);
        return h.GetHashAndReset();
    }
    private static async Task<byte[]> ReadFrame(Stream s,int max,CancellationToken ct)
    {
        var header=new byte[4];await s.ReadExactlyAsync(header,ct);
        int n=BinaryPrimitives.ReadInt32LittleEndian(header);
        if(n<1||n>max)throw new IOException("FRAME_LIMIT");
        var bytes=new byte[n];await s.ReadExactlyAsync(bytes,ct);return bytes;
    }
    private static async Task WriteFrame(Stream s,byte[] data,CancellationToken ct)
    {
        var header=new byte[4];BinaryPrimitives.WriteInt32LittleEndian(header,data.Length);
        await s.WriteAsync(header,ct);await s.WriteAsync(data,ct);await s.FlushAsync(ct);
    }
    private async Task Run()
    {
        while(!stop.IsCancellationRequested)
        {
            using var pipe=new NamedPipeServerStream(name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly);
            try
            {
                await pipe.WaitForConnectionAsync(stop.Token);
                using var deadline=CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
                deadline.CancelAfter(TimeSpan.FromSeconds(2));
                var ct=deadline.Token;
                var client=await ReadFrame(pipe,32,ct);
                if(client.Length!=32)continue;
                var server=RandomNumberGenerator.GetBytes(32);
                await WriteFrame(pipe,server,ct);
                await WriteFrame(pipe,Mac("server",client,server,Array.Empty<byte>()),ct);
                var body=await ReadFrame(pipe,8192,ct);
                var tag=await ReadFrame(pipe,32,ct);
                if(tag.Length!=32||!CryptographicOperations.FixedTimeEquals(tag,Mac("request",client,server,body)))continue;
                using var doc=JsonDocument.Parse(body,new JsonDocumentOptions{MaxDepth=8});
                ct.ThrowIfCancellationRequested();
                var result=await handler(doc.RootElement,ct);
                ct.ThrowIfCancellationRequested();
                var reply=JsonSerializer.SerializeToUtf8Bytes(result,Json);
                if(reply.Length>12*1024*1024)continue;
                await WriteFrame(pipe,reply,ct);
                await WriteFrame(pipe,Mac("response",client,server,reply),ct);
            }
            catch(OperationCanceledException) when(stop.IsCancellationRequested){break;}
            catch(Exception){ /* Fail closed; no payloads, capabilities or screen data in logs. */ }
        }
    }
    public async ValueTask DisposeAsync()
    {
        stop.Cancel();
        try{await loop;}finally{CryptographicOperations.ZeroMemory(key);stop.Dispose();}
    }
}
