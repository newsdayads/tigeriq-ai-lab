export const LEDGERS = Object.freeze([
  { id: 'personal', label: 'Cá nhân' },
  { id: 'family', label: 'Gia đình' },
  { id: 'business', label: 'Kinh doanh' }
]);

export const LEGACY_LEDGER = Object.freeze({ id: 'legacy', label: 'Lịch sử Money Lover' });

export const ALL_LEDGERS = Object.freeze([...LEDGERS, LEGACY_LEDGER]);

export const WALLETS = Object.freeze([
  { id: 'cash', label: 'Tiền mặt' },
  { id: 'bank', label: 'Ngân hàng' },
  { id: 'card', label: 'Thẻ tín dụng' },
  { id: 'ewallet', label: 'Ví điện tử' }
]);

export const CATEGORIES = Object.freeze([
  { id: 'food', label: 'Ăn uống', type: 'expense' },
  { id: 'transport', label: 'Di chuyển', type: 'expense' },
  { id: 'housing', label: 'Nhà cửa & Tiện ích', type: 'expense' },
  { id: 'family_care', label: 'Gia đình & Con cái', type: 'expense' },
  { id: 'business_ops', label: 'Vận hành kinh doanh', type: 'expense' },
  { id: 'health', label: 'Sức khỏe', type: 'expense' },
  { id: 'shopping', label: 'Mua sắm', type: 'expense' },
  { id: 'salary', label: 'Lương & Thưởng', type: 'income' },
  { id: 'revenue', label: 'Doanh thu', type: 'income' },
  { id: 'other_income', label: 'Thu nhập khác', type: 'income' },
  { id: 'other_expense', label: 'Chi khác', type: 'expense' }
]);

const TYPE_SET = new Set(['income', 'expense']);
const FLAG_SET = new Set(['normal', 'excluded']);

export function buildCatalogSets(catalog = null) {
  const ledgers = catalog?.ledgers || ALL_LEDGERS;
  const wallets = catalog?.wallets || WALLETS;
  const categories = catalog?.categories || CATEGORIES;
  return {
    ledgerSet: new Set(ledgers.map((l) => l.id)),
    walletSet: new Set(wallets.map((w) => w.id)),
    categoryMap: new Map(categories.map((c) => [c.id, c]))
  };
}

export class ValidationError extends Error {
  constructor(message, code = 'VALIDATION_ERROR') {
    super(message);
    this.code = code;
    this.statusCode = 400;
  }
}

export class ConflictError extends Error {
  constructor(message, code = 'CONFLICT') {
    super(message);
    this.code = code;
    this.statusCode = 409;
  }
}

export class NotFoundError extends Error {
  constructor(message, code = 'NOT_FOUND') {
    super(message);
    this.code = code;
    this.statusCode = 404;
  }
}

export function validateAmountVnd(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new ValidationError('Số tiền VND phải là số nguyên dương.', 'INVALID_AMOUNT_VND');
  }
  if (value > 999_999_999_999) {
    throw new ValidationError('Số tiền vượt quá giới hạn cho phép.', 'AMOUNT_TOO_LARGE');
  }
  return value;
}

export function validateDateIso(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ValidationError('Ngày giao dịch phải theo định dạng YYYY-MM-DD.', 'INVALID_DATE');
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new ValidationError('Ngày giao dịch không hợp lệ.', 'INVALID_DATE');
  }
  return value;
}

export function validateTransactionInput(raw, catalog = null) {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Dữ liệu giao dịch không hợp lệ.');
  }
  const { ledgerSet, walletSet, categoryMap } = buildCatalogSets(catalog);
  const ledgerId = String(raw.ledgerId || '');
  if (!ledgerSet.has(ledgerId)) {
    throw new ValidationError('Sổ giao dịch không hợp lệ.', 'INVALID_LEDGER');
  }
  const txType = String(raw.txType || '');
  if (!TYPE_SET.has(txType)) {
    throw new ValidationError('Loại giao dịch phải là income hoặc expense.', 'INVALID_TYPE');
  }
  const amountVnd = validateAmountVnd(raw.amountVnd);
  const walletId = String(raw.walletId || '');
  if (!walletSet.has(walletId)) {
    throw new ValidationError('Ví giao dịch không hợp lệ.', 'INVALID_WALLET');
  }
  const categoryId = String(raw.categoryId || '');
  const cat = categoryMap.get(categoryId);
  if (!cat) {
    throw new ValidationError('Danh mục không hợp lệ.', 'INVALID_CATEGORY');
  }
  if (cat.type && cat.type !== txType) {
    throw new ValidationError('Danh mục không khớp chiều thu/chi.', 'CATEGORY_TYPE_MISMATCH');
  }
  const txDate = validateDateIso(raw.txDate);
  const note = String(raw.note ?? '').trim().slice(0, 2000);
  const reportFlag = raw.reportFlag === undefined ? 'normal' : String(raw.reportFlag);
  if (!FLAG_SET.has(reportFlag)) {
    throw new ValidationError('Cờ báo cáo không hợp lệ.', 'INVALID_REPORT_FLAG');
  }
  const clientRequestId = String(raw.clientRequestId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(clientRequestId)) {
    throw new ValidationError('Thiếu hoặc sai định dạng clientRequestId.', 'INVALID_CLIENT_REQUEST_ID');
  }
  return {
    ledgerId,
    txType,
    amountVnd,
    walletId,
    categoryId,
    txDate,
    note,
    reportFlag,
    clientRequestId
  };
}

