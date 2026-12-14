/* =====================================================
   KASIR SENJA v2
   Supabase Auth + Cloud Sync + Realtime
   -----------------------------------------------------
   Struktur file:
   1. Konfigurasi & state
   2. Utilitas
   3. Supabase (auth, sync, realtime)
   4. Halaman (objek V)
   5. Aksi (objek A)
   6. Render & event
===================================================== */

/* ============ 1. KONFIGURASI ============ */

const SUPABASE_URL = 'https://nllpooqinwszjuvchiyy.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_PjfwFwrJcroCsL9mtodztQ_rap4-ZMw';

const KEY = 'kasir.v1';          // penyimpanan lokal toko utama (toko lain: kasir.v1.<id>)
const PREF = 'kasir.pref';       // preferensi perangkat (tema, dll)
const SHOPS = 'kasir.shops';     // daftar toko (cache lokal)
const SHOP = 'kasir.shop';       // toko yang aktif di perangkat ini
const MAIN_SHOP = 'main';        // id toko pertama / data lama

let sb = null;
let currentUser = null;
let demoMode = false;            // true = jalan tanpa login (data lokal saja)
let syncTimer = null;
let applyingRemote = false;
let realtimeChannel = null;

/* ============ 2. DATA AWAL ============ */

const M = (id, name, cat, price, cost, emoji, desc, stock, opts = {}) => ({
  id, name, cat, price, cost, emoji, desc,
  ok: true, img: '', sku: '', stock, trackStock: stock !== null, minStock: 5, opts
});

/* Opsi menu bawaan — dipakai di kartu kasir (suhu, ukuran, gula, es, pedas) */
const OPT_DEFS = {
  suhu:   { name: 'Suhu',  style: 'emo',  choices: [{ label: 'Panas', icon: '🔥' }, { label: 'Dingin', icon: '🧊' }], def: 1 },
  ukuran: { name: 'Ukuran', style: 'size', choices: [{ label: 'S' }, { label: 'M' }, { label: 'L' }], def: 1 },
  gula:   { name: 'Gula',  style: 'wide', choices: [{ label: '0%' }, { label: '50%' }, { label: '100%' }], def: 1 },
  es:     { name: 'Es',    style: 'wide', choices: [{ label: '0%' }, { label: '50%' }, { label: '100%' }], def: 1 },
  pedas:  { name: 'Level pedas', style: 'wide', choices: [{ label: 'Tidak' }, { label: '1' }, { label: '2' }, { label: '3' }], def: 0 }
};

const DRINK_OPTS = { suhu: true, ukuran: true, gula: true, es: true, ukuranHarga: [0, 3000, 6000] };

/* Daftar grup opsi aktif untuk sebuah menu */
function optionGroups(m) {
  const o = m.opts || {};
  const out = [];
  Object.keys(OPT_DEFS).forEach(k => {
    if (!o[k]) return;
    const d = OPT_DEFS[k];
    const prices = k === 'ukuran' ? (o.ukuranHarga || [0, 3000, 6000]) : d.choices.map(() => 0);
    out.push({ key: k, name: d.name, style: d.style, def: d.def, choices: d.choices, prices });
  });
  return out;
}

/* Pilihan yang sedang aktif untuk satu menu */
function pickedIdx(menuId, g) {
  const sel = ui.opt[menuId] || {};
  return sel[g.key] ?? g.def ?? 0;
}

/* Rangkum pilihan menjadi label + tambahan harga */
function resolveOptions(m) {
  const groups = optionGroups(m);
  let add = 0;
  const chosen = groups.map(g => {
    const i = pickedIdx(m.id, g);
    add += +g.prices[i] || 0;
    return { group: g.name, label: g.choices[i].label };
  });
  return { chosen, add, label: chosen.map(c => c.label).join(' · ') };
}

const lineKey = (id, chosen) => id + '|' + chosen.map(c => c.label).join('/');

