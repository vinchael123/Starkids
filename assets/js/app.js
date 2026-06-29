// ============================================
// StarKids v3 - app.js (Clean Rewrite)
// ============================================
const API = './api/index.php';

// Helper: resolve image path relative to project root
function imgSrc(image_path) {
  if (!image_path) return null;
  // Already absolute URL
  if (image_path.startsWith('http')) return image_path;
  // Relative path — resolve from app root (same level as index.html)
  return image_path;
}

// ---- FONNTE CONFIG ----
const FONNTE_TOKEN = 'e4Vg6PL2TZQk9kobrXJS';

// ============================================
// API HELPER
// ============================================
async function api(resource, method = 'GET', body = null, params = {}) {
  const url = new URL(API, location.href);
  url.searchParams.set('resource', resource);
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== '') url.searchParams.set(k, v);
  }
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  try {
    const res = await fetch(url, opts);
    return await res.json();
  } catch(e) {
    return { success: false, message: 'Tidak dapat terhubung ke server: ' + e.message };
  }
}

// ============================================
// GLOBAL STATE
// ============================================
let currentUser   = null;
let _katCache     = [];
let _supCache     = [];
let _produkAll    = [];
let _cart         = [];
let _pgDraft      = [];
let _pgSkuLocked  = false;
let _pgInitialized = false; // agar draft tidak hilang saat pindah halaman
let _pgItemFoto   = null; // foto barang yang sedang diinput (File)
let _lapData      = { transaksi: [] };
let _histJualData = [];

// ============================================
// HELPERS
// ============================================
const fmt = n => 'Rp ' + (Number(n)||0).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtDate = d => new Date(d).toLocaleDateString('id-ID', { day:'2-digit', month:'2-digit', year:'numeric' });
const fmtDT   = d => new Date(d).toLocaleString('id-ID',   { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });

function showToast(msg, type = 'info') {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.innerHTML = `<span>${{success:'✅',error:'❌',info:'💡'}[type]||''}</span><span>${msg}</span>`;
  c.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function openModal(id)  { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  if (id === 'modal-produk') {
    // Reset stok field
    const stokEl = document.getElementById('mp-stok');
    if (stokEl) {
      stokEl.readOnly = false; stokEl.style.opacity = ''; stokEl.style.cursor = ''; stokEl.title = '';
      stokEl.oninput = null;
      delete stokEl.dataset.originalStok;
    }
    // Reset label stok
    const stokLabel = document.getElementById('mp-stok-label');
    if (stokLabel) stokLabel.textContent = 'Stok Awal';
    // Sembunyikan notice
    const notice = document.getElementById('mp-locked-notice');
    if (notice) notice.classList.add('hidden');
    // Reset catatan label & style
    const labelEl = document.getElementById('mp-catatan-label');
    if (labelEl) labelEl.innerHTML = 'Keterangan Edit';
    const inputEl = document.getElementById('mp-catatan');
    if (inputEl) { inputEl.style.borderColor = ''; inputEl.placeholder = 'Alasan perubahan...'; }
  }
}
function togglePass(id) { const el = document.getElementById(id); el.type = el.type === 'password' ? 'text' : 'password'; }

function showMsg(elId, msg, type = 'error') {
  const el = document.getElementById(elId);
  if (!el) return;
  // Reset style
  el.style.background  = '';
  el.style.borderColor = '';
  el.style.color       = '';
  if (type === 'success') { el.style.background='rgba(34,197,94,0.1)'; el.style.borderColor='rgba(34,197,94,0.4)'; el.style.color='#86efac'; }
  if (type === 'info')    { el.style.background='rgba(245,196,0,0.1)'; el.style.borderColor='rgba(245,196,0,0.4)'; el.style.color='#f5c400'; }
  el.textContent  = msg;
  el.style.display = 'block'; // Pakai display karena modal-forgot tidak pakai class hidden
}

// ============================================
// AUTH
// ============================================
function showLoginError(msg) {
  const el = document.getElementById('login-err');
  if (!el) return;
  el.textContent    = msg;
  el.style.display  = 'block';
  const pass = document.getElementById('loginPass');
  if (pass) pass.style.borderColor = '#ef4444';
}
function clearLoginError() {
  const el = document.getElementById('login-err');
  if (!el) return;
  el.textContent   = '';
  el.style.display = 'none';
  const pass = document.getElementById('loginPass');
  if (pass) pass.style.borderColor = '';
}

async function doLogin() {
  clearLoginError();
  const u = document.getElementById('loginUser').value.trim();
  const p = document.getElementById('loginPass').value.trim();
  if (!u || !p) { showLoginError('Username dan password wajib diisi!'); return; }
  const btn = document.querySelector('.btn-login');
  if (btn) { btn.textContent = 'Masuk...'; btn.disabled = true; }
  try {
    const res = await api('login', 'POST', { username: u, password: p });
    if (!res.success) { showLoginError(res.message || 'Login gagal'); return; }
    currentUser = res.data;
    enterApp();
  } catch(e) {
    showLoginError('Tidak dapat terhubung ke server.');
  } finally {
    if (btn) { btn.textContent = 'MASUK'; btn.disabled = false; }
  }
}

function enterApp() {
  const pgLogin = document.getElementById('pg-login'); if(pgLogin) pgLogin.style.display = 'none';
  const pgApp = document.getElementById('pg-app'); if(pgApp) pgApp.style.display = 'block';
  const nu = document.getElementById('navUser'); if(nu) nu.innerHTML = `<span>${currentUser.name}</span> · ${currentUser.role.toUpperCase()}`;
  document.querySelectorAll('.admin-only').forEach(el => {
    el.style.display = currentUser.role === 'admin' ? '' : 'none';
  });
  navigate('dashboard');
}

function doLogout() {
  currentUser = null; _cart = []; _pgDraft = []; _pgInitialized = false;
  const pgApp2 = document.getElementById('pg-app'); if(pgApp2) pgApp2.style.display = 'none';
  const pgLogin2 = document.getElementById('pg-login'); if(pgLogin2) pgLogin2.style.display = 'flex';
  document.getElementById('loginUser').value = '';
  document.getElementById('loginPass').value = '';
}

// ============================================
// RESET PASSWORD VIA OTP WHATSAPP
// ============================================
let _otpPhone = '';

function showOTP() { showForgotPassword(); }
function showForgotPassword() {
  // Reset OTP modal
  document.getElementById('otp-step1').style.display = 'block';
  document.getElementById('otp-step2').style.display = 'none';
  const phone = document.getElementById('otp-phone'); if(phone) phone.value='';
  const kode  = document.getElementById('otp-kode');  if(kode)  kode.value='';
  const pass  = document.getElementById('otp-pass');  if(pass)  pass.value='';
  const pass2 = document.getElementById('otp-pass2'); if(pass2) pass2.value='';
  setOtpMsg('msg1',''); setOtpMsg('msg2','');
  _otpPhone = '';
  document.getElementById('modal-otp').style.display = 'flex';
}

function setOtpMsg(id, msg, type='') {
  const el = document.getElementById('otp-'+id);
  if (!el) return;
  el.textContent = msg;
  el.className = 'otp-msg' + (type ? ' '+type : '');
}

function _oldShowForgotPassword() {
  clearLoginError();
  // Reset form
  ['otp-phone','otp-kode','otp-pass','otp-pass2'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  // Reset pesan error
  setOtpMsg('msg1',''); setOtpMsg('msg2','');
  // Tampilkan step 1
  document.getElementById('otp-step1').style.display = 'block';
  document.getElementById('otp-step2').style.display = 'none';
  _otpPhone = '';
  // Tampilkan modal langsung (bukan pakai openModal karena modal di body level)
  const modal = document.getElementById('modal-otp');
  modal.style.display = 'flex';
}

function closeForgot() {
  document.getElementById('modal-otp').style.display = 'none';
}

function backToStep1() {
  document.getElementById('otp-step1').style.display = 'block';
  document.getElementById('otp-step2').style.display = 'none';
  const m1 = document.getElementById('otp-msg2');
  if (m1) { m1.style.display = 'none'; m1.textContent = ''; }
}

async function kirimOTP(resend = false) {
  const phone = document.getElementById('otp-phone').value.trim();
  if (!phone) { setOtpMsg('msg1', 'Nomor HP wajib diisi!'); return; }
  const btn = document.getElementById('btn-otp-kirim');
  if (btn) { btn.textContent = '⏳ Mengirim...'; btn.disabled = true; }
  try {
    const url = new URL(API, location.href);
    url.searchParams.set('resource', 'otp');
    url.searchParams.set('action', 'kirim');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone })
    });
    const data = await res.json();
    if (!data.success) { setOtpMsg('msg1', data.message || 'Gagal kirim OTP', 'err'); return; }
    _otpPhone = phone;
    document.getElementById('otp-step1').style.display = 'none';
    document.getElementById('otp-step2').style.display = 'block';
    setOtpMsg('msg2', '✅ OTP dikirim ke WhatsApp ' + phone + (data.user_name ? ' (' + data.user_name + ')' : ''), 'ok');
    const k = document.getElementById('otp-kode'); if(k) k.focus();
  } catch(e) {
    setOtpMsg('msg1', 'Error: ' + e.message, 'err');
  } finally {
    if (btn) { btn.textContent = '📱 Kirim OTP ke WhatsApp'; btn.disabled = false; }
  }
}

