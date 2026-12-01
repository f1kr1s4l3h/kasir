/* ===== Data layer: ganti isi load()/save() dengan API backend/Supabase nanti ===== */
const KEY='kasir.v1',$=s=>document.querySelector(s),rp=n=>'Rp'+Math.round(+n||0).toLocaleString('id-ID');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const dstr=d=>new Date(d).toLocaleDateString('sv'),today=()=>dstr(Date.now());
const tm=d=>new Date(d).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
const M=(id,name,cat,price,emoji,desc)=>({id,name,cat,price,emoji,desc,ok:true,img:''});
const seed=()=>({menu:[M(1,'Nasi Goreng Spesial','Makanan',25000,'🍛','Telur, ayam, kerupuk'),M(2,'Mie Ayam Bakso','Makanan',22000,'🍜','Mie, ayam cincang, bakso'),M(3,'Ayam Geprek','Makanan',24000,'🍗','Sambal bawang pedas'),M(4,'Es Teh Manis','Minuman',6000,'🧊','Teh dingin segar'),M(5,'Kopi Susu Gula Aren','Minuman',18000,'☕','Espresso, susu, gula aren'),M(6,'Jus Alpukat','Minuman',16000,'🥑','Alpukat, susu coklat'),M(7,'Kentang Goreng','Snack',14000,'🍟','Garing, bumbu balado'),M(8,'Pisang Coklat','Snack',12000,'🍌','Lumer dengan keju')],trx:[],seq:{d:'',n:0},called:null,cfg:{name:'Kedai Senja',addr:'Jl. Slamet Riyadi No. 1, Surakarta',paper:'58',foot:'Terima kasih, sampai jumpa lagi!'}});
// ===== Supabase configuration =====
// Isi SUPABASE_URL dan SUPABASE_ANON_KEY dengan Project URL dan Publishable Key.
const SUPABASE_URL = 'https://nllpooqinwszjuvchiyy.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_PjfwFwrJcroCsL9mtodztQ_rap4-ZMw';
let sb = null;