const seed = () => ({
  menu: [
    M(1, 'Nasi Goreng Spesial', 'Makanan', 25000, 14000, '🍛', 'Nasi goreng dengan telur, ayam suwir, dan kerupuk', 25, { pedas: true }),
    M(2, 'Mie Ayam Bakso', 'Makanan', 22000, 12000, '🍜', 'Mie pangsit, ayam cincang manis, dan bakso sapi', 20, { pedas: true }),
    M(3, 'Ayam Geprek', 'Makanan', 24000, 13500, '🍗', 'Ayam krispi digeprek sambal bawang pedas', 18, { pedas: true }),
    M(4, 'Es Teh Manis', 'Minuman', 6000, 2000, '🧊', 'Teh seduh dingin dengan gula cair', 60, DRINK_OPTS),
    M(5, 'Kopi Susu Gula Aren', 'Minuman', 18000, 7000, '☕', 'Espresso, susu segar, dan gula aren cair', 40, DRINK_OPTS),
    M(6, 'Jus Alpukat', 'Minuman', 16000, 7500, '🥑', 'Alpukat utuh diblender dengan susu coklat', 15, DRINK_OPTS),
    M(7, 'Kentang Goreng', 'Snack', 14000, 6000, '🍟', 'Kentang garing dengan taburan bumbu balado', 30, {}),
    M(8, 'Pisang Coklat', 'Snack', 12000, 5000, '🍌', 'Pisang lumer dengan coklat dan keju parut', 12, {})
  ],
  trx: [],            // transaksi
  held: [],           // pesanan ditahan (open bill)
  expenses: [],       // pengeluaran operasional
  customers: [],      // pelanggan + poin
  shifts: [],         // riwayat shift kasir
  shift: null,        // shift yang sedang berjalan
  seq: { d: '', n: 0 },
  called: null,
  cfg: {
    name: 'Kedai Senja',
    addr: 'Jl. Slamet Riyadi No. 1, Surakarta',
    phone: '',
    paper: '58',
    foot: 'Terima kasih, sampai jumpa lagi!',
    adminPct: 5,        // biaya admin (perilaku lama tetap jalan)
    taxPct: 0,          // PPN
    servicePct: 0,      // service charge
    rounding: 0,        // pembulatan total: 0 / 100 / 500
    queuePrefix: 'A',
    lowStock: 5,
    sound: true,
    pointRate: 10000,   // Rp belanja per 1 poin
    orderTypes: ['Dine-in', 'Take away', 'Delivery'],
    methods: ['Tunai', 'QRIS', 'Debit', 'Transfer']
  }
});

/* Migrasi data lama -> struktur baru (aman dijalankan berulang) */
function migrate(data) {
  const base = seed();
  const S = { ...base, ...data };
  S.cfg = { ...base.cfg, ...(data.cfg || {}) };

  ['trx', 'held', 'expenses', 'customers', 'shifts', 'menu'].forEach(k => {
    if (!Array.isArray(S[k])) S[k] = base[k];
  });

  S.menu = S.menu.map(m => ({
    cost: 0, sku: '', stock: null, trackStock: false, minStock: S.cfg.lowStock,
    emoji: '🍽️', img: '', desc: '', ok: true, opts: {},
    ...m
  }));

  S.trx = S.trx.map(t => ({
    orderType: 'Dine-in', table: '', discount: 0, taxFee: 0, serviceFee: 0,
    adminFee: 0, cost: 0, voidReason: '', cashier: '',
    subtotal: Number(t.subtotal ?? t.total) || 0,
    ...t
  }));

  return S;
}

/* ---- Multi toko: tiap toko punya data sendiri (menu, transaksi, stok, dll) ---- */

const shopKey = id => id === MAIN_SHOP ? KEY : KEY + '.' + id;

let shopId = localStorage[SHOP] || MAIN_SHOP;
let shops = (() => {
  try { const l = JSON.parse(localStorage[SHOPS] || '[]'); return Array.isArray(l) ? l : []; }
  catch { return []; }
})();

function setShopId(id) {
  shopId = id;
  localStorage[SHOP] = id;
}

const saveShops = () => { localStorage[SHOPS] = JSON.stringify(shops); };