async function verifyOTP() { return verifikasiOTP(); }
async function verifikasiOTP() {
  const kode    = document.getElementById('otp-kode')?.value.trim()  || '';
  const newpass = document.getElementById('otp-pass')?.value.trim()   || '';
  const konfirm = document.getElementById('otp-pass2')?.value.trim()  || '';
  if (!kode || kode.length < 6)   { setOtpMsg('msg2', 'Masukkan kode OTP 6 digit!', 'err'); return; }
  if (!newpass)                   { setOtpMsg('msg2', 'Password baru wajib diisi!', 'err'); return; }
  if (newpass.length < 6)        { setOtpMsg('msg2', 'Password minimal 6 karakter!', 'err'); return; }
  if (newpass !== konfirm)       { setOtpMsg('msg2', 'Konfirmasi password tidak cocok!', 'err'); return; }
  try {
    const url = new URL(API, location.href);
    url.searchParams.set('resource', 'otp');
    url.searchParams.set('action', 'verifikasi');
    const res  = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ phone: _otpPhone, kode, password: newpass }) });
    const data = await res.json();
    if (!data.success) { setOtpMsg('msg2', data.message, 'err'); return; }
    setOtpMsg('msg2', '✅ ' + data.message, 'ok');
    setTimeout(() => { document.getElementById('modal-otp').style.display='none'; showToast('Password berhasil diubah! Silakan login.', 'success'); }, 2000);
  } catch(e) {
    setOtpMsg('msg2', 'Error: ' + e.message, 'err');
  }
}

// ============================================
// NAVIGATION
// ============================================
function navigate(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-link').forEach(b => b.classList.remove('active'));
  const pg  = document.getElementById('page-' + page); if (pg) pg.classList.add('active');
  const btn = document.querySelector(`[data-page="${page}"]`); if (btn) btn.classList.add('active');
  const map = {
    dashboard:  renderDashboard,
    penjualan:  initPenjualan,
    produk:     initProduk,
    stok:       initStok,
    pengadaan:  initPengadaan,
    supplier:   initSupplier,
    users:      renderUsers,
    laporan:    lapToday,
  };
  if (map[page]) map[page]();
}

// ============================================
// CACHE HELPERS
// ============================================
async function loadKat() {
  const res = await api('kategori', 'GET', null, { status: 'enable' });
  _katCache = res.data || [];
  return _katCache;
}

async function loadSup() {
  const res = await api('suppliers');
  _supCache = res.data || [];
  return _supCache;
}

function fillKatSelect(id, withAll = false) {
  const el = document.getElementById(id); if (!el) return;
  const val = el.value;
  el.innerHTML = withAll ? '<option value="">Semua Kategori</option>' : '<option value="">-- Pilih Kategori --</option>';
  _katCache.forEach(k => el.innerHTML += `<option value="${k.id}">${k.name}</option>`);
  if (val) el.value = val;
}

function fillSupSelect(id) {
  const el = document.getElementById(id); if (!el) return;
  el.innerHTML = '<option value="">-- Pilih Supplier --</option>';
  _supCache.forEach(s => el.innerHTML += `<option value="${s.id}">${s.name}</option>`);
}

function fillAllKatSelects() {
  ['prod-kat-filter','stok-kat-filter','pos-kat-filter'].forEach(id => fillKatSelect(id, true));
  ['mp-kat','pg-kat'].forEach(id => fillKatSelect(id, false));
}

// ============================================
// DASHBOARD
// ============================================
async function renderDashboard() {
  const today = new Date().toISOString().slice(0,10);
  const [pr, pgr, lr] = await Promise.all([
    api('produk', 'GET', null, { status:'enable' }),
    api('pengadaan', 'GET', null, { status:'pending' }),
    api('laporan', 'GET', null, { from: today, to: today }),
  ]);
  const prods   = pr.data || [];
  const pending = (pgr.data || []).length;
  const lap     = lr.summary || {};
  const lowStok = prods.filter(p => parseInt(p.stok) <= 5);

  document.getElementById('dash-pending').textContent  = pending;
  document.getElementById('dash-products').textContent = prods.length;
  document.getElementById('dash-today').textContent    = lap.total_transaksi || 0;
  document.getElementById('dash-lowstock').textContent = lowStok.length;

  document.getElementById('dash-top-products').innerHTML =
    (lr.top_produk||[]).slice(0,5).map((p,i) =>
      `<tr><td>${i+1}</td><td>${p.name}</td><td>${p.total_qty}</td><td class="text-accent">${fmt(p.total_omzet)}</td></tr>`
    ).join('') || '<tr><td colspan="4" class="text-muted" style="text-align:center;padding:14px;">Belum ada data</td></tr>';

  document.getElementById('dash-recent-sales').innerHTML =
    (lr.transaksi||[]).slice(0,5).map(s =>
      `<tr><td class="text-accent">${s.kode_transaksi}</td><td>${s.nama_kasir||'-'}</td><td>${fmt(s.total_penjualan)}</td><td class="text-muted">${fmtDate(s.tgl_transaksi)}</td></tr>`
    ).join('') || '<tr><td colspan="4" class="text-muted" style="text-align:center;padding:14px;">Belum ada transaksi</td></tr>';

  document.getElementById('dash-lowstock-table').innerHTML =
    lowStok.map(p =>
      `<tr><td class="text-muted">${p.sku}</td><td>${p.name}</td><td>${p.nama_kategori||'-'}</td><td><b class="text-red">${p.stok}</b></td></tr>`
    ).join('') || '<tr><td colspan="4" class="text-muted" style="text-align:center;padding:14px;">Semua stok aman ✅</td></tr>';
}

// ============================================
// PENJUALAN / POS
// ============================================
async function initPenjualan() {
  _cart = [];
  renderCart();
  await loadKat();
  fillKatSelect('pos-kat-filter', true);
  const res = await api('produk', 'GET', null, { status: 'enable' });
  _produkAll = res.data || [];
  posSearch();
  loadHistJual();
}

function posSearch() {
  const q     = (document.getElementById('pos-search')?.value || '').toLowerCase();
  const katId = document.getElementById('pos-kat-filter')?.value || '';
  const el    = document.getElementById('pos-results');

  let filtered = _produkAll.filter(p => {
    const mQ = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
    const mK = !katId || String(p.id_kategori) === String(katId);
    return mQ && mK;
  });

  if (!q && !katId) {
    el.innerHTML = `<div class="text-muted mt-2" style="font-size:12px;">Ketik nama/SKU atau pilih kategori — ${_produkAll.length} produk tersedia</div>`;
    return;
  }
  if (!filtered.length) { el.innerHTML = '<div class="text-muted" style="padding:14px;text-align:center;">Produk tidak ditemukan</div>'; return; }

  el.innerHTML = filtered.slice(0,15).map(p => {
    const stok  = parseInt(p.stok);
    const habis = stok <= 0;
    const sc    = stok <= 0 ? 'var(--red)' : stok <= 5 ? 'var(--accent)' : 'var(--green)';
    const src   = imgSrc(p.image_path);
    const img   = src
      ? `<img src="${src}" onerror="this.onerror=null;this.src='';this.outerHTML='<div style=\\'width:42px;height:42px;background:var(--surface2);border-radius:6px;margin-right:10px;display:flex;align-items:center;justify-content:center;font-size:18px;\\'>🏷</div>';" style="width:42px;height:42px;object-fit:cover;border-radius:6px;margin-right:10px;flex-shrink:0;">`
      : `<div style="width:42px;height:42px;background:var(--surface2);border-radius:6px;margin-right:10px;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;">🏷</div>`;
    const kat = p.nama_kategori ? `<span style="font-size:10px;background:rgba(245,196,0,0.1);color:var(--accent);padding:1px 6px;border-radius:10px;">${p.nama_kategori}</span>` : '';
    return `<div onclick="${habis?'':('addToCart('+p.id+')')}"
      style="padding:10px 12px;border-radius:8px;cursor:${habis?'not-allowed':'pointer'};display:flex;align-items:center;
      margin-bottom:4px;background:var(--surface2);border:1px solid var(--border);
      transition:border-color 0.15s;opacity:${habis?'0.5':'1'};"
      ${!habis?'onmouseover="this.style.borderColor=\'var(--accent)\'" onmouseout="this.style.borderColor=\'var(--border)\'"':''}>
      ${img}
      <div style="flex:1;min-width:0;">
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <span class="fw-bold">${p.name}</span>${kat}
        </div>
        <div style="font-size:11px;color:var(--muted);">${p.sku} · Stok: <b style="color:${sc}">${stok}</b></div>
      </div>
      <div style="text-align:right;">
        <div class="text-accent fw-bold">${fmt(p.harga_jual)}</div>
        ${habis?'<div style="font-size:10px;color:var(--red);">HABIS</div>':''}
      </div>
    </div>`;
  }).join('');
}

