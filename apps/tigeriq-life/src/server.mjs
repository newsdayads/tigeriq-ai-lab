import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  summarizeTransactions,
  validateTransactionInput,
  validateTransactionPatch
} from './finance-core.mjs';
import { importFullSnapshot, planSnapshot } from './cutover.mjs';
import { createPgImportRepository } from './pg-import-repository.mjs';
import { createGoogleAuth } from './google-auth.mjs';
import { createPgStorage } from './storage-pg.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const BACKUP_DIR = path.resolve(__dirname, '../../.life-backup');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY'
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req, limitBytes = 32_768) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > limitBytes) {
      throw new ValidationError('Payload vượt quá giới hạn.', 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new ValidationError('JSON không hợp lệ.', 'INVALID_JSON');
  }
}

export function createAppServer({ storage, auth, importRepo = null, publicDir = PUBLIC_DIR }) {
  async function serveStatic(res, relPath, { cache = 'no-cache', csp = null } = {}) {
    const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.join(publicDir, safePath);
    if (!fullPath.startsWith(publicDir + path.sep) && fullPath !== publicDir) {
      return sendJson(res, 404, { error: 'Not found' });
    }
    try {
      const content = await fs.readFile(fullPath);
      const ext = path.extname(fullPath);
      const headers = {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY'
      };
      if (csp) headers['Content-Security-Policy'] = csp;
      res.writeHead(200, headers);
      res.end(content);
    } catch {
      sendJson(res, 404, { error: 'Not found' });
    }
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname === '/healthz') {
        await storage.ping();
        return sendJson(res, 200, { status: 'ok', service: 'tigeriq-life', version: '0.2.1' });
      }

      const versionedAssets = {
        '/assets/v021-1/manifest.webmanifest': 'manifest.webmanifest',
        '/assets/v021-1/icon.svg': 'icon.svg',
        '/assets/v021-1/styles.css': 'styles.css',
        '/assets/v021-1/app.js': 'app.js',
        '/sw-v021-1.js': 'sw.js'
      };
      if (req.method === 'GET' && Object.hasOwn(versionedAssets, pathname)) {
        return serveStatic(res, versionedAssets[pathname], { cache: 'no-store' });
      }

      if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
        return serveStatic(res, 'manifest.webmanifest', { cache: 'public, max-age=300' });
      }
      if (req.method === 'GET' && pathname === '/icon.svg') {
        return serveStatic(res, 'icon.svg', { cache: 'public, max-age=86400' });
      }
      if (req.method === 'GET' && pathname === '/sw.js') {
        return serveStatic(res, 'sw.js', { cache: 'no-cache' });
      }
      if (req.method === 'GET' && pathname === '/styles.css') {
        return serveStatic(res, 'styles.css', { cache: 'no-cache' });
      }
      if (req.method === 'GET' && pathname === '/app.js') {
        return serveStatic(res, 'app.js', { cache: 'no-cache' });
      }

      if (req.method === 'GET' && pathname === '/__auth/google') {
        if (auth.readSession(req)) {
          res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
          return res.end();
        }
        return auth.renderLoginPage(res);
      }
      if (req.method === 'POST' && pathname === '/__auth/google/credential') {
        return await auth.handleCredential(req, res);
      }
      if (req.method === 'POST' && pathname === '/__auth/logout') {
        if (!auth.isSameOriginWrite(req)) {
          return sendJson(res, 403, { error: 'Origin rejected', code: 'ORIGIN_DENIED' });
        }
        res.setHeader('Set-Cookie', auth.clearSessionCookies());
        return sendJson(res, 200, { ok: true });
      }

      const session = auth.readSession(req);
      if (!session) {
        if (pathname.startsWith('/api/')) {
          return sendJson(res, 401, { error: 'Chưa đăng nhập', code: 'UNAUTHENTICATED' });
        }
        res.writeHead(302, { Location: '/__auth/google', 'Cache-Control': 'no-store' });
        return res.end();
      }

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        return serveStatic(res, 'index.html', {
          cache: 'no-store',
          csp: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        });
      }

      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method || '') && !auth.isSameOriginWrite(req)) {
        return sendJson(res, 403, { error: 'Origin không hợp lệ', code: 'ORIGIN_DENIED' });
      }

      if (req.method === 'GET' && pathname === '/api/me') {
        const catalog = await storage.getCatalog(session.sub);
        return sendJson(res, 200, { user: session, catalog });
      }

      if (req.method === 'GET' && pathname === '/api/transactions') {
        const month = url.searchParams.get('month') || undefined;
        const ledgerId = url.searchParams.get('ledger') || 'all';
        const walletId = url.searchParams.get('wallet') || 'all';
        const includeCancelled = url.searchParams.get('includeCancelled') === '1';
        const q = url.searchParams.get('q') || '';
        const rows = await storage.listTransactions(session.sub, {
          month,
          ledgerId,
          walletId,
          includeCancelled,
          q
        });
        return sendJson(res, 200, {
          transactions: rows,
          summary: summarizeTransactions(rows)
        });
      }

      if (req.method === 'POST' && pathname === '/api/transactions') {
        const body = await readJsonBody(req);
        const catalog = await storage.getCatalog(session.sub);
        const input = validateTransactionInput(body, catalog);
        const result = await storage.createTransaction(session.sub, input);
        return sendJson(res, result.idempotentReplay ? 200 : 201, result);
      }

      const patchMatch = pathname.match(/^\/api\/transactions\/([A-Za-z0-9_-]+)$/);
      if (req.method === 'PATCH' && patchMatch) {
        const body = await readJsonBody(req);
        const catalog = await storage.getCatalog(session.sub);
        const currentTx = await storage.getTransaction(session.sub, patchMatch[1]);
        if (!currentTx) throw new NotFoundError('Không tìm thấy giao dịch.');
        const { expectedRevision, patch } = validateTransactionPatch(body, catalog, currentTx);
        const updated = await storage.updateTransaction(session.sub, patchMatch[1], expectedRevision, patch);
        return sendJson(res, 200, { transaction: updated });
      }

      const statusMatch = pathname.match(/^\/api\/transactions\/([A-Za-z0-9_-]+)\/(cancel|restore)$/);
      if (req.method === 'POST' && statusMatch) {
        const body = await readJsonBody(req);
        if (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 1) {
          throw new ValidationError('Thiếu expectedRevision hợp lệ.', 'INVALID_REVISION');
        }
        const nextStatus = statusMatch[2] === 'cancel' ? 'cancelled' : 'active';
        const updated = await storage.setTransactionStatus(
          session.sub,
          statusMatch[1],
          body.expectedRevision,
          nextStatus
        );
        return sendJson(res, 200, { transaction: updated });
      }

      // Backup / Restore
      if (req.method === 'POST' && pathname === '/api/backup') {
        if (!session) return sendJson(res, 401, { error: 'Chưa đăng nhập', code: 'UNAUTHENTICATED' });
        const body = await readJsonBody(req);
        const password = String(body.encryptionPassword || '');
        const transactions = await storage.listAllTransactions(session.sub);
        const catalog = await storage.getCatalog(session.sub);
        const payload = {
          exportedAt: new Date().toISOString(),
          ownerSub: session.sub,
          catalog,
          transactions,
        };
        let data = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
        let encrypted = false;
        if (password) {
          const iv = crypto.randomBytes(16);
          const key = crypto.scryptSync(password, 'tigeriq-life-backup', 32);
          const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
          const encryptedData = Buffer.concat([cipher.update(data), cipher.final()]);
          const tag = cipher.getAuthTag();
          data = Buffer.concat([iv, tag, encryptedData]);
          encrypted = true;
        }
        await fs.mkdir(BACKUP_DIR, { recursive: true });
        const fileName = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json${encrypted ? '.enc' : ''}`;
        const filePath = path.join(BACKUP_DIR, fileName);
        await fs.writeFile(filePath, data);
        return sendJson(res, 200, {
          ok: true,
          file: fileName,
          encrypted,
          transactionCount: transactions.length,
          exportedAt: payload.exportedAt,
        });
      }

      if (req.method === 'GET' && pathname === '/api/backup/latest') {
        if (!session) return sendJson(res, 401, { error: 'Chưa đăng nhập', code: 'UNAUTHENTICATED' });
        try {
          await fs.mkdir(BACKUP_DIR, { recursive: true });
          const files = await fs.readdir(BACKUP_DIR);
          const backupFiles = files.filter((f) => f.startsWith('backup-') && f.endsWith('.json'));
          if (backupFiles.length === 0) {
            return sendJson(res, 404, { error: 'Không có bản sao lưu', code: 'NO_BACKUP' });
          }
          backupFiles.sort().reverse();
          return sendJson(res, 200, { file: backupFiles[0], exists: true });
        } catch {
          return sendJson(res, 404, { error: 'Không có bản sao lưu', code: 'NO_BACKUP' });
        }
      }

      if (req.method === 'POST' && pathname === '/api/backup/download') {
        if (!session) return sendJson(res, 401, { error: 'Chưa đăng nhập', code: 'UNAUTHENTICATED' });
        const body = await readJsonBody(req);
        const fileName = String(body.file || '');
        if (!/^backup-[0-9TZ:-]+\.json(\.enc)?$/.test(fileName)) {
          return sendJson(res, 400, { error: 'Tên tệp không hợp lệ', code: 'INVALID_FILE' });
        }
        const filePath = path.join(BACKUP_DIR, fileName);
        if (!(await fs.access(filePath).then(() => true).catch(() => false))) {
          return sendJson(res, 404, { error: 'Không tìm thấy tệp sao lưu', code: 'BACKUP_NOT_FOUND' });
        }
        const data = await fs.readFile(filePath);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${fileName}"`,
          'Cache-Control': 'no-store',
        });
        return res.end(data);
      }

      if (req.method === 'POST' && pathname === '/api/restore') {
        if (!session) return sendJson(res, 401, { error: 'Chưa đăng nhập', code: 'UNAUTHENTICATED' });
        const body = await readJsonBody(req, 16 * 1024 * 1024);
        let fileName = String(body.file || '');
        const password = String(body.encryptionPassword || '');
        if (fileName === 'latest') {
          await fs.mkdir(BACKUP_DIR, { recursive: true });
          const files = await fs.readdir(BACKUP_DIR);
          const backupFiles = files.filter((f) => f.startsWith('backup-') && f.endsWith('.json'));
          if (backupFiles.length === 0) {
            return sendJson(res, 404, { error: 'Không có bản sao lưu', code: 'NO_BACKUP' });
          }
          backupFiles.sort().reverse();
          fileName = backupFiles[0];
        }
        if (!/^backup-[0-9TZ:-]+\.json(\.enc)?$/.test(fileName)) {
          return sendJson(res, 400, { error: 'Tên tệp không hợp lệ', code: 'INVALID_FILE' });
        }
        const filePath = path.join(BACKUP_DIR, fileName);
        if (!(await fs.access(filePath).then(() => true).catch(() => false))) {
          return sendJson(res, 404, { error: 'Không tìm thấy tệp sao lưu', code: 'BACKUP_NOT_FOUND' });
        }
        let data = await fs.readFile(filePath);
        let payload;
        if (fileName.endsWith('.enc')) {
          if (!password) {
            return sendJson(res, 400, { error: 'Cần mật khẩu giải mã', code: 'PASSWORD_REQUIRED' });
          }
          const iv = data.subarray(0, 16);
          const tag = data.subarray(16, 32);
          const encryptedData = data.subarray(32);
          const key = crypto.scryptSync(password, 'tigeriq-life-backup', 32);
          const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
          decipher.setAuthTag(tag);
          data = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
        }
        try {
          payload = JSON.parse(data.toString('utf8'));
        } catch {
          return sendJson(res, 400, { error: 'Dữ liệu sao lưu không hợp lệ', code: 'INVALID_BACKUP' });
        }
        const transactions = payload.transactions || [];
        const rows = transactions.map((tx, i) => [
          String(i + 1),
          tx.txType,
          String(tx.amountVnd),
          tx.txDate,
          tx.note || '',
          tx.walletId,
          tx.categoryId,
          tx.status || 'active',
          String(tx.revision || 1),
          tx.clientRequestId,
          tx.id,
        ]);
        const expected = { count: transactions.length };
        const importRepo = createPgImportRepository(storage.pool);
        const result = await importFullSnapshot(importRepo, session.sub, rows, expected);
        return sendJson(res, 200, {
          ok: true,
          inserted: result.inserted,
          replayed: result.replayed,
          manifest: result.manifest,
        });
      }

      // Bounded import endpoints (authenticated session.sub only, 4MB limit scoped to import only)
      if (req.method === 'POST' && pathname === '/api/admin/import-preview') {
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const plan = planSnapshot(body.rows, body.expected);
        return sendJson(res, 200, {
          source: plan.source,
          digest: plan.digest,
          manifest: plan.manifest,
          catalogCount: plan.catalog.length,
          recordCount: plan.records.length
        });
      }

      if (req.method === 'POST' && pathname === '/api/admin/import-commit') {
        if (!importRepo) {
          return sendJson(res, 501, { error: 'Import repository unavailable', code: 'IMPORT_UNAVAILABLE' });
        }
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const result = await importFullSnapshot(importRepo, session.sub, body.rows, body.expected);
        return sendJson(res, 200, result);
      }

      sendJson(res, 404, { error: 'Không tìm thấy endpoint' });
    } catch (err) {
      if (err instanceof ValidationError || err instanceof ConflictError || err instanceof NotFoundError) {
        return sendJson(res, err.statusCode, { error: err.message, code: err.code });
      }
      if (err?.code && [
        'INVALID_SNAPSHOT',
        'INVALID_EXPORT_SHAPE',
        'INVALID_ROW',
        'INVALID_SOURCE_FIELD',
        'MANIFEST_MISMATCH',
        'TOTAL_OVERFLOW',
        'DIFFERENT_SNAPSHOT_REQUIRES_REVIEW',
        'EXISTING_HISTORY_REQUIRES_REVIEW',
        'IMPORT_READBACK_MISMATCH'
      ].includes(err.code)) {
        return sendJson(res, 409, { error: err.message, code: err.code });
      }
      console.error('TigerIQ Life server error:', err);
      sendJson(res, 500, { error: 'Lỗi hệ thống nội bộ', code: 'INTERNAL_ERROR' });
    }
  });
}