const sortShops = () => shops.sort((a, b) =>
  (a.id === MAIN_SHOP ? -1 : b.id === MAIN_SHOP ? 1 : 0) ||
  String(a.name).localeCompare(String(b.name), 'id'));

const load = (id = shopId) => {
  try { return migrate(JSON.parse(localStorage[shopKey(id)] || '{}')); }
  catch { return seed(); }
};

let S = load();

/* pastikan toko aktif ada di daftar & nama/alamatnya mengikuti pengaturan toko */
function syncShopEntry() {
  const info = { id: shopId, name: S.cfg.name, addr: S.cfg.addr };
  const i = shops.findIndex(s => s.id === shopId);
  if (i < 0) shops.push(info);
  else if (shops[i].name !== info.name || shops[i].addr !== info.addr) shops[i] = info;
  else return;
  sortShops();
  saveShops();
}

syncShopEntry();

/* State UI (tidak ikut disimpan) */
let cart = [];
let ui = {
  q: '', cat: 'Semua', note: '', cust: '', custId: '', paid: '',
  method: 'Tunai', orderType: 'Dine-in', table: '',
  disc: 0, discType: 'nominal',
  st: 'Semua', qq: '', hq: '', from: '', to: '',
  mq: '', mcat: 'Semua', cq: '', period: '7', repFrom: '', repTo: '',
  opt: {}
};

let prefs = (() => {
  try { return { theme: 'light', compact: false, ...JSON.parse(localStorage[PREF] || '{}') }; }
  catch { return { theme: 'light' }; }
})();

let lastCall = S.called && S.called.ts;

/* ============ 3. UTILITAS ============ */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const rp = n => 'Rp' + Math.round(+n || 0).toLocaleString('id-ID');
const num = n => (+n || 0).toLocaleString('id-ID');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dstr = d => new Date(d).toLocaleDateString('sv');
const today = () => dstr(Date.now());
const tm = d => new Date(d).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
const dtm = d => new Date(d).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const ic = p => `<svg class="i" viewBox="0 0 24 24">${p}</svg>`;

const ICON = {
  dash: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>',
  pos: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M7.5 14h4M7.5 17h7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  queue: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19.5c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5M16.5 5.5a3 3 0 0 1 0 6M20.5 19.5c0-2.6-1.6-4.4-3.5-4.9"/>',
  tv: '<rect x="2.5" y="4" width="19" height="13" rx="2.5"/><path d="M8.5 21h7"/>',
  hist: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8"/><path d="M3.5 4v4.5H8"/><path d="M12 7.5V12l3 1.8"/>',
  report: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  cash: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 10v4M18 10v4"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M2.8 20c0-3.4 2.8-5.6 6.2-5.6s6.2 2.2 6.2 5.6"/><path d="M17 6.2a3 3 0 0 1 0 5.8M21.5 19c0-2.3-1.3-3.9-3.2-4.5"/>',
  out: '<path d="M12 4v10M8 9.5 12 14l4-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.8M12 18.7v2.8M2.5 12h2.8M18.7 12h2.8M5.2 5.2l2 2M16.8 16.8l2 2M5.2 18.8l2-2M16.8 7.2l2-2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  money: '<path d="M12 2v20M17 6.5c0-2-2.2-3-5-3s-5 1-5 3 2 2.8 5 3.4 5 1.4 5 3.6-2.2 3-5 3-5-1-5-3"/>',
  box: '<path d="M21 8 12 3 3 8l9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bell: '<path d="M18 8.5a6 6 0 1 0-12 0c0 7-2 8-2 8h16s-2-1-2-8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  logout: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 8 6 12l4 4M6 12h10"/>'
};

const NAV = [
  { g: '' },
  ['dashboard', 'Dashboard', ICON.dash],
  ['kasir', 'Kasir', ICON.pos],
  { g: 'Operasional' },
  ['antrian', 'Antrian Pesanan', ICON.queue, 'Antrian'],
  ['display', 'Display Antrian', ICON.tv, 'Display'],
  { g: 'Katalog' },
  ['menu', 'Menu & Stok', ICON.box, 'Menu'],
  ['pelanggan', 'Pelanggan', ICON.people, 'Pelanggan'],
  { g: 'Keuangan' },
  ['riwayat', 'Riwayat Transaksi', ICON.hist, 'Riwayat'],
  ['laporan', 'Laporan', ICON.report, 'Laporan'],
  ['pengeluaran', 'Pengeluaran', ICON.out, 'Biaya'],
  ['shift', 'Kas & Shift', ICON.cash, 'Shift'],
  { g: 'Sistem' },
  ['pengaturan', 'Pengaturan', ICON.gear, 'Setelan']
];