function addToCart(prodId) {
  const p = _produkAll.find(x => x.id == prodId);
  if (!p || parseInt(p.stok) <= 0) { showToast('Stok habis!', 'error'); return; }
  const ex = _cart.find(c => c.id_produk == prodId);
  if (ex) {
    if (ex.qty >= parseInt(p.stok)) { showToast('Melebihi stok tersedia!', 'error'); return; }
    ex.qty++;
  } else {
    _cart.push({ id_produk: p.id, name: p.name, harga: parseFloat(p.harga_jual), qty: 1, maxQty: parseInt(p.stok) });
  }
  renderCart();
}

function removeCart(id) { _cart = _cart.filter(c => c.id_produk != id); renderCart(); }

function updateQty(id, d) {
  const item = _cart.find(c => c.id_produk == id);
  if (!item) return;
  item.qty += d;
  if (item.qty <= 0) _cart = _cart.filter(c => c.id_produk != id);
  else if (item.qty > item.maxQty) { item.qty = item.maxQty; showToast('Melebihi stok!', 'error'); }
  renderCart();
}

function renderCart() {
  const empty = document.getElementById('cart-empty');
  const items = document.getElementById('cart-items');
  if (!_cart.length) { empty.classList.remove('hidden'); items.innerHTML = ''; calcTotal(); return; }
  empty.classList.add('hidden');
  items.innerHTML = _cart.map(c => `
    <div class="cart-item">
      <div><div class="fw-bold">${c.name}</div><div class="text-muted" style="font-size:12px;">${fmt(c.harga)} × ${c.qty} = <span class="text-accent">${fmt(c.harga*c.qty)}</span></div></div>
      <div class="qty-ctrl">
        <button class="qty-btn" onclick="updateQty(${c.id_produk},-1)">−</button>
        <span style="min-width:22px;text-align:center;font-weight:800;">${c.qty}</span>
        <button class="qty-btn" onclick="updateQty(${c.id_produk},1)">+</button>
        <button class="qty-btn" style="color:var(--red)" onclick="removeCart(${c.id_produk})">✕</button>
      </div>
    </div>`).join('');
  calcTotal();
}

function calcTotal() {
  const sub  = _cart.reduce((s,c) => s + c.harga*c.qty, 0);
  const disk = parseFloat(document.getElementById('pos-diskon')?.value) || 0;
  const tot  = Math.max(0, sub - disk);
  document.getElementById('sum-subtotal').textContent = fmt(sub);
  document.getElementById('sum-diskon').textContent   = fmt(disk);
  document.getElementById('sum-total').textContent    = fmt(tot);
}

async function posBayar() {
  if (!_cart.length) { showToast('Keranjang masih kosong!', 'error'); return; }
  const diskon   = parseFloat(document.getElementById('pos-diskon').value) || 0;
  const subtotal = _cart.reduce((s,c) => s + c.harga*c.qty, 0);
  const total    = Math.max(0, subtotal - diskon);
  const discEach = _cart.length ? diskon/_cart.length : 0;
  const items    = _cart.map(c => ({ id_produk:c.id_produk, qty:c.qty, harga:c.harga, nilai_diskon:Math.round(discEach), total:c.harga*c.qty }));
  const res = await api('penjualan', 'POST', { id_user:currentUser.id, total_penjualan:total, diskon, items });
  if (!res.success) { showToast(res.message, 'error'); return; }
  tampilStruk({ kode_transaksi:res.kode_transaksi, tgl_transaksi:new Date().toISOString() }, _cart, subtotal, diskon, total);
  _cart = [];
  document.getElementById('pos-diskon').value = '0';
  renderCart();
  const pr = await api('produk', 'GET', null, { status:'enable' });
  _produkAll = pr.data || [];
  posSearch();
  loadHistJual();
}

function tampilStruk(sale, items, sub, disk, tot) {
  document.getElementById('receipt-date').textContent     = fmtDT(sale.tgl_transaksi);
  document.getElementById('receipt-subtotal').textContent = fmt(sub);
  document.getElementById('receipt-diskon').textContent   = fmt(disk);
  document.getElementById('receipt-total').textContent    = fmt(tot);
  document.getElementById('receipt-kasir').textContent    = `Kasir: ${currentUser.name} | No: ${sale.kode_transaksi}`;
  document.getElementById('receipt-items').innerHTML = items.map(c =>
    `<div class="receipt-row"><span>${c.name} (${c.qty}x)</span><span>${fmt(c.harga*c.qty)}</span></div>`
  ).join('');
  document.getElementById('receipt-modal').classList.remove('hidden');
}
function closeStruk() {
  document.getElementById('receipt-modal').classList.add('hidden');
}
// Klik di luar struk untuk tutup
document.addEventListener('DOMContentLoaded', () => {
  const rm = document.getElementById('receipt-modal');
  if (rm) rm.addEventListener('click', e => { if (e.target === rm) closeStruk(); });
});
function printStruk() {
  const c = document.querySelector('.receipt-box').innerHTML;
  const w = window.open('','','width=400,height=600');
  w.document.write(`<html><head><style>body{font-family:monospace;font-size:13px;padding:14px;}.receipt-actions{display:none;}</style></head><body>${c}</body></html>`);
  w.document.close(); w.print();
}

