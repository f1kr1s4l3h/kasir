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