const TABS = [
  ['dashboard', 'Beranda', ICON.dash],
  ['kasir', 'Kasir', ICON.pos],
  ['antrian', 'Antrian', ICON.queue],
  ['menu', 'Menu', ICON.box],
  ['__more', 'Lainnya', ICON.more]
];

const toast = (m, kind = '') => {
  const t = $('#toast');
  t.innerHTML = (kind === 'ok' ? ic(ICON.check) : '') + `<span>${esc(m)}</span>`;
  t.className = 'on ' + kind;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.className = '', 2400);
};

const route = () => (location.hash.slice(1) || 'dashboard').split('?')[0];

const cats = () => [...new Set(['Makanan', 'Minuman', 'Snack', ...S.menu.map(m => m.cat)])].filter(Boolean);

const todayT = () => S.trx.filter(t => dstr(t.t) == today());
const validT = l => l.filter(t => t.status != 'Dibatalkan');
const sumT = l => validT(l).reduce((a, t) => a + (Number(t.total) || 0), 0);
const sumField = (l, f) => l.reduce((a, t) => a + (Number(t[f]) || 0), 0);

/* Pendapatan usaha = total yang dibayar pelanggan dikurangi biaya admin */
const sumNet = l => validT(l).reduce((a, t) => a + ((Number(t.total) || 0) - (Number(t.adminFee) || 0)), 0);
const sumAdmin = l => validT(l).reduce((a, t) => a + (Number(t.adminFee) || 0), 0);

const thumb = m => m.img ? `style="background-image:url(${m.img})"` : '';
const initials = s => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

/* ---- Perhitungan total ---- */
function calcTotals(items, disc = 0, discType = 'nominal') {
  const c = S.cfg;
  const subtotal = items.reduce((a, i) => a + i.price * i.qty, 0);
  const cost = items.reduce((a, i) => a + (+i.cost || 0) * i.qty, 0);

  let discount = discType === 'percent'
    ? Math.round(subtotal * (Math.min(100, +disc || 0) / 100))
    : Math.min(subtotal, Math.round(+disc || 0));

  const base = subtotal - discount;
  const adminFee = Math.round(base * (+c.adminPct || 0) / 100);
  const serviceFee = Math.round(base * (+c.servicePct || 0) / 100);
  const taxFee = Math.round((base + serviceFee) * (+c.taxPct || 0) / 100);

  let total = base + adminFee + serviceFee + taxFee;
  const r = +c.rounding || 0;
  if (r > 1) total = Math.round(total / r) * r;

  return { subtotal, cost, discount, adminFee, serviceFee, taxFee, total, profit: base - cost };
}

/* ---- Stok ---- */
function stockOf(m) { return m.trackStock ? (+m.stock || 0) : null; }

function applyStock(items, dir) {
  items.forEach(i => {
    const m = S.menu.find(x => x.id == i.id);
    if (!m || !m.trackStock) return;
    m.stock = Math.max(0, (+m.stock || 0) + dir * i.qty);
    if (m.stock === 0 && dir < 0) m.ok = false;
    if (m.stock > 0 && dir > 0) m.ok = true;
  });
}

const lowStockList = () => S.menu.filter(m => m.trackStock && (+m.stock || 0) <= (+m.minStock || S.cfg.lowStock));

/* ---- Suara panggilan antrian ---- */
function beep(times = 2) {
  if (!S.cfg.sound) return;
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    for (let n = 0; n < times; n++) {
      const o = a.createOscillator(), g = a.createGain();
      o.connect(g); g.connect(a.destination);
      o.type = 'sine';
      o.frequency.value = n % 2 ? 1046 : 784;
      const t0 = a.currentTime + n * 0.26;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
      o.start(t0); o.stop(t0 + 0.25);
    }
  } catch {}
}

