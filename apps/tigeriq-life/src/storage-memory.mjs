import crypto from 'node:crypto';
import {
  ALL_LEDGERS,
  CATEGORIES,
  WALLETS,
  ConflictError,
  NotFoundError,
  foldVietnamese,
  sameIdempotentPayload
} from './finance-core.mjs';

export function createMemoryStorage() {
  const rows = new Map();

  function listByFilter(ownerSub, { month, ledgerId, walletId, includeCancelled = false, q = '' } = {}) {
    const out = [];
    const needle = foldVietnamese(q).trim();
    for (const row of rows.values()) {
      if (row.ownerSub !== ownerSub) continue;
      if (!includeCancelled && row.status === 'cancelled') continue;
      if (month && !row.txDate.startsWith(month + '-')) continue;
      if (ledgerId && ledgerId !== 'all' && row.ledgerId !== ledgerId) continue;
      if (walletId && walletId !== 'all' && row.walletId !== walletId) continue;
      if (needle && !foldVietnamese(`${row.note} ${row.categoryId} ${row.txDate}`).includes(needle)) continue;
      out.push({ ...row });
    }
    out.sort((a, b) => (b.txDate.localeCompare(a.txDate) || b.createdAt.localeCompare(a.createdAt)));
    return out;
  }

  return {
    async ping() {
      return true;
    },
    async ensureSchema() {},
    async getCatalog() {
      return {
        ledgers: ALL_LEDGERS,
        wallets: WALLETS,
        categories: CATEGORIES
      };
    },
    async getTransaction(ownerSub, id) {
      const existing = rows.get(id);
      return existing && existing.ownerSub === ownerSub ? { ...existing } : null;
    },
    async listTransactions(ownerSub, filter) {
      return listByFilter(ownerSub, filter);
    },
    async createTransaction(ownerSub, input) {
      for (const existing of rows.values()) {
        if (existing.ownerSub === ownerSub && existing.clientRequestId === input.clientRequestId) {
          if (!sameIdempotentPayload(existing, input)) {
            throw new ConflictError('clientRequestId đã dùng cho giao dịch khác.', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
          }
          return { transaction: { ...existing }, idempotentReplay: true };
        }
      }
      const now = new Date().toISOString();
      const tx = {
        id: 'tx_' + crypto.randomUUID(),
        ownerSub,
        ledgerId: input.ledgerId,
        txType: input.txType,
        amountVnd: input.amountVnd,
        walletId: input.walletId,
        categoryId: input.categoryId,
        txDate: input.txDate,
        note: input.note,
        reportFlag: input.reportFlag,
        status: 'active',
        revision: 1,
        clientRequestId: input.clientRequestId,
        createdAt: now,
        updatedAt: now
      };
      rows.set(tx.id, tx);
      return { transaction: { ...tx }, idempotentReplay: false };
    },
    async updateTransaction(ownerSub, id, expectedRevision, patch) {
      const existing = rows.get(id);
      if (!existing || existing.ownerSub !== ownerSub) {
        throw new NotFoundError('Không tìm thấy giao dịch.');
      }
      if (existing.revision !== expectedRevision) {
        throw new ConflictError('Dữ liệu đã thay đổi ở phiên khác, vui lòng tải lại.', 'REVISION_CONFLICT');
      }
      if (existing.status === 'cancelled') {
        throw new ConflictError('Giao dịch đã hủy, cần khôi phục trước khi sửa.', 'TRANSACTION_CANCELLED');
      }
      const updated = {
        ...existing,
        ...patch,
        revision: existing.revision + 1,
        updatedAt: new Date().toISOString()
      };
      rows.set(id, updated);
      return { ...updated };
    },
    async setTransactionStatus(ownerSub, id, expectedRevision, nextStatus) {
      const existing = rows.get(id);
      if (!existing || existing.ownerSub !== ownerSub) {
        throw new NotFoundError('Không tìm thấy giao dịch.');
      }
      if (existing.revision !== expectedRevision) {
        throw new ConflictError('Dữ liệu đã thay đổi ở phiên khác, vui lòng tải lại.', 'REVISION_CONFLICT');
      }
      const updated = {
        ...existing,
        status: nextStatus,
        revision: existing.revision + 1,
        updatedAt: new Date().toISOString()
      };
      rows.set(id, updated);
      return { ...updated };
    },
    async close() {}
  };
}
