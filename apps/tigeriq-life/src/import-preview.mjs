import { createHash } from 'node:crypto';

const sha = (v) => createHash('sha256').update(v).digest('hex');
function fail(code) {
  const e = new Error(code);
  e.code = code;
  throw e;
}

// Accepts unformatted rows from the actual Money Lover sheet, header excluded.
// Deliberately does not connect to production, assign owner, infer wallet balances, or delete history.
export function preview(rows, previous = []) {
  const counts = new Map();
  const prev = new Map();
  const records = [];
  const totals = { grossIn: 0, grossOut: 0, normalIn: 0, normalOut: 0, excluded: 0 };

  for (const x of previous) {
    if (prev.has(x.key)) fail('DUPLICATE_PREVIOUS_KEY');
    prev.set(x.key, x);
  }

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6 || row[0] == null) fail('INVALID_ROW');
    const [sourceId, serial, category, amount, currency, wallet, note = '', withPerson = '', event = '', flag = '', member = ''] = row;
    if (
      !Number.isInteger(serial) ||
      serial < 25569 ||
      serial > 100000 ||
      !Number.isSafeInteger(amount) ||
      !amount ||
      Math.abs(amount) > 999999999999 ||
      currency !== 'VND' ||
      typeof category !== 'string' ||
      !category.trim() ||
      typeof wallet !== 'string' ||
      !wallet.trim() ||
      !['', '✅'].includes(flag ?? '')
    ) {
      fail('INVALID_SOURCE_FIELD');
    }

    const raw = [serial, category, amount, currency, wallet, note ?? '', withPerson ?? '', event ?? '', flag ?? '', member ?? ''];
    const digest = sha(JSON.stringify(raw));
    const occurrence = (counts.get(digest) || 0) + 1;
    counts.set(digest, occurrence);
    const key = `${digest}:${occurrence}`;
    const record = {
      key,
      sourceId,
      raw,
      date: new Date((serial - 25569) * 86400000).toISOString().slice(0, 10),
      txType: amount > 0 ? 'income' : 'expense',
      amountVnd: Math.abs(amount),
      category,
      wallet,
      reportFlag: flag === '✅' ? 'excluded' : 'normal'
    };
    records.push(record);
    totals.grossIn += Math.max(0, amount);
    totals.grossOut += Math.max(0, -amount);
    if (flag === '✅') {
      totals.excluded += 1;
    } else {
      totals.normalIn += Math.max(0, amount);
      totals.normalOut += Math.max(0, -amount);
    }
  }

  const next = new Set(records.map((x) => x.key));
  const missing = [...prev.keys()].filter((k) => !next.has(k));
  return {
    records,
    totals,
    newCount: records.filter((x) => !prev.has(x.key)).length,
    replayCount: records.filter((x) => prev.has(x.key)).length,
    missingCount: missing.length,
    requiresReview: missing.length > 0,
    scope: 'same complete snapshot scope only; compare manual transactions separately'
  };
}
