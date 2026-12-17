import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  ALL_LEDGERS,
  CATEGORIES,
  WALLETS,
  ConflictError,
  NotFoundError,
  foldVietnamese,
  sameIdempotentPayload
} from './finance-core.mjs';
import { readImportedCatalog } from './pg-import-repository.mjs';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SQL_DIR = path.resolve(__dirname, '../sql');

function mapRow(row) {
  const txDate = row.tx_date instanceof Date
    ? `${row.tx_date.getFullYear()}-${String(row.tx_date.getMonth() + 1).padStart(2, '0')}-${String(row.tx_date.getDate()).padStart(2, '0')}`
    : String(row.tx_date).slice(0, 10);
  return {
    id: row.id,
    ownerSub: row.owner_sub,
    ledgerId: row.ledger_id,
    txType: row.tx_type,
    amountVnd: Number(row.amount_vnd),
    walletId: row.wallet_id,
    categoryId: row.category_id,
    txDate,
    note: row.note,
    reportFlag: row.report_flag,
    status: row.status,
    revision: Number(row.revision),
    clientRequestId: row.client_request_id,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  };
}

export function createPgStorage(connectionString) {
  if (!connectionString || typeof connectionString !== 'string') {
    throw new Error('DATABASE_URL_REQUIRED');
  }
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000
  });

  return {
    pool,
    async ping() {
      await pool.query('SELECT 1');
      return true;
    },
    async ensureSchema() {
      const client = await pool.connect();
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS life_schema_migrations (
            version TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);
        const migrations = ['001_init.sql', '002_import.sql'];
        for (const file of migrations) {
          const applied = await client.query('SELECT 1 FROM life_schema_migrations WHERE version = $1', [file]);
          if (applied.rows.length > 0) continue;
          const sql = await fs.readFile(path.join(SQL_DIR, file), 'utf8');
          await client.query('BEGIN');
          try {
            await client.query(sql);
            await client.query('INSERT INTO life_schema_migrations(version) VALUES($1)', [file]);
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
          }
        }
      } finally {
        client.release();
      }
    },
    async getCatalog(ownerSub) {
      const imported = await readImportedCatalog(pool, ownerSub);
      const walletMap = new Map(WALLETS.map((w) => [w.id, w]));
      for (const w of imported.wallets) {
        walletMap.set(w.id, { ...w, legacy: true });
      }
      const catMap = new Map(CATEGORIES.map((c) => [c.id, c]));
      for (const c of imported.categories) {
        catMap.set(c.id, { ...c, legacy: true });
      }
      return {
        ledgers: ALL_LEDGERS,
        wallets: [...walletMap.values()],
        categories: [...catMap.values()]
      };
    },
    async getTransaction(ownerSub, id) {
      const res = await pool.query(
        'SELECT * FROM life_transactions WHERE id = $1 AND owner_sub = $2',
        [id, ownerSub]
      );
      return res.rows.length ? mapRow(res.rows[0]) : null;
    },
    async listTransactions(ownerSub, { month, ledgerId, walletId, includeCancelled = false, q = '' } = {}) {
      const clauses = ['owner_sub = $1'];
      const params = [ownerSub];

      if (!includeCancelled) {
        clauses.push("status = 'active'");
      }
      if (month && /^\d{4}-\d{2}$/.test(month)) {
        const startDate = `${month}-01`;
        params.push(startDate);
        clauses.push(`tx_date >= $${params.length}::date AND tx_date < ($${params.length}::date + INTERVAL '1 month')`);
      }
      if (ledgerId && ledgerId !== 'all') {
        params.push(ledgerId);
        clauses.push(`ledger_id = $${params.length}`);
      }
      if (walletId && walletId !== 'all') {
        params.push(walletId);
        clauses.push(`wallet_id = $${params.length}`);
      }

      const sql = `
        SELECT id, owner_sub, ledger_id, tx_type, amount_vnd, wallet_id, category_id,
               tx_date, note, report_flag, status, revision, client_request_id,
               created_at, updated_at
        FROM life_transactions
        WHERE ${clauses.join(' AND ')}
        ORDER BY tx_date DESC, created_at DESC
      `;
      const res = await pool.query(sql, params);
      const mapped = res.rows.map(mapRow);
      const needle = foldVietnamese(q).trim();
      if (!needle) return mapped;

      const catLabels = new Map(CATEGORIES.map((c) => [c.id, c.label]));
      const imported = await readImportedCatalog(pool, ownerSub);
      for (const c of imported.categories) catLabels.set(c.id, c.label);

      return mapped.filter((row) =>
        foldVietnamese(`${row.note} ${catLabels.get(row.categoryId) || row.categoryId} ${row.txDate}`).includes(needle)
      );
    },
    async createTransaction(ownerSub, input) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const id = 'tx_' + crypto.randomUUID();
        const payload = {
          ledgerId: input.ledgerId,
          txType: input.txType,
          amountVnd: input.amountVnd,
          walletId: input.walletId,
          categoryId: input.categoryId,
          txDate: input.txDate,
          note: input.note,
          reportFlag: input.reportFlag
        };
        const insertSql = `
          INSERT INTO life_transactions (
            id, owner_sub, ledger_id, tx_type, amount_vnd, wallet_id, category_id,
            tx_date, note, report_flag, status, revision, client_request_id, payload
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, 'active', 1, $11, $12::jsonb)
          ON CONFLICT (owner_sub, client_request_id) DO NOTHING
          RETURNING *
        `;
        const ins = await client.query(insertSql, [
          id,
          ownerSub,
          input.ledgerId,
          input.txType,
          input.amountVnd,
          input.walletId,
          input.categoryId,
          input.txDate,
          input.note,
          input.reportFlag,
          input.clientRequestId,
          JSON.stringify(payload)
        ]);
        if (ins.rows.length > 0) {
          await client.query('COMMIT');
          return { transaction: mapRow(ins.rows[0]), idempotentReplay: false };
        }
        const existingRes = await client.query(
          'SELECT * FROM life_transactions WHERE owner_sub = $1 AND client_request_id = $2',
          [ownerSub, input.clientRequestId]
        );
        await client.query('COMMIT');
        const existing = mapRow(existingRes.rows[0]);
        if (!sameIdempotentPayload(existing, input)) {
          throw new ConflictError('clientRequestId đã dùng cho giao dịch khác.', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
        }
        return { transaction: existing, idempotentReplay: true };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async updateTransaction(ownerSub, id, expectedRevision, patch) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const curRes = await client.query(
          'SELECT * FROM life_transactions WHERE id = $1 AND owner_sub = $2 FOR UPDATE',
          [id, ownerSub]
        );
        if (curRes.rows.length === 0) {
          throw new NotFoundError('Không tìm thấy giao dịch.');
        }
        const current = mapRow(curRes.rows[0]);
        if (current.revision !== expectedRevision) {
          throw new ConflictError('Dữ liệu đã thay đổi ở phiên khác, vui lòng tải lại.', 'REVISION_CONFLICT');
        }
        if (current.status === 'cancelled') {
          throw new ConflictError('Giao dịch đã hủy, cần khôi phục trước khi sửa.', 'TRANSACTION_CANCELLED');
        }
        const merged = {
          ledgerId: patch.ledgerId ?? current.ledgerId,
          txType: patch.txType ?? current.txType,
          amountVnd: patch.amountVnd ?? current.amountVnd,
          walletId: patch.walletId ?? current.walletId,
          categoryId: patch.categoryId ?? current.categoryId,
          txDate: patch.txDate ?? current.txDate,
          note: patch.note ?? current.note,
          reportFlag: patch.reportFlag ?? current.reportFlag
        };
        const upd = await client.query(
          `UPDATE life_transactions
           SET ledger_id = $1, tx_type = $2, amount_vnd = $3, wallet_id = $4,
               category_id = $5, tx_date = $6::date, note = $7, report_flag = $8,
               payload = $9::jsonb, revision = revision + 1, updated_at = NOW()
           WHERE id = $10 AND owner_sub = $11 AND revision = $12
           RETURNING *`,
          [
            merged.ledgerId,
            merged.txType,
            merged.amountVnd,
            merged.walletId,
            merged.categoryId,
            merged.txDate,
            merged.note,
            merged.reportFlag,
            JSON.stringify(merged),
            id,
            ownerSub,
            expectedRevision
          ]
        );
        if (upd.rows.length === 0) {
          throw new ConflictError('Dữ liệu đã thay đổi ở phiên khác.', 'REVISION_CONFLICT');
        }
        await client.query('COMMIT');
        return mapRow(upd.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async setTransactionStatus(ownerSub, id, expectedRevision, nextStatus) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const curRes = await client.query(
          'SELECT * FROM life_transactions WHERE id = $1 AND owner_sub = $2 FOR UPDATE',
          [id, ownerSub]
        );
        if (curRes.rows.length === 0) {
          throw new NotFoundError('Không tìm thấy giao dịch.');
        }
        const current = mapRow(curRes.rows[0]);
        if (current.revision !== expectedRevision) {
          throw new ConflictError('Dữ liệu đã thay đổi ở phiên khác, vui lòng tải lại.', 'REVISION_CONFLICT');
        }
        const upd = await client.query(
          `UPDATE life_transactions
           SET status = $1, revision = revision + 1, updated_at = NOW()
           WHERE id = $2 AND owner_sub = $3 AND revision = $4
           RETURNING *`,
          [nextStatus, id, ownerSub, expectedRevision]
        );
        await client.query('COMMIT');
        return mapRow(upd.rows[0]);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async listAllTransactions(ownerSub) {
      const res = await pool.query(
        `SELECT id, owner_sub, ledger_id, tx_type, amount_vnd, wallet_id, category_id,
               tx_date, note, report_flag, status, revision, client_request_id,
               created_at, updated_at
         FROM life_transactions
         WHERE owner_sub = $1
         ORDER BY tx_date DESC, created_at DESC`,
        [ownerSub]
      );
      return res.rows.map(mapRow);
    },
    async close() {
      await pool.end();
    }
  };
}
