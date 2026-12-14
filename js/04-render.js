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
