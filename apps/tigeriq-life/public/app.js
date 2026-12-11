function localDateIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const state = {
  catalog: null,
  activeLedger: 'all',
  month: localDateIso().slice(0, 7),
  walletFilter: 'all',
  includeCancelled: false,
  txType: 'expense',
  editingId: null,
  editingRevision: null,
  pendingClientRequestId: null,
  transactions: []
};

const el = {
  userEmail: document.getElementById('userEmail'),
  logoutBtn: document.getElementById('logoutBtn'),
  ledgerTabs: document.querySelectorAll('.tab-pill'),
  sumNet: document.getElementById('sumNet'),
  sumIncome: document.getElementById('sumIncome'),
  sumExpense: document.getElementById('sumExpense'),
  sumCount: document.getElementById('sumCount'),
  sumExcluded: document.getElementById('sumExcluded'),
  formTitle: document.getElementById('formTitle'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
  txForm: document.getElementById('txForm'),
  typeBtns: document.querySelectorAll('.type-btn'),
  amountInput: document.getElementById('amountInput'),
  ledgerInput: document.getElementById('ledgerInput'),
  walletInput: document.getElementById('walletInput'),
  categoryInput: document.getElementById('categoryInput'),
  dateInput: document.getElementById('dateInput'),
  noteInput: document.getElementById('noteInput'),
  excludedInput: document.getElementById('excludedInput'),
  formFeedback: document.getElementById('formFeedback'),
  submitBtn: document.getElementById('submitBtn'),
  submitLabel: document.getElementById('submitLabel'),
  monthFilter: document.getElementById('monthFilter'),
  walletFilter: document.getElementById('walletFilter'),
  showCancelled: document.getElementById('showCancelled'),
  txList: document.getElementById('txList')
};

function formatVnd(n) {
  return new Intl.NumberFormat('vi-VN').format(Number(n || 0)) + ' ₫';
}

function parseVndInput(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function newRequestId() {
  if (crypto.randomUUID) return 'req_' + crypto.randomUUID().replace(/-/g, '');
  return 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
}

function setFeedback(msg, isError = false) {
  el.formFeedback.textContent = msg || '';
  el.formFeedback.className = isError ? 'feedback error' : 'feedback';
}

function labelOf(list, id) {
  return list?.find((x) => x.id === id)?.label || id;
}

function populateCatalog(catalog) {
  state.catalog = catalog;
  el.ledgerInput.innerHTML = catalog.ledgers
    .map((l) => `<option value="${l.id}">${l.label}</option>`)
    .join('');
  el.walletInput.innerHTML = catalog.wallets
    .map((w) => `<option value="${w.id}">${w.label}</option>`)
    .join('');
  el.walletFilter.innerHTML = '<option value="all">Tất cả ví</option>' +
    catalog.wallets.map((w) => `<option value="${w.id}">${w.label}</option>`).join('');
  refreshCategoryOptions();
}

function refreshCategoryOptions(selectedId) {
  if (!state.catalog) return;
  const list = state.catalog.categories.filter((c) => c.type === state.txType);
  el.categoryInput.innerHTML = list
    .map((c) => `<option value="${c.id}">${c.label}</option>`)
    .join('');
  if (selectedId && list.some((c) => c.id === selectedId)) {
    el.categoryInput.value = selectedId;
  }
}

function setTxType(type) {
  state.txType = type;
  el.typeBtns.forEach((b) => b.classList.toggle('active', b.dataset.type === type));
  refreshCategoryOptions();
}

function resetForm() {
  state.editingId = null;
  state.editingRevision = null;
  state.pendingClientRequestId = newRequestId();
  el.formTitle.textContent = 'Ghi nhận thu / chi';
  el.submitLabel.textContent = 'Lưu giao dịch';
  el.cancelEditBtn.classList.add('hidden');
  el.amountInput.value = '';
  el.noteInput.value = '';
  el.excludedInput.checked = false;
  el.dateInput.value = localDateIso();
  if (state.activeLedger !== 'all') el.ledgerInput.value = state.activeLedger;
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (res.status === 401) {
    location.replace('/__auth/google');
    throw new Error('UNAUTHENTICATED');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.code || 'Yêu cầu thất bại');
  }
  return data;
}

function renderSummary(summary) {
  const net = summary.normal.netCashflowVnd;
  el.sumNet.textContent = (net > 0 ? '+' : '') + formatVnd(net);
  el.sumNet.className = 'stat-value num ' + (net >= 0 ? 'income' : 'expense');
  el.sumIncome.textContent = '+' + formatVnd(summary.normal.incomeVnd);
  el.sumExpense.textContent = '-' + formatVnd(summary.normal.expenseVnd);
  el.sumCount.textContent = `${summary.countActive} giao dịch hiệu lực`;
  const exTotal = summary.excluded.incomeVnd + summary.excluded.expenseVnd;
  el.sumExcluded.textContent = `Loại trừ báo cáo: ${formatVnd(exTotal)}`;
}

function renderTransactions(rows) {
  state.transactions = rows;
  if (!rows.length) {
    el.txList.innerHTML = '<div class="empty-state">Chưa có giao dịch nào trong bộ lọc hiện tại.</div>';
    return;
  }
  el.txList.innerHTML = '';
  for (const tx of rows) {
    const item = document.createElement('article');
    item.className = 'tx-item' + (tx.status === 'cancelled' ? ' cancelled' : '');

    const main = document.createElement('div');
    main.className = 'tx-main';

    const title = document.createElement('div');
    title.className = 'tx-title';
    const catSpan = document.createElement('span');
    catSpan.textContent = labelOf(state.catalog.categories, tx.categoryId);
    title.appendChild(catSpan);

    const ledgerBadge = document.createElement('span');
    ledgerBadge.className = 'badge';
    ledgerBadge.textContent = labelOf(state.catalog.ledgers, tx.ledgerId);
    title.appendChild(ledgerBadge);

    if (tx.reportFlag === 'excluded') {
      const flagBadge = document.createElement('span');
      flagBadge.className = 'badge flag';
      flagBadge.textContent = 'Loại trừ';
      title.appendChild(flagBadge);
    }
    if (tx.status === 'cancelled') {
      const cancelBadge = document.createElement('span');
      cancelBadge.className = 'badge cancelled';
      cancelBadge.textContent = 'Đã hủy';
      title.appendChild(cancelBadge);
    }

    const meta = document.createElement('div');
    meta.className = 'tx-meta';
    const walletLabel = labelOf(state.catalog.wallets, tx.walletId);
    meta.textContent = `${tx.txDate} · ${walletLabel}${tx.note ? ' · ' + tx.note : ''}`;

    main.append(title, meta);

    const right = document.createElement('div');
    right.className = 'tx-right';

    const amt = document.createElement('div');
    amt.className = 'tx-amount num ' + tx.txType;
    amt.textContent = (tx.txType === 'income' ? '+' : '-') + formatVnd(tx.amountVnd);

    const actions = document.createElement('div');
    actions.className = 'tx-actions';

    if (tx.status === 'active') {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'mini-btn';
      editBtn.textContent = 'Sửa';
      editBtn.addEventListener('click', () => startEdit(tx));

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'mini-btn';
      cancelBtn.textContent = 'Hủy';
      cancelBtn.addEventListener('click', () => toggleStatus(tx, 'cancel'));

      actions.append(editBtn, cancelBtn);
    } else {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'mini-btn';
      restoreBtn.textContent = 'Khôi phục';
      restoreBtn.addEventListener('click', () => toggleStatus(tx, 'restore'));
      actions.append(restoreBtn);
    }

    right.append(amt, actions);
    item.append(main, right);
    el.txList.appendChild(item);
  }
}

function startEdit(tx) {
  state.editingId = tx.id;
  state.editingRevision = tx.revision;
  el.formTitle.textContent = 'Sửa giao dịch';
  el.submitLabel.textContent = 'Cập nhật';
  el.cancelEditBtn.classList.remove('hidden');
  setTxType(tx.txType);
  el.amountInput.value = new Intl.NumberFormat('vi-VN').format(tx.amountVnd);
  el.ledgerInput.value = tx.ledgerId;
  el.walletInput.value = tx.walletId;
  refreshCategoryOptions(tx.categoryId);
  el.dateInput.value = tx.txDate;
  el.noteInput.value = tx.note || '';
  el.excludedInput.checked = tx.reportFlag === 'excluded';
  setFeedback('');
  el.amountInput.focus();
}

async function loadTransactions() {
  const qs = new URLSearchParams({
    month: state.month,
    ledger: state.activeLedger,
    wallet: state.walletFilter,
    includeCancelled: state.includeCancelled ? '1' : '0'
  });
  const data = await apiFetch('/api/transactions?' + qs.toString());
  renderSummary(data.summary);
  renderTransactions(data.transactions);
}

async function toggleStatus(tx, action) {
  try {
    setFeedback('');
    await apiFetch(`/api/transactions/${tx.id}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ expectedRevision: tx.revision })
    });
    await loadTransactions();
    setFeedback(action === 'cancel' ? 'Đã hủy giao dịch.' : 'Đã khôi phục giao dịch.');
  } catch (err) {
    setFeedback(err.message, true);
  }
}

el.amountInput.addEventListener('input', () => {
  const n = parseVndInput(el.amountInput.value);
  el.amountInput.value = n ? new Intl.NumberFormat('vi-VN').format(n) : '';
});

el.typeBtns.forEach((btn) => {
  btn.addEventListener('click', () => setTxType(btn.dataset.type));
});

el.ledgerTabs.forEach((tab) => {
  tab.addEventListener('click', async () => {
    state.activeLedger = tab.dataset.ledger;
    el.ledgerTabs.forEach((t) => t.classList.toggle('active', t === tab));
    if (!state.editingId && state.activeLedger !== 'all') {
      el.ledgerInput.value = state.activeLedger;
    }
    await loadTransactions();
  });
});

el.monthFilter.addEventListener('change', async () => {
  state.month = el.monthFilter.value;
  await loadTransactions();
});

el.walletFilter.addEventListener('change', async () => {
  state.walletFilter = el.walletFilter.value;
  await loadTransactions();
});

el.showCancelled.addEventListener('change', async () => {
  state.includeCancelled = el.showCancelled.checked;
  await loadTransactions();
});

el.cancelEditBtn.addEventListener('click', () => {
  resetForm();
  setFeedback('');
});

el.logoutBtn.addEventListener('click', async () => {
  await fetch('/__auth/logout', { method: 'POST', credentials: 'same-origin' });
  location.replace('/__auth/google');
});

el.txForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const amountVnd = parseVndInput(el.amountInput.value);
  if (!amountVnd) {
    setFeedback('Vui lòng nhập số tiền VND hợp lệ.', true);
    return;
  }
  el.submitBtn.disabled = true;
  setFeedback('');
  try {
    const payload = {
      ledgerId: el.ledgerInput.value,
      txType: state.txType,
      amountVnd,
      walletId: el.walletInput.value,
      categoryId: el.categoryInput.value,
      txDate: el.dateInput.value,
      note: el.noteInput.value.trim(),
      reportFlag: el.excludedInput.checked ? 'excluded' : 'normal'
    };

    if (state.editingId) {
      await apiFetch(`/api/transactions/${state.editingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ expectedRevision: state.editingRevision, ...payload })
      });
      resetForm();
      setFeedback('Đã cập nhật giao dịch.');
    } else {
      if (!state.pendingClientRequestId) state.pendingClientRequestId = newRequestId();
      const res = await apiFetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({ ...payload, clientRequestId: state.pendingClientRequestId })
      });
      resetForm();
      setFeedback(res.idempotentReplay ? 'Đã đồng bộ giao dịch (chống trùng).' : 'Đã lưu giao dịch vào máy chủ.');
    }
    await loadTransactions();
  } catch (err) {
    setFeedback(err.message, true);
  } finally {
    el.submitBtn.disabled = false;
  }
});

async function bootstrap() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  el.monthFilter.value = state.month;
  const me = await apiFetch('/api/me');
  el.userEmail.textContent = me.user.email;
  populateCatalog(me.catalog);
  resetForm();
  await loadTransactions();
}

bootstrap().catch((err) => {
  if (err.message !== 'UNAUTHENTICATED') {
    setFeedback('Không thể khởi tạo dữ liệu: ' + err.message, true);
  }
});