async function loadHistJual() {
  if (currentUser?.role !== 'admin') return;
  const from = document.getElementById('hist-jual-from')?.value;
  const to   = document.getElementById('hist-jual-to')?.value;
  const p    = {};
  if (from) p.from = from;
  if (to)   p.to   = to + 'T23:59:59';
  const res  = await api('penjualan', 'GET', null, { ...p, limit:100 });
  _histJualData = res.data || [];
  const tbody = document.getElementById('hist-jual-tbody');
  if (!tbody) return;
  tbody.innerHTML = _histJualData.length
    ? _histJualData.map(r => `<tr>
        <td class="text-accent">${r.kode_transaksi}</td>
        <td>${r.nama_kasir||'-'}</td>
        <td class="fw-bold">${fmt(r.total_penjualan)}</td>
        <td>${fmt(r.diskon)}</td>
        <td class="text-muted">${fmtDate(r.tgl_transaksi)}</td>
        <td><button class="btn btn-secondary btn-xs" onclick="showDetail(${r.id},'jual')">Detail</button></td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:14px;">Belum ada transaksi</td></tr>';
}

function showDetail(id, src) {
  const data = src === 'jual' ? _histJualData : (_lapData.transaksi || []);
  const trx  = data.find(r => r.id == id);
  if (!trx) { showToast('Data tidak ditemukan', 'error'); return; }
  document.getElementById('modal-detail-title').textContent = 'Detail: ' + trx.kode_transaksi;
  const det = trx.detail || [];
  document.getElementById('modal-detail-tbody').innerHTML = det.length
    ? det.map(d => `<tr><td>${d.nama_produk||'-'}</td><td class="text-muted">${d.sku||'-'}</td><td>${d.qty}</td><td>${fmt(d.harga)}</td><td class="text-accent fw-bold">${fmt(d.total)}</td></tr>`).join('')
    : '<tr><td colspan="5" class="text-muted" style="text-align:center;padding:14px;">Tidak ada detail</td></tr>';
  openModal('modal-detail');
}

// ============================================
// PRODUK
// ============================================
async function initProduk() {
  await Promise.all([loadKat(), loadSatuan()]);
  fillKatSelect('prod-kat-filter', true);
  fillKatSelect('mp-kat', false);
  fillSatuanSelect('mp-satuan');
  initSidePanel();
  renderProduk();
}

async function renderProduk() {
  const q      = (document.getElementById('prod-search')?.value || '').toLowerCase();
  const katId  = document.getElementById('prod-kat-filter')?.value || '';
  const status = document.getElementById('prod-status-filter')?.value || '';
  const res    = await api('produk', 'GET', null, { search:q, id_kategori:katId, status });
  const list   = res.data || [];
  document.getElementById('prod-badge').textContent = `${list.length} Produk`;
  const grid  = document.getElementById('prod-grid');
  const empty = document.getElementById('prod-empty');
  const isAdmin = currentUser.role === 'admin';

  // Saat list kosong
  if (!list.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  grid.innerHTML = list.map(p => {
    const stok = parseInt(p.stok);
    const sc   = stok <= 0 ? 'var(--red)' : stok <= 5 ? 'var(--accent)' : 'var(--green)';
    const src  = imgSrc(p.image_path);
    const img  = src
      ? `<img src="${src}" alt="${p.name}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';">
         <span class="prod-card-img-fallback" style="display:none;font-size:36px;">🏷️</span>`
      : `<span style="font-size:36px;">🏷️</span>`;
    return `<div class="prod-card ${p.status==='disable'?'disabled':''}">
      <span class="prod-status-badge ${p.status}">${p.status==='enable'?'Aktif':'Nonaktif'}</span>
      <div class="prod-card-img">${img}</div>
      <div class="prod-card-body">
        <div class="prod-card-name" title="${p.name}">${p.name}</div>
        <div class="prod-card-sku">${p.sku} · ${p.nama_kategori||'-'}</div>
        <div class="prod-card-price">${fmt(p.harga_jual)}</div>
        <div style="font-size:11px;color:${sc};">Stok: <b>${stok}</b> ${p.unit}</div>
      </div>
      ${isAdmin ? `<div class="prod-card-actions">
        <button class="btn btn-success btn-xs prod-card-add-stok" onclick="openTambahStok(${p.id})">＋ Stok</button>
        <button class="btn btn-secondary btn-xs" style="flex:1" onclick="openEditProduk(${p.id})">✏️ Edit</button>
        ${p.status==='enable'
          ? `<button class="btn btn-danger btn-xs" style="flex:1" onclick="confirmDisable(${p.id},${stok})">Nonaktifkan</button>`
          : `<button class="btn btn-success btn-xs" style="flex:1" onclick="toggleStatus(${p.id},'disable')">Aktifkan</button>`
        }
      </div>` : ''}
    </div>`;
  }).join('');
}

function openTambahProduk() {
  if (currentUser.role !== 'admin') return;
  document.getElementById('mp-title').textContent = 'Tambah Produk';
  ['mp-id','mp-name','mp-sku','mp-modal','mp-jual','mp-catatan'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('mp-stok').value   = '0';
  if (_satuanCache.length) fillSatuanSelect('mp-satuan');
  else document.getElementById('mp-satuan').value = 'pcs';
  document.getElementById('mp-status').value = 'enable';
  document.getElementById('mp-kat').value    = '';
  document.getElementById('mp-img-preview').style.display     = 'none';
  document.getElementById('mp-img-placeholder').style.display = 'flex';
  document.getElementById('mp-catatan-wrap').classList.add('hidden');
  fillKatSelect('mp-kat', false);
  openModal('modal-produk');
}

// ============================================
// IMAGE RESIZE HELPER
// Resize gambar di browser sebelum upload
// Max 800x800px, kualitas JPEG 80%
// ============================================
function resizeImage(file, maxSize = 800, quality = 0.80) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        if (width > height) { height = Math.round(height * maxSize / width); width = maxSize; }
        else                { width  = Math.round(width  * maxSize / height); height = maxSize; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob(blob => resolve(blob), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

// ============ SIDE PANEL TAMBAH PRODUK ============
async function initSidePanel() {
  if (currentUser.role !== 'admin') return;
  await loadKat();
  fillKatSelect('side-kat', false);
  if (_satuanCache.length) fillSatuanSelect('side-satuan');
}

function sidePreviewImg(event) {
  const file = event.target.files[0]; if (!file) return;
  resizeImage(file).then(blob => {
    const url = URL.createObjectURL(blob);
    document.getElementById('side-img-preview').src = url;
    document.getElementById('side-img-preview').style.display = 'block';
    document.getElementById('side-img-placeholder').style.display = 'none';
  });
}

function resetSideForm() {
  ['side-name','side-sku','side-modal','side-jual'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('side-stok').value  = '0';
  document.getElementById('side-kat').value   = '';
  document.getElementById('side-status').value = 'enable';
  if (_satuanCache.length) fillSatuanSelect('side-satuan');
  else document.getElementById('side-satuan').value = 'pcs';
  document.getElementById('side-img-preview').style.display     = 'none';
  document.getElementById('side-img-placeholder').style.display = 'flex';
  document.getElementById('side-img-input').value = '';
}

async function saveSideProduk() {
  if (currentUser.role !== 'admin') return;
  const name   = document.getElementById('side-name').value.trim();
  const sku    = document.getElementById('side-sku').value.trim();
  const modal  = parseFloat(document.getElementById('side-modal').value) || 0;
  const jual   = parseFloat(document.getElementById('side-jual').value) || 0;
  const stok   = parseInt(document.getElementById('side-stok').value) || 0;
  const satuan = document.getElementById('side-satuan').value.trim() || 'pcs';
  const status = document.getElementById('side-status').value;
  const katId  = document.getElementById('side-kat').value;
  if (!name)  { showToast('Nama produk wajib diisi!', 'error'); return; }
  if (!katId) { showToast('Kategori wajib dipilih!', 'error'); return; }
  const skuF = sku || ('SKU-' + Date.now().toString(36).toUpperCase());
  const data = { name, sku:skuF, harga_modal:modal, harga_jual:jual, stok, unit:satuan, id_kategori:katId, status, id_user:currentUser.id, catatan:'' };
  const res  = await api('produk', 'POST', data, {});
  if (!res.success) { showToast(res.message, 'error'); return; }
  const imgInput = document.getElementById('side-img-input');
  if (imgInput.files.length > 0) {
    const pid  = res.id;
    const blob = await resizeImage(imgInput.files[0]);
    const fd   = new FormData(); fd.append('image', blob, 'produk.jpg');
    const u    = new URL(API, location.href); u.searchParams.set('resource','produk'); u.searchParams.set('action','upload_image'); u.searchParams.set('id',pid);
    await fetch(u, { method:'POST', body:fd });
    imgInput.value = '';
  }
  showToast('Produk ditambahkan!', 'success');
  resetSideForm();
  renderProduk();
}
// ============ END SIDE PANEL ============

// Cek apakah stok dikurangi → tampilkan keterangan wajib
function checkStokReduction() {
  const stokEl = document.getElementById('mp-stok');
  if (!stokEl) return;
  const newStok   = parseInt(stokEl.value) || 0;
  const origStok  = parseInt(stokEl.dataset.originalStok ?? newStok);
  const isReduce  = newStok < origStok;
  const labelEl   = document.getElementById('mp-catatan-label');
  const inputEl   = document.getElementById('mp-catatan');
  if (labelEl) labelEl.innerHTML = isReduce
    ? 'Keterangan Pengurangan <span class="req">*</span>'
    : 'Keterangan Edit';
  if (inputEl) {
    inputEl.placeholder = isReduce ? 'Alasan pengurangan stok (wajib diisi)...' : 'Alasan perubahan...';
    inputEl.style.borderColor = isReduce ? 'var(--accent)' : '';
  }
}

async function openEditProduk(prodId) {
  if (currentUser.role !== 'admin') return;
  const res  = await api('produk', 'GET', null, { id: prodId });
  const list = res.data || [];
  const p    = list.find(x => x.id == prodId) || list[0];
  if (!p) { showToast('Produk tidak ditemukan!', 'error'); return; }
  await loadKat();
  fillKatSelect('mp-kat', false);
  document.getElementById('mp-title').textContent  = 'Edit Produk';
  document.getElementById('mp-id').value           = p.id;
  document.getElementById('mp-name').value         = p.name;
  document.getElementById('mp-sku').value          = p.sku;
  document.getElementById('mp-modal').value        = p.harga_modal;
  document.getElementById('mp-jual').value         = p.harga_jual;
  document.getElementById('mp-stok').value         = p.stok;
  document.getElementById('mp-satuan').value       = p.unit || 'pcs';
  document.getElementById('mp-status').value       = p.status || 'enable';
  document.getElementById('mp-kat').value          = p.id_kategori || '';
  document.getElementById('mp-catatan').value      = '';
  document.getElementById('mp-catatan-wrap').classList.remove('hidden');

  // Unlock stok — bisa dikurangi, tapi keterangan wajib diisi jika dikurangi
  const stokEl = document.getElementById('mp-stok');
  if (stokEl) {
    stokEl.readOnly = false;
    stokEl.style.opacity = '';
    stokEl.style.cursor = '';
    stokEl.title = 'Ubah stok. Jika dikurangi, keterangan wajib diisi.';
    stokEl.dataset.originalStok = p.stok; // simpan stok asli untuk cek pengurangan
    stokEl.oninput = checkStokReduction;
  }
  const stokLabel = document.getElementById('mp-stok-label');
  if (stokLabel) stokLabel.textContent = 'Stok';

  // Tampilkan notice pengurangan stok
  document.getElementById('mp-locked-notice').classList.remove('hidden');

  // Tampilkan gambar produk jika ada
  const preview = document.getElementById('mp-img-preview');
  const placeholder = document.getElementById('mp-img-placeholder');
  if (p.image_path) {
    // Cache busting agar gambar terbaru selalu muncul
    preview.src = p.image_path + '?t=' + Date.now();
    preview.style.display = 'block';
    placeholder.style.display = 'none';
    preview.onerror = () => {
      preview.style.display = 'none';
      placeholder.style.display = 'flex';
    };
  } else {
    preview.style.display = 'none';
    placeholder.style.display = 'flex';
  }
  openModal('modal-produk');
}

function previewImg(event) {
  const file = event.target.files[0]; if (!file) return;
  resizeImage(file).then(blob => {
    const url = URL.createObjectURL(blob);
    document.getElementById('mp-img-preview').src = url;
    document.getElementById('mp-img-preview').style.display = 'block';
    document.getElementById('mp-img-placeholder').style.display = 'none';
  });
}

async function saveProduk() {
  const id     = document.getElementById('mp-id').value;
  const name   = document.getElementById('mp-name').value.trim();
  const sku    = document.getElementById('mp-sku').value.trim();
  const modal  = parseFloat(document.getElementById('mp-modal').value) || 0;
  const jual   = parseFloat(document.getElementById('mp-jual').value) || 0;
  const stok   = parseInt(document.getElementById('mp-stok').value) || 0;
  const satuan = document.getElementById('mp-satuan').value.trim() || 'pcs';
  const status = document.getElementById('mp-status').value;
  const katId  = document.getElementById('mp-kat').value;
  if (!name)  { showToast('Nama produk wajib diisi!', 'error'); return; }
  if (!katId) { showToast('Kategori wajib dipilih!', 'error'); return; }
  // Validasi: keterangan wajib diisi jika stok dikurangi
  if (id) {
    const stokEl   = document.getElementById('mp-stok');
    const origStok = parseInt(stokEl?.dataset?.originalStok ?? stok);
    if (stok < origStok) {
      const catEl = document.getElementById('mp-catatan');
      if (!catEl?.value?.trim()) {
        showToast('Keterangan wajib diisi saat mengurangi stok!', 'error');
        catEl?.focus();
        return;
      }
    }
  }
  const skuF = sku || ('SKU-' + Date.now().toString(36).toUpperCase());
  const data = { name, sku:skuF, harga_modal:modal, harga_jual:jual, stok, unit:satuan, id_kategori:katId, status, id_user:currentUser.id, catatan:document.getElementById('mp-catatan')?.value||'' };
  const res  = await api('produk', id?'PUT':'POST', data, id?{id}:{});
  if (!res.success) { showToast(res.message, 'error'); return; }
  const imgInput = document.getElementById('mp-img-input');
  if (imgInput.files.length > 0) {
    const pid  = id || res.id;
    const blob = await resizeImage(imgInput.files[0]);
    const fd   = new FormData(); fd.append('image', blob, 'produk.jpg');
    const u    = new URL(API, location.href); u.searchParams.set('resource','produk'); u.searchParams.set('action','upload_image'); u.searchParams.set('id',pid);
    await fetch(u, { method:'POST', body:fd });
    imgInput.value = '';
  }
  closeModal('modal-produk');
  showToast(id ? 'Produk diperbarui!' : 'Produk ditambahkan!', 'success');
  renderProduk();
}

// ============ TAMBAH STOK DARI CARD ============
async function openTambahStok(prodId) {
  if (currentUser.role !== 'admin') return;
  const res  = await api('produk', 'GET', null, { id: prodId });
  const list = res.data || [];
  const p    = list.find(x => x.id == prodId) || list[0];
  if (!p) { showToast('Produk tidak ditemukan!', 'error'); return; }
  document.getElementById('ts-prod-id').value      = p.id;
  document.getElementById('ts-info-name').textContent   = p.name;
  document.getElementById('ts-info-sku').textContent    = p.sku;
  document.getElementById('ts-info-modal').textContent  = fmt(p.harga_modal);
  document.getElementById('ts-info-jual').textContent   = fmt(p.harga_jual);
  document.getElementById('ts-info-kat').textContent    = p.nama_kategori || '-';
  document.getElementById('ts-info-satuan').textContent = p.unit || 'pcs';
  document.getElementById('ts-info-stok').textContent   = `${p.stok} ${p.unit||'pcs'}`;
  document.getElementById('ts-jumlah').value  = '1';
  document.getElementById('ts-catatan').value = '';
  openModal('modal-tambah-stok');
}

async function saveTambahStok() {
  const prodId  = document.getElementById('ts-prod-id').value;
  const jumlah  = parseInt(document.getElementById('ts-jumlah').value) || 0;
  const catatan = document.getElementById('ts-catatan').value.trim();
  if (!jumlah || jumlah < 1) { showToast('Jumlah stok minimal 1!', 'error'); return; }
  // Ambil data produk terkini lalu update stok
  const res  = await api('produk', 'GET', null, { id: prodId });
  const list = res.data || [];
  const p    = list.find(x => x.id == prodId) || list[0];
  if (!p) { showToast('Produk tidak ditemukan!', 'error'); return; }
  const stokBaru = parseInt(p.stok) + jumlah;
  const data = { stok: stokBaru, id_user: currentUser.id, catatan: catatan || `Tambah stok +${jumlah}` };
  const upd  = await api('produk', 'PUT', data, { id: prodId });
  if (!upd.success) { showToast(upd.message || 'Gagal update stok!', 'error'); return; }
  closeModal('modal-tambah-stok');
  showToast(`Stok berhasil ditambah +${jumlah}!`, 'success');
  renderProduk();
}
// ============ END TAMBAH STOK ============

function confirmDisable(prodId, stok) {
  const msg = stok > 0
    ? `⚠️ Produk masih memiliki stok ${stok} unit.\n\nYakin ingin menonaktifkan?`
    : 'Nonaktifkan produk ini? (Stok sudah habis)';
  if (!confirm(msg)) return;
  toggleStatus(prodId, 'enable');
}

async function toggleStatus(prodId, current) {
  const ns  = current === 'enable' ? 'disable' : 'enable';
  const res = await api('produk', 'PUT', { status:ns }, { id:prodId });
  if (!res.success) { showToast(res.message, 'error'); return; }
  showToast(ns === 'enable' ? 'Produk diaktifkan!' : 'Produk dinonaktifkan!', 'success');
  renderProduk();
}

async function exportProdukCSV() {
  const res  = await api('produk');
  const list = res.data || [];
  const csv  = [['SKU','Nama','Harga Modal','Harga Jual','Stok','Kategori','Satuan','Status'],
    ...list.map(p => [p.sku,p.name,p.harga_modal,p.harga_jual,p.stok,p.nama_kategori||'-',p.unit,p.status])
  ].map(r=>r.join(',')).join('\n');
  const a = Object.assign(document.createElement('a'), { href:URL.createObjectURL(new Blob([csv],{type:'text/csv'})), download:'produk-starkids.csv' });
  a.click();
  showToast('CSV diunduh!', 'success');
}

// ============================================
// STOK
// ============================================
async function initStok() {
  await loadKat();
  fillKatSelect('stok-kat-filter', true);
  renderStok();
}

async function renderStok() {
  const q     = (document.getElementById('stok-search')?.value || '').toLowerCase();
  const katId = document.getElementById('stok-kat-filter')?.value || '';
  const res   = await api('produk', 'GET', null, { search:q, id_kategori:katId, status:'enable' });
  const list  = res.data || [];
  document.getElementById('stok-badge').textContent = `${list.length} Item`;
  const tbody = document.getElementById('stok-tbody');
  const empty = document.getElementById('stok-empty');
  if (!list.length) { tbody.innerHTML=''; empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');
  tbody.innerHTML = list.map(p => {
    const stok = parseInt(p.stok);
    const sc   = stok<=0?'var(--red)':stok<=5?'var(--accent)':'var(--green)';
    return `<tr>
      <td><div class="fw-bold">${p.name}</div><div class="text-muted" style="font-size:11px;">${p.sku}</div></td>
      <td>${fmt(p.harga_modal)}</td>
      <td class="text-accent">${fmt(p.harga_jual)}</td>
      <td><b style="color:${sc}">${stok}</b>${stok<=0?' <span class="badge badge-rejected">Habis</span>':''}</td>
      <td>${p.nama_kategori||'-'}</td>
      <td class="text-muted">${p.unit}</td>
      <td><button class="btn btn-secondary btn-xs" onclick="openHistStok(${p.id},'${p.name.replace(/'/g,"\\'")}')">📋 History</button></td>
    </tr>`;
  }).join('');
}

async function openHistStok(prodId, prodName) {
  const tbody = document.getElementById('hist-stok-tbody');
  document.getElementById('hist-stok-title').textContent = 'History Stok: ' + prodName;
  tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:14px;color:var(--muted)">⏳ Memuat history...</td></tr>';
  openModal('modal-hist-stok');
  try {
    const res  = await api('history', 'GET', null, { id_produk: prodId });
    if (!res.success) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:14px;color:var(--red)">⚠️ Gagal memuat: ${res.message || 'Kesalahan server'}</td></tr>`;
      return;
    }
    const rows = res.data || [];
    tbody.innerHTML = rows.length
      ? rows.map(h => `<tr>
          <td>${h.nama_user||'-'}</td>
          <td><span class="badge badge-${h.qty>0?'approved':'rejected'}">${h.qty>0?'Masuk':'Keluar'}</span></td>
          <td style="color:${h.qty>0?'var(--green)':'var(--red)'};font-weight:700;">${h.qty>0?'+':''}${h.qty}</td>
          <td>${h.stok_sesudah}</td>
          <td class="text-muted">${fmtDT(h.tanggal)}</td>
          <td class="text-muted">${h.catatan||'-'}</td>
        </tr>`).join('')
      : '<tr><td colspan="6" style="text-align:center;padding:14px;color:var(--muted)">📭 Belum ada history untuk produk ini</td></tr>';
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:14px;color:var(--red)">⚠️ Error: ${e.message}</td></tr>`;
  }
}