const load=()=>{try{return{...seed(),...JSON.parse(localStorage[KEY]||'{}')}}catch{return seed()}};
let S=load(),cart=[],ui={q:'',cat:'Semua',note:'',cust:'',paid:'',method:'Tunai',st:'Semua',qq:'',hq:'',from:'',to:''},lastCall=S.called&&S.called.ts;
let currentUser=null, syncTimer=null, applyingRemote=false, realtimeChannel=null;
const save=()=>{
  localStorage[KEY]=JSON.stringify(S);
  if(currentUser && !applyingRemote){
    clearTimeout(syncTimer);
    syncTimer=setTimeout(syncToCloud,500);
  }
};
async function syncToCloud(){
  if(!currentUser)return;
  const {error}=await sb.from('kasir_state').upsert({user_id:currentUser.id,data:S,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  if(error){console.error('Supabase sync:',error);toast('Gagal sinkronisasi: '+error.message)}
}
async function loadFromCloud(){
  const {data,error}=await sb.from('kasir_state').select('data').eq('user_id',currentUser.id).maybeSingle();
  if(error)throw error;
  if(data && data.data){S={...seed(),...data.data};localStorage[KEY]=JSON.stringify(S)}
  else { // Migrasikan data lokal perangkat pertama ke cloud.
    S=load(); await syncToCloud();
  }
}
function watchCloud(){
  if(realtimeChannel)sb.removeChannel(realtimeChannel);
  realtimeChannel=sb.channel('kasir-state-'+currentUser.id)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'kasir_state',filter:'user_id=eq.'+currentUser.id},payload=>{
      if(!payload.new?.data)return;
      applyingRemote=true;S={...seed(),...payload.new.data};localStorage[KEY]=JSON.stringify(S);draw();applyingRemote=false;
    }).subscribe();
}
function showAuth(message=''){
  let el=document.getElementById('auth-screen');
  if(!el){el=document.createElement('div');el.id='auth-screen';el.innerHTML=`<form id="auth-form" class="auth-card"><h1>Kasir Senja</h1><p>Masuk untuk menyinkronkan data kasir antarperangkat.</p><label>Email</label><input id="auth-email" type="email" required autocomplete="email" placeholder="email@contoh.com"><label>Password</label><input id="auth-password" type="password" required minlength="6" autocomplete="current-password" placeholder="Minimal 6 karakter"><div id="auth-message" role="status"></div><button class="ac" type="submit" id="auth-login">Masuk</button><button class="ghost" type="button" id="auth-signup">Buat akun baru</button></form>`;document.body.appendChild(el);
    el.querySelector('#auth-form').addEventListener('submit',async e=>{e.preventDefault();await authenticate(false)});
    el.querySelector('#auth-signup').addEventListener('click',()=>authenticate(true));
  }
  el.style.display='grid';el.querySelector('#auth-message').textContent=message;
}
async function authenticate(signup){
  const email=$('#auth-email').value.trim(),password=$('#auth-password').value;
  const msg=$('#auth-message');msg.textContent='Memproses...';
  const result=signup?await sb.auth.signUp({email,password}):await sb.auth.signInWithPassword({email,password});
  if(result.error){msg.textContent=result.error.message;return}
  if(signup && !result.data.session){msg.textContent='Akun dibuat. Periksa email untuk konfirmasi, lalu masuk.';return}
  await startApp(result.data.session?.user||result.data.user);
}
async function startApp(user){
  if(!user)return;currentUser=user;
  try{await loadFromCloud();watchCloud();document.getElementById('auth-screen')?.remove();draw();}
  catch(e){console.error(e);showAuth('Gagal memuat database: '+e.message)}
}
async function initAuth(){
  if(!window.supabase){showAuth('Library Supabase gagal dimuat. Periksa koneksi internet atau CDN.');return}
  if(SUPABASE_URL.includes('MASUKKAN_')||SUPABASE_ANON_KEY.includes('MASUKKAN_')){showAuth('Isi Project URL dan Publishable Key di script.js terlebih dahulu.');return}
  try { sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY); }
  catch(e){showAuth('Konfigurasi Supabase tidak valid: '+e.message);return}
  const {data,error}=await sb.auth.getSession();
  if(error){showAuth(error.message);return}
  if(data.session)await startApp(data.session.user);else showAuth();
  sb.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'){currentUser=null;if(realtimeChannel)sb.removeChannel(realtimeChannel);showAuth()}});
}

/* ===== Util ===== */
const ic=p=>`<svg class="i" viewBox="0 0 24 24">${p}</svg>`;
const NAV=[['dashboard','Dashboard','<path d="M3 12l9-9 9 9M5 10v10h14V10"/>'],['kasir','Kasir / Transaksi','<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M8 15h3"/>'],['menu','Manajemen Menu','<path d="M4 6h16M4 12h16M4 18h10"/>'],['antrian','Antrian Pesanan','<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M17 5a3 3 0 010 6M21 20c0-3-2-5-4-5"/>'],['display','Display Antrian','<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/>'],['riwayat','Riwayat Transaksi','<path d="M3 12a9 9 0 109-9 9 9 0 00-7 3L3 8M3 3v5h5M12 7v5l3 2"/>'],['pengaturan','Pengaturan','<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>']];
const toast=m=>{const t=$('#toast');t.textContent=m;t.className='on';clearTimeout(toast.t);toast.t=setTimeout(()=>t.className='',2200)};
const route=()=>location.hash.slice(1)||'dashboard';
const cats=()=>['Makanan','Minuman','Snack',...new Set(S.menu.map(m=>m.cat).filter(c=>!['Makanan','Minuman','Snack'].includes(c)))];
const sumT=l=>l.reduce((a,t)=>a+t.total,0);
const todayT=()=>S.trx.filter(t=>dstr(t.t)==today());
const thumb=m=>m.img?`style="background-image:url(${m.img})"`:'';
function beep(){try{const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=880;g.gain.setValueAtTime(.2,a.currentTime);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+.8);o.start();o.stop(a.currentTime+.8)}catch{}}

