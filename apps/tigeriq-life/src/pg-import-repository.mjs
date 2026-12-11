import { randomUUID } from 'node:crypto';

export function createPgImportRepository(pool) {
  return {
    async transaction(fn) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const result = await fn({
          async lockOwner(o) {
            await c.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext('life-import'))", [o]);
          },
          async getBatch(o, s) {
            const r = (
              await c.query(
                'SELECT digest, item_count, totals FROM life_import_batch WHERE owner_sub = $1 AND source = $2',
                [o, s]
              )
            ).rows[0];
            return r ? { digest: r.digest, count: r.item_count, manifest: r.totals } : null;
          },
          async hasManualOverlap(o, a, b) {
            await c.query("SET LOCAL lock_timeout = '5s'");
            await c.query('LOCK TABLE life_transactions IN SHARE ROW EXCLUSIVE MODE');
            return (
              (
                await c.query(
                  'SELECT 1 FROM life_transactions WHERE owner_sub = $1 AND tx_date BETWEEN $2::date AND $3::date LIMIT 1',
                  [o, a, b]
                )
              ).rows.length > 0
            );
          },
          async putCatalog(o, x) {
            await c.query(
              'INSERT INTO life_import_catalog(owner_sub, kind, id, label, tx_type) VALUES($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
              [o, x.kind, x.id, x.label, x.txType]
            );
            const r = (
              await c.query(
                'SELECT label, tx_type FROM life_import_catalog WHERE owner_sub = $1 AND kind = $2 AND id = $3',
                [o, x.kind, x.id]
              )
            ).rows[0];
            if (!r || r.label !== x.label || r.tx_type !== x.txType) throw new Error('CATALOG_CONFLICT');
          },
          async putBatch(o, p) {
            await c.query(
              'INSERT INTO life_import_batch(owner_sub, source, digest, item_count, totals) VALUES($1, $2, $3, $4, $5::jsonb)',
              [o, p.source, p.digest, p.manifest.count, JSON.stringify(p.manifest)]
            );
          },
          async putTransaction(o, t) {
            const id = 'tx_' + randomUUID();
            await c.query(
              `INSERT INTO life_transactions(
                id, owner_sub, ledger_id, tx_type, amount_vnd, wallet_id, category_id,
                tx_date, note, report_flag, status, revision, client_request_id, payload
              )
              VALUES($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, 'active', 1, $11, $12::jsonb)`,
              [
                id,
                o,
                t.ledgerId,
                t.txType,
                t.amountVnd,
                t.walletId,
                t.categoryId,
                t.txDate,
                t.note,
                t.reportFlag,
                t.clientRequestId,
                JSON.stringify(t)
              ]
            );
            return id;
          },
          async putOrigin(o, p, r, id) {
            await c.query(
              'INSERT INTO life_import_origin(owner_sub, source, digest, occurrence_key, transaction_id, source_row_id, raw_record) VALUES($1, $2, $3, $4, $5, $6, $7::jsonb)',
              [o, p.source, p.digest, r.key, id, String(r.sourceId), JSON.stringify(r.raw)]
            );
          },
          async countOrigins(o, s, d) {
            return Number(
              (
                await c.query(
                  'SELECT count(*) AS n FROM life_import_origin WHERE owner_sub = $1 AND source = $2 AND digest = $3',
                  [o, s, d]
                )
              ).rows[0].n
            );
          },
          async readTotals(o, s, d) {
            const r = (
              await c.query(
                `SELECT coalesce(sum(t.amount_vnd) FILTER (WHERE t.tx_type = 'income'), 0) AS gross_in,
                        coalesce(sum(t.amount_vnd) FILTER (WHERE t.tx_type = 'expense'), 0) AS gross_out,
                        coalesce(sum(t.amount_vnd) FILTER (WHERE t.tx_type = 'income' AND t.report_flag = 'normal'), 0) AS normal_in,
                        coalesce(sum(t.amount_vnd) FILTER (WHERE t.tx_type = 'expense' AND t.report_flag = 'normal'), 0) AS normal_out,
                        count(*) FILTER (WHERE t.report_flag = 'excluded') AS excluded
                 FROM life_import_origin i
                 JOIN life_transactions t ON t.id = i.transaction_id AND t.owner_sub = i.owner_sub
                 WHERE i.owner_sub = $1 AND i.source = $2 AND i.digest = $3 AND t.status = 'active'`,
                [o, s, d]
              )
            ).rows[0];
            return {
              grossIn: Number(r.gross_in),
              grossOut: Number(r.gross_out),
              normalIn: Number(r.normal_in),
              normalOut: Number(r.normal_out),
              excluded: Number(r.excluded)
            };
          }
        });
        await c.query('COMMIT');
        return result;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    }
  };
}

export async function readImportedCatalog(pool, ownerSub) {
  if (!ownerSub) throw new Error('OWNER_REQUIRED');
  const rows = (
    await pool.query(
      'SELECT kind, id, label, tx_type FROM life_import_catalog WHERE owner_sub = $1 ORDER BY label, id',
      [ownerSub]
    )
  ).rows;
  return {
    wallets: rows.filter((x) => x.kind === 'wallet').map(({ id, label }) => ({ id, label })),
    categories: rows
      .filter((x) => x.kind === 'category')
      .map(({ id, label, tx_type }) => ({ id, label, type: tx_type }))
  };
}

/**
 * Safely roll back an already-committed import batch without touching manual transactions created separately.
 */
export async function rollbackImportedBatch(pool, ownerSub, source, digest) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const delOrigins = await c.query(
      'DELETE FROM life_import_origin WHERE owner_sub = $1 AND source = $2 AND digest = $3 RETURNING transaction_id',
      [ownerSub, source, digest]
    );
    const txIds = delOrigins.rows.map((r) => r.transaction_id);
    if (txIds.length > 0) {
      await c.query('DELETE FROM life_transactions WHERE owner_sub = $1 AND id = ANY($2::text[])', [ownerSub, txIds]);
    }
    await c.query('DELETE FROM life_import_batch WHERE owner_sub = $1 AND source = $2 AND digest = $3', [
      ownerSub,
      source,
      digest
    ]);
    await c.query('COMMIT');
    return { deletedCount: txIds.length };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
