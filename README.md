# Kasir Senja v2

Sistem kasir untuk kedai: POS, antrian, stok, pelanggan, kas/shift, dan laporan.
Vanilla JS + Supabase (auth, cloud sync, realtime). Tanpa build step — cukup buka `index.html`.

---

## Cara pakai

1. Upload seluruh folder ke hosting statis (Netlify, Vercel, GitHub Pages) atau jalankan lokal:
   ```bash
   npx serve .      # atau: python3 -m http.server
   ```
   > Jangan buka lewat `file://` — service worker dan beberapa fitur butuh `http(s)`.

2. Jalankan `supabase.sql` di **Supabase Dashboard → SQL Editor** satu kali.
   Isinya tabel `kasir_state` (1 baris per toko), **Row Level Security**, dan publication realtime.
   Sudah pakai versi lama? Jalankan ulang file ini — data lama otomatis jadi toko pertama.

3. Isi kredensial di baris atas `script.js` kalau pakai project Supabase lain:
   ```js
   const SUPABASE_URL = '...';
   const SUPABASE_ANON_KEY = '...';
   ```

4. Buka aplikasi → buat akun → selesai. Tanpa internet/akun, tombol **"Coba mode lokal"**
   menjalankan semuanya dari `localStorage`.

---

## Yang berubah dari versi lama

### Tampilan — gaya coffee house
- Palet kopi/krem dengan aksen cokelat, **mode gelap** espresso, tipografi Plus Jakarta Sans + Bricolage Grotesque.
- **Sidebar rail** ikon + label pendek, item aktif berupa kotak cokelat.
- Halaman kasir: judul "Pilih Kategori", **kartu kategori** bergambar, pencarian berbentuk pil.
- **Kartu menu** horizontal: foto di kiri, nama/deskripsi/harga di kanan, lalu baris opsi (Suhu, Ukuran, Gula, Es, Level pedas) dan tombol *Tambah ke Bill*.
- **Panel Bill** di kanan: identitas kasir + lonceng notifikasi, daftar bill bergambar dengan chip Catatan, blok detail pesanan yang bisa dilipat, kartu metode pembayaran, tombol bayar.
- **Bottom tab bar** di HP, bill jadi *bottom sheet*, sidebar jadi drawer.
- Layar antrian (TV) dirombak: angka gradien, daftar "sedang disiapkan" dan "siap diambil".

### Pemisahan pendapatan
Dashboard dan Laporan kini memisahkan tiga angka yang sebelumnya tercampur:

| Kartu | Isi |
|---|---|
| **Pendapatan hari ini** | uang yang jadi milik usaha — total dikurangi biaya admin |
| **Pendapatan admin (x%)** | akumulasi biaya admin yang dipungut |
| **Total uang masuk** | jumlah yang dibayar pelanggan (gabungan keduanya) |

### Fitur baru
| Fitur | Keterangan |
|---|---|
| **Multi toko** | Tambah cabang di **Pengaturan → Toko & cabang**. Tiap toko punya menu, stok, transaksi, pelanggan, shift, dan pengaturan sendiri, tersimpan di cloud per toko. Ganti toko lewat nama toko di sidebar. |
| **Stok & HPP** | Lacak stok per menu, batas stok menipis, otomatis "habis" di 0, stok balik saat transaksi dibatalkan. Harga modal dipakai untuk hitung margin & laba. |
| **Stok masuk** | Dialog input stok setelah belanja, sekalian catat jadi pengeluaran. |
| **Opsi menu** | Suhu (panas/dingin), Ukuran S/M/L dengan tambahan harga, Gula, Es, dan Level pedas — diatur per menu, muncul sebagai pilihan di kartu kasir. Satu menu dengan opsi berbeda jadi baris bill terpisah. |
| **Catatan per item** | Chip "Catatan" di tiap baris bill, lengkap dengan saran cepat (tanpa sedotan, pisah es, dll). Ikut tercetak di struk. |
| **Diskon** | Nominal atau persen per transaksi. |
| **Pajak & biaya** | PPN, service charge, biaya admin, dan pembulatan total — semua bisa diatur (admin tetap 5% kalau tidak diubah). |
| **Tipe pesanan** | Dine-in / Take away / Delivery + nomor meja, ikut tercetak di struk. |
| **Tahan pesanan** | Simpan beberapa pesanan sekaligus (open bill), lanjutkan kapan saja. |
| **Pelanggan & poin** | Database pelanggan, riwayat belanja, poin otomatis (default 1 poin / Rp10.000). |
| **Pengeluaran** | Catat belanja, gaji, listrik, dll. Masuk ke perhitungan laba bersih dan kas shift. |
| **Kas & shift** | Buka shift dengan modal awal, tutup shift dengan hitung selisih uang fisik vs kas seharusnya. |
| **Laporan** | Omzet, HPP, laba kotor/bersih, penjualan per jam, per metode bayar, per kategori, performa per menu, filter periode custom. |
| **Pembatalan** | Batal transaksi wajib pakai alasan, tercatat di detail. |
| **Struk** | Tambah tipe pesanan, meja, diskon, pajak. Plus kirim struk via **WhatsApp**. |
| **Backup & restore** | Export/import seluruh data sebagai JSON. Export CSV diperluas (HPP, diskon, pajak, kasir). |
| **PWA** | `manifest` + service worker — bisa di-install ke home screen dan tetap jalan saat internet putus. |
| **Pintasan keyboard** | `/` atau `F3` cari menu, `F2` ke kasir, `F4` bayar, Enter di kolom cari = tambah menu / **scan barcode** (lewat SKU). |
| **Panggilan antrian** | Bunyi + suara "nomor antrian A001" (Web Speech API), tombol panggil ulang. |