async function loadEnvFileIfPresent() {
  const envFile = process.env.LIFE_ENV_FILE;
  if (!envFile) return;
  const raw = await fs.readFile(envFile, 'utf8');
  const parsed = JSON.parse(raw);
  for (const [k, v] of Object.entries(parsed)) {
    if (process.env[k] === undefined && v !== null && v !== undefined) {
      process.env[k] = String(v);
    }
  }
}

async function startFromEnv() {
  await loadEnvFileIfPresent();
  const required = ['DATABASE_URL', 'LIFE_GOOGLE_CLIENT_ID', 'LIFE_OWNER_EMAIL', 'LIFE_SESSION_SECRET'];
  for (const key of required) {
    if (!process.env[key] || !String(process.env[key]).trim()) {
      throw new Error(`MISSING_REQUIRED_ENV:${key}`);
    }
  }
  const port = Number(process.env.PORT || 8935);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('INVALID_PORT');
  }
  const origin = process.env.LIFE_ORIGIN || 'https://life.tigeriq.io.vn';
  const auth = createGoogleAuth({
    clientId: process.env.LIFE_GOOGLE_CLIENT_ID.trim(),
    ownerEmail: process.env.LIFE_OWNER_EMAIL.trim(),
    ownerSub: process.env.LIFE_OWNER_SUB?.trim() || undefined,
    sessionSecret: process.env.LIFE_SESSION_SECRET.trim(),
    origin
  });
  const storage = createPgStorage(process.env.DATABASE_URL.trim());
  await storage.ensureSchema();
  const importRepo = createPgImportRepository(storage.pool);

  const server = createAppServer({ storage, auth, importRepo });
  server.listen(port, '127.0.0.1', () => {
    console.log(`TigerIQ Life V0.2 listening on http://127.0.0.1:${port} (origin ${origin})`);
  });
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  startFromEnv().catch((err) => {
    console.error('Startup failed (fail-closed):', err.message);
    process.exit(1);
  });
}
