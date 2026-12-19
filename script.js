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
/* ============ 5. HALAMAN ============ */

const V = {};

/* Pembungkus judul halaman */
const head = (title, sub, acts = '') => `
  <div class="pagehead">
    <div style="display:flex;align-items:center;gap:11px;min-width:0">
      <button class="ghost icon burger" data-act="opennav" aria-label="Menu">${ic(ICON.more)}</button>
      <div style="min-width:0">
        <h1>${esc(title)}</h1>
        <div class="sub">${sub}</div>
      </div>
    </div>
    <div class="acts">${acts}</div>
  </div>`;

const statCard = (label, value, iconPath, cls = '', extra = '') => `
  <div class="card stat ${cls}">
    <div class="top">
      <span class="lab">${esc(label)}</span>
      <span class="ico">${ic(iconPath)}</span>
    </div>
    <b>${value}</b>
    ${extra}
  </div>`;

const delta = (now, before) => {
  if (!before) return now ? '<span class="delta up">▲ baru</span>' : '<span class="delta flat">—</span>';
  const p = Math.round((now - before) / before * 100);
  const cls = p > 0 ? 'up' : p < 0 ? 'down' : 'flat';
  const arrow = p > 0 ? '▲' : p < 0 ? '▼' : '—';
  return `<span class="delta ${cls}">${arrow} ${Math.abs(p)}% vs kemarin</span>`;
};

const emptyBox = (text, icon = '📭') => `<div class="empty"><span class="ico">${icon}</span>${esc(text)}</div>`;

/* ---------- DASHBOARD ---------- */