### Perbaikan teknis
- Fungsi `sendPasswordReset` yang terduplikasi 3× dihapus.
- Migrasi data otomatis — data lama (`menu`, `trx`, `cfg`) tetap terbaca tanpa kehilangan apa pun.
- Indikator status sinkronisasi di dashboard.
- Checkbox switch tetap bisa diakses keyboard, semua tombol punya `focus-visible`.
- `esc()` juga meng-escape tanda kutip tunggal.

---

## Struktur file

```
index.html         kerangka halaman
style.css          design system (token → komponen → halaman → responsif)
script.js          aplikasi (hasil gabungan folder js/)
js/01-core.js      konfigurasi, state, utilitas, Supabase & auth
js/02-views.js     render halaman (dashboard, menu, antrian, laporan, dll)
js/02a-kasir.js    render halaman kasir (kartu menu + panel bill)
js/03-actions.js   semua aksi (bayar, stok, shift, dll)
js/04-render.js    render utama, event, pintasan, PWA
sw.js              service worker (offline)
app.webmanifest    metadata PWA
supabase.sql       skema + RLS + realtime
qris.jpeg          gambar QRIS statis
```

> `script.js` adalah gabungan `js/01` – `js/04`. Kalau mengedit folder `js/`, bangun ulang dengan:
> ```bash
> cat js/01-core.js js/02-views.js js/02a-kasir.js js/03-actions.js js/04-render.js > script.js
> ```
> Mau tetap satu file saja? Edit `script.js` langsung dan hapus folder `js/`.

---

## Yang belum ada (saran lanjutan)

1. **Multi-user & peran.** Sekarang 1 akun = 1 toko, semua orang jadi admin. Kalau punya beberapa kasir,
   data perlu dipecah jadi tabel `stores`, `store_members`, `transactions` dengan RLS per toko —
   bukan satu blob JSON. Ini juga menghapus risiko dua kasir saling menimpa data.
2. **Transaksi per baris, bukan satu JSON.** Di atas ±2.000 transaksi, sinkronisasi mulai berat
   karena seluruh state dikirim ulang setiap perubahan.
3. **Printer thermal langsung** (Bluetooth/USB ESC/POS) — sekarang masih lewat dialog cetak browser.
4. **QRIS dinamis** per transaksi (nominal otomatis) lewat payment gateway, menggantikan gambar statis.
5. **Pajak per menu** (ada item kena PPN, ada yang tidak).
6. **Topping berbayar** (extra keju, extra telur) dan paket bundling — opsi dasar sudah ada, topping belum.
7. **Resep/BOM** — potong stok bahan mentah, bukan stok menu jadi.
8. **Refund sebagian** dan tukar barang.
9. **Pesanan online** (QR menu untuk pelanggan pesan dari meja).
10. **Audit log** siapa mengubah apa, penting begitu ada lebih dari satu kasir.