export function validateTransactionPatch(raw, catalog = null, currentTx = null) {
  if (!raw || typeof raw !== 'object') {
    throw new ValidationError('Dữ liệu cập nhật không hợp lệ.');
  }
  if (!Number.isInteger(raw.expectedRevision) || raw.expectedRevision < 1) {
    throw new ValidationError('Thiếu expectedRevision hợp lệ.', 'INVALID_REVISION');
  }
  const { ledgerSet, walletSet, categoryMap } = buildCatalogSets(catalog);
  const patch = {};
  if (raw.ledgerId !== undefined) {
    if (!ledgerSet.has(raw.ledgerId)) throw new ValidationError('Sổ không hợp lệ.', 'INVALID_LEDGER');
    patch.ledgerId = raw.ledgerId;
  }
  if (raw.txType !== undefined) {
    if (!TYPE_SET.has(raw.txType)) throw new ValidationError('Loại không hợp lệ.', 'INVALID_TYPE');
    patch.txType = raw.txType;
  }
  if (raw.amountVnd !== undefined) {
    patch.amountVnd = validateAmountVnd(raw.amountVnd);
  }
  if (raw.walletId !== undefined) {
    if (!walletSet.has(raw.walletId)) throw new ValidationError('Ví không hợp lệ.', 'INVALID_WALLET');
    patch.walletId = raw.walletId;
  }
  if (raw.categoryId !== undefined) {
    if (!categoryMap.has(raw.categoryId)) throw new ValidationError('Danh mục không hợp lệ.', 'INVALID_CATEGORY');
    patch.categoryId = raw.categoryId;
  }
  if (patch.txType !== undefined || patch.categoryId !== undefined) {
    const effectiveType = patch.txType ?? currentTx?.txType;
    const effectiveCategoryId = patch.categoryId ?? currentTx?.categoryId;
    const cat = categoryMap.get(effectiveCategoryId);
    if (effectiveType && cat?.type && cat.type !== effectiveType) {
      throw new ValidationError('Danh mục không khớp chiều thu/chi.', 'CATEGORY_TYPE_MISMATCH');
    }
  }
  if (raw.txDate !== undefined) {
    patch.txDate = validateDateIso(raw.txDate);
  }
  if (raw.note !== undefined) {
    patch.note = String(raw.note).trim().slice(0, 2000);
  }
  if (raw.reportFlag !== undefined) {
    if (!FLAG_SET.has(raw.reportFlag)) throw new ValidationError('Cờ báo cáo không hợp lệ.', 'INVALID_REPORT_FLAG');
    patch.reportFlag = raw.reportFlag;
  }
  if (Object.keys(patch).length === 0) {
    throw new ValidationError('Không có trường nào cần cập nhật.', 'EMPTY_PATCH');
  }
  return { expectedRevision: raw.expectedRevision, patch };
}

export function sameIdempotentPayload(existing, incoming) {
  return (
    existing.ledgerId === incoming.ledgerId &&
    existing.txType === incoming.txType &&
    existing.amountVnd === incoming.amountVnd &&
    existing.walletId === incoming.walletId &&
    existing.categoryId === incoming.categoryId &&
    existing.txDate === incoming.txDate &&
    existing.note === incoming.note &&
    existing.reportFlag === incoming.reportFlag
  );
}

export function foldVietnamese(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function summarizeTransactions(rows) {
  const summary = {
    countActive: 0,
    countCancelled: 0,
    gross: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 },
    normal: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 },
    excluded: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0, count: 0 },
    byLedger: {
      personal: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 },
      family: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 },
      business: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 },
      legacy: { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 }
    },
    byCategory: {},
    byDate: {}
  };

  for (const row of rows) {
    if (row.status === 'cancelled') {
      summary.countCancelled += 1;
      continue;
    }
    summary.countActive += 1;
    if (row.txType === 'income') summary.gross.incomeVnd += row.amountVnd;
    else summary.gross.expenseVnd += row.amountVnd;
    summary.gross.netCashflowVnd = summary.gross.incomeVnd - summary.gross.expenseVnd;

    const bucket = row.reportFlag === 'excluded' ? summary.excluded : summary.normal;
    if (row.txType === 'income') bucket.incomeVnd += row.amountVnd;
    else bucket.expenseVnd += row.amountVnd;
    bucket.netCashflowVnd = bucket.incomeVnd - bucket.expenseVnd;
    if (row.reportFlag === 'excluded') summary.excluded.count += 1;

    if (row.reportFlag === 'normal') {
      const lb = summary.byLedger[row.ledgerId];
      if (lb) {
        if (row.txType === 'income') lb.incomeVnd += row.amountVnd;
        else lb.expenseVnd += row.amountVnd;
        lb.netCashflowVnd = lb.incomeVnd - lb.expenseVnd;
      }

      if (!summary.byCategory[row.categoryId]) {
        summary.byCategory[row.categoryId] = { incomeVnd: 0, expenseVnd: 0 };
      }
      if (row.txType === 'income') summary.byCategory[row.categoryId].incomeVnd += row.amountVnd;
      else summary.byCategory[row.categoryId].expenseVnd += row.amountVnd;

      if (!summary.byDate[row.txDate]) {
        summary.byDate[row.txDate] = { incomeVnd: 0, expenseVnd: 0, netCashflowVnd: 0 };
      }
      if (row.txType === 'income') summary.byDate[row.txDate].incomeVnd += row.amountVnd;
      else summary.byDate[row.txDate].expenseVnd += row.amountVnd;
      summary.byDate[row.txDate].netCashflowVnd =
        summary.byDate[row.txDate].incomeVnd - summary.byDate[row.txDate].expenseVnd;
    }
  }
  return summary;
}