V.dashboard = () => {
  const T = validT(todayT());
  const Y = validT(S.trx.filter(t => dstr(t.t) == dstr(Date.now() - 864e5)));

  const cnt = {};
  T.forEach(t => t.items.forEach(i => cnt[i.name] = (cnt[i.name] || 0) + i.qty));
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topMax = Math.max(1, ...top.map(t => t[1]));

  const days = [...Array(7)].map((_, i) => {
    const d = dstr(Date.now() - (6 - i) * 864e5);
    const list = validT(S.trx.filter(t => dstr(t.t) == d));
    return { d, label: new Date(d).toLocaleDateString('id-ID', { weekday: 'short' }), v: sumT(list) };
  });
  const mx = Math.max(1, ...days.map(d => d.v));

  const run = todayT().filter(t => ['Menunggu', 'Diproses'].includes(t.status));
  const expToday = S.expenses.filter(e => dstr(e.t) == today()).reduce((a, e) => a + e.amount, 0);
  const profit = T.reduce((a, t) => a + (Number(t.subtotal) - Number(t.discount || 0) - Number(t.cost || 0)), 0) - expToday;
  const low = lowStockList();

  const net = sumNet(T);          // pendapatan usaha, biaya admin sudah dikeluarkan
  const admin = sumAdmin(T);      // pendapatan dari biaya admin
  const netY = sumNet(Y);
  const adminY = sumAdmin(Y);

  return head('Dashboard',
    `Ringkasan operasional · ${new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`,
    `<span class="badge plain" id="syncdot">Mode lokal</span>
     <a href="#kasir"><button class="ac">${ic(ICON.pos)} Buka Kasir</button></a>`) + `

  <div class="stats">
    ${statCard('Pendapatan hari ini', rp(net), ICON.money, 'hi',
      `<span class="delta flat">di luar biaya admin</span>` + delta(net, netY))}
    ${statCard(`Pendapatan admin (${S.cfg.adminPct}%)`, rp(admin), ICON.cash, 'amber',
      `<span class="delta flat">dari ${num(T.length)} transaksi</span>` + delta(admin, adminY))}
    ${statCard('Total uang masuk', rp(sumT(T)), ICON.pos, 'info',
      `<span class="delta flat">${num(T.reduce((a, t) => a + t.items.reduce((b, i) => b + i.qty, 0), 0))} item terjual</span>`)}
    ${statCard('Laba kotor', rp(profit), ICON.report, 'good', `<span class="delta flat">setelah pengeluaran</span>`)}
    ${statCard('Antrian aktif', num(run.length), ICON.queue, '', `<span class="delta flat">${num(todayT().filter(t => t.status == 'Selesai').length)} selesai</span>`)}
  </div>

  ${low.length ? `<div class="card" style="border-color:var(--warn);background:var(--warn-soft);margin-bottom:var(--gap)">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <b style="color:var(--warn)">⚠ ${low.length} menu stok menipis</b>
        <span style="color:var(--warn);font-size:12.5px">${low.slice(0, 4).map(m => esc(m.name) + ' (' + m.stock + ')').join(' · ')}${low.length > 4 ? ' …' : ''}</span>
        <a href="#menu" style="margin-left:auto;font-size:12px;font-weight:700">Kelola stok →</a>
      </div>
    </div>` : ''}

  <div class="grid2">
    <div class="card">
      <div class="card-head">
        <h3>Penjualan 7 hari terakhir</h3>
        <span class="badge plain">Total ${rp(days.reduce((a, d) => a + d.v, 0))}</span>
      </div>
      <div class="chart">
        ${days.map(d => `
          <div class="col" title="${esc(d.d)} · ${rp(d.v)}">
            <span class="vl">${d.v ? Math.round(d.v / 1000) + 'k' : ''}</span>
            <div class="bar-wrap"><i style="height:${Math.max(2, d.v / mx * 100)}%"></i></div>
            <span class="lb">${d.label}</span>
          </div>`).join('')}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Menu terlaris hari ini</h3></div>
      ${top.map(([name, qty], i) => `
        <div class="sparkrow">
          <span class="rank">${i + 1}</span>
          <span class="nm">${esc(name)}</span>
          <span class="track"><i style="width:${qty / topMax * 100}%"></i></span>
          <b style="font-size:12.5px">${qty}x</b>
        </div>`).join('') || emptyBox('Belum ada penjualan hari ini.', '🍽️')}
    </div>
  </div>

  <div class="card" style="margin-top:var(--gap);padding:0;overflow:hidden">
    <div class="card-head" style="padding:16px 17px 0;margin-bottom:10px">
      <h3>Antrian berjalan</h3>
      <a href="#antrian">Lihat semua →</a>
    </div>
    <div class="tbl">
      <table>
        <thead><tr><th>Antrian</th><th>Pelanggan</th><th>Pesanan</th><th>Tipe</th><th>Waktu</th><th class="right">Total</th><th>Status</th></tr></thead>
        <tbody>
          ${run.slice(0, 6).map(t => `
            <tr>
              <td class="cell-main">${esc(t.q)}</td>
              <td>${esc(t.cust || 'Pelanggan')}</td>
              <td class="cell-sub">${t.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}</td>
              <td><span class="badge plain">${esc(t.orderType || 'Dine-in')}${t.table ? ' · ' + esc(t.table) : ''}</span></td>
              <td class="cell-sub">${tm(t.t)}</td>
              <td class="right cell-main money">${rp(t.total)}</td>
              <td><span class="badge ${t.status}">${t.status}</span></td>
            </tr>`).join('') || `<tr><td colspan="7">${emptyBox('Tidak ada antrian aktif.', '✅')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
};

/* ---------- MENU & STOK ---------- */

V.menu = () => {
  const l = S.menu.filter(m =>
    (ui.mcat == 'Semua' || m.cat == ui.mcat) &&
    (m.name + m.sku).toLowerCase().includes(ui.mq.toLowerCase()));

  const modal = S.menu.reduce((a, m) => a + (m.trackStock ? (+m.stock || 0) * (+m.cost || 0) : 0), 0);

  return head('Menu & Stok', `${S.menu.length} menu · nilai stok ${rp(modal)}`,
    `<button class="ghost" data-act="stockin">📦 Stok masuk</button>
     <button class="ac" data-act="mform">${ic(ICON.plus)} Menu baru</button>`) + `

  <div class="bar">
    <div class="search">${ic(ICON.search)}<input id="mq" placeholder="Cari nama atau SKU…" value="${esc(ui.mq)}"></div>
    <select id="mcat" style="max-width:190px">
      ${['Semua', ...cats()].map(c => `<option ${c == ui.mcat ? 'selected' : ''}>${esc(c)}</option>`).join('')}
    </select>
  </div>

  <div class="card pad0">
    <div class="tbl">
      <table>
        <thead>
          <tr><th style="width:52px"></th><th>Nama</th><th>Kategori</th><th class="right">Modal</th>
          <th class="right">Harga</th><th class="right">Margin</th><th class="right">Stok</th><th>Status</th><th></th></tr>
        </thead>
        <tbody>
          ${l.map(m => {
            const margin = m.price ? Math.round((m.price - (+m.cost || 0)) / m.price * 100) : 0;
            const st = stockOf(m);
            const lowx = st !== null && st <= (m.minStock || S.cfg.lowStock);
            return `
            <tr>
              <td>${m.img
                ? `<img src="${m.img}" width="38" height="38" style="object-fit:cover;border-radius:9px;display:block">`
                : `<span style="font-size:22px">${m.emoji || '🍽️'}</span>`}</td>
              <td><span class="cell-main">${esc(m.name)}</span><br><span class="cell-sub">${esc(m.desc || m.sku || '—')}</span></td>
              <td><span class="badge plain">${esc(m.cat)}</span></td>
              <td class="right money cell-sub">${m.cost ? rp(m.cost) : '—'}</td>
              <td class="right money cell-main">${rp(m.price)}</td>
              <td class="right"><span class="badge ${margin >= 40 ? 'good' : margin >= 20 ? 'warn' : 'bad'}">${margin}%</span></td>
              <td class="right">${st === null
                ? '<span class="cell-sub">∞</span>'
                : `<b class="money" style="color:${lowx ? 'var(--bad)' : 'inherit'}">${st}</b>`}</td>
              <td><button class="ghost sm" data-act="tgl" data-id="${m.id}">${m.ok ? 'Tersedia' : 'Habis'}</button></td>
              <td><div class="rowacts">
                <button class="ghost sm" data-act="mform" data-id="${m.id}">Edit</button>
                <button class="bad sm" data-act="mdel" data-id="${m.id}">Hapus</button>
              </div></td>
            </tr>`;
          }).join('') || `<tr><td colspan="9">${emptyBox('Belum ada menu. Tambahkan menu pertama kamu.', '🍲')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
};

/* ---------- ANTRIAN ---------- */

V.antrian = () => {
  const order = { Diproses: 0, Menunggu: 1, Selesai: 2, Dibatalkan: 3 };
  const l = todayT()
    .filter(t => (ui.st == 'Semua' || t.status == ui.st) &&
      (t.q + (t.cust || '')).toLowerCase().includes(ui.qq.toLowerCase()))
    .sort((a, b) => (order[a.status] - order[b.status]) || a.q.localeCompare(b.q));

  const count = st => todayT().filter(t => t.status == st).length;

  return head('Antrian Pesanan', `${count('Menunggu')} menunggu · ${count('Diproses')} diproses · ${count('Selesai')} selesai`,
    `<a href="#display" target="_blank" rel="noopener"><button class="ghost">${ic(ICON.tv)} Buka layar antrian</button></a>`) + `

  <div class="bar">
    <div class="search">${ic(ICON.search)}<input id="qq" placeholder="Cari nomor antrian / nama…" value="${esc(ui.qq)}"></div>
  </div>

  <div class="chips" style="margin-bottom:14px">
    ${['Semua', 'Menunggu', 'Diproses', 'Selesai', 'Dibatalkan'].map(x => `
      <button class="chip-btn ${x == ui.st ? 'on' : ''}" data-act="setst" data-v="${x}">${x}${x != 'Semua' ? ` (${count(x)})` : ''}</button>`).join('')}
  </div>

  <div class="qs">
    ${l.map(t => {
      const mins = Math.round((Date.now() - new Date(t.t)) / 60000);
      return `
      <div class="card qc ${t.status}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <div>
            <div class="qn">${esc(t.q)}</div>
            <div class="meta">
              <span>${tm(t.t)}</span>
              ${['Menunggu', 'Diproses'].includes(t.status)
                ? `<span class="age ${mins > 15 ? 'warn' : ''}">${mins} mnt</span>` : ''}
              ${t.cust ? `<span>· ${esc(t.cust)}</span>` : ''}
            </div>
          </div>
          <div style="text-align:right">
            <span class="badge ${t.status}">${t.status}</span><br>
            <span class="badge plain" style="margin-top:5px">${esc(t.orderType || 'Dine-in')}${t.table ? ' ' + esc(t.table) : ''}</span>
          </div>
        </div>

        <div class="items">${t.items.map(i => `<span><b>${i.qty}×</b> ${esc(i.name)}${i.optLabel ? `<br><small>${esc(i.optLabel)}</small>` : ''}${i.note ? `<br><small>📝 ${esc(i.note)}</small>` : ''}</span>`).join('')}</div>
        ${t.note ? `<div class="note">📝 ${esc(t.note)}</div>` : ''}

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px">
          <b class="money">${rp(t.total)}</b>
          <span class="badge plain">${esc(t.method)}</span>
        </div>

        <div class="act">
          ${t.status == 'Menunggu' ? `<button class="ac sm" data-act="st" data-id="${t.id}" data-v="Diproses">Mulai proses</button>` : ''}
          ${t.status == 'Diproses' ? `<button class="good sm" data-act="st" data-id="${t.id}" data-v="Selesai">Selesaikan</button>` : ''}
          ${['Menunggu', 'Diproses'].includes(t.status) ? `<button class="ghost sm" data-act="recall" data-id="${t.id}">🔊 Panggil</button>` : ''}
          ${['Menunggu', 'Diproses'].includes(t.status) ? `<button class="bad sm" data-act="voidask" data-id="${t.id}">Batalkan</button>` : ''}
          <button class="ghost sm" data-act="print" data-id="${t.id}">Struk</button>
        </div>
      </div>`;
    }).join('') || emptyBox('Tidak ada antrian untuk filter ini.', '🎫')}
  </div>`;
};

/* ---------- DISPLAY ANTRIAN ---------- */

V.display = () => {
  const T = todayT();
  const c = S.called;
  const proc = T.filter(t => t.status == 'Diproses');
  const ready = T.filter(t => t.status == 'Selesai').slice(-6).reverse();

  return `
    <div class="tv">
      <div class="top">
        <div class="shop"><span>🌇</span>${esc(S.cfg.name)}</div>
        <div class="clock" id="clk"></div>
      </div>

      <div class="main">
        <h2 style="text-align:center">Nomor dipanggil</h2>
        ${c && dstr(c.ts) == today()
          ? `<div class="big" id="big">${esc(c.q)}</div>`
          : `<div class="big idle" id="big">Belum ada panggilan</div>`}
      </div>

      <div class="side">
        <div>
          <h2>Sedang disiapkan</h2>
          ${proc.map(t => `<span class="chip p">${esc(t.q)}</span>`).join('') || '<small style="color:#6f7496">Belum ada</small>'}
        </div>
        <div>
          <h2>Siap diambil</h2>
          ${ready.map(t => `<span class="chip">${esc(t.q)}</span>`).join('') || '<small style="color:#6f7496">Belum ada</small>'}
        </div>
      </div>

      <div class="tick">${esc(S.cfg.foot)}</div>
      <button class="tvbtn ghost sm" data-act="snd">🔊 Aktifkan suara</button>
    </div>`;
};

/* ---------- RIWAYAT ---------- */

V.riwayat = () => {
  const l = S.trx.filter(t =>
    (t.id + t.q + (t.cust || '')).toLowerCase().includes(ui.hq.toLowerCase()) &&
    (!ui.from || dstr(t.t) >= ui.from) &&
    (!ui.to || dstr(t.t) <= ui.to)).slice().reverse();

  const tot = sumT(l);

  return head('Riwayat Transaksi', `${l.length} transaksi · ${rp(tot)}`,
    `<button class="ghost" data-act="csv">⬇ Export CSV</button>`) + `

  <div class="bar">
    <div class="search">${ic(ICON.search)}<input id="hq" placeholder="Cari no. transaksi / antrian / nama…" value="${esc(ui.hq)}"></div>
    <input id="from" type="date" value="${ui.from}" style="max-width:165px">
    <input id="to" type="date" value="${ui.to}" style="max-width:165px">
  </div>

  <div class="card pad0">
    <div class="tbl">
      <table>
        <thead>
          <tr><th>No. transaksi</th><th>Antrian</th><th>Waktu</th><th>Item</th>
          <th class="right">Total</th><th>Metode</th><th>Status</th><th></th></tr>
        </thead>
        <tbody>
          ${l.slice(0, 300).map(t => `
            <tr>
              <td><span class="cell-sub">${esc(t.id)}</span></td>
              <td class="cell-main">${esc(t.q)}</td>
              <td class="cell-sub">${dtm(t.t)}</td>
              <td>
                <span class="cell-sub">${t.items.slice(0, 2).map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}${t.items.length > 2 ? ` +${t.items.length - 2}` : ''}</span>
              </td>
              <td class="right cell-main money">${rp(t.total)}</td>
              <td><span class="badge plain">${esc(t.method)}</span></td>
              <td><span class="badge ${t.status == 'Dibatalkan' ? 'Dibatalkan' : 'Selesai'}">${t.status == 'Dibatalkan' ? 'Batal' : 'Lunas'}</span></td>
              <td><div class="rowacts">
                <button class="ghost sm" data-act="detail" data-id="${t.id}">Detail</button>
                <button class="ghost sm" data-act="print" data-id="${t.id}">Struk</button>
                <button class="bad sm" data-act="trxdel" data-id="${t.id}" aria-label="Hapus transaksi ${esc(t.id)}">Hapus</button>
              </div></td>
            </tr>`).join('') || `<tr><td colspan="8">${emptyBox('Tidak ada transaksi pada rentang ini.', '🧾')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>
  ${l.length > 300 ? '<p class="hint">Menampilkan 300 transaksi terbaru. Gunakan filter tanggal atau export CSV untuk data lengkap.</p>' : ''}`;
};

/* ---------- LAPORAN ---------- */

V.laporan = () => {
  const n = +ui.period || 7;
  const from = ui.repFrom || dstr(Date.now() - (n - 1) * 864e5);
  const to = ui.repTo || today();

  const inRange = d => dstr(d) >= from && dstr(d) <= to;
  const L = validT(S.trx.filter(t => inRange(t.t)));
  const E = S.expenses.filter(e => inRange(e.t));

  const omzet = sumT(L);
  const hpp = sumField(L, 'cost');
  const disc = sumField(L, 'discount');
  const expense = E.reduce((a, e) => a + e.amount, 0);
  const adminFee = sumField(L, 'adminFee');
  const grossProfit = omzet - sumField(L, 'adminFee') - sumField(L, 'taxFee') - sumField(L, 'serviceFee') - hpp;
  const net = grossProfit - expense;

  /* per metode bayar */
  const byMethod = {};
  L.forEach(t => byMethod[t.method] = (byMethod[t.method] || 0) + t.total);

  /* per jam */
  const hours = [...Array(24)].map(() => 0);
  L.forEach(t => hours[new Date(t.t).getHours()] += t.total);
  const openH = hours.findIndex(v => v > 0);
  const closeH = 23 - [...hours].reverse().findIndex(v => v > 0);
  const hourSlice = openH < 0 ? [] : hours.map((v, i) => ({ i, v })).slice(Math.max(0, openH - 1), Math.min(24, closeH + 2));
  const hmax = Math.max(1, ...hourSlice.map(h => h.v));

  /* per menu */
  const perMenu = {};
  L.forEach(t => t.items.forEach(i => {
    const k = i.name;
    perMenu[k] = perMenu[k] || { qty: 0, omzet: 0, profit: 0 };
    perMenu[k].qty += i.qty;
    perMenu[k].omzet += i.price * i.qty;
    perMenu[k].profit += (i.price - (+i.cost || 0)) * i.qty;
  }));
  const menuRows = Object.entries(perMenu).sort((a, b) => b[1].omzet - a[1].omzet);

  /* per kategori */
  const perCat = {};
  L.forEach(t => t.items.forEach(i => {
    const m = S.menu.find(x => x.id == i.id);
    const k = m ? m.cat : 'Lainnya';
    perCat[k] = (perCat[k] || 0) + i.price * i.qty;
  }));
  const catMax = Math.max(1, ...Object.values(perCat));

  return head('Laporan', `Periode ${from} s/d ${to} · ${L.length} transaksi`,
    `<button class="ghost" data-act="csv">⬇ Export CSV</button>
     <button class="ghost" data-act="printrep">🖨 Cetak laporan</button>`) + `

  <div class="chips" style="margin-bottom:14px">
    ${[['1', 'Hari ini'], ['7', '7 hari'], ['30', '30 hari'], ['90', '90 hari']].map(([v, lab]) => `
      <button class="chip-btn ${!ui.repFrom && ui.period == v ? 'on' : ''}" data-act="setperiod" data-v="${v}">${lab}</button>`).join('')}
    <input id="repFrom" type="date" value="${ui.repFrom}" style="width:150px" title="Dari tanggal">
    <input id="repTo" type="date" value="${ui.repTo}" style="width:150px" title="Sampai tanggal">
  </div>

  <div class="stats">
    ${statCard('Pendapatan usaha', rp(sumNet(L)), ICON.money, 'hi', `<span class="delta flat">tanpa biaya admin</span>`)}
    ${statCard(`Pendapatan admin (${S.cfg.adminPct}%)`, rp(adminFee), ICON.cash, 'amber', `<span class="delta flat">${omzet ? Math.round(adminFee / omzet * 100) : 0}% dari uang masuk</span>`)}
    ${statCard('Total uang masuk', rp(omzet), ICON.pos, 'info', `<span class="delta flat">${L.length} transaksi</span>`)}
    ${statCard('HPP (modal)', rp(hpp), ICON.box, '', `<span class="delta flat">${omzet ? Math.round(hpp / omzet * 100) : 0}% dari omzet</span>`)}
    ${statCard('Laba kotor', rp(grossProfit), ICON.report, 'good', `<span class="delta flat">margin ${omzet ? Math.round(grossProfit / omzet * 100) : 0}%</span>`)}
    ${statCard('Pengeluaran', rp(expense), ICON.out, 'bad', `<span class="delta flat">${E.length} catatan</span>`)}
    ${statCard('Laba bersih', rp(net), ICON.cash, net >= 0 ? 'good' : 'bad', `<span class="delta flat">diskon diberikan ${rp(disc)}</span>`)}
  </div>

  <div class="grid2">
    <div class="card">
      <div class="card-head"><h3>Penjualan per jam</h3><span class="badge plain">Jam ramai: ${hourSlice.length ? String(hourSlice.reduce((a, b) => b.v > a.v ? b : a, hourSlice[0]).i).padStart(2, '0') + ':00' : '—'}</span></div>
      <div class="chart">
        ${hourSlice.map(h => `
          <div class="col" title="${h.i}:00 · ${rp(h.v)}">
            <div class="bar-wrap"><i style="height:${Math.max(2, h.v / hmax * 100)}%"></i></div>
            <span class="lb">${String(h.i).padStart(2, '0')}</span>
          </div>`).join('') || emptyBox('Belum ada data pada periode ini.', '🕑')}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Metode pembayaran</h3></div>
      ${Object.entries(byMethod).sort((a, b) => b[1] - a[1]).map(([m, v]) => `
        <div class="sparkrow">
          <span class="nm">${esc(m)}</span>
          <span class="track"><i style="width:${omzet ? v / omzet * 100 : 0}%"></i></span>
          <b style="font-size:12px" class="money">${rp(v)}</b>
        </div>`).join('') || emptyBox('Belum ada transaksi.', '💳')}

      <h3 style="margin-top:18px">Per kategori</h3>
      ${Object.entries(perCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `
        <div class="sparkrow">
          <span class="nm">${esc(c)}</span>
          <span class="track"><i style="width:${v / catMax * 100}%"></i></span>
          <b style="font-size:12px" class="money">${rp(v)}</b>
        </div>`).join('') || ''}
    </div>
  </div>

  <div class="card pad0" style="margin-top:var(--gap)">
    <div class="card-head" style="padding:16px 17px 0;margin-bottom:10px"><h3>Performa menu</h3></div>
    <div class="tbl">
      <table>
        <thead><tr><th>Menu</th><th class="right">Terjual</th><th class="right">Omzet</th><th class="right">Laba</th><th class="right">Kontribusi</th></tr></thead>
        <tbody>
          ${menuRows.map(([name, d]) => `
            <tr>
              <td class="cell-main">${esc(name)}</td>
              <td class="right money">${d.qty}</td>
              <td class="right money">${rp(d.omzet)}</td>
              <td class="right money" style="color:${d.profit >= 0 ? 'var(--good)' : 'var(--bad)'}">${rp(d.profit)}</td>
              <td class="right cell-sub">${omzet ? Math.round(d.omzet / omzet * 100) : 0}%</td>
            </tr>`).join('') || `<tr><td colspan="5">${emptyBox('Belum ada penjualan.', '📊')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
};

/* ---------- PENGELUARAN ---------- */

V.pengeluaran = () => {
  const l = S.expenses.slice().reverse();
  const bulanIni = S.expenses.filter(e => dstr(e.t).slice(0, 7) == today().slice(0, 7));
  const total = bulanIni.reduce((a, e) => a + e.amount, 0);

  const byCat = {};
  bulanIni.forEach(e => byCat[e.cat] = (byCat[e.cat] || 0) + e.amount);

  return head('Pengeluaran', `Bulan ini ${rp(total)} · ${bulanIni.length} catatan`,
    `<button class="ac" data-act="expform">${ic(ICON.plus)} Catat pengeluaran</button>`) + `

  <div class="stats">
    ${Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, v]) =>
      statCard(c, rp(v), ICON.out, 'bad')).join('') || statCard('Bulan ini', rp(0), ICON.out, 'bad')}
  </div>

  <div class="card pad0">
    <div class="tbl">
      <table>
        <thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th class="right">Jumlah</th><th></th></tr></thead>
        <tbody>
          ${l.map(e => `
            <tr>
              <td class="cell-sub">${dtm(e.t)}</td>
              <td><span class="badge plain">${esc(e.cat)}</span></td>
              <td>${esc(e.note || '—')}</td>
              <td class="right cell-main money">${rp(e.amount)}</td>
              <td><div class="rowacts"><button class="bad sm" data-act="expdel" data-id="${e.id}">Hapus</button></div></td>
            </tr>`).join('') || `<tr><td colspan="5">${emptyBox('Belum ada pengeluaran dicatat. Catat belanja bahan, gaji, listrik, dll.', '🧾')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
};

/* ---------- PELANGGAN ---------- */

V.pelanggan = () => {
  const l = S.customers
    .filter(c => (c.name + (c.phone || '')).toLowerCase().includes(ui.cq.toLowerCase()))
    .slice().sort((a, b) => (b.spent || 0) - (a.spent || 0));

  return head('Pelanggan', `${S.customers.length} pelanggan terdaftar · 1 poin / ${rp(S.cfg.pointRate)} belanja`,
    `<button class="ac" data-act="custform">${ic(ICON.plus)} Pelanggan baru</button>`) + `

  <div class="bar">
    <div class="search">${ic(ICON.search)}<input id="cq" placeholder="Cari nama atau nomor HP…" value="${esc(ui.cq)}"></div>
  </div>

  <div class="card pad0">
    <div class="tbl">
      <table>
        <thead><tr><th>Nama</th><th>Kontak</th><th class="right">Kunjungan</th><th class="right">Total belanja</th><th class="right">Poin</th><th></th></tr></thead>
        <tbody>
          ${l.map(c => `
            <tr>
              <td style="display:flex;align-items:center;gap:9px">
                <span class="av" style="width:30px;height:30px;border-radius:99px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-weight:800;font-size:11px">${esc(initials(c.name))}</span>
                <span class="cell-main">${esc(c.name)}</span>
              </td>
              <td class="cell-sub">${esc(c.phone || '—')}</td>
              <td class="right money">${num(c.visits || 0)}</td>
              <td class="right money cell-main">${rp(c.spent || 0)}</td>
              <td class="right"><span class="badge info">${num(c.points || 0)} poin</span></td>
              <td><div class="rowacts">
                <button class="ghost sm" data-act="custform" data-id="${c.id}">Edit</button>
                <button class="bad sm" data-act="custdel" data-id="${c.id}">Hapus</button>
              </div></td>
            </tr>`).join('') || `<tr><td colspan="6">${emptyBox('Belum ada pelanggan. Tambahkan untuk mencatat poin dan riwayat belanja.', '🙋')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
};

/* ---------- KAS & SHIFT ---------- */

V.shift = () => {
  const sh = S.shift;
  const l = S.shifts.slice().reverse();

  let live = null;
  if (sh) {
    const T = validT(S.trx.filter(t => new Date(t.t) >= new Date(sh.openAt)));
    const cash = T.filter(t => t.method == 'Tunai').reduce((a, t) => a + t.total, 0);
    const nonCash = T.filter(t => t.method != 'Tunai').reduce((a, t) => a + t.total, 0);
    const exp = S.expenses.filter(e => new Date(e.t) >= new Date(sh.openAt) && e.fromCash).reduce((a, e) => a + e.amount, 0);
    live = { T, cash, nonCash, exp, expected: (+sh.openCash || 0) + cash - exp };
  }

  return head('Kas & Shift', sh ? `Shift dibuka ${dtm(sh.openAt)}` : 'Belum ada shift berjalan',
    sh ? `<button class="bad" data-act="closeshift">Tutup shift</button>`
       : `<button class="ac" data-act="openshift">${ic(ICON.plus)} Buka shift</button>`) + `

  ${sh ? `
    <div class="stats">
      ${statCard('Modal awal', rp(sh.openCash), ICON.cash, 'hi')}
      ${statCard('Penjualan tunai', rp(live.cash), ICON.money, 'good')}
      ${statCard('Non-tunai', rp(live.nonCash), ICON.pos)}
      ${statCard('Kas keluar', rp(live.exp), ICON.out, 'bad')}
      ${statCard('Kas seharusnya', rp(live.expected), ICON.check, 'amber', `<span class="delta flat">${live.T.length} transaksi</span>`)}
    </div>` : `
    <div class="card" style="text-align:center;padding:30px">
      <div style="font-size:34px;margin-bottom:8px">🧮</div>
      <h3>Mulai shift untuk menghitung kas</h3>
      <p style="color:var(--muted);max-width:420px;margin:0 auto 16px">Catat modal awal laci, lalu saat tutup sistem akan membandingkan uang fisik dengan kas seharusnya dan menampilkan selisihnya.</p>
      <button class="ac" data-act="openshift">Buka shift sekarang</button>
    </div>`}

  <div class="sectitle">Riwayat shift</div>
  <div class="card pad0">
    <div class="tbl">
      <table>
        <thead><tr><th>Buka</th><th>Tutup</th><th class="right">Modal</th><th class="right">Penjualan tunai</th><th class="right">Kas akhir</th><th class="right">Selisih</th><th>Catatan</th></tr></thead>
        <tbody>
          ${l.map(s => `
            <tr>
              <td class="cell-sub">${dtm(s.openAt)}</td>
              <td class="cell-sub">${s.closedAt ? dtm(s.closedAt) : '—'}</td>
              <td class="right money">${rp(s.openCash)}</td>
              <td class="right money">${rp(s.cash || 0)}</td>
              <td class="right money cell-main">${rp(s.closeCash || 0)}</td>
              <td class="right"><span class="badge ${s.diff === 0 ? 'good' : Math.abs(s.diff) < 5000 ? 'warn' : 'bad'}">${s.diff > 0 ? '+' : ''}${rp(s.diff || 0)}</span></td>
              <td class="cell-sub">${esc(s.note || '—')}</td>
            </tr>`).join('') || `<tr><td colspan="7">${emptyBox('Belum ada riwayat shift.', '📋')}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
};

/* ---------- PENGATURAN ---------- */

V.pengaturan = () => {
  const c = S.cfg;
  const size = new Blob([JSON.stringify(S)]).size;

  return head('Pengaturan', 'Toko: ' + c.name + ' · identitas usaha, biaya, struk, dan data',
    `<button class="ghost" data-act="backup">⬇ Backup toko ini</button>
     <button class="ghost" data-act="restore">⬆ Pulihkan</button>`) + `

  <div class="card shops-card" style="margin-bottom:var(--gap)">
    <div class="shops-head">
      <div>
        <h3>Toko & cabang</h3>
        <p class="hint" style="margin-top:0">Tiap toko punya menu, stok, transaksi, antrian, pelanggan, shift, dan pengaturan sendiri.
          ${currentUser ? 'Semua toko tersimpan di akun ini (cloud).' : 'Mode lokal: toko tersimpan di perangkat ini.'}</p>
      </div>
      <button class="ac" data-act="shopform">${ic(ICON.plus)} Tambah toko</button>
    </div>
    <div class="shop-list">
      ${shops.map(s => `
        <div class="shop-item ${s.id === shopId ? 'on' : ''}">
          <span class="shop-ico">🏪</span>
          <div class="shop-info">
            <b>${esc(s.name)}</b>
            <small>${esc(s.addr || 'Alamat belum diisi')}</small>
          </div>
          ${s.id === shopId
            ? '<span class="badge good">Aktif</span>'
            : `<button class="ghost sm" data-act="shopopen" data-v="${esc(s.id)}">Buka</button>
               <button class="ghost sm" data-act="shopdel" data-v="${esc(s.id)}" title="Hapus toko" aria-label="Hapus toko ${esc(s.name)}">✕</button>`}
        </div>`).join('')}
    </div>
  </div>

  <div class="grid3">
    <div class="card">
      <h3>Identitas usaha</h3>
      <label>Nama usaha</label><input id="c_name" value="${esc(c.name)}">
      <label>Alamat</label><input id="c_addr" value="${esc(c.addr)}">
      <label>No. telepon / WA</label><input id="c_phone" value="${esc(c.phone)}" placeholder="08xxxxxxxxxx">
      <label>Footer struk</label><input id="c_foot" value="${esc(c.foot)}">
      <label>Awalan nomor antrian</label><input id="c_prefix" value="${esc(c.queuePrefix)}" maxlength="3">
    </div>

    <div class="card">
      <h3>Biaya & pajak</h3>
      <div class="field-row">
        <div><label>Biaya admin (%)</label><input id="c_admin" type="number" min="0" max="100" step="0.5" value="${c.adminPct}"></div>
        <div><label>Service charge (%)</label><input id="c_service" type="number" min="0" max="100" step="0.5" value="${c.servicePct}"></div>
      </div>
      <div class="field-row">
        <div><label>PPN (%)</label><input id="c_tax" type="number" min="0" max="100" step="0.5" value="${c.taxPct}"></div>
        <div><label>Pembulatan total</label>
          <select id="c_round">
            ${[[0, 'Tanpa pembulatan'], [100, 'Ke Rp100'], [500, 'Ke Rp500'], [1000, 'Ke Rp1.000']].map(([v, t]) =>
              `<option value="${v}" ${c.rounding == v ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field-row">
        <div><label>Batas stok menipis</label><input id="c_low" type="number" min="0" value="${c.lowStock}"></div>
        <div><label>Rp per 1 poin</label><input id="c_point" type="number" min="0" step="1000" value="${c.pointRate}"></div>
      </div>
      <p class="hint">Biaya admin tetap 5% seperti versi sebelumnya kalau tidak diubah.</p>
    </div>

    <div class="card">
      <h3>Struk & tampilan</h3>
      <label>Lebar kertas printer</label>
      <select id="c_paper">
        <option ${c.paper == '58' ? 'selected' : ''}>58</option>
        <option ${c.paper == '80' ? 'selected' : ''}>80</option>
      </select>

      <label style="margin-top:15px">Tema aplikasi</label>
      <div class="paygrid" style="grid-template-columns:1fr 1fr">
        <button class="paybtn ${prefs.theme == 'light' ? 'on' : ''}" data-act="theme" data-v="light"><span>☀️</span>Terang</button>
        <button class="paybtn ${prefs.theme == 'dark' ? 'on' : ''}" data-act="theme" data-v="dark"><span>🌙</span>Gelap</button>
      </div>

      <label class="switch" style="margin-top:16px">
        <input type="checkbox" id="c_sound" ${c.sound ? 'checked' : ''}>
        <i></i><span>Suara & panggilan antrian</span>
      </label>

      <p class="hint">Ukuran data: ${(size / 1024).toFixed(1)} KB · ${S.trx.length} transaksi tersimpan.</p>
    </div>
  </div>

  <div class="bar" style="margin-top:var(--gap)">
    <button class="ac" data-act="scfg">${ic(ICON.check)} Simpan pengaturan</button>
    <button class="ghost" data-act="demodata">Isi data contoh</button>
    <span class="grow"></span>
    <button class="bad" data-act="reset">Reset data toko ini</button>
  </div>

  <div class="card" style="margin-top:var(--gap)">
    <h3>Pintasan keyboard</h3>
    <div class="tbl"><table><tbody>
      ${[['/ atau F3', 'Fokus ke pencarian menu'], ['F2', 'Buka halaman kasir'], ['F4', 'Bayar pesanan'],
         ['Enter di pencarian', 'Tambah menu pertama / scan barcode'], ['Esc', 'Tutup dialog']]
        .map(([k, d]) => `<tr><td style="width:170px"><span class="badge plain">${k}</span></td><td class="cell-sub">${d}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;
};
/* ---------- KASIR ---------- */

/* ikon kategori: pakai pemetaan umum, kalau tidak ada ambil emoji menu pertama */
const CAT_ICON = {
  'Semua': '🍽️', 'Makanan': '🍛', 'Minuman': '🥤', 'Kopi': '☕', 'Snack': '🍟',
  'Dessert': '🍰', 'Rice': '🍚', 'Juice': '🧃', 'Nasi': '🍚', 'Mie': '🍜', 'Roti': '🥐'
};

const catIcon = c => CAT_ICON[c] || (S.menu.find(m => m.cat === c) || {}).emoji || '🍴';

V.kasir = () => {
  const term = ui.q.toLowerCase();
  const l = S.menu.filter(m =>
    (ui.cat == 'Semua' || m.cat == ui.cat) &&
    (m.name.toLowerCase().includes(term) ||
     (m.desc || '').toLowerCase().includes(term) ||
     (m.sku || '').toLowerCase().includes(term)));

  const t = calcTotals(cart, ui.disc, ui.discType);
  const kb = (+ui.paid || 0) - t.total;
  const qtyTotal = cart.reduce((a, c) => a + c.qty, 0);
  const alerts = lowStockList().length + todayT().filter(x => x.status == 'Menunggu').length;

  const cashShortcuts = [t.total, Math.ceil(t.total / 5000) * 5000, Math.ceil(t.total / 10000) * 10000, 50000, 100000]
    .filter((v, i, arr) => v >= t.total && arr.indexOf(v) === i).slice(0, 4);

  const catList = ['Semua', ...cats()];

  /* ---- kartu menu ---- */
  const menuCard = m => {
    const groups = optionGroups(m);
    const st = stockOf(m);
    const inCart = cart.filter(c => c.id == m.id).reduce((a, c) => a + c.qty, 0);
    const { add } = resolveOptions(m);

    return `
    <div class="mcard ${m.ok ? '' : 'off'}">
      ${!m.ok ? '<span class="tag out">Habis</span>'
        : st !== null && st <= (m.minStock || S.cfg.lowStock) ? `<span class="tag low">Sisa ${st}</span>` : ''}
      ${inCart ? `<span class="qty-dot">${inCart}</span>` : ''}

      <div class="mcard-top" ${m.ok ? `data-act="add" data-id="${m.id}" role="button" tabindex="0"` : ''}>
        <div class="mcard-img" ${thumb(m)}>${m.img ? '' : (m.emoji || '🍽️')}</div>
        <div class="mcard-info">
          <b>${esc(m.name)}</b>
          <p>${esc(m.desc || m.cat)}</p>
          <div class="mcard-price">${rp(m.price + add)}${add ? ` <sup>+${rp(add)}</sup>` : ''}</div>
        </div>
      </div>

      ${groups.length ? `
        <div class="opts">
          ${groups.map(g => {
            const sel = pickedIdx(m.id, g);
            return `
            <div class="optgrp ${g.choices.length > 3 ? 'full' : ''}">
              <span class="optlab">${g.name}</span>
              <div class="optchips">
                ${g.choices.map((c, i) => `
                  <button class="opt ${g.style === 'emo' ? 'emo' : g.style === 'wide' ? 'wide' : 'size'} ${i === sel ? 'on' : ''}"
                    data-act="setopt" data-id="${m.id}" data-v="${g.key}:${i}"
                    title="${esc(g.name + ': ' + c.label)}">
                    ${c.icon || esc(c.label)}${g.prices[i] ? `<small>+${Math.round(g.prices[i] / 1000)}k</small>` : ''}
                  </button>`).join('')}
              </div>
            </div>`;
          }).join('')}
        </div>` : ''}

      <button class="ac block" data-act="add" data-id="${m.id}" ${m.ok ? '' : 'disabled'}>
        ${m.ok ? 'Tambah ke Bill' : 'Stok habis'}
      </button>
    </div>`;
  };

  /* ---- baris bill ---- */
  const billRow = c => {
    const m = S.menu.find(x => x.id == c.id) || {};
    return `
    <div class="bill">
      <div class="bill-img" ${thumb(m)}>${m.img ? '' : (m.emoji || '🍽️')}</div>
      <div class="bill-info">
        <b>${esc(c.name)}</b>
        <div class="bill-meta">× ${c.qty}${c.optLabel ? ' · ' + esc(c.optLabel) : ''}</div>
        <button class="notes-chip ${c.note ? 'has' : ''}" data-act="noteitem" data-id="${esc(c.key)}">
          ${c.note ? '📝 ' + esc(c.note.slice(0, 18)) : 'Catatan ✎'}
        </button>
      </div>
      <div class="bill-right">
        <span class="bill-price money">${rp(c.price * c.qty)}</span>
        <div class="q">
          <button data-act="dec" data-id="${esc(c.key)}" aria-label="Kurangi">−</button>
          <span>${c.qty}</span>
          <button data-act="inc" data-id="${esc(c.key)}" aria-label="Tambah">+</button>
        </div>
      </div>
    </div>`;
  };

  return `
  <div class="pos">
    <div>
      <div class="poshead">
        <div style="display:flex;align-items:center;gap:11px;min-width:0">
          <button class="ghost icon burger" data-act="opennav" aria-label="Menu">${ic(ICON.more)}</button>
          <div style="min-width:0">
            <h1>Pilih Kategori</h1>
            <div class="sub">${S.menu.filter(m => m.ok).length} menu siap dijual</div>
          </div>
        </div>
        <div class="search">
          ${ic(ICON.search)}
          <input id="q" placeholder="Cari menu atau scan barcode…" value="${esc(ui.q)}" autocomplete="off">
        </div>
      </div>

      <div class="catrow">
        ${catList.map(c => `
          <button class="catcard ${c == ui.cat ? 'on' : ''}" data-act="setcat" data-v="${esc(c)}">
            <span class="emo">${catIcon(c)}</span>
            <span>${esc(c)}</span>
          </button>`).join('')}
      </div>

      <div class="card-head" style="margin:24px 0 14px">
        <h2>${ui.cat == 'Semua' ? 'Semua Menu' : esc(ui.cat)}</h2>
        <span class="muted" style="font-size:12.5px;font-weight:600">${l.length} menu ditemukan</span>
      </div>

      <div class="mgrid">
        ${l.map(menuCard).join('') || emptyBox('Menu tidak ditemukan. Coba kata kunci atau kategori lain.', '🔍')}
      </div>
    </div>

    <aside class="card cart" id="cart">
      <div class="cart-user">
        <span class="av">${esc(initials(currentUser?.email || S.cfg.name))}</span>
        <div class="who">
          <div class="role">Kasir bertugas 👋</div>
          <div class="nm">${esc((currentUser?.email || 'Mode lokal').split('@')[0])}</div>
        </div>
        <a href="#antrian" class="bell">
          <button class="ghost icon" aria-label="Notifikasi">
            ${ic(ICON.bell)}${alerts ? '<span class="dot"></span>' : ''}
          </button>
        </a>
      </div>

      <div class="cart-head">
        <h3>Bill <span class="badge plain">${qtyTotal} item</span></h3>
        <div style="display:flex;gap:6px">
          ${cart.length ? '<button class="ghost sm" data-act="clear">Kosongkan</button>' : ''}
          <button class="ghost sm cart-close" data-act="closenav" aria-label="Tutup">✕</button>
        </div>
      </div>

      <div class="cart-body">
        ${cart.map(billRow).join('') || emptyBox('Belum ada pesanan. Pilih menu di sebelah kiri.', '🧾')}

        <label>Tipe pesanan</label>
        <div class="paygrid" style="grid-template-columns:repeat(3,1fr)">
          ${S.cfg.orderTypes.map(x => `
            <button class="paybtn ${x == ui.orderType ? 'on' : ''}" data-act="setorder" data-v="${esc(x)}">
              <span>${x == 'Dine-in' ? '🍽️' : x == 'Take away' ? '🥡' : '🛵'}</span>${esc(x)}
            </button>`).join('')}
        </div>

        <details class="detbox" ${ui.detOpen ? 'open' : ''} id="detbox">
          <summary>
            Detail pesanan
            <span class="tagline">${[ui.table && 'Meja ' + esc(ui.table), ui.cust && esc(ui.cust), ui.disc && 'diskon'].filter(Boolean).join(' · ') || 'meja, pelanggan, diskon'}</span>
          </summary>

          ${ui.orderType == 'Dine-in' ? `<label>Nomor meja</label><input id="table" value="${esc(ui.table)}" placeholder="mis. 04">` : ''}

          <label>Pelanggan</label>
          <div style="display:flex;gap:7px">
            <input id="cust" value="${esc(ui.cust)}" placeholder="Nama (opsional)">
            <button class="ghost icon" data-act="pickcust" aria-label="Pilih pelanggan">${ic(ICON.people)}</button>
          </div>

          <label>Diskon</label>
          <div style="display:flex;gap:7px">
            <input id="disc" type="number" min="0" value="${ui.disc || ''}" placeholder="0">
            <select id="discType" style="width:104px">
              <option value="nominal" ${ui.discType == 'nominal' ? 'selected' : ''}>Rp</option>
              <option value="percent" ${ui.discType == 'percent' ? 'selected' : ''}>%</option>
            </select>
          </div>

          <label>Catatan pesanan</label>
          <input id="note" value="${esc(ui.note)}" placeholder="Catatan untuk seluruh pesanan">
        </details>
      </div>

      <div class="cart-foot">
        <div class="tot"><span>Subtotal</span><span class="money">${rp(t.subtotal)}</span></div>
        ${t.discount ? `<div class="tot"><span>Diskon</span><span class="money" style="color:var(--good)">−${rp(t.discount)}</span></div>` : ''}
        ${t.adminFee ? `<div class="tot"><span>Biaya admin (${S.cfg.adminPct}%)</span><span class="money">${rp(t.adminFee)}</span></div>` : ''}
        ${t.serviceFee ? `<div class="tot"><span>Service (${S.cfg.servicePct}%)</span><span class="money">${rp(t.serviceFee)}</span></div>` : ''}
        ${t.taxFee ? `<div class="tot"><span>PPN (${S.cfg.taxPct}%)</span><span class="money">${rp(t.taxFee)}</span></div>` : ''}
        <div class="tot lg"><span>Total</span><span class="money">${rp(t.total)}</span></div>

        <label>Metode pembayaran</label>
        <div class="paygrid">
          ${S.cfg.methods.map(x => `
            <button class="paybtn ${x == ui.method ? 'on' : ''}" data-act="setmethod" data-v="${esc(x)}">
              <span>${x == 'Tunai' ? '💵' : x == 'QRIS' ? '📱' : x == 'Debit' ? '💳' : '🏦'}</span>${esc(x)}
            </button>`).join('')}
        </div>

        ${ui.method == 'Tunai' ? `
          <label>Nominal bayar</label>
          <input id="paid" type="number" min="0" inputmode="numeric" value="${ui.paid}" placeholder="0">
          <div class="quickcash">
            ${cashShortcuts.map(v => `<button data-act="quickcash" data-v="${v}">${rp(v)}</button>`).join('')}
          </div>
          <div class="change-box ${ui.paid === '' ? 'idle' : kb < 0 ? 'short' : ''}" id="kbbox">
            <span>${ui.paid !== '' && kb < 0 ? 'Kurang' : 'Kembalian'}</span>
            <span class="money" id="kb">${ui.paid === '' ? '—' : rp(Math.abs(kb))}</span>
          </div>` : ''}

        <div style="display:flex;gap:8px;margin-top:12px">
          <button class="ghost" data-act="hold" title="Tahan pesanan">🗂${S.held.length ? ' ' + S.held.length : ''}</button>
          <button class="ac block" style="padding:13px" data-act="pay">
            ${ic(ICON.check)} Bayar ${rp(t.total)}
          </button>
        </div>
        ${S.held.length ? `<button class="ghost block sm" style="margin-top:8px" data-act="heldlist">Lihat ${S.held.length} pesanan ditahan</button>` : ''}
      </div>
    </aside>
  </div>

  <div class="cbar" data-act="opencart">
    <span><b>${qtyTotal} item</b> · <span class="money">${rp(t.total)}</span></span>
    <button class="sm">Lihat bill ↑</button>
  </div>`;
};
/* ============ 6. AKSI ============ */

const closeDlg = () => { $('#dlg').close(); $('#dlg2').close(); };

function openDlg(html, wide = false) {
  const d = $('#dlg');
  d.className = wide ? 'wide' : '';
  d.innerHTML = html;
  d.showModal();
}

const dlgHead = (title, sub = '') => `
  <div class="dlg-head">
    <div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    <button class="ghost sm" data-act="close" aria-label="Tutup">✕</button>
  </div>`;

/* aksi yang tidak otomatis menyimpan / menggambar ulang */
const ASK_ACTS = ['trxdel'];
const SHOP_ACTS = ['shopform', 'shopadd', 'shopopen', 'shopdel', 'shoppick', 'shopmanage'];
const NO_SAVE = new Set(['mform', 'close', 'print', 'csv', 'snd', 'detail', 'expform', 'custform',
  'openshift', 'closeshift', 'stockin', 'heldlist', 'voidask', 'printrep', 'backup', 'restore',
  'pickcust', 'opencart', 'setopt', 'noteitem', 'notepick', ...SHOP_ACTS, ...ASK_ACTS]);
const NO_DRAW = new Set(['mform', 'close', 'detail', 'expform', 'custform', 'openshift',
  'closeshift', 'stockin', 'heldlist', 'voidask', 'printrep', 'backup', 'restore', 'pickcust',
  'csv', 'snd', 'noteitem', 'notepick', ...SHOP_ACTS, ...ASK_ACTS]);

const A = {

  /* ---- navigasi ---- */
  opennav() { document.body.classList.add('navopen'); },
  closenav() { document.body.classList.remove('navopen', 'cartopen'); },
  opencart() { document.body.classList.add('cartopen'); },
  close() { closeDlg(); },

  /* ---- filter ---- */
  setcat(_, v) { ui.cat = v; },
  setst(_, v) { ui.st = v; },
  setorder(_, v) { ui.orderType = v; },
  setmethod(_, v) { ui.method = v; if (v !== 'Tunai') ui.paid = ''; },
  setperiod(_, v) { ui.period = v; ui.repFrom = ''; ui.repTo = ''; },
  quickcash(_, v) { ui.paid = v; },

  /* ---- keranjang ---- */
  /* pilih opsi menu (suhu/ukuran/gula/es/pedas) — format data-v "grup:index" */
  setopt(id, v) {
    const [key, i] = String(v).split(':');
    ui.opt[id] = { ...(ui.opt[id] || {}), [key]: +i };
  },

  add(id) {
    const m = S.menu.find(x => x.id == id);
    if (!m) return;
    if (!m.ok) return toast('Menu sedang habis', 'err');

    const { chosen, add, label } = resolveOptions(m);
    const key = lineKey(m.id, chosen);

    const inCart = cart.filter(x => x.id == m.id).reduce((a, x) => a + x.qty, 0);
    const st = stockOf(m);
    if (st !== null && inCart + 1 > st) return toast(`Stok ${m.name} tinggal ${st}`, 'err');

    const c = cart.find(x => x.key === key);
    if (c) c.qty++;
    else cart.push({
      key, id: m.id, name: m.name,
      basePrice: m.price, price: m.price + add,
      cost: +m.cost || 0, qty: 1,
      opts: chosen, optLabel: label, note: ''
    });

    toast(m.name + (label ? ' · ' + label : '') + ' ditambahkan', 'ok');
  },

  inc(key) {
    const c = cart.find(x => x.key === key);
    if (!c) return;
    const m = S.menu.find(x => x.id == c.id);
    const st = m ? stockOf(m) : null;
    const inCart = cart.filter(x => x.id == c.id).reduce((a, x) => a + x.qty, 0);
    if (st !== null && inCart + 1 > st) return toast(`Stok tinggal ${st}`, 'err');
    c.qty++;
  },

  dec(key) {
    const c = cart.find(x => x.key === key);
    if (!c) return;
    if (--c.qty < 1) cart = cart.filter(x => x !== c);
  },

  del(key) { cart = cart.filter(x => x.key !== key); },

  /* catatan per item bill */
  noteitem(key) {
    const c = cart.find(x => x.key === key);
    if (!c) return;
    openDlg(dlgHead('Catatan item', c.name + (c.optLabel ? ' · ' + c.optLabel : '')) + `
      <label>Catatan untuk dapur / barista</label>
      <input id="item_note" value="${esc(c.note || '')}" placeholder="mis. tanpa sedotan, pisah es">
      <div class="quickcash" style="margin-top:9px">
        ${['Tanpa sedotan', 'Pisah es', 'Kurang manis', 'Tanpa sayur', 'Bungkus terpisah']
          .map(x => `<button data-act="notepick" data-v="${esc(x)}">${x}</button>`).join('')}
      </div>
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="ac" data-act="notesave" data-id="${esc(key)}">Simpan catatan</button>
      </div>`);
  },

  notepick(_, v) {
    const el = $('#item_note');
    if (el) el.value = el.value ? el.value + ', ' + v : v;
  },

  notesave(key) {
    const c = cart.find(x => x.key === key);
    if (c) c.note = $('#item_note').value.trim();
    closeDlg();
    draw();
  },

  clear() {
    if (!cart.length) return;
    cart = [];
    ui.disc = 0; ui.paid = ''; ui.note = ''; ui.cust = ''; ui.custId = '';
    toast('Bill dikosongkan');
  },

  /* ---- tahan pesanan (open bill) ---- */
  hold() {
    if (!cart.length) return toast('Keranjang kosong', 'err');
    S.held.push({
      id: uid(), at: new Date().toISOString(),
      label: ui.cust || ui.table || 'Pesanan ' + (S.held.length + 1),
      items: cart.map(c => ({ ...c })),
      cust: ui.cust, custId: ui.custId, note: ui.note,
      orderType: ui.orderType, table: ui.table, disc: ui.disc, discType: ui.discType
    });
    cart = [];
    ui.note = ''; ui.cust = ''; ui.custId = ''; ui.table = ''; ui.disc = 0; ui.paid = '';
    toast('Pesanan ditahan', 'ok');
  },

  heldlist() {
    openDlg(dlgHead('Pesanan ditahan', `${S.held.length} pesanan menunggu dilanjutkan`) + `
      <div class="dlg-scroll">
        ${S.held.map(h => {
          const t = calcTotals(h.items, h.disc, h.discType);
          return `
          <div class="ci">
            <div class="info">
              <b>${esc(h.label)}</b>
              <small>${dtm(h.at)} · ${h.items.length} menu · ${rp(t.total)}</small>
            </div>
            <button class="ac sm" data-act="holdresume" data-id="${h.id}">Lanjutkan</button>
            <button class="bad sm" data-act="holddel" data-id="${h.id}">✕</button>
          </div>`;
        }).join('') || emptyBox('Tidak ada pesanan ditahan.', '🗂')}
      </div>`);
  },

  holdresume(id) {
    const h = S.held.find(x => x.id == id);
    if (!h) return;
    if (cart.length) A.hold();
    cart = h.items.map(i => ({ ...i }));
    ui.cust = h.cust || ''; ui.custId = h.custId || ''; ui.note = h.note || '';
    ui.orderType = h.orderType || 'Dine-in'; ui.table = h.table || '';
    ui.disc = h.disc || 0; ui.discType = h.discType || 'nominal';
    S.held = S.held.filter(x => x.id != id);
    closeDlg();
    toast('Pesanan dilanjutkan', 'ok');
  },

  holddel(id) {
    S.held = S.held.filter(x => x.id != id);
    closeDlg();
    toast('Pesanan ditahan dihapus');
  },

  /* ---- pembayaran ---- */
  pay(_, confirmed) {
    if (!cart.length) return toast('Keranjang kosong', 'err');

    const t = calcTotals(cart, ui.disc, ui.discType);

    if (ui.method == 'Tunai' && (+ui.paid || 0) < t.total) {
      return toast('Nominal bayar kurang ' + rp(t.total - (+ui.paid || 0)), 'err');
    }

    /* konfirmasi pembayaran non-tunai */
    if (ui.method != 'Tunai' && !confirmed) {
      openDlg(dlgHead('Pembayaran ' + ui.method, 'Total ' + rp(t.total)) + `
        ${ui.method == 'QRIS'
          ? `<img src="qris.jpeg" alt="Kode QRIS" style="display:block;max-width:100%;max-height:50vh;margin:10px auto;border-radius:12px;border:1px solid var(--line)">`
          : `<div class="empty" style="font-size:44px;padding:28px">${ui.method == 'Debit' ? '💳' : '🏦'}</div>`}
        <div class="tot"><span>Subtotal</span><span class="money">${rp(t.subtotal)}</span></div>
        ${t.discount ? `<div class="tot"><span>Diskon</span><span class="money">−${rp(t.discount)}</span></div>` : ''}
        ${t.adminFee ? `<div class="tot"><span>Biaya admin</span><span class="money">${rp(t.adminFee)}</span></div>` : ''}
        ${t.serviceFee ? `<div class="tot"><span>Service</span><span class="money">${rp(t.serviceFee)}</span></div>` : ''}
        ${t.taxFee ? `<div class="tot"><span>PPN</span><span class="money">${rp(t.taxFee)}</span></div>` : ''}
        <div class="tot lg"><span>Total</span><span class="money">${rp(t.total)}</span></div>
        <div class="dlg-acts">
          <button class="ghost" data-act="close">Batal</button>
          <button class="ac" data-act="payok">Pembayaran diterima</button>
        </div>`);
      return;
    }

    /* nomor antrian harian */
    if (S.seq.d != today()) S.seq = { d: today(), n: 0 };
    S.seq.n++;
    const q = (S.cfg.queuePrefix || 'A') + String(S.seq.n).padStart(3, '0');

    const paid = ui.method == 'Tunai' ? +ui.paid : t.total;

    const trx = {
      id: 'TRX-' + today().replace(/-/g, '') + '-' + String(Date.now()).slice(-5),
      q,
      t: new Date().toISOString(),
      items: cart.map(c => ({ ...c })),
      note: ui.note,
      cust: ui.cust,
      custId: ui.custId,
      orderType: ui.orderType,
      table: ui.table,
      subtotal: t.subtotal,
      discount: t.discount,
      discType: ui.discType,
      adminFee: t.adminFee,
      serviceFee: t.serviceFee,
      taxFee: t.taxFee,
      cost: t.cost,
      total: t.total,
      paid,
      change: paid - t.total,
      method: ui.method,
      status: 'Menunggu',
      cashier: currentUser?.email || 'lokal',
      voidReason: ''
    };

    S.trx.push(trx);
    applyStock(trx.items, -1);

    /* poin pelanggan */
    if (ui.custId) {
      const cu = S.customers.find(c => c.id == ui.custId);
      if (cu) {
        cu.visits = (cu.visits || 0) + 1;
        cu.spent = (cu.spent || 0) + t.total;
        cu.points = (cu.points || 0) + Math.floor(t.total / (S.cfg.pointRate || 10000));
        cu.lastAt = trx.t;
      }
    }

    save();

    cart = [];
    ui = { ...ui, note: '', cust: '', custId: '', table: '', paid: '', disc: 0 };

    closeDlg();
    toast('Transaksi tersimpan · antrian ' + q, 'ok');
    A.print(trx.id);
  },

  payok() { closeDlg(); A.pay(0, true); },

  /* ---- status antrian ---- */
  st(id, v) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    t.status = v;
    if (v == 'Diproses' || v == 'Selesai') {
      S.called = { q: t.q, ts: Date.now() };
      lastCall = S.called.ts;
      beep();
      speak('Nomor antrian ' + t.q.split('').join(' '));
    }
    save();
  },

  recall(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    S.called = { q: t.q, ts: Date.now() };
    lastCall = S.called.ts;
    beep();
    speak('Nomor antrian ' + t.q.split('').join(' '));
    toast('Memanggil ' + t.q);
  },

  /* ---- pembatalan dengan alasan ---- */
  voidask(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    openDlg(dlgHead('Batalkan ' + t.q, rp(t.total) + ' · ' + t.method) + `
      <label>Alasan pembatalan</label>
      <select id="void_reason">
        ${['Pelanggan batal', 'Salah input', 'Stok habis', 'Pembayaran gagal', 'Lainnya'].map(r => `<option>${r}</option>`).join('')}
      </select>
      <label>Catatan tambahan</label>
      <input id="void_note" placeholder="opsional">
      <p class="hint">Stok menu akan dikembalikan otomatis.</p>
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Kembali</button>
        <button class="bad" data-act="voiddo" data-id="${id}">Batalkan transaksi</button>
      </div>`);
  },

  voiddo(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    t.status = 'Dibatalkan';
    t.voidReason = [$('#void_reason')?.value, $('#void_note')?.value].filter(Boolean).join(' — ');
    t.voidAt = new Date().toISOString();
    applyStock(t.items, 1);
    save();
    closeDlg();
    toast('Transaksi dibatalkan', 'ok');
  },

  /* hapus permanen dari riwayat (beda dengan batal: transaksinya benar-benar hilang) */
  trxdel(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    const batal = t.status === 'Dibatalkan';
    openDlg(dlgHead('Hapus transaksi ' + t.q, t.id + ' · ' + rp(t.total) + ' · ' + t.method) + `
      <p>Transaksi ini akan dihapus permanen dari riwayat, laporan, dan antrian. Tindakan ini tidak bisa dibatalkan.</p>
      ${batal
        ? '<p class="hint">Stok sudah dikembalikan saat transaksi dibatalkan.</p>'
        : `<label class="switch" style="margin-top:14px">
             <input type="checkbox" id="del_stock" checked>
             <i></i><span>Kembalikan stok menu</span>
           </label>`}
      ${t.custId ? '<p class="hint">Total belanja, kunjungan, dan poin pelanggan ikut dikurangi.</p>' : ''}
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Kembali</button>
        <button class="bad" data-act="trxdeldo" data-id="${t.id}">Hapus permanen</button>
      </div>`);
  },

  trxdeldo(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return closeDlg();

    if (t.status !== 'Dibatalkan' && $('#del_stock')?.checked) applyStock(t.items, 1);

    const cu = t.custId && S.customers.find(c => c.id == t.custId);
    if (cu) {
      cu.visits = Math.max(0, (cu.visits || 0) - 1);
      cu.spent = Math.max(0, (cu.spent || 0) - t.total);
      cu.points = Math.max(0, (cu.points || 0) - Math.floor(t.total / (S.cfg.pointRate || 10000)));
    }

    S.trx = S.trx.filter(x => x.id != id);
    closeDlg();
    toast('Transaksi dihapus', 'ok');
  },

  /* ---- menu ---- */
  tgl(id) {
    const m = S.menu.find(x => x.id == id);
    m.ok = !m.ok;
  },

  mdel(id) {
    const m = S.menu.find(x => x.id == id);
    if (confirm(`Hapus menu "${m?.name}"? Riwayat transaksi tidak terpengaruh.`)) {
      S.menu = S.menu.filter(x => x.id != id);
      save();
      toast('Menu dihapus');
    }
  },

  mform(id) {
    const m = S.menu.find(x => x.id == id) || {
      name: '', cat: 'Makanan', price: '', cost: '', desc: '', sku: '',
      ok: true, img: '', emoji: '🍽️', stock: '', trackStock: false, minStock: S.cfg.lowStock
    };

    openDlg(dlgHead(id ? 'Edit menu' : 'Menu baru', id ? m.name : 'Lengkapi detail menu') + `
      <div class="dlg-scroll">
        <label>Nama menu</label>
        <input id="f_name" value="${esc(m.name)}" placeholder="mis. Nasi Goreng Spesial">

        <div class="field-row">
          <div><label>Kategori</label><input id="f_cat" list="cl" value="${esc(m.cat)}"></div>
          <div><label>Emoji / ikon</label><input id="f_emoji" value="${esc(m.emoji || '🍽️')}" maxlength="4"></div>
        </div>
        <datalist id="cl">${cats().map(c => `<option>${esc(c)}</option>`).join('')}</datalist>

        <div class="field-row">
          <div><label>Harga jual</label><input id="f_price" type="number" min="0" value="${m.price}"></div>
          <div><label>Harga modal (HPP)</label><input id="f_cost" type="number" min="0" value="${m.cost || ''}"></div>
        </div>

        <label>SKU / barcode</label>
        <input id="f_sku" value="${esc(m.sku || '')}" placeholder="opsional — untuk scan barcode">

        <label>Deskripsi</label>
        <textarea id="f_desc" placeholder="Bahan atau catatan singkat">${esc(m.desc)}</textarea>

        <label class="switch">
          <input type="checkbox" id="f_track" ${m.trackStock ? 'checked' : ''}>
          <i></i><span>Lacak stok menu ini</span>
        </label>

        <label>Opsi saat pemesanan</label>
        <div style="display:grid;gap:2px">
          ${[['suhu', 'Suhu (panas / dingin)'], ['ukuran', 'Ukuran (S / M / L)'],
             ['gula', 'Tingkat gula'], ['es', 'Tingkat es'], ['pedas', 'Level pedas']].map(([k, lab]) => `
            <label class="switch" style="margin:5px 0">
              <input type="checkbox" data-opt="${k}" ${(m.opts || {})[k] ? 'checked' : ''}>
              <i></i><span>${lab}</span>
            </label>`).join('')}
        </div>

        <div class="field-row">
          <div><label>Tambahan harga ukuran M</label><input id="f_szM" type="number" min="0" value="${((m.opts || {}).ukuranHarga || [0, 3000, 6000])[1]}"></div>
          <div><label>Tambahan harga ukuran L</label><input id="f_szL" type="number" min="0" value="${((m.opts || {}).ukuranHarga || [0, 3000, 6000])[2]}"></div>
        </div>
        <p class="hint">Opsi tampil sebagai pilihan di kartu menu halaman kasir.</p>

        <div class="field-row">
          <div><label>Stok saat ini</label><input id="f_stock" type="number" min="0" value="${m.stock ?? ''}"></div>
          <div><label>Batas stok menipis</label><input id="f_min" type="number" min="0" value="${m.minStock ?? S.cfg.lowStock}"></div>
        </div>

        <label>Foto menu</label>
        <input id="f_img" type="file" accept="image/*">

        <label>Ketersediaan</label>
        <select id="f_ok">
          <option value="1" ${m.ok ? 'selected' : ''}>Tersedia</option>
          <option value="0" ${m.ok ? '' : 'selected'}>Habis</option>
        </select>
      </div>

      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="ac" data-act="msave" data-id="${id || ''}">Simpan menu</button>
      </div>`);
  },

  async msave(id) {
    const name = $('#f_name').value.trim();
    const price = +$('#f_price').value;

    if (!name) return toast('Nama menu wajib diisi', 'err');
    if ($('#f_price').value === '' || price < 0) return toast('Harga jual tidak valid', 'err');

    let m = S.menu.find(x => x.id == id);
    if (!m) { m = { id: Date.now(), img: '' }; S.menu.push(m); }

    const track = $('#f_track').checked;

    const opts = {};
    $$('[data-opt]').forEach(el => { if (el.checked) opts[el.dataset.opt] = true; });
    if (opts.ukuran) opts.ukuranHarga = [0, +$('#f_szM').value || 0, +$('#f_szL').value || 0];

    Object.assign(m, {
      opts,
      name, price,
      cost: +$('#f_cost').value || 0,
      cat: $('#f_cat').value.trim() || 'Lainnya',
      emoji: $('#f_emoji').value.trim() || '🍽️',
      sku: $('#f_sku').value.trim(),
      desc: $('#f_desc').value,
      trackStock: track,
      stock: track ? (+$('#f_stock').value || 0) : null,
      minStock: +$('#f_min').value || S.cfg.lowStock,
      ok: $('#f_ok').value == '1'
    });

    const f = $('#f_img').files[0];
    if (f) m.img = await resize(f);

    save();
    closeDlg();
    draw();
    toast('Menu tersimpan', 'ok');
  },

  /* ---- stok masuk ---- */
  stockin() {
    const tracked = S.menu.filter(m => m.trackStock);
    openDlg(dlgHead('Stok masuk', 'Tambah jumlah stok setelah belanja bahan') + `
      <div class="dlg-scroll">
        ${tracked.map(m => `
          <div class="ci">
            <div class="info"><b>${esc(m.name)}</b><small>stok sekarang ${m.stock}</small></div>
            <input type="number" min="0" placeholder="+0" data-stockin="${m.id}" style="width:92px">
          </div>`).join('') || emptyBox('Belum ada menu yang dilacak stoknya. Aktifkan "Lacak stok" saat mengedit menu.', '📦')}
      </div>
      ${tracked.length ? `
      <label>Catat sebagai pengeluaran (opsional)</label>
      <input id="stock_cost" type="number" min="0" placeholder="Total belanja, mis. 350000">` : ''}
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        ${tracked.length ? '<button class="ac" data-act="stocksave">Simpan stok</button>' : ''}
      </div>`);
  },

  stocksave() {
    let n = 0;
    $$('[data-stockin]').forEach(inp => {
      const v = +inp.value || 0;
      if (!v) return;
      const m = S.menu.find(x => x.id == inp.dataset.stockin);
      if (!m) return;
      m.stock = (+m.stock || 0) + v;
      if (m.stock > 0) m.ok = true;
      n++;
    });

    const cost = +$('#stock_cost')?.value || 0;
    if (cost) {
      S.expenses.push({ id: uid(), t: new Date().toISOString(), cat: 'Bahan baku', note: 'Stok masuk', amount: cost, fromCash: true });
    }

    save();
    closeDlg();
    draw();
    toast(n ? `Stok ${n} menu diperbarui` : 'Tidak ada perubahan', n ? 'ok' : '');
  },

  /* ---- pengeluaran ---- */
  expform() {
    openDlg(dlgHead('Catat pengeluaran', 'Belanja bahan, gaji, listrik, sewa, dll.') + `
      <label>Kategori</label>
      <select id="e_cat">
        ${['Bahan baku', 'Gaji', 'Listrik & air', 'Sewa', 'Peralatan', 'Transport', 'Promosi', 'Lainnya'].map(c => `<option>${c}</option>`).join('')}
      </select>
      <label>Jumlah</label>
      <input id="e_amount" type="number" min="0" placeholder="0" inputmode="numeric">
      <label>Keterangan</label>
      <input id="e_note" placeholder="opsional">
      <label class="switch"><input type="checkbox" id="e_cash" checked><i></i><span>Diambil dari kas laci</span></label>
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="ac" data-act="expsave">Simpan</button>
      </div>`);
  },

  expsave() {
    const amount = +$('#e_amount').value || 0;
    if (amount <= 0) return toast('Jumlah pengeluaran belum diisi', 'err');
    S.expenses.push({
      id: uid(), t: new Date().toISOString(),
      cat: $('#e_cat').value, note: $('#e_note').value.trim(),
      amount, fromCash: $('#e_cash').checked
    });
    save();
    closeDlg();
    draw();
    toast('Pengeluaran dicatat', 'ok');
  },

  expdel(id) {
    if (!confirm('Hapus catatan pengeluaran ini?')) return;
    S.expenses = S.expenses.filter(e => e.id != id);
    save();
    toast('Catatan dihapus');
  },

  /* ---- pelanggan ---- */
  custform(id) {
    const c = S.customers.find(x => x.id == id) || { name: '', phone: '', points: 0, note: '' };
    openDlg(dlgHead(id ? 'Edit pelanggan' : 'Pelanggan baru') + `
      <label>Nama</label><input id="p_name" value="${esc(c.name)}">
      <label>No. HP / WA</label><input id="p_phone" value="${esc(c.phone || '')}" placeholder="08xxxxxxxxxx">
      <label>Poin</label><input id="p_points" type="number" min="0" value="${c.points || 0}">
      <label>Catatan</label><input id="p_note" value="${esc(c.note || '')}" placeholder="mis. alergi kacang">
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="ac" data-act="custsave" data-id="${id || ''}">Simpan</button>
      </div>`);
  },

  custsave(id) {
    const name = $('#p_name').value.trim();
    if (!name) return toast('Nama pelanggan wajib diisi', 'err');

    let c = S.customers.find(x => x.id == id);
    if (!c) { c = { id: uid(), visits: 0, spent: 0 }; S.customers.push(c); }

    Object.assign(c, {
      name,
      phone: $('#p_phone').value.trim(),
      points: +$('#p_points').value || 0,
      note: $('#p_note').value.trim()
    });

    save();
    closeDlg();
    draw();
    toast('Pelanggan tersimpan', 'ok');
  },

  custdel(id) {
    if (!confirm('Hapus pelanggan ini?')) return;
    S.customers = S.customers.filter(c => c.id != id);
    save();
    toast('Pelanggan dihapus');
  },

  pickcust() {
    openDlg(dlgHead('Pilih pelanggan', `${S.customers.length} terdaftar`) + `
      <div class="dlg-scroll">
        <div class="ci">
          <div class="info"><b>Tanpa pelanggan</b><small>transaksi umum</small></div>
          <button class="ghost sm" data-act="setcust" data-id="">Pilih</button>
        </div>
        ${S.customers.map(c => `
          <div class="ci">
            <div class="info"><b>${esc(c.name)}</b><small>${esc(c.phone || '—')} · ${num(c.points || 0)} poin</small></div>
            <button class="ac sm" data-act="setcust" data-id="${c.id}">Pilih</button>
          </div>`).join('')}
      </div>
      <div class="dlg-acts"><button class="ghost" data-act="custform">+ Pelanggan baru</button></div>`);
  },

  setcust(id) {
    const c = S.customers.find(x => x.id == id);
    ui.custId = c ? c.id : '';
    ui.cust = c ? c.name : '';
    closeDlg();
    toast(c ? 'Pelanggan: ' + c.name : 'Pelanggan dikosongkan');
  },

  /* ---- shift ---- */
  openshift() {
    openDlg(dlgHead('Buka shift', 'Hitung uang di laci sebelum mulai') + `
      <label>Modal awal laci</label>
      <input id="s_cash" type="number" min="0" placeholder="0" inputmode="numeric">
      <label>Catatan</label>
      <input id="s_note" placeholder="mis. shift pagi — Rina">
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="ac" data-act="openshiftsave">Buka shift</button>
      </div>`);
  },

  openshiftsave() {
    S.shift = {
      id: uid(),
      openAt: new Date().toISOString(),
      openCash: +$('#s_cash').value || 0,
      note: $('#s_note').value.trim(),
      by: currentUser?.email || 'lokal'
    };
    save();
    closeDlg();
    draw();
    toast('Shift dibuka', 'ok');
  },

  closeshift() {
    const sh = S.shift;
    if (!sh) return;
    const T = validT(S.trx.filter(t => new Date(t.t) >= new Date(sh.openAt)));
    const cash = T.filter(t => t.method == 'Tunai').reduce((a, t) => a + t.total, 0);
    const exp = S.expenses.filter(e => new Date(e.t) >= new Date(sh.openAt) && e.fromCash).reduce((a, e) => a + e.amount, 0);
    const expected = (+sh.openCash || 0) + cash - exp;

    openDlg(dlgHead('Tutup shift', `Dibuka ${dtm(sh.openAt)}`) + `
      <div class="tot"><span>Modal awal</span><span class="money">${rp(sh.openCash)}</span></div>
      <div class="tot"><span>Penjualan tunai</span><span class="money">${rp(cash)}</span></div>
      <div class="tot"><span>Kas keluar</span><span class="money">−${rp(exp)}</span></div>
      <div class="tot lg"><span>Kas seharusnya</span><span class="money">${rp(expected)}</span></div>

      <label>Uang fisik di laci</label>
      <input id="s_close" type="number" min="0" placeholder="0" inputmode="numeric" value="${expected}">
      <label>Catatan penutupan</label>
      <input id="s_cnote" placeholder="opsional">
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="bad" data-act="closeshiftsave" data-id="${expected}">Tutup shift</button>
      </div>`);
  },

  closeshiftsave(expected) {
    const sh = S.shift;
    if (!sh) return;
    const closeCash = +$('#s_close').value || 0;
    const exp = +expected || 0;
    const T = validT(S.trx.filter(t => new Date(t.t) >= new Date(sh.openAt)));

    S.shifts.push({
      ...sh,
      closedAt: new Date().toISOString(),
      cash: T.filter(t => t.method == 'Tunai').reduce((a, t) => a + t.total, 0),
      sales: T.reduce((a, t) => a + t.total, 0),
      trxCount: T.length,
      expected: exp,
      closeCash,
      diff: closeCash - exp,
      note: [sh.note, $('#s_cnote').value.trim()].filter(Boolean).join(' / ')
    });

    S.shift = null;
    save();
    closeDlg();
    draw();
    const d = closeCash - exp;
    toast(d === 0 ? 'Shift ditutup — kas cocok' : `Shift ditutup — selisih ${d > 0 ? 'lebih' : 'kurang'} ${rp(Math.abs(d))}`, d === 0 ? 'ok' : 'err');
  },

  /* ---- detail transaksi ---- */
  detail(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    openDlg(dlgHead('Detail ' + t.q, t.id) + `
      <div class="dlg-scroll">
        <div class="bar" style="margin:4px 0 12px">
          <span class="badge ${t.status}">${t.status}</span>
          <span class="badge plain">${esc(t.method)}</span>
          <span class="badge plain">${esc(t.orderType || 'Dine-in')}${t.table ? ' · ' + esc(t.table) : ''}</span>
        </div>
        <div class="cell-sub" style="margin-bottom:10px">${new Date(t.t).toLocaleString('id-ID')}${t.cust ? ' · ' + esc(t.cust) : ''}${t.cashier ? ' · kasir ' + esc(t.cashier) : ''}</div>

        ${t.items.map(i => `
          <div class="tot" style="align-items:flex-start">
            <span>${i.qty}× ${esc(i.name)}
              ${i.optLabel ? `<br><small class="muted">${esc(i.optLabel)}</small>` : ''}
              ${i.note ? `<br><small class="muted">📝 ${esc(i.note)}</small>` : ''}</span>
            <span class="money">${rp(i.qty * i.price)}</span>
          </div>`).join('')}

        <div class="tot" style="border-top:1px dashed var(--line);margin-top:8px;padding-top:8px"><span>Subtotal</span><span class="money">${rp(t.subtotal)}</span></div>
        ${t.discount ? `<div class="tot"><span>Diskon</span><span class="money">−${rp(t.discount)}</span></div>` : ''}
        ${t.adminFee ? `<div class="tot"><span>Biaya admin</span><span class="money">${rp(t.adminFee)}</span></div>` : ''}
        ${t.serviceFee ? `<div class="tot"><span>Service</span><span class="money">${rp(t.serviceFee)}</span></div>` : ''}
        ${t.taxFee ? `<div class="tot"><span>PPN</span><span class="money">${rp(t.taxFee)}</span></div>` : ''}
        <div class="tot lg"><span>Total</span><span class="money">${rp(t.total)}</span></div>
        <div class="tot"><span>Dibayar</span><span class="money">${rp(t.paid)}</span></div>
        <div class="tot"><span>Kembali</span><span class="money">${rp(t.change)}</span></div>
        ${t.note ? `<div class="qc note" style="margin-top:10px">📝 ${esc(t.note)}</div>` : ''}
        ${t.voidReason ? `<div class="qc note" style="margin-top:10px;background:var(--bad-soft);color:var(--bad)">Dibatalkan: ${esc(t.voidReason)}</div>` : ''}
      </div>
      <div class="dlg-acts">
        <button class="ghost" data-act="wa" data-id="${t.id}">Kirim via WA</button>
        <button class="ac" data-act="print" data-id="${t.id}">Cetak struk</button>
      </div>`);
  },

  wa(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    const lines = [
      `*${S.cfg.name}*`, S.cfg.addr, '',
      `No. ${t.id}`, `Antrian: ${t.q}`, new Date(t.t).toLocaleString('id-ID'), '',
      ...t.items.map(i => `${i.qty}x ${i.name}${i.optLabel ? ' (' + i.optLabel + ')' : ''} — ${rp(i.qty * i.price)}`),
      '',
      `Subtotal: ${rp(t.subtotal)}`,
      t.discount ? `Diskon: -${rp(t.discount)}` : '',
      t.adminFee ? `Biaya admin: ${rp(t.adminFee)}` : '',
      t.taxFee ? `PPN: ${rp(t.taxFee)}` : '',
      `*Total: ${rp(t.total)}*`,
      `Bayar (${t.method}): ${rp(t.paid)}`,
      '', S.cfg.foot
    ].filter(Boolean).join('\n');

    window.open('https://wa.me/?text=' + encodeURIComponent(lines), '_blank');
  },

  /* ---- struk ---- */
  print(id) {
    const t = S.trx.find(x => x.id == id);
    if (!t) return;
    const c = S.cfg;
    const struk = $('#struk');
    struk.style.setProperty('--w', c.paper + 'mm');

    struk.innerHTML = `
      <div class="c"><b>${esc(c.name)}</b><br>${esc(c.addr)}${c.phone ? '<br>' + esc(c.phone) : ''}</div>
      <hr>
      <div>${esc(t.id)}<br>${new Date(t.t).toLocaleString('id-ID')}</div>
      <div>${esc(t.orderType || 'Dine-in')}${t.table ? ' · Meja ' + esc(t.table) : ''}${t.cust ? '<br>' + esc(t.cust) : ''}</div>
      <div class="big">${esc(t.q)}</div>
      <hr>
      ${t.items.map(i => `
        <div>${esc(i.name)}</div>
        ${i.optLabel ? `<div class="o">- ${esc(i.optLabel)}</div>` : ''}
        ${i.note ? `<div class="o">- ${esc(i.note)}</div>` : ''}
        <div class="r"><span>${i.qty} x ${rp(i.price)}</span><span>${rp(i.qty * i.price)}</span></div>`).join('')}
      <hr>
      <div class="r"><span>Subtotal</span><span>${rp(t.subtotal)}</span></div>
      ${t.discount ? `<div class="r"><span>Diskon</span><span>-${rp(t.discount)}</span></div>` : ''}
      ${t.adminFee ? `<div class="r"><span>Biaya admin</span><span>${rp(t.adminFee)}</span></div>` : ''}
      ${t.serviceFee ? `<div class="r"><span>Service</span><span>${rp(t.serviceFee)}</span></div>` : ''}
      ${t.taxFee ? `<div class="r"><span>PPN</span><span>${rp(t.taxFee)}</span></div>` : ''}
      <div class="r"><b>TOTAL</b><b>${rp(t.total)}</b></div>
      <div class="r"><span>Bayar (${esc(t.method)})</span><span>${rp(t.paid)}</span></div>
      <div class="r"><span>Kembali</span><span>${rp(t.change)}</span></div>
      ${t.note ? `<hr><div>Catatan: ${esc(t.note)}</div>` : ''}
      <hr>
      <div class="c">${esc(c.foot)}</div>`;

    setTimeout(() => window.print(), 80);
  },

  printrep() { window.print(); },

  /* ---- export ---- */
  csv() {
    const rows = [
      ['No Transaksi', 'Antrian', 'Waktu', 'Tipe', 'Meja', 'Pelanggan', 'Item',
       'Subtotal', 'Diskon', 'Biaya Admin', 'Service', 'PPN', 'HPP', 'Total', 'Bayar', 'Kembali', 'Metode', 'Status', 'Kasir'],
      ...S.trx.map(t => [
        t.id, t.q, t.t, t.orderType || '', t.table || '', t.cust || '',
        t.items.map(i => i.qty + 'x ' + i.name + (i.optLabel ? ' (' + i.optLabel + ')' : '') + (i.note ? ' [' + i.note + ']' : '')).join('; '),
        t.subtotal, t.discount || 0, t.adminFee || 0, t.serviceFee || 0, t.taxFee || 0, t.cost || 0,
        t.total, t.paid, t.change, t.method, t.status, t.cashier || ''
      ])
    ];

    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    dl(new Blob([csv], { type: 'text/csv' }), 'transaksi-' + today() + '.csv');
    toast('CSV diunduh', 'ok');
  },

  backup() {
    const slug = String(S.cfg.name || 'toko').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    dl(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' }), `backup-${slug}-${today()}.json`);
    toast('Backup diunduh', 'ok');
  },

  restore() {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'application/json';
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data.menu && !data.trx) throw new Error('Format tidak dikenali');
        if (!confirm('Timpa seluruh data saat ini dengan isi file backup?')) return;
        S = migrate(data);
        save();
        draw();
        toast('Data dipulihkan', 'ok');
      } catch (e) {
        toast('Gagal memulihkan: ' + e.message, 'err');
      }
    };
    inp.click();
  },

  /* ---- pengaturan ---- */
  scfg() {
    S.cfg = {
      ...S.cfg,
      name: $('#c_name').value.trim() || 'Kedai',
      addr: $('#c_addr').value,
      phone: $('#c_phone').value.trim(),
      foot: $('#c_foot').value,
      queuePrefix: ($('#c_prefix').value.trim() || 'A').toUpperCase(),
      paper: $('#c_paper').value,
      adminPct: +$('#c_admin').value || 0,
      servicePct: +$('#c_service').value || 0,
      taxPct: +$('#c_tax').value || 0,
      rounding: +$('#c_round').value || 0,
      lowStock: +$('#c_low').value || 0,
      pointRate: +$('#c_point').value || 10000,
      sound: $('#c_sound').checked
    };
    save();
    toast('Pengaturan disimpan', 'ok');
  },

  theme(_, v) {
    prefs.theme = v;
    savePrefs();
    applyTheme();
  },

  themetoggle() {
    prefs.theme = prefs.theme === 'dark' ? 'light' : 'dark';
    savePrefs();
    applyTheme();
  },

  demodata() {
    if (!confirm('Tambahkan transaksi contoh 7 hari terakhir untuk mencoba laporan?')) return;
    const names = S.menu;
    for (let d = 6; d >= 0; d--) {
      const n = 3 + Math.floor(Math.random() * 6);
      for (let k = 0; k < n; k++) {
        const items = [];
        [...Array(1 + Math.floor(Math.random() * 3))].forEach(() => {
          const m = names[Math.floor(Math.random() * names.length)];
          const ex = items.find(i => i.id === m.id);
          if (ex) { ex.qty++; return; }
          items.push({ id: m.id, name: m.name, price: m.price, cost: m.cost || 0, qty: 1 + Math.floor(Math.random() * 2) });
        });
        const t = calcTotals(items);
        const when = new Date(Date.now() - d * 864e5);
        when.setHours(9 + Math.floor(Math.random() * 12), Math.floor(Math.random() * 60));
        S.trx.push({
          id: 'TRX-DEMO-' + uid(), q: 'A' + String(k + 1).padStart(3, '0'),
          t: when.toISOString(), items, note: '', cust: '', orderType: ['Dine-in', 'Take away'][k % 2], table: '',
          subtotal: t.subtotal, discount: 0, adminFee: t.adminFee, serviceFee: t.serviceFee, taxFee: t.taxFee,
          cost: t.cost, total: t.total, paid: t.total, change: 0,
          method: ['Tunai', 'QRIS', 'Debit'][k % 3], status: 'Selesai', cashier: 'demo'
        });
      }
    }
    save();
    draw();
    toast('Data contoh ditambahkan', 'ok');
  },

  reset() {
    if (!confirm(`Hapus SEMUA data toko "${S.cfg.name}" (menu, transaksi, pelanggan)? Toko lain tidak terpengaruh. Tindakan ini tidak bisa dibatalkan.`)) return;
    if (!confirm('Yakin? Sebaiknya backup dulu.')) return;
    const { name, addr, phone } = S.cfg;
    S = seed();
    Object.assign(S.cfg, { name, addr, phone });
    cart = [];
    save();
    draw();
    toast('Data toko direset');
  },

  /* ---- multi toko ---- */
  shopform() {
    openDlg(dlgHead('Tambah toko', 'Cabang baru dengan data terpisah') + `
      <label>Nama toko</label>
      <input id="s_name" placeholder="mis. Kedai Senja Cabang Solo Baru" maxlength="60">
      <label>Alamat</label>
      <input id="s_addr" placeholder="opsional">
      <label class="switch" style="margin-top:14px">
        <input type="checkbox" id="s_copy" checked>
        <i></i><span>Salin menu & pengaturan biaya dari "${esc(S.cfg.name)}"</span>
      </label>
      <p class="hint">Stok menu yang disalin dimulai dari 0. Transaksi, pelanggan, dan shift tidak ikut disalin.
        Kalau tidak dicentang, toko baru memakai menu contoh.</p>
      <div class="dlg-acts">
        <button class="ghost" data-act="close">Batal</button>
        <button class="ac" data-act="shopadd">Tambah & buka</button>
      </div>`);
    setTimeout(() => $('#s_name')?.focus(), 50);
  },

  async shopadd() {
    const name = $('#s_name').value.trim();
    const addr = $('#s_addr').value.trim();
    if (!name) return toast('Nama toko wajib diisi', 'err');
    if (shops.some(s => s.name.toLowerCase() === name.toLowerCase())) return toast('Nama toko sudah dipakai', 'err');
    if (currentUser && legacyDb) return toast(dbError({ message: 'store_id' }), 'err');

    const data = seed();
    if ($('#s_copy').checked) {
      data.menu = JSON.parse(JSON.stringify(S.menu)).map(m => (m.trackStock ? { ...m, stock: 0 } : m));
      data.cfg = { ...JSON.parse(JSON.stringify(S.cfg)) };
    }
    Object.assign(data.cfg, { name, addr, phone: '' });

    const id = 's' + uid();
    localStorage[shopKey(id)] = JSON.stringify(data);
    shops.push({ id, name, addr });
    sortShops();
    saveShops();
    closeDlg();

    if (currentUser) {
      await flushSync();
      if (!await syncToCloud(id, data)) return draw();
    }
    await openShop(id, false);
    toast(`Toko "${name}" ditambahkan`, 'ok');
  },

  async shopopen(_, id) {
    if (!id || id === shopId) return closeDlg();
    if (cart.length && !confirm('Bill yang sedang diisi akan dikosongkan. Pindah toko?')) return;
    closeDlg();
    await openShop(id);
    toast(`Sekarang di toko "${S.cfg.name}"`, 'ok');
  },

  async shopdel(_, id) {
    const s = shops.find(x => x.id === id);
    if (!s || id === shopId) return;
    const typed = prompt(`Hapus toko "${s.name}" beserta SEMUA datanya (menu, transaksi, pelanggan, shift)?\n` +
      'Tindakan ini tidak bisa dibatalkan.\n\nKetik nama toko untuk konfirmasi:');
    if (typed === null) return;
    if (typed.trim() !== s.name) return toast('Nama toko tidak cocok — batal menghapus', 'err');

    if (currentUser) {
      const { error } = await sb.from('kasir_state').delete()
        .eq('user_id', currentUser.id).eq('store_id', id);
      if (error) return toast('Gagal menghapus: ' + dbError(error), 'err');
    }
    localStorage.removeItem(shopKey(id));
    shops = shops.filter(x => x.id !== id);
    saveShops();
    draw();
    toast(`Toko "${s.name}" dihapus`);
  },

  shopmanage() { closeDlg(); location.hash = 'pengaturan'; },

  /* pemilih toko cepat (klik nama toko di sidebar) */
  shoppick() {
    document.body.classList.remove('navopen');
    openDlg(dlgHead('Pilih toko', shops.length + ' toko di akun ini') + `
      <div class="shop-list">
        ${shops.map(s => `
          <button class="shop-item ${s.id === shopId ? 'on' : ''}" data-act="shopopen" data-v="${esc(s.id)}">
            <span class="shop-ico">🏪</span>
            <span class="shop-info"><b>${esc(s.name)}</b><small>${esc(s.addr || 'Alamat belum diisi')}</small></span>
            ${s.id === shopId ? '<span class="badge good">Aktif</span>' : ''}
          </button>`).join('')}
      </div>
      <div class="dlg-acts">
        <button class="ghost" data-act="shopmanage">Kelola toko</button>
      </div>`);
  },

  snd() { beep(); toast('Suara aktif', 'ok'); },

  logout() {
    if (!confirm('Keluar dari akun kasir?')) return;
    if (sb && currentUser) sb.auth.signOut();
    else { demoMode = false; showAuth(); }
  }
};

/* unduh blob */
function dl(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* kompres gambar menu */
function resize(f) {
  return new Promise(resolve => {
    const i = new Image();
    i.onload = () => {
      const k = Math.min(1, 480 / i.width);
      const c = document.createElement('canvas');
      c.width = i.width * k;
      c.height = i.height * k;
      c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', .78));
    };
    i.onerror = () => resolve('');
    i.src = URL.createObjectURL(f);
  });
}
/* ============ 7. RENDER ============ */

function navBadge(key) {
  if (key === 'antrian') {
    const n = todayT().filter(t => ['Menunggu', 'Diproses'].includes(t.status)).length;
    return n ? `<span class="pill">${n}</span>` : '';
  }
  if (key === 'menu') {
    const n = lowStockList().length;
    return n ? `<span class="pill alert">${n}</span>` : '';
  }
  if (key === 'kasir') {
    const n = cart.reduce((a, c) => a + c.qty, 0);
    return n ? `<span class="pill">${n}</span>` : '';
  }
  return '';
}

function draw() {
  const r = route();
  const a = document.activeElement;
  const id = a && a.id;
  const pos = a && a.selectionStart;

  document.body.classList.toggle('disp', r == 'display');
  document.body.classList.toggle('hascart', r == 'kasir');
  if (r != 'kasir') document.body.classList.remove('cartopen');

  /* merek */
  $('#brand').innerHTML = `
    <button class="brand-btn" data-act="shoppick" title="${esc(S.cfg.name)} — ganti toko">
      <div class="mark">🌇</div>
      <b>${esc(S.cfg.name)}</b>
      ${shops.length > 1 ? `<small class="shop-count">${shops.length} toko ▾</small>` : ''}
    </button>`;

  /* navigasi samping */
  $('#nav').innerHTML = NAV.map(n => {
    if (n.g !== undefined) return n.g ? `<div class="nav-group">${n.g}</div>` : '';
    const [key, label, icon, short] = n;
    return `<a href="#${key}" class="${key == r ? 'on' : ''}" title="${label}"
      ${key == 'display' ? 'target="_blank" rel="noopener"' : ''}>
      ${ic(icon)}<span>${short || label}</span>${navBadge(key)}</a>`;
  }).join('');

  /* footer sidebar */
  $('#sidefoot').innerHTML = `
    <div class="side-user">
      <span class="av">${esc(initials(currentUser?.email || 'Lokal'))}</span>
      <div>
        <b>${esc(currentUser?.email || 'Mode lokal')}</b>
        <small>${currentUser ? 'Tersinkron' : 'Data di perangkat ini'}</small>
      </div>
    </div>
    <div class="side-actions">
      <button data-act="themetoggle" title="Ganti tema">${ic(prefs.theme === 'dark' ? ICON.sun : ICON.moon)}</button>
      <button data-act="logout" title="Keluar">${ic(ICON.logout)}</button>
    </div>`;

  /* tab bar mobile */
  $('#tabbar').innerHTML = TABS.map(([key, label, icon]) => {
    if (key === '__more') return `<a href="#" data-act="opennav">${ic(icon)}<span>${label}</span></a>`;
    const b = navBadge(key);
    return `<a href="#${key}" class="${key == r ? 'on' : ''}">${ic(icon)}<span>${label}</span>${b}</a>`;
  }).join('');

  /* isi halaman */
  ui.detOpen = $('#detbox')?.open ?? ui.detOpen;
  $('#view').innerHTML = (V[r] || V.dashboard)();

  setSync(syncState);

  /* kembalikan fokus input */
  if (id && $('#' + id)) {
    const el = $('#' + id);
    el.focus();
    try { el.setSelectionRange(pos, pos); } catch {}
  }

  if (r == 'display') { tick(); checkCall(); }
  document.body.classList.add('ready');
}

/* ============ 8. JAM & PANGGILAN ============ */

function tick() {
  const e = $('#clk');
  if (e) e.textContent = new Date().toLocaleTimeString('id-ID');
}

function checkCall() {
  const c = S.called;
  if (c && c.ts != lastCall) {
    lastCall = c.ts;
    const b = $('#big');
    if (b) {
      b.classList.remove('pop');
      void b.offsetWidth;
      b.classList.add('pop');
    }
    beep();
    speak('Nomor antrian ' + String(c.q).split('').join(' '));
  }
}

setInterval(() => { tick(); if (route() == 'display') checkCall(); }, 1000);

/* perbarui "x menit" di kartu antrian tiap menit */
setInterval(() => { if (route() == 'antrian') draw(); }, 60000);

/* ============ 9. EVENT ============ */

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;

  const act = b.dataset.act;
  const f = A[act];
  if (!f) return;

  if (b.tagName === 'A') e.preventDefault();

  f(b.dataset.id, b.dataset.v);

  if (!NO_SAVE.has(act)) save();
  if (!NO_DRAW.has(act)) draw();
});

/* input teks & select */
const FIELD = {
  q: 'q', qq: 'qq', hq: 'hq', mq: 'mq', cq: 'cq',
  cust: 'cust', note: 'note', paid: 'paid', table: 'table',
  from: 'from', to: 'to', repFrom: 'repFrom', repTo: 'repTo',
  cat: 'cat', mcat: 'mcat', st: 'st', method: 'method',
  disc: 'disc', discType: 'discType'
};

document.addEventListener('input', e => {
  const key = FIELD[e.target.id];
  if (!key) return;

  /* kembalian dihitung tanpa render ulang agar ketikan tidak terputus */
  if (key === 'paid') {
    ui.paid = e.target.value;
    const t = calcTotals(cart, ui.disc, ui.discType);
    const kb = (+ui.paid || 0) - t.total;
    const box = $('#kbbox');
    const el = $('#kb');
    if (el) el.textContent = ui.paid === '' ? '—' : rp(Math.abs(kb));
    if (box) {
      const empty = ui.paid === '';
      box.classList.toggle('idle', empty);
      box.classList.toggle('short', !empty && kb < 0);
      box.firstElementChild.textContent = !empty && kb < 0 ? 'Kurang' : 'Kembalian';
    }
    return;
  }

  ui[key] = key === 'disc' ? (+e.target.value || 0) : e.target.value;
  draw();
});

/* Enter di kolom pencarian kasir = tambah menu / barcode */
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'q') {
    e.preventDefault();
    const term = ui.q.trim().toLowerCase();
    if (!term) return;
    const bySku = S.menu.find(m => (m.sku || '').toLowerCase() === term);
    const match = bySku || S.menu.filter(m =>
      m.name.toLowerCase().includes(term) && m.ok)[0];
    if (!match) return toast('Menu tidak ditemukan', 'err');
    A.add(match.id);
    ui.q = '';
    save(); draw();
    $('#q')?.focus();
    return;
  }

  if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute?.('role') === 'button' && e.target.dataset.act) {
    e.preventDefault();
    e.target.click();
    return;
  }

  if (e.key === 'Escape') {
    document.body.classList.remove('navopen', 'cartopen');
    return;
  }

  /* pintasan global (abaikan saat mengetik) */
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

  if (e.key === 'F2') { e.preventDefault(); location.hash = 'kasir'; }
  if (e.key === 'F3' || (e.key === '/' && !typing)) {
    e.preventDefault();
    if (route() !== 'kasir') location.hash = 'kasir';
    setTimeout(() => $('#q')?.focus(), 60);
  }
  if (e.key === 'F4' && route() === 'kasir') { e.preventDefault(); A.pay(); save(); draw(); }
});

addEventListener('hashchange', () => { document.body.classList.remove('navopen'); draw(); });

addEventListener('storage', e => {
  /* toko aktif diganti di tab lain (mis. layar antrian ikut pindah toko) */
  if (e.key == SHOP && e.newValue && e.newValue !== shopId) {
    shopId = e.newValue;
    S = load();
    lastCall = S.called && S.called.ts;
    draw();
    return;
  }
  if (e.key == SHOPS) {
    try { shops = JSON.parse(e.newValue || '[]'); } catch {}
    draw();
    return;
  }
  if (e.key == shopKey(shopId)) { S = load(); draw(); }
});

/* ============ 10. PWA ============ */

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ============ 11. MULAI ============ */

initAuth();