/* ===== Views ===== */
const V={};
V.dashboard=()=>{const T=todayT().filter(t=>t.status!='Dibatalkan'),cnt={};T.forEach(t=>t.items.forEach(i=>cnt[i.name]=(cnt[i.name]||0)+i.qty));
const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,5),days=[...Array(7)].map((_,i)=>{const d=dstr(Date.now()-(6-i)*864e5);return[d.slice(5),sumT(S.trx.filter(t=>dstr(t.t)==d&&t.status!='Dibatalkan'))]}),mx=Math.max(1,...days.map(d=>d[1])),run=todayT().filter(t=>['Menunggu','Diproses'].includes(t.status));
return`<h1>Dashboard</h1><div class="stats"><div class="card stat hi"><b>${rp(sumT(T))}</b><span>Pendapatan hari ini</span></div><div class="card stat"><b>${T.length}</b><span>Transaksi hari ini</span></div><div class="card stat"><b>${run.length}</b><span>Sedang diproses</span></div><div class="card stat"><b>${T.filter(t=>t.status=='Selesai').length}</b><span>Pesanan selesai</span></div></div>
<div class="grid2"><div class="card"><h3>Penjualan 7 hari</h3><div class="chart">${days.map(d=>`<div><i style="height:${d[1]/mx*100}%" title="${rp(d[1])}"></i>${d[0]}</div>`).join('')}</div></div>
<div class="card"><h3>Menu terlaris</h3>${top.map(t=>`<div class="ci"><div>${esc(t[0])}</div><b>${t[1]}x</b></div>`).join('')||'<p class="empty">Belum ada penjualan hari ini.</p>'}</div></div>
<div class="card" style="margin-top:14px"><h3>Antrian berjalan</h3>${run.map(t=>`<span class="badge ${t.status}" style="font-size:16px;margin-right:6px">${t.q} · ${t.status}</span>`).join('')||'<p class="empty">Tidak ada antrian aktif.</p>'}</div>`};

V.kasir=()=>{const l=S.menu.filter(m=>(ui.cat=='Semua'||m.cat==ui.cat)&&m.name.toLowerCase().includes(ui.q.toLowerCase())),tot=cart.reduce((a,c)=>a+c.price*c.qty,0),kb=(+ui.paid||0)-tot;
return`<h1>Kasir</h1><div class="pos"><div><div class="bar"><input id="q" placeholder="Cari menu…" value="${esc(ui.q)}"><select id="cat">${['Semua',...cats()].map(c=>`<option ${c==ui.cat?'selected':''}>${c}</option>`).join('')}</select></div>
<div class="menus">${l.map(m=>`<div class="mi ${m.ok?'':'off'}" data-act="add" data-id="${m.id}">${m.ok?'':'<span class="tag">Habis</span>'}<div class="ph" ${thumb(m)}>${m.img?'':m.emoji||'🍽️'}</div><div class="t"><b>${esc(m.name)}</b><small>${m.cat}</small><div class="p">${rp(m.price)}</div></div></div>`).join('')||'<p class="empty">Menu tidak ditemukan.</p>'}</div></div>
<div class="card cart" id="cart"><h3>Pesanan</h3>${cart.map(c=>`<div class="ci"><div><b>${esc(c.name)}</b><br><small>${rp(c.price)}</small></div><div class="q"><button class="ghost sm" data-act="dec" data-id="${c.id}">−</button>${c.qty}<button class="ghost sm" data-act="inc" data-id="${c.id}">+</button></div><button class="ghost sm" data-act="del" data-id="${c.id}">✕</button></div>`).join('')||'<p class="empty">Pilih menu di kiri.</p>'}
<label>Nama pelanggan (opsional)</label><input id="cust" value="${esc(ui.cust)}"><label>Catatan</label><input id="note" value="${esc(ui.note)}">
<label>Metode</label><select id="method">${['Tunai','QRIS','Transfer'].map(x=>`<option ${x==ui.method?'selected':''}>${x}</option>`).join('')}</select>
<div class="tot"><span>Total</span><span>${rp(tot)}</span></div><label>Nominal bayar</label><input id="paid" type="number" min="0" value="${ui.paid}">
<div class="tot" style="font-size:16px"><span>Kembalian</span><span id="kb" style="color:${kb<0?'var(--bad)':'var(--acd)'}">${ui.paid===''?'-':rp(kb)}</span></div>
<button class="ac" style="width:100%;padding:12px" data-act="pay">Bayar</button></div></div><div class="cbar"><span><b>${cart.reduce((a,c)=>a+c.qty,0)} item</b> · ${rp(tot)}</span><button class="ac" data-act="gocart">Lihat pesanan</button></div>`};

