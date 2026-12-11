import { createHash } from 'node:crypto';
import { preview } from './import-preview.mjs';

const sha = (x) => createHash('sha256').update(x).digest('hex');

export const SOURCE = 'moneylover-full';
export const LEGACY_LEDGER = Object.freeze({ id: 'legacy', label: 'Lịch sử Money Lover' });

export const catalogId = (kind, label, type = '') =>
  `ml_${kind}_${sha(JSON.stringify([label, type])).slice(0, 40)}`;

function fail(code) {
  const e = new Error(code);
  e.code = code;
  throw e;
}

export function planSnapshot(rows, expected) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100000) fail('INVALID_SNAPSHOT');
  if (
    rows.some(
      (r, i) =>
        !Array.isArray(r) ||
        String(r[0]) !== String(i + 1) ||
        r.length > 11 ||
        [6, 7, 8, 10].some((j) => r[j] != null && typeof r[j] !== 'string')
    )
  ) {
    fail('INVALID_EXPORT_SHAPE');
  }
  const p = preview(rows);
  for (const n of Object.values(p.totals)) {
    if (!Number.isSafeInteger(n)) fail('TOTAL_OVERFLOW');
  }
  const days = p.records.map((x) => x.date).sort();
  const manifest = { count: p.records.length, first: days[0], last: days.at(-1), ...p.totals };
  if (!expected || Object.keys(manifest).some((k) => manifest[k] !== expected[k])) {
    fail('MANIFEST_MISMATCH');
  }
  const digest = sha(JSON.stringify(p.records.map((r) => r.key).sort()));
  const catalog = new Map();
  const records = p.records.map((r) => {
    const walletId = catalogId('wallet', r.wallet);
    const categoryId = catalogId('category', r.category, r.txType);
    catalog.set(walletId, { kind: 'wallet', id: walletId, label: r.wallet, txType: '' });
    catalog.set(categoryId, { kind: 'category', id: categoryId, label: r.category, txType: r.txType });
    return {
      ...r,
      tx: {
        ledgerId: 'legacy',
        txType: r.txType,
        amountVnd: r.amountVnd,
        walletId,
        categoryId,
        txDate: r.date,
        note: String(r.raw[5] ?? ''),
        reportFlag: r.reportFlag,
        clientRequestId: 'ml_' + sha(r.key)
      }
    };
  });
  return { source: SOURCE, digest, manifest, catalog: [...catalog.values()], records };
}

export async function importFullSnapshot(repo, ownerSub, rows, expected) {
  if (typeof ownerSub !== 'string' || !ownerSub.trim()) fail('OWNER_REQUIRED');
  const plan = planSnapshot(rows, expected);
  return repo.transaction(async (t) => {
    await t.lockOwner(ownerSub);
    const prior = await t.getBatch(ownerSub, SOURCE);
    if (prior) {
      if (prior.digest !== plan.digest) fail('DIFFERENT_SNAPSHOT_REQUIRES_REVIEW');
      const count = await t.countOrigins(ownerSub, SOURCE, plan.digest);
      if (
        count !== plan.manifest.count ||
        prior.count !== count ||
        Object.keys(plan.manifest).some((k) => prior.manifest?.[k] !== plan.manifest[k])
      ) {
        fail('IMPORT_READBACK_MISMATCH');
      }
      return { inserted: 0, replayed: count, manifest: plan.manifest, digest: plan.digest };
    }
    if (await t.hasManualOverlap(ownerSub, plan.manifest.first, plan.manifest.last)) {
      fail('EXISTING_HISTORY_REQUIRES_REVIEW');
    }
    for (const c of plan.catalog) await t.putCatalog(ownerSub, c);
    await t.putBatch(ownerSub, plan);
    for (const r of plan.records) {
      const id = await t.putTransaction(ownerSub, r.tx);
      await t.putOrigin(ownerSub, plan, r, id);
    }
    const count = await t.countOrigins(ownerSub, SOURCE, plan.digest);
    if (count !== plan.manifest.count) fail('IMPORT_READBACK_MISMATCH');
    const actual = await t.readTotals(ownerSub, SOURCE, plan.digest);
    for (const k of ['grossIn', 'grossOut', 'normalIn', 'normalOut', 'excluded']) {
      if (actual[k] !== plan.manifest[k]) fail('IMPORT_READBACK_MISMATCH');
    }
    return { inserted: count, replayed: 0, manifest: plan.manifest, digest: plan.digest };
  });
}
