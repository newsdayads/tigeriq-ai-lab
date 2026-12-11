const $ = (id) => document.getElementById(id);
const fmt = (n) => new Intl.NumberFormat('vi-VN').format(n) + ' đ';

function today() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const clean = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

const S = {
  catalog: null,
  rows: [],
  summary: null,
  type: 'expense',
  category: null,
  editing: null,
  request: null,
  busy: false,
  seq: 0,
  screen: 'journal',
  ready: false,
  uncertain: null
};

function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function message(id, text, error = false) {
  $(id).textContent = text;
  $(id).classList.toggle('error', error);
}

function money(raw) {
  const s = String(raw).trim();
  if (s.length > 100 || !/^\d{1,12}(?:[+−-]\d{1,12})*$/.test(s)) return null;
  const p = s.match(/\d+|[+−-]/g);
  let v = BigInt(p[0]);
  for (let i = 1; i < p.length; i += 2) {
    v += (p[i] === '+' ? 1n : -1n) * BigInt(p[i + 1]);
  }
  return v > 0n && v <= 999999999999n ? Number(v) : null;
}

function label(list, id) {
  return list?.find((x) => x.id === id)?.label || id;
}

async function api(url, method = 'GET', body) {
  const r = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (r.status === 401) {
    location.replace('/__auth/google');
    throw new Error('Cần đăng nhập lại');
  }
  const j = await r.json();
  if (!r.ok) {
    const e = new Error(j.error || 'Yêu cầu thất bại');
    e.status = r.status;
    throw e;
  }
  return j;
}

function setTheme(v) {
  document.documentElement.dataset.theme =
    v === 'system' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : v;
  document.querySelector('meta[name=theme-color]').content =
    document.documentElement.dataset.theme === 'dark' ? '#191614' : '#681C26';
  try {
    localStorage.setItem('life-theme', v);
  } catch {}
}

try {
  $('theme').value = localStorage.getItem('life-theme') || 'system';
} catch {}
if (!$('theme').value) $('theme').value = 'system';
setTheme($('theme').value);
$('theme').onchange = () => setTheme($('theme').value);
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => {
  if ($('theme').value === 'system') setTheme('system');
});