V.menu=()=>{const l=S.menu.filter(m=>(ui.cat=='Semua'||m.cat==ui.cat)&&m.name.toLowerCase().includes(ui.q.toLowerCase()));
return`<h1>Manajemen Menu</h1><div class="bar"><input id="q" placeholder="Cari menu…" value="${esc(ui.q)}"><select id="cat">${['Semua',...cats()].map(c=>`<option ${c==ui.cat?'selected':''}>${c}</option>`).join('')}</select><button class="ac" data-act="mform">+ Menu baru</button></div>
<div class="card tbl"><table><tr><th></th><th>Nama</th><th>Kategori</th><th>Harga</th><th>Status</th><th></th></tr>${l.map(m=>`<tr><td>${m.img?`<img src="${m.img}" width="40" height="40" style="object-fit:cover;border-radius:8px">`:m.emoji||'🍽️'}</td><td><b>${esc(m.name)}</b><br><small>${esc(m.desc)}</small></td><td>${m.cat}</td><td>${rp(m.price)}</td><td><button class="ghost sm" data-act="tgl" data-id="${m.id}">${m.ok?'Tersedia':'Habis'}</button></td><td><button class="ghost sm" data-act="mform" data-id="${m.id}">Edit</button> <button class="bad sm" data-act="mdel" data-id="${m.id}">Hapus</button></td></tr>`).join('')||'<tr><td colspan=6 class="empty">Belum ada menu.</td></tr>'}</table></div>`};

V.antrian=()=>{const l=todayT().filter(t=>(ui.st=='Semua'||t.status==ui.st)&&t.q.toLowerCase().includes(ui.qq.toLowerCase())).sort((a,b)=>(a.status=='Diproses'?-1:0)-(b.status=='Diproses'?-1:0)||a.q.localeCompare(b.q));
return`<h1>Antrian Pesanan</h1><div class="bar"><input id="qq" placeholder="Cari nomor antrian…" value="${esc(ui.qq)}"><select id="st">${['Semua','Menunggu','Diproses','Selesai','Dibatalkan'].map(x=>`<option ${x==ui.st?'selected':''}>${x}</option>`).join('')}</select></div>
<div class="qs">${l.map(t=>`<div class="card qc ${t.status}"><div style="display:flex;justify-content:space-between"><span class="qn">${t.q}</span><span class="badge ${t.status}">${t.status}</span></div><small>${tm(t.t)}${t.cust?' · '+esc(t.cust):''}</small><div style="margin:8px 0">${t.items.map(i=>`${i.qty}× ${esc(i.name)}`).join('<br>')}${t.note?`<br><i>“${esc(t.note)}”</i>`:''}</div><b>${rp(t.total)}</b><div class="act">${t.status=='Menunggu'?`<button class="ac sm" data-act="st" data-id="${t.id}" data-v="Diproses">Mulai proses</button>`:''}${t.status=='Diproses'?`<button class="ac sm" data-act="st" data-id="${t.id}" data-v="Selesai">Selesaikan</button>`:''}${['Menunggu','Diproses'].includes(t.status)?`<button class="bad sm" data-act="st" data-id="${t.id}" data-v="Dibatalkan">Batalkan</button>`:''}</div></div>`).join('')||'<p class="empty">Tidak ada antrian.</p>'}</div>`};