function speak(text) {
  if (!S.cfg.sound || !window.speechSynthesis) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'id-ID'; u.rate = .95;
    speechSynthesis.cancel();
    setTimeout(() => speechSynthesis.speak(u), 650);
  } catch {}
}

/* ---- Tema ---- */
function savePrefs() { localStorage[PREF] = JSON.stringify(prefs); }

function applyTheme() {
  document.documentElement.dataset.theme = prefs.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = prefs.theme === 'dark' ? '#0d0f1c' : '#1b1e34';
}
applyTheme();

/* ============ 4. SUPABASE ============ */

function withTimeout(promise, ms = 15000, label = 'Permintaan') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' melewati batas waktu. Periksa koneksi internet.')), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

function authErrorMessage(error) {
  const m = String(error?.message || error || '');
  if (/Invalid login credentials/i.test(m)) return 'Email atau password salah.';
  if (/Email not confirmed/i.test(m)) return 'Email belum dikonfirmasi. Periksa inbox kamu.';
  if (/User already registered/i.test(m)) return 'Email sudah terdaftar. Silakan masuk.';
  if (/Failed to fetch|NetworkError|fetch failed/i.test(m)) return 'Tidak dapat terhubung ke server. Periksa internet.';
  if (/Invalid API key|apikey/i.test(m)) return 'Publishable Key tidak valid.';
  if (/rate limit/i.test(m)) return 'Terlalu banyak percobaan. Coba lagi nanti.';
  return m || 'Terjadi kesalahan. Silakan coba kembali.';
}

const save = () => {
  localStorage[shopKey(shopId)] = JSON.stringify(S);
  syncShopEntry();
  if (currentUser && !applyingRemote) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => syncToCloud(), 600);
    setSync('pending');
  }
};

/* true = tabel Supabase masih versi lama (tanpa kolom store_id):
   aplikasi tetap jalan dengan 1 toko sampai supabase.sql terbaru dijalankan */
let legacyDb = false;
const isLegacyError = e => /store_id|multi toko/.test(e?.message || String(e));

/* pesan error database yang lebih jelas */
function dbError(error) {
  const m = error?.message || String(error);
  if (/store_id/.test(m)) {
    return 'Database belum mendukung multi toko. Jalankan supabase.sql terbaru di Supabase → SQL Editor.';
  }
  return m;
}

let syncState = 'off';

function setSync(state) {
  syncState = state;
  const el = $('#syncdot');
  if (!el) return;
  const map = {
    ok: ['good', 'Tersinkron'],
    pending: ['warn', 'Menyimpan…'],
    err: ['bad', 'Gagal sinkron'],
    off: ['plain', 'Mode lokal']
  };
  const [cls, label] = map[state] || map.off;
  el.className = 'badge ' + cls;
  el.textContent = label;
}

async function syncToCloud(id = shopId, data = S) {
  if (!currentUser || !sb) return true;
  if (legacyDb && id !== MAIN_SHOP) return true;   // toko tambahan belum bisa ke cloud lama
  try {
    const row = { user_id: currentUser.id, data, updated_at: new Date().toISOString() };
    if (!legacyDb) row.store_id = id;
    const { error } = await sb.from('kasir_state').upsert(row,
      { onConflict: legacyDb ? 'user_id' : 'user_id,store_id' });
    if (error) throw error;
    setSync('ok');
    return true;
  } catch (error) {
    console.error('Sync:', error);
    setSync('err');
    toast('Gagal sinkronisasi: ' + dbError(error), 'err');
    return false;
  }
}

/* kirim perubahan yang masih tertunda sebelum pindah toko */
async function flushSync() {
  clearTimeout(syncTimer);
  if (currentUser && syncState === 'pending') return syncToCloud();
  return true;
}