async function exportStokCSV() {
  const res  = await api('produk', 'GET', null, { status:'enable' });
  const list = res.data || [];
  const csv  = [['SKU','Nama','Harga Modal','Harga Jual','Stok','Kategori','Satuan'],
    ...list.map(p=>[p.sku,p.name,p.harga_modal,p.harga_jual,p.stok,p.nama_kategori||'-',p.unit])
  ].map(r=>r.join(',')).join('\n');
  const a = Object.assign(document.createElement('a'), { href:URL.createObjectURL(new Blob([csv],{type:'text/csv'})), download:'stok-starkids.csv' });
  a.click();
  showToast('CSV stok diunduh!', 'success');
}

// ============================================
// PENGADAAN
// ============================================
let _satuanCache = [];

async function loadSatuan() {
  const res = await api('satuan');
  _satuanCache = res.data || [];
  return _satuanCache;
}

function fillSatuanSelect(id) {
  const el = document.getElementById(id); if (!el) return;
  const val = el.value || 'pcs';
  el.innerHTML = '';
  _satuanCache.forEach(s => el.innerHTML += `<option value="${s.name}">${s.name}</option>`);
  // Coba set value, kalau tidak ada tetap pilih first
  if (val) el.value = val;
}

async function initPengadaan() {
  await Promise.all([loadKat(), loadSup(), loadSatuan()]);
  fillSupSelect('pg-supplier');
  fillKatSelect('pg-kat', false);
  fillSatuanSelect('pg-satuan');
  if (!_pgInitialized) {
    _pgDraft = []; _pgSkuLocked = false;
    _pgInitialized = true;
  }
  renderDraft();
  renderAcc();
  loadHistMasuk();
}