V.display=()=>{const T=todayT(),c=S.called,proc=T.filter(t=>t.status=='Diproses'),rec=T.filter(t=>t.status!='Dibatalkan').slice(-5).reverse();
return`<div class="tv"><div class="top"><div style="font-size:28px;font-weight:800">${esc(S.cfg.name)}</div><div class="clock" id="clk"></div></div>
<div><h2>Sedang dipanggil</h2><div class="big" id="big">${c&&dstr(c.ts)==today()?c.q:'—'}</div></div>
<div class="side"><div><h2>Sedang diproses</h2>${proc.map(t=>`<span class="chip p">${t.q}</span>`).join('')||'<small>Belum ada</small>'}</div><div><h2>5 antrian terakhir</h2>${rec.map(t=>`<span class="chip">${t.q}</span>`).join('')||'<small>Belum ada</small>'}</div></div></div><button class="btn ghost" data-act="snd">🔊 Aktifkan suara</button>`};

V.riwayat=()=>{const l=S.trx.filter(t=>(t.id+t.q+(t.cust||'')).toLowerCase().includes(ui.hq.toLowerCase())&&(!ui.from||dstr(t.t)>=ui.from)&&(!ui.to||dstr(t.t)<=ui.to)).slice().reverse();
return`<h1>Riwayat Transaksi</h1><div class="bar"><input id="hq" placeholder="Cari transaksi / antrian…" value="${esc(ui.hq)}"><input id="from" type="date" value="${ui.from}"><input id="to" type="date" value="${ui.to}"><button class="ac" data-act="csv">Export CSV</button></div>
<div class="card tbl"><table><tr><th>No. transaksi</th><th>Antrian</th><th>Waktu</th><th>Item</th><th>Total</th><th>Metode</th><th>Status</th><th></th></tr>${l.map(t=>`<tr><td>${t.id}</td><td><b>${t.q}</b></td><td>${new Date(t.t).toLocaleString('id-ID')}</td><td>${t.items.map(i=>`${i.qty}× ${esc(i.name)}`).join('<br>')}<br><small>${t.items.reduce((a,i)=>a+i.qty,0)} item</small></td><td>${rp(t.total)}</td><td>${t.method}</td><td><span class="badge ${t.status}">${t.status=='Dibatalkan'?'Dibatalkan':'Lunas'}</span></td><td><button class="ghost sm" data-act="print" data-id="${t.id}">Struk</button></td></tr>`).join('')||'<tr><td colspan=8 class="empty">Tidak ada transaksi.</td></tr>'}</table></div>`};

V.pengaturan=()=>{const c=S.cfg;return`<h1>Pengaturan</h1><div class="card" style="max-width:480px"><label>Nama usaha</label><input id="c_name" value="${esc(c.name)}"><label>Alamat (opsional)</label><input id="c_addr" value="${esc(c.addr)}"><label>Footer struk</label><input id="c_foot" value="${esc(c.foot)}"><label>Lebar kertas</label><select id="c_paper"><option ${c.paper=='58'?'selected':''}>58</option><option ${c.paper=='80'?'selected':''}>80</option></select><div class="bar" style="margin-top:16px"><button class="ac" data-act="scfg">Simpan</button><button class="bad" data-act="reset">Reset semua data</button></div></div>`};