/* daftar toko milik akun (hanya nama & alamat, tanpa seluruh data) */
async function fetchShops() {
  const { data, error } = await sb.from('kasir_state')
    .select('store_id, name:data->cfg->>name, addr:data->cfg->>addr')
    .eq('user_id', currentUser.id);
  if (error) throw new Error(dbError(error));
  return data.map(r => ({ id: r.store_id, name: r.name || 'Toko', addr: r.addr || '' }));
}

async function fetchShopData(id) {
  if (legacyDb && id !== MAIN_SHOP) return null;
  let q = sb.from('kasir_state').select('data').eq('user_id', currentUser.id);
  if (!legacyDb) q = q.eq('store_id', id);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(dbError(error));
  return data?.data || null;
}

async function loadFromCloud() {
  let list;
  legacyDb = false;
  try {
    list = await fetchShops();
  } catch (error) {
    if (!isLegacyError(error)) throw error;
    /* database lama: pakai 1 toko utama seperti sebelumnya */
    legacyDb = true;
    console.warn(dbError(error));
    setShopId(MAIN_SHOP);
    const data = await fetchShopData(MAIN_SHOP);
    S = data ? migrate(data) : load();
    localStorage[shopKey(shopId)] = JSON.stringify(S);
    if (!data) await syncToCloud();
    shops = [];
    syncShopEntry();
    return;
  }

  if (!list.length) {
    /* akun baru: unggah data toko aktif di perangkat ini ke cloud */
    S = load();
    shops = [];
    await syncToCloud();
    syncShopEntry();
    return;
  }

  shops = list;
  sortShops();
  if (!shops.some(s => s.id === shopId)) setShopId(shops[0].id);

  const data = await fetchShopData(shopId);
  S = data ? migrate(data) : load();
  localStorage[shopKey(shopId)] = JSON.stringify(S);
  saveShops();
  syncShopEntry();
}

/* ganti toko aktif: kosongkan bill, muat data toko tujuan */
async function openShop(id, flush = true) {
  if (flush) await flushSync();
  setShopId(id);

  cart = [];
  Object.assign(ui, { q: '', cat: 'Semua', note: '', cust: '', custId: '', paid: '', table: '', disc: 0, opt: {} });

  if (currentUser) {
    setSync('pending');
    try {
      const data = await fetchShopData(id);
      S = data ? migrate(data) : load(id);
      localStorage[shopKey(id)] = JSON.stringify(S);
      if (!data) await syncToCloud();
      setSync('ok');
    } catch (error) {
      S = load(id);
      setSync('err');
      toast('Memakai data di perangkat: ' + error.message, 'err');
    }
  } else {
    S = load(id);
  }

  lastCall = S.called && S.called.ts;
  syncShopEntry();
  draw();
}

function watchCloud() {
  if (realtimeChannel) sb.removeChannel(realtimeChannel);

  realtimeChannel = sb.channel('kasir-state-' + currentUser.id)
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'kasir_state',
      filter: 'user_id=eq.' + currentUser.id
    }, payload => {
      /* toko dihapus dari perangkat lain */
      if (payload.eventType === 'DELETE') {
        const old = payload.old || {};
        if (old.user_id && old.user_id !== currentUser.id) return;
        const gone = old.store_id;
        if (!gone || !shops.some(s => s.id === gone)) return;
        shops = shops.filter(s => s.id !== gone);
        saveShops();
        localStorage.removeItem(shopKey(gone));
        if (gone === shopId && shops.length) {
          toast('Toko ini dihapus dari perangkat lain');
          openShop(shops[0].id, false);
        }
        return;
      }

      const row = payload.new;
      if (!row?.data) return;
      const storeId = row.store_id || MAIN_SHOP;

      /* perubahan toko lain: cukup perbarui daftar toko */
      if (storeId !== shopId) {
        const info = { id: storeId, name: row.data.cfg?.name || 'Toko', addr: row.data.cfg?.addr || '' };
        const i = shops.findIndex(s => s.id === storeId);
        if (i < 0) shops.push(info); else shops[i] = info;
        sortShops();
        saveShops();
        return;
      }

      applyingRemote = true;
      S = migrate(row.data);
      localStorage[shopKey(shopId)] = JSON.stringify(S);
      draw();
      applyingRemote = false;
    })
    .subscribe(status => {
      if (status === 'SUBSCRIBED') setSync('ok');
      if (status === 'CHANNEL_ERROR') console.error('Realtime gagal. Periksa publication Supabase.');
    });
}

