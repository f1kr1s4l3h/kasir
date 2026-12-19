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
