import { createServer } from 'node:http';
import { runNv21TypedWorker } from './nv21-opencode-adapter.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.TIGERIQ_NV21_BRIDGE_PORT || 8082);

async function readBody(req) {
  let s = '';
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 1048576) throw new Error('NV21_BRIDGE_BODY_TOO_LARGE');
  }
  return s ? JSON.parse(s) : {};
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  try {
    if (req.method === 'GET' && u.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, service: 'tigeriq-nv21-bridge', pid: process.pid, port: PORT }));
    }
    if (req.method === 'POST' && u.pathname === '/execute') {
      const payload = await readBody(req);
      const receipt = await runNv21TypedWorker(payload, { bridgeUrl: '' });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(receipt));
    }
    res.writeHead(404);
    res.end('not_found');
  } catch (err) {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  }
});

if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, HOST, () => {
    console.log(JSON.stringify({ event: 'TIGERIQ_NV21_BRIDGE_STARTED', host: HOST, port: PORT, pid: process.pid }));
  });
}