function pgToggleSatuan() {
  const form = document.getElementById('pg-satuan-form');
  form.classList.toggle('hidden');
  if (!form.classList.contains('hidden')) document.getElementById('pg-satuan-name').focus();
}

// Preview foto barang (1 foto per item)
function pgPreviewItemFoto(event) {
  const file = event.target.files[0];
  _pgItemFoto = file || null;
  const ph   = document.getElementById('pg-item-foto-placeholder');
  const prev = document.getElementById('pg-item-foto-preview');
  if (!file) { ph.style.display='block'; prev.style.display='none'; return; }
  const reader = new FileReader();
  reader.onload = e => {
    prev.src = e.target.result; prev.style.display='block'; ph.style.display='none';
    document.getElementById('pg-item-foto-area').style.borderColor = 'var(--accent)';
  };
  reader.readAsDataURL(file);
}

async function pgTambahSatuan() {
  const name = document.getElementById('pg-satuan-name').value.trim();
  if (!name) { showToast('Nama satuan wajib diisi!', 'error'); return; }
  const res = await api('satuan', 'POST', { name });
  if (!res.success) { showToast(res.message, 'error'); return; }
  document.getElementById('pg-satuan-name').value = '';
  document.getElementById('pg-satuan-form').classList.add('hidden');
  await loadSatuan();
  fillSatuanSelect('pg-satuan');
  fillSatuanSelect('mp-satuan');
  document.getElementById('pg-satuan').value = name;
  showToast(`Satuan "${name}" berhasil ditambahkan!`, 'success');
}

async function pgSkuLookup() {
  const sku = document.getElementById('pg-sku').value.trim();
  pgUnlock();
  if (!sku || sku.length < 2) return;
  const res  = await api('produk', 'GET', null, { sku });
  const list = res.data || [];
  const found = list.find(p => p.sku.toLowerCase() === sku.toLowerCase());
  if (!found) return;
  document.getElementById('pg-nama').value   = found.name;
  document.getElementById('pg-modal').value  = found.harga_modal;
  document.getElementById('pg-jual').value   = found.harga_jual;
  const pgSat = document.getElementById('pg-satuan'); if (pgSat) pgSat.value = found.unit || 'pcs';
  if (found.id_kategori) document.getElementById('pg-kat').value = found.id_kategori;
  pgLock();
  _pgSkuLocked = true;
  showToast(`SKU ditemukan: ${found.name} — Stok saat ini: ${found.stok}`, 'info');
}

function pgLock() {
  ['pg-nama','pg-modal','pg-jual','pg-satuan'].forEach(id => {
    const el = document.getElementById(id);
    el.readOnly=true; el.style.opacity='0.6'; el.style.cursor='not-allowed'; el.style.background='var(--surface2)';
  });
  const k = document.getElementById('pg-kat');
  k.disabled=true; k.style.opacity='0.6';
}
function pgUnlock() {
  ['pg-nama','pg-modal','pg-jual','pg-satuan'].forEach(id => {
    const el = document.getElementById(id);
    el.readOnly=false; el.style.opacity=''; el.style.cursor=''; el.style.background='';
  });
  const k = document.getElementById('pg-kat');
  k.disabled=false; k.style.opacity='';
  _pgSkuLocked = false;
}

function pgToggleKat() {
  const form = document.getElementById('pg-kat-form');
  form.classList.toggle('hidden');
  if (!form.classList.contains('hidden')) document.getElementById('pg-kat-name').focus();
}

async function pgTambahKat() {
  const name = document.getElementById('pg-kat-name').value.trim();
  if (!name) { showToast('Nama kategori wajib diisi!', 'error'); return; }
  const res = await api('kategori', 'POST', { name });
  if (!res.success) { showToast(res.message, 'error'); return; }
  document.getElementById('pg-kat-name').value = '';
  document.getElementById('pg-kat-form').classList.add('hidden');
  await loadKat();
  // Update semua select kategori
  ['pg-kat','mp-kat'].forEach(id => fillKatSelect(id, false));
  ['prod-kat-filter','stok-kat-filter','pos-kat-filter'].forEach(id => fillKatSelect(id, true));
  document.getElementById('pg-kat').value = res.id;
  showToast(`Kategori "${name}" berhasil ditambahkan!`, 'success');
}

async function pgAddDraft() {
  const sku    = document.getElementById('pg-sku').value.trim();
  const nama   = document.getElementById('pg-nama').value.trim();
  const modal  = parseFloat(document.getElementById('pg-modal').value) || 0;
  const jual   = parseFloat(document.getElementById('pg-jual').value) || 0;
  const qty    = parseInt(document.getElementById('pg-qty').value) || 0;
  const katId  = document.getElementById('pg-kat').value;
  const satuan = document.getElementById('pg-satuan').value.trim() || 'pcs';
  if (!nama)    { showToast('Nama barang wajib diisi!', 'error'); return; }
  if (!katId)   { showToast('Kategori wajib dipilih!', 'error'); return; }
  if (qty <= 0) { showToast('Qty harus lebih dari 0!', 'error'); return; }
  const katNama  = _katCache.find(k => k.id == katId)?.name || '';
  const itemFoto = _pgItemFoto;
  let   fotoB64  = null;
  let   fotoName = null;

  // Konversi foto ke base64 jika ada
  if (itemFoto) {
    fotoB64  = await new Promise(res => { const r=new FileReader(); r.onload=e=>res(e.target.result); r.readAsDataURL(itemFoto); });
    fotoName = itemFoto.name;
  }

  _pgDraft.push({ tempId:Date.now(), sku, nama, harga_modal:modal, harga_jual:jual, qty, id_kategori:katId, nama_kategori:katNama, satuan, existing:_pgSkuLocked, fotoB64, fotoName });
  pgReset();
  renderDraft();
  showToast('Barang ditambahkan ke draft!', 'success');
}

function pgReset() {
  ['pg-sku','pg-nama','pg-modal','pg-jual','pg-qty'].forEach(id => document.getElementById(id).value='');
  document.getElementById('pg-satuan').value = 'pcs';
  document.getElementById('pg-kat').value    = '';
  document.getElementById('pg-kat-form').classList.add('hidden');
  // Reset foto item
  _pgItemFoto = null;
  document.getElementById('pg-item-foto-input').value = '';
  document.getElementById('pg-item-foto-preview').style.display = 'none';
  document.getElementById('pg-item-foto-placeholder').style.display = 'block';
  document.getElementById('pg-item-foto-area').style.borderColor = '';
  pgUnlock();
}

function pgRemoveDraft(tempId) { _pgDraft = _pgDraft.filter(x => x.tempId != tempId); renderDraft(); }

function renderDraft() {
  const tbody = document.getElementById('pg-draft-tbody');
  const empty = document.getElementById('pg-draft-empty');
  const table = document.getElementById('pg-draft-table');
  if (!_pgDraft.length) { empty.classList.remove('hidden'); table.classList.add('hidden'); return; }
  empty.classList.add('hidden'); table.classList.remove('hidden');
  tbody.innerHTML = _pgDraft.map(d => {
    const fotoHtml = d.fotoB64
      ? `<img src="${d.fotoB64}" style="width:40px;height:40px;object-fit:cover;border-radius:5px;cursor:pointer;" onclick="window.open('${d.fotoB64}')">`
      : `<span style="color:var(--muted);font-size:18px;">📦</span>`;
    return `<tr>
      <td style="text-align:center;">${fotoHtml}</td>
      <td class="text-muted">${d.sku||'<i>Baru</i>'}</td>
      <td>${d.nama}<div style="font-size:10px;color:var(--muted);">${d.nama_kategori||'-'}</div>
        <span class="badge badge-${d.existing?'approved':'pending'}" style="font-size:9px;">${d.existing?'Update Stok':'Produk Baru'}</span>
      </td>
      <td>${fmt(d.harga_modal)}</td>
      <td>${fmt(d.harga_jual)}</td>
      <td>${d.qty} ${d.satuan}</td>
      <td><button class="btn btn-danger btn-xs" onclick="pgRemoveDraft(${d.tempId})">✕</button></td>
    </tr>`;
  }).join('');
}

