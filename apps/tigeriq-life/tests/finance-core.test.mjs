import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ValidationError,
  sameIdempotentPayload,
  summarizeTransactions,
  validateAmountVnd,
  validateDateIso,
  validateTransactionInput,
  validateTransactionPatch
} from '../src/finance-core.mjs';

test('validateAmountVnd rejects non-integer, zero, negative, and oversized values', () => {
  assert.equal(validateAmountVnd(150000), 150000);
  assert.throws(() => validateAmountVnd(0), ValidationError);
  assert.throws(() => validateAmountVnd(-5000), ValidationError);
  assert.throws(() => validateAmountVnd(12.5), ValidationError);
  assert.throws(() => validateAmountVnd('10000'), ValidationError);
  assert.throws(() => validateAmountVnd(1_000_000_000_000), ValidationError);
});

test('validateDateIso enforces real YYYY-MM-DD dates', () => {
  assert.equal(validateDateIso('2026-12-11'), '2026-12-11');
  assert.throws(() => validateDateIso('2026-02-30'), ValidationError);
  assert.throws(() => validateDateIso('11/12/2026'), ValidationError);
});

test('validateTransactionInput trims note and enforces valid ledger/wallet/category', () => {
  const valid = validateTransactionInput({
    ledgerId: 'business',
    txType: 'income',
    amountVnd: 5_000_000,
    walletId: 'bank',
    categoryId: 'revenue',
    txDate: '2026-12-11',
    note: '  Doanh thu ngày  ',
    clientRequestId: 'req_12345678'
  });
  assert.equal(valid.note, 'Doanh thu ngày');
  assert.equal(valid.reportFlag, 'normal');

  assert.throws(
    () => validateTransactionInput({ ...valid, ledgerId: 'unknown' }),
    ValidationError
  );
  assert.throws(
    () => validateTransactionInput({ ...valid, clientRequestId: 'bad' }),
    ValidationError
  );
});

test('validateTransactionPatch requires expectedRevision and at least one field', () => {
  assert.throws(() => validateTransactionPatch({ amountVnd: 1000 }), ValidationError);
  assert.throws(() => validateTransactionPatch({ expectedRevision: 1 }), ValidationError);
  const parsed = validateTransactionPatch({ expectedRevision: 2, note: 'Đã sửa' });
  assert.equal(parsed.expectedRevision, 2);
  assert.deepEqual(parsed.patch, { note: 'Đã sửa' });
  assert.throws(
    () => validateTransactionPatch({ expectedRevision: 1, txType: 'income' }, null, { txType: 'expense', categoryId: 'food' }),
    (err) => err instanceof ValidationError && err.code === 'CATEGORY_TYPE_MISMATCH'
  );
});

test('sameIdempotentPayload detects matching vs modified retries', () => {
  const base = {
    ledgerId: 'personal',
    txType: 'expense',
    amountVnd: 50000,
    walletId: 'cash',
    categoryId: 'food',
    txDate: '2026-12-11',
    note: 'Ăn trưa',
    reportFlag: 'normal'
  };
  assert.equal(sameIdempotentPayload(base, { ...base }), true);
  assert.equal(sameIdempotentPayload(base, { ...base, amountVnd: 60000 }), false);
});

test('summarizeTransactions separates normal cashflow, excluded flag, and cancelled rows', () => {
  const rows = [
    { ledgerId: 'personal', txType: 'income', amountVnd: 10_000_000, categoryId: 'salary', txDate: '2026-12-01', reportFlag: 'normal', status: 'active' },
    { ledgerId: 'personal', txType: 'expense', amountVnd: 2_500_000, categoryId: 'food', txDate: '2026-12-01', reportFlag: 'normal', status: 'active' },
    { ledgerId: 'family', txType: 'expense', amountVnd: 1_500_000, categoryId: 'family_care', txDate: '2026-12-02', reportFlag: 'normal', status: 'active' },
    { ledgerId: 'business', txType: 'expense', amountVnd: 4_000_000, categoryId: 'business_ops', txDate: '2026-12-02', reportFlag: 'excluded', status: 'active' },
    { ledgerId: 'personal', txType: 'expense', amountVnd: 999_000, categoryId: 'shopping', txDate: '2026-12-03', reportFlag: 'normal', status: 'cancelled' }
  ];
  const s = summarizeTransactions(rows);
  assert.equal(s.countActive, 4);
  assert.equal(s.countCancelled, 1);
  assert.equal(s.normal.incomeVnd, 10_000_000);
  assert.equal(s.normal.expenseVnd, 4_000_000);
  assert.equal(s.normal.netCashflowVnd, 6_000_000);
  assert.equal(s.excluded.expenseVnd, 4_000_000);
  assert.equal(s.byLedger.personal.netCashflowVnd, 7_500_000);
  assert.equal(s.byLedger.family.netCashflowVnd, -1_500_000);
  assert.equal(s.byLedger.business.netCashflowVnd, 0);
});
