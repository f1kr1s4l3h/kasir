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