async function pgKirimAcc() {
  if (!_pgDraft.length) { showToast('Draft kosong!', 'error'); return; }
  const supId = document.getElementById('pg-supplier').value;
  if (!supId) { showToast('Pilih supplier dulu!', 'error'); return; }
  const btn = document.querySelector('[onclick="pgKirimAcc()"]');
  if (btn) { btn.textContent = '⏳ Memproses...'; btn.disabled = true; }
  try {
    const items = [];
    for (const d of _pgDraft) {
      let prodId = null;
      if (d.sku) {
        const cek   = await api('produk', 'GET', null, { sku:d.sku });
        const found = (cek.data||[]).find(p => p.sku.toLowerCase()===d.sku.toLowerCase());
        if (found) prodId = found.id;
      }
      if (!prodId) {
        const skuBaru = d.sku || ('SKU-'+Date.now().toString(36).toUpperCase());
        const buat    = await api('produk', 'POST', { name:d.nama, sku:skuBaru, harga_modal:d.harga_modal, harga_jual:d.harga_jual, stok:0, id_kategori:d.id_kategori||null, unit:d.satuan||'pcs', id_user:currentUser.id });
        if (!buat.success) { showToast('Gagal buat produk: ' + buat.message, 'error'); return; }
        prodId = buat.id;
      }
      items.push({ id_produk:prodId, qty:d.qty, harga_modal:d.harga_modal, harga_jual:d.harga_jual });
    }
    const catatan = document.getElementById('pg-catatan').value;
    const res = await api('pengadaan', 'POST', { id_supplier:parseInt(supId), id_user:currentUser.id, catatan, items });
    if (!res.success) { showToast(res.message, 'error'); return; }
    _pgDraft = []; renderDraft();
    document.getElementById('pg-catatan').value = '';
    await renderAcc(); await loadHistMasuk();
    showToast('✅ Pengadaan dikirim untuk ACC!', 'success');
  } catch(e) {
    showToast('Error: ' + e.message, 'error');
  } finally {
    if (btn) { btn.textContent = '📤 Kirim untuk ACC'; btn.disabled = false; }
  }
}

let _accData = [];

