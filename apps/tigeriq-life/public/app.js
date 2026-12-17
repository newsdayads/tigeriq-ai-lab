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


const ICON_PATHS = Object.freeze({
  overview:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  journal:'<path d="M6 3h15v18H6a3 3 0 0 1 0-6h15M6 3a3 3 0 0 0-3 3v12M8 7h9M8 11h6"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  wallet:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 8l13-5M21 10h-6a3 3 0 0 0 0 6h6M15 13h.01"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  edit:'<path d="m14 5 5 5M4 20l5-1L21 7l-4-4L5 15z"/>',
  cancel:'<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
  restore:'<path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/>',
  back:'<path d="m15 18-6-6 6-6"/>',
  save:'<path d="m5 12 4 4L19 6"/>',
  logout:'<path d="M10 4H4v16h6M10 12h11m-4-4 4 4-4 4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  food:'<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3c-3 2-3 8 0 10h3M20 3v18"/>',
  car:'<rect x="3" y="10" width="18" height="8" rx="2"/><path d="m5 10 2-6h10l2 6M6 18v3m12-3v3M6 14h2m8 0h2"/>',
  home:'<path d="m3 10 9-7 9 7M5 9v12h14V9m-9 12v-7h4v7"/>',
  bag:'<path d="M4 8h16l1 13H3zM8 8V6a4 4 0 0 1 8 0v2"/>',
  health:'<path d="M12 21 4 13a5 5 0 0 1 8-6 5 5 0 0 1 8 6zM5 12h4l2-3 2 6 2-3h4"/>',
  book:'<path d="m2 8 10-5 10 5-10 5zM6 10v7a10 10 0 0 0 12 0v-7M22 8v8"/>',
  bill:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM8 7h8m-8 5h8m-8 4h4"/>',
  income:'<path d="M12 3v14m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  expense:'<path d="M12 17V3M7 8l5-5 5 5M4 17v4h16v-4"/>',
  debt:'<circle cx="8" cy="8" r="4"/><path d="M3 21v-3l6-4 5 2 6-3 2 3-9 5z"/>',
  transfer:'<path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4"/>',
  chart:'<path d="M3 3v18h18M7 16l5-6 4 3 5-8"/>',
  gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8c-8 0-8-6-4-5 3 0 4 5 4 5Zm0 0c8 0 8-6 4-5-3 0-4 5-4 5Z"/>',
  fun:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="m10 10 5 3-5 3zM8 3h8"/>',
  phone:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  travel:'<path d="m3 11 18-8-8 18-3-7zM10 14 21 3"/>',
  category:'<path d="M4 3h8l9 9-9 9-9-9V4z"/><circle cx="8" cy="8" r="1"/>'
});
function vectorIcon(key) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('fill','none'); svg.setAttribute('stroke','currentColor');
  svg.setAttribute('stroke-width','1.8'); svg.setAttribute('stroke-linecap','round');
  svg.setAttribute('stroke-linejoin','round'); svg.setAttribute('aria-hidden','true');
  svg.classList.add('vector-icon');
  svg.innerHTML=ICON_PATHS[key]||ICON_PATHS.category;
  return svg;
}
const CATEGORY_RULES = [
  ['transfer', /chuyen (tien|khoan|vi|den|di)|transfer/],
  ['debt', /\b(?:no|vay|cho vay|tra gop|tiet kiem|tin dung)\b/],
  ['chart', /dau tu|co phieu|lai suat|chung khoan/],
  ['health', /suc khoe|thuoc|benh|y te|kham|bao hiem/],
  ['book', /hoc|giao duc|sach|truong|khoa hoc/],
  ['food', /an uong|an sang|an trua|an toi|an vat|ca phe|cafe|thuc pham|nha hang|do an|do uong|di cho/],
  ['car', /\b(?:xe|xang|nhien lieu|gui xe|di chuyen|giao thong|taxi|sac dien|bao duong)\b/],
  ['home', /gia dinh|tien nha|nha cua|nha o|thue nha|noi that|con cai/],
  ['phone', /dien thoai|internet|wifi|vien thong|di dong/],
  ['bill', /hoa don|tien dien|tien nuoc|phi|dich vu|thue/],
  ['gift', /qua tang|tu thien|mung|sinh nhat|cuoi/],
  ['bag', /mua sam|quan ao|giay|my pham|lam dep|do dung|shopping/],
  ['travel', /du lich|khach san|may bay|ve tau/],
  ['fun', /giai tri|the thao|phim|ve so|game/],
  ['income', /luong|thu nhap|thuong|hoa hong|tien ban|thu nhap them/]
];
function categoryStyle(category) {
  const name=clean(category?.label||'');
  const match=CATEGORY_RULES.find(([,rx])=>rx.test(name));
  return match?.[0]||(category?.type==='income'?'income':'category');
}
function categoryIcon(category) {
  const key=categoryStyle(category);
  const el=node('span',undefined,'category-icon tone-'+key);
  el.append(vectorIcon(key)); el.setAttribute('aria-hidden','true');
  return el;
}
function decorateButton(b,key) {
  if(!b)return;
  b.classList.add('with-icon');
  b.prepend(vectorIcon(key));
}
function decorateControls(){
  const map={home:'overview',journal:'journal',account:'user'};
  document.querySelectorAll('#nav button').forEach(b=>decorateButton(b,map[b.dataset.screen]));
  for(const [id,k] of Object.entries({add:'plus',back:'back',logout:'logout',save:'save'}))decorateButton($(id),k);
  document.querySelectorAll('[data-type]').forEach(b=>decorateButton(b,b.dataset.type));
  for(const [id,k] of Object.entries({ledger:'journal',wallet:'wallet',month:'calendar',entryLedger:'journal',entryWallet:'wallet',date:'calendar',categorySearch:'search'})){
    const input=$(id); if(!input?.parentElement)return;
    const label=input.parentElement; const first=label.firstChild;
    if(first?.nodeType===3){
      const title=node('span',first.textContent,'field-title');
      title.prepend(vectorIcon(k));label.replaceChild(title,first);
    }
  }
}
function setButtonLabel(button,text,key){
  button.replaceChildren(vectorIcon(key),document.createTextNode(text));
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

function showSessionNotice() {
  if(document.getElementById('sessionNotice'))return;
  const banner=node('div',undefined,'session-notice');
  banner.id='sessionNotice';banner.setAttribute('role','alert');
  banner.append(node('span','Phiên đăng nhập cần được xác nhận lại.'));
  const link=node('a','Đăng nhập lại','primary');
  link.href='/__auth/google';banner.append(link);
  document.querySelector('main').prepend(banner);
}
async function api(url, method = 'GET', body) {
  const r = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (r.status === 401) {
    const e = new Error('Phiên đăng nhập đã hết hoặc không còn khả dụng. Vui lòng mở lại phiên.');
    e.status = 401;
    showSessionNotice();
    throw e;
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
    document.documentElement.dataset.theme === 'dark' ? '#111827' : '#F5F7FA';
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
    const cat=S.catalog.categories.find(c=>c.id===id);
    const title=node('span',undefined,'report-category');
    title.append(categoryIcon(cat),node('span',label(S.catalog.categories,id)));
    s.append(title,node('b',fmt(v.expenseVnd)));
    const bar = node('div', undefined, 'bar');
    const fill = node('i',undefined,'tone-'+categoryStyle(cat));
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
      const icon = categoryIcon(S.catalog.categories.find(c=>c.id===r.categoryId));
      const mid = node('div');
      mid.append(
        node('div', name, 'tx-name'),
        node('small', label(S.catalog.wallets, r.walletId) + (r.note ? ' · ' + r.note : '')),
        node('small', (r.reportFlag === 'excluded' ? 'Loại báo cáo · ' : '') + (r.status === 'cancelled' ? 'Đã hủy' : ''))
      );
      const right = node('div', undefined, 'tx-right');
      const actions = node('div', undefined, 'actions');
      right.append(node('b', (r.txType === 'income' ? '+' : '−') + fmt(r.amountVnd), r.txType));
      const action = (text, key, fn) => {
        const b = node('button', text);
        b.type = 'button';
        decorateButton(b,key);
        b.onclick = fn;
        actions.append(b);
      };
      if (r.status === 'active') {
        action('Sửa', 'edit', () => entry(r));
        action('Hủy', 'cancel', () => changeStatus(r, 'cancel'));
      } else {
        action('Khôi phục', 'restore', () => changeStatus(r, 'restore'));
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

let expandedCategories = false;
function rankedCategories(catalog, rows, type, ledger, wallet) {
  const counts=new Map();
  for(const r of rows){
    if(r.status!=='active'||r.txType!==type||r.ledgerId!==ledger||r.walletId!==wallet)continue;
    counts.set(r.categoryId,(counts.get(r.categoryId)||0)+1);
  }
  return catalog.filter(c=>c.type===type).slice().sort((a,b)=>
    (counts.get(b.id)||0)-(counts.get(a.id)||0)||a.label.localeCompare(b.label,'vi'));
}
function categoryList() {
  const box=$('categories');
  box.replaceChildren();
  const q=clean($('categorySearch').value).trim();
  const all=rankedCategories(S.catalog.categories,S.rows,S.type,$('entryLedger').value,$('entryWallet').value);
  let shown=all.filter(c=>clean(c.label).includes(q));
  if(!expandedCategories&&!q){
    shown=shown.slice(0,8);
    const chosen=all.find(c=>c.id===S.category);
    if(chosen&&!shown.some(c=>c.id===chosen.id))shown=[...shown.slice(0,7),chosen];
  }
  $('categorySearchField').hidden=!expandedCategories;
  $('allCategories').setAttribute('aria-expanded',String(expandedCategories));
  $('allCategories').textContent=expandedCategories?'Thu gọn':'Tất cả';
  $('categoryHint').textContent=expandedCategories?'Tìm và chọn danh mục': 'Ưu tiên danh mục trong kỳ và ví đang chọn';
  for(const c of shown){
    const button=node('button',undefined,'category-choice');
    button.append(categoryIcon(c),node('span',c.label));
    button.type='button';button.dataset.category=c.id;
    button.setAttribute('aria-pressed',String(S.category===c.id));
    button.onclick=()=>{S.category=c.id;categoryList();};
    box.append(button);
  }
  if(!shown.length)box.append(node('p','Không tìm thấy danh mục.'));
}
$('allCategories').onclick=()=>{
  expandedCategories=!expandedCategories;
  if(!expandedCategories)$('categorySearch').value='';
  categoryList();
  if(expandedCategories)$('categorySearch').focus();
};
for(const id of ['entryLedger','entryWallet'])$(id).onchange=()=>{if(S.catalog)categoryList();};

function setType(type) {
  S.type = type;
  S.category = null;
  document.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
  categoryList();
}

function readEntryPreference(){
  try{const p=JSON.parse(localStorage.getItem('life-entry-preference')||'{}');return p&&typeof p==='object'?p:{};}catch{return {};}
}
function saveEntryPreference(payload){
  if(payload.ledgerId==='legacy'||S.catalog.wallets.find(w=>w.id===payload.walletId)?.legacy)return;
  try{localStorage.setItem('life-entry-preference',JSON.stringify({ledger:payload.ledgerId,wallet:payload.walletId}));}catch{}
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
  setButtonLabel($('save'),r?'Cập nhật':'Lưu giao dịch','save');
  $('form').reset();
  $('categorySearch').value = '';
  expandedCategories=false;
  $('extraDetails').open=Boolean(r?.reportFlag==='excluded');

  // Do not auto-select legacy ledger/wallet when creating a new transaction
  const ledgerOpts = r ? S.catalog.ledgers : S.catalog.ledgers.filter((l) => l.id !== 'legacy');
  const walletOpts = r ? S.catalog.wallets : S.catalog.wallets.filter((w) => !w.legacy);
  options($('entryLedger'), ledgerOpts);
  options($('entryWallet'), walletOpts);

  setType(r?.txType || 'expense');
  S.category = r?.categoryId || null;
  const last=readEntryPreference();
  const valid=(items,id)=>items.some(x=>x.id===id);
  $('entryLedger').value=r?.ledgerId||(valid(ledgerOpts,$('ledger').value)?$('ledger').value:valid(ledgerOpts,last.ledger)?last.ledger:ledgerOpts[0]?.id||'');
  $('entryWallet').value=r?.walletId||(valid(walletOpts,$('wallet').value)?$('wallet').value:valid(walletOpts,last.wallet)?last.wallet:walletOpts[0]?.id||'');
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

// Backup / Restore
const $backupStatus = $('backupStatus');
const $backupPassword = $('backupPassword');
const $backupNow = $('backupNow');
const $backupLatest = $('backupLatest');
const $backupRestore = $('backupRestore');

function backupMessage(text, error = false) {
  $backupStatus.textContent = text;
  $backupStatus.classList.toggle('error', error);
}

$backupNow.onclick = async () => {
  if (S.busy) return;
  S.busy = true;
  backupMessage('Đang sao lưu…');
  try {
    const j = await api('/api/backup', 'POST', { encryptionPassword: $backupPassword.value });
    backupMessage(`Đã sao lưu ${j.transactionCount} giao dịch → ${j.file}`, false);
    $backupPassword.value = '';
  } catch (e) {
    backupMessage(e.message, true);
  } finally {
    S.busy = false;
  }
};

$backupLatest.onclick = async () => {
  try {
    const j = await api('/api/backup/latest', 'GET');
    const r = await fetch('/api/backup/download', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: j.file }),
    });
    if (!r.ok) throw new Error('Tải xuống thất bại');
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = j.file;
    a.click();
    URL.revokeObjectURL(url);
    backupMessage('Đã tải bản sao lưu: ' + j.file, false);
  } catch (e) {
    backupMessage(e.message, true);
  }
};

$backupRestore.onclick = async () => {
  if (S.busy) return;
  if (!confirm('Khôi phục sẽ ghi đè dữ liệu hiện tại. Tiếp tục?')) return;
  S.busy = true;
  backupMessage('Đang khôi phục…');
  try {
    const j = await api('/api/restore', 'POST', {
      file: 'latest',
      encryptionPassword: $backupPassword.value,
    });
    backupMessage(`Đã khôi phục: inserted=${j.inserted}, replayed=${j.replayed}`, false);
    await load();
  } catch (e) {
    backupMessage(e.message, true);
  } finally {
    S.busy = false;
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
    saveEntryPreference(req.body);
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
      setButtonLabel($('save'),'Thử lại lưu','restore');
    } else {
      S.uncertain = null;
      lockForm(false);
      message('feedback', err.message, true);
    }
  } finally {
    S.busy = false;
  }
};

decorateControls();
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
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw-v021-1.js', {updateViaCache:'none'}).catch(() => {});
  } catch (e) {
    message('status', e.message, true);
  }
})();