/* ===== Aksi ===== */
const A={
add(id){const m=S.menu.find(x=>x.id==id);if(!m.ok)return toast('Menu habis');const c=cart.find(x=>x.id==id);c?c.qty++:cart.push({id:m.id,name:m.name,price:m.price,qty:1})},
inc(id){cart.find(x=>x.id==id).qty++},dec(id){const c=cart.find(x=>x.id==id);if(--c.qty<1)cart=cart.filter(x=>x!==c)},del(id){cart=cart.filter(x=>x.id!=id)},
pay(_,ok){const tot=cart.reduce((a,c)=>a+c.price*c.qty,0);if(!cart.length)return toast('Keranjang kosong');if(ui.method=='Tunai'&&(+ui.paid||0)<tot)return toast('Nominal bayar kurang');
if(ui.method=='QRIS'&&!ok){$('#dlg').innerHTML=`<h3 style="text-align:center">Scan QRIS untuk membayar</h3><img src="qris.jpeg" alt="QRIS" style="display:block;max-width:100%;max-height:62vh;margin:8px auto;border-radius:10px"><div class="tot"><span>Total</span><span>${rp(tot)}</span></div><div class="bar"><button class="ac" data-act="payok" style="flex:1">Pembayaran diterima</button><button class="ghost" data-act="close">Batal</button></div>`;$('#dlg').showModal();return}
if(S.seq.d!=today())S.seq={d:today(),n:0};S.seq.n++;const q='A'+String(S.seq.n).padStart(3,'0'),paid=ui.method=='Tunai'?+ui.paid:tot;
const t={id:'TRX-'+today().replace(/-/g,'')+'-'+String(Date.now()).slice(-5),q,t:new Date().toISOString(),items:cart.map(c=>({...c})),note:ui.note,cust:ui.cust,total:tot,paid,change:paid-tot,method:ui.method,status:'Menunggu'};
S.trx.push(t);save();cart=[];ui={...ui,note:'',cust:'',paid:''};toast('Antrian '+q);A.print(t.id,1)},
st(id,v){const t=S.trx.find(x=>x.id==id);t.status=v;if(v=='Diproses')S.called={q:t.q,ts:Date.now()};save()},
tgl(id){const m=S.menu.find(x=>x.id==id);m.ok=!m.ok},
mdel(id){if(confirm('Hapus menu ini?'))S.menu=S.menu.filter(x=>x.id!=id)},
mform(id){const m=S.menu.find(x=>x.id==id)||{name:'',cat:'Makanan',price:'',desc:'',ok:true,img:''};
$('#dlg').innerHTML=`<h3>${id?'Edit':'Tambah'} menu</h3><label>Nama</label><input id="f_name" value="${esc(m.name)}"><label>Kategori</label><input id="f_cat" list="cl" value="${esc(m.cat)}"><datalist id="cl">${cats().map(c=>`<option>${c}`).join('')}</datalist><label>Harga</label><input id="f_price" type="number" min="0" value="${m.price}"><label>Deskripsi</label><textarea id="f_desc">${esc(m.desc)}</textarea><label>Gambar</label><input id="f_img" type="file" accept="image/*"><label>Status</label><select id="f_ok"><option value="1" ${m.ok?'selected':''}>Tersedia</option><option value="0" ${m.ok?'':'selected'}>Habis</option></select><div class="bar" style="margin-top:16px"><button class="ac" data-act="msave" data-id="${id||''}">Simpan</button><button class="ghost" data-act="close">Batal</button></div>`;$('#dlg').showModal()},
async msave(id){const name=$('#f_name').value.trim(),price=+$('#f_price').value;if(!name||price<0||$('#f_price').value==='')return toast('Nama dan harga wajib diisi');
let m=S.menu.find(x=>x.id==id);if(!m){m={id:Date.now(),emoji:'🍽️',img:''};S.menu.push(m)}
Object.assign(m,{name,price,cat:$('#f_cat').value.trim()||'Lainnya',desc:$('#f_desc').value,ok:$('#f_ok').value=='1'});
const f=$('#f_img').files[0];if(f)m.img=await resize(f);save();$('#dlg').close();draw()},
close(){$('#dlg').close()},gocart(){$('#cart').scrollIntoView({behavior:'smooth'})},payok(){$('#dlg').close();A.pay(0,1)},
csv(){const r=[['No Transaksi','Antrian','Waktu','Item','Total','Metode','Status'],...S.trx.map(t=>[t.id,t.q,t.t,t.items.map(i=>i.qty+'x '+i.name).join('; '),t.total,t.method,t.status])];
const b=new Blob(['\ufeff'+r.map(x=>x.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n')],{type:'text/csv'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='transaksi-'+today()+'.csv';a.click()},
print(id,auto){const t=S.trx.find(x=>x.id==id),c=S.cfg;$('#struk').style.setProperty('--w',c.paper+'mm');
$('#struk').innerHTML=`<div style="text-align:center"><b>${esc(c.name)}</b><br>${esc(c.addr)}</div><hr><div>${t.id}<br>${new Date(t.t).toLocaleString('id-ID')}</div><div style="font-size:22px;font-weight:bold;text-align:center">${t.q}</div><hr>${t.items.map(i=>`<div>${esc(i.name)}</div><div class="r"><span>${i.qty} x ${rp(i.price)}</span><span>${rp(i.qty*i.price)}</span></div>`).join('')}<hr><div class="r"><b>Total</b><b>${rp(t.total)}</b></div><div class="r"><span>Bayar (${t.method})</span><span>${rp(t.paid)}</span></div><div class="r"><span>Kembali</span><span>${rp(t.change)}</span></div><hr><div style="text-align:center">${esc(c.foot)}</div>`;setTimeout(()=>print(),60)},
scfg(){S.cfg={name:$('#c_name').value,addr:$('#c_addr').value,foot:$('#c_foot').value,paper:$('#c_paper').value};save();toast('Pengaturan disimpan');draw()},
reset(){if(confirm('Hapus SEMUA data?')){S=seed();save();cart=[];draw()}},
snd(){beep();toast('Suara aktif')}};
function resize(f){return new Promise(r=>{const i=new Image;i.onload=()=>{const k=Math.min(1,400/i.width),c=document.createElement('canvas');c.width=i.width*k;c.height=i.height*k;c.getContext('2d').drawImage(i,0,0,c.width,c.height);r(c.toDataURL('image/jpeg',.8))};i.src=URL.createObjectURL(f)})}

/* ===== Render & event ===== */
function draw(){const r=route(),a=document.activeElement,id=a&&a.id,pos=a&&a.selectionStart;
document.body.classList.toggle('disp',r=='display');document.body.classList.toggle('hascart',r=='kasir');
$('#brand').innerHTML=`${esc(S.cfg.name)}<small>Sistem kasir</small>`;
$('#nav').innerHTML=NAV.map(n=>`<a href="#${n[0]}" class="${n[0]==r?'on':''}" ${n[0]=='display'?'target="_blank" rel="noopener"':''}>${ic(n[2])}<span>${n[1]}</span></a>`).join('')+`<a href="#" id="logout-link">⇥<span>Keluar</span></a>`;
$('#logout-link')?.addEventListener('click',async e=>{e.preventDefault();if(confirm('Keluar dari akun kasir?'))await sb.auth.signOut()});
$('#view').innerHTML=(V[r]||V.dashboard)();
if(id&&$('#'+id)){$('#'+id).focus();try{$('#'+id).setSelectionRange(pos,pos)}catch{}}
if(r=='display')tick(),checkCall()}
function tick(){const e=$('#clk');if(e)e.textContent=new Date().toLocaleTimeString('id-ID')}
function checkCall(){const c=S.called;if(c&&c.ts!=lastCall){lastCall=c.ts;const b=$('#big');b&&(b.classList.remove('pop'),void b.offsetWidth,b.classList.add('pop'));beep()}}
setInterval(tick,1000);
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(!b)return;const f=A[b.dataset.act];if(!f)return;
if(b.dataset.act=='st'){f(b.dataset.id,b.dataset.v)}else f(b.dataset.id);if(!['mform','msave','close','print','csv','snd'].includes(b.dataset.act))save();if(!['mform','msave','close','gocart'].includes(b.dataset.act))draw()});
document.addEventListener('input',e=>{if(e.target.id=='paid'){ui.paid=e.target.value;const tot=cart.reduce((a,c)=>a+c.price*c.qty,0),kb=(+ui.paid||0)-tot,el=$('#kb');if(el){el.textContent=ui.paid===''?'-':rp(kb);el.style.color=kb<0?'var(--bad)':'var(--acd)'}return}
const k={q:'q',qq:'qq',hq:'hq',cust:'cust',note:'note',paid:'paid',from:'from',to:'to',cat:'cat',st:'st',method:'method'}[e.target.id];if(k){ui[k]=e.target.value;draw()}});
addEventListener('hashchange',draw);
addEventListener('storage',e=>{if(e.key==KEY){S=load();draw()}});
initAuth();