async function renderAcc() {
  if (currentUser?.role !== 'admin') return;
  const res  = await api('pengadaan', 'GET', null, { status:'pending' });
  const list = res.data || [];
  _accData   = list;
  const tbody = document.getElementById('acc-tbody');
  const empty = document.getElementById('acc-empty');
  if (!list.length) { tbody.innerHTML=''; empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');
  tbody.innerHTML = list.map(p => {
    return `<tr>
      <td class="text-accent">${p.kode_transaksi}</td>
      <td>${p.nama_supplier||'-'}</td>
      <td>${p.nama_user||'-'}</td>
      <td class="text-muted">${fmtDate(p.tgl_transaksi)}</td>
      <td style="font-size:12px;color:var(--muted);">${p.catatan||'-'}</td>
      <td>
        <button class="btn btn-secondary btn-xs" style="width:100%;margin-bottom:4px;" onclick="showDetailPgd(${p.id},'acc')">🔍 Detail</button>
        <button class="btn btn-success btn-xs" style="width:100%;margin-bottom:4px;" onclick="accAcc(${p.id})">✅ ACC</button>
        <button class="btn btn-danger btn-xs" style="width:100%;" onclick="accTolak(${p.id})">✕ Tolak</button>
      </td>
    </tr>`;
  }).join('');
}

async function accAcc(id) {
  const res = await api('pengadaan', 'PUT', { id_user:currentUser.id }, { id, action:'approve' });
  if (!res.success) { showToast(res.message, 'error'); return; }
  showToast('Pengadaan di-ACC! Stok bertambah.', 'success');
  await renderAcc(); await loadHistMasuk(); renderDashboard();
}

async function accTolak(id) {
  const res = await api('pengadaan', 'PUT', {}, { id, action:'reject' });
  if (!res.success) { showToast(res.message, 'error'); return; }
  showToast('Pengadaan ditolak.', 'info');
  await renderAcc();
}

let _histMasukData = [];

async function loadHistMasuk() {
  if (currentUser?.role !== 'admin') return;
  const from  = document.getElementById('hist-masuk-from')?.value;
  const to    = document.getElementById('hist-masuk-to')?.value;
  const p     = { status:'approved' };
  if (from) p.from = from; if (to) p.to = to;
  const res   = await api('pengadaan', 'GET', null, p);
  _histMasukData = res.data || [];
  const tbody = document.getElementById('hist-masuk-tbody');
  if (!tbody) return;
  tbody.innerHTML = (res.data||[]).length
    ? (res.data||[]).map(r => `<tr>
        <td class="text-accent">${r.kode_transaksi}</td>
        <td>${r.nama_supplier||'-'}</td>
        <td>${r.nama_user||'-'}</td>
        <td class="text-muted">${fmtDate(r.tgl_transaksi)}</td>
        <td style="font-size:12px;color:var(--muted);">${r.catatan||'-'}</td>
        <td><span class="badge badge-approved">Approved</span></td>
        <td><button class="btn btn-secondary btn-xs" onclick="showDetailPgd(${r.id},'hist')">🔍 Detail</button></td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="text-muted" style="text-align:center;padding:14px;">Belum ada data</td></tr>';
}

function showDetailPgd(pgdId, source) {
  const data = source === 'acc' ? _accData : _histMasukData;
  const pgd  = data.find(r => r.id == pgdId);
  if (!pgd) { showToast('Data tidak ditemukan', 'error'); return; }
  const statusBadge = pgd.status === 'approved'
    ? `<span class="badge badge-approved" style="margin-left:8px;">Approved</span>`
    : `<span class="badge" style="background:var(--accent);color:#000;margin-left:8px;">Pending</span>`;
  document.getElementById('modal-pgd-title').innerHTML = `Detail: ${pgd.kode_transaksi}${statusBadge}`;
  // Info header
  const info = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:14px 18px;background:var(--surface2);border-bottom:1px solid var(--border);">
      <div><div style="font-size:10px;color:var(--muted);text-transform:uppercase;">Supplier</div><div style="font-weight:700;">${pgd.nama_supplier||'-'}</div></div>
      <div><div style="font-size:10px;color:var(--muted);text-transform:uppercase;">Dibuat Oleh</div><div style="font-weight:700;">${pgd.nama_user||'-'}</div></div>
      <div><div style="font-size:10px;color:var(--muted);text-transform:uppercase;">Tanggal</div><div style="font-weight:700;">${fmtDate(pgd.tgl_transaksi)}</div></div>
      <div><div style="font-size:10px;color:var(--muted);text-transform:uppercase;">Catatan</div><div style="font-weight:700;">${pgd.catatan||'-'}</div></div>
    </div>`;
  const det = pgd.detail || [];
  const totalModal = det.reduce((s,d) => s + (d.harga_modal * d.qty), 0);
  const totalJual  = det.reduce((s,d) => s + (d.harga_jual  * d.qty), 0);
  const rows = det.length
    ? det.map(d => `<tr>
        <td class="fw-bold">${d.nama_produk||'-'}</td>
        <td class="text-muted">${d.sku||'-'}</td>
        <td style="text-align:center;font-weight:700;">${d.qty}</td>
        <td>${fmt(d.harga_modal)}</td>
        <td class="text-accent">${fmt(d.harga_jual)}</td>
        <td style="font-weight:700;">${fmt(d.harga_modal * d.qty)}</td>
      </tr>`).join('')
    : `<tr><td colspan="6" class="text-muted" style="text-align:center;padding:14px;">Tidak ada detail</td></tr>`;
  const footer = det.length ? `<tr style="background:var(--surface2);font-weight:700;">
    <td colspan="2" style="text-align:right;padding:10px 12px;">TOTAL</td>
    <td style="text-align:center;">${det.reduce((s,d)=>s+d.qty,0)}</td>
    <td>${fmt(totalModal)}</td>
    <td class="text-accent">${fmt(totalJual)}</td>
    <td>${fmt(totalModal)}</td>
  </tr>` : '';
  // Update modal body
  const modal = document.getElementById('modal-detail-pgd').querySelector('.modal');
  modal.style.width = '680px';
  const body = modal.querySelector('.modal-body');
  body.style.padding = '0';
  body.innerHTML = info + `<div style="overflow-x:auto;"><table>
    <thead><tr>
      <th>Nama Produk</th><th>SKU</th><th style="text-align:center;">Qty</th>
      <th>Harga Modal</th><th>Harga Jual</th><th>Subtotal</th>
    </tr></thead>
    <tbody>${rows}${footer}</tbody>
  </table></div>`;
  openModal('modal-detail-pgd');
}

// ============================================
// SUPPLIER
// ============================================
async function initSupplier() { await loadSup(); renderSupplier(); }

async function renderSupplier() {
  const q     = (document.getElementById('sup-search')?.value||'').toLowerCase();
  const list  = _supCache.filter(s => !q || s.name.toLowerCase().includes(q) || s.phone.includes(q));
  const tbody = document.getElementById('sup-tbody');
  const empty = document.getElementById('sup-empty');
  if (!list.length) { tbody.innerHTML=''; empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');
  tbody.innerHTML = list.map(s => `<tr>
    <td><div class="fw-bold">${s.name}</div></td>
    <td>${s.phone}</td>
    <td style="max-width:200px;font-size:12px;color:var(--muted);">${s.address}</td>
    <td>
      <button class="btn btn-secondary btn-xs" onclick="editSupplier(${s.id})">Edit</button>
      <button class="btn btn-danger btn-xs" onclick="hapusSupplier(${s.id})">Hapus</button>
    </td>
  </tr>`).join('');
}

async function saveSupplier() {
  const id      = document.getElementById('sup-id').value;
  const name    = document.getElementById('sup-name').value.trim();
  const phone   = document.getElementById('sup-phone').value.trim();
  const address = document.getElementById('sup-address').value.trim();
  if (!name)    { showToast('Nama wajib diisi!', 'error'); return; }
  if (!phone)   { showToast('No HP wajib diisi!', 'error'); return; }
  if (!address) { showToast('Alamat wajib diisi!', 'error'); return; }
  const res = await api('suppliers', id?'PUT':'POST', { name,phone,address }, id?{id}:{});
  if (!res.success) { showToast(res.message, 'error'); return; }
  showToast(id ? 'Supplier diperbarui!' : 'Supplier ditambahkan!', 'success');
  resetSupplier(); await loadSup(); renderSupplier();
}

function editSupplier(id) {
  const s = _supCache.find(x => x.id==id); if (!s) return;
  document.getElementById('sup-id').value      = s.id;
  document.getElementById('sup-name').value    = s.name;
  document.getElementById('sup-phone').value   = s.phone;
  document.getElementById('sup-address').value = s.address;
  document.getElementById('sup-form-title').textContent = 'Edit Supplier';
}

async function hapusSupplier(id) {
  if (!confirm('Hapus supplier ini?')) return;
  const res = await api('suppliers', 'DELETE', null, { id });
  if (!res.success) { showToast(res.message, 'error'); return; }
  showToast('Supplier dihapus!', 'info');
  await loadSup(); renderSupplier();
}

function resetSupplier() {
  ['sup-id','sup-name','sup-phone','sup-address'].forEach(id => { const el=document.getElementById(id); if(el) el.value=''; });
  const ta = document.getElementById('sup-address'); if (ta) ta.value = '';
  document.getElementById('sup-form-title').textContent = 'Tambah Supplier';
}

// ============================================
// USERS
// ============================================
async function renderUsers() {
  const res   = await api('users');
  const list  = res.data || [];
  document.getElementById('users-tbody').innerHTML = list.map(u => `<tr>
    <td>${u.name}</td>
    <td>${u.username}</td>
    <td class="text-muted">${u.phone||'-'}</td>
    <td><span class="badge badge-${u.role}">${u.role.toUpperCase()}</span></td>
    <td>${u.id!=1?`<button class="btn btn-danger btn-xs" onclick="hapusUser(${u.id})">Hapus</button>`:'-'}</td>
  </tr>`).join('');
}

async function addUser() {
  const name  = document.getElementById('u-name').value.trim();
  const uname = document.getElementById('u-username').value.trim();
  const phone = document.getElementById('u-phone').value.trim();
  const pass  = document.getElementById('u-password').value.trim();
  const role  = document.getElementById('u-role').value;
  if (!name||!uname||!pass) { showToast('Nama, username, dan password wajib diisi!', 'error'); return; }
  const res = await api('users', 'POST', { name, username:uname, phone:phone||null, password:pass, role });
  if (!res.success) { showToast(res.message, 'error'); return; }
  ['u-name','u-username','u-phone','u-password'].forEach(id => document.getElementById(id).value='');
  await renderUsers();
  showToast('User berhasil ditambahkan!', 'success');
}

async function hapusUser(id) {
  if (id == currentUser.id) { showToast('Tidak bisa menghapus akun sendiri!', 'error'); return; }
  if (!confirm('Hapus user ini?')) return;
  const res = await api('users', 'DELETE', null, { id });
  if (!res.success) { showToast(res.message, 'error'); return; }
  await renderUsers(); showToast('User dihapus!', 'info');
}

// ============================================
// LAPORAN
// ============================================
function lapToday() {
  const n = new Date();
  setLap(n, n);
}
function lapYesterday() { const n=new Date(); const y=new Date(n); y.setDate(n.getDate()-1); setLap(y,y); }
function lapWeek()      { const n=new Date(); const s=new Date(n); s.setDate(n.getDate()-n.getDay()); setLap(s,n); }
function lapMonth()     { const n=new Date(); setLap(new Date(n.getFullYear(),n.getMonth(),1),new Date(n.getFullYear(),n.getMonth()+1,0)); }
function lapFilter() {
  const f = document.getElementById('lap-from').value;
  const t = document.getElementById('lap-to').value;
  if (!f || !t) { showToast('Pilih rentang tanggal terlebih dahulu!', 'error'); return; }
  renderLaporan(f, t);
}

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth()+1).padStart(2,'0');
  const dd = String(d.getDate()).padStart(2,'0');
  return y+'-'+m+'-'+dd;
}

function setLap(from, to) {
  const f = toDateStr(from);
  const t = toDateStr(to);
  document.getElementById('lap-from').value = f;
  document.getElementById('lap-to').value   = t;
  renderLaporan(f, t);
}

async function renderLaporan(from, to) {
  // Tampilkan loading
  ['lap-trx','lap-omset','lap-items','lap-bersih'].forEach(id => {
    const el = document.getElementById(id); if (el) el.textContent = '...';
  });
  ['lap-top-prod','lap-kasir','lap-trx-tbody'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:16px;color:var(--muted)">⏳ Memuat...</td></tr>';
  });

  const res = await api('laporan', 'GET', null, { from, to });
  if (!res.success) {
    showToast('Gagal muat laporan: '+(res.message||'Server error'), 'error');
    ['lap-trx','lap-omset','lap-items','lap-bersih'].forEach(id => {
      const el = document.getElementById(id); if (el) el.textContent = '-';
    });
    return;
  }
  _lapData = res;
  const s = res.summary||{};
  const omset = parseFloat(s.total_omzet||0);
  document.getElementById('lap-trx').textContent   = s.total_transaksi||0;
  document.getElementById('lap-omset').textContent = fmt(omset);
  document.getElementById('lap-items').textContent = parseInt(s.total_items||0);
  document.getElementById('lap-bersih').textContent = fmt(parseFloat(s.pendapatan_bersih||0));
  document.getElementById('lap-top-prod').innerHTML = (res.top_produk||[]).map((p,i) =>
    `<tr><td>${i+1}</td><td>${p.name}</td><td>${p.total_qty}</td><td class="text-accent">${fmt(p.total_omzet)}</td></tr>`
  ).join('') || '<tr><td colspan="4" class="text-muted" style="text-align:center;padding:14px;">Tidak ada data</td></tr>';
  document.getElementById('lap-kasir').innerHTML = (res.kasir||[]).map(k =>
    `<tr><td>${k.name}</td><td>${k.total_transaksi}</td><td class="text-accent">${fmt(k.total_omzet)}</td></tr>`
  ).join('') || '<tr><td colspan="3" class="text-muted" style="text-align:center;padding:14px;">Tidak ada data</td></tr>';
  document.getElementById('lap-trx-tbody').innerHTML = (res.transaksi||[]).map(s =>
    `<tr>
      <td class="text-accent">${s.kode_transaksi}</td>
      <td>${s.nama_kasir||'-'}</td>
      <td class="fw-bold">${fmt(s.total_penjualan)}</td>
      <td>${fmt(s.diskon)}</td>
      <td class="text-muted">${fmtDate(s.tgl_transaksi)}</td>
      <td><button class="btn btn-secondary btn-xs" onclick="showDetail(${s.id},'lap')">Detail</button></td>
    </tr>`
  ).join('') || '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:14px;">Tidak ada transaksi</td></tr>';
}

async function lapExportCSV() {
  const from = document.getElementById('lap-from').value;
  const to   = document.getElementById('lap-to').value;
  const res  = await api('laporan', 'GET', null, { from, to });
  const trx  = res.transaksi || [];
  const csv  = [['Kode','Kasir','Total','Diskon','Tanggal'],
    ...trx.map(s=>[s.kode_transaksi,s.nama_kasir||'-',s.total_penjualan,s.diskon,fmtDate(s.tgl_transaksi)])
  ].map(r=>r.join(',')).join('\n');
  const a = Object.assign(document.createElement('a'), { href:URL.createObjectURL(new Blob([csv],{type:'text/csv'})), download:'laporan-starkids.csv' });
  a.click();
  showToast('CSV laporan diunduh!', 'success');
}

// ============================================
// INIT
// ============================================
window.addEventListener('DOMContentLoaded', () => {
  // Set tanggal default
  const today    = new Date().toISOString().slice(0,10);
  const monthAgo = new Date(Date.now()-30*86400000).toISOString().slice(0,10);
  ['hist-jual-from','hist-masuk-from','lap-from'].forEach(id => { const el=document.getElementById(id); if(el) el.value=monthAgo; });
  ['hist-jual-to','hist-masuk-to','lap-to'].forEach(id =>   { const el=document.getElementById(id); if(el) el.value=today; });
  // Tampilkan halaman login
  document.getElementById('pg-login').style.display = 'flex';
  document.getElementById('pg-app').style.display   = 'none';
});