/* ---- Layar login ---- */
function showAuth(message = '', ok = false) {
  document.body.classList.add('ready');
  let el = $('#auth-screen');

  if (!el) {
    el = document.createElement('div');
    el.id = 'auth-screen';
    el.innerHTML = `
      <form id="auth-form" class="auth-card">
        <div class="mark">🌇</div>
        <h1>Kasir Senja</h1>
        <p>Masuk untuk menyinkronkan transaksi, stok, dan laporan di semua perangkat.</p>

        <label for="auth-email">Email</label>
        <input id="auth-email" type="email" required autocomplete="email" placeholder="email@contoh.com">

        <label for="auth-password">Password</label>
        <input id="auth-password" type="password" required autocomplete="current-password" placeholder="Minimal 6 karakter">

        <div id="auth-message"></div>

        <button class="ac" type="submit" id="auth-login">Masuk</button>
        <button class="ghost" type="button" id="auth-signup">Buat akun baru</button>

        <div class="linkrow">
          <button type="button" id="auth-forgot">Lupa password?</button>
          <button type="button" id="auth-demo">Coba mode lokal</button>
        </div>
      </form>`;
    document.body.appendChild(el);

    el.querySelector('#auth-form').addEventListener('submit', async e => {
      e.preventDefault();
      await authenticate(false);
    });
    el.querySelector('#auth-signup').addEventListener('click', () => authenticate(true));
    el.querySelector('#auth-forgot').addEventListener('click', sendPasswordReset);
    el.querySelector('#auth-demo').addEventListener('click', startDemo);
  }

  el.style.display = 'grid';
  const msg = el.querySelector('#auth-message');
  msg.textContent = message;
  msg.className = ok ? 'ok' : '';
}

async function sendPasswordReset() {
  const email = $('#auth-email').value.trim();
  const msg = $('#auth-message');
  const button = $('#auth-forgot');

  if (!email) { msg.textContent = 'Isi email terlebih dahulu.'; return; }
  if (!sb) { msg.textContent = 'Server belum terhubung.'; return; }

  button.disabled = true;
  msg.className = '';
  msg.textContent = 'Mengirim tautan pemulihan…';

  try {
    const { error } = await withTimeout(
      sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }),
      15000, 'Mengirim email pemulihan');
    if (error) throw error;
    msg.className = 'ok';
    msg.textContent = 'Tautan pemulihan dikirim. Periksa email dan folder spam.';
  } catch (error) {
    console.error(error);
    msg.textContent = authErrorMessage(error);
  } finally {
    button.disabled = false;
  }
}

async function authenticate(signup) {
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const msg = $('#auth-message');
  const login = $('#auth-login');
  const signupButton = $('#auth-signup');

  if (!sb) { msg.textContent = 'Server belum terhubung. Gunakan mode lokal.'; return; }
  if (!email || !password) { msg.textContent = 'Email dan password wajib diisi.'; return; }
  if (password.length < 6) { msg.textContent = 'Password minimal 6 karakter.'; return; }

  msg.className = '';
  msg.textContent = 'Menghubungi server…';
  login.disabled = signupButton.disabled = true;

  try {
    const request = signup
      ? sb.auth.signUp({ email, password })
      : sb.auth.signInWithPassword({ email, password });

    const result = await withTimeout(request, 15000, signup ? 'Pendaftaran' : 'Login');
    if (result.error) throw result.error;

    if (signup && !result.data.session) {
      msg.className = 'ok';
      msg.textContent = 'Akun dibuat. Konfirmasi lewat email, lalu masuk.';
      return;
    }

    await withTimeout(startApp(result.data.session?.user || result.data.user), 20000, 'Memuat data kasir');
  } catch (error) {
    console.error('Autentikasi gagal:', error);
    msg.textContent = authErrorMessage(error);
  } finally {
    login.disabled = signupButton.disabled = false;
  }
}