function show(screen) {
  if (S.busy) return;
  S.screen = screen;
  document.querySelectorAll('.screen').forEach((e) => {
    e.hidden = e.id !== screen;
  });
  document.querySelectorAll('#nav button').forEach((e) => {
    if (e.dataset.screen === screen) e.setAttribute('aria-current', 'page');
    else e.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

function options(el, items, all) {
  el.replaceChildren();
  if (all) el.add(new Option(all, 'all'));
  for (const x of items) el.add(new Option(x.label, x.id));
}

function months() {
  const box = $('months');
  box.replaceChildren();
  const [y, m] = $('month').value.split('-').map(Number);
  if (!y || !m) return;
  for (let i = -3; i <= 2; i++) {
    const dt = new Date(Date.UTC(y, m - 1 + i, 1));
    const v = dt.toISOString().slice(0, 7);
    const b = node('button', v.slice(5) + '/' + v.slice(0, 4));
    b.type = 'button';
    if (i === 0) b.setAttribute('aria-current', 'true');
    b.onclick = () => {
      $('month').value = v;
      load();
    };
    box.append(b);
  }
  box.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function summary(j) {
  S.summary = j;
  const n = j.normal;
  const e = j.excluded;
  const inc = n.incomeVnd + e.incomeVnd;
  const out = n.expenseVnd + e.expenseVnd;
  $('grossIn').textContent = '+' + fmt(inc);
  $('grossOut').textContent = '−' + fmt(out);
  $('grossNet').textContent = fmt(inc - out);
  $('grossNet').className = inc - out < 0 ? 'expense' : 'income';
  $('normalNet').textContent = 'Thu/chi chuẩn: ' + fmt(n.netCashflowVnd);
  $('homeNet').textContent = fmt(n.netCashflowVnd);
  $('homePeriod').textContent = 'Kỳ ' + $('month').value + ' · ' + j.countActive + ' giao dịch hiệu lực · Không phải số dư ví';
  const b = $('breakdown');
  b.replaceChildren();
  const groups = Object.entries(j.byCategory || {})
    .sort((a, b) => b[1].expenseVnd - a[1].expenseVnd)
    .filter((x) => x[1].expenseVnd > 0);
  if (!groups.length) b.append(node('p', 'Chưa có chi phí chuẩn trong kỳ.'));
  for (const [id, v] of groups) {
    const r = node('div', undefined, 'barrow');
    const s = node('span');
    s.append(node('span', label(S.catalog.categories, id)), node('b', fmt(v.expenseVnd)));
    const bar = node('div', undefined, 'bar');
    const fill = node('i');
    fill.style.width = Math.min(100, n.expenseVnd ? (100 * v.expenseVnd) / n.expenseVnd : 0) + '%';
    bar.append(fill);
    r.append(s, bar);
    b.append(r);
  }
}

function render() {
  const list = $('list');
  list.replaceChildren();
  const q = clean($('search').value).trim();
  const groups = new Map();
  for (const r of S.rows) {
    if (
      q &&
      !clean([r.note, r.txDate, r.amountVnd, fmt(r.amountVnd), label(S.catalog.categories, r.categoryId), label(S.catalog.wallets, r.walletId)].join(' ')).includes(q)
    ) {
      continue;
    }
    if (!groups.has(r.txDate)) groups.set(r.txDate, []);
    groups.get(r.txDate).push(r);
  }
  if (!groups.size) {
    list.append(node('p', 'Không có giao dịch trong bộ lọc.', 'panel'));
    return;
  }
  for (const [d, rows] of [...groups].sort((a, b) => b[0].localeCompare(a[0]))) {
    const box = node('article', undefined, 'day');
    const head = node('div', undefined, 'day-head');
    const time = node('time', d.split('-').reverse().join('/'));
    time.dateTime = d;
    const net = rows
      .filter((r) => r.status === 'active')
      .reduce((s, r) => s + (r.txType === 'income' ? r.amountVnd : -r.amountVnd), 0);
    head.append(time, node('b', fmt(net), net < 0 ? 'expense' : 'income'));
    box.append(head);

    for (const r of rows) {
      const tx = node('div', undefined, 'tx' + (r.status === 'cancelled' ? ' cancelled' : ''));
      const name = label(S.catalog.categories, r.categoryId);
      const initial = name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase();
      const icon = node('div', initial, 'category-icon');
      icon.setAttribute('aria-hidden', 'true');
      const mid = node('div');
      mid.append(
        node('div', name, 'tx-name'),
        node('small', label(S.catalog.wallets, r.walletId) + (r.note ? ' · ' + r.note : '')),
        node('small', (r.reportFlag === 'excluded' ? 'Loại báo cáo · ' : '') + (r.status === 'cancelled' ? 'Đã hủy' : ''))
      );
      const right = node('div', undefined, 'tx-right');
      const actions = node('div', undefined, 'actions');
      right.append(node('b', (r.txType === 'income' ? '+' : '−') + fmt(r.amountVnd), r.txType));
      const action = (text, fn) => {
        const b = node('button', text);
        b.type = 'button';
        b.onclick = fn;
        actions.append(b);
      };
      if (r.status === 'active') {
        action('Sửa', () => entry(r));
        action('Hủy', () => changeStatus(r, 'cancel'));
      } else {
        action('Khôi phục', () => changeStatus(r, 'restore'));
      }
      right.append(actions);
      tx.append(icon, mid, right);
      box.append(tx);
    }
    list.append(box);
  }
}

async function load() {
  if (!S.catalog) return;
  const v = ++S.seq;
  months();
  message('status', 'Đang tải…');
  try {
    const p = new URLSearchParams({
      month: $('month').value,
      ledger: $('ledger').value,
      wallet: $('wallet').value,
      includeCancelled: $('cancelled').checked ? '1' : '0'
    });
    const j = await api('/api/transactions?' + p);
    if (v !== S.seq) return;
    S.rows = j.transactions;
    summary(j.summary);
    render();
    message('status', '');
  } catch (e) {
    if (v !== S.seq) return;
    S.rows = [];
    $('list').replaceChildren();
    for (const id of ['grossIn', 'grossOut', 'grossNet', 'homeNet']) $(id).textContent = '—';
    $('normalNet').textContent = 'Thu/chi chuẩn: —';
    $('homePeriod').textContent = 'Không tải được dữ liệu';
    $('breakdown').replaceChildren();
    message('status', e.message, true);
  }
}

function categoryList() {
  const box = $('categories');
  box.replaceChildren();
  const q = clean($('categorySearch').value);
  for (const c of S.catalog.categories.filter((c) => c.type === S.type && clean(c.label).includes(q))) {
    const b = node('button', c.label);
    b.type = 'button';
    b.dataset.category = c.id;
    b.setAttribute('aria-pressed', String(S.category === c.id));
    b.onclick = () => {
      S.category = c.id;
      categoryList();
    };
    box.append(b);
  }
}

function setType(type) {
  S.type = type;
  S.category = null;
  document.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
  categoryList();
}

function entry(r = null) {
  if (!S.ready || S.busy) return;
  if (S.uncertain) {
    message('status', 'Có giao dịch chưa xác nhận. Mở lại màn nhập để thử lại cùng mã giao dịch.', true);
    show('entry');
    return;
  }
  S.editing = r;
  S.request = 'req_' + crypto.randomUUID().replaceAll('-', '');
  $('entryTitle').textContent = r ? 'Sửa giao dịch' : 'Giao dịch mới';
  $('save').textContent = r ? 'Cập nhật' : 'Lưu giao dịch';
  $('form').reset();
  $('categorySearch').value = '';

  // Do not auto-select legacy ledger/wallet when creating a new transaction
  const ledgerOpts = r ? S.catalog.ledgers : S.catalog.ledgers.filter((l) => l.id !== 'legacy');
  const walletOpts = r ? S.catalog.wallets : S.catalog.wallets.filter((w) => !w.legacy);
  options($('entryLedger'), ledgerOpts);
  options($('entryWallet'), walletOpts);

  setType(r?.txType || 'expense');
  S.category = r?.categoryId || null;
  $('entryLedger').value =
    r?.ledgerId || ($('ledger').value === 'all' || $('ledger').value === 'legacy' ? ledgerOpts[0].id : $('ledger').value);
  $('entryWallet').value =
    r?.walletId ||
    ($('wallet').value === 'all' || !walletOpts.some((w) => w.id === $('wallet').value)
      ? walletOpts[0].id
      : $('wallet').value);
  $('date').value = r?.txDate || today();
  $('amount').value = r ? String(r.amountVnd) : '';
  $('note').value = r?.note || '';
  $('excluded').checked = r?.reportFlag === 'excluded';
  categoryList();
  result();
  message('feedback', '');
  show('entry');
}

function result() {
  const n = money($('amount').value);
  $('calcResult').textContent = n === null ? 'Nhập số nguyên VND hoặc phép cộng/trừ' : fmt(n);
}

for (const k of ['7', '8', '9', '+', '4', '5', '6', '−', '1', '2', '3', '⌫', 'C', '0', '000', '=']) {
  const b = node('button', k);
  b.type = 'button';
  b.onclick = () => {
    const a = $('amount');
    if (k === 'C') a.value = '';
    else if (k === '⌫') a.value = a.value.slice(0, -1);
    else if (k === '=') {
      const n = money(a.value);
      if (n !== null) a.value = String(n);
    } else if (a.value.length + k.length <= 100 && (!(k === '+' || k === '−') || /\d$/.test(a.value))) {
      a.value += k;
    }
    result();
  };
  $('keys').append(b);
}

$('amount').oninput = result;
$('categorySearch').oninput = categoryList;
document.querySelectorAll('[data-type]').forEach((b) => {
  b.onclick = () => setType(b.dataset.type);
});
$('add').onclick = () => entry();
$('back').onclick = () => {
  if (S.uncertain) {
    message('feedback', 'Chưa xác nhận kết quả lưu. Thử lại cùng giao dịch trước khi rời màn hình.', true);
    return;
  }
  show('journal');
};
document.querySelectorAll('#nav button').forEach((b) => {
  b.onclick = () => {
    if (S.uncertain) {
      show('entry');
      return;
    }
    show(b.dataset.screen);
  };
});
for (const id of ['ledger', 'wallet', 'month', 'cancelled']) $(id).onchange = load;
$('search').oninput = render;
$('logout').onclick = async () => {
  try {
    await api('/__auth/logout', 'POST', {});
    location.replace('/__auth/google');
  } catch (e) {
    message('email', e.message, true);
  }
};

async function changeStatus(r, action) {
  if (S.busy) return;
  if (!confirm(action === 'cancel' ? 'Hủy giao dịch này?' : 'Khôi phục giao dịch này?')) return;
  S.busy = true;
  try {
    await api('/api/transactions/' + encodeURIComponent(r.id) + '/' + action, 'POST', { expectedRevision: r.revision });
    await load();
  } catch (e) {
    message('status', e.message, true);
  } finally {
    S.busy = false;
  }
}

function lockForm(lock) {
  for (const x of $('form').querySelectorAll('input,select,button')) x.disabled = lock;
  $('back').disabled = lock;
}

$('form').onsubmit = async (e) => {
  e.preventDefault();
  if (S.busy || !S.ready) return;
  const n = money($('amount').value);
  if (n === null || !S.category || !$('date').value) {
    message('feedback', 'Kiểm tra số tiền, danh mục và ngày.', true);
    return;
  }
  const payload = {
    ledgerId: $('entryLedger').value,
    txType: S.type,
    amountVnd: n,
    walletId: $('entryWallet').value,
    categoryId: S.category,
    txDate: $('date').value,
    note: $('note').value.trim(),
    reportFlag: $('excluded').checked ? 'excluded' : 'normal'
  };
  const req = S.uncertain || {
    url: S.editing ? '/api/transactions/' + encodeURIComponent(S.editing.id) : '/api/transactions',
    method: S.editing ? 'PATCH' : 'POST',
    body: S.editing ? { ...payload, expectedRevision: S.editing.revision } : { ...payload, clientRequestId: S.request }
  };
  S.busy = true;
  lockForm(true);
  message('feedback', 'Đang lưu…');
  try {
    await api(req.url, req.method, req.body);
    S.uncertain = null;
    S.busy = false;
    lockForm(false);
    $('month').value = req.body.txDate.slice(0, 7);
    $('ledger').value = 'all';
    $('wallet').value = 'all';
    show('journal');
    await load();
  } catch (err) {
    if (!err.status || err.status >= 500) {
      S.uncertain = req;
      message('feedback', 'Chưa xác nhận lưu. Thử lại cùng giao dịch, không tạo mới.', true);
      lockForm(true);
      $('save').disabled = false;
      $('save').textContent = 'Thử lại lưu';
    } else {
      S.uncertain = null;
      lockForm(false);
      message('feedback', err.message, true);
    }
  } finally {
    S.busy = false;
  }
};

(async () => {
  try {
    $('month').value = today().slice(0, 7);
    const j = await api('/api/me');
    S.catalog = j.catalog;
    $('email').textContent = j.user.email;
    options($('ledger'), j.catalog.ledgers, 'Tổng hợp');
    options($('wallet'), j.catalog.wallets, 'Tất cả ví');
    options($('entryLedger'), j.catalog.ledgers);
    options($('entryWallet'), j.catalog.wallets);
    S.ready = true;
    await load();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  } catch (e) {
    message('status', e.message, true);
  }
})();