async function startApp(user) {
  if (!user) return;
  currentUser = user;
  demoMode = false;
  try {
    await loadFromCloud();
    watchCloud();
    $('#auth-screen')?.remove();
    document.body.classList.add('ready');
    draw();
    setSync('ok');
  } catch (error) {
    console.error(error);
    showAuth('Gagal memuat database: ' + error.message);
  }
}

function startDemo() {
  demoMode = true;
  currentUser = null;
  S = load();
  syncShopEntry();
  $('#auth-screen')?.remove();
  document.body.classList.add('ready');
  draw();
  setSync('off');
  toast('Mode lokal aktif — data hanya tersimpan di perangkat ini');
}

function showPasswordRecovery() {
  if (!sb) return;
  document.body.classList.add('ready');
  let el = $('#auth-screen');
  if (!el) {
    el = document.createElement('div');
    el.id = 'auth-screen';
    document.body.appendChild(el);
  }
  if (el.dataset.recoveryShown === '1') return;
  el.dataset.recoveryShown = '1';

  el.innerHTML = `
    <form id="recovery-form" class="auth-card">
      <div class="mark">🔑</div>
      <h1>Atur Password Baru</h1>
      <p>Buat password baru untuk akun Kasir Senja.</p>
      <label>Password baru</label>
      <input id="recovery-password" type="password" required minlength="8" autocomplete="new-password" placeholder="Minimal 8 karakter">
      <label>Ulangi password baru</label>
      <input id="recovery-confirm" type="password" required minlength="8" autocomplete="new-password" placeholder="Ulangi password">
      <div id="auth-message"></div>
      <button class="ac" type="submit" id="recovery-submit">Simpan Password Baru</button>
    </form>`;
  el.style.display = 'grid';

  el.querySelector('#recovery-form').addEventListener('submit', async e => {
    e.preventDefault();
    const password = $('#recovery-password').value;
    const confirmPass = $('#recovery-confirm').value;
    const message = $('#auth-message');
    const button = $('#recovery-submit');

    if (password.length < 8) { message.textContent = 'Password minimal 8 karakter.'; return; }
    if (password !== confirmPass) { message.textContent = 'Konfirmasi password tidak sama.'; return; }

    button.disabled = true;
    message.className = '';
    message.textContent = 'Memperbarui password…';

    try {
      const result = await withTimeout(sb.auth.updateUser({ password }), 15000, 'Memperbarui password');
      if (result.error) throw result.error;

      history.replaceState(null, document.title, location.pathname + location.search);
      await withTimeout(sb.auth.signOut({ scope: 'global' }), 15000, 'Mengakhiri sesi lama');

      el.remove();
      showAuth('Password berhasil diubah. Silakan masuk kembali.', true);
    } catch (error) {
      console.error(error);
      message.textContent = authErrorMessage(error);
      button.disabled = false;
    }
  });
}

async function initAuth() {
  if (!window.supabase) {
    showAuth('Library Supabase gagal dimuat — kamu tetap bisa pakai mode lokal.');
    return;
  }
  try {
    sb = window.supabase.createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim());

    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session) { showPasswordRecovery(); return; }
      if (event === 'SIGNED_OUT') {
        currentUser = null;
        if (realtimeChannel) sb.removeChannel(realtimeChannel);
        $('#auth-screen')?.remove();
        showAuth();
      }
    });

    const { data, error } = await withTimeout(sb.auth.getSession(), 15000, 'Memeriksa sesi login');
    if (error) throw error;

    const authParams = new URLSearchParams(
      location.hash.startsWith('#') ? location.hash.slice(1) : location.hash);

    if (authParams.get('type') === 'recovery') {
      data.session ? showPasswordRecovery()
        : showAuth('Sesi pemulihan kedaluwarsa. Minta tautan baru.');
    } else if (data.session) {
      await startApp(data.session.user);
    } else {
      showAuth();
    }
  } catch (error) {
    console.error('Inisialisasi Supabase gagal:', error);
    showAuth(authErrorMessage(error));
  }
}
