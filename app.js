// Pembukuan RKU - aplikasi web tahap 1 (invoice, penerimaan pembayaran, piutang)
// Semua tulis data lewat fungsi database (RPC) -> jurnal, stok, nomor otomatis & atomik.
{
const C = window.RKU_CONFIG;
const sb = supabase.createClient(C.url, C.key);
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2 = x => Math.round((Number(x) || 0) * 100 + Number.EPSILON * 100) / 100;
const rp = n => (Number(n) || 0).toLocaleString('id-ID', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const num = s => { let t = String(s ?? '').trim().replace(/\s|Rp/gi, '');
  if (/^-?\d+\.\d{1,2}$/.test(t)) return Number(t);            // 1234.56 (titik desimal)
  t = t.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, ''); return t === '' ? 0 : Number(t); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const addDays = (s, n) => { const [y,m,d] = s.split('-').map(Number); const t = new Date(y, m-1, d+n); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; };
const fdate = s => { if (!s) return ''; const [y,m,d] = s.split('-'); return `${d}/${m}/${y}`; };
let me = null, cache = {};
const can0 = r => !!me && (me.role === r || (me.extra_roles || []).includes(r));
const can = (...r) => !!me && (me.role === 'admin' || r.includes(me.role) || (me.extra_roles || []).some(x => r.includes(x)));

function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', err ? 7000 : 3500); }
function errMsg(e) { return (e && (e.message || e.error_description)) || String(e); }

async function fetchAll(q) { // ambil semua baris (lewati batas 1000)
  let out = [], from = 0, size = 1000;
  for (;;) { const { data, error } = await q().range(from, from + size - 1); if (error) throw error; out = out.concat(data); if (data.length < size) break; from += size; }
  return out;
}
async function customers() { return cache.cust ??= await fetchAll(() => sb.from('contact').select('id,name,company,address,npwp,terms_days,cust_no,phone,email').eq('kind', 'customer').eq('is_active', true).order('name')); }
async function items() { return cache.items ??= await fetchAll(() => sb.from('v_item_stock').select('id,sku,description,kind,sales_price,avg_cost,qty_on_hand,purchase_cost,uom').eq('is_active', true).order('sku')); }
async function banks() { return cache.banks ??= (await sb.from('account').select('id,full_name').eq('type', 'Bank').eq('is_active', true).order('full_name')).data || []; }

// ---------------- autocomplete ----------------
function autocomplete(input, getList, render, onPick, onNew) {
  let box = null, idx = -1, list = [];
  // daftar pilihan menempel di body (position:fixed) supaya tidak terpotong tabel/scroll yang pendek
  const place = () => { if (!box) return; const r = input.getBoundingClientRect(), vh = window.innerHeight, below = vh - r.bottom - 8, above = r.top - 8;
    const w = Math.max(r.width, Math.min(520, window.innerWidth - 16)); box.style.width = w + 'px'; box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    if (below >= 180 || below >= above) { box.style.top = (r.bottom + 2) + 'px'; box.style.bottom = ''; box.style.maxHeight = Math.max(160, Math.min(420, below)) + 'px'; }
    else { box.style.top = ''; box.style.bottom = (vh - r.top + 2) + 'px'; box.style.maxHeight = Math.min(420, above) + 'px'; } };
  const close = () => { box?.remove(); box = null; idx = -1; window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  input.addEventListener('input', async () => {
    const q = input.value.trim().toLowerCase(); input.dataset.id = '';
    if (q.length < 2) return close();
    const words = q.split(/\s+/);
    list = (await getList()).filter(x => words.every(w => render(x).text.toLowerCase().includes(w))).slice(0, 30);
    close(); box = document.createElement('div'); box.className = 'ac-list';
    box.innerHTML = (list.length ? list.map((x, i) => `<div data-i="${i}">${esc(render(x).main)}<small>${esc(render(x).sub)}</small></div>`).join('') : '<div class="muted">Tidak ditemukan</div>')
      + (onNew ? `<div data-new="1" style="color:var(--pri);font-weight:600">+ Buat baru: "${esc(input.value.trim())}"</div>` : '');
    box.addEventListener('mousedown', e => { if (e.target.closest('[data-new]')) { e.preventDefault(); const t = input.value.trim(); close(); onNew(t); return; }
      const d = e.target.closest('[data-i]'); if (d) { e.preventDefault(); pick(+d.dataset.i); } });
    document.body.appendChild(box); place(); window.addEventListener('scroll', place, true); window.addEventListener('resize', place);
  });
  input.addEventListener('keydown', e => {
    if (!box) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, Math.min(list.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1))); [...box.children].forEach((c, i) => c.classList.toggle('on', i === idx)); box.children[idx]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); pick(idx); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  function pick(i) { const x = list[i]; input.value = render(x).main; input.dataset.id = x.id; close(); onPick(x); }
}

// ---------------- login ----------------
async function viewLogin() {
  $('#nav').hidden = true; $('#who').innerHTML = '';
  app.innerHTML = `<div class="login card"><h1>Masuk</h1><p class="muted">Pembukuan ${esc(C.company)}</p>
  <form id="f"><label>Email<input id="em" type="email" autocomplete="username" required></label>
  <label>Password<input id="pw" type="password" autocomplete="current-password" required></label>
  <button class="pri" id="go">Masuk</button></form></div>`;
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); $('#go').disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $('#em').value.trim(), password: $('#pw').value });
    $('#go').disabled = false;
    if (error) return toast('Login gagal: ' + errMsg(error), 1);
    await boot();
  });
}
async function changePassword() {
  app.innerHTML = `<div class="login card"><h1>Ganti password</h1><form id="f">
  <label>Password baru (min. 8 karakter)<input id="p1" type="password" minlength="8" autocomplete="new-password" required></label>
  <label>Ulangi<input id="p2" type="password" minlength="8" autocomplete="new-password" required></label>
  <button class="pri">Simpan</button></form></div>`;
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); if ($('#p1').value !== $('#p2').value) return toast('Password tidak sama', 1);
    const { error } = await sb.auth.updateUser({ password: $('#p1').value });
    if (error) return toast(errMsg(error), 1); toast('Password diganti'); location.hash = '#piutang';
  });
}

// ---------------- piutang (dashboard) ----------------
async function viewPiutang() {
  app.innerHTML = `<h1>Piutang usaha</h1><div class="kpis" id="k"></div>
  <div class="bar"><label>Cari customer<input id="q" placeholder="nama customer"></label></div>
  <div class="scroll card" style="padding:0"><table><thead id="th"><tr><th data-k="customer">Customer</th><th class="num" data-k="saldo_piutang">Saldo piutang</th><th class="num" data-k="belum_jatuh_tempo">Belum jatuh tempo</th><th class="num" data-k="d1_30">1–30 hr</th><th class="num" data-k="d31_60">31–60</th><th class="num" data-k="d61_90">61–90</th><th class="num" data-k="d90plus">&gt; 90 hr</th><th class="num" data-k="jml_invoice">Inv. terbuka</th></tr></thead><tbody id="tb"><tr><td colspan="8" class="muted">Memuat…</td></tr></tbody></table></div>
  <p class="muted" style="font-size:13px">Umur dihitung dari tanggal jatuh tempo invoice. Saldo piutang = buku besar per customer (termasuk saldo awal dari QuickBooks dan uang muka).</p>`;
  const { data, error } = await sb.from('v_ar_aging').select('*').order('saldo_piutang', { ascending: false });
  if (error) return toast(errMsg(error), 1);
  const s = k => data.reduce((a, r) => a + Number(r[k]), 0);
  $('#k').innerHTML = [['Total piutang', s('saldo_piutang')], ['Belum jatuh tempo', s('belum_jatuh_tempo')], ['Lewat 1–60 hari', s('d1_30') + s('d31_60')], ['Lewat > 60 hari', s('d61_90') + s('d90plus')]]
    .map(([l, v]) => `<div class="card kpi"><div class="l">${l}</div><div class="v">Rp ${rp(v)}</div></div>`).join('');
  const draw = () => {
    const q = $('#q').value.toLowerCase();
    $('#tb').innerHTML = data.filter(r => r.customer.toLowerCase().includes(q)).map(r => `<tr class="click" data-c="${r.customer_id}"><td>${esc(r.customer)}</td><td class="num"><b>${rp(r.saldo_piutang)}</b></td><td class="num">${rp(r.belum_jatuh_tempo)}</td><td class="num">${rp(r.d1_30)}</td><td class="num">${rp(r.d31_60)}</td><td class="num">${rp(r.d61_90)}</td><td class="num">${rp(r.d90plus)}</td><td class="num">${r.jml_invoice}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Tidak ada data</td></tr>';
  };
  sortable($('#th'), data, draw, { k: 'saldo_piutang', dir: -1 });
  draw(); $('#q').addEventListener('input', draw);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-c]'); if (tr) location.hash = '#invoice-c' + tr.dataset.c; });
}

// ---------------- daftar invoice ----------------
// ---------------- invoice: tab Customer (seperti Customer Center QB) & Transaksi ----------------
const invTabs = t => `<div class="tabs no-print"><button type="button" data-tab="cust" class="${t === 'cust' ? 'on' : ''}">Customer</button><button type="button" data-tab="trx" class="${t === 'trx' ? 'on' : ''}">Transaksi</button></div>`;
const bindInvTabs = () => app.querySelectorAll('.tabs [data-tab]').forEach(b => b.onclick = () => { localStorage.setItem('invTab', b.dataset.tab); location.hash === '#invoice' ? viewInvoices() : (location.hash = '#invoice'); });
async function viewCustCenter(selId) {
  app.innerHTML = `<h1>Invoice penjualan</h1>${invTabs('cust')}
  <div class="cc">
    <div class="card cc-left" style="padding:10px">
      <div style="display:flex;gap:6px;margin-bottom:6px"><select id="ccv" style="flex:0 0 auto"><option value="all">Customer aktif</option><option value="bal">Ada saldo piutang</option></select><input id="ccq" type="search" placeholder="cari nama" style="flex:1;min-width:0"></div>
      <div class="cc-list"><table><thead id="ccth"><tr><th data-k="name">Nama</th><th class="num" data-k="bal">Saldo</th></tr></thead><tbody id="cctb"><tr><td colspan="2" class="muted">Memuat…</td></tr></tbody></table></div>
      <p class="muted" id="cccnt" style="font-size:12px;margin:6px 0 0"></p>
    </div>
    <div class="cc-right">
      <div class="card" id="ccinfo"><p class="muted">Pilih customer di sebelah kiri.</p></div>
      <div class="card" style="margin-top:12px">
        <div class="bar" style="margin:0 0 8px"><label>Status<select id="ccs"><option value="">Semua</option><option value="open">Belum lunas</option><option value="paid">Lunas</option></select></label>
          <label>Tanggal<select id="ccd"><option value="">Semua</option><option value="y0">Tahun ini</option><option value="y1">Tahun lalu</option><option value="d90">90 hari terakhir</option><option value="rg">Rentang…</option></select></label>
          <label id="ccrg" style="display:none">Dari<input id="ccd1" type="date"></label><label id="ccrg2" style="display:none">Sampai<input id="ccd2" type="date"></label>
          <button class="pri" id="ccnew" hidden>+ Invoice baru</button></div>
        <div class="scroll"><table><thead id="ccith"><tr><th data-k="inv_no">No. invoice</th><th data-k="inv_date">Tanggal</th><th data-k="due_date">Jatuh tempo</th><th class="num" data-k="days_overdue">Umur</th><th class="num" data-k="total">Jumlah</th><th class="num" data-k="balance">Sisa</th><th>Status</th></tr></thead><tbody id="ccitb"></tbody></table></div>
        <p class="muted" id="ccicnt" style="font-size:13px"></p>
      </div>
    </div>
  </div>`;
  bindInvTabs();
  const [cs, { data: ag }] = await Promise.all([customers(), sb.from('v_ar_aging').select('customer_id,saldo_piutang')]);
  const bal = new Map((ag || []).map(r => [r.customer_id, Number(r.saldo_piutang)]));
  const all = cs.map(c => ({ ...c, bal: bal.get(c.id) || 0 }));
  let cur = null, inv = [];
  const drawList = () => {
    const q = $('#ccq').value.trim().toLowerCase().split(/\s+/).filter(Boolean), v = $('#ccv').value;
    const rows = all.filter(c => (v !== 'bal' || Math.abs(c.bal) >= 0.01) && q.every(w => c.name.toLowerCase().includes(w)));
    $('#cctb').innerHTML = rows.slice(0, 1500).map(c => `<tr class="click${cur?.id === c.id ? ' sel' : ''}" data-c="${c.id}"><td>${esc(c.name)}</td><td class="num">${rp(c.bal)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">Tidak ada</td></tr>';
    $('#cccnt').textContent = `${rows.length} customer` + (rows.length > 1500 ? ' (1500 pertama ditampilkan, persempit pencarian)' : '');
  };
  sortable($('#ccth'), all, drawList, { k: 'name', dir: 1 }); drawList();
  ['ccq', 'ccv'].forEach(i => $('#' + i).addEventListener('input', drawList));
  const dateRange = () => { const v = $('#ccd').value, y = new Date().getFullYear();
    $('#ccrg').style.display = $('#ccrg2').style.display = v === 'rg' ? '' : 'none';
    if (v === 'y0') return [`${y}-01-01`, `${y}-12-31`]; if (v === 'y1') return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    if (v === 'd90') return [addDays(today(), -90), null]; if (v === 'rg') return [$('#ccd1').value || null, $('#ccd2').value || null]; return [null, null]; };
  const so = { k: 'inv_date', dir: -1 };
  const drawInv = () => {
    $('#ccitb').innerHTML = inv.map(r => { const late = r.status === 'open' && r.days_overdue > 0;
      return `<tr class="click" data-k="${r.archive ? 'q' + esc(r.key.slice(1)) : r.id}"><td><b>${esc(r.inv_no || '(tanpa no.)')}</b>${r.archive ? ' <span class="pill p-void">arsip QB</span>' : r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.inv_date)}</td><td>${fdate(r.due_date)}</td>
        <td class="num">${late ? `<span class="pill p-late">+${r.days_overdue} hr</span>` : ''}</td><td class="num">${rp(r.total)}</td><td class="num">${rp(r.balance)}</td><td><span class="pill p-${r.status}">${{ open: 'Belum lunas', paid: 'Lunas', void: 'Batal' }[r.status] || r.status}</span></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Tidak ada invoice</td></tr>';
    const t = inv.filter(r => r.status !== 'void').reduce((a, r) => (a.t += Number(r.total || 0), a.b += Number(r.balance || 0), a), { t: 0, b: 0 });
    $('#ccicnt').textContent = `${inv.length} invoice · jumlah Rp ${rp(t.t)} · sisa Rp ${rp(t.b)}` + (inv.length >= 500 ? ' (500 terbaru — persempit tanggal)' : '');
  };
  const loadInv = async () => {
    if (!cur) return; const [d1, d2] = dateRange();
    let q = sb.from('v_invoice_all').select('*').or(`customer_id.eq.${cur.id},and(archive.eq.true,customer.eq."${cur.name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`);
    if ($('#ccs').value) q = q.eq('status', $('#ccs').value); if (d1) q = q.gte('inv_date', d1); if (d2) q = q.lte('inv_date', d2);
    const { data, error } = await q.order(so.k, { ascending: so.dir > 0, nullsFirst: false }).order('inv_no', { ascending: false }).limit(500);
    if (error) return toast(errMsg(error), 1); inv = data; drawInv(); };
  serverSort($('#ccith'), so, loadInv);
  const pick = async id => {
    cur = all.find(c => c.id === id); if (!cur) return; localStorage.setItem('ccSel', id); drawList();
    $('#ccnew').hidden = !can('sales', 'finance');
    const { data: c } = await sb.from('contact').select('id,name,company,address,address_store,npwp,tax_id_type,nik,nik_name,phone,email,terms_days,cust_no').eq('id', id).single();
    const row = (k, v) => v ? `<div style="display:flex;gap:10px;padding:2px 0"><span class="muted" style="min-width:120px">${k}</span><span style="white-space:pre-line">${esc(v)}</span></div>` : '';
    $('#ccinfo').innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h2 style="margin:0">${esc(c.name)}</h2>
        <div style="display:flex;gap:6px">${can('sales', 'finance', 'penawaran') ? '<button id="cced">✎ Edit customer</button>' : ''}</div></div>
      <div class="grid2" style="margin-top:8px"><div>${row('Customer No', c.cust_no)}${row('Perusahaan', c.company && c.company !== c.name ? c.company : '')}${row('Telepon', c.phone)}${row('Email', c.email)}${row('Termin', c.terms_days != null ? c.terms_days + ' hari' : '')}
        ${c.tax_id_type === 'nik' ? row('NIK', fmtTaxId(c.nik) + (c.nik_name ? ' a.n. ' + c.nik_name : '')) : row('NPWP', fmtTaxId(c.npwp))}</div>
        <div>${row('Alamat NPWP', c.address && c.address !== c.name ? c.address : '')}${row('Alamat toko', c.address_store)}
        <div style="display:flex;gap:10px;padding:2px 0"><span class="muted" style="min-width:120px">Saldo piutang</span><b>Rp ${rp(cur.bal)}</b></div></div></div>`;
    $('#cced')?.addEventListener('click', () => editCustomer(id, () => { cache.cust = null; viewCustCenter(id); }));
    loadInv();
  };
  $('#cctb').addEventListener('click', e => { const tr = e.target.closest('[data-c]'); if (tr) pick(+tr.dataset.c); });
  ['ccs', 'ccd', 'ccd1', 'ccd2'].forEach(i => $('#' + i).addEventListener('change', loadInv));
  $('#ccitb').addEventListener('click', e => { const tr = e.target.closest('[data-k]'); if (tr) location.hash = tr.dataset.k[0] === 'q' ? '#qb-' + tr.dataset.k.slice(1) : '#inv-' + tr.dataset.k; });
  $('#ccnew').onclick = () => { window.__preCust = cur?.id; location.hash = '#invoice-baru'; };
  const first = selId || +localStorage.getItem('ccSel') || 0;
  if (first && all.some(c => c.id === first)) { pick(first); setTimeout(() => app.querySelector('#cctb tr.sel')?.scrollIntoView({ block: 'center' }), 50); }
}
async function viewInvoices(customerId) {
  if (customerId || (localStorage.getItem('invTab') || 'trx') === 'cust') return viewCustCenter(customerId);
  app.innerHTML = `<h1>Invoice penjualan</h1>${invTabs('trx')}
  <div class="bar"><label>Cari (no / customer / PO / proyek / sales / barang)<input id="q" type="search" placeholder="mis. wiring, ATS 547, 0001"></label>
  <label>Status<select id="st"><option value="open">Belum lunas</option><option value="paid">Lunas</option><option value="void">Batal</option><option value="">Semua (+ arsip QB)</option></select></label>
  <label>Dari tanggal<input id="d1" type="date"></label><label>Sampai tanggal<input id="d2" type="date"></label>
  <button class="pri" onclick="location.hash='#invoice-baru'">+ Invoice baru</button><a class="btn" href="#jual-item">Penjualan per item</a></div>
  <div class="scroll card" style="padding:0"><table><thead id="th"><tr><th data-k="inv_no">No. invoice</th><th data-k="inv_date">Tanggal</th><th data-k="customer">Customer</th><th data-k="due_date">Jatuh tempo</th><th class="num" data-k="total">Total</th><th class="num" data-k="balance">Sisa</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div><p class="muted" id="cnt"></p>`;
  let t; const so = { k: 'inv_date', dir: -1 };
  const load = async () => {
    let q = sb.from('v_invoice_all').select('*').order(so.k, { ascending: so.dir > 0, nullsFirst: false });
    if (so.k !== 'inv_date') q = q.order('inv_date', { ascending: false });
    q = q.order('inv_no', { ascending: false }).limit(300);
    if ($('#st').value) q = q.eq('status', $('#st').value);
    if ($('#d1').value) q = q.gte('inv_date', $('#d1').value);
    if ($('#d2').value) q = q.lte('inv_date', $('#d2').value);
    if (customerId) q = q.eq('customer_id', customerId);
    for (const w of $('#q').value.replace(/[,()%*]/g, ' ').trim().split(/\s+/).filter(Boolean))   // tiap kata harus ada di salah satu kolom (termasuk nama barang)
      q = q.or(['inv_no', 'customer', 'po_customer', 'project_name', 'sales_name', 'lines_text'].map(c => `${c}.ilike.%${w}%`).join(','));
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => { const late = r.status === 'open' && r.days_overdue > 0;
      return `<tr class="click" data-k="${r.archive ? 'q' + esc(r.key.slice(1)) : r.id}"><td><b>${esc(r.inv_no || '(tanpa no.)')}</b>${r.archive ? ' <span class="pill p-void">arsip QB</span>' : r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.inv_date)}</td><td>${esc(r.customer)}${r.project_name || r.sales_name ? `<br><small class="muted">${esc([r.project_name, r.sales_name && 'Sales: ' + r.sales_name].filter(Boolean).join(' · '))}</small>` : ''}</td><td>${fdate(r.due_date)}${late ? ` <span class="pill p-late">+${r.days_overdue} hr</span>` : ''}</td><td class="num">${rp(r.total)}</td><td class="num">${rp(r.balance)}</td><td><span class="pill p-${r.status}">${{open:'Belum lunas',paid:'Lunas',void:'Batal'}[r.status] || r.status}</span></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Tidak ada invoice</td></tr>';
    const tot = data.reduce((x, r) => x + Number(r.total || 0), 0);
    $('#cnt').textContent = (data.length >= 300 ? 'Menampilkan 300 baris pertama sesuai urutan — persempit tanggal/pencarian.' : `${data.length} invoice · total Rp ${rp(tot)}`) + (customerId ? ' (difilter per customer)' : '');
  };
  serverSort($('#th'), so, load);
  ['st', 'd1', 'd2'].forEach(i => $('#' + i).addEventListener('change', load));
  if (window.__preSearch) { $('#q').value = window.__preSearch; $('#st').value = ''; window.__preSearch = null; }
  $('#q').addEventListener('input', () => { if ($('#q').value.trim() && $('#st').value === 'open') $('#st').value = ''; clearTimeout(t); t = setTimeout(load, 300); });
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-k]'); if (tr) location.hash = tr.dataset.k[0] === 'q' ? '#qb-' + tr.dataset.k.slice(1) : '#inv-' + tr.dataset.k; });
  bindInvTabs();
  load();
}

// ---------------- invoice baru ----------------
async function viewNewInvoice(editId, fromPo, arch) {
  if (!arch) document.getElementById('archcss')?.remove();
  if (!can('sales', 'finance')) { app.innerHTML = '<p class="pad">Peran Anda tidak bisa membuat invoice.</p>'; return; }
  const d0 = today();
  app.innerHTML = `<h1 id="ttl">Invoice baru</h1><form id="f" class="card" autocomplete="off">
  <div class="grid2">
    <label>No. invoice<input id="invno" placeholder="kosongkan = otomatis INV/RKU/…"><small class="muted" id="lastno"></small></label>
    <label>Customer<div class="ac"><input id="cust" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
    <label>Tanggal invoice<input id="d" type="date" value="${d0}" required></label>
    <label>Jatuh tempo (hari)<input id="terms" type="number" min="0" value="30"></label>
    <label>No. PO customer<input id="po"></label>
    <label>Pengirim<input id="shp" placeholder="mis. kurir / ekspedisi / diambil"></label>
    <label>Syarat<input id="tt" placeholder="kosong = otomatis (CBD / n hari)"></label>
    <label>Nama proyek<input id="proj" list="projlist" placeholder="mis. Genset RS Medika 500 kVA"><datalist id="projlist"></datalist></label>
    <label>Sales<input id="sales" list="saleslist" value="${esc(can0('sales') ? (me.full_name || me.username) : '')}"><datalist id="saleslist"></datalist></label>
  </div>
  <p style="margin:8px 0"><button type="button" id="newc">+ Customer baru</button> <button type="button" id="edc" title="Tambah/ubah alamat, NPWP, Customer No">✎ Edit data customer</button></p>
  <h2>Barang / jasa</h2>
  <div class="scroll"><table class="lines"><thead><tr><th style="min-width:260px">Item (kosongkan untuk jasa)</th><th style="min-width:200px">Deskripsi</th><th class="num">Qty</th><th class="num">Harga satuan (Rp)</th><th class="num" title="Diskon per baris dalam persen">Disk %</th><th class="num">Jumlah</th><th class="num" title="Otomatis: Jumlah × 11/12 (baris kena PPN). Tidak dicetak.">DPP Nilai Lain</th><th title="Baris ini tidak dikenai PPN (mis. ongkir)">Tanpa PPN</th><th title="Baris jasa yang dipotong PPh 23 (2%)">PPh 23</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
  <p><button type="button" id="add">+ Baris</button> <button type="button" id="addn" title="Baris teks saja: tidak masuk stok, tidak masuk pembukuan">+ Catatan</button> <button type="button" id="newit" title="Barang/jasa yang belum ada di daftar item">+ Item baru</button></p>
  <div class="grid2"><div>
    <label><span><input type="checkbox" id="ppn" checked style="min-height:auto"> Kena PPN 11%</span></label>
    <label><span><input type="checkbox" id="pph" style="min-height:auto"> Dipotong PPh 23 (2% × baris yang dicentang di kolom <b>PPh 23</b>)</span></label>
    <label>Diskon (Rp)<input id="disc" inputmode="numeric" value="0"></label>
    <label>Ongkir (Rp) <small class="muted">— di bawah TOTAL, tanpa PPN</small><input id="ship" inputmode="numeric" value="0"></label>
    <label>Jenis tagihan<select id="mode"><option value="full">Penuh</option><option value="dp">DP (uang muka)</option><option value="pelunasan">Pelunasan (setelah DP)</option></select></label>
    <div id="dpbox" hidden class="grid2" style="gap:8px"><label>DP (%)<input id="dpp" inputmode="decimal" value="50"></label><label>atau nominal DP (Rp)<input id="dpa" inputmode="numeric" placeholder="kosong = pakai %"></label></div>
    <div id="plbox" hidden><label>Invoice DP yang dilunasi<select id="dpi"><option value="">— pilih customer dulu —</option></select></label><button type="button" id="dpcopy">Salin baris dari invoice DP</button></div>
    <label>Catatan<textarea id="memo" rows="2"></textarea></label></div>
    <div class="tot" id="tot"></div></div>
  <p class="right"><button class="pri" id="save">Simpan invoice</button></p></form>
  <div id="dlg"></div>`;
  const tb = $('#ln'); let poTotal = null, archOrig = null, lastGrand = 0;
  const addComp = (tr, c = {}) => {
    const cr = document.createElement('tr');
    cr.innerHTML = `<td><div class="ac"><input class="cit" placeholder="SKU stok"></div></td><td><input class="cds" placeholder="deskripsi"></td><td><input class="cq num" inputmode="decimal" style="width:80px" value="${c.qty != null ? String(Number(c.qty)).replace('.', ',') : 1}"></td><td class="muted cst"></td><td class="num ccv"></td><td><button type="button" class="danger crm" aria-label="hapus komponen">✕</button></td>`;
    $('.cl', tr._sub).appendChild(cr);
    const hp0 = c.hpp ?? c.cost_at_sale ?? c.unit_cost; if (hp0 != null) cr.dataset.hpp = Number(hp0);
    else if (c.item_id || c.sku) items().then(its => { const x = its.find(y => c.item_id ? y.id === c.item_id : String(y.sku).toUpperCase() === String(c.sku).toUpperCase()); if (x && cr.dataset.hpp == null) { cr.dataset.hpp = Number(x.avg_cost || 0); $('.cst', cr).textContent = `stok ${rp(x.qty_on_hand)} · HPP ${rp(x.avg_cost)}`; rk(tr); } });
    $('.cq', cr).addEventListener('input', () => calc());
    autocomplete($('.cit', cr), items, x => ({ main: x.sku, sub: `${x.description || ''} · stok ${rp(x.qty_on_hand)} · HPP ${rp(x.avg_cost)}`, text: x.sku + ' ' + (x.description || '') }), x => {
      if (!$('.cds', cr).value) $('.cds', cr).value = x.description || x.sku; $('.cst', cr).textContent = `stok ${rp(x.qty_on_hand)} · HPP ${rp(x.avg_cost)}`; cr.dataset.hpp = Number(x.avg_cost || 0); calc(); });
    if (c.item_id) $('.cit', cr).dataset.id = c.item_id; if (c.sku) $('.cit', cr).value = c.sku;
    $('.cds', cr).value = c.description || '';
    $('.crm', cr).onclick = () => { cr.remove(); cnt(tr); calc(); }; cnt(tr); rk(tr);
  };
  // perakitan: total biaya komponen (qty × HPP) dan selisih terhadap harga jual baris (termasuk PPN)
  const rkLine = tr => { const a = r2(num($('.q', tr).value.replace('.', ',')) * num($('.p', tr).value) * (1 - Math.min(100, Math.max(0, num($('.dc', tr).value.replace('.', ',')))) / 100));
    return $('#ppn').checked && !$('.np', tr).checked ? R0(a * 1.11) : a; };
  const rk = tr => { if (!tr._sub) return { cost: 0, n: 0, sale: 0 }; let cost = 0, n = 0;
    for (const cr of $('.cl', tr._sub).rows) { const q = num($('.cq', cr).value.replace('.', ',')), h = Number(cr.dataset.hpp || 0), v = r2(q * h); cost += v; n++; $('.ccv', cr).textContent = cr.dataset.hpp != null ? rp(v) : '?'; }
    cost = r2(cost); const sale = rkLine(tr), df = r2(sale - cost);
    $('.rkc', tr).innerHTML = n ? `<span title="Total biaya perakitan">Rp ${rp(cost)}</span><br><span style="color:${df < 0 ? 'var(--bad)' : 'var(--ok,#16a34a)'}" title="Penjualan (incl. PPN) − biaya perakitan">± ${rp(df)}</span>` : '';
    $('.rkt', tr._sub).innerHTML = n ? `<b>Total biaya perakitan: Rp ${rp(cost)}</b> · Penjualan baris ini${$('#ppn').checked && !$('.np', tr).checked ? ' (incl. PPN)' : ''}: Rp ${rp(sale)} · <b style="color:${df < 0 ? 'var(--bad)' : 'var(--ok,#16a34a)'}">Selisih: Rp ${rp(df)}${sale ? ` (${(df / sale * 100).toFixed(1).replace('.', ',')}%)` : ''}</b>` : '';
    return { cost, n, sale }; };
  const cnt = tr => { const n = $('.cl', tr._sub).rows.length; $('.cb', tr).textContent = n ? `📦 ${n}` : '📦'; $('.cb', tr).title = n ? `${n} komponen (stok keluar) — klik untuk lihat` : 'Tambah rincian komponen yang keluar dari stok'; };
  const addNote = (pre = {}) => {
    const tr = document.createElement('tr'); tr.className = 'nt';
    tr.innerHTML = `<td colspan="9" style="background:#fffbe6"><div style="display:flex;gap:8px;align-items:center"><span title="Catatan">📝</span><input class="nd" style="flex:1" placeholder="Catatan (mis. SN, garansi, termin) — tidak masuk stok / pembukuan"><label style="flex-direction:row;align-items:center;gap:4px;white-space:nowrap;font-size:13px"><input type="checkbox" class="nh" style="min-height:auto"> jangan dicetak</label></div></td><td><button type="button" class="danger rm" aria-label="hapus catatan">✕</button></td>`;
    tb.appendChild(tr); $('.nd', tr).value = pre.description || ''; $('.nh', tr).checked = !!pre.note_hidden;
    $('.rm', tr).onclick = () => tr.remove(); if (!pre.description) $('.nd', tr).focus();
  };
  const addLine = (pre) => {
    const tr = document.createElement('tr'); tr.className = 'ln';
    tr.innerHTML = `<td><div class="ac"><input class="it" placeholder="SKU / nama"></div><small class="muted st"></small></td><td><input class="ds"></td><td><div style="display:flex;gap:4px;align-items:center"><input class="q num" inputmode="decimal" value="1"><select class="um" style="width:84px;min-width:84px" title="Satuan">${uomOpts('PCS')}</select></div></td><td><input class="p num" inputmode="numeric" value="0"></td><td><input class="dc num" inputmode="decimal" value="" placeholder="-" style="width:60px"></td><td class="num"><input class="am num" inputmode="numeric" value="0" style="width:140px" title="Bisa diisi langsung — harga satuan dihitung otomatis (jumlah ÷ qty)"></td><td class="num dn muted" title="Jumlah × 11/12 — tidak dicetak">-</td><td style="text-align:center;white-space:nowrap"><input type="checkbox" class="np" style="min-height:auto" title="Tanpa PPN"></td><td class="c"><input type="checkbox" class="sv" style="min-height:auto" title="Jasa — dipotong PPh 23"></td><td style="white-space:nowrap"><button type="button" class="cb">📦</button> <button type="button" class="danger rm" aria-label="hapus baris">✕</button><div class="rkc num" style="font-size:12px;line-height:1.3"></div></td>`;
    tb.appendChild(tr);
    const sub = document.createElement('tr'); sub.className = 'sub'; sub.hidden = true;
    sub.innerHTML = `<td colspan="10" style="background:var(--pri2);padding:8px 12px"><b>Rincian perakitan / barang keluar dari stok</b> <span class="muted">${arch ? '(tidak tercetak; arsip QB: hanya hitungan biaya perakitan, stok tidak berubah)' : '(tidak tercetak; harga 0, dipakai untuk stok &amp; HPP)'}</span>
      <table style="margin-top:6px"><thead><tr><th style="min-width:240px">Item stok</th><th style="min-width:220px">Deskripsi</th><th class="num">Qty total</th><th></th><th class="num">Biaya (qty × HPP)</th><th></th></tr></thead><tbody class="cl"></tbody></table>
      <button type="button" class="ca">+ Komponen</button><div class="rkt" style="margin-top:6px"></div></td>`;
    tr.after(sub); tr._sub = sub;
    $('.cb', tr).onclick = () => { sub.hidden = !sub.hidden; if (!sub.hidden && !$('.cl', sub).rows.length) addComp(tr); };
    $('.ca', sub).onclick = () => addComp(tr);
    (pre?.components || []).forEach(c => addComp(tr, c)); cnt(tr);
    autocomplete($('.it', tr), items, x => ({ main: x.sku, sub: `${x.description || ''} · stok ${rp(x.qty_on_hand)} · harga ${rp(x.sales_price)}`, text: x.sku + ' ' + (x.description || '') }), x => {
      $('.ds', tr).value = x.description || x.sku; if (x.sales_price > 0) $('.p', tr).value = rp(x.sales_price);
      $('.st', tr).textContent = x.kind === 'inventory' ? `Stok: ${rp(x.qty_on_hand)}` + (x.qty_on_hand <= 0 ? ' ⚠ stok kosong/minus' : '') : '';
      setUom($('.um', tr), x.uom || (x.kind === 'service' ? 'LOT' : 'PCS'));
      if (!tr.dataset.svManual) $('.sv', tr).checked = x.kind === 'service' || (x.kind !== 'inventory' && JASA_RE.test(x.sku + ' ' + (x.description || ''))); calc();
    });
    if (pre) { if (pre.item_id) { $('.it', tr).dataset.id = pre.item_id; $('.it', tr).value = pre.sku || ''; }
      $('.ds', tr).value = pre.description || ''; $('.q', tr).value = String(Number(pre.qty)).replace('.', ','); $('.p', tr).value = rp(pre.price); if (Number(pre.disc_pct)) $('.dc', tr).value = String(Number(pre.disc_pct)).replace('.', ','); $('.np', tr).checked = !!pre.no_ppn; if (pre.no_ppn != null) tr.dataset.npManual = 1;
      if (pre.is_service != null) { $('.sv', tr).checked = !!pre.is_service; tr.dataset.svManual = 1; }
      if (pre.uom || pre.item?.uom) setUom($('.um', tr), pre.uom || pre.item?.uom); }
    const autoNp = () => { if (!tr.dataset.npManual && /ongkir|ongkos kirim|biaya kirim|pengiriman|freight|delivery|ekspedisi/i.test($('.ds', tr).value)) $('.np', tr).checked = true;
      if (!tr.dataset.svManual && !$('.it', tr).dataset.id) $('.sv', tr).checked = JASA_RE.test($('.it', tr).value + ' ' + $('.ds', tr).value); };
    $('.ds', tr).addEventListener('input', autoNp); $('.sv', tr).addEventListener('change', () => { tr.dataset.svManual = 1; calc(); }); $('.np', tr).addEventListener('change', () => { tr.dataset.npManual = 1; calc(); });
    $('.rm', tr).onclick = () => { tr._sub.remove(); tr.remove(); calc(); };
    bindAm(tr); tr.addEventListener('input', calc);
  };
  const calc = () => {
    const lamt = r => r2(num($('.q', r).value.replace('.', ',')) * num($('.p', r).value) * (1 - Math.min(100, Math.max(0, num($('.dc', r).value.replace('.', ',')))) / 100));
    const qbHasPpn = tb.dataset.qb && [...tb.querySelectorAll(':scope > tr.ln .it')].some(x => isPpnSku(x.value));
    let sub = 0, tax = 0; [...tb.querySelectorAll(':scope > tr.ln')].forEach(r => { const a = lamt(r); setAm(r, a); $('.dn', r).textContent = (tb.dataset.qb && !$('#ppn').checked ? qbHasPpn && !isPpnSku($('.it', r).value) && qbRole({ sku: $('.it', r).value, descr: $('.ds', r).value }) === 'item' : $('#ppn').checked) && !$('.np', r).checked ? rp(r2(a * 11 / 12)) : '-'; sub += a; if (!$('.np', r).checked) tax += a; });
    let jasa = 0; [...tb.querySelectorAll(':scope > tr.ln')].forEach(r => { if ($('.sv', r).checked) jasa += lamt(r); });
    const disc = num($('#disc').value), T = invTotals(sub, tax, disc, $('#ppn').checked), mode = $('#mode').value;
    const QB = !!tb.dataset.qb, dpA = num($('#dpa').value), dpP = num($('#dpp').value.replace('.', ','));
    $('#dpbox').hidden = !(mode === 'dp' || (QB && mode === 'pelunasan')); $('#plbox').hidden = QB || mode !== 'pelunasan';
    const dsel = $('#dpi').selectedOptions[0];
    let B = invBill(T, sub, jasa, disc, { mode, dpPct: dpP, dpAmt: dpA, prevDp: dsel?.dataset.dp ? +dsel.dataset.dp : 0, pph: $('#pph').checked, ship: num($('#ship').value) });
    if (QB) { // invoice QB: ongkir & PPh 23 nyata (penuh), DP/pelunasan hanya tampilan
      const B0 = invBill(T, sub, jasa, disc, { mode: 'full', pph: $('#pph').checked, ship: num($('#ship').value) }), dp = dpA > 0 ? dpA : R0(T.total * dpP / 100);
      B = { ...B0, dp: mode === 'full' ? 0 : dp, bill: mode === 'dp' ? dp : mode === 'pelunasan' ? T.total - dp : T.total }; }
    $('#tot').innerHTML = (tax < sub ? `<div class="muted"><span>Tanpa PPN</span><span class="num">${rp(sub - tax)}</span></div>` : '')
      + invTotRows({ ...T, ...B, mode, qb: QB && !$('#ppn').checked, dpPct: (mode === 'dp' || QB) && !dpA ? dpP : (dsel?.dataset.pct ? +dsel.dataset.pct : null) })
      + (jasa && $('#pph').checked ? `<div class="muted"><span>dasar PPh 23 (jasa)</span><span class="num">${rp(jasa)}</span></div>` : '')
      + (!jasa && $('#pph').checked ? '<div style="color:var(--bad);font-size:13px"><span>PPh 23 belum dihitung: centang kolom <b>PPh 23</b> pada baris jasa</span></div>' : '')
      + `<div class="g"><span>Ditagih</span><span class="num">Rp ${rp(B.grand)}</span></div>`;
    lastGrand = r2(B.grand);
    { let c = 0, n = 0; [...tb.querySelectorAll(':scope > tr.ln')].forEach(r => { const x = rk(r); c += x.cost; n += x.n; });
      if (n) { const df = r2(B.grand - c); $('#tot').insertAdjacentHTML('beforeend', `<div class="muted" style="border-top:1px dashed var(--line,#ccc);margin-top:4px;padding-top:4px"><span>Total biaya perakitan (tidak dicetak)</span><span class="num">${rp(c)}</span></div>
        <div style="color:${df < 0 ? 'var(--bad)' : 'var(--ok,#16a34a)'};font-weight:600"><span>Selisih penjualan − perakitan</span><span class="num">${rp(df)}</span></div>`); } }
    if (archOrig != null) { const df = r2(lastGrand - archOrig); $('#tot').insertAdjacentHTML('beforeend', `<div class="muted"><span>Total awal (QB)</span><span class="num">${rp(archOrig)}</span></div>
      <div style="color:${Math.abs(df) < 0.01 ? 'var(--ok,#16a34a)' : 'var(--bad)'};font-weight:600"><span>Selisih</span><span class="num">${Math.abs(df) < 0.01 ? '0 ✓' : rp(df)}</span></div>`); }
  };
  if (arch) {
    const [{ data: d, error }, { data: ls }, { data: cps }] = await Promise.all([sb.from('qb_doc').select('*').eq('txn_id', arch).single(), sb.from('qb_doc_line').select('*').eq('txn_id', arch).order('line_no'),
      sb.from('qb_doc_comp').select('*').eq('txn_id', arch).order('id')]);
    if (error) return toast(errMsg(error), 1);
    if (d.kind !== 'invoice') { location.hash = '#qb-' + encodeURIComponent(arch); return; }
    archOrig = Number(d.total); tb.dataset.qb = '1';
    $('#ttl').textContent = 'Edit arsip ' + (d.doc_no || '');
    $('#ttl').insertAdjacentHTML('afterend', `<p class="card" style="background:#fffbe6">Dokumen <b>arsip QuickBooks</b> (${d.status === 'paid' ? 'lunas' : 'terbuka'}). Hanya merapikan isi dokumen untuk cetak / catatan — <b>pembukuan, piutang dan stok tidak berubah</b>. Versi asli QB tersimpan otomatis. Usahakan <b>Selisih = 0</b> supaya total tetap sama dengan QuickBooks.</p>`);
    const its = await items(), bySku = new Map(its.map(x => [String(x.sku).toUpperCase(), x]));
    const cs = await customers(), c = cs.find(x => x.name.trim().toLowerCase() === String(d.contact_name || '').trim().toLowerCase());
    $('#invno').value = d.doc_no || ''; $('#invno').disabled = true; $('#cust').value = d.contact_name || ''; if (c) $('#cust').dataset.id = c.id;
    $('#d').value = d.doc_date; $('#terms').value = d.due_date ? Math.max(0, r2((new Date(d.due_date) - new Date(d.doc_date)) / 864e5)) : 0;
    $('#po').value = d.ref2 || ''; $('#memo').value = d.memo || ''; $('#shp').value = d.shipper || ''; $('#tt').value = d.terms_text || ''; $('#proj').value = d.project_name || ''; $('#sales').value = d.sales_name || '';
    $('#disc').value = rp(d.discount || 0); $('#ppn').checked = !!d.with_ppn; $('#pph').checked = !!d.pph23_on; $('#ship').value = rp(d.shipping || 0);
    $('#mode').value = d.bill_mode || 'full'; if (d.dp_amount) { $('#dpa').value = rp(d.dp_amount); $('#dpp').value = ''; } else if (d.dp_pct) $('#dpp').value = String(Number(d.dp_pct)).replace('.', ',');
    $('#mode').closest('label').insertAdjacentHTML('afterend', '<p class="muted" style="font-size:13px">Arsip QB: semua isian di sini hanya tampilan dokumen.</p>');
    (ls || []).forEach(l => { if (l.is_note) return addNote({ description: l.descr, note_hidden: l.note_hidden });
      const it = l.sku ? bySku.get(String(l.sku).toUpperCase()) : null;
      addLine({ item_id: it?.id, sku: l.sku, description: l.descr || l.sku || '', qty: l.qty != null ? l.qty : 1, price: l.qty != null ? (l.rate ?? 0) : l.amount, disc_pct: l.disc_pct, no_ppn: l.no_ppn, is_service: l.is_service, uom: l.uom || it?.uom || 'PCS',
        components: (cps || []).filter(c => c.parent_line === l.line_no).map(c => { const ci = c.sku ? bySku.get(String(c.sku).toUpperCase()) : null; return { item_id: ci?.id, sku: c.sku, description: c.descr || '', qty: c.qty, unit_cost: c.unit_cost }; }) });
      const tr = [...tb.querySelectorAll(':scope > tr.ln')].pop(); if (!it && l.sku) $('.it', tr).value = l.sku; });
    $('#save').textContent = 'Simpan perubahan arsip';
  } else if (editId) {
    const [{ data: inv, error }, { data: ls }] = await Promise.all([sb.from('sales_invoice').select('*').eq('id', editId).single(),
      sb.from('sales_invoice_line').select('id,parent_id,is_component,is_note,note_hidden,is_service,disc_pct,item_id,description,qty,price,no_ppn,uom,item:item_id(sku,uom)').eq('invoice_id', editId).order('id')]);
    if (error) return toast(errMsg(error), 1);
    if (!['open', 'paid'].includes(inv.status)) { app.innerHTML = '<p class="pad">Invoice yang dibatalkan tidak bisa diedit.</p>'; return; }
    const note = [inv.qb_txn_id ? 'Invoice pindahan QuickBooks: perubahan dicatat sebagai jurnal koreksi selisihnya (penjualan, PPN, piutang, stok).' : '',
      inv.status === 'paid' ? `Invoice ini sudah LUNAS (dibayar Rp ${rp(inv.paid)}). Total baru tidak boleh lebih kecil dari yang sudah dibayar; kalau total naik, invoice kembali berstatus belum lunas untuk selisihnya.`
        : Number(inv.paid) > 0 ? `Sudah dibayar Rp ${rp(inv.paid)} — total baru tidak boleh lebih kecil dari itu.` : ''].filter(Boolean).join(' ');
    if (note) $('#ttl').insertAdjacentHTML('afterend', `<p class="muted" style="margin-top:-4px">${esc(note)}</p>`);
    const c = (await customers()).find(x => x.id === inv.customer_id);
    $('#ttl').textContent = 'Edit invoice ' + inv.inv_no; $('#invno').value = inv.inv_no; if (inv.qb_txn_id) $('#invno').disabled = true;
    if (inv.qb_txn_id) { tb.dataset.qb = '1';
      $('#mode').closest('label').insertAdjacentHTML('afterend', '<p class="muted" style="font-size:13px">Invoice pindahan QB: ongkir &amp; PPh 23 dicatat ke pembukuan (piutang ikut berubah). DP / pelunasan hanya tampilan — piutang tetap sebesar total invoice, isi DP nominal atau %.</p>'); }
    $('#cust').value = c ? c.name : ''; $('#cust').dataset.id = inv.customer_id;
    $('#d').value = inv.inv_date; $('#terms').value = r2((new Date(inv.due_date) - new Date(inv.inv_date)) / 864e5);
    $('#po').value = inv.po_customer || ''; $('#proj').value = inv.project_name || ''; $('#sales').value = inv.sales_name || ''; $('#memo').value = (inv.memo || ''); $('#disc').value = rp(inv.discount); $('#ppn').checked = Number(inv.ppn_rate) > 0;
    $('#pph').checked = !!inv.pph23_on; $('#ship').value = rp(inv.shipping || 0); $('#shp').value = inv.shipper || ''; $('#tt').value = inv.terms_text || ''; $('#mode').value = inv.bill_mode || 'full';
    if (inv.qb_txn_id) { $('#mode').value = inv.disp_mode || 'full'; if (inv.disp_dp_amount) { $('#dpa').value = rp(inv.disp_dp_amount); $('#dpp').value = ''; } else if (inv.disp_dp_pct) $('#dpp').value = String(Number(inv.disp_dp_pct)).replace('.', ','); }
    else { if (inv.bill_mode === 'dp') { if (inv.dp_pct) $('#dpp').value = String(Number(inv.dp_pct)).replace('.', ','); else $('#dpa').value = rp(inv.dp_amount); }
    if (inv.bill_mode === 'pelunasan') tb.dataset.pend = inv.dp_invoice_id; }
    (ls || []).filter(l => !l.is_component).forEach(l => l.is_note ? addNote(l) : addLine({ ...l, sku: l.item?.sku, components: ls.filter(c => c.parent_id === l.id).map(c => ({ ...c, sku: c.item?.sku })) }));
    $('#save').textContent = 'Simpan perubahan';
  } else if (fromPo) {
    const [{ data: p, error }, { data: pl }] = await Promise.all([sb.from('v_customer_po_list').select('*').eq('id', fromPo).single(),
      sb.from('customer_po_line').select('item_id,description,qty,price,section,is_section,item:item_id(sku)').eq('po_id', fromPo).order('line_no')]);
    if (error) return toast(errMsg(error), 1);
    const { data: qls } = await sb.from('quotation_line').select('section,item_id,description,qty,item:item_id(sku)').eq('quotation_id', p.quotation_id).order('line_no');
    if (p.invoice_id) { location.hash = '#inv-' + p.invoice_id; return; }
    if (p.check_status === 'beda') { app.innerHTML = '<p class="pad">PO ini masih ada selisih dengan penawaran dan belum disetujui.</p>'; return; }
    const { data: cp } = await sb.from('customer_po').select('with_ppn,discount').eq('id', fromPo).single();
    const c = (await customers()).find(x => x.id === p.customer_id);
    poTotal = Number(p.total);
    $('#ttl').textContent = 'Invoice dari PO ' + p.po_no;
    $('#ttl').insertAdjacentHTML('afterend', `<p class="muted" style="margin-top:-4px">Diisi dari PO customer yang sudah dicek (${esc(CST[p.check_status])}). Total PO: Rp ${rp(p.total)}.</p>`);
    $('#cust').value = c ? c.name : p.customer; $('#cust').dataset.id = p.customer_id; $('#po').value = p.po_no; $('#proj').value = p.project_name || ''; $('#sales').value = p.sales_name || '';
    $('#ppn').checked = !!cp?.with_ppn; $('#disc').value = rp(cp?.discount || 0);
    (pl || []).forEach(l => addLine({ ...l, sku: l.item?.sku, components: l.is_section ? (qls || []).filter(q => (q.section || '') === l.section).map(q => ({ item_id: q.item_id, sku: q.item?.sku, description: q.description, qty: Number(q.qty) * Number(l.qty) })) : [] }));
  } else addLine();
  if (!editId && !fromPo && !arch && window.__preCust) { const pc = (await customers()).find(x => x.id === window.__preCust); window.__preCust = null;
    if (pc) { $('#cust').value = pc.name; $('#cust').dataset.id = pc.id; if (pc.terms_days != null) $('#terms').value = pc.terms_days; } }
  calc();
  $('#add').onclick = () => addLine(); $('#addn').onclick = () => addNote(); fillProjects();
  $('#newit').onclick = () => itemDialog(it => { fillNewItem(tb, ':scope > tr.ln', addLine, it, Number(it.sales_price) || 0); calc(); });
  sb.from('v_invoice_all').select('inv_no').order('inv_date', { ascending: false }).order('inv_no', { ascending: false }).limit(3)
    .then(({ data }) => { if (data?.length) $('#lastno').textContent = 'Terakhir: ' + data.map(r => r.inv_no).join(', '); }); ['ppn', 'disc'].forEach(i => $('#' + i).addEventListener('input', calc));
  autocomplete($('#cust'), customers, x => ({ main: x.name, sub: x.address || '', text: x.name + ' ' + (x.company || '') }), x => { if (x.terms_days != null) $('#terms').value = x.terms_days; },
    t => customerDialog(c => { $('#cust').value = c.name; $('#cust').dataset.id = c.id; }, t));
  $('#newc').onclick = () => customerDialog(c => { $('#cust').value = c.name; $('#cust').dataset.id = c.id; });
  $('#edc').onclick = () => { const cid = +$('#cust').dataset.id; if (!cid) return toast('Pilih customer dulu', 1); editCustomer(cid, c => { $('#cust').value = c.name; }); };
  const loadDp = async (keep) => {
    const cid = +$('#cust').dataset.id, sel = $('#dpi'); if (!cid) { sel.innerHTML = '<option value="">— pilih customer dulu —</option>'; return; }
    const [{ data: dps }, { data: pls }] = await Promise.all([sb.from('v_invoice_list').select('id,inv_no,inv_date,dp_amount,dp_pct,doc_total,project_name').eq('customer_id', cid).eq('bill_mode', 'dp').neq('status', 'void').order('inv_date', { ascending: false }),
      sb.from('v_invoice_list').select('id,dp_invoice_id').eq('customer_id', cid).eq('bill_mode', 'pelunasan').neq('status', 'void')]);
    const used = new Set((pls || []).filter(x => x.id !== editId).map(x => x.dp_invoice_id));
    const av = (dps || []).filter(x => !used.has(x.id) || x.id === keep);
    sel.innerHTML = av.length ? '<option value="">— pilih invoice DP —</option>' + av.map(x => `<option value="${x.id}" data-dp="${x.dp_amount}" data-pct="${x.dp_pct ?? ''}">${esc(x.inv_no)} · ${fdate(x.inv_date)} · DP Rp ${rp(x.dp_amount)} dari ${rp(x.doc_total)}${x.project_name ? ' · ' + esc(x.project_name) : ''}</option>`).join('') : '<option value="">Tidak ada invoice DP yang belum dilunasi</option>';
    if (keep) sel.value = String(keep); calc();
  };
  $('#mode').addEventListener('change', () => { if ($('#mode').value === 'pelunasan') loadDp(); calc(); });
  ['pph', 'ship', 'dpp', 'dpa', 'dpi'].forEach(i => $('#' + i).addEventListener(i === 'pph' || i === 'dpi' ? 'change' : 'input', calc));
  $('#cust').addEventListener('change', () => $('#mode').value === 'pelunasan' && loadDp());
  $('#dpcopy').onclick = async () => { const id = +$('#dpi').value; if (!id) return toast('Pilih invoice DP dulu', 1);
    const [{ data: h }, { data: ls }] = await Promise.all([sb.from('sales_invoice').select('ppn_rate,discount,project_name,po_customer,pph23_on').eq('id', id).single(),
      sb.from('sales_invoice_line').select('id,parent_id,is_component,is_note,note_hidden,is_service,disc_pct,item_id,description,qty,price,no_ppn,uom,item:item_id(sku,uom)').eq('invoice_id', id).order('id')]);
    tb.innerHTML = ''; (ls || []).filter(l => !l.is_component).forEach(l => l.is_note ? addNote(l) : addLine({ ...l, sku: l.item?.sku, components: ls.filter(c => c.parent_id === l.id).map(c => ({ ...c, sku: c.item?.sku })) }));
    $('#ppn').checked = Number(h.ppn_rate) > 0; $('#disc').value = rp(h.discount); $('#pph').checked = !!h.pph23_on;
    if (!$('#proj').value) $('#proj').value = h.project_name || ''; if (!$('#po').value) $('#po').value = h.po_customer || ''; calc(); toast('Baris disalin dari invoice DP'); };
  if (tb.dataset.pend) loadDp(+tb.dataset.pend); else calc();
  $('#pph').addEventListener('change', () => { // centang PPh 23 tapi belum ada baris jasa → tandai otomatis baris yang terlihat seperti jasa
    const rows = [...tb.querySelectorAll(':scope > tr.ln')];
    if ($('#pph').checked && !rows.some(r => $('.sv', r).checked)) rows.forEach(r => { if (JASA_RE.test($('.it', r).value + ' ' + $('.ds', r).value)) $('.sv', r).checked = true; });
    calc(); });
  const saveArch = async () => {
    const mode = $('#mode').value, dpA = num($('#dpa').value), dpP = num($('#dpp').value.replace('.', ','));
    if (mode !== 'full' && !(dpA > 0) && !(dpP > 0)) return toast('Isi DP (%) atau nominal DP', 1);
    const ls = [];
    for (const r of tb.querySelectorAll(':scope > tr.ln, :scope > tr.nt')) {
      if (r.classList.contains('nt')) { const t = $('.nd', r).value.trim(); if (t) ls.push({ is_note: true, descr: t, note_hidden: $('.nh', r).checked }); continue; }
      const l = { sku: $('.it', r).value.trim(), descr: $('.ds', r).value.trim(), qty: num($('.q', r).value.replace('.', ',')), rate: num($('.p', r).value), disc_pct: num($('.dc', r).value.replace('.', ',')) || 0, no_ppn: $('.np', r).checked, is_service: $('.sv', r).checked, uom: $('.um', r).value, role: 'item' };
      if (!l.sku && !l.descr) continue; if (!(l.qty > 0)) return toast('Qty harus lebih dari 0', 1);
      l.components = [...$('.cl', r._sub).rows].map(cr => ({ sku: $('.cit', cr).value.trim(), descr: $('.cds', cr).value.trim(), qty: num($('.cq', cr).value.replace('.', ',')), unit_cost: cr.dataset.hpp ?? '' })).filter(c => c.sku || c.descr);
      ls.push(l);
    }
    if (!ls.some(l => !l.is_note)) return toast('Isi minimal satu baris barang/jasa', 1);
    if (Math.abs(lastGrand - archOrig) >= 0.01 && !confirm(`Total berubah dari Rp ${rp(archOrig)} menjadi Rp ${rp(lastGrand)} (selisih ${rp(lastGrand - archOrig)}).\nTotal arsip seharusnya sama dengan QuickBooks. Tetap simpan?`)) return;
    const d = $('#d').value; $('#save').disabled = true;
    const { error } = await sb.rpc('update_qb_archive_doc', { p_txn_id: arch, p_lines: ls, p_head: { form: true, contact_name: $('#cust').value.trim(), doc_date: d, due_date: addDays(d, +$('#terms').value || 0),
      ref2: $('#po').value.trim(), memo: $('#memo').value.trim(), shipper: $('#shp').value.trim(), terms_text: $('#tt').value.trim(), project_name: $('#proj').value.trim(), sales_name: $('#sales').value.trim(),
      discount: num($('#disc').value), with_ppn: $('#ppn').checked, shipping: num($('#ship').value), pph23_on: $('#pph').checked,
      bill_mode: mode === 'full' ? '' : mode, dp_amount: mode !== 'full' && dpA > 0 ? dpA : '', dp_pct: mode !== 'full' && !(dpA > 0) ? dpP : '' } });
    $('#save').disabled = false; if (error) return toast('Gagal: ' + errMsg(error), 1);
    document.getElementById('archcss')?.remove(); toast('Dokumen arsip diperbarui'); location.hash = '#qb-' + encodeURIComponent(arch); };
  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    if (arch) return saveArch();
    const cid = +$('#cust').dataset.id; if (!cid) return toast('Pilih customer dari daftar — kalau belum ada, klik "+ Customer baru"', 1);
    const mode = $('#mode').value;
    const QB = !!tb.dataset.qb;
    if (mode === 'pelunasan' && !QB && !$('#dpi').value) return toast('Pilih invoice DP yang dilunasi', 1);
    if ((mode === 'dp' || (QB && mode === 'pelunasan')) && !(num($('#dpa').value) > 0) && !(num($('#dpp').value.replace('.', ',')) > 0)) return toast('Isi DP (%) atau nominal DP', 1);
    const opts = { bill_mode: mode, shipping: num($('#ship').value), pph23_on: $('#pph').checked, shipper: $('#shp').value.trim(), terms_text: $('#tt').value.trim(),
      ...(mode === 'dp' || (QB && mode === 'pelunasan') ? (num($('#dpa').value) > 0 ? { dp_amount: num($('#dpa').value) } : { dp_pct: num($('#dpp').value.replace('.', ',')) }) : {}),
      ...(mode === 'pelunasan' && !QB ? { dp_invoice_id: +$('#dpi').value } : {}) };
    const lines = [];
    for (const r of tb.querySelectorAll(':scope > tr.ln, :scope > tr.nt')) {
      if (r.classList.contains('nt')) { const d = $('.nd', r).value.trim(); if (d) lines.push({ is_note: true, description: d, note_hidden: $('.nh', r).checked }); continue; }
      const l = { item_id: $('.it', r).dataset.id ? +$('.it', r).dataset.id : null, description: $('.ds', r).value.trim(), qty: num($('.q', r).value.replace('.', ',')), price: num($('.p', r).value), disc_pct: num($('.dc', r).value.replace('.', ',')) || 0, no_ppn: $('.np', r).checked, is_service: $('.sv', r).checked, uom: $('.um', r).value };
      if (!l.item_id && !l.description) continue;
      const idx = lines.length; lines.push(l);
      for (const cr of $('.cl', r._sub).rows) {
        const c = { component_of: idx, item_id: $('.cit', cr).dataset.id ? +$('.cit', cr).dataset.id : null, description: $('.cds', cr).value.trim(), qty: num($('.cq', cr).value.replace('.', ',')), price: 0, no_ppn: false };
        if (c.item_id || c.description) lines.push(c);
      }
    }
    if (!lines.some(l => !l.is_note)) return toast('Isi minimal satu baris barang/jasa', 1);
    if (lines.some(l => !l.is_note && !(l.qty > 0))) return toast('Qty harus lebih dari 0', 1);
    if (lines.some(l => !l.item_id && !l.description)) return toast('Baris jasa harus ada deskripsi', 1);
    if (poTotal != null) { const sub = lines.reduce((t, l) => t + r2((l.qty || 0) * (l.price || 0) * (1 - (l.disc_pct || 0) / 100)), 0), tax = lines.reduce((t, l) => t + (l.no_ppn ? 0 : r2((l.qty || 0) * (l.price || 0) * (1 - (l.disc_pct || 0) / 100))), 0), disc = num($('#disc').value), tot = invTotals(sub, tax, disc, $('#ppn').checked).total;
      if (Math.abs(tot - poTotal) > 1) return toast(`Total invoice Rp ${rp(tot)} tidak sama dengan PO Rp ${rp(poTotal)}. Sesuaikan dengan PO, atau perbaiki PO-nya dulu.`, 1); }
    $('#save').disabled = true;
    const d = $('#d').value;
    const { data, error } = await sb.rpc(editId ? 'update_invoice' : 'create_invoice', { ...(editId ? { p_invoice_id: editId } : {}), p_customer_id: cid, p_inv_date: d, p_due_date: addDays(d, +$('#terms').value || 0), p_lines: lines, p_opts: opts, p_with_ppn: $('#ppn').checked, p_discount: num($('#disc').value), p_po_customer: $('#po').value.trim() || null, p_memo: $('#memo').value.trim() || null, p_project: $('#proj').value.trim() || null, p_sales: $('#sales').value.trim() || null, p_inv_no: $('#invno').disabled ? null : ($('#invno').value.trim() || null) });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    if (fromPo && !editId) { const { error: le } = await sb.rpc('link_invoice_po', { p_invoice_id: data, p_po_id: fromPo }); if (le) toast('Invoice tersimpan, tapi gagal ditautkan ke PO: ' + errMsg(le), 1); }
    cache.items = null; cache.proj = null; cache.sales = null; toast(editId ? 'Perubahan invoice tersimpan' : 'Invoice tersimpan'); location.hash = '#inv-' + data;
  });
}

function customerDialog(done, preName = '', ed = null) {
  let dlg = $('#dlg'); if (!dlg) { dlg = document.createElement('div'); dlg.id = 'dlg'; app.appendChild(dlg); }
  dlg.innerHTML = `<div class="card" style="margin-top:16px"><h2 style="margin-top:0">${ed ? 'Edit data customer' : 'Customer baru'}</h2><form id="cf" class="grid2">
  <label>Nama perusahaan *<input id="cn" required></label><label>Customer No<input id="cno" placeholder="mis. 408"></label>
  <label>Identitas pajak<select id="ctt"><option value="npwp">NPWP</option><option value="nik">NIK (perorangan)</option></select></label><label>Telepon<input id="cph"></label>
  <label class="cnpw">NPWP<input id="cnp" placeholder="mis. 001.849.635.6-073.000"></label>
  <label class="cnik">NIK (16 digit)<input id="cnk" inputmode="numeric" maxlength="20" placeholder="16 digit sesuai KTP"></label><label class="cnik">Nama pemilik NIK<input id="cnn" placeholder="sesuai KTP"></label>
  <label>Email<input id="cem" type="email"></label><label>Termin (hari)<input id="ct" type="number" min="0" value="30"></label>
  <label style="grid-column:1/-1"><span id="cadl">Alamat NPWP</span> <small class="muted">(dipakai di cetakan PT / faktur)</small><textarea id="cad" rows="3"></textarea></label>
  <label style="grid-column:1/-1">Alamat toko <small class="muted">(dipakai di cetakan Toko; kosong = pakai alamat NPWP)</small><textarea id="cas" rows="3"></textarea></label>
  ${ed ? '<p class="muted" style="grid-column:1/-1">Mengganti <b>nama</b> customer ikut mengganti nama di arsip QB dan riwayat bank.</p>' : ''}
  <p><button class="pri">Simpan customer</button> <button type="button" id="cx">Batal</button></p></form></div>`;
  $('#cn').value = ed?.name ?? preName;
  if (ed) { $('#cno').value = ed.cust_no || ''; $('#cnp').value = ed.npwp || ''; $('#cph').value = ed.phone || ''; $('#cem').value = ed.email || ''; $('#ct').value = ed.terms_days ?? 0;
    $('#cad').value = ed.address && ed.address !== ed.name ? ed.address : ''; $('#cas').value = ed.address_store || ''; $('#ctt').value = ed.tax_id_type || 'npwp'; $('#cnk').value = ed.nik || ''; $('#cnn').value = ed.nik_name || ''; }
  const tt = () => { const nik = $('#ctt').value === 'nik'; dlg.querySelectorAll('.cnik').forEach(x => x.style.display = nik ? '' : 'none'); dlg.querySelector('.cnpw').style.display = nik ? 'none' : ''; $('#cadl').textContent = nik ? 'Alamat sesuai KTP' : 'Alamat NPWP'; };
  $('#ctt').onchange = tt; tt();
  $('#cx').onclick = () => dlg.innerHTML = ''; dlg.querySelector('input')?.focus(); dlg.scrollIntoView?.({ behavior: 'smooth' });
  $('#cf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const name = $('#cn').value.trim(), nik = $('#cnk').value.replace(/\D/g, '');
    if ($('#ctt').value === 'nik' && nik && nik.length !== 16) return toast('NIK harus 16 digit (sekarang ' + nik.length + ')', 1);
    const { data, error } = await sb.rpc('upsert_customer', { p_address_store: $('#cas').value.trim() || null, p_tax_id_type: $('#ctt').value, p_nik: nik || null, p_nik_name: $('#cnn').value.trim() || null, p_id: ed?.id ?? null, p_name: name, p_npwp: $('#cnp').value.trim() || null, p_phone: $('#cph').value.trim() || null, p_email: $('#cem').value.trim() || null,
      p_terms_days: +$('#ct').value || 0, p_address: $('#cad').value.trim() || null, p_cust_no: $('#cno').value.trim() || null });
    if (error) return toast(errMsg(error).includes('duplicate') ? 'Nama customer sudah ada' : errMsg(error), 1);
    cache.cust = null; dlg.innerHTML = ''; toast(ed ? 'Data customer diperbarui' : 'Customer ditambahkan'); done({ id: data, name });
  });
}
async function editCustomer(id, done) {
  const { data: c, error } = await sb.from('contact').select('id,name,company,address,npwp,phone,email,terms_days,cust_no,address_store,tax_id_type,nik,nik_name').eq('id', id).single();
  if (error) return toast(errMsg(error), 1); customerDialog(done, '', c);
}

// ---- item / barang baru (belum ada di QB) ----
function itemDialog(done, kind = 'inventory', ed = null) {
  let dlg = $('#dlg'); if (!dlg) { dlg = document.createElement('div'); dlg.id = 'dlg'; app.appendChild(dlg); }
  dlg.innerHTML = `<div class="card" style="margin-top:16px"><h2 style="margin-top:0">${ed ? 'Edit item' : 'Item baru'}</h2><form id="itf" class="grid2" autocomplete="off">
  <label>Kode item / SKU *<input id="isk" required maxlength="60" placeholder="mis. SCH A9F74116 (merk + part no)"><small class="muted" id="iskw"></small></label>
  <label>Nama / deskripsi *<input id="ids" required placeholder="mis. Schneider iK60N 1P 16A C"></label>
  <label>Jenis<select id="ikd"${ed ? ' disabled title="Jenis tidak bisa diubah setelah dibuat"' : ''}><option value="inventory">Barang stok</option><option value="service">Jasa / non-stok</option></select></label>
  <label>Satuan<input id="ium" value="pcs" list="uomlist"><datalist id="uomlist"><option>pcs</option><option>unit</option><option>set</option><option>m</option><option>roll</option><option>box</option><option>lot</option><option>ls</option></datalist></label>
  <label>Harga jual (Rp)<input id="isp" class="num" inputmode="decimal" value="0"></label>
  <label>Harga beli terakhir (Rp)<input id="ipc" class="num" inputmode="decimal" value="0"></label>
  <p style="grid-column:1/-1" class="muted">${ed ? 'Mengubah kode item memutus tautan ke riwayat arsip QB item ini — ubah kode hanya kalau perlu. Mengubah harga jual/beli tidak mengubah invoice atau bill yang sudah ada. HPP rata-rata tidak bisa diedit di sini — dihitung dari bill.' : 'Stok awal 0. Stok bertambah lewat Bill vendor; HPP rata-rata dihitung otomatis dari bill.'}</p>
  <p><button class="pri">Simpan item</button> <button type="button" id="ix">Batal</button></p></form></div>`;
  $('#ikd').value = ed ? ed.kind : kind;
  if (ed) { $('#isk').value = ed.sku; $('#ids').value = ed.description || ''; $('#ium').value = ed.uom || 'pcs'; $('#isp').value = rp(ed.sales_price); $('#ipc').value = rp(ed.purchase_cost); }
  $('#ix').onclick = () => dlg.innerHTML = ''; $('#isk').focus(); dlg.scrollIntoView({ behavior: 'smooth' });
  $('#isk').addEventListener('input', async () => { const v = $('#isk').value.trim().toUpperCase(); if (v.length < 3 || (ed && v === ed.sku.toUpperCase())) { $('#iskw').textContent = ''; return; }
    const ws = v.split(/\s+/), hit = (await items()).filter(x => x.id !== ed?.id && ws.every(w => (x.sku + ' ' + (x.description || '')).toUpperCase().includes(w))).slice(0, 3);
    $('#iskw').innerHTML = hit.length ? '⚠ Mirip yang sudah ada: ' + hit.map(x => `<b>${esc(x.sku)}</b>`).join(', ') + ' — cek dulu supaya tidak dobel' : ''; });
  $('#itf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const { data, error } = await sb.rpc('upsert_item', { p_id: ed?.id ?? null, p_sku: $('#isk').value, p_description: $('#ids').value, p_kind: $('#ikd').value, p_uom: $('#ium').value,
      p_sales_price: num($('#isp').value), p_purchase_cost: num($('#ipc').value), p_brand: null });
    if (error) return toast(errMsg(error), 1);
    cache.items = null; const it = (await items()).find(x => x.id === data); dlg.innerHTML = ''; toast('Item ' + (it?.sku || '') + (ed ? ' diperbarui' : ' ditambahkan')); done(it || { id: data });
  });
}
// isi item baru ke baris: pakai baris kosong terakhir kalau ada, kalau tidak tambah baris
function fillNewItem(tb, sel, add, it, price) {
  const last = [...tb.querySelectorAll(sel)].pop();
  if (last && !$('.it', last).dataset.id && !$('.ds', last).value.trim()) { last._sub?.remove(); last.remove(); }
  add({ item_id: it.id, sku: it.sku, description: it.description || it.sku, qty: 1, price });
}

// angka total invoice tersimpan -> objek untuk invTotRows
function invX(inv) {
  const X = { hj: Number(inv.subtotal) - Number(inv.discount) + Number(inv.rounding || 0), hj0: R0(inv.subtotal), disc: Number(inv.discount), dpp: Number(inv.dpp_other || 0), ppn: Number(inv.ppn), total: Number(inv.doc_total ?? (Number(inv.total) - Number(inv.shipping || 0) + Number(inv.pph23 || 0))),
    mode: inv.bill_mode || 'full', dp: Number(inv.dp_amount || 0), dpPct: inv.dp_pct, dpNo: inv.dp_inv_no, ship: Number(inv.shipping || 0), pph: Number(inv.pph23 || 0), grand: Number(inv.total) };
  X.bill = X.mode === 'dp' ? X.dp : X.mode === 'pelunasan' ? X.total - X.dp : X.total; return X;
}
// invoice pindahan QB: baris ONGKIR / PPh 23 tampil di ringkasan, DP/pelunasan tampilan saja (total = total QB)
// NIK / NPWP 16 digit -> 090.279.923.8-411.000 ; NPWP lama 15 digit -> 01.234.567.8-901.000
const fmtTaxId = v => { const t = String(v || '').trim(), d = t.replace(/\D/g, '');
  if (d.length === 16) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}.${d[9]}-${d.slice(10, 13)}.${d.slice(13)}`;
  if (d.length === 15 && /^\d+$/.test(t.replace(/\s/g, ''))) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}.${d[8]}-${d.slice(9, 12)}.${d.slice(12)}`;
  return t; };
const UOMS = ['UNIT', 'PCS', 'ROLL', 'LOT', 'PKG', 'BTG', 'MTR'];
const normUom = v => { const u = String(v || '').trim().toUpperCase(); return u === 'PC' ? 'PCS' : u; };
const uomOpts = v => { const u = normUom(v); return (u && !UOMS.includes(u) ? [u, ...UOMS] : UOMS).map(x => `<option${x === u ? ' selected' : ''}>${x}</option>`).join(''); };
const setUom = (sel, v) => { const u = normUom(v) || 'PCS'; sel.innerHTML = uomOpts(u); };
const uomOf = l => isPpnSku(l.item?.sku) ? '' : normUom(l.uom || l.item?.uom || (l.item ? 'PCS' : ''));
const JASA_RE = /\b(jasa|wiring|instalasi|install|pemasangan|service|servis|komisioning|commissioning|testing|teskom|programming|setting|pengecekan|teknisi|perbaikan|repair|maintenance|kalibrasi|calibration|troubleshoot\w*|upah|labou?r)\b/i;
const isPpnSku = x => String(x || '').trim().toUpperCase() === 'PPN';
const qbLineRole = l => qbRole({ role: l.disp_role, sku: l.item?.sku, descr: l.description });
function qbInvX(inv, lines) {
  const L = (lines || []).filter(l => !l.is_component && !l.is_note), sum = r => L.filter(l => qbLineRole(l) === r).reduce((t, l) => t + Number(l.amount || 0), 0);
  const grand = Number(inv.total), ship = r2(sum('ship') + Number(inv.shipping || 0)), pph = r2(Math.abs(sum('pph')) + Number(inv.pph23 || 0)), total = r2(grand - ship + pph);
  const mode = inv.disp_mode || 'full', dp = Number(inv.disp_dp_amount || (inv.disp_dp_pct ? R0(total * inv.disp_dp_pct / 100) : 0));
  const base = Number(inv.ppn) > 0 ? { ...invX(inv), qb: false } : { qb: true, hj: total, hj0: total, disc: 0, dpp: 0, ppn: 0 };
  return { ...base, total, mode, dp, dpPct: inv.disp_dp_pct, ship, pph, grand,
    bill: mode === 'dp' ? dp : mode === 'pelunasan' ? total - dp : total };
}
const invXL = (inv, lines) => inv.from_qb || inv.qb_txn_id ? qbInvX(inv, lines) : invX(inv);
const invRows = (inv, lines) => lines.filter(l => !l.is_component && !l.is_note && (!(inv.from_qb || inv.qb_txn_id) || qbLineRole(l) === 'item'));
const fdShort = d => { if (!d) return ''; const t = new Date(d + 'T00:00:00'); return `${t.getDate()} ${['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][t.getMonth()]} ${String(t.getFullYear()).slice(2)}`; };
// cetakan FAKTUR PENJUALAN (A4 berdiri)
const fakturNo = n => { const m = String(n || '').trim().match(/^([A-Za-z]+)\s*(\d{2})(\d{2,})$/); return m ? `${m[1]}${m[3]}-${m[2]}` : (n || ''); };   // RJK 26254 -> RJK254-26
function fakturHtml(inv, c, lines, S) {
  const rows = invRows(inv, lines); let no = 0;
  const days = Math.round((new Date(inv.due_date) - new Date(inv.inv_date)) / 864e5);
  const syarat = inv.terms_text || (days <= 0 ? 'CBD' : `${days} hari`);
  const body = rows.map(l => { const dp = Number(l.disc_pct || 0), net = r2(l.price * (1 - dp / 100));
    return `<tr><td class="c">${++no}</td><td>${esc(l.description)}</td><td class="num">${Number(l.qty).toLocaleString('id-ID', { maximumFractionDigits: 3 })}</td><td class="c">${esc(uomOf(l))}</td><td class="num">${rp(l.price)}</td><td class="c">${dp ? fnum(dp) + '%' : '-'}</td><td class="num">${rp(net)}</td><td class="num">${rp(l.amount)}</td></tr>`; }).join('');
  const fill = Math.max(10, 128 - rows.length * 6);
  return `<div class="fk">
  <div class="fk-top"><div><div class="fk-t">FAKTUR PENJUALAN</div>
    <table class="fk-cust">${[['Company Name', c?.name || ''], ['Address', c?.address && c.address !== c.name ? c.address : ''],
      ...(c?.tax_id_type === 'nik' ? [['NIK', fmtTaxId(c.nik)], ['Nama (NIK)', c.nik_name || '']] : [['NPWP', fmtTaxId(c?.npwp)]])]
      .map(([k, v]) => `<tr><td class="k">${k}</td><td class="cl">:</td><td style="white-space:pre-line">${esc(v)}</td></tr>`).join('')}</table></div>
    <div class="fk-co"><b>${esc(C.company.replace(/^PT /, 'PT. '))}</b><div style="white-space:pre-line">${esc(S.company_address || '')}</div></div></div>
  <table class="fk-grid"><thead><tr><th>No. Faktur</th><th>Tgl. Faktur</th><th>Due date</th><th>Pengirim</th><th>Syarat</th><th style="width:34%">No. PO</th></tr></thead>
    <tbody><tr><td class="c">${esc(fakturNo(inv.inv_no))}</td><td class="c">${fdShort(inv.inv_date)}</td><td class="c">${fdShort(inv.due_date)}</td><td class="c">${esc(inv.shipper || '')}</td><td class="c">${esc(syarat)}</td><td class="c">${esc(inv.po_customer || '')}</td></tr></tbody></table>
  <table class="fk-grid fk-lines"><thead><tr><th style="width:5%">No.</th><th>Deskripsi Barang</th><th colspan="2" style="width:10%">Qty</th><th style="width:14%">Harga Satuan</th><th style="width:8%">% Diskon</th><th style="width:14%">Harga Netto</th><th style="width:15%">Jumlah</th></tr></thead>
    <tbody>${body}<tr class="fill"><td style="height:${fill}mm"></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody></table>
  <div class="fk-bot"><div class="fk-note">${esc(S.invoice_footer_note || '')}</div>
    <div class="tot fk-tot">${invTotRows(invXL(inv, lines), inv.print_hide || [])}</div></div>
  <div class="fk-foot"><div class="fk-bank">${esc(S.invoice_bank_note || '')}</div>
    <div class="fk-sig"><div>Diterima dalam keadaan baik</div><div class="fk-sp"></div><div class="fk-ln">Nama &amp; cap perusahaan</div></div>
    <div class="fk-sig"><div>Authorized Signature</div><div class="fk-sp"></div><div class="fk-ln">&nbsp;</div></div></div>
</div>`;
}

// cetakan versi TOKO (A4 berdiri, tanpa PPN/DPP, format seperti nota QB lama)
function tokoHtml(inv, c, lines) {
  const QB = !!(inv.from_qb || inv.qb_txn_id), X = QB ? qbInvX(inv, lines) : null;
  const rows = invRows(inv, lines).filter(l => !QB || String(l.item?.sku || '').toUpperCase() !== 'PPN');
  const days = Math.round((new Date(inv.due_date) - new Date(inv.inv_date)) / 864e5);
  const syarat = inv.terms_text || (days <= 0 ? 'CBD' : `Net ${days}`);
  const fd = d => { if (!d) return ''; const t = new Date(d + 'T00:00:00'); return `${String(t.getDate()).padStart(2, '0')}/${String(t.getMonth() + 1).padStart(2, '0')}/${t.getFullYear()}`; };
  // harga per baris sudah termasuk PPN (dan diskon nominal dibagi rata); jumlah semua baris dipaksa = Jumlah akhir
  const rate = QB ? 0 : Number(inv.ppn_rate) || 0, ship = QB ? X.ship : Number(inv.shipping || 0), sub = Number(inv.subtotal) || 0, dfac = sub > 0 ? 1 - Number(inv.discount || 0) / sub : 1;
  const target = r2(Number(inv.total) - ship);
  const raw = rows.map(l => Number(l.amount) * dfac * (1 + (l.no_ppn ? 0 : rate)));
  const rawSum = raw.reduce((t, x) => t + x, 0);
  const amt = raw.map(x => rawSum ? r2(x * target / rawSum) : 0);
  if (amt.length) { const diff = r2(target - amt.reduce((t, x) => t + x, 0)); const big = amt.indexOf(Math.max(...amt)); amt[big] = r2(amt[big] + diff); }
  const body = rows.map((l, i) => `<tr><td class="c">${Number(l.qty).toLocaleString('id-ID', { maximumFractionDigits: 3 })} ${esc(uomOf(l))}</td><td>${esc(l.description)}</td><td class="num">${rp(Number(l.qty) ? r2(amt[i] / Number(l.qty)) : 0)}</td><td class="num">${rp(amt[i])}</td></tr>`).join('');
  const fill = Math.max(8, 72 - rows.length * 5);
  return `<div class="tk">
  <div class="tk-top"><div class="tk-boxes"><table class="tk-g"><tr><th>P.O. Number</th><th>No Invoice</th><th rowspan="2" class="tk-net">${esc(syarat)}</th><th>Jatuh Tempo</th></tr>
      <tr><td>${esc(inv.po_customer || '')}</td><td>${esc(inv.inv_no)}</td><td>${fd(inv.due_date)}</td></tr></table></div>
    <div class="tk-right"><div class="tk-date">${fd(inv.inv_date)}</div><div class="tk-cust">${esc(c?.name || '')}${(() => { const a = c?.address_store || (c?.address !== c?.name ? c?.address : ''); return a ? `<div class="tk-addr">${esc(a)}</div>` : ''; })()}</div></div></div>
  <table class="tk-g tk-lines"><thead><tr><th style="width:11%">Qty</th><th>Nama Barang</th><th style="width:17%">Harga Satuan</th><th style="width:17%">Jumlah</th></tr></thead>
    <tbody>${body}<tr class="fill"><td style="height:${fill}mm"></td><td></td><td></td><td></td></tr></tbody></table>
  <div class="tk-sum">${ship ? `<span>Ongkir Rp. <b class="tk-box">${rp(ship)}</b></span>` : ''}<span>Jumlah Rp. <b class="tk-box">${rp(inv.total)}</b></span></div>
  <div class="tk-sig"><div>Tanda Terima,</div><div>Hormat Kami,</div></div>
</div>`;
}

// ---------------- detail invoice (+ cetak) ----------------
async function viewInvoice(id) {
  const [{ data: inv, error }, { data: lines }, { data: pays }] = await Promise.all([
    sb.from('v_invoice_list').select('*').eq('id', id).single(),
    sb.from('sales_invoice_line').select('id,parent_id,is_component,is_note,note_hidden,description,qty,price,amount,disc_pct,no_ppn,cost_at_sale,disp_role,uom,item:item_id(sku,uom)').eq('invoice_id', id).order('id'),
    sb.from('payment_apply').select('amount,payment:payment_id(id,pay_date,ref_no,bank:bank_acc_id(full_name))').eq('invoice_id', id)]);
  if (error) return toast(errMsg(error), 1);
  const { data: wos } = await sb.from('invoice_writeoff').select('id,wdate,amount,memo,is_void,acc:account_id(name)').eq('invoice_id', id).order('id');
  const [{ data: c }, { data: sets }] = await Promise.all([sb.from('contact').select('id,name,address,npwp,cust_no,terms_days,address_store,tax_id_type,nik,nik_name').eq('id', inv.customer_id).single(),
    sb.from('app_setting').select('key,value').in('key', ['company_address', 'invoice_bank_note', 'invoice_footer_note', 'invoice_signer'])]);
  const S = Object.fromEntries((sets || []).map(x => [x.key, x.value]));
  if (inv.from_qb) { const { data: dx } = await sb.from('sales_invoice').select('disp_mode,disp_dp_amount,disp_dp_pct').eq('id', id).single(); Object.assign(inv, dx || {}); }
  const canDisp = inv.from_qb && ['open', 'paid'].includes(inv.status) && can('sales', 'finance');
  const dnOn = Number(inv.ppn) > 0 || Number(inv.ppn_rate) > 0 || (lines || []).some(l => isPpnSku(l.item?.sku));
  const dnTd = l => dnOn ? `<td class="num muted">${l.no_ppn || (inv.from_qb && (isPpnSku(l.item?.sku) || qbLineRole(l) !== 'item')) ? '-' : rp(r2(Number(l.amount) * 11 / 12))}</td>` : '';
  app.innerHTML = `<div class="bar no-print"><button onclick="history.back()">← Kembali</button>
  ${can('sales', 'finance') ? '<button id="edcust" title="Alamat, NPWP, Customer No untuk cetakan">✎ Data customer</button>' : ''}
  ${inv.status === 'open' ? `<button class="pri" onclick="location.hash='#bayar-c${inv.customer_id}'">Terima pembayaran</button>` : ''}
  <button onclick="window.print()">Cetak</button>
  <label style="flex-direction:row;align-items:center;gap:6px">Format cetak <select id="pfmt"><option value="pt">PT (Faktur Penjualan, A4)</option><option value="toko">Toko (nota, ½ halaman A4)</option></select></label>
  ${exportSel()}
  ${['open', 'paid'].includes(inv.status) && can('sales', 'finance') ? `<a class="btn" href="#inv-edit-${id}">Edit invoice</a>` : ''}
  ${inv.status === 'open' && Number(inv.paid) > 0 && Number(inv.balance) > 0 && (can('finance') || me?.can_wo) ? '<button id="wo" title="Sisa kecil karena potongan biaya transfer / selisih → dicatat sebagai biaya admin">Nolkan sisa (biaya admin)</button>' : ''}
  ${inv.status === 'open' && Number(inv.paid) === 0 && (can('finance') || me?.can_void) ? '<button class="danger" id="void">Batalkan</button>' : ''}
  ${['open', 'void'].includes(inv.status) && Number(inv.paid) === 0 && (can('finance') || me?.can_void) ? '<button class="danger" id="del">Hapus</button>' : ''}
  ${inv.status !== 'void' && Number(inv.paid) !== 0 && can('finance') ? '<span class="muted" style="font-size:12px" title="Batalkan pembayaran / biaya admin di bawah dulu">Batal/Hapus: batalkan pembayarannya dulu</span>' : ''}</div>
  <div class="print-only">${inv.print_format === 'toko' ? tokoHtml(inv, c, lines || []) : fakturHtml(inv, c, lines || [], S)}</div>
  <style id="pgsz">@media print{@page{size:A4 portrait;margin:0}}</style>
  <div class="card no-print">
  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px">
    <div><h1 style="margin:0">INVOICE</h1><div style="font-size:18px;font-weight:600">${esc(inv.inv_no)}</div>
    <span class="pill p-${inv.status}">${{open:'Belum lunas',paid:'Lunas',void:'Batal'}[inv.status]}</span>${inv.from_qb ? ' <span class="pill p-void">dari QuickBooks</span>' : ''}</div>
    <div><div class="muted">Kepada</div><b>${esc(c?.name)}</b><div style="white-space:pre-line">${esc(c?.address || '')}</div>${c?.tax_id_type === 'nik' ? (c.nik ? `<div>NIK ${esc(fmtTaxId(c.nik))}${c.nik_name ? ' a.n. ' + esc(c.nik_name) : ''}</div>` : '') : c?.npwp ? `<div>NPWP ${esc(c.npwp)}</div>` : ''}${c?.address_store ? `<div class="muted" style="white-space:pre-line">Toko: ${esc(c.address_store)}</div>` : ''}</div>
    <div><div>Tanggal: <b>${fdate(inv.inv_date)}</b></div><div>Jatuh tempo: <b>${fdate(inv.due_date)}</b></div>${inv.po_customer ? `<div>PO: <b>${esc(inv.po_customer)}</b></div>` : ''}${inv.project_name ? `<div>Proyek: <b>${esc(inv.project_name)}</b></div>` : ''}${inv.sales_name ? `<div>Sales: <b>${esc(inv.sales_name)}</b></div>` : ''}</div>
  </div>
  <div class="scroll" style="margin-top:16px"><table><thead><tr><th>#</th><th>Item</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th>${dnOn ? '<th class="num" title="Jumlah × 11/12, tidak dicetak">DPP Nilai Lain</th>' : ''}</tr></thead><tbody>
  ${(() => { let no = 0; return (lines || []).filter(l => !l.is_component && (!inv.from_qb || l.is_note || qbLineRole(l) === 'item')).map(l => { if (l.is_note) return `<tr class="${l.note_hidden ? 'no-print' : ''}"><td></td><td colspan="${dnOn ? 6 : 5}" style="font-style:italic;white-space:pre-line${l.note_hidden ? ';background:#fffbe6' : ''}">${l.note_hidden ? '<span class="pill p-void">internal, tidak dicetak</span> ' : ''}${esc(l.description)}</td></tr>`;
    const cs = lines.filter(c => c.parent_id === l.id); return `<tr><td>${++no}</td><td>${esc(l.item?.sku || '')}</td><td>${esc(l.description)}${l.no_ppn ? ' <small class="muted">(tanpa PPN)</small>' : ''}${cs.length ? ` <button type="button" class="no-print tg" data-p="${l.id}" style="min-height:auto;padding:2px 8px;font-size:12px">▸ Rincian barang keluar (${cs.length})</button>` : ''}</td><td class="num">${Number(l.qty).toLocaleString('id-ID')} ${esc(uomOf(l))}</td><td class="num">${rp(l.price)}</td><td class="num">${rp(l.amount)}</td>${dnTd(l)}</tr>
    ${cs.map(c => `<tr class="no-print cr-${l.id}" hidden style="background:var(--pri2)"><td></td><td><small>${esc(c.item?.sku || '')}</small></td><td><small>↳ ${esc(c.description)}</small></td><td class="num"><small>${Number(c.qty).toLocaleString('id-ID')}</small></td><td class="num" colspan="${dnOn ? 3 : 2}"><small class="muted">HPP ${c.cost_at_sale != null ? rp(c.qty * c.cost_at_sale) : '— (bukan item stok)'}</small></td></tr>`).join('')}`; }).join(''); })()}
  </tbody></table></div>
  ${(() => { const L = lines || [], tx = Number(inv.ppn_rate) > 0 || Number(inv.ppn) > 0;
    return rakitHtml(L.filter(l => !l.is_component && !l.is_note).map(l => { const cs = L.filter(c => c.parent_id === l.id);
      return { desc: l.description || l.item?.sku || '', sale: tx && !l.no_ppn ? R0(Number(l.amount) * 1.11) : Number(l.amount), cost: r2(cs.reduce((t, c) => t + Number(c.qty) * Number(c.cost_at_sale || 0), 0)), unk: cs.filter(c => c.cost_at_sale == null).length, comps: cs }; }), Number(inv.total), tx); })()}
  ${(() => { const X = invXL(inv, lines || []);
    const opts = [X.dpp && ['dpp', 'DPP Nilai Lain'], X.mode !== 'full' && ['dp', X.mode === 'dp' ? 'DP' : 'DP & Pelunasan'], X.ship && ['ship', 'Ongkir'], X.pph && ['pph', 'PPh 23']].filter(Boolean);
    return `${opts.length ? `<p class="no-print muted" style="margin:12px 0 0;text-align:right">Tampilkan di cetakan: ${opts.map(([k, l]) => `<label style="display:inline-flex;flex-direction:row;gap:4px;align-items:center;margin-left:10px"><input type="checkbox" class="ph" data-k="${k}" style="min-height:auto"${(inv.print_hide || []).includes(k) ? '' : ' checked'}> ${l}</label>`).join('')}</p>` : ''}
    <div class="tot" id="itot" style="margin-top:12px">
    ${invTotRows(X, inv.print_hide || [])}`; })()}
  <div><span>Sudah dibayar</span><span class="num">${rp(inv.paid)}</span></div><div><b>Sisa tagihan</b><b class="num">Rp ${rp(inv.balance)}</b></div></div>
  ${inv.memo ? `<p class="muted">Catatan: ${esc(inv.memo)}</p>` : ''}
  ${canDisp ? `<details class="no-print card" style="background:#fffbe6;margin-top:12px"${inv.disp_mode || (lines || []).some(l => l.disp_role) ? ' open' : ''}><summary><b>Tampilan tagihan</b> — DP / pelunasan / ongkir / PPh 23 (hanya tampilan, pembukuan & total tidak berubah)</summary>
    <div class="grid2" style="margin-top:8px"><label>Jenis tampilan<select id="qdm"><option value="">Biasa</option><option value="dp">DP (tagihan uang muka)</option><option value="pelunasan">Pelunasan (TOTAL − DP)</option></select></label>
    <div class="grid2" style="gap:8px"><label>DP nominal (Rp)<input id="qda" inputmode="numeric" value="${inv.disp_dp_amount ? rp(inv.disp_dp_amount) : ''}"></label><label>atau DP (%)<input id="qdp" inputmode="decimal" value="${inv.disp_dp_pct ? String(Number(inv.disp_dp_pct)).replace('.', ',') : ''}"></label></div></div>
    <table style="margin-top:8px"><thead><tr><th>Baris</th><th class="num">Jumlah</th><th>Tampil sebagai</th></tr></thead><tbody>${(lines || []).filter(l => !l.is_component && !l.is_note).map(l => `<tr><td>${esc(l.item?.sku ? l.item.sku + ' — ' : '')}${esc(l.description)}</td><td class="num">${rp(l.amount)}</td><td><select class="qro" data-id="${l.id}"><option value="item">Barang / jasa</option><option value="ship">Ongkir</option><option value="pph">PPh 23</option></select></td></tr>`).join('')}</tbody></table>
    <p class="muted" style="font-size:13px">Baris ONGKIR dan PPh otomatis dikenali; ubah kalau salah. Baris PPN tetap baris biasa.</p><p><button class="pri" id="qds">Simpan tampilan</button></p></details>` : ''}
  ${(pays || []).length ? `<h2 class="no-print">Pembayaran</h2><table class="no-print"><tbody>${pays.map(p => `<tr><td>${fdate(p.payment?.pay_date)}</td><td>${esc(p.payment?.bank?.full_name || '')}</td><td>${esc(p.payment?.ref_no || '')}</td><td class="num">${rp(p.amount)}</td><td>${can('finance') ? `<button class="danger vp" data-p="${p.payment?.id}">Batalkan</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
  ${(wos || []).length ? `<h2 class="no-print">Biaya admin / selisih</h2><table class="no-print"><tbody>${wos.map(w => `<tr${w.is_void ? ' style="opacity:.5;text-decoration:line-through"' : ''}><td>${fdate(w.wdate)}</td><td>${esc(w.acc?.name || '')}</td><td>${esc(w.memo || '')}</td><td class="num">${rp(w.amount)}</td><td>${w.is_void ? 'Batal' : can('finance') ? `<button class="danger vw" data-w="${w.id}">Batalkan</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
  $('#pfmt').value = inv.print_format || 'pt';
  $('#expf').onchange = async e => { const f = e.target.value; e.target.value = ''; if (!f) return;
    await exportDoc(f, fakturNo(inv.inv_no) + ' ' + (c?.name || ''), f === 'xlsx' ? { D: invDocData(inv, c, lines || [], invXL(inv, lines || []), inv.print_hide), S } : null); };
  if (canDisp) { $('#qdm').value = inv.disp_mode || ''; app.querySelectorAll('.qro').forEach(sl => sl.value = qbLineRole(lines.find(l => l.id === +sl.dataset.id)));
    $('#qds').onclick = async () => { const m = $('#qdm').value, da = num($('#qda').value), dpc = num($('#qdp').value.replace('.', ','));
      if (m && !(da > 0) && !(dpc > 0)) return toast('Isi DP nominal atau %', 1);
      const { error } = await sb.rpc('set_qb_invoice_display', { p_id: id, p_mode: m, p_dp_amount: da || null, p_dp_pct: dpc || null,
        p_roles: [...app.querySelectorAll('.qro')].map(x => ({ id: +x.dataset.id, role: x.value })) });
      if (error) return toast(errMsg(error), 1); toast('Tampilan disimpan'); viewInvoice(id); }; }
  $('#pfmt').onchange = async () => { const { error } = await sb.rpc('set_invoice_print_format', { p_id: id, p_format: $('#pfmt').value }); if (error) return toast(errMsg(error), 1); viewInvoice(id); };
  $('#edcust')?.addEventListener('click', () => editCustomer(inv.customer_id, () => viewInvoice(id)));
  app.querySelectorAll('.ph').forEach(cb => cb.onchange = async () => {
    const hide = [...app.querySelectorAll('.ph')].filter(x => !x.checked).map(x => x.dataset.k);
    const { error } = await sb.rpc('set_invoice_print_hide', { p_id: id, p_hide: hide }); if (error) return toast(errMsg(error), 1);
    inv.print_hide = hide; viewInvoice(id); });
  app.querySelectorAll('.vp').forEach(btn => btn.onclick = async () => {
    const r = prompt('Batalkan seluruh pembayaran ini (semua alokasinya dikembalikan)? Tulis alasan:'); if (!r) return;
    const { error } = await sb.rpc('void_payment', { p_payment_id: +btn.dataset.p, p_reason: r }); if (error) return toast(errMsg(error), 1);
    toast('Pembayaran dibatalkan — silakan input ulang'); viewInvoice(id); });
  app.querySelectorAll('.tg').forEach(b => b.onclick = () => { const rs = app.querySelectorAll('.cr-' + b.dataset.p), show = rs[0]?.hidden; rs.forEach(r => r.hidden = !show); b.textContent = (show ? '▾' : '▸') + b.textContent.slice(1); });
  $('#void')?.addEventListener('click', () => actionBox(`<div style="flex-basis:100%"><b>Batalkan invoice ${esc(inv.inv_no)}</b> — invoice tetap ada dengan status <b>Batal</b>; ${inv.from_qb ? 'piutang saldo awal dari QB dibalik (jurnal ke <i>Opening Bal Equity</i>), koreksi edit & perakitan dibatalkan.' : 'jurnal penjualan/PPN/piutang dibalik dan stok kembali.'}</div>
      <label style="flex:1">Alasan pembatalan<input name="r" required></label><button class="danger">Batalkan invoice ini</button>`, async box => {
      const { error } = await sb.rpc('void_invoice', { p_invoice_id: id, p_reason: box.querySelector('[name=r]').value.trim() });
      if (error) return toast(errMsg(error), 1); toast('Invoice dibatalkan'); viewInvoice(id); }));
  $('#del')?.addEventListener('click', () => actionBox(`<div style="flex-basis:100%"><b>Hapus invoice ${esc(inv.inv_no)}</b> — invoice <b>hilang dari daftar</b> beserta jurnal &amp; pergerakan stoknya${inv.from_qb && inv.status !== 'void' ? ' (piutang saldo awal QB dibalik ke <i>Opening Bal Equity</i>)' : ''}. Nomor invoice tidak dipakai ulang. Isinya tetap disimpan di log penghapusan.</div>
      <label style="flex:1">Alasan penghapusan<input name="r" required></label><button class="danger">Hapus invoice ini</button>`, async box => {
      if (!confirm(`Hapus invoice ${inv.inv_no}? Tidak bisa dikembalikan dari aplikasi.`)) return;
      const { error } = await sb.rpc('delete_invoice', { p_invoice_id: id, p_reason: box.querySelector('[name=r]').value.trim() });
      if (error) return toast(errMsg(error), 1); toast('Invoice dihapus'); location.hash = '#invoice'; }));
  app.querySelectorAll('.vw').forEach(btn => btn.onclick = async () => {
    const r = prompt('Batalkan biaya admin ini (sisa tagihan kembali terbuka)? Tulis alasan:'); if (!r) return;
    const { error } = await sb.rpc('void_invoice_writeoff', { p_id: +btn.dataset.w, p_reason: r }); if (error) return toast(errMsg(error), 1);
    toast('Biaya admin dibatalkan'); viewInvoice(id); });
  $('#wo')?.addEventListener('click', async () => {
    const { data: accs } = await sb.from('account').select('id,name').in('type', ['Expense', 'OtherExpense']).in('name', ['Bank Service Charges', 'Bank Administration', 'Other Expenses']);
    actionBox(`<div style="flex-basis:100%"><b>Nolkan sisa invoice ${esc(inv.inv_no)}</b> — sisa Rp ${rp(inv.balance)} dicatat sebagai biaya (piutang berkurang, tidak ada uang masuk).</div>
      <label>Jumlah (Rp)<input name="a" inputmode="numeric" value="${rp(inv.balance)}" required></label><label>Tanggal<input name="d" type="date" value="${today()}" required></label>
      <label>Akun biaya<select name="acc">${(accs || []).map(a => `<option value="${a.id}"${a.name === 'Bank Service Charges' ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label style="flex:1">Keterangan<input name="m" value="Biaya admin transfer"></label><button class="pri">Simpan</button>`, async box => {
      const f = n => box.querySelector(`[name=${n}]`).value, a = num(f('a'));
      if (!(a > 0) || a > Number(inv.balance) + 0.005) return toast('Jumlah harus > 0 dan tidak melebihi sisa', 1);
      if (a > 100000 && !confirm(`Rp ${rp(a)} cukup besar untuk biaya admin. Yakin sisa ini memang tidak akan ditagih lagi?`)) return;
      const { error } = await sb.rpc('writeoff_invoice_balance', { p_invoice_id: id, p_amount: a, p_date: f('d'), p_memo: f('m'), p_acc_id: +f('acc') || null });
      if (error) return toast(errMsg(error), 1); toast('Sisa invoice dinolkan sebagai biaya admin'); viewInvoice(id); });
  });
}

// ---------------- terima pembayaran ----------------
async function viewPayment(customerId) {
  if (!can('sales', 'finance')) { app.innerHTML = '<p class="pad">Peran Anda tidak bisa mencatat pembayaran.</p>'; return; }
  const bk = await banks();
  app.innerHTML = `<h1>Terima pembayaran</h1><form id="f" class="card" autocomplete="off"><div class="grid2">
  <label>Customer<div class="ac"><input id="cust" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
  <label>Masuk ke rekening<select id="bank" required><option value="">— pilih —</option>${bk.map(b => `<option value="${b.id}">${esc(b.full_name)}</option>`).join('')}</select></label>
  <label>Tanggal terima<input id="d" type="date" value="${today()}" required></label>
  <label>Jumlah diterima (Rp)<input id="amt" inputmode="numeric" placeholder="otomatis = total invoice yang dicentang"></label>
  <label>No. referensi / bukti transfer<input id="ref"></label><label>Catatan<input id="memo"></label></div>
  <h2>Pilih invoice yang dibayar</h2><p class="muted" style="margin-top:0"><b>Centang invoice yang dibayar customer</b> (bisa dicari per no. invoice / PO). Jumlah per invoice bisa diubah untuk bayar sebagian. Kelebihan dicatat sebagai uang muka customer.</p>
  <div class="bar"><input id="fq" type="search" placeholder="cari no. invoice / no. PO" style="flex:1"><button type="button" id="oldest">Isi otomatis dari terlama</button><button type="button" id="clr">Kosongkan</button></div>
  <div class="scroll"><table><thead><tr><th></th><th>No. invoice</th><th>No. PO</th><th>Tanggal</th><th>Jatuh tempo</th><th class="num">Sisa</th><th class="num">Dibayar</th></tr></thead><tbody id="ol"><tr><td colspan="7" class="muted">Pilih customer</td></tr></tbody></table></div>
  <div class="tot" id="tot"></div><p class="right"><button class="pri" id="save">Simpan pembayaran</button></p></form>`;
  let open = [], amtManual = false;
  const rows = () => [...document.querySelectorAll('#ol tr[data-i]')];
  const loadOpen = async cid => {
    const { data, error } = await sb.from('v_invoice_list').select('id,inv_no,inv_date,due_date,balance,from_qb,po_customer').eq('customer_id', cid).eq('status', 'open').order('due_date');
    if (error) return toast(errMsg(error), 1); open = data;
    $('#ol').innerHTML = open.map((r, i) => `<tr data-i="${i}"><td><input type="checkbox" class="ck" style="min-height:auto"></td><td>${esc(r.inv_no)}${r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${esc(r.po_customer || '')}</td><td>${fdate(r.inv_date)}</td><td>${fdate(r.due_date)}</td><td class="num">${rp(r.balance)}</td><td><input class="al num" inputmode="numeric" value="0" style="width:150px"></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada invoice terbuka — pembayaran akan dicatat sebagai uang muka.</td></tr>';
    tot();
  };
  const tot = () => { const al = rows().reduce((s, r) => s + num($('.al', r).value), 0);
    if (!amtManual) $('#amt').value = al ? rp(al) : '';
    const amt = num($('#amt').value);
    rows().forEach(r => r.style.background = num($('.al', r).value) > 0 ? 'var(--pri2)' : '');
    $('#tot').innerHTML = `<div><span>Invoice dipilih</span><span class="num">${rows().filter(r => num($('.al', r).value) > 0).length}</span></div><div><span>Dialokasikan</span><span class="num">${rp(al)}</span></div><div><span>Diterima</span><span class="num">${rp(amt)}</span></div><div class="g"><span>Uang muka (sisa)</span><span class="num" style="color:${amt - al < 0 ? 'var(--bad)' : 'inherit'}">${rp(amt - al)}</span></div>`; };
  $('#ol').addEventListener('change', e => { if (!e.target.classList.contains('ck')) return; const r = e.target.closest('tr'); $('.al', r).value = e.target.checked ? rp(open[r.dataset.i].balance) : '0'; tot(); });
  $('#ol').addEventListener('input', e => { if (e.target.classList.contains('al')) { const r = e.target.closest('tr'); $('.ck', r).checked = num(e.target.value) > 0; } tot(); });
  $('#amt').addEventListener('input', () => { amtManual = !!$('#amt').value.trim(); tot(); });
  $('#fq').addEventListener('input', () => { const q = $('#fq').value.trim().toLowerCase(); rows().forEach(r => { const o = open[r.dataset.i]; r.hidden = q && !`${o.inv_no || ''} ${o.po_customer || ''}`.toLowerCase().includes(q); }); });
  $('#oldest').onclick = () => { let left = num($('#amt').value); if (!(left > 0)) return toast('Isi dulu jumlah diterima', 1); amtManual = true;
    rows().forEach(r => { const b = Number(open[r.dataset.i].balance), a = Math.max(0, Math.min(b, left)); $('.al', r).value = rp(a); $('.ck', r).checked = a > 0; left -= a; }); tot(); };
  $('#clr').onclick = () => { rows().forEach(r => { $('.al', r).value = '0'; $('.ck', r).checked = false; }); tot(); };
  autocomplete($('#cust'), customers, x => ({ main: x.name, sub: x.address || '', text: x.name }), x => loadOpen(x.id));
  if (customerId) { const c = (await customers()).find(x => x.id === customerId); if (c) { $('#cust').value = c.name; $('#cust').dataset.id = c.id; loadOpen(c.id); } }
  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    const cid = +$('#cust').dataset.id; if (!cid) return toast('Pilih customer dari daftar — kalau belum ada, klik "+ Customer baru"', 1);
    const amt = num($('#amt').value); if (!(amt > 0)) return toast('Centang invoice yang dibayar atau isi jumlah diterima', 1);
    const sel = rows().map(r => ({ invoice_id: open[r.dataset.i].id, amount: num($('.al', r).value), no: open[r.dataset.i].inv_no })).filter(a => a.amount > 0);
    if (sel.reduce((s, a) => s + a.amount, 0) > amt) return toast('Alokasi melebihi jumlah diterima', 1);
    if (!confirm(`Terima Rp ${rp(amt)} untuk:\n${sel.map(a => `• ${a.no}: Rp ${rp(a.amount)}`).join('\n') || '(uang muka, tanpa invoice)'}\n\nLanjutkan?`)) return;
    const applies = sel.map(({ no, ...a }) => a);
    $('#save').disabled = true;
    const { error } = await sb.rpc('receive_payment', { p_customer_id: cid, p_bank_acc_id: +$('#bank').value, p_pay_date: $('#d').value, p_amount: amt, p_applies: applies, p_ref_no: $('#ref').value.trim() || null, p_memo: $('#memo').value.trim() || null });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    toast('Pembayaran tersimpan'); location.hash = '#invoice-c' + cid;
  });
}

// ---------------- bank: saldo & mutasi ----------------
async function viewBank(accId) {
  const { data: bal, error } = await sb.from('v_bank_balance').select('*').order('full_name');
  if (error) return toast(errMsg(error), 1);
  const list = bal.filter(b => b.is_active || Number(b.saldo) !== 0);
  const total = list.reduce((s, b) => s + Number(b.saldo), 0);
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Rekening bank</h1>${isFin() ? `<a class="btn pri" href="#bank-masuk${accId ? '-' + accId : ''}">+ Uang masuk</a><a class="btn" href="#bank-keluar${accId ? '-' + accId : ''}">− Uang keluar</a><a class="btn" href="#bank-transfer${accId ? '-' + accId : ''}">⇄ Transfer</a><a class="btn" href="#bayar-vendor">Bayar vendor</a>` : ''}</div>
  <div class="kpis"><div class="card kpi"><div class="l">Total saldo semua rekening</div><div class="v">Rp ${rp(total)}</div></div></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Rekening</th><th class="num">Saldo</th><th>Transaksi terakhir</th></tr></thead><tbody id="bl">
  ${list.map(b => `<tr class="click${b.id === accId ? ' on' : ''}" data-b="${b.id}"><td><b>${esc(b.full_name)}</b>${b.is_active ? '' : ' <span class="pill p-void">nonaktif</span>'}</td><td class="num">${rp(b.saldo)}</td><td>${fdate(b.last_txn)}</td></tr>`).join('')}
  </tbody></table></div><div id="mut"></div>
<div id="dlg"></div>
  <p class="muted" style="font-size:13px">Saldo = buku besar. Mutasi bertanda QB adalah riwayat dari QuickBooks (hanya baca); setelahnya transaksi di aplikasi ini.</p>`;
  $('#bl').addEventListener('click', e => { const tr = e.target.closest('[data-b]'); if (tr) location.hash = '#bank-' + tr.dataset.b; });
  if (!accId) return;
  const acc = bal.find(b => b.id === accId);
  $('#mut').innerHTML = `<h2>Mutasi: ${esc(acc?.full_name || '')}</h2>
  <div class="bar"><label>Dari<input id="m1" type="date"></label><label>Sampai<input id="m2" type="date"></label><label>Status periksa<select id="m3"><option value="">Semua</option><option value="0">Belum diperiksa</option><option value="1">Sudah diperiksa</option></select></label></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th title="Ditandai akuntan sudah diperiksa">✓</th><th>Tanggal</th><th>Jenis</th><th>Ref</th><th>Keterangan</th><th>Akun lawan</th><th class="num">Masuk</th><th class="num">Keluar</th><th class="num">Saldo</th></tr></thead><tbody id="mt"></tbody></table></div><p class="muted" id="mc"></p>`;
  const QBT = { 'Deposit': 'Setoran', 'Check': 'Cek/keluar', 'Bill Pmt -Check': 'Bayar vendor', 'Transfer': 'Transfer' };
  const SRC = { OPENING: 'Saldo awal', PAYMENT_IN: 'Terima bayar', PAYMENT_OUT: 'Bayar vendor', BANK: 'Masuk/keluar lain', TRANSFER: 'Transfer', MANUAL: 'Jurnal' };
  const load = async () => {
    let q = sb.from('v_bank_mutation_full').select('*').eq('account_id', accId).order('jdate', { ascending: false }).order('part', { ascending: false }).order('ord', { ascending: false }).limit(300);
    if ($('#m1').value) q = q.gte('jdate', $('#m1').value);
    if ($('#m2').value) q = q.lte('jdate', $('#m2').value);
    if ($('#m3').value) q = q.eq('checked', $('#m3').value === '1');
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    const ck = r => `<td style="text-align:center"><input type="checkbox" class="bck" data-p="${r.part}" data-o="${r.ord}"${r.checked ? ' checked' : ''}${isFin() ? '' : ' disabled'} title="${r.checked ? esc('Diperiksa ' + (r.checked_by_name || '') + ' · ' + new Date(r.checked_at).toLocaleString('id-ID')) : 'Belum diperiksa'}"></td>`;
    $('#mt').innerHTML = data.map(r => `<tr class="click" data-p="${r.part}" data-o="${r.ord}" title="Klik untuk lihat invoice / bill / PO terkait"${r.checked ? ' style="background:#f0faf3"' : ''}>${ck(r)}<td>${fdate(r.jdate)}</td><td>${r.source === 'QB' ? esc(QBT[r.txn_type] || r.txn_type || '') + ' <span class="pill p-void">QB</span>' : esc(SRC[r.source] || r.source)}</td><td>${esc(r.ref_no || '')}</td><td>${esc([r.contact, r.memo].filter(Boolean).join(' · '))}</td><td>${esc(r.source === 'OPENING' ? 'Saldo per 16/12/2026 dari QuickBooks' : (r.lawan || ''))}</td><td class="num">${Number(r.masuk) ? rp(r.masuk) : ''}</td><td class="num">${Number(r.keluar) ? rp(r.keluar) : ''}</td><td class="num">${rp(r.saldo_berjalan)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Belum ada mutasi</td></tr>';
    const nck = data.filter(r => r.checked).length;
    $('#mc').textContent = (data.length >= 300 ? 'Menampilkan 300 terbaru — persempit tanggal.' : `${data.length} mutasi`) + ` · ${nck} sudah diperiksa, ${data.length - nck} belum`;
  };
  $('#mt').addEventListener('click', e => { if (e.target.closest('.bck')) return; const tr = e.target.closest('tr[data-o]'); if (tr) bankTxnDialog(+tr.dataset.p, +tr.dataset.o); });
  $('#mt').addEventListener('change', async e => {
    const c = e.target.closest('.bck'); if (!c) return;
    const { error } = await sb.rpc('set_bank_check', { p_part: +c.dataset.p, p_ref: +c.dataset.o, p_checked: c.checked });
    if (error) { c.checked = !c.checked; return toast(errMsg(error), 1); }
    const tr = c.closest('tr'); tr.style.background = c.checked ? '#f0faf3' : '';
    c.title = c.checked ? 'Diperiksa ' + (me.full_name || me.username || '') + ' · baru saja' : 'Belum diperiksa';
  });
  ['m1', 'm2', 'm3'].forEach(i => $('#' + i).addEventListener('change', load));
  load(); $('#mut').scrollIntoView({ behavior: 'smooth' });
}

// popup detail transaksi bank: invoice (uang masuk) / bill + PO (bayar vendor)
async function bankTxnDialog(part, ord) {
  const dlg = $('#dlg'); dlg.innerHTML = '<div class="card" style="margin-top:16px">Memuat…</div>';
  const { data: d, error } = await sb.rpc('bank_txn_detail', { p_part: part, p_ord: ord });
  if (error) { dlg.innerHTML = ''; return toast(errMsg(error), 1); }
  const goto = (h, extra) => `<a href="${h}" onclick="${extra || ''}">`;
  const SRC = { PAYMENT_IN: 'Terima pembayaran customer', PAYMENT_OUT: 'Bayar vendor', BANK: 'Uang masuk / keluar lain', TRANSFER: 'Transfer antar rekening', OPENING: 'Saldo awal', MANUAL: 'Jurnal' };
  let body = '';
  if (d.kind === 'qb') {
    const nm = d.name || '';
    body = `<table><tbody><tr><td class="muted">Tanggal</td><td>${fdate(d.date)}</td></tr><tr><td class="muted">Jenis (QB)</td><td>${esc(d.type || '')}</td></tr><tr><td class="muted">No. ref</td><td>${esc(d.ref || '')}</td></tr>
      <tr><td class="muted">Nama</td><td>${esc(nm)}</td></tr><tr><td class="muted">Keterangan</td><td>${esc(d.memo || '')}</td></tr><tr><td class="muted">Akun lawan</td><td>${esc(d.split || '')}</td></tr><tr><td class="muted">Jumlah</td><td><b>Rp ${rp(Math.abs(d.amount))}</b> ${d.amount >= 0 ? '(masuk)' : '(keluar)'}</td></tr></tbody></table>
      <p class="muted">Riwayat QuickBooks tidak menyimpan invoice/bill yang dibayar oleh transaksi ini.${nm ? ' Cari dokumen atas nama ini:' : ''}</p>
      ${nm ? `<p class="bar"><button type="button" id="qi">Cari invoice "${esc(nm)}"</button><button type="button" id="qp">Cari PO "${esc(nm)}"</button></p>` : ''}`;
  } else {
    const p = d.payment, inv = d.invoices || [], bills = d.bills || [];
    body = `<table><tbody><tr><td class="muted">Tanggal</td><td>${fdate(d.date)}${d.void ? ' <span class="pill p-void">batal</span>' : ''}</td></tr><tr><td class="muted">Jenis</td><td>${esc(SRC[d.source] || d.source)}</td></tr>
      ${p ? `<tr><td class="muted">${p.direction === 'in' ? 'Customer' : 'Vendor'}</td><td><b>${esc(p.contact || '')}</b></td></tr><tr><td class="muted">Jumlah</td><td><b>Rp ${rp(p.amount)}</b></td></tr>` : ''}
      ${d.bank ? `<tr><td class="muted">Jumlah</td><td><b>Rp ${rp(d.bank.amount)}</b>${d.bank.contact ? ' · ' + esc(d.bank.contact) : ''}</td></tr>` : ''}
      ${d.ref || p?.ref ? `<tr><td class="muted">No. ref</td><td>${esc(d.ref || p.ref)}</td></tr>` : ''}${d.memo ? `<tr><td class="muted">Keterangan</td><td>${esc(d.memo)}</td></tr>` : ''}</tbody></table>`;
    if (inv.length) body += `<h3>Invoice yang dibayar</h3><div class="scroll"><table><thead><tr><th>No. invoice</th><th>Tanggal</th><th>Proyek / PO customer</th><th class="num">Total</th><th class="num">Dibayar di sini</th><th class="num">Sisa</th></tr></thead><tbody>
      ${inv.map(x => `<tr class="click" onclick="location.hash='#inv-${x.id}'"><td><b>${esc(x.no)}</b></td><td>${fdate(x.date)}</td><td>${esc([x.project, x.po_customer && 'PO ' + x.po_customer].filter(Boolean).join(' · '))}</td><td class="num">${rp(x.total)}</td><td class="num"><b>${rp(x.applied)}</b></td><td class="num">${rp(x.total - x.paid)}</td></tr>`).join('')}</tbody></table></div>`;
    if (bills.length) body += `<h3>Bill vendor yang dibayar</h3><div class="scroll"><table><thead><tr><th>No. bill</th><th>Tanggal</th><th>PO</th><th class="num">Total</th><th class="num">Dibayar di sini</th><th class="num">Sisa</th></tr></thead><tbody>
      ${bills.map(x => `<tr><td><a href="#bill-${x.id}"><b>${esc(x.no)}</b></a></td><td>${fdate(x.date)}</td><td>${(x.pos || []).map(o => `<a href="#po-${o.id}">${esc(o.no)}</a>${o.project ? ` <small class="muted">${esc(o.project)}</small>` : ''}`).join('<br>') || '<span class="muted">tanpa PO</span>'}</td><td class="num">${rp(x.total)}</td><td class="num"><b>${rp(x.applied)}</b></td><td class="num">${rp(x.total - x.paid)}</td></tr>`).join('')}</tbody></table></div>`;
    if (p && Number(p.unapplied) > 0) body += `<p style="color:var(--bad)"><b>Rp ${rp(p.unapplied)} belum dialokasikan</b> ke ${p.direction === 'in' ? 'invoice (uang muka / kelebihan bayar)' : 'bill (uang muka ke vendor)'}.</p>`;
    if (p && !inv.length && !bills.length && !Number(p.unapplied)) body += '<p class="muted">Tidak ada dokumen terkait.</p>';
    if (!p && d.lines) body += `<h3>Jurnal</h3><table><thead><tr><th>Akun</th><th>Keterangan</th><th class="num">Debit</th><th class="num">Kredit</th></tr></thead><tbody>${d.lines.map(l => `<tr><td>${esc(l.acc)}</td><td>${esc([l.contact, l.memo].filter(Boolean).join(' · '))}</td><td class="num">${Number(l.debit) ? rp(l.debit) : ''}</td><td class="num">${Number(l.credit) ? rp(l.credit) : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  dlg.innerHTML = `<div class="card" style="margin-top:16px"><div class="bar" style="margin:0"><h2 style="margin:0;flex:1">Detail transaksi</h2><button type="button" id="dx">✕ Tutup</button></div>${body}</div>`;
  $('#dx').onclick = () => dlg.innerHTML = '';
  $('#qi')?.addEventListener('click', () => { window.__preSearch = d.name; location.hash = '#invoice'; });
  $('#qp')?.addEventListener('click', () => { window.__preSearch = d.name; location.hash = '#po'; });
}

// ================= TAHAP 2-3: bank transaksi, pembelian, hutang =================
async function vendors() { return cache.vend ??= await fetchAll(() => sb.from('contact').select('id,name,address,npwp,terms_days').eq('kind', 'vendor').eq('is_active', true).order('name')); }
async function payBanks() { return cache.pbanks ??= (await sb.from('account').select('id,full_name,type').in('type', ['Bank', 'CreditCard']).eq('is_active', true).order('full_name')).data || []; }
async function postAccounts() { return cache.acc ??= (await sb.from('account').select('id,full_name,type').eq('is_active', true).not('type', 'in', '(Bank,AccountsReceivable,AccountsPayable,NonPosting)').order('type').order('full_name')).data || []; }
const ACC_T = { Income: 'Pendapatan', OtherIncome: 'Pendapatan lain', Expense: 'Biaya', OtherExpense: 'Biaya lain', CostOfGoodsSold: 'HPP', Equity: 'Modal', OtherCurrentLiability: 'Hutang lancar', LongTermLiability: 'Hutang jangka panjang', CreditCard: 'Kartu kredit', OtherCurrentAsset: 'Aset lancar', FixedAsset: 'Aset tetap', OtherAsset: 'Aset lain', FixedAssets: 'Aset tetap' };
const isFin = () => can('finance');
const isPay = () => can('finance', 'payables');
const isBuy = () => can('finance', 'purchasing');
const deny = t => { app.innerHTML = `<p class="pad">Peran Anda (${esc(me.role)}) tidak bisa ${t}.</p>`; };
function accSelect(list, order) {
  const g = {}; list.forEach(a => (g[a.type] ??= []).push(a));
  return '<option value="">— pilih akun —</option>' + (order || Object.keys(g)).filter(t => g[t]).map(t => `<optgroup label="${esc(ACC_T[t] || t)}">${g[t].map(a => `<option value="${a.id}">${esc(a.full_name)}</option>`).join('')}</optgroup>`).join('');
}
function vendorDialog(done) {
  const dlg = $('#dlg');
  dlg.innerHTML = `<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Vendor baru</h2><form id="vf2" class="grid2">
  <label>Nama *<input id="vn" required></label><label>NPWP<input id="vnp"></label><label>Telepon<input id="vph"></label><label>Email<input id="vem" type="email"></label>
  <label>Termin (hari)<input id="vt" type="number" min="0" value="30"></label><label style="grid-column:1/-1">Alamat<textarea id="vad" rows="2"></textarea></label>
  <p><button class="pri">Simpan vendor</button> <button type="button" id="vx">Batal</button></p></form></div>`;
  $('#vx').onclick = () => dlg.innerHTML = ''; $('#vn').focus();
  $('#vf2').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation(); const name = $('#vn').value.trim();
    const { data, error } = await sb.rpc('upsert_vendor', { p_id: null, p_name: name, p_npwp: $('#vnp').value.trim() || null, p_address: $('#vad').value.trim() || null, p_phone: $('#vph').value.trim() || null, p_email: $('#vem').value.trim() || null, p_terms_days: +$('#vt').value || 0 });
    if (error) return toast(errMsg(error).includes('duplicate') ? 'Nama vendor sudah ada' : errMsg(error), 1);
    cache.vend = null; dlg.innerHTML = ''; toast('Vendor ditambahkan'); done({ id: data, name });
  });
}

// ---------- transaksi bank: setor/terima, keluar/biaya, transfer ----------
async function viewBankEntry(kind, accId) {
  if (!isFin()) return deny('mencatat transaksi bank');
  const [bk, ac] = await Promise.all([payBanks(), postAccounts()]);
  const T = { receive: ['Setor / uang masuk lain', 'Masuk ke rekening', 'Sumber dana (akun lawan)', 'Contoh: setoran modal → Modal pemilik; bunga → Interest Income; pinjaman → Hutang. Pembayaran dari customer pakai menu "Terima bayar".'],
    spend: ['Uang keluar / biaya', 'Keluar dari rekening', 'Untuk biaya (akun lawan)', 'Contoh: listrik, gaji, ongkir, admin bank, prive. Pembayaran tagihan vendor pakai menu "Bayar vendor".'],
    transfer: ['Transfer antar rekening', 'Dari rekening', 'Ke rekening', 'Pindah dana antar rekening sendiri. Tidak memengaruhi laba-rugi.'] }[kind];
  const bankOpts = sel => '<option value="">— pilih —</option>' + bk.map(b => `<option value="${b.id}"${b.id === sel ? ' selected' : ''}>${esc(b.full_name)}${b.type === 'CreditCard' ? ' (kartu kredit)' : ''}</option>`).join('');
  const order = kind === 'spend' ? ['Expense', 'OtherExpense', 'CostOfGoodsSold', 'FixedAsset', 'OtherCurrentAsset', 'OtherCurrentLiability', 'LongTermLiability', 'Equity', 'CreditCard', 'Income', 'OtherIncome']
    : ['Equity', 'OtherIncome', 'Income', 'OtherCurrentLiability', 'LongTermLiability', 'OtherCurrentAsset', 'FixedAsset', 'Expense', 'OtherExpense', 'CostOfGoodsSold', 'CreditCard'];
  app.innerHTML = `<div class="bar"><button onclick="history.back()">← Kembali</button>
    <a class="btn${kind === 'receive' ? ' on' : ''}" href="#bank-masuk${accId ? '-' + accId : ''}">Uang masuk</a><a class="btn${kind === 'spend' ? ' on' : ''}" href="#bank-keluar${accId ? '-' + accId : ''}">Uang keluar</a><a class="btn${kind === 'transfer' ? ' on' : ''}" href="#bank-transfer${accId ? '-' + accId : ''}">Transfer</a></div>
  <h1>${T[0]}</h1><form id="f" class="card" autocomplete="off"><p class="muted" style="margin-top:0">${T[3]}</p><div class="grid2">
  <label>${T[1]}<select id="bank" required>${bankOpts(accId)}</select></label>
  <label>${T[2]}${kind === 'transfer' ? `<select id="to" required>${bankOpts()}</select>` : `<select id="cacc" required>${accSelect(ac, order)}</select>`}</label>
  <label>Tanggal<input id="d" type="date" value="${today()}" required></label>
  <label>Jumlah (Rp)<input id="amt" inputmode="numeric" required></label>
  <label>No. referensi / bukti<input id="ref"></label><label>Keterangan<input id="memo"${kind === 'transfer' ? '' : ' required'}></label></div>
  <p class="right"><button class="pri" id="save">Simpan</button></p></form>`;
  $('#amt').addEventListener('blur', e => { const v = num(e.target.value); if (v) e.target.value = rp(v); });
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const amt = num($('#amt').value); if (!(amt > 0)) return toast('Isi jumlah', 1);
    const bank = +$('#bank').value, to = kind === 'transfer' ? +$('#to').value : null;
    if (kind === 'transfer' && bank === to) return toast('Rekening asal dan tujuan sama', 1);
    $('#save').disabled = true;
    const { error } = await sb.rpc('bank_entry', { p_kind: kind, p_bank_acc_id: bank, p_txn_date: $('#d').value, p_amount: amt,
      p_counter_acc_id: kind === 'transfer' ? null : +$('#cacc').value, p_to_bank_id: to, p_contact_id: null, p_ref_no: $('#ref').value.trim() || null, p_memo: $('#memo').value.trim() || null });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    toast('Transaksi bank tersimpan'); location.hash = '#bank-' + bank;
  });
}

// ---------- hutang (AP) ----------
async function viewUtang() {
  const { data, error } = await sb.from('v_ap_aging').select('*').order('saldo_hutang', { ascending: false });
  if (error) return toast(errMsg(error), 1);
  const s = k => data.reduce((t, r) => t + Number(r[k]), 0);
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Vendor <span class="muted" style="font-size:16px;font-weight:400">· hutang</span></h1>${isPay() ? '<a class="btn pri" href="#bayar-vendor">Bayar vendor</a>' : ''}${isBuy() ? '<a class="btn" href="#bill-baru">+ Bill vendor</a>' : ''}</div>
  <div class="kpis"><div class="card kpi"><div class="l">Total hutang</div><div class="v">Rp ${rp(s('saldo_hutang'))}</div></div>
  <div class="card kpi"><div class="l">Belum jatuh tempo</div><div class="v">Rp ${rp(s('belum_jatuh_tempo'))}</div></div>
  <div class="card kpi"><div class="l">Lewat 1–30 hari</div><div class="v">Rp ${rp(s('d1_30'))}</div></div>
  <div class="card kpi"><div class="l">Lewat &gt;30 hari</div><div class="v">Rp ${rp(s('d31_60') + s('d60plus'))}</div></div></div>
  <div class="bar"><input id="q" placeholder="Cari vendor" style="flex:1"></div>
  <div class="scroll card" style="padding:0"><table><thead id="th"><tr><th data-k="vendor">Vendor</th><th class="num" data-k="saldo_hutang">Saldo hutang</th><th class="num" data-k="belum_jatuh_tempo">Belum JT</th><th class="num" data-k="d1_30">1–30</th><th class="num" data-k="d31_60">31–60</th><th class="num" data-k="d60plus">&gt;60</th><th class="num" data-k="jml_bill">Bill</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const draw = () => { const q = $('#q').value.toLowerCase();
    $('#tb').innerHTML = data.filter(r => !q || r.vendor.toLowerCase().includes(q)).map(r => `<tr class="click" data-v="${r.vendor_id}"><td>${esc(r.vendor)}</td><td class="num"><b>${rp(r.saldo_hutang)}</b></td><td class="num">${rp(r.belum_jatuh_tempo)}</td><td class="num">${rp(r.d1_30)}</td><td class="num">${rp(r.d31_60)}</td><td class="num">${rp(r.d60plus)}</td><td class="num">${r.jml_bill}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada hutang</td></tr>'; };
  sortable($('#th'), data, draw, { k: 'saldo_hutang', dir: -1 });
  $('#q').addEventListener('input', draw); draw();
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-v]'); if (tr) location.hash = '#bill-v' + tr.dataset.v; });
}

// ---------- daftar PO / bill ----------
const PST = { open: 'Menunggu barang', partial: 'Diterima sebagian', closed: 'Selesai', paid: 'Lunas', void: 'Batal' };   // status PO = penerimaan barang
const BST = { open: 'Belum lunas', partial: 'Belum lunas', paid: 'Lunas', closed: 'Lunas', void: 'Batal' };          // status bill = pembayaran
// kotak aksi (batal / hapus / biaya admin) di atas halaman
function actionBox(html, onSubmit) {
  app.querySelector('#actbox')?.remove();
  const box = document.createElement('div'); box.id = 'actbox'; box.className = 'card no-print'; box.style.cssText = 'margin-bottom:12px;border:2px solid var(--bad,#c00)';
  box.innerHTML = `<form class="bar" style="align-items:flex-end;flex-wrap:wrap">${html}<button type="button" class="cx">Tutup</button></form>`;
  app.prepend(box); box.scrollIntoView({ block: 'start' });
  $('.cx', box).onclick = () => box.remove();
  $('form', box).addEventListener('submit', async e => { e.preventDefault(); const b = $('button.danger, button.pri', box); if (b) b.disabled = true; try { await onSubmit(box); } finally { if (b) b.disabled = false; } });
  return box;
}
// status pembayaran PO (dari bill tertaut / cocok otomatis), diisi menyusul ke sel .pay[data-key]
async function fillPoPay(root) {
  const cells = [...root.querySelectorAll('.pay[data-key]')]; if (!cells.length) return;
  const { data, error } = await sb.rpc('po_pay_status', { p_keys: cells.map(c => c.dataset.key) });
  if (error) { cells.forEach(c => c.textContent = '?'); return; }
  const m = new Map((Array.isArray(data) ? data : []).map(r => [r.key, r]));
  cells.forEach(c => { const r = m.get(c.dataset.key); if (!r) { c.textContent = ''; return; } const sisa = Number(r.bill_total) - Number(r.paid);
    c.innerHTML = r.status === 'paid' ? '<span class="pill p-paid">Lunas</span>'
      : r.status === 'nobill' ? '<span class="muted" style="font-size:12px">Belum ada bill</span>'
      : `<span class="pill p-open" title="Bill Rp ${rp(r.bill_total)} · dibayar Rp ${rp(r.paid)}">Belum lunas</span><br><small class="muted">sisa ${rp(sisa)}</small>`; });
}
// ---------------- PO: tab Vendor (seperti Vendor Center QB) & Transaksi ----------------
const poTabs = t => `<div class="tabs no-print"><button type="button" data-tab="vend" class="${t === 'vend' ? 'on' : ''}">Vendor</button><button type="button" data-tab="trx" class="${t === 'trx' ? 'on' : ''}">Transaksi</button></div>`;
const bindPoTabs = () => app.querySelectorAll('.tabs [data-tab]').forEach(b => b.onclick = () => { localStorage.setItem('poTab', b.dataset.tab); location.hash === '#po' ? viewPOs() : (location.hash = '#po'); });
async function viewVendCenter(selId) {
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Purchase order</h1>${isBuy() ? '<a class="btn pri" href="#po-baru">+ PO baru</a>' : ''}</div>${poTabs('vend')}
  <div class="cc">
    <div class="card cc-left" style="padding:10px">
      <div style="display:flex;gap:6px;margin-bottom:6px"><select id="ccv" style="flex:0 0 auto"><option value="all">Vendor aktif</option><option value="bal">Ada saldo hutang</option></select><input id="ccq" type="search" placeholder="cari nama" style="flex:1;min-width:0"></div>
      <div class="cc-list"><table><thead id="ccth"><tr><th data-k="name">Nama</th><th class="num" data-k="bal">Hutang</th></tr></thead><tbody id="cctb"><tr><td colspan="2" class="muted">Memuat…</td></tr></tbody></table></div>
      <p class="muted" id="cccnt" style="font-size:12px;margin:6px 0 0"></p>
    </div>
    <div class="cc-right">
      <div class="card" id="ccinfo"><p class="muted">Pilih vendor di sebelah kiri.</p></div>
      <div class="card" style="margin-top:12px">
        <div class="bar" style="margin:0 0 8px"><label>Tampilkan<select id="ccw"><option value="po">PO</option><option value="bill">Bill</option></select></label>
          <label>Status<select id="ccs"></select></label>
          <label>Tanggal<select id="ccd"><option value="">Semua</option><option value="y0">Tahun ini</option><option value="y1">Tahun lalu</option><option value="d90">90 hari terakhir</option><option value="rg">Rentang…</option></select></label>
          <label id="ccrg" style="display:none">Dari<input id="ccd1" type="date"></label><label id="ccrg2" style="display:none">Sampai<input id="ccd2" type="date"></label>
          <button class="pri" id="ccnew" hidden>+ PO baru</button></div>
        <div class="scroll"><table><thead id="ccith"></thead><tbody id="ccitb"></tbody></table></div>
        <p class="muted" id="ccicnt" style="font-size:13px"></p>
      </div>
    </div>
  </div>`;
  bindPoTabs();
  const [vs, { data: ag }] = await Promise.all([vendors(), sb.from('v_ap_aging').select('vendor_id,saldo_hutang')]);
  const bal = new Map((ag || []).map(r => [r.vendor_id, Number(r.saldo_hutang)]));
  const all = vs.map(v => ({ ...v, bal: bal.get(v.id) || 0 }));
  let cur = null, rows = [];
  const drawList = () => {
    const q = $('#ccq').value.trim().toLowerCase().split(/\s+/).filter(Boolean), v = $('#ccv').value;
    const L = all.filter(c => (v !== 'bal' || Math.abs(c.bal) >= 0.01) && q.every(w => c.name.toLowerCase().includes(w)));
    $('#cctb').innerHTML = L.map(c => `<tr class="click${cur?.id === c.id ? ' sel' : ''}" data-c="${c.id}"><td>${esc(c.name)}</td><td class="num">${rp(c.bal)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">Tidak ada</td></tr>';
    $('#cccnt').textContent = `${L.length} vendor`;
  };
  sortable($('#ccth'), all, drawList, { k: 'name', dir: 1 }); drawList();
  ['ccq', 'ccv'].forEach(i => $('#' + i).addEventListener('input', drawList));
  const dateRange = () => { const v = $('#ccd').value, y = new Date().getFullYear();
    $('#ccrg').style.display = $('#ccrg2').style.display = v === 'rg' ? '' : 'none';
    if (v === 'y0') return [`${y}-01-01`, `${y}-12-31`]; if (v === 'y1') return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    if (v === 'd90') return [addDays(today(), -90), null]; if (v === 'rg') return [$('#ccd1').value || null, $('#ccd2').value || null]; return [null, null]; };
  const setMode = () => { const po = $('#ccw').value === 'po';
    $('#ccs').innerHTML = po ? '<option value="">Semua</option><option value="act">Menunggu barang</option><option value="closed">Selesai</option>' : '<option value="">Semua</option><option value="open">Belum lunas</option><option value="paid">Lunas</option>';
    $('#ccith').innerHTML = po ? '<tr><th>No. PO</th><th>Tanggal</th><th>Proyek</th><th class="num">Total</th><th>Barang</th><th>Pembayaran</th></tr>' : '<tr><th>No. bill</th><th>Tanggal</th><th>Jatuh tempo</th><th class="num">Total</th><th class="num">Sisa</th><th>Status</th></tr>';
    $('#ccnew').textContent = po ? '+ PO baru' : '+ Bill vendor'; $('#ccnew').hidden = !isBuy(); };
  const load = async () => {
    if (!cur) return; const [d1, d2] = dateRange(), st = $('#ccs').value, nm = cur.name.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    if ($('#ccw').value === 'po') {
      let q = sb.from('v_po_all').select('*').or(`vendor_id.eq.${cur.id},and(archive.eq.true,vendor.eq."${nm}")`);
      if (st === 'act') q = q.in('status', ['open', 'partial']); else if (st) q = q.eq('status', st);
      if (d1) q = q.gte('po_date', d1); if (d2) q = q.lte('po_date', d2);
      const { data, error } = await q.order('po_date', { ascending: false }).order('po_no', { ascending: false }).limit(500); if (error) return toast(errMsg(error), 1);
      rows = data;
      $('#ccitb').innerHTML = rows.map(r => `<tr class="click" data-h="${r.archive ? '#qb-' + esc(r.key.slice(1)) : '#po-' + r.id}"><td><b>${esc(r.po_no || '(tanpa no.)')}</b>${r.archive ? ' <span class="pill p-void">arsip QB</span>' : ''}</td><td>${fdate(r.po_date)}</td><td>${esc(r.project_name || '')}</td><td class="num">${rp(r.total)}</td><td><span class="pill p-${r.status === 'closed' ? 'paid' : 'open'}">${PST[r.status] || r.status}</span></td><td class="pay" data-key="${esc(r.key)}"><span class="muted">…</span></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Tidak ada PO</td></tr>';
      fillPoPay($('#ccitb'));
      $('#ccicnt').textContent = `${rows.length} PO · total Rp ${rp(rows.reduce((a, r) => a + Number(r.total || 0), 0))}` + (rows.length >= 500 ? ' (500 terbaru)' : '');
    } else {
      let q1 = sb.from('v_bill_list').select('*').eq('vendor_id', cur.id), q2 = sb.from('qb_doc').select('txn_id,doc_no,doc_date,due_date,total,status').eq('kind', 'bill').eq('contact_name', cur.name);
      if (st === 'open') { q1 = q1.eq('status', 'open'); q2 = q2.eq('status', 'open'); } else if (st === 'paid') { q1 = q1.eq('status', 'paid'); q2 = q2.eq('status', 'paid'); }
      if (d1) { q1 = q1.gte('bill_date', d1); q2 = q2.gte('doc_date', d1); } if (d2) { q1 = q1.lte('bill_date', d2); q2 = q2.lte('doc_date', d2); }
      const [r1, r2, r3] = await Promise.all([q1.order('bill_date', { ascending: false }).limit(500), q2.order('doc_date', { ascending: false }).limit(500), sb.from('purchase_bill').select('qb_txn_id').eq('vendor_id', cur.id).not('qb_txn_id', 'is', null)]);
      if (r1.error || r2.error) return toast(errMsg(r1.error || r2.error), 1);
      const moved = new Set((r3.data || []).map(x => String(x.qb_txn_id)));
      rows = [...(r1.data || []).map(b => ({ h: '#bill-' + b.id, no: b.bill_no, d: b.bill_date, due: b.due_date, total: b.total, bal: b.balance, status: b.status, qb: b.from_qb })),
              ...(r2.data || []).filter(b => !moved.has(b.txn_id)).map(b => ({ h: '#qb-' + encodeURIComponent(b.txn_id), no: b.doc_no, d: b.doc_date, due: b.due_date, total: b.total, bal: b.status === 'paid' ? 0 : null, status: b.status, arch: true }))]
        .sort((a, b) => String(b.d).localeCompare(String(a.d)));
      $('#ccitb').innerHTML = rows.map(r => { const late = r.status === 'open' && r.due && r.due < today();
        return `<tr class="click" data-h="${r.h}"><td><b>${esc(r.no || '(tanpa no.)')}</b>${r.arch ? ' <span class="pill p-void">arsip QB</span>' : r.qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.d)}</td><td>${fdate(r.due)}${late ? ' <span class="pill p-late">lewat</span>' : ''}</td><td class="num">${rp(r.total)}</td><td class="num">${r.bal == null ? '-' : rp(r.bal)}</td><td><span class="pill p-${r.status === 'paid' ? 'paid' : r.status === 'void' ? 'void' : 'open'}">${BST[r.status] || r.status}</span></td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">Tidak ada bill</td></tr>';
      $('#ccicnt').textContent = `${rows.length} bill · total Rp ${rp(rows.filter(r => r.status !== 'void').reduce((a, r) => a + Number(r.total || 0), 0))} · sisa Rp ${rp(rows.reduce((a, r) => a + Number(r.bal || 0), 0))}`;
    }
  };
  const pick = async id => {
    cur = all.find(c => c.id === id); if (!cur) return; localStorage.setItem('vcSel', id); drawList();
    const { data: c } = await sb.from('contact').select('id,name,company,address,npwp,phone,email,terms_days').eq('id', id).single();
    const row = (k, v) => v ? `<div style="display:flex;gap:10px;padding:2px 0"><span class="muted" style="min-width:110px">${k}</span><span style="white-space:pre-line">${esc(v)}</span></div>` : '';
    $('#ccinfo').innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h2 style="margin:0">${esc(c.name)}</h2>
        <div style="display:flex;gap:6px"><a class="btn" href="#bill-v${id}">Daftar bill</a>${isPay() ? `<a class="btn" href="#bayar-vendor-v${id}">Bayar vendor</a>` : ''}</div></div>
      <div class="grid2" style="margin-top:8px"><div>${row('Perusahaan', c.company && c.company !== c.name ? c.company : '')}${row('Telepon', c.phone)}${row('Email', c.email)}${row('Termin', c.terms_days != null ? c.terms_days + ' hari' : '')}${row('NPWP', fmtTaxId(c.npwp))}</div>
        <div>${row('Alamat', c.address && c.address !== c.name ? c.address : '')}
        <div style="display:flex;gap:10px;padding:2px 0"><span class="muted" style="min-width:110px">Saldo hutang</span><b>Rp ${rp(cur.bal)}</b></div></div></div>`;
    load();
  };
  setMode();
  $('#cctb').addEventListener('click', e => { const tr = e.target.closest('[data-c]'); if (tr) pick(+tr.dataset.c); });
  $('#ccw').addEventListener('change', () => { setMode(); load(); });
  ['ccs', 'ccd', 'ccd1', 'ccd2'].forEach(i => $('#' + i).addEventListener('change', load));
  $('#ccitb').addEventListener('click', e => { const tr = e.target.closest('[data-h]'); if (tr) location.hash = tr.dataset.h; });
  $('#ccnew').onclick = () => { window.__preVend = cur?.id; location.hash = $('#ccw').value === 'po' ? '#po-baru' : '#bill-baru'; };
  const first = selId || +localStorage.getItem('vcSel') || 0;
  if (first && all.some(c => c.id === first)) { pick(first); setTimeout(() => app.querySelector('#cctb tr.sel')?.scrollIntoView({ block: 'center' }), 50); }
}
async function viewPOs() {
  if (!window.__preSearch && localStorage.getItem('poTab') === 'vend') return viewVendCenter();
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Purchase order</h1>${isBuy() ? '<a class="btn pri" href="#po-baru">+ PO baru</a>' : ''}</div>${poTabs('trx')}
  <div class="bar"><input id="q" placeholder="No. PO / vendor / proyek / barang (mis. ik60n 16a)" style="flex:1"><select id="st"><option value="act">Belum selesai</option><option value="">Semua (+ arsip QB)</option><option value="closed">Selesai</option></select><label>Dari<input id="d1" type="date"></label><label>Sampai<input id="d2" type="date"></label></div>
  <div class="scroll card" style="padding:0"><table><thead id="th"><tr><th data-k="po_no">No. PO</th><th data-k="po_date">Tanggal</th><th data-k="vendor">Vendor</th><th class="num" data-k="total">Total</th><th>Barang</th><th>Pembayaran</th></tr></thead><tbody id="tb"></tbody></table></div><p class="muted" id="cnt"></p>`;
  const so = { k: 'po_date', dir: -1 };
  const load = async () => {
    let q = sb.from('v_po_all').select('*').order(so.k, { ascending: so.dir > 0, nullsFirst: false });
    if (so.k !== 'po_date') q = q.order('po_date', { ascending: false });
    q = q.order('po_no', { ascending: false }).limit(200);
    if ($('#d1').value) q = q.gte('po_date', $('#d1').value);
    if ($('#d2').value) q = q.lte('po_date', $('#d2').value);
    const st = $('#st').value; if (st === 'act') q = q.in('status', ['open', 'partial']); else if (st) q = q.eq('status', st);
    for (const w of $('#q').value.replace(/[,()%*]/g, ' ').trim().split(/\s+/).filter(Boolean))
      q = q.or(['po_no', 'vendor', 'project_name', 'lines_text'].map(c => `${c}.ilike.%${w}%`).join(','));
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => `<tr class="click" data-i="${r.archive ? 'q' + esc(r.key.slice(1)) : r.id}"><td>${esc(r.po_no || '(tanpa no.)')}${r.archive ? ' <span class="pill p-void">arsip QB</span>' : r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.po_date)}</td><td>${esc(r.vendor)}${r.project_name ? `<br><small class="muted">${esc(r.project_name)}</small>` : ''}</td><td class="num">${rp(r.total)}</td><td><span class="pill p-${r.status === 'closed' ? 'paid' : 'open'}">${PST[r.status] || r.status}</span></td><td class="pay" data-key="${esc(r.key)}"><span class="muted">…</span></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Tidak ada PO</td></tr>';
    fillPoPay($('#tb'));
    $('#cnt').textContent = data.length >= 200 ? '200 baris pertama sesuai urutan — persempit tanggal/pencarian' : `${data.length} PO · total Rp ${rp(data.reduce((x, r) => x + Number(r.total || 0), 0))}`;
  };
  serverSort($('#th'), so, load); ['d1', 'd2'].forEach(i => $('#' + i).addEventListener('change', load));
  if (window.__preSearch) { $('#q').value = window.__preSearch; $('#st').value = ''; window.__preSearch = null; }
  let h; $('#q').addEventListener('input', () => { if ($('#q').value.trim() && ['open', 'act'].includes($('#st').value)) $('#st').value = ''; clearTimeout(h); h = setTimeout(load, 300); }); $('#st').addEventListener('change', load);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = tr.dataset.i[0] === 'q' ? '#qb-' + tr.dataset.i.slice(1) : '#po-' + tr.dataset.i; });
  bindPoTabs();
  load();
}
async function viewBills(vendorId) {
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Bill vendor</h1>${isBuy() ? '<a class="btn pri" href="#bill-baru">+ Bill vendor</a>' : ''}${isPay() ? `<a class="btn" href="#bayar-vendor${vendorId ? '-v' + vendorId : ''}">Bayar vendor</a>` : ''}</div>
  <div class="bar"><input id="q" placeholder="No. bill / vendor" style="flex:1"><select id="st"><option value="open">Belum lunas</option><option value="">Semua</option><option value="paid">Lunas</option></select></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>No. bill</th><th>Tanggal</th><th>Jatuh tempo</th><th>Vendor</th><th class="num">Total</th><th class="num">Sisa</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div><p class="muted" id="cnt"></p>`;
  const load = async () => {
    let q = sb.from('v_bill_list').select('*').order('bill_date', { ascending: false }).order('id', { ascending: false }).limit(300);
    if (vendorId) q = q.eq('vendor_id', vendorId);
    const st = $('#st').value; if (st) q = q.eq('status', st);
    const t = $('#q').value.trim(); if (t) q = q.or(`bill_no.ilike.%${t.replace(/[,()]/g, ' ')}%,vendor.ilike.%${t.replace(/[,()]/g, ' ')}%`);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => `<tr class="click" data-i="${r.id}"><td>${esc(r.bill_no || '(tanpa no.)')}${r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.bill_date)}</td><td>${fdate(r.due_date)}${r.status === 'open' && r.days_overdue > 0 ? ` <small style="color:var(--bad)">+${r.days_overdue}h</small>` : ''}</td><td>${esc(r.vendor)}</td><td class="num">${rp(r.total)}</td><td class="num">${rp(r.balance)}</td><td><span class="pill p-${r.status}">${BST[r.status] || r.status}</span></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada bill</td></tr>';
    $('#cnt').textContent = `${data.length} bill` + (data.length >= 300 ? ' (300 terbaru)' : '');
  };
  let h; $('#q').addEventListener('input', () => { if ($('#q').value.trim() && ['open', 'act'].includes($('#st').value)) $('#st').value = ''; clearTimeout(h); h = setTimeout(load, 300); }); $('#st').addEventListener('change', load);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = '#bill-' + tr.dataset.i; });
  load();
}

// ---------- form baris barang (PO & bill) ----------
function purchaseLines(tb, calc) {
  return (pre = {}) => {
    const tr = document.createElement('tr'); if (pre.po_line_id) tr.dataset.pol = pre.po_line_id;
    tr.innerHTML = `<td><div class="ac"><input class="it" placeholder="SKU / nama"></div><small class="muted st"></small></td><td><input class="ds"></td><td><div style="display:flex;gap:4px;align-items:center"><input class="q num" inputmode="decimal" value="1"><select class="um" style="width:84px;min-width:84px" title="Satuan">${uomOpts('PCS')}</select></div></td><td><input class="p num" inputmode="numeric" value="0"></td><td class="num"><input class="am num" inputmode="numeric" value="0" style="width:140px" title="Bisa diisi langsung — harga satuan dihitung otomatis (jumlah ÷ qty)"></td><td><button type="button" class="danger rm" aria-label="hapus baris">✕</button></td>`;
    tb.appendChild(tr);
    const it = $('.it', tr);
    autocomplete(it, items, x => ({ main: x.sku, sub: `${x.description || ''} · stok ${rp(x.qty_on_hand)} · HPP ${rp(x.avg_cost)}`, text: x.sku + ' ' + (x.description || '') }), x => {
      $('.ds', tr).value = x.description || x.sku; if (x.avg_cost > 0 && !num($('.p', tr).value)) $('.p', tr).value = rp(r2(x.avg_cost));
      $('.st', tr).textContent = `Stok sekarang: ${rp(x.qty_on_hand)}`; setUom($('.um', tr), x.uom); calc(); });
    if (pre.item_id) { it.dataset.id = pre.item_id; it.value = pre.sku || ''; }
    if (pre.uom || pre.item?.uom) setUom($('.um', tr), pre.uom || pre.item?.uom);
    if (pre.description) $('.ds', tr).value = pre.description;
    if (pre.qty != null) $('.q', tr).value = String(pre.qty).replace('.', ',');
    if (pre.price != null) $('.p', tr).value = rp(pre.price);
    if (pre.note) $('.st', tr).textContent = pre.note;
    $('.rm', tr).onclick = () => { tr.remove(); calc(); };
    bindAm(tr); tr.addEventListener('input', calc);
  };
}
const readLines = tb => [...tb.rows].map(r => ({ item_id: $('.it', r).dataset.id ? +$('.it', r).dataset.id : null, description: $('.ds', r).value.trim(), qty: num($('.q', r).value.replace('.', ',')), price: num($('.p', r).value), uom: $('.um', r)?.value || null, po_line_id: r.dataset.pol ? +r.dataset.pol : null })).filter(l => l.item_id || l.description);
// total PO: baris tidak dibulatkan (2 desimal); subtotal, PPN & total dibulatkan ke rupiah seperti invoice
const poTotRows = (sub, ppn) => { const T = invTotals(sub, sub, 0, ppn);
  return `<div><span>Subtotal</span><span class="num">${rp(T.hj)}</span></div>${ppn ? `<div class="no-print"><span>DPP Nilai Lain 11/12</span><span class="num">${rp(T.dpp)}</span></div>` : ''}<div><span>PPN 11%</span><span class="num">${rp(T.ppn)}</span></div><div class="g"><span>Total</span><span class="num">Rp ${rp(T.total)}</span></div>`; };
// kolom Jumlah bisa diisi langsung: harga satuan = jumlah ÷ (qty × (1 − disk%)); harga disimpan 2 desimal
const setAm = (r, a) => { const e = $('.am', r); if (!e) return; if (e.tagName !== 'INPUT') e.textContent = rp(a); else if (document.activeElement !== e) e.value = rp(a); };
const bindAm = tr => { const e = $('.am', tr); if (!e || e.tagName !== 'INPUT') return;
  e.addEventListener('input', () => { const q = num($('.q', tr).value.replace('.', ',')), dc = $('.dc', tr) ? Math.min(100, Math.max(0, num($('.dc', tr).value.replace('.', ',')))) : 0, f = q * (1 - dc / 100);
    if (f > 0) $('.p', tr).value = rp(r2(num(e.value) / f)); });
  e.addEventListener('focus', () => e.select());
  e.addEventListener('blur', () => { const q = num($('.q', tr).value.replace('.', ',')), dc = $('.dc', tr) ? num($('.dc', tr).value.replace('.', ',')) : 0, want = num(e.value), got = r2(q * num($('.p', tr).value) * (1 - dc / 100));
    e.value = rp(got); e.title = Math.abs(got - want) >= 0.005 ? `Diisi ${rp(want)} → harga satuan ${$('.p', tr).value} (2 desimal), jumlah jadi ${rp(got)}` : 'Bisa diisi langsung — harga satuan dihitung otomatis (jumlah ÷ qty)'; }); };
const sumLines = tb => [...tb.rows].reduce((s, r) => { const a = r2(num($('.q', r).value.replace('.', ',')) * num($('.p', r).value)); setAm(r, a); return s + a; }, 0);

// ---------- PO baru ----------
async function viewNewPO(editId) {
  if (!isBuy()) return deny('membuat PO');
  app.innerHTML = `<h1 id="ttl">Purchase order baru</h1><form id="f" class="card" autocomplete="off"><div class="grid2">
  <label>No. PO<input id="pono" placeholder="kosongkan = otomatis PO/RKU/…"><small class="muted" id="lastpo"></small></label>
  <label>Vendor<div class="ac"><input id="ven" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
  <label>Tanggal PO<input id="d" type="date" value="${today()}" required></label>
  <label>Perkiraan barang datang<input id="ed" type="date"></label><label>Nama proyek<input id="proj" list="projlist" placeholder="opsional"><datalist id="projlist"></datalist></label>
  <label style="grid-column:1/-1">Catatan<input id="memo"></label></div>
  <p style="margin:8px 0"><button type="button" id="newv">+ Vendor baru</button></p>
  <h2>Barang</h2><div class="scroll"><table class="lines"><thead><tr><th style="min-width:260px">Item</th><th style="min-width:200px">Deskripsi</th><th class="num">Qty</th><th class="num">Harga beli (Rp)</th><th class="num">Jumlah</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
  <p><button type="button" id="add">+ Baris</button> <button type="button" id="newit">+ Item baru</button></p>
  <div class="grid2"><label><span><input type="checkbox" id="ppn" checked style="min-height:auto"> Harga belum termasuk PPN 11%</span></label><div class="tot" id="tot"></div></div>
  <p class="right"><button class="pri" id="save">Simpan PO</button></p></form><div id="dlg"></div>`;
  const tb = $('#ln');
  const calc = () => { $('#tot').innerHTML = poTotRows(sumLines(tb), $('#ppn').checked); };
  const add = purchaseLines(tb, calc);
  if (editId) {
    const [{ data: po, error }, { data: pl }] = await Promise.all([sb.from('v_po_list').select('*').eq('id', editId).single(),
      sb.from('purchase_order_line').select('id,item_id,description,qty,qty_received,price,uom,item:item_id(sku,uom)').eq('po_id', editId).order('id')]);
    if (error) return toast(errMsg(error), 1);
    if (!['open', 'partial', 'closed'].includes(po.status) || po.from_qb) { app.innerHTML = '<p class="pad">PO ini tidak bisa diedit dari sini (PO pindahan QuickBooks diedit lewat dokumen arsipnya).</p>'; return; }
    $('#ttl').textContent = 'Edit PO ' + po.po_no; $('#pono').value = po.po_no; $('#ven').value = po.vendor; $('#ven').dataset.id = po.vendor_id;
    $('#d').value = po.po_date; $('#ed').value = po.expected_date || ''; $('#proj').value = po.project_name || ''; $('#memo').value = po.memo || ''; $('#ppn').checked = po.with_ppn;
    (pl || []).forEach(l => add({ po_line_id: l.id, item_id: l.item_id, sku: l.item?.sku, description: l.description, qty: l.qty, price: l.price,
      note: Number(l.qty_received) > 0 ? `Sudah diterima ${fnum(l.qty_received)} — qty tidak boleh lebih kecil, baris tidak bisa dihapus` : '' }));
    if (po.status === 'closed') $('#ttl').insertAdjacentHTML('afterend', '<p class="muted" style="margin-top:-4px">PO ini sudah <b>selesai/ditutup</b>. Mengedit PO tidak mengubah bill atau stok yang sudah dicatat; baris yang sudah diterima tidak bisa dihapus dan qty-nya tidak boleh di bawah qty diterima. Status tetap selesai.</p>');
    if (po.status === 'partial') $('#ttl').insertAdjacentHTML('afterend', '<p class="muted" style="margin-top:-4px">Sebagian barang sudah diterima. Baris yang sudah diterima tidak bisa dihapus dan qty-nya tidak boleh di bawah qty diterima.</p>');
    $('#save').textContent = 'Simpan perubahan';
  } else add();
  calc();
  $('#add').onclick = () => add(); $('#ppn').addEventListener('input', calc); fillProjects();
  $('#newit').onclick = () => itemDialog(it => { fillNewItem(tb, ':scope > tr', add, it, Number(it.purchase_cost) || 0); calc(); });
  sb.from('v_po_all').select('po_no').order('po_date', { ascending: false }).order('po_no', { ascending: false }).limit(3)
    .then(({ data }) => { if (data?.length) $('#lastpo').textContent = 'Terakhir: ' + data.map(r => r.po_no).join(', '); });
  autocomplete($('#ven'), vendors, x => ({ main: x.name, sub: x.address || '', text: x.name }), () => {});
  if (window.__preVend) { const pv = (await vendors()).find(x => x.id === window.__preVend); window.__preVend = null; if (pv && !$('#ven').dataset.id) { $('#ven').value = pv.name; $('#ven').dataset.id = pv.id; } }
  $('#newv').onclick = () => vendorDialog(v => { $('#ven').value = v.name; $('#ven').dataset.id = v.id; });
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const vid = +$('#ven').dataset.id; if (!vid) return toast('Pilih vendor dari daftar', 1);
    const lines = readLines(tb).map(({ po_line_id, ...l }) => (editId && po_line_id ? { id: po_line_id, ...l } : l));
    if (!lines.length) return toast('Isi minimal satu baris', 1);
    if (lines.some(l => !(l.qty > 0))) return toast('Qty harus lebih dari 0', 1);
    $('#save').disabled = true;
    const { data, error } = await sb.rpc(editId ? 'update_po' : 'create_po', { ...(editId ? { p_po_id: editId } : {}), p_vendor_id: vid, p_po_date: $('#d').value, p_lines: lines, p_with_ppn: $('#ppn').checked, p_expected_date: $('#ed').value || null, p_memo: $('#memo').value.trim() || null, p_project: $('#proj').value.trim() || null, p_po_no: $('#pono').value.trim() || null });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    cache.proj = null; toast(editId ? 'Perubahan PO tersimpan' : 'PO tersimpan'); location.hash = '#po-' + data;
  });
}

// ---------- detail PO (+ cetak) ----------
// Bill & pembayaran terkait PO (tertaut, atau cocok otomatis: vendor + barang sama) + riwayat bank QB
async function loadPoRelated(args) {
  const el = $('#porel'); if (!el) return; el.innerHTML = '<p class="muted">Memuat bill & pembayaran…</p>';
  const { data: r, error } = await sb.rpc('po_related', { p_po_id: null, p_txn: null, ...args });
  if (error) { el.innerHTML = `<p class="muted">Bill & pembayaran tidak bisa dimuat: ${esc(errMsg(error))}</p>`; return; }
  const B = r.bills || [], P = r.pays || [], Q = r.qb_pays || [];
  const tot = B.reduce((t, b) => t + Number(b.total || 0), 0), paid = B.reduce((t, b) => t + Number(b.paid || 0), 0), bal = B.reduce((t, b) => t + Number(b.balance || 0), 0);
  el.innerHTML = `<h2>Bill & pembayaran</h2>${B.length ? `<table><thead><tr><th>No. bill</th><th>Tanggal</th><th class="num">Total</th><th class="num">Dibayar</th><th class="num">Sisa</th><th>Status</th><th>Keterangan</th></tr></thead><tbody>
    ${B.map(b => `<tr class="click" data-h="${b.src === 'app' ? '#bill-' + b.id : '#qb-' + encodeURIComponent(b.txn)}"><td>${esc(b.no || '')}</td><td>${fdate(b.date)}</td><td class="num">${rp(b.total)}</td>
      <td class="num">${b.paid == null ? '-' : rp(b.paid)}</td><td class="num">${b.balance == null ? '-' : rp(b.balance)}</td><td>${BST[b.status] || esc(b.status || '')}</td><td class="muted" style="font-size:12px">${esc(b.how)}</td></tr>`).join('')}
    </tbody>${B.length > 1 ? `<tfoot><tr><th colspan="2">Total</th><th class="num">${rp(tot)}</th><th class="num">${rp(paid)}</th><th class="num">${rp(bal)}</th><th colspan="2"></th></tr></tfoot>` : ''}</table>`
    : '<p class="muted">Belum ada bill yang tertaut atau cocok dengan PO ini.</p>'}
  ${P.length ? `<h3 style="margin-top:14px">Pembayaran (RKU Online)</h3><table><thead><tr><th>Tanggal</th><th>Bank</th><th>Ref</th><th>Untuk bill</th><th class="num">Jumlah</th></tr></thead><tbody>
    ${P.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.bank || '')}</td><td>${esc(x.ref || '')}</td><td>${esc(x.bill || '')}</td><td class="num">${rp(x.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
  ${Q.length ? `<h3 style="margin-top:14px">Pembayaran ke ${esc(r.vendor || 'vendor')} dari mutasi bank QuickBooks</h3><table><thead><tr><th>Tanggal</th><th>Bank</th><th>Jenis</th><th>Memo</th><th class="num">Jumlah</th></tr></thead><tbody>
    ${Q.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.bank || '')}</td><td>${esc(x.type || '')}</td><td>${esc(x.memo || '')}</td><td class="num">${rp(x.amount)}</td></tr>`).join('')}</tbody></table>
    <p class="muted" style="font-size:12px">Riwayat bank QB tidak mencatat bill mana yang dibayar: ini semua pembayaran ke vendor tersebut di sekitar tanggal PO/bill.</p>` : ''}`;
  el.querySelectorAll('tr[data-h]').forEach(tr => tr.onclick = () => location.hash = tr.dataset.h);
}
async function viewPO(id) {
  const [{ data: po, error }, { data: lines }, { data: bills }] = await Promise.all([
    sb.from('v_po_list').select('*').eq('id', id).single(),
    sb.from('purchase_order_line').select('id,description,qty,qty_received,price,uom,item:item_id(sku,uom)').eq('po_id', id).order('id'),
    sb.from('v_bill_list').select('id,bill_no,bill_date,total,status').eq('po_id', id)]);
  if (error) return toast(errMsg(error), 1);
  const { data: v } = await sb.from('contact').select('name,address,npwp,phone').eq('id', po.vendor_id).single();
  const sub = (lines || []).reduce((s, l) => s + r2(l.qty * l.price), 0), ppn = po.with_ppn ? r2(sub * 0.11) : 0;
  const act = ['open', 'partial'].includes(po.status);
  app.innerHTML = `<div class="bar no-print"><button onclick="history.back()">← Kembali</button>
  ${act && isBuy() ? `<a class="btn pri" href="#bill-baru-po${id}">Barang datang / catat bill</a>` : ''}<button onclick="window.print()">Cetak</button>
  ${['open', 'partial', 'closed'].includes(po.status) && isBuy() && !po.from_qb ? `<a class="btn" href="#po-edit-${id}">Edit PO</a>` : ''}
  ${act && isBuy() ? '<button id="close">Tutup PO</button>' : ''}
  ${po.status === 'open' && isBuy() && !(bills || []).length ? '<button class="danger" id="povoid">Batalkan PO</button>' : ''}
  ${['open', 'void'].includes(po.status) && isBuy() && !po.from_qb && !(bills || []).length ? '<button class="danger" id="podel">Hapus PO</button>' : ''}</div>
  <div class="card"><div class="print-only"><b style="font-size:18px">${esc(C.company)}</b></div>
  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px">
    <div><h1 style="margin:0">PURCHASE ORDER</h1><div style="font-size:18px;font-weight:600">${esc(po.po_no)}</div><span class="pill p-${po.status === 'closed' ? 'paid' : 'open'}">${PST[po.status] || po.status}</span>${po.from_qb ? ' <span class="pill p-void">dari QuickBooks</span>' : ''}</div>
    <div><div class="muted">Kepada</div><b>${esc(v?.name)}</b><div style="white-space:pre-line">${esc(v?.address || '')}</div>${v?.phone ? `<div>${esc(v.phone)}</div>` : ''}</div>
    <div><div>Tanggal: <b>${fdate(po.po_date)}</b></div>${po.expected_date ? `<div>Dikirim: <b>${fdate(po.expected_date)}</b></div>` : ''}${po.project_name ? `<div>Proyek: <b>${esc(po.project_name)}</b></div>` : ''}</div></div>
  <div class="scroll" style="margin-top:16px"><table><thead><tr><th>#</th><th>Item</th><th>Deskripsi</th><th class="num">Qty</th><th class="num no-print">Diterima</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>
  ${(lines || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.item?.sku || '')}</td><td>${esc(l.description)}</td><td class="num">${Number(l.qty).toLocaleString('id-ID')} ${esc(uomOf(l))}</td><td class="num no-print">${Number(l.qty_received).toLocaleString('id-ID')}</td><td class="num">${rp(l.price)}</td><td class="num">${rp(l.qty * l.price)}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="tot" style="margin-top:12px">${poTotRows(sub, po.with_ppn)}</div>
  ${po.memo ? `<p class="muted">Catatan: ${esc(po.memo)}</p>` : ''}
  </div><div id="porel" class="no-print"></div>`;
  loadPoRelated({ p_po_id: id });
  $('#close')?.addEventListener('click', async () => { if (!confirm('Tutup PO ini? Sisa barang yang belum datang tidak ditunggu lagi.')) return;
    const { error } = await sb.rpc('close_po', { p_po_id: id }); if (error) return toast(errMsg(error), 1); toast('PO ditutup'); viewPO(id); });
  $('#povoid')?.addEventListener('click', () => actionBox(`<div style="flex-basis:100%"><b>Batalkan PO ${esc(po.po_no)}</b> — PO tetap ada dengan status <b>Batal</b>. Hanya bisa kalau belum ada barang diterima / bill.</div>
      <label style="flex:1">Alasan pembatalan<input name="r" required></label><button class="danger">Batalkan PO ini</button>`, async box => {
      const { error } = await sb.rpc('void_po', { p_po_id: id, p_reason: box.querySelector('[name=r]').value.trim() });
      if (error) return toast(errMsg(error), 1); toast('PO dibatalkan'); viewPO(id); }));
  $('#podel')?.addEventListener('click', () => actionBox(`<div style="flex-basis:100%"><b>Hapus PO ${esc(po.po_no)}</b> — PO <b>hilang dari daftar</b>. Nomor tidak dipakai ulang; isinya disimpan di log penghapusan.</div>
      <label style="flex:1">Alasan penghapusan<input name="r" required></label><button class="danger">Hapus PO ini</button>`, async box => {
      if (!confirm(`Hapus PO ${po.po_no}? Tidak bisa dikembalikan dari aplikasi.`)) return;
      const { error } = await sb.rpc('delete_po', { p_po_id: id, p_reason: box.querySelector('[name=r]').value.trim() });
      if (error) return toast(errMsg(error), 1); toast('PO dihapus'); location.hash = '#po'; }));
}

// ---------- bill vendor baru (barang masuk stok) ----------
async function viewNewBill(poId, editId) {
  if (!isBuy()) return deny('mencatat bill vendor');
  const ac = await postAccounts();
  app.innerHTML = `<h1>Bill vendor (barang datang / tagihan)</h1><form id="f" class="card" autocomplete="off">
  <p class="muted" style="margin-top:0">Barang di sini langsung <b>menambah stok</b> dan memperbarui HPP rata-rata. Hutang ke vendor tercatat sampai dibayar.</p><div class="grid2">
  <label>Vendor<div class="ac"><input id="ven" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
  <label>No. faktur / invoice vendor<input id="bno" required></label>
  <label>Tanggal bill<input id="d" type="date" value="${today()}" required></label>
  <label>Jatuh tempo (hari)<input id="terms" type="number" min="0" value="30"></label>
  <label style="grid-column:1/-1">Catatan<input id="memo"></label></div>
  <p style="margin:8px 0"><button type="button" id="newv">+ Vendor baru</button> <span id="poinfo" class="muted"></span></p>
  <h2>Barang</h2><div class="scroll"><table class="lines"><thead><tr><th style="min-width:260px">Item</th><th style="min-width:200px">Deskripsi</th><th class="num">Qty datang</th><th class="num">Harga beli (Rp)</th><th class="num">Jumlah</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
  <p><button type="button" id="add">+ Baris barang</button> <button type="button" id="newit">+ Item baru</button></p>
  <h2>Biaya lain (ongkir, jasa, dll.)</h2><div class="scroll"><table class="lines"><thead><tr><th style="min-width:240px">Akun biaya</th><th style="min-width:200px">Keterangan</th><th class="num">Jumlah (Rp)</th><th></th></tr></thead><tbody id="ex"></tbody></table></div>
  <p><button type="button" id="addx">+ Baris biaya</button></p>
  <div class="grid2"><label><span><input type="checkbox" id="ppn" checked style="min-height:auto"> Ada PPN masukan 11% (faktur pajak)</span></label><div class="tot" id="tot"></div></div>
  <p class="right"><button class="pri" id="save">Simpan bill</button></p></form><div id="dlg"></div>`;
  const tb = $('#ln'), ex = $('#ex');
  const calc = () => { const s = sumLines(tb) + [...ex.rows].reduce((t, r) => t + num($('.xa', r).value), 0), p = $('#ppn').checked ? r2(s * 0.11) : 0;
    $('#tot').innerHTML = `<div><span>Subtotal</span><span class="num">${rp(s)}</span></div><div><span>PPN masukan 11%</span><span class="num">${rp(p)}</span></div><div class="g"><span>Total hutang</span><span class="num">Rp ${rp(s + p)}</span></div>`; };
  const add = purchaseLines(tb, calc);
  const addX = (pre) => { const tr = document.createElement('tr');
    tr.innerHTML = `<td><select class="xacc">${accSelect(ac, ['Expense', 'OtherExpense', 'CostOfGoodsSold', 'FixedAsset', 'OtherCurrentAsset'])}</select></td><td><input class="xd"></td><td><input class="xa num" inputmode="numeric" value="0"></td><td><button type="button" class="danger rm">✕</button></td>`;
    ex.appendChild(tr); if (pre) { if (pre.account_id) $('.xacc', tr).value = String(pre.account_id); $('.xd', tr).value = pre.description || ''; $('.xa', tr).value = rp(pre.amount || 0); } $('.rm', tr).onclick = () => { tr.remove(); calc(); }; tr.addEventListener('input', calc); };
  $('#add').onclick = () => add(); $('#addx').onclick = () => addX(); $('#ppn').addEventListener('input', calc);
  $('#newit').onclick = () => itemDialog(it => { fillNewItem(tb, ':scope > tr', add, it, Number(it.purchase_cost) || 0); calc(); });
  const ven = $('#ven');
  autocomplete(ven, vendors, x => ({ main: x.name, sub: x.address || '', text: x.name }), x => { if (x.terms_days != null) $('#terms').value = x.terms_days; });
  if (window.__preVend) { const pv = (await vendors()).find(x => x.id === window.__preVend); window.__preVend = null; if (pv && !ven.dataset.id) { ven.value = pv.name; ven.dataset.id = pv.id; if (pv.terms_days != null) $('#terms').value = pv.terms_days; } }
  $('#newv').onclick = () => vendorDialog(v => { ven.value = v.name; ven.dataset.id = v.id; });
  if (poId) {
    const [{ data: po }, { data: pl }] = await Promise.all([sb.from('v_po_list').select('*').eq('id', poId).single(),
      sb.from('purchase_order_line').select('id,item_id,description,qty,qty_received,price,uom,item:item_id(sku,uom)').eq('po_id', poId).order('id')]);
    if (po) { ven.value = po.vendor; ven.dataset.id = po.vendor_id; ven.disabled = true; $('#newv').hidden = true; $('#ppn').checked = po.with_ppn; $('#poinfo').innerHTML = `Dari <b>${esc(po.po_no)}</b> — ubah qty sesuai barang yang benar-benar datang.`;
      (pl || []).filter(l => l.qty - l.qty_received > 0).forEach(l => add({ po_line_id: l.id, item_id: l.item_id, sku: l.item?.sku, description: l.description, qty: l.qty - l.qty_received, price: l.price, note: `Pesan ${rp(l.qty)}, sudah datang ${rp(l.qty_received)}` })); }
  }
  let ed = null;
  if (editId) {
    const [{ data: b, error: be }, { data: bl }] = await Promise.all([sb.from('purchase_bill').select('*, po:po_id(po_no)').eq('id', editId).single(),
      sb.from('purchase_bill_line').select('id,item_id,account_id,description,qty,price,amount,po_line_id,item:item_id(sku,uom)').eq('bill_id', editId).order('id')]);
    if (be) return toast(errMsg(be), 1);
    if (b.status === 'void' || b.qb_txn_id) { app.innerHTML = '<p class="pad">Bill ini tidak bisa diedit (dibatalkan / pindahan QuickBooks).</p>'; return; }
    ed = b; const vs = (await vendors()).find(x => x.id === b.vendor_id);
    $('h1').textContent = 'Edit bill ' + (b.bill_no || ''); ven.value = vs?.name || ''; ven.dataset.id = b.vendor_id;
    if (b.po_id || Number(b.paid)) { ven.disabled = true; $('#newv').hidden = true; }
    $('#bno').value = b.bill_no || ''; $('#d').value = b.bill_date; $('#terms').value = Math.max(0, Math.round((new Date(b.due_date) - new Date(b.bill_date)) / 864e5));
    $('#memo').value = b.memo || ''; $('#ppn').checked = Number(b.ppn) > 0;
    $('#poinfo').innerHTML = (b.po_id ? `Dari <b>${esc(b.po?.po_no || '')}</b>. ` : '') + (Number(b.paid) ? `Sudah dibayar Rp ${rp(b.paid)} — total baru tidak boleh lebih kecil.` : '') + ' Stok, HPP dan jurnal dihitung ulang saat disimpan.';
    tb.innerHTML = '';
    (bl || []).forEach(l => l.item_id ? add({ po_line_id: l.po_line_id, item_id: l.item_id, sku: l.item?.sku, uom: l.item?.uom, description: l.description, qty: l.qty, price: l.price }) : addX(l));
    $('#save').textContent = 'Simpan perubahan bill';
  }
  if (!tb.rows.length && !ex.rows.length) add();
  calc();
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const vid = +ven.dataset.id; if (!vid) return toast('Pilih vendor dari daftar', 1);
    const items_ = readLines(tb);
    if (items_.some(l => !l.item_id)) return toast('Baris barang harus memilih item dari daftar (untuk jasa/ongkir pakai "Biaya lain")', 1);
    if (items_.some(l => !(l.qty > 0))) return toast('Qty harus lebih dari 0 (hapus baris yang belum datang)', 1);
    const exs = [...ex.rows].map(r => ({ account_id: +$('.xacc', r).value || null, description: $('.xd', r).value.trim(), amount: num($('.xa', r).value) })).filter(x => x.amount > 0);
    if (exs.some(x => !x.account_id)) return toast('Pilih akun untuk baris biaya', 1);
    const lines = [...items_.map(({ description, ...l }) => ({ ...l, description })), ...exs];
    if (!lines.length) return toast('Isi minimal satu baris', 1);
    $('#save').disabled = true;
    const d = $('#d').value;
    const { data, error } = ed ? await sb.rpc('update_bill', { p_bill_id: ed.id, p_vendor_id: vid, p_bill_date: d, p_due_date: addDays(d, +$('#terms').value || 0), p_bill_no: $('#bno').value.trim(), p_lines: lines, p_with_ppn: $('#ppn').checked, p_memo: $('#memo').value.trim() || null })
      : await sb.rpc('create_bill', { p_vendor_id: vid, p_bill_date: d, p_due_date: addDays(d, +$('#terms').value || 0), p_bill_no: $('#bno').value.trim(), p_lines: lines, p_with_ppn: $('#ppn').checked, p_po_id: poId || null, p_memo: $('#memo').value.trim() || null });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    cache.items = null; toast(ed ? 'Perubahan bill tersimpan' : 'Bill tersimpan, stok bertambah'); location.hash = '#bill-' + data;
  });
}

// ---------- detail bill ----------
async function viewBill(id) {
  const [{ data: b, error }, { data: lines }, { data: pays }] = await Promise.all([
    sb.from('v_bill_list').select('*').eq('id', id).single(),
    sb.from('purchase_bill_line').select('description,qty,price,amount,item:item_id(sku),acc:account_id(full_name)').eq('bill_id', id).order('id'),
    sb.from('payment_apply').select('amount,payment:payment_id(id,pay_date,ref_no,memo,amount,bank:bank_acc_id(full_name))').eq('bill_id', id)]);
  if (error) return toast(errMsg(error), 1);
  app.innerHTML = `<div class="bar"><button onclick="history.back()">← Kembali</button>${b.status === 'open' && isPay() ? `<a class="btn pri" href="#bayar-vendor-v${b.vendor_id}">Bayar bill ini</a>` : ''}
  ${b.status !== 'void' && !b.from_qb && isBuy() ? `<a class="btn" href="#bill-edit-${id}">Edit bill</a>` : ''}
  ${b.status === 'open' && !Number(b.paid) && isBuy() ? '<button class="danger" id="bvoid">Batalkan</button>' : ''}
  ${!Number(b.paid) && isBuy() ? '<button class="danger" id="bdel">Hapus</button>' : ''}</div>
  <div class="card"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px">
  <div><h1 style="margin:0">Bill vendor</h1><div style="font-size:18px;font-weight:600">${esc(b.bill_no || '(tanpa no.)')}</div><span class="pill p-${b.status}">${BST[b.status]}</span>${b.from_qb ? ' <span class="pill p-void">dari QuickBooks</span>' : ''}</div>
  <div><div class="muted">Vendor</div><b>${esc(b.vendor)}</b>${b.po_no ? `<div>PO: <a href="#po-${b.po_id}">${esc(b.po_no)}</a></div>` : ''}</div>
  <div><div>Tanggal: <b>${fdate(b.bill_date)}</b></div><div>Jatuh tempo: <b>${fdate(b.due_date)}</b></div></div></div>
  ${(lines || []).length ? `<div class="scroll" style="margin-top:16px"><table><thead><tr><th>Item / akun</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>
  ${lines.map(l => `<tr><td>${esc(l.item?.sku || l.acc?.full_name || '')}</td><td>${esc(l.description || '')}</td><td class="num">${l.qty != null ? Number(l.qty).toLocaleString('id-ID') : ''}</td><td class="num">${l.price != null ? rp(l.price) : ''}</td><td class="num">${rp(l.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Rincian bill dari QuickBooks tidak dipindahkan; hanya sisa hutangnya.</p>'}
  <div class="tot" style="margin-top:12px">${Number(b.subtotal) ? `<div><span>Subtotal</span><span class="num">${rp(b.subtotal)}</span></div><div><span>PPN masukan</span><span class="num">${rp(b.ppn)}</span></div>` : ''}<div class="g"><span>Total</span><span class="num">Rp ${rp(b.total)}</span></div>
  <div><span>Sudah dibayar</span><span class="num">${rp(b.paid)}</span></div><div><b>Sisa hutang</b><b class="num">Rp ${rp(b.balance)}</b></div></div>
  ${b.memo ? `<p class="muted">Catatan: ${esc(b.memo)}</p>` : ''}
  ${(pays || []).length ? `<h2>Pembayaran</h2><table><thead><tr><th>Tanggal</th><th>Rekening</th><th>Ref / catatan</th><th class="num">Ke bill ini</th><th class="num">Total transfer</th><th></th></tr></thead><tbody>${pays.map(p => `<tr><td>${fdate(p.payment?.pay_date)}</td><td>${esc(p.payment?.bank?.full_name || '')}</td><td>${esc([p.payment?.ref_no, p.payment?.memo].filter(Boolean).join(' · '))}</td><td class="num">${rp(p.amount)}</td><td class="num">${rp(p.payment?.amount)}</td><td>${isPay() ? `<button class="danger vp" data-p="${p.payment?.id}">Batalkan</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
  $('#bvoid')?.addEventListener('click', () => actionBox(`<div style="flex-basis:100%"><b>Batalkan bill ${esc(b.bill_no || '')}</b> — bill tetap ada dengan status <b>Batal</b>; hutang, stok dan penerimaan barang di PO dikembalikan.</div>
      <label style="flex:1">Alasan pembatalan<input name="r" required></label><button class="danger">Batalkan bill ini</button>`, async box => {
      const { error } = await sb.rpc('void_bill', { p_bill_id: id, p_reason: box.querySelector('[name=r]').value.trim() });
      if (error) return toast(errMsg(error), 1); cache.items = null; toast('Bill dibatalkan'); viewBill(id); }));
  $('#bdel')?.addEventListener('click', () => actionBox(`<div style="flex-basis:100%"><b>Hapus bill ${esc(b.bill_no || '')}</b> — bill hilang dari daftar beserta jurnal &amp; stoknya; penerimaan barang di PO dikembalikan. Isinya tetap disimpan di log penghapusan.</div>
      <label style="flex:1">Alasan penghapusan<input name="r" required></label><button class="danger">Hapus bill ini</button>`, async box => {
      if (!confirm(`Hapus bill ${b.bill_no || ''}? Tidak bisa dikembalikan dari aplikasi.`)) return;
      const { error } = await sb.rpc('delete_bill', { p_bill_id: id, p_reason: box.querySelector('[name=r]').value.trim() });
      if (error) return toast(errMsg(error), 1); cache.items = null; toast('Bill dihapus'); location.hash = '#bill'; }));
  app.querySelectorAll('.vp').forEach(btn => btn.onclick = async () => {
    const { data: al } = await sb.from('payment_apply').select('amount,bill:bill_id(bill_no)').eq('payment_id', +btn.dataset.p);
    const r = prompt(`Batalkan seluruh pembayaran ini? Alokasinya dikembalikan:\n${(al || []).map(a => `• ${a.bill?.bill_no || '-'}: Rp ${rp(a.amount)}`).join('\n')}\n\nTulis alasan:`);
    if (!r) return;
    const { error } = await sb.rpc('void_payment', { p_payment_id: +btn.dataset.p, p_reason: r }); if (error) return toast(errMsg(error), 1);
    toast('Pembayaran dibatalkan — silakan input ulang'); viewBill(id); });
}

// ---------- bayar vendor ----------
async function viewPayVendor(vendorId) {
  if (!isPay()) return deny('membayar vendor');
  const bk = await payBanks();
  app.innerHTML = `<h1>Bayar vendor</h1><form id="f" class="card" autocomplete="off"><div class="grid2">
  <label>Vendor<div class="ac"><input id="ven" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
  <label>Dibayar dari rekening<select id="bank" required><option value="">— pilih —</option>${bk.map(b => `<option value="${b.id}">${esc(b.full_name)}</option>`).join('')}</select></label>
  <label>Tanggal bayar<input id="d" type="date" value="${today()}" required></label>
  <label>Jumlah ditransfer (Rp)<input id="amt" inputmode="numeric" placeholder="otomatis = total bill yang dicentang"></label>
  <label>No. referensi / bukti transfer<input id="ref"></label><label>Catatan<input id="memo"></label></div>
  <h2>Pilih bill yang dibayar</h2><p class="muted" style="margin-top:0"><b>Centang bill yang dibayar</b> (bisa dicari per no. bill / no. PO). Jumlah per bill bisa diubah untuk bayar sebagian. Kelebihan dicatat sebagai uang muka ke vendor.</p>
  <div class="bar"><input id="fq" type="search" placeholder="cari no. bill / no. PO" style="flex:1"><button type="button" id="oldest">Isi otomatis dari terlama</button><button type="button" id="clr">Kosongkan</button></div>
  <div class="scroll"><table><thead><tr><th></th><th>No. bill</th><th>No. PO</th><th>Tanggal</th><th>Jatuh tempo</th><th class="num">Sisa</th><th class="num">Dibayar</th></tr></thead><tbody id="ol"><tr><td colspan="7" class="muted">Pilih vendor</td></tr></tbody></table></div>
  <div class="tot" id="tot"></div><p class="right"><button class="pri" id="save">Simpan pembayaran</button></p></form>`;
  let open = [], amtManual = false;
  const rows = () => [...document.querySelectorAll('#ol tr[data-i]')];
  const loadOpen = async vid => {
    const { data, error } = await sb.from('v_bill_list').select('id,bill_no,bill_date,due_date,balance,from_qb,po_no').eq('vendor_id', vid).eq('status', 'open').order('due_date');
    if (error) return toast(errMsg(error), 1); open = data;
    $('#ol').innerHTML = open.map((r, i) => `<tr data-i="${i}"><td><input type="checkbox" class="ck" style="min-height:auto"></td><td>${esc(r.bill_no || '(tanpa no.)')}${r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${esc(r.po_no || '')}</td><td>${fdate(r.bill_date)}</td><td>${fdate(r.due_date)}</td><td class="num">${rp(r.balance)}</td><td><input class="al num" inputmode="numeric" value="0" style="width:150px"></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada bill terbuka — pembayaran dicatat sebagai uang muka.</td></tr>';
    tot();
  };
  const tot = () => { const al = rows().reduce((s, r) => s + num($('.al', r).value), 0);
    if (!amtManual) $('#amt').value = al ? rp(al) : '';
    const amt = num($('#amt').value);
    rows().forEach(r => r.style.background = num($('.al', r).value) > 0 ? 'var(--pri2)' : '');
    $('#tot').innerHTML = `<div><span>Bill dipilih</span><span class="num">${rows().filter(r => num($('.al', r).value) > 0).length}</span></div><div><span>Dialokasikan</span><span class="num">${rp(al)}</span></div><div><span>Ditransfer</span><span class="num">${rp(amt)}</span></div><div class="g"><span>Uang muka (sisa)</span><span class="num" style="color:${amt - al < 0 ? 'var(--bad)' : 'inherit'}">${rp(amt - al)}</span></div>`; };
  $('#ol').addEventListener('change', e => { if (!e.target.classList.contains('ck')) return; const r = e.target.closest('tr'); $('.al', r).value = e.target.checked ? rp(open[r.dataset.i].balance) : '0'; tot(); });
  $('#ol').addEventListener('input', e => { if (e.target.classList.contains('al')) { const r = e.target.closest('tr'); $('.ck', r).checked = num(e.target.value) > 0; } tot(); });
  $('#amt').addEventListener('input', () => { amtManual = !!$('#amt').value.trim(); tot(); });
  $('#fq').addEventListener('input', () => { const q = $('#fq').value.trim().toLowerCase(); rows().forEach(r => { const o = open[r.dataset.i]; r.hidden = q && !`${o.bill_no || ''} ${o.po_no || ''}`.toLowerCase().includes(q); }); });
  $('#oldest').onclick = () => { let left = num($('#amt').value); if (!(left > 0)) return toast('Isi dulu jumlah ditransfer', 1); amtManual = true;
    rows().forEach(r => { const b = Number(open[r.dataset.i].balance), a = Math.max(0, Math.min(b, left)); $('.al', r).value = rp(a); $('.ck', r).checked = a > 0; left -= a; }); tot(); };
  $('#clr').onclick = () => { rows().forEach(r => { $('.al', r).value = '0'; $('.ck', r).checked = false; }); tot(); };
  autocomplete($('#ven'), vendors, x => ({ main: x.name, sub: x.address || '', text: x.name }), x => loadOpen(x.id));
  if (vendorId) { const v = (await vendors()).find(x => x.id === vendorId); if (v) { $('#ven').value = v.name; $('#ven').dataset.id = v.id; loadOpen(v.id); } }
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const vid = +$('#ven').dataset.id; if (!vid) return toast('Pilih vendor dari daftar', 1);
    const amt = num($('#amt').value); if (!(amt > 0)) return toast('Centang bill yang dibayar atau isi jumlah ditransfer', 1);
    const applies = rows().map(r => ({ bill_id: open[r.dataset.i].id, amount: num($('.al', r).value), no: open[r.dataset.i].bill_no })).filter(a => a.amount > 0);
    if (applies.reduce((s, a) => s + a.amount, 0) > amt) return toast('Alokasi melebihi jumlah ditransfer', 1);
    if (!confirm(`Bayar Rp ${rp(amt)} untuk:\n${applies.map(a => `• ${a.no || '(tanpa no.)'}: Rp ${rp(a.amount)}`).join('\n') || '(uang muka, tanpa bill)'}\n\nLanjutkan?`)) return;
    $('#save').disabled = true;
    const { error } = await sb.rpc('pay_vendor', { p_vendor_id: vid, p_bank_acc_id: +$('#bank').value, p_pay_date: $('#d').value, p_amount: amt, p_applies: applies.map(({ no, ...a }) => a), p_ref_no: $('#ref').value.trim() || null, p_memo: $('#memo').value.trim() || null });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    toast('Pembayaran vendor tersimpan'); location.hash = '#bill-v' + vid;
  });
}

// ---------- arsip dokumen QuickBooks (hanya baca) ----------
// arsip QB: baris item ONGKIR / PPh 23 dikenali otomatis (bisa dikoreksi), DP/pelunasan diisi manual — hanya tampilan
const qbRole = l => l.role || (/ongkir|ongkos kirim|biaya kirim/i.test((l.sku || '') + ' ' + (l.descr || '')) ? 'ship' : /pph/i.test((l.sku || '') + ' ' + (l.descr || '')) ? 'pph' : 'item');
function qbTotRows(d, lines) {
  if (d.subtotal != null) {   // disimpan lewat form invoice
    const inv = { ...d, disp_mode: d.bill_mode, disp_dp_amount: d.dp_amount, disp_dp_pct: d.dp_pct };
    return invTotRows(qbInvX(inv, lines.map(l => ({ amount: l.amount, item: { sku: l.sku }, description: l.descr, disp_role: l.role, is_note: l.is_note }))));
  }
  const sum = r => lines.filter(l => qbRole(l) === r).reduce((t, l) => t + Number(l.amount || 0), 0);
  const items = r2(sum('item')), ship = r2(sum('ship')), pph = r2(Math.abs(sum('pph'))), grand = Number(d.total);
  const hl = 'background:#ffff00;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-weight:700';
  const dp = Number(d.dp_amount || (d.dp_pct ? R0(items * d.dp_pct / 100) : 0)), lbl = `DP${d.dp_pct ? ' ' + fnum(d.dp_pct) + '%' : ''}`;
  if (!ship && !pph && !d.bill_mode) return `<div class="g"><span>Total</span><span class="num">Rp ${rp(grand)}</span></div>`;
  let h = `<div style="font-weight:700"><span>TOTAL</span><span class="num">${rp(items)}</span></div>`;
  if (d.bill_mode === 'dp') h += `<div style="${hl}"><span>${lbl}</span><span class="num">${rp(dp)}</span></div>`;
  if (d.bill_mode === 'pelunasan') h += `<div style="font-weight:700"><span>${lbl}</span><span class="num">${rp(dp)}</span></div><div style="${hl}"><span>PELUNASAN</span><span class="num">${rp(items - dp)}</span></div>`;
  if (ship) h += `<div style="font-weight:700"><span>Ongkir</span><span class="num">${rp(ship)}</span></div>`;
  if (pph) h += `<div style="font-weight:700"><span>PPh 23</span><span class="num">${rp(pph)}</span></div>`;
  if (ship || pph) h += `<div style="${hl}"><span>Grand Total</span><span class="num">${rp(grand)}</span></div>`;
  return h;
}
// ringkasan perakitan (tidak dicetak): per baris jual → total biaya komponen & selisih terhadap penjualan incl. PPN
function rakitHtml(rows, grand, ppn) {
  rows = rows.filter(r => r.comps.length); if (!rows.length) return '';
  const tc = r2(rows.reduce((t, r) => t + r.cost, 0)), ts = r2(rows.reduce((t, r) => t + r.sale, 0)), col = v => `color:${v < 0 ? 'var(--bad)' : 'var(--ok,#16a34a)'}`;
  return `<div class="no-print" style="margin-top:16px"><h2 style="margin-bottom:4px">Perakitan <small class="muted" style="font-weight:normal">(tidak dicetak)</small></h2><div class="scroll"><table><thead><tr><th>Barang jual</th><th class="num">Penjualan${ppn ? ' (incl. PPN)' : ''}</th><th class="num">Total biaya perakitan</th><th class="num">Selisih</th><th class="num">%</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${esc(r.desc)} <small class="muted">· ${r.comps.length} komponen${r.unk ? ` · ${r.unk} tanpa HPP` : ''}</small></td><td class="num">${rp(r.sale)}</td><td class="num">${rp(r.cost)}</td><td class="num" style="${col(r.sale - r.cost)};font-weight:600">${rp(r2(r.sale - r.cost))}</td><td class="num">${r.sale ? ((r.sale - r.cost) / r.sale * 100).toFixed(1).replace('.', ',') : '-'}</td></tr>`).join('')}
  </tbody><tfoot><tr><th>Total</th><th class="num">${rp(ts)}</th><th class="num">${rp(tc)}</th><th class="num" style="${col(ts - tc)}">${rp(r2(ts - tc))}</th><th class="num">${ts ? ((ts - tc) / ts * 100).toFixed(1).replace('.', ',') : '-'}</th></tr>
  ${grand != null ? `<tr><td class="muted">Total ditagih invoice − total biaya perakitan</td><td class="num muted">${rp(grand)}</td><td class="num muted">${rp(tc)}</td><td class="num" style="${col(grand - tc)}">${rp(r2(grand - tc))}</td><td></td></tr>` : ''}</tfoot></table></div></div>`;
}
async function viewQbDoc(txnId) {
  const [{ data: d, error }, { data: lines }, { data: cps }] = await Promise.all([
    sb.from('qb_doc').select('*').eq('txn_id', txnId).single(),
    sb.from('qb_doc_line').select('*').eq('txn_id', txnId).order('line_no'),
    sb.from('qb_doc_comp').select('*').eq('txn_id', txnId).order('id')]);
  if (error) return toast(errMsg(error), 1);
  const inv = d.kind === 'invoice';
  // PO yang di QB masih "open" tapi semua barangnya sudah dibill → tampil Selesai
  let autoClosed = false;
  if (d.kind === 'po' && d.status === 'open') { const { data: fb } = await sb.rpc('archive_po_fully_billed', { p_txn: txnId }); if (fb === true) { d.status = 'closed'; autoClosed = true; } }
  const TITLE = { invoice: 'INVOICE', po: 'PURCHASE ORDER', bill: 'BILL VENDOR', adj: 'PENYESUAIAN STOK' };
  const st = inv || d.kind === 'bill' ? { paid: 'Lunas', open: 'Belum lunas', void: 'Batal' } : { closed: 'Selesai', open: 'Menunggu barang' };
  const canEd = (inv && can('sales', 'finance')) || (d.kind === 'po' && can('purchasing', 'finance'));
  const aDn = inv && (d.with_ppn || (lines || []).some(l => isPpnSku(l.sku)));
  // invoice arsip: cetak & export memakai format faktur yang sama dengan invoice biasa
  let P = null;
  if (inv) {
    const [{ data: cs }, { data: sets }] = await Promise.all([sb.from('contact').select('id,name,address,npwp,cust_no,terms_days,address_store,tax_id_type,nik,nik_name').eq('kind', 'customer').ilike('name', String(d.contact_name || '').replace(/[%_]/g, '')).limit(1),
      sb.from('app_setting').select('key,value').in('key', ['company_address', 'invoice_bank_note', 'invoice_footer_note', 'invoice_signer'])]);
    const S = Object.fromEntries((sets || []).map(x => [x.key, x.value])), c = (cs || [])[0] || { name: d.contact_name };
    const pi = { inv_no: d.doc_no, inv_date: d.doc_date, due_date: d.due_date || d.doc_date, po_customer: d.ref2, shipper: d.shipper, terms_text: d.terms_text, customer: d.contact_name,
      from_qb: true, total: d.total, subtotal: d.subtotal ?? d.total, discount: d.discount, rounding: d.rounding, ppn: d.ppn, ppn_rate: d.with_ppn ? 0.11 : 0, dpp_other: d.dpp_other, doc_total: d.doc_total,
      shipping: d.shipping, pph23: d.pph23, disp_mode: d.bill_mode, disp_dp_amount: d.dp_amount, disp_dp_pct: d.dp_pct, print_hide: [] };
    const pl = (lines || []).map(l => ({ description: l.descr || l.sku || '', qty: l.qty != null ? l.qty : 1, price: l.qty != null ? (l.rate ?? l.amount) : l.amount, amount: l.amount,
      disc_pct: l.disc_pct, is_note: l.is_note, note_hidden: l.note_hidden, uom: l.uom, item: l.sku ? { sku: l.sku } : null, disp_role: l.role }));
    const fmt = localStorage.getItem('arsipFmt') === 'toko' ? 'toko' : 'pt';
    P = { pi, pl, c, S, html: fmt === 'toko' ? tokoHtml(pi, c, pl) : fakturHtml(pi, c, pl, S), fmt };
  }
  app.innerHTML = `<div class="bar no-print"><button onclick="history.back()">← Kembali</button><button onclick="window.print()">Cetak</button>${canEd && d.status !== 'void' ? '<button id="qed">✎ Edit dokumen arsip</button>' : ''}${inv && (can('finance') || me?.can_void) ? `${d.status !== 'void' ? '<button class="danger" id="qvoid">Batalkan</button>' : ''}<button class="danger" id="qdel">Hapus</button>` : ''}
  ${inv ? `<label style="flex-direction:row;align-items:center;gap:6px">Format cetak <select id="pfmt"><option value="pt">PT (Faktur Penjualan, A4)</option><option value="toko">Toko (nota, ½ halaman A4)</option></select></label>${exportSel()}` : ''}</div>
  ${inv ? `<div class="print-only">${P.html}</div><style id="pgsz">@media print{@page{size:A4 portrait;margin:0}}</style>` : ''}
  ${d.edited_at ? `<p class="muted no-print">Sudah diedit ${d.edit_count}× (terakhir ${new Date(d.edited_at).toLocaleString('id-ID')}). Versi asli QuickBooks tetap tersimpan.</p>` : ''}
  <div class="card${inv ? ' no-print' : ''}"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px">
    <div><h1 style="margin:0">${TITLE[d.kind] || d.kind}</h1><div style="font-size:18px;font-weight:600">${esc(d.doc_no || '(tanpa no.)')}</div>
    <span class="pill p-${d.status === 'open' ? 'open' : d.status === 'void' ? 'void' : 'paid'}">${st[d.status] || d.status}</span> <span class="pill p-void">arsip QuickBooks</span>${autoClosed ? '<div class="muted" style="font-size:12px;margin-top:4px">Di QB PO ini masih terbuka, tapi semua barangnya sudah dibill vendor → dianggap selesai.</div>' : ''}</div>
    <div><div class="muted">${inv ? 'Customer' : 'Vendor'}</div><b>${esc(d.contact_name || '')}</b></div>
    <div><div>Tanggal: <b>${fdate(d.doc_date)}</b></div>${d.due_date ? `<div>${inv ? 'Jatuh tempo' : 'Dikirim'}: <b>${fdate(d.due_date)}</b></div>` : ''}${d.ref2 ? `<div>PO: <b>${esc(d.ref2)}</b></div>` : ''}${d.project_name ? `<div>Proyek: <b>${esc(d.project_name)}</b></div>` : ''}${d.sales_name ? `<div>Sales: <b>${esc(d.sales_name)}</b></div>` : ''}${d.shipper ? `<div>Pengirim: <b>${esc(d.shipper)}</b></div>` : ''}${d.terms_text ? `<div>Syarat: <b>${esc(d.terms_text)}</b></div>` : ''}</div></div>
  <div class="scroll" style="margin-top:16px"><table><thead><tr><th>#</th><th>Item</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th>${aDn ? '<th class="num no-print" title="Jumlah × 11/12, tidak dicetak">DPP Nilai Lain</th>' : ''}</tr></thead><tbody>
  ${(() => { let no = 0; return (lines || []).filter(l => !inv || l.is_note || qbRole(l) === 'item').map(l => l.is_note ? `<tr class="${l.note_hidden ? 'no-print' : ''}"><td></td><td colspan="${aDn ? 6 : 5}" style="font-style:italic;white-space:pre-line">${l.note_hidden ? '<span class="pill p-void">internal, tidak dicetak</span> ' : ''}${esc(l.descr || '')}</td></tr>` : `<tr><td>${++no}</td><td>${esc(l.sku || '')}</td><td>${esc(l.descr || l.sku || '')}</td><td class="num">${l.qty != null ? Number(l.qty).toLocaleString('id-ID') + (l.uom ? ' ' + esc(l.uom) : '') : ''}</td><td class="num">${l.rate != null ? rp(l.rate) : ''}</td><td class="num">${rp(l.amount)}${Number(l.disc_pct) ? ` <small class="muted">(disk ${fnum(l.disc_pct)}%)</small>` : ''}</td>${aDn ? `<td class="num muted no-print">${isPpnSku(l.sku) || l.no_ppn ? '-' : rp(r2(Number(l.amount || 0) * 11 / 12))}</td>` : ''}</tr>`).join(''); })()}
  </tbody></table></div>
  ${inv ? rakitHtml((lines || []).filter(l => !l.is_note).map(l => { const cs = (cps || []).filter(c => c.parent_line === l.line_no);
      return { desc: l.descr || l.sku || '', sale: d.with_ppn && !l.no_ppn ? R0(Number(l.amount) * 1.11) : Number(l.amount), cost: r2(cs.reduce((t, c) => t + Number(c.qty) * Number(c.unit_cost || 0), 0)), unk: cs.filter(c => !Number(c.unit_cost)).length, comps: cs }; }), Number(d.total), !!d.with_ppn) : ''}
  <div class="tot" style="margin-top:12px">${inv ? qbTotRows(d, lines || []) : `<div class="g"><span>Total</span><span class="num">Rp ${rp(d.total)}</span></div>`}${inv && Number(d.balance) ? `<div><b>Sisa</b><b class="num">Rp ${rp(d.balance)}</b></div>` : ''}</div>
  ${d.memo ? `<p class="muted">Catatan: ${esc(d.memo)}</p>` : ''}
  <p class="muted no-print" style="font-size:13px">Dokumen lama dari QuickBooks. Mengedit dokumen ini hanya mengubah isi dokumen (untuk cetak ulang / arsip) — tidak mengubah saldo piutang, hutang, stok, atau laporan keuangan.</p></div>`;
  const qbox = (verb, fn, done) => actionBox(`<div style="flex-basis:100%"><b>${verb} invoice arsip ${esc(d.doc_no || '')}</b> — ${verb === 'Batalkan' ? 'status jadi <b>Batal</b>, sisa tagihan 0' : 'dokumen <b>hilang dari daftar</b> (isinya disimpan di log penghapusan)'}. Hanya dokumen arsip: <b>pembukuan, piutang & stok tidak berubah</b> (tetap mengikuti QuickBooks).</div>
      <label style="flex:1">Alasan<input name="r" required></label><button class="danger">${verb} invoice ini</button>`, async box => {
      if (verb === 'Hapus' && !confirm(`Hapus invoice arsip ${d.doc_no || ''}? Tidak bisa dikembalikan dari aplikasi.`)) return;
      const { error } = await sb.rpc(fn, { p_txn_id: d.txn_id, p_reason: box.querySelector('[name=r]').value.trim() }); if (error) return toast(errMsg(error), 1); done(); });
  $('#qvoid')?.addEventListener('click', () => qbox('Batalkan', 'void_qb_archive_invoice', () => { toast('Invoice arsip dibatalkan'); viewQbDoc(txnId); }));
  $('#qdel')?.addEventListener('click', () => qbox('Hapus', 'delete_qb_archive_invoice', () => { toast('Invoice arsip dihapus'); location.hash = '#invoice'; }));
  $('#qed')?.addEventListener('click', () => inv ? (location.hash = '#qb-edit-' + encodeURIComponent(d.txn_id)) : qbDocEdit(d, lines || []));
  if (d.kind === 'po') { app.insertAdjacentHTML('beforeend', '<div id="porel" class="no-print"></div>'); loadPoRelated({ p_txn: d.txn_id }); }
  if (inv) {
    $('#pfmt').value = P.fmt; $('#pfmt').onchange = () => { localStorage.setItem('arsipFmt', $('#pfmt').value); viewQbDoc(txnId); };
    $('#expf').onchange = async e => { const f = e.target.value; e.target.value = ''; if (!f) return;
      await exportDoc(f, fakturNo(d.doc_no) + ' ' + (d.contact_name || ''), f === 'xlsx' ? { D: invDocData(P.pi, P.c, P.pl, invXL(P.pi, P.pl), []), S: P.S } : null); };
  }
}
function qbDocEdit(d, lines) {
  const inv = d.kind === 'invoice';
  app.innerHTML = `<div class="bar"><button id="bk">← Batal</button></div><h1>Edit arsip ${esc(d.doc_no || '')}</h1>
  <p class="card" style="background:#fffbe6">Ini dokumen <b>arsip QuickBooks</b>. Perubahan hanya mengubah isi dokumen (cetak ulang, catatan) dan <b>tidak mengubah pembukuan</b> — saldo, jurnal dan laporan tetap mengikuti QuickBooks. Versi asli QB disimpan otomatis.${inv ? ' Baris PPN di arsip QB adalah baris biasa: ubah nilainya juga kalau harga berubah.' : ''}</p>
  <form id="qf" class="card" autocomplete="off"><div class="grid2">
    <label>No. dokumen<input value="${esc(d.doc_no || '')}" disabled></label>
    <label>${inv ? 'Customer' : 'Vendor'}<input id="qc" value="${esc(d.contact_name || '')}"></label>
    <label>Tanggal<input id="qd" type="date" value="${d.doc_date || ''}"></label>
    <label>${inv ? 'Jatuh tempo' : 'Tanggal kirim'}<input id="qdd" type="date" value="${d.due_date || ''}"></label>
    ${inv ? `<label>No. PO customer<input id="qr" value="${esc(d.ref2 || '')}"></label>` : '<input id="qr" type="hidden" value="">'}
    <label>Catatan<input id="qm" value="${esc(d.memo || '')}"></label>
    ${inv ? `<label>Tampilan tagihan<select id="qbm"><option value="">Biasa</option><option value="dp">DP (tagihan uang muka)</option><option value="pelunasan">Pelunasan (TOTAL − DP)</option></select></label>
    <div class="grid2" style="gap:8px"><label>DP nominal (Rp)<input id="qda" inputmode="numeric" value="${d.dp_amount ? rp(d.dp_amount) : ''}"></label><label>atau DP (%)<input id="qdp" inputmode="decimal" value="${d.dp_pct ? String(Number(d.dp_pct)).replace('.', ',') : ''}"></label></div>` : ''}</div>
  ${inv ? `<div class="grid2"><label>Ongkir (Rp) <small class="muted">— tampil di bawah TOTAL</small><input id="qship" inputmode="numeric" value="0"></label>
    <div><label><span><input type="checkbox" id="qpph" style="min-height:auto"> PPh 23 otomatis (2% × baris bertanda <b>jasa</b>)</span></label><label>PPh 23 (Rp)<input id="qpphv" inputmode="numeric" value="0"></label></div></div>
    <p class="muted">Baris ONGKIR / PPh dari QB otomatis masuk ke isian di atas. Kolom <b>Tampil sebagai</b> tetap bisa dipakai untuk baris lain. Hanya tampilan — pembukuan tidak berubah.</p>` : ''}
  <div class="scroll" style="margin-top:12px"><table class="lines"><thead><tr><th style="min-width:180px">Item / SKU</th><th style="min-width:260px">Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th>${inv ? '<th title="Baris jasa — dasar PPh 23">Jasa</th><th class="num" title="Otomatis: Jumlah × 11/12 (kalau dokumen punya baris PPN). Tidak dicetak.">DPP Nilai Lain</th><th>Tampil sebagai</th>' : ''}<th></th></tr></thead><tbody id="ql"></tbody></table></div>
  <p><button type="button" id="qa">+ Baris</button></p><div class="tot" id="qt"></div>
  <p class="right"><button class="pri" id="qs">Simpan perubahan arsip</button></p></form>`;
  const tb = $('#ql');
  const orig = Number(d.total); let newTot = orig;
  const calc = () => { let t = 0; const hp = inv && [...tb.rows].some(r => isPpnSku($('.s', r).value));
    [...tb.rows].forEach(r => { const q = $('.q', r).value.trim(), a = q === '' ? num($('.a', r).value) : r2(num(q.replace('.', ',')) * num($('.p', r).value)); if (q !== '' && document.activeElement !== $('.a', r)) $('.a', r).value = rp(a); t += a;
      if (inv) $('.dn', r).textContent = hp && !isPpnSku($('.s', r).value) && $('.ro', r).value === 'item' ? rp(r2(a * 11 / 12)) : '-'; });
    if (inv) { const jasa = [...tb.rows].filter(r => $('.sv', r).checked && $('.ro', r).value === 'item').reduce((x, r) => x + num($('.a', r).value), 0);
      $('#qpphv').readOnly = $('#qpph').checked; if ($('#qpph').checked) $('#qpphv').value = rp(R0(jasa * 0.02));
      t += num($('#qship').value) - num($('#qpphv').value); }
    newTot = r2(t); const df = r2(t - orig);
    $('#qt').innerHTML = `<div><span>Total awal (QB)</span><span class="num">${rp(orig)}</span></div><div class="g"><span>Total baru</span><span class="num">Rp ${rp(t)}</span></div>
      <div style="color:${Math.abs(df) < 0.01 ? 'var(--ok,#16a34a)' : 'var(--bad)'};font-weight:600"><span>Selisih</span><span class="num">${Math.abs(df) < 0.01 ? '0 ✓' : rp(df)}</span></div>`; };
  const add = (l = {}) => { const tr = document.createElement('tr');
    tr.innerHTML = `<td><div class="ac"><input class="s" placeholder="ketik SKU / nama"></div></td><td><input class="ds"></td><td><input class="q num" inputmode="decimal" placeholder="—"></td><td><input class="p num" inputmode="numeric"></td><td><input class="a num" inputmode="numeric" title="Untuk baris tanpa qty (mis. PPN, jasa), isi jumlahnya langsung"></td>${inv ? '<td class="c"><input type="checkbox" class="sv" style="min-height:auto"></td><td class="num dn muted">-</td><td><select class="ro"><option value="item">Barang / jasa</option><option value="ship">Ongkir</option><option value="pph">PPh 23</option></select></td>' : ''}<td><button type="button" class="danger rm">✕</button></td>`;
    tb.appendChild(tr);
    autocomplete($('.s', tr), items, x => ({ main: x.sku, sub: `${x.description || ''} · stok ${rp(x.qty_on_hand)} · harga ${rp(x.sales_price)}`, text: x.sku + ' ' + (x.description || '') }), x => {
      $('.s', tr).value = x.sku; if (!$('.ds', tr).value.trim()) $('.ds', tr).value = x.description || x.sku;
      if (!$('.q', tr).value.trim()) $('.q', tr).value = '1'; if (!num($('.p', tr).value) && x.sales_price > 0) $('.p', tr).value = rp(x.sales_price); calc(); $('.q', tr).focus(); });
    $('.s', tr).value = l.sku || ''; $('.ds', tr).value = l.descr || ''; $('.q', tr).value = l.qty != null ? String(Number(l.qty)).replace('.', ',') : '';
    $('.p', tr).value = l.rate != null ? rp(l.rate) : ''; $('.a', tr).value = rp(l.amount || 0); if (inv) { $('.ro', tr).value = qbRole(l); $('.sv', tr).checked = !!l.is_service; } $('.rm', tr).onclick = () => { tr.remove(); calc(); };
    $('.a', tr).addEventListener('input', () => { const q = num($('.q', tr).value.replace('.', ',')); if ($('.q', tr).value.trim() && q > 0) $('.p', tr).value = rp(r2(num($('.a', tr).value) / q)); });
    $('.a', tr).addEventListener('blur', calc); tr.addEventListener('input', calc); };
  let body = lines;
  if (inv) { const sh = lines.filter(l => qbRole(l) === 'ship'), ph = lines.filter(l => qbRole(l) === 'pph'); body = lines.filter(l => qbRole(l) === 'item');
    const shv = r2(sh.reduce((x, l) => x + Number(l.amount || 0), 0)), phv = r2(Math.abs(ph.reduce((x, l) => x + Number(l.amount || 0), 0)));
    const jasa = body.filter(l => l.is_service).reduce((x, l) => x + Number(l.amount || 0), 0);
    $('#qship').value = rp(shv); $('#qpphv').value = rp(phv); $('#qpph').checked = jasa > 0 && Math.abs(R0(jasa * 0.02) - phv) < 1;
    ['qship', 'qpphv'].forEach(i => $('#' + i).addEventListener('input', calc)); $('#qpph').addEventListener('change', calc); }
  body.forEach(add); if (!body.length) add(); calc(); if (inv) $('#qbm').value = d.bill_mode || '';
  $('#qa').onclick = () => add(); $('#bk').onclick = () => viewQbDoc(d.txn_id);
  $('#qf').addEventListener('submit', async e => { e.preventDefault();
    const ls = [...tb.rows].map(r => { const q = $('.q', r).value.trim(); return { sku: $('.s', r).value.trim(), descr: $('.ds', r).value.trim(), qty: q === '' ? null : num(q.replace('.', ',')), rate: $('.p', r).value.trim() === '' ? null : num($('.p', r).value), amount: q === '' ? num($('.a', r).value) : null, role: inv ? $('.ro', r).value : null, is_service: inv ? $('.sv', r).checked : false }; }).filter(l => l.sku || l.descr || l.amount);
    if (inv) { const sh = num($('#qship').value), ph = num($('#qpphv').value);
      if (sh) ls.push({ sku: 'ONGKIR', descr: 'Ongkir', qty: null, rate: null, amount: sh, role: 'ship' });
      if (ph) ls.push({ sku: 'PPH 23', descr: 'PPh 23', qty: null, rate: null, amount: -Math.abs(ph), role: 'pph' }); }
    if (!ls.length) return toast('Minimal 1 baris', 1);
    if (inv && $('#qbm').value && !(num($('#qda').value) > 0) && !(num($('#qdp').value.replace('.', ',')) > 0)) return toast('Isi DP nominal atau %', 1);
    if (Math.abs(newTot - orig) >= 0.01 && !confirm(`Total berubah dari Rp ${rp(orig)} menjadi Rp ${rp(newTot)} (selisih ${rp(newTot - orig)}).\nTotal di arsip seharusnya tetap sama dengan QuickBooks. Tetap simpan?`)) return;
    if (!confirm('Simpan perubahan dokumen arsip QB? (pembukuan tidak berubah)')) return;
    $('#qs').disabled = true;
    const { error } = await sb.rpc('update_qb_archive_doc', { p_txn_id: d.txn_id, p_head: { contact_name: $('#qc').value, doc_date: $('#qd').value, due_date: $('#qdd').value, ref2: $('#qr').value, memo: $('#qm').value,
      ...(inv ? { bill_mode: $('#qbm').value, dp_amount: num($('#qda').value) || '', dp_pct: num($('#qdp').value.replace('.', ',')) || '' } : {}) }, p_lines: ls });
    $('#qs').disabled = false; if (error) return toast(errMsg(error), 1);
    toast('Dokumen arsip diperbarui'); viewQbDoc(d.txn_id); });
}

async function projectList() {
  if (cache.proj) return cache.proj;
  const [a, b] = await Promise.all([sb.from('sales_invoice').select('project_name').not('project_name', 'is', null).limit(2000),
    sb.from('purchase_order').select('project_name').not('project_name', 'is', null).limit(2000)]);
  return cache.proj = [...new Set([...(a.data || []), ...(b.data || [])].map(r => r.project_name))].sort((x, y) => x.localeCompare(y));
}
async function salesList() {
  if (cache.sales) return cache.sales;
  const [u, i] = await Promise.all([sb.rpc('sales_names'), sb.from('sales_invoice').select('sales_name').not('sales_name', 'is', null).limit(2000)]);
  const names = (Array.isArray(u.data) ? u.data : []).map(x => typeof x === 'string' ? x : Object.values(x)[0]);
  return cache.sales = [...new Set([...names, ...(i.data || []).map(r => r.sales_name)])].sort((a, b) => a.localeCompare(b));
}
async function fillProjects() { const dl = $('#projlist'); if (dl) dl.innerHTML = (await projectList()).map(n => `<option value="${esc(n)}">`).join('');
  const sl = $('#saleslist'); if (sl) sl.innerHTML = (await salesList()).map(n => `<option value="${esc(n)}">`).join(''); }

// ---------- stok & kartu stok (trace inventory) ----------
async function viewStock() {
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Stok barang</h1>${can('sales', 'finance', 'purchasing') ? '<button class="pri" id="newit">+ Item baru</button>' : ''}</div>
  <div class="bar"><input id="q" type="search" placeholder="Cari SKU / nama barang (boleh beberapa kata, mis. key switch fort)" style="flex:1">
  <select id="f"><option value="">Semua item (barang + jasa)</option><option value="pos">Ada stok</option><option value="neg">Stok minus</option><option value="zero">Stok 0</option><option value="svc">Jasa / non-stok (wiring, ongkir, dll)</option></select></div>
  <div class="kpis" id="k"></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>SKU</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">HPP rata2</th><th class="num">Nilai</th></tr></thead><tbody id="tb"></tbody></table></div><p class="muted" id="cnt"></p>`;
  let h;
  const load = async () => {
    const svc = $('#f').value === 'svc';
    let q = sb.from('v_item_stock').select('id,sku,description,kind,avg_cost,qty_on_hand').eq('is_active', true).order('sku').limit(300);
    if (svc) q = q.neq('kind', 'inventory'); else if ($('#f').value) q = q.eq('kind', 'inventory');
    const t = $('#q').value.trim().replace(/[,()%]/g, ' ');
    for (const w of t.split(/\s+/).filter(Boolean)) q = q.or(`sku.ilike.%${w}%,description.ilike.%${w}%`);   // tiap kata harus ada, urutan bebas
    const f = $('#f').value; if (f === 'pos') q = q.gt('qty_on_hand', 0); else if (f === 'neg') q = q.lt('qty_on_hand', 0); else if (f === 'zero') q = q.eq('qty_on_hand', 0);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => `<tr class="click" data-i="${r.id}"><td><b>${esc(r.sku)}</b></td><td>${esc(r.description || '')}${r.kind !== 'inventory' ? ' <span class="pill p-open">jasa</span>' : ''}</td><td class="num"${Number(r.qty_on_hand) < 0 ? ' style="color:var(--bad)"' : ''}>${Number(r.qty_on_hand).toLocaleString('id-ID')}</td><td class="num">${rp(r.avg_cost)}</td><td class="num">${rp(r.qty_on_hand * r.avg_cost)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Tidak ada item</td></tr>';
    $('#cnt').textContent = data.length >= 300 ? 'Menampilkan 300 item pertama — persempit pencarian.' : `${data.length} item`;
  };
  const kpi = async () => {
    const all = await fetchAll(() => sb.from('v_item_stock').select('qty_on_hand,avg_cost').eq('kind', 'inventory').eq('is_active', true));
    const val = all.reduce((s, r) => s + (Number(r.qty_on_hand) > 0 ? r.qty_on_hand * r.avg_cost : 0), 0);
    $('#k').innerHTML = `<div class="card kpi"><div class="l">Nilai stok (qty positif)</div><div class="v">Rp ${rp(val)}</div></div>
      <div class="card kpi"><div class="l">Item ada stok</div><div class="v">${all.filter(r => r.qty_on_hand > 0).length}</div></div>
      <div class="card kpi"><div class="l">Item stok minus</div><div class="v" style="color:var(--bad)">${all.filter(r => r.qty_on_hand < 0).length}</div></div>`;
  };
  $('#q').addEventListener('input', () => { clearTimeout(h); h = setTimeout(load, 300); }); $('#f').addEventListener('change', load);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = '#stok-' + tr.dataset.i; });
  $('#newit')?.addEventListener('click', () => itemDialog(it => { location.hash = '#stok-' + it.id; }));
  load(); kpi();
}
async function viewStockCard(id) {
  const { data: it, error } = await sb.from('v_item_stock').select('*').eq('id', id).single();
  if (error) return toast(errMsg(error), 1);
  const SRC = { OPENING: 'Saldo awal (QB)', INVOICE: 'Invoice (keluar)', INVOICE_ADJ: 'Koreksi invoice', BILL: 'Bill vendor (masuk)', ADJUST: 'Penyesuaian', BUILD: 'Rakitan' };
  const QK = { invoice: 'Invoice', bill: 'Bill', adj: 'Penyesuaian' };
  if (it.kind !== 'inventory') return viewServiceCard(it, QK);
  app.innerHTML = `<div class="bar"><button onclick="history.back()">← Kembali</button></div>
  <div class="card"><h1 style="margin:0">${esc(it.sku)}</h1><div class="muted">${esc(it.description || '')}</div>
  <div class="kpis" style="margin-top:12px"><div class="card kpi"><div class="l">Stok sekarang</div><div class="v"${it.qty_on_hand < 0 ? ' style="color:var(--bad)"' : ''}>${Number(it.qty_on_hand).toLocaleString('id-ID')}</div></div>
  <div class="card kpi"><div class="l">HPP rata-rata</div><div class="v">Rp ${rp(it.avg_cost)}</div></div>
  <div class="card kpi"><div class="l">Harga jual</div><div class="v">Rp ${rp(it.sales_price)}</div></div>
  <div class="card kpi"><div class="l">Harga beli terakhir</div><div class="v">Rp ${rp(it.purchase_cost)}</div></div></div>
  ${can('sales', 'finance', 'purchasing') ? '<p style="margin:8px 0 0"><button id="edit">✎ Edit item (kode, nama, satuan, harga jual/beli)</button></p>' : ''}</div><div id="dlg"></div>
  <h2>Kartu stok (sistem baru)</h2>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>No. dokumen</th><th>Customer / vendor</th><th>Proyek</th><th class="num">Masuk</th><th class="num">Keluar</th><th class="num">Saldo qty</th><th class="num">HPP/unit</th></tr></thead><tbody id="sc"><tr><td colspan="9" class="muted">Memuat…</td></tr></tbody></table></div>
  <h2>Riwayat QuickBooks (arsip)</h2>
  <p class="muted" style="margin-top:0">Invoice, bill dan penyesuaian stok di QuickBooks untuk item ini, terbaru di atas. Hanya untuk dilihat.</p>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>No.</th><th>Customer / vendor</th><th class="num">Masuk</th><th class="num">Keluar</th><th class="num">Harga</th></tr></thead><tbody id="qh"><tr><td colspan="7" class="muted">Memuat…</td></tr></tbody></table></div><p class="muted" id="qc"></p>`;
  const [{ data: sc }, { data: qh }] = await Promise.all([
    sb.from('v_stock_card').select('*').eq('item_id', id).order('move_date', { ascending: false }).order('id', { ascending: false }).limit(500),
    sb.from('v_item_qb_history').select('*').eq('sku', it.sku).order('doc_date', { ascending: false }).limit(300)]);
  const link = r => r.source === 'INVOICE' || r.source === 'INVOICE_ADJ' ? `#inv-${r.source_id}` : r.source === 'BILL' ? `#bill-${r.source_id}` : '';
  $('#sc').innerHTML = (sc || []).map(r => `<tr${link(r) ? ` class="click" onclick="location.hash='${link(r)}'"` : ''}><td>${fdate(r.move_date)}</td><td>${esc(SRC[r.source] || r.source)}</td><td>${esc(r.doc_no || '')}</td><td>${esc(r.contact || '')}</td><td>${esc(r.project_name || '')}</td>
    <td class="num">${r.qty > 0 ? Number(r.qty).toLocaleString('id-ID') : ''}</td><td class="num">${r.qty < 0 ? Number(-r.qty).toLocaleString('id-ID') : ''}</td><td class="num"><b>${Number(r.qty_running).toLocaleString('id-ID')}</b></td><td class="num">${rp(r.unit_cost)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Belum ada mutasi</td></tr>';
  $('#qh').innerHTML = (qh || []).map(r => `<tr class="click" onclick="location.hash='#qb-${esc(r.txn_id)}'"><td>${fdate(r.doc_date)}</td><td>${QK[r.kind] || r.kind}</td><td>${esc(r.doc_no || '')}</td><td>${esc(r.contact_name || '')}</td>
    <td class="num">${r.qty > 0 ? Number(r.qty).toLocaleString('id-ID') : ''}</td><td class="num">${r.qty < 0 ? Number(-r.qty).toLocaleString('id-ID') : ''}</td><td class="num">${r.rate != null ? rp(r.rate) : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada riwayat di arsip QuickBooks</td></tr>';
  $('#qc').textContent = (qh || []).length >= 300 ? '300 transaksi terbaru ditampilkan.' : '';
  $('#edit')?.addEventListener('click', () => itemDialog(() => viewStockCard(id), it.kind, it));
}

// kartu item jasa / non-stok: daftar transaksi (sistem baru + arsip QB), filter tanggal, urut kolom
async function viewServiceCard(it, QK) {
  app.innerHTML = `<div class="bar"><button onclick="history.back()">← Kembali</button></div>
  <div class="card"><h1 style="margin:0">${esc(it.sku)}</h1><div class="muted">${esc(it.description || '')} · <span class="pill p-open">jasa / non-stok</span> · harga jual Rp ${rp(it.sales_price)}</div>
  ${can('sales', 'finance', 'purchasing') ? '<p style="margin:8px 0 0"><button id="edit">✎ Edit item</button></p>' : ''}</div><div id="dlg"></div>
  <div class="bar" style="margin-top:12px"><input id="fq" type="search" placeholder="Filter customer / proyek / no. invoice" style="flex:1"><label>Dari<input id="d1" type="date"></label><label>Sampai<input id="d2" type="date"></label></div>
  <h2>Transaksi di sistem baru</h2>
  <div class="scroll card" style="padding:0"><table><thead id="th1"><tr><th data-k="date">Tanggal</th><th data-k="no">No. invoice</th><th data-k="cust">Customer</th><th data-k="proj">Proyek</th><th data-k="desc">Keterangan</th><th class="num" data-k="qty">Qty</th><th class="num" data-k="price">Harga</th><th class="num" data-k="amount">Jumlah</th></tr></thead><tbody id="nl"><tr><td colspan="8" class="muted">Memuat…</td></tr></tbody></table></div><p class="muted" id="nc"></p>
  <h2>Riwayat QuickBooks (arsip)</h2>
  <div class="scroll card" style="padding:0"><table><thead id="th2"><tr><th data-k="date">Tanggal</th><th data-k="kind">Jenis</th><th data-k="no">No.</th><th data-k="cust">Customer / vendor</th><th class="num" data-k="qty">Qty</th><th class="num" data-k="price">Harga</th><th class="num" data-k="amount">Jumlah</th></tr></thead><tbody id="qh"><tr><td colspan="7" class="muted">Memuat…</td></tr></tbody></table></div><p class="muted" id="qc"></p>`;
  const [{ data: nl, error: e1 }, qh] = await Promise.all([
    sb.from('sales_invoice_line').select('description,qty,price,amount,inv:invoice_id(id,inv_no,inv_date,status,project_name,cust:customer_id(name))').eq('item_id', it.id).limit(2000),
    fetchAll(() => sb.from('v_item_qb_history').select('*').eq('sku', it.sku).order('doc_date', { ascending: false }))]);
  if (e1) toast(errMsg(e1), 1);
  const rows = (nl || []).filter(r => r.inv && r.inv.status !== 'void').map(r => ({ id: r.inv.id, date: r.inv.inv_date, no: r.inv.inv_no, cust: r.inv.cust?.name || '', proj: r.inv.project_name || '', desc: r.description || '', qty: Number(r.qty), price: Number(r.price), amount: Number(r.amount) }));
  const qrows = (qh || []).map(r => ({ txn: r.txn_id, date: r.doc_date, kind: QK[r.kind] || r.kind, no: r.doc_no || '', cust: r.contact_name || '', qty: Math.abs(Number(r.qty || 0)), price: r.rate != null ? Number(r.rate) : null, amount: r.amount != null ? Math.abs(Number(r.amount)) : 0 }));
  const sum = a => a.reduce((t, r) => t + Number(r.amount || 0), 0);
  const draw = () => {
    const f = $('#fq').value.toLowerCase().trim(), d1 = $('#d1').value, d2 = $('#d2').value;
    const ok = r => (!d1 || r.date >= d1) && (!d2 || r.date <= d2) && (!f || [r.no, r.cust, r.proj, r.desc].join(' ').toLowerCase().includes(f));
    const a = rows.filter(ok), b = qrows.filter(ok);
    $('#nl').innerHTML = a.map(r => `<tr class="click" onclick="location.hash='#inv-${r.id}'"><td>${fdate(r.date)}</td><td>${esc(r.no)}</td><td>${esc(r.cust)}</td><td>${esc(r.proj)}</td><td>${esc(r.desc)}</td><td class="num">${fnum(r.qty)}</td><td class="num">${rp(r.price)}</td><td class="num">${rp(r.amount)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Tidak ada transaksi</td></tr>';
    $('#nc').textContent = a.length ? `${a.length} baris · total Rp ${rp(sum(a))}` : '';
    $('#qh').innerHTML = b.slice(0, 1000).map(r => `<tr class="click" onclick="location.hash='#qb-${esc(r.txn)}'"><td>${fdate(r.date)}</td><td>${esc(r.kind)}</td><td>${esc(r.no)}</td><td>${esc(r.cust)}</td><td class="num">${fnum(r.qty)}</td><td class="num">${r.price != null ? rp(r.price) : ''}</td><td class="num">${rp(r.amount)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada riwayat di arsip QB</td></tr>';
    $('#qc').textContent = b.length ? `${b.length} baris · total Rp ${rp(sum(b))}` + (b.length > 1000 ? ' · 1000 baris pertama ditampilkan (total tetap dihitung semua)' : '') : '';
  };
  sortable($('#th1'), rows, draw, { k: 'date', dir: -1 });
  sortable($('#th2'), qrows, draw, { k: 'date', dir: -1 });
  ['fq', 'd1', 'd2'].forEach(i => $('#' + i).addEventListener('input', draw)); draw();
  $('#edit')?.addEventListener('click', () => itemDialog(() => viewStockCard(it.id), it.kind, it));
}

// ---- laporan penjualan per item (detail / ringkas), sistem baru + arsip QB ----
async function viewSalesItems() {
  if (!can('sales', 'finance')) return deny('melihat laporan penjualan');
  const t0 = today(), m0 = t0.slice(0, 8) + '01';
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Penjualan per item</h1><button id="csv">⬇ Download CSV (Excel)</button></div>
  <div class="bar"><label>Dari<input id="d1" type="date" value="${m0}"></label><label>Sampai<input id="d2" type="date" value="${t0}"></label>
    <label style="flex:1">Cari item / customer / no. invoice / proyek (boleh beberapa kata)<input id="q" type="search" placeholder="mis. ik60n 16a, wiring, comap ig200"></label>
    <label>Tampilan<select id="mode"><option value="det">Detail per baris</option><option value="item">Ringkas per item</option><option value="cust">Ringkas per customer</option></select></label>
    <button class="pri" id="go">Tampilkan</button></div>
  <div class="kpis" id="k"></div>
  <div class="scroll card" style="padding:0"><table><thead id="th"></thead><tbody id="tb"><tr><td class="muted">Pilih tanggal lalu klik Tampilkan</td></tr></tbody></table></div><p class="muted" id="cnt"></p>`;
  const MAX = 20000; let raw = [], view = [], cols = [];
  const COLS = {
    det: [['doc_date', 'Tanggal'], ['doc_no', 'No. invoice'], ['customer', 'Customer'], ['sku', 'Item'], ['description', 'Deskripsi'], ['qty', 'Qty', 1], ['price', 'Harga', 1], ['amount', 'Jumlah', 1]],
    item: [['sku', 'Item'], ['description', 'Deskripsi'], ['n', 'Transaksi', 1], ['qty', 'Qty', 1], ['avg', 'Harga rata2', 1], ['amount', 'Jumlah', 1]],
    cust: [['customer', 'Customer'], ['n', 'Baris', 1], ['inv', 'Invoice', 1], ['amount', 'Jumlah', 1]] };
  const build = () => {
    const m = $('#mode').value; cols = COLS[m];
    if (m === 'det') view = raw.map(r => ({ ...r, qty: r.qty != null ? Number(r.qty) : null, price: r.price != null ? Number(r.price) : null, amount: Number(r.amount || 0) }));
    else { const g = new Map();
      raw.forEach(r => { const k = m === 'item' ? (r.sku || '(tanpa item) ' + (r.description || '')) : (r.customer || '-');
        let x = g.get(k); if (!x) g.set(k, x = m === 'item' ? { sku: r.sku || '', description: r.description || '', n: 0, qty: 0, amount: 0 } : { customer: r.customer || '-', n: 0, invs: new Set(), amount: 0 });
        x.n++; x.amount += Number(r.amount || 0); if (m === 'item') x.qty += Number(r.qty || 0); else x.invs.add(r.key); });
      view = [...g.values()].map(x => m === 'item' ? { ...x, avg: x.qty ? x.amount / x.qty : null } : { customer: x.customer, n: x.n, inv: x.invs.size, amount: x.amount }); }
    const th = $('#th'); th.replaceWith(th.cloneNode(false)); // reset listener
    $('#th').innerHTML = `<tr>${cols.map(([k, l, n]) => `<th data-k="${k}"${n ? ' class="num"' : ''}>${l}</th>`).join('')}</tr>`;
    sortable($('#th'), view, draw, m === 'det' ? { k: 'doc_date', dir: -1 } : { k: 'amount', dir: -1 });
    draw();
  };
  const cell = (r, [k, , n]) => k === 'doc_date' ? fdate(r[k]) : n ? (r[k] == null ? '' : k === 'qty' || k === 'n' || k === 'inv' ? fnum(r[k]) : rp(r[k])) : esc(r[k] || '');
  const draw = () => {
    const det = $('#mode').value === 'det';
    $('#tb').innerHTML = view.slice(0, 2000).map(r => `<tr${det ? ` class="click" data-k="${esc(r.key)}"` : ''}>${cols.map(c => `<td${c[2] ? ' class="num"' : ''}>${cell(r, c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted">Tidak ada data</td></tr>`;
    $('#cnt').textContent = `${view.length} baris` + (view.length > 2000 ? ' · 2000 pertama ditampilkan (CSV berisi semua)' : '') + (raw.length >= MAX ? ` · dibatasi ${MAX} baris data, persempit tanggal` : '');
  };
  const load = async () => {
    const d1 = $('#d1').value, d2 = $('#d2').value; if (!d1 || !d2) return toast('Isi rentang tanggal', 1);
    $('#tb').innerHTML = '<tr><td class="muted">Memuat…</td></tr>'; $('#go').disabled = true;
    try {
      const words = $('#q').value.replace(/[,()%*]/g, ' ').trim().split(/\s+/).filter(Boolean);
      raw = []; for (let from = 0; from < MAX; from += 1000) {
        let q = sb.from('v_sales_item_detail').select('key,archive,doc_date,doc_no,customer,project_name,sku,description,qty,price,amount').gte('doc_date', d1).lte('doc_date', d2).order('doc_date', { ascending: false }).order('key');
        for (const w of words) q = q.or(['sku', 'description', 'customer', 'doc_no', 'project_name'].map(c => `${c}.ilike.%${w}%`).join(','));
        const { data, error } = await q.range(from, from + 999); if (error) throw error;
        raw = raw.concat(data); if (data.length < 1000) break; }
      const tot = raw.reduce((t, r) => t + Number(r.amount || 0), 0), qty = raw.reduce((t, r) => t + Number(r.qty || 0), 0);
      $('#k').innerHTML = `<div class="card kpi"><div class="l">Total penjualan (sebelum PPN)</div><div class="v">Rp ${rp(tot)}</div></div><div class="card kpi"><div class="l">Total qty</div><div class="v">${fnum(qty)}</div></div><div class="card kpi"><div class="l">Invoice</div><div class="v">${new Set(raw.map(r => r.key)).size}</div></div>`;
      build();
    } catch (e) { toast(errMsg(e), 1); } finally { $('#go').disabled = false; }
  };
  $('#go').onclick = load; $('#q').addEventListener('keydown', e => { if (e.key === 'Enter') load(); });
  $('#mode').addEventListener('change', () => raw.length && build());
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-k]'); if (!tr) return; const k = tr.dataset.k; location.hash = k[0] === 'q' ? '#qb-' + k.slice(1) : '#inv-' + k.slice(1); });
  $('#csv').onclick = () => { if (!view.length) return toast('Tampilkan data dulu', 1);
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [cols.map(c => q(c[1])).join(';'), ...view.map(r => cols.map(([k, , n]) => n ? (r[k] == null ? '' : String(Math.round(r[k] * 100) / 100).replace('.', ',')) : q(r[k])).join(';'))];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = `penjualan_item_${$('#d1').value}_${$('#d2').value}.csv`; a.click(); };
  load();
}

// ================= PENAWARAN -> PO CUSTOMER -> INVOICE =================
const QST = { draft: 'Draft', sent: 'Terkirim', won: 'Jadi PO', lost: 'Kalah' };
const CST = { ok: 'Sesuai penawaran', beda: 'Ada selisih', disetujui: 'Selisih disetujui' };
// urut di server: klik judul kolom (data-k) -> st.k/st.dir lalu onChange(); angka mulai dari terbesar
function serverSort(thead, st, onChange) {
  const ths = [...thead.querySelectorAll('th[data-k]')];
  const mark = () => ths.forEach(th => { th.style.cursor = 'pointer'; th.style.whiteSpace = 'nowrap'; th.title = 'Klik untuk urutkan'; th.dataset.lbl ??= th.textContent; th.textContent = th.dataset.lbl + (th.dataset.k === st.k ? (st.dir > 0 ? ' ▲' : ' ▼') : ''); });
  thead.addEventListener('click', e => { const th = e.target.closest('th[data-k]'); if (!th) return;
    if (st.k === th.dataset.k) st.dir = -st.dir; else { st.k = th.dataset.k; st.dir = th.classList.contains('num') || th.dataset.k.endsWith('date') ? -1 : 1; }
    mark(); onChange(); });
  mark();
}
// header tabel bisa diklik untuk urut (A–Z / angka); klik lagi = balik arah
function sortable(thead, data, draw, init) {
  let st = init || {};
  const ths = [...thead.querySelectorAll('th[data-k]')];
  const mark = () => ths.forEach(th => { th.style.cursor = 'pointer'; th.style.whiteSpace = 'nowrap'; th.dataset.lbl ??= th.textContent; th.textContent = th.dataset.lbl + (th.dataset.k === st.k ? (st.dir > 0 ? ' ▲' : ' ▼') : ''); });
  const apply = () => { if (!st.k) return; const k = st.k, num_ = ths.find(t => t.dataset.k === k)?.classList.contains('num');
    data.sort((a, b) => st.dir * (num_ ? Number(a[k] || 0) - Number(b[k] || 0) : String(a[k] || '').localeCompare(String(b[k] || ''), 'id', { sensitivity: 'base' }))); };
  thead.addEventListener('click', e => { const th = e.target.closest('th[data-k]'); if (!th) return;
    st = { k: th.dataset.k, dir: st.k === th.dataset.k ? -st.dir : (th.classList.contains('num') ? -1 : 1) }; apply(); mark(); draw(); });
  apply(); mark();
}
// total invoice ala faktur pajak: baris 2 desimal; harga jual, DPP nilai lain (11/12), PPN dan total dibulatkan ke rupiah
const R0 = x => Math.round(+Number(x).toFixed(6));
function invTotals(sub, tax, disc, withPpn) {
  const base = sub - disc, taxbase = tax - (sub > 0 ? disc * tax / sub : 0), hj = R0(base);
  const ppn = withPpn ? R0(taxbase * 0.11) : 0, dpp = withPpn ? R0(taxbase * 11 / 12) : 0;
  return { hj, hj0: R0(sub), disc, dpp, ppn, total: hj + ppn, round: r2(hj - base) };
}
// DP / pelunasan / ongkir / PPh 23 di atas TOTAL dokumen (sama dengan hitungan server)
function invBill(T, sub, jasa, disc, o) {
  let dp = 0, bill = T.total, f = 1;
  if (o.mode === 'dp') { dp = o.dpAmt > 0 ? o.dpAmt : R0(T.total * (o.dpPct || 0) / 100); bill = dp; f = T.total ? dp / T.total : 0; }
  else if (o.mode === 'pelunasan') { dp = o.prevDp || 0; bill = T.total - dp; f = T.total ? bill / T.total : 0; }
  const pph = o.pph ? R0((jasa - (sub > 0 ? disc * jasa / sub : 0)) * f * 0.02) : 0, ship = o.ship || 0;
  return { dp, bill, pph, ship, grand: bill + ship - pph };
}
// baris total invoice (layar & cetak). hide = bagian yang tidak dicetak
function invTotRows(x, hide = []) {
  const hl = 'background:#ffff00;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-weight:700';
  const np = k => hide.includes(k) ? ' class="no-print"' : '';
  let h = x.qb ? '' : Number(x.disc) ? `<div><span>Harga Jual</span><span class="num">${rp(x.hj0)}</span></div><div><span>Diskon</span><span class="num">-${rp(x.disc)}</span></div><div><span>Subtotal</span><span class="num">${rp(x.hj)}</span></div>`
    : `<div><span>Harga Jual</span><span class="num">${rp(x.hj)}</span></div>`;
  if (x.dpp) h += `<div${np('dpp')}><span>DPP Nilai Lain 11/12</span><span class="num">${rp(x.dpp)}</span></div>`;
  h += `${x.qb ? '' : `<div><span>PPN 11%</span><span class="num">${rp(x.ppn)}</span></div>`}<div style="font-weight:700"><span>TOTAL</span><span class="num">${rp(x.total)}</span></div>`;
  if (x.mode === 'dp') h += `<div${np('dp')} style="${hl}"><span>DP${x.dpPct ? ' ' + fnum(x.dpPct) + '%' : ''}</span><span class="num">${rp(x.dp)}</span></div>`;
  if (x.mode === 'pelunasan') h += `<div${np('dp')} style="font-weight:700"><span>DP${x.dpPct ? ' ' + fnum(x.dpPct) + '%' : ''}${x.dpNo ? ` <small class="muted no-print">(${esc(x.dpNo)})</small>` : ''}</span><span class="num">${rp(x.dp)}</span></div><div${np('dp')} style="${hl}"><span>PELUNASAN</span><span class="num">${rp(x.bill)}</span></div>`;
  if (x.ship) h += `<div${np('ship')} style="font-weight:700"><span>Ongkir</span><span class="num">${rp(x.ship)}</span></div>`;
  if (x.pph) h += `<div${np('pph')} style="font-weight:700"><span>PPh 23</span><span class="num">${rp(x.pph)}</span></div>`;
  if (x.ship || x.pph) h += `<div${hide.includes('ship') && hide.includes('pph') ? ' class="no-print"' : ''} style="${hl}"><span>Grand Total</span><span class="num">${rp(x.grand)}</span></div>`;
  return h;
}
const fnum = n => Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
// ---------- export invoice: PDF / Excel / JPG (sama dengan tampilan cetak) ----------
const loadJs = (() => { const c = {}; return src => c[src] || (c[src] = new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = src; sc.onload = ok; sc.onerror = () => { delete c[src]; no(new Error('gagal memuat pustaka export (cek koneksi)')); }; document.head.appendChild(sc); })); })();
const idNum = t => { const v = String(t || '').replace(/[^\d,-]/g, '').replace(',', '.'); return v === '' || v === '-' ? '' : Number(v); };
function invDocData(inv, c, lines, X, hide) {
  const days = Math.round((new Date(inv.due_date) - new Date(inv.inv_date)) / 864e5), nik = c?.tax_id_type === 'nik';
  const cust = [['Company Name', c?.name || inv.customer || ''], ['Address', c?.address && c.address !== c.name ? c.address : ''],
    ...(nik ? [['NIK', fmtTaxId(c.nik)], ['Nama (NIK)', c.nik_name || '']] : [['NPWP', fmtTaxId(c?.npwp)]])];
  const info = [fakturNo(inv.inv_no), fdShort(inv.inv_date), fdShort(inv.due_date), inv.shipper || '', inv.terms_text || (days <= 0 ? 'CBD' : `${days} hari`), inv.po_customer || ''];
  const rows = []; let no = 0;
  for (const l of lines.filter(l => !l.is_component && (l.is_note ? !l.note_hidden : invRows(inv, [l]).length))) {
    if (l.is_note) { rows.push({ note: l.description }); continue; }
    const dp = Number(l.disc_pct || 0); rows.push({ no: ++no, desc: l.description, qty: Number(l.qty), uom: uomOf(l), price: Number(l.price), disc: dp, net: r2(l.price * (1 - dp / 100)), amt: Number(l.amount) });
  }
  const box = document.createElement('div'); box.innerHTML = invTotRows(X, hide || []); const tots = [];
  [...box.children].filter(e => !e.classList.contains('no-print')).forEach(e => { const sp = e.querySelectorAll(':scope > span'); if (sp.length < 2) return;
    const k = sp[0].cloneNode(true); k.querySelectorAll('small').forEach(x => x.remove()); const st = e.getAttribute('style') || '';
    tots.push({ k: k.textContent.trim(), v: idNum(sp[1].textContent), hl: /ffff00/i.test(st), b: /700/.test(st) || /^TOTAL/.test(k.textContent.trim()) }); });
  return { cust, info, rows, tots };
}
async function invXlsx(D, S, name) {
  await loadJs('lib/exceljs.min.js');
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Faktur', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.45, right: 0.45, top: 0.4, bottom: 0.4, header: 0, footer: 0 }, horizontalCentered: true } });
  ws.columns = [5, 14, 2, 30, 6, 7, 15, 8, 16, 17].map(w => ({ width: w }));
  const F = (o = {}) => ({ name: 'Arial', size: 9, ...o }), thin = { style: 'thin', color: { argb: 'FF000000' } }, NUM = '#,##0.00';
  const cellAt = (r, col) => ws.getCell(r, col);
  const put = (r, c1, c2, v, o = {}) => { if (c2 > c1) ws.mergeCells(r, c1, r, c2); const x = cellAt(r, c1); x.value = v; x.font = F(o.font); x.alignment = { vertical: 'top', wrapText: !!o.wrap, horizontal: o.h || 'left' }; if (o.fmt) x.numFmt = o.fmt; if (o.fill) x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } }; return x; };
  const box = (r1, c1, r2, c2, sides = 'all') => { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const b = { ...(cellAt(r, c).border || {}) };
    if (sides === 'all' || sides.includes('l')) if (c === c1) b.left = thin; if (sides === 'all' || sides.includes('r')) if (c === c2) b.right = thin;
    if (sides === 'all' || sides.includes('t')) if (r === r1) b.top = thin; if (sides === 'all' || sides.includes('b')) if (r === r2) b.bottom = thin; cellAt(r, c).border = b; } };
  // judul + perusahaan
  put(1, 1, 5, 'FAKTUR PENJUALAN', { font: { size: 14, bold: true } }); ws.getRow(1).height = 22;
  put(1, 7, 10, C.company.replace(/^PT /, 'PT. '), { font: { size: 12, bold: true } });
  String(S.company_address || '').split('\n').forEach((t, i) => put(2 + i, 7, 10, t, { font: { bold: true } }));
  // customer
  let r = 6; D.cust.forEach(([k, v]) => { put(r, 1, 2, k, { font: { bold: true } }); put(r, 3, 3, ':', { font: { bold: true } });
    put(r, 4, 6, v, { font: { bold: true }, wrap: true }); const ln = Math.max(1, Math.ceil(String(v).length / 52) + (String(v).match(/\n/g) || []).length); ws.getRow(r).height = 12.5 * ln; r++; });
  // info grid
  r++; const G = [[1, 2], [3, 4], [5, 6], [7, 7], [8, 8], [9, 10]], GH = ['No. Faktur', 'Tgl. Faktur', 'Due date', 'Pengirim', 'Syarat', 'No. PO'];
  G.forEach(([a, b], i) => { put(r, a, b, GH[i], { font: { bold: true }, h: 'center' }); box(r, a, r, b); put(r + 1, a, b, D.info[i], { h: 'center' }); box(r + 1, a, r + 1, b); });
  r += 2;
  // tabel barang
  const H = [[1, 1, 'No.'], [2, 4, 'Deskripsi Barang'], [5, 6, 'Qty'], [7, 7, 'Harga Satuan'], [8, 8, '% Diskon'], [9, 9, 'Harga Netto'], [10, 10, 'Jumlah']];
  H.forEach(([a, b, t]) => { put(r, a, b, t, { font: { bold: true }, h: 'center' }); box(r, a, r, b); }); r++;
  const top = r, minRows = Math.max(30, 0);
  D.rows.forEach(x => {
    if (x.note) { put(r, 2, 4, x.note, { font: { italic: true }, wrap: true }); r++; return; }
    put(r, 1, 1, x.no, { h: 'center' }); put(r, 2, 4, x.desc, { wrap: true }); put(r, 5, 5, x.qty, { h: 'right' }); put(r, 6, 6, x.uom, { h: 'center' });
    put(r, 7, 7, x.price, { h: 'right', fmt: NUM }); put(r, 8, 8, x.disc ? x.disc / 100 : '-', { h: 'center', fmt: x.disc ? '0.##%' : undefined });
    put(r, 9, 9, x.net, { h: 'right', fmt: NUM }); put(r, 10, 10, x.amt, { h: 'right', fmt: NUM });
    if (String(x.desc).length > 46) ws.getRow(r).height = 12.5 * Math.ceil(String(x.desc).length / 46); r++; });
  while (r - top < minRows) r++;
  [[1, 1], [2, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10]].forEach(([a, b]) => box(top, a, r - 1, b, a === 5 ? 'ltb' : a === 6 ? 'rtb' : 'all'));
  // catatan + ringkasan
  r++; const t0 = r; put(r, 1, 6, S.invoice_footer_note || '', { wrap: true });
  D.tots.forEach(t => { const o = { font: { bold: t.b }, fill: t.hl ? 'FFFFFF00' : undefined }; put(r, 8, 9, t.k, o); put(r, 10, 10, t.v, { ...o, h: 'right', fmt: NUM }); r++; });
  if (D.tots.some(t => /^TOTAL$/.test(t.k))) { const i = D.tots.findIndex(t => /^TOTAL$/.test(t.k)); for (let c = 8; c <= 10; c++) cellAt(t0 + i, c).border = { top: thin }; }
  // tanda tangan + bank
  r += 2; put(r, 5, 7, 'Diterima dalam keadaan baik', { h: 'center' }); put(r, 9, 10, 'Authorized Signature', { h: 'center' });
  const bankR = r + 4, bank = String(S.invoice_bank_note || '').split('\n');
  bank.forEach((t, i) => put(bankR + i, 1, 4, t)); if (bank.length && bank[0]) box(bankR, 1, bankR + bank.length - 1, 4);
  const sig = bankR + Math.max(bank.length, 4) - 2;
  for (const [a, b] of [[5, 7], [9, 10]]) for (let c = a; c <= b; c++) cellAt(sig, c).border = { bottom: { style: 'dotted', color: { argb: 'FF000000' } } };
  put(sig + 1, 5, 7, 'Nama & cap perusahaan', { h: 'center' });
  ws.pageSetup.printArea = `A1:J${sig + 1}`;
  const buf = await wb.xlsx.writeBuffer(), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = name + '.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function exportDoc(fmt, name, X) {
  name = String(name || 'invoice').replace(/[^A-Za-z0-9 ._-]+/g, '-');
  try {
    if (fmt === 'xlsx') return await invXlsx(X.D, X.S, name);
    toast('Menyiapkan ' + fmt.toUpperCase() + '…');
    await loadJs('lib/html2canvas.min.js');
    const box = document.createElement('div'); box.className = 'exp'; box.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;color:#000;color-scheme:light';
    box.innerHTML = document.querySelector('.print-only').innerHTML; box.querySelectorAll('.no-print').forEach(e => e.remove()); box.querySelectorAll('.fk,.tk').forEach(e => e.style.padding = '10mm 12mm 8mm'); document.body.appendChild(box);
    let cv0; try { cv0 = await html2canvas(box, { scale: 2, backgroundColor: '#ffffff' }); } finally { box.remove(); }
    const cv = document.createElement('canvas'); cv.width = cv0.width; cv.height = Math.max(cv0.height, Math.round(cv0.width * 297 / 210));   // kertas A4
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(cv0, 0, 0);
    if (fmt === 'jpg') { const a = document.createElement('a'); a.href = cv.toDataURL('image/jpeg', 0.92); a.download = name + '.jpg'; a.click(); return; }
    await loadJs('lib/jspdf.umd.min.js');
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' }), h = 210 * cv.height / cv.width, img = cv.toDataURL('image/jpeg', 0.95);
    for (let y = 0; y < h - 1; y += 297) { if (y) pdf.addPage(); pdf.addImage(img, 'JPEG', 0, -y, 210, h); }
    pdf.save(name + '.pdf');
  } catch (e) { toast('Export gagal: ' + e.message, 1); }
}
const exportSel = () => `<label style="flex-direction:row;align-items:center;gap:6px">Export <select id="expf"><option value="">pilih…</option><option value="pdf">PDF</option><option value="xlsx">Excel</option><option value="jpg">JPG</option></select></label>`;

async function uploadDoc(file, folder) {
  const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
  const path = `${folder}/${Date.now()}_${safe}`;
  const { error } = await sb.storage.from('dokumen').upload(path, file, { upsert: false });
  if (error) throw error; return path;
}
async function openDoc(path, dlName) {
  const w = dlName ? null : window.open('', '_blank');
  const { data, error } = await sb.storage.from('dokumen').createSignedUrl(path, 600, dlName ? { download: dlName } : undefined);
  if (error) { w?.close(); return toast(errMsg(error), 1); }
  if (dlName) { const a = document.createElement('a'); a.href = data.signedUrl; a.download = dlName; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); return; }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}
window.__openDoc = openDoc;
const docLink = (path, label) => path ? `<a href="javascript:void 0" onclick="__openDoc('${esc(path)}')">${esc(label)}</a>` : '';

// ---- baca xlsx estimator (SheetJS dimuat saat dibutuhkan) ----
async function loadXLSX() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'; s.onload = ok; s.onerror = () => bad(new Error('Gagal memuat pembaca Excel (cek koneksi internet)')); document.head.appendChild(s); });
  return window.XLSX;
}
function parseEstimator(XLSX, wb) {
  // Format estimator RKU: baris judul seksi ("A. PANEL"), kolom No, Description, Brand, Part No, Qty, Unit, List Price, Factor, Disc%,
  // Final Unit Price (= modal/unit), Total Price (= modal), Sell Price (= harga jual TOTAL per baris), Remarks.
  // Tanpa kolom Sell Price: Final Unit Price dianggap harga jual, modal = final / factor.
  const out = [], multi = wb.SheetNames.length > 1;
  const low = v => String(v ?? '').trim().toLowerCase();
  const n = v => { if (typeof v === 'number') return v; const t = String(v ?? '').replace(/[^\d,.-]/g, ''); if (!t) return NaN; return Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')); };
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
    let h = -1, col = {};
    for (let r = 0; r < Math.min(rows.length, 30) && h < 0; r++) {
      const c = {}; rows[r].forEach((v, i) => {
        const t = low(v); if (!t) return;
        if (c.qty == null && /^(qty|quantity|jumlah|vol(ume)?|q'ty)\b/.test(t)) c.qty = i;
        else if (c.sell == null && /(sell|jual)/.test(t)) { c.sell = i; c.sellUnit = /(unit|satuan)/.test(t); }
        else if (c.final == null && /final/.test(t)) c.final = i;
        else if (c.list == null && /(list|pricelist|harga list)/.test(t)) c.list = i;
        else if (c.total == null && /total/.test(t)) c.total = i;
        else if (c.price2 == null && /(unit price|harga satuan|^harga$|^price$)/.test(t)) c.price2 = i;
        else if (c.factor == null && /fa[ck]tor/.test(t)) c.factor = i;
        else if (c.disc == null && /disc|diskon/.test(t)) c.disc = i;
        else if (c.part == null && /(part ?no|part ?number|kode|catalog|cat\.? ?no|type no)/.test(t)) c.part = i;
        else if (c.brand == null && /(brand|merk|merek)/.test(t)) c.brand = i;
        else if (c.uom == null && /^(unit|sat|satuan|uom)$/.test(t)) c.uom = i;
        else if (c.remarks == null && /(remark|keterangan|catatan|note)/.test(t)) c.remarks = i;
        else if (c.panel == null && /^panel/.test(t)) c.panel = i;
        else if (c.no == null && /^(no|no\.|#)$/.test(t)) c.no = i;
        else if (c.desc == null && /(description|deskripsi|uraian|nama barang|^item|material|^type|^tipe)/.test(t)) c.desc = i;
      });
      if (c.qty != null && c.desc != null && [c.final, c.price2, c.total, c.list, c.sell].some(x => x != null)) { h = r; col = c; }
    }
    if (h < 0) continue;
    let section = multi ? name : '';
    for (const row of rows.slice(h + 1)) {
      const desc = String(row[col.desc] ?? '').trim(), qty = n(row[col.qty]);
      const first = String(row[col.no ?? 0] ?? '').trim();
      if (!desc && first && isNaN(Number(first))) { section = (multi ? name + ' — ' : '') + first.replace(/^[A-Z]\.\s*/, ''); continue; }   // judul seksi "A. PANEL"
      if (!desc || !(qty > 0) || /^(sub ?total|total|grand total|ppn|jumlah)\b/i.test(desc)) continue;
      const list = col.list != null ? n(row[col.list]) : NaN, fac = col.factor != null ? n(row[col.factor]) : NaN;
      let disc = col.disc != null ? n(row[col.disc]) : NaN; if (disc > 1) disc /= 100;
      let fin = col.final != null ? n(row[col.final]) : col.price2 != null ? n(row[col.price2]) : NaN;
      if (!(fin >= 0) && list >= 0) fin = list * (fac > 0 ? fac : 1) * (1 - (disc >= 0 ? disc : 0));
      if (!(fin >= 0) && col.total != null) fin = n(row[col.total]) / qty;
      if (!(fin >= 0)) fin = 0;
      let price, cost;
      if (col.sell != null) { const sv = n(row[col.sell]); price = sv >= 0 ? (col.sellUnit ? sv : sv / qty) : 0; cost = fin; }
      else { price = fin; cost = fac > 0 ? fin / fac : null; }
      const rm = col.remarks != null ? String(row[col.remarks] ?? '').trim() : '';
      out.push({ section: col.panel != null && row[col.panel] ? String(row[col.panel]).trim() : section, description: desc,
        brand: col.brand != null ? String(row[col.brand] ?? '').trim() : '', part_no: col.part != null ? String(row[col.part] ?? '').trim() : '',
        uom: col.uom != null ? String(row[col.uom] ?? '').trim() : '', qty: r2(qty * 1000) / 1000,
        price: r2(price), unit_cost: cost != null ? r2(cost) : null, remarks: rm, tbq: /\bTBQ\b/i.test(rm) || !(price > 0) });
    }
  }
  return out;
}

// ---- daftar penawaran ----
async function viewQuotations() {
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Penawaran</h1><a class="btn" href="#estimasi" id="estbtn">Estimasi masuk</a>${can('sales', 'finance') ? '<a class="btn" href="#po-cust">PO customer</a>' : ''}${can('sales', 'finance', 'penawaran') ? '<a class="btn pri" href="#penawaran-baru">+ Penawaran baru</a>' : ''}</div>
  <div class="bar"><input id="q" type="search" placeholder="No. / customer / proyek / sales" style="flex:1">
  <select id="st"><option value="act">Draft + terkirim</option><option value="">Semua</option><option value="won">Jadi PO</option><option value="lost">Kalah</option></select></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>No. penawaran</th><th>Tanggal</th><th>Customer / proyek</th><th>Sales</th><th class="num">Total</th><th class="num">Margin</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div><p class="muted" id="cnt"></p>`;
  let h;
  const load = async () => {
    let q = sb.from('v_quotation_list').select('*').order('quo_date', { ascending: false }).order('id', { ascending: false }).limit(300);
    const st = $('#st').value; if (st === 'act') q = q.in('status', ['draft', 'sent']); else if (st) q = q.eq('status', st);
    const t = $('#q').value.trim().replace(/[,()%]/g, ' '); if (t) q = q.or(`quo_no.ilike.%${t}%,customer.ilike.%${t}%,project_name.ilike.%${t}%,sales_name.ilike.%${t}%`);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => `<tr class="click" data-i="${r.id}"><td><b>${esc(r.quo_no)}</b></td><td>${fdate(r.quo_date)}</td><td>${esc(r.customer)}${r.project_name ? `<br><small class="muted">${esc(r.project_name)}</small>` : ''}</td><td>${esc(r.sales_name || '')}</td><td class="num">${rp(r.total)}</td><td class="num">${r.margin_pct != null ? fnum(r.margin_pct) + '%' : ''}</td><td><span class="pill p-${r.status === 'won' ? 'paid' : r.status === 'lost' ? 'void' : 'open'}">${QST[r.status]}</span></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada penawaran</td></tr>';
    $('#cnt').textContent = `${data.length} penawaran`;
  };
  $('#q').addEventListener('input', () => { if ($('#q').value.trim() && $('#st').value === 'act') $('#st').value = ''; clearTimeout(h); h = setTimeout(load, 300); });
  $('#st').addEventListener('change', load);
  sb.from('estimate').select('id', { count: 'exact', head: true }).eq('status', 'baru').then(({ count }) => { if (count) $('#estbtn').innerHTML = `Estimasi masuk <span class="pill p-late" style="margin-left:6px">${count} baru</span>`; });
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = '#penawaran-' + tr.dataset.i; });
  load();
}

// ---- form penawaran (baru / edit) ----
async function viewQuotationForm(editId, estId) {
  if (!can('sales', 'finance', 'penawaran')) return deny('membuat penawaran');
  app.innerHTML = `<h1 id="ttl">Penawaran baru</h1><form id="f" class="card" autocomplete="off">
  <div class="grid2">
    <label>Customer<div class="ac"><input id="cust" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
    <label>Up. (attn)<input id="attn" placeholder="nama penerima di customer"></label>
    <label>Tanggal<input id="d" type="date" value="${today()}" required></label>
    <label>Berlaku sampai<input id="vu" type="date" value="${addDays(today(), 14)}"></label>
    <label>Nama proyek<input id="proj" list="projlist"><datalist id="projlist"></datalist></label>
    <label>Sales<input id="sales" list="saleslist" value="${esc(can0('sales') || can0('penawaran') ? (me.full_name || me.username) : '')}"><datalist id="saleslist"></datalist></label>
  </div>
  <p style="margin:8px 0" class="bar"><button type="button" id="newc">+ Customer baru</button>
    <label class="btn" style="cursor:pointer">📥 Impor dari Excel estimator<input type="file" id="xl" accept=".xlsx,.xls" hidden></label>${editId ? '<label class="btn pri" style="cursor:pointer" title="Semua baris diganti isi file; versi lama disimpan di riwayat revisi">🔁 Upload revisi xlsx (ganti semua baris)<input type="file" id="xr" accept=".xlsx,.xls" hidden></label>' : ''}<span id="xlinfo" class="muted"></span></p>
  ${editId ? '<p style="margin:0 0 8px"><label><span><input type="checkbox" id="newrev" style="min-height:auto"> Simpan sebagai <b>revisi baru</b> (versi sekarang disimpan di riwayat, nomor Rev naik)</span></label></p>' : ''}
  <h2>Rincian</h2>
  <div class="scroll"><table class="lines"><thead><tr><th style="min-width:120px">Panel / grup</th><th style="min-width:200px">Item stok (opsional)</th><th style="min-width:240px">Deskripsi</th><th style="min-width:90px">Merk</th><th class="num">Qty</th><th class="num">HPP/unit</th><th class="num">Harga/unit</th><th class="num">Jumlah</th><th class="num">Margin</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
  <p><button type="button" id="add">+ Baris</button></p>
  <div class="grid2"><div>
    <label><span><input type="checkbox" id="ppn" checked style="min-height:auto"> Kena PPN 11%</span></label>
    <label>Diskon (Rp)<input id="disc" inputmode="numeric" value="0"></label>
    <label>Syarat & ketentuan<textarea id="terms" rows="3">Harga belum termasuk PPN 11%.\nPembayaran: 30 hari setelah barang diterima.\nPengiriman: sesuai kesepakatan.</textarea></label>
    <label>Catatan internal<textarea id="memo" rows="2"></textarea></label></div>
    <div class="tot" id="tot"></div></div>
  <p class="right"><button class="pri" id="save">Simpan penawaran</button></p></form><div id="dlg"></div>`;
  const tb = $('#ln'); let srcFile = null, estimateId = null;
  const addLine = (pre = {}) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input class="sec"></td><td><div class="ac"><input class="it" placeholder="SKU"></div></td><td><input class="ds"></td><td><input class="br"></td>
      <td><input class="q num" inputmode="decimal" value="1" style="width:70px"></td><td><input class="c num" inputmode="numeric" value="0" style="width:110px"></td>
      <td><input class="p num" inputmode="numeric" value="0" style="width:120px"></td><td class="num am">0</td><td class="num mg"></td><td><button type="button" class="danger rm" aria-label="hapus baris">✕</button></td>`;
    tb.appendChild(tr);
    autocomplete($('.it', tr), items, x => ({ main: x.sku, sub: `${x.description || ''} · stok ${rp(x.qty_on_hand)} · HPP ${rp(x.avg_cost)}`, text: x.sku + ' ' + (x.description || '') }), x => {
      if (!$('.ds', tr).value) $('.ds', tr).value = x.description || x.sku;
      if (x.avg_cost > 0) $('.c', tr).value = rp(r2(x.avg_cost)); if (x.sales_price > 0 && !num($('.p', tr).value)) $('.p', tr).value = rp(x.sales_price); calc(); });
    $('.sec', tr).value = pre.section || ''; $('.ds', tr).value = pre.description || ''; $('.br', tr).value = pre.brand || '';
    if (pre.item_id) { $('.it', tr).dataset.id = pre.item_id; $('.it', tr).value = pre.sku || ''; }
    if (pre.qty != null) $('.q', tr).value = String(Number(pre.qty)).replace('.', ',');
    if (pre.unit_cost != null) $('.c', tr).value = rp(pre.unit_cost); if (pre.price != null) $('.p', tr).value = rp(pre.price);
    tr.dataset.uom = pre.uom || ''; tr.dataset.rm = pre.remarks || ''; tr.dataset.pn = pre.part_no || '';
    if (pre.tbq) tr.style.background = '#fde8e8'; if (pre.part_no) $('.br', tr).title = 'Part no: ' + pre.part_no;
    $('.rm', tr).onclick = () => { tr.remove(); calc(); }; tr.addEventListener('input', calc);
  };
  const calc = () => {
    let sub = 0, cost = 0;
    [...tb.rows].forEach(r => { const q = num($('.q', r).value.replace('.', ',')), a = r2(q * num($('.p', r).value)), c = r2(q * num($('.c', r).value));
      $('.am', r).textContent = rp(a); $('.mg', r).textContent = a > 0 ? fnum((a - c) / a * 100) + '%' : ''; sub += a; cost += c; });
    const disc = num($('#disc').value), base = sub - disc, ppn = $('#ppn').checked ? r2(base * 0.11) : 0;
    $('#tot').innerHTML = `<div><span>Subtotal</span><span class="num">${rp(sub)}</span></div><div><span>Diskon</span><span class="num">-${rp(disc)}</span></div><div><span>PPN 11%</span><span class="num">${rp(ppn)}</span></div><div class="g"><span>Total</span><span class="num">Rp ${rp(base + ppn)}</span></div>
      <div class="muted"><span>Total HPP</span><span class="num">${rp(cost)}</span></div><div class="muted"><span>Margin</span><span class="num">${rp(base - cost)} (${base > 0 ? fnum((base - cost) / base * 100) : 0}%)</span></div>`;
  };
  if (editId) {
    const [{ data: q, error }, { data: ls }] = await Promise.all([sb.from('quotation').select('*').eq('id', editId).single(),
      sb.from('quotation_line').select('*,item:item_id(sku)').eq('quotation_id', editId).order('line_no')]);
    if (error) return toast(errMsg(error), 1);
    if (!['draft', 'sent'].includes(q.status)) { app.innerHTML = '<p class="pad">Penawaran ini sudah jadi PO / kalah dan tidak bisa diubah.</p>'; return; }
    const c = (await customers()).find(x => x.id === q.customer_id);
    $('#ttl').textContent = 'Edit penawaran ' + q.quo_no; $('#cust').value = c ? c.name : ''; $('#cust').dataset.id = q.customer_id;
    $('#attn').value = q.attn || ''; $('#d').value = q.quo_date; $('#vu').value = q.valid_until || ''; $('#proj').value = q.project_name || ''; $('#sales').value = q.sales_name || '';
    $('#ppn').checked = q.with_ppn; $('#disc').value = rp(q.discount); $('#terms').value = q.terms || ''; $('#memo').value = q.memo || '';
    (ls || []).forEach(l => addLine({ ...l, sku: l.item?.sku })); $('#save').textContent = 'Simpan perubahan';
  } else addLine();
  calc(); fillProjects();
  $('#add').onclick = () => addLine(); ['ppn', 'disc'].forEach(i => $('#' + i).addEventListener('input', calc));
  autocomplete($('#cust'), customers, x => ({ main: x.name, sub: x.address || '', text: x.name + ' ' + (x.company || '') }), () => {},
    t => customerDialog(c => { $('#cust').value = c.name; $('#cust').dataset.id = c.id; }, t));
  $('#newc').onclick = () => customerDialog(c => { $('#cust').value = c.name; $('#cust').dataset.id = c.id; });
  const importFile = async (file, asSource = true, replace = false) => {
    try {
      $('#xlinfo').textContent = 'Membaca file…';
      const XLSX = await loadXLSX(); const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = parseEstimator(XLSX, wb);
      if (!rows.length) { $('#xlinfo').textContent = ''; return toast('Tidak menemukan tabel BOM (butuh kolom Deskripsi, Qty dan Harga/Total)', 1); }
      const its = await items(), bySku = new Map(), byDesc = new Map();
      its.forEach(x => { bySku.set(x.sku.toLowerCase(), x); if (x.description) byDesc.set(x.description.toLowerCase(), x); });
      [...tb.rows].forEach(r => { if (replace || (!$('.ds', r).value && !$('.it', r).dataset.id)) r.remove(); });
      if (replace && $('#newrev')) $('#newrev').checked = true;
      let match = 0;
      const skuList = its.map(x => [x.sku.toLowerCase(), x]);
      const find = r => { const k = r.description.toLowerCase(), pn = (r.part_no || '').toLowerCase(), br = (r.brand || '').toLowerCase();
        let x = bySku.get(k) || byDesc.get(k); if (x || pn.length < 4 || pn === '-') return x;
        x = bySku.get(pn) || bySku.get(br + ' ' + pn); if (x) return x;
        const hit = skuList.filter(([s]) => s.endsWith(' ' + pn) || s.replace(/[\s-]/g, '') === pn.replace(/[\s-]/g, '')); return hit.length === 1 ? hit[0][1] : null; };
      rows.forEach(r => { const x = find(r);
        if (x) { match++; r.item_id = x.id; r.sku = x.sku; if (r.unit_cost == null && x.avg_cost > 0) r.unit_cost = r2(x.avg_cost); }
        addLine(r); });
      calc(); if (asSource) srcFile = file;
      const tbq = rows.filter(r => r.tbq).length;
      $('#xlinfo').innerHTML = (replace ? `<b>Revisi dari ${esc(file.name)}:</b> ` : '') + `${rows.length} baris diimpor, ${match} cocok dengan item stok.` + (tbq ? ` <b style="color:var(--bad)">${tbq} baris TBQ / harga 0 (ditandai merah) — isi harganya dulu.</b>` : '');
    } catch (err) { $('#xlinfo').textContent = ''; toast(errMsg(err), 1); }
  };
  $('#xl').addEventListener('change', async e => { const f = e.target.files[0]; if (f) await importFile(f); e.target.value = ''; });
  if (editId) {
    $('#xr').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = '';
      if (f && confirm(`Ganti SEMUA baris penawaran dengan isi "${f.name}"?\nVersi sekarang tetap tersimpan di riwayat revisi setelah Anda klik Simpan.`)) await importFile(f, true, true); });
    if (window.__revFile) { const f = window.__revFile; window.__revFile = null; await importFile(f, true, true); }
  }
  if (estId && !editId && window.__revFile) { const f = window.__revFile; window.__revFile = null; setTimeout(() => importFile(f, true, true), 0); }
  if (estId && !editId) {
    const { data: es, error: ee } = await sb.from('v_estimate_list').select('*').eq('id', estId).single();
    if (ee) return toast(errMsg(ee), 1);
    estimateId = estId;
    if (es.customer_id) { const c = (await customers()).find(x => x.id === es.customer_id); if (c) { $('#cust').value = c.name; $('#cust').dataset.id = c.id; } }
    else if (es.customer) { const c = (await customers()).find(x => x.name.toLowerCase() === es.customer.trim().toLowerCase());
      if (c) { $('#cust').value = c.name; $('#cust').dataset.id = c.id; }
      else { $('#cust').value = es.customer; $('#newc').insertAdjacentHTML('afterend', ` <span class="muted" id="nch">Customer "${esc(es.customer)}" belum ada di daftar →</span> <button type="button" class="pri" id="mkc">Buat customer "${esc(es.customer)}"</button>`);
        $('#mkc').onclick = () => customerDialog(c2 => { $('#cust').value = c2.name; $('#cust').dataset.id = c2.id; $('#mkc').remove(); $('#nch').remove(); }, es.customer); } }
    if (es.project_name) $('#proj').value = es.project_name; if (es.assigned_to) $('#sales').value = es.assigned_to;
    $('#ttl').textContent = 'Penawaran dari estimasi: ' + es.title;
    $('#ttl').insertAdjacentHTML('afterend', `<div class="card" style="margin-bottom:12px">Estimasi dari ${esc(es.created_by_name || '-')}${es.customer && !es.customer_id ? ` · customer: <b>${esc(es.customer)}</b> (pilih/buat di bawah)` : ''}${es.note ? `<br>Catatan: ${esc(es.note)}` : ''}
      <p class="bar" style="margin:8px 0 0"><button type="button" class="pri" id="impEst">Impor file estimasi asli (${esc(es.file_name || 'xlsx')})</button> <span class="muted">atau pakai tombol "Impor dari Excel estimator" untuk file hasil olahan Anda</span></p></div>`);
    $('#impEst').onclick = async () => {
      const { data: blob, error: de } = await sb.storage.from('dokumen').download(es.file_path); if (de) return toast(errMsg(de), 1);
      await importFile(new File([blob], es.file_name || 'estimasi.xlsx'), false); };
  }
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const cid = +$('#cust').dataset.id; if (!cid) return toast('Pilih customer dari daftar — kalau belum ada, klik "+ Customer baru"', 1);
    const lines = [...tb.rows].map(r => ({ section: $('.sec', r).value.trim(), item_id: $('.it', r).dataset.id ? +$('.it', r).dataset.id : null, description: $('.ds', r).value.trim(),
      brand: $('.br', r).value.trim(), part_no: r.dataset.pn, qty: num($('.q', r).value.replace('.', ',')), unit_cost: num($('.c', r).value), price: num($('.p', r).value), uom: r.dataset.uom, remarks: r.dataset.rm }))
      .filter(l => l.description || l.item_id);
    if (!lines.length) return toast('Isi minimal satu baris', 1);
    if (lines.some(l => !(l.qty > 0))) return toast('Qty harus lebih dari 0', 1);
    $('#save').disabled = true;
    try {
      const source_file = srcFile ? await uploadDoc(srcFile, 'penawaran/estimasi') : null;
      const { data, error } = await sb.rpc('save_quotation', { p_id: editId || null, p_lines: lines, p_head: { customer_id: cid, quo_date: $('#d').value, valid_until: $('#vu').value || null,
        attn: $('#attn').value, project_name: $('#proj').value, sales_name: $('#sales').value, with_ppn: $('#ppn').checked, discount: num($('#disc').value), terms: $('#terms').value, memo: $('#memo').value, source_file, estimate_id: estimateId, new_revision: !!$('#newrev')?.checked } });
      if (error) throw error;
      cache.proj = null; cache.sales = null; toast('Penawaran tersimpan'); location.hash = '#penawaran-' + data;
    } catch (err) { toast('Gagal: ' + errMsg(err), 1); } finally { $('#save') && ($('#save').disabled = false); }
  });
}

// ---- detail penawaran (+ cetak) ----
async function viewQuotation(id) {
  const [{ data: q, error }, { data: ls }] = await Promise.all([sb.from('v_quotation_list').select('*').eq('id', id).single(),
    sb.from('quotation_line').select('*').eq('quotation_id', id).order('line_no')]);
  if (error) return toast(errMsg(error), 1);
  const [{ data: c }, { data: qq }] = await Promise.all([sb.from('contact').select('name,address').eq('id', q.customer_id).single(), sb.from('quotation').select('attn,terms,memo').eq('id', id).single()]);
  const open = ['draft', 'sent'].includes(q.status), mine = can('sales', 'finance', 'penawaran'), poOk = can('sales', 'finance');
  const groups = []; (ls || []).forEach(l => { const g = l.section || ''; let x = groups.find(y => y.name === g); if (!x) groups.push(x = { name: g, rows: [] }); x.rows.push(l); });
  let no = 0;
  app.innerHTML = `<div class="bar no-print"><button onclick="history.back()">← Kembali</button><button onclick="window.print()">Cetak</button><label style="flex-direction:row;align-items:center;gap:6px">Format cetak <select id="pm"><option value="qty">Rincian qty, harga total per panel (tanpa harga satuan)</option><option value="panel">1 baris per panel (ringkas)</option><option value="full">Lengkap dengan harga satuan</option></select></label>
    ${open && mine ? `<a class="btn" href="#penawaran-edit-${id}">Edit</a><label class="btn" style="cursor:pointer" title="Upload xlsx revisi (mis. hasil modifikasi Suhendra): semua baris diganti, versi lama masuk riwayat">🔁 Upload revisi (xlsx)<input type="file" id="qrev" accept=".xlsx,.xls" hidden></label><label class="btn" style="cursor:pointer">📎 Upload penawaran final (PDF)<input type="file" id="qf" accept=".pdf,.xlsx" hidden></label>
      ${poOk ? `<a class="btn pri" href="#po-cust-baru-${id}">PO customer masuk</a>` : ''}<button class="danger" id="lost">Tandai kalah</button>` : ''}
    ${q.po_id && poOk ? `<a class="btn pri" href="#po-cust-${q.po_id}">Lihat PO customer</a>` : ''}</div>
  <div class="card no-print" style="margin-bottom:12px"><b>Status:</b> <span class="pill p-${q.status === 'won' ? 'paid' : q.status === 'lost' ? 'void' : 'open'}">${QST[q.status]}</span>
    &nbsp; <b>HPP</b> Rp ${rp(q.cost_total)} · <b>Margin</b> Rp ${rp(q.subtotal - q.discount - q.cost_total)} (${q.margin_pct != null ? fnum(q.margin_pct) : 0}%)
    ${q.source_file ? ` · ${docLink(q.source_file, 'File estimasi (xlsx)')}` : ''}${q.quote_file ? ` · ${docLink(q.quote_file, 'Penawaran final')}` : ''}
    ${qq?.memo ? `<div class="muted">Catatan internal: ${esc(qq.memo)}</div>` : ''}</div>
  <div class="card"><div class="print-only"><b style="font-size:18px">${esc(C.company)}</b></div>
  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px">
    <div><h1 style="margin:0">PENAWARAN HARGA</h1><div style="font-size:18px;font-weight:600">${esc(q.quo_no)}${q.revision ? ` Rev.${q.revision}` : ''}</div></div>
    <div><div class="muted">Kepada</div><b>${esc(c?.name)}</b>${qq?.attn ? `<div>Up. ${esc(qq.attn)}</div>` : ''}<div style="white-space:pre-line">${esc(c?.address || '')}</div></div>
    <div><div>Tanggal: <b>${fdate(q.quo_date)}</b></div>${q.valid_until ? `<div>Berlaku s/d: <b>${fdate(q.valid_until)}</b></div>` : ''}${q.project_name ? `<div>Proyek: <b>${esc(q.project_name)}</b></div>` : ''}${q.sales_name ? `<div>Sales: <b>${esc(q.sales_name)}</b></div>` : ''}</div></div>
  <div class="scroll" style="margin-top:16px" id="qfull" hidden><table><thead><tr><th>#</th><th>Deskripsi</th><th>Merk / part no</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>
  ${groups.map(g => `${g.name ? `<tr><td colspan="6" style="background:var(--pri2)"><b>${esc(g.name)}</b></td></tr>` : ''}${g.rows.map(l => `<tr><td>${++no}</td><td>${esc(l.description)}${l.remarks ? `<br><small class="muted no-print" title="catatan internal, tidak ikut tercetak">${esc(l.remarks)}</small>` : ''}</td><td>${esc(l.brand || '')}${l.part_no ? `<br><small class="muted">${esc(l.part_no)}</small>` : ''}</td><td class="num">${fnum(l.qty)} ${esc(l.uom || '')}</td><td class="num">${rp(l.price)}</td><td class="num">${rp(l.amount)}</td></tr>`).join('')}
    ${g.name && groups.length > 1 ? `<tr><td colspan="5" class="right"><i>Subtotal ${esc(g.name)}</i></td><td class="num"><i>${rp(g.rows.reduce((s, l) => s + Number(l.amount), 0))}</i></td></tr>` : ''}`).join('')}
  </tbody></table></div>
  <div class="scroll" style="margin-top:16px" id="qsum" hidden><table><thead><tr><th>#</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>
  ${(() => { let k = 0; return groups.map(g => g.name ? `<tr><td>${++k}</td><td><b>${esc(g.name)}</b><br><small class="muted">lengkap sesuai spesifikasi (${g.rows.length} item)</small></td><td class="num">1 unit</td><td class="num">${rp(g.rows.reduce((t, l) => t + Number(l.amount), 0))}</td><td class="num">${rp(g.rows.reduce((t, l) => t + Number(l.amount), 0))}</td></tr>`
      : g.rows.map(l => `<tr><td>${++k}</td><td>${esc(l.description)}</td><td class="num">${fnum(l.qty)} ${esc(l.uom || '')}</td><td class="num">${rp(l.price)}</td><td class="num">${rp(l.amount)}</td></tr>`).join('')).join(''); })()}
  </tbody></table></div>
  <div class="scroll" style="margin-top:16px" id="qqty" hidden><table><thead><tr><th>#</th><th>Deskripsi</th><th>Merk / part no</th><th class="num">Qty</th></tr></thead><tbody>
  ${(() => { let k = 0; return groups.map(g => `${g.name ? `<tr><td colspan="4" style="background:var(--pri2)"><b>${esc(g.name)}</b></td></tr>` : ''}${g.rows.map(l => `<tr><td>${++k}</td><td>${esc(l.description)}${l.remarks ? `<br><small class="muted no-print">${esc(l.remarks)}</small>` : ''}</td><td>${esc(l.brand || '')}${l.part_no ? `<br><small class="muted">${esc(l.part_no)}</small>` : ''}</td><td class="num">${fnum(l.qty)} ${esc(l.uom || '')}</td></tr>`).join('')}
    ${g.name ? `<tr><td colspan="3" class="right"><b>Harga ${esc(g.name)}</b></td><td class="num"><b>Rp ${rp(g.rows.reduce((t, l) => t + Number(l.amount), 0))}</b></td></tr>` : ''}`).join(''); })()}
  </tbody></table></div>
  <div class="tot" style="margin-top:12px"><div><span>Subtotal</span><span class="num">${rp(q.subtotal)}</span></div>${Number(q.discount) ? `<div><span>Diskon</span><span class="num">-${rp(q.discount)}</span></div>` : ''}<div><span>PPN</span><span class="num">${rp(q.ppn)}</span></div><div class="g"><span>Total</span><span class="num">Rp ${rp(q.total)}</span></div></div>
  ${qq?.terms ? `<div style="margin-top:12px;white-space:pre-line"><b>Syarat & ketentuan</b>\n${esc(qq.terms)}</div>` : ''}</div>`;
  const showPm = m => { $('#qfull').hidden = m !== 'full'; $('#qsum').hidden = m !== 'panel'; $('#qqty').hidden = m !== 'qty'; };
  $('#pm').value = q.print_mode || 'qty'; showPm($('#pm').value);
  $('#pm').addEventListener('change', async () => { showPm($('#pm').value);
    if (mine) { const { error } = await sb.rpc('set_quotation_print_mode', { p_id: id, p_mode: $('#pm').value }); if (error) toast(errMsg(error), 1); } });
  $('#qrev')?.addEventListener('change', e => { const f = e.target.files[0]; if (!f) return;
    if (!confirm(`Upload revisi "${f.name}"?\nSemua baris akan diganti isi file ini. Versi sekarang (Rev.${q.revision || 0}) disimpan di riwayat.\nAnda akan dibawa ke form untuk cek lalu Simpan.`)) { e.target.value = ''; return; }
    window.__revFile = f; location.hash = '#penawaran-edit-' + id; });
  sb.from('quotation_rev').select('rev,quote_file,source_file,subtotal,total,cost_total,replaced_at,lines').eq('quotation_id', id).order('rev', { ascending: false }).then(({ data: rv }) => {
    if (!rv?.length) return;
    const box = document.createElement('div'); box.className = 'card no-print'; box.style.marginTop = '12px';
    box.innerHTML = `<h2 style="margin-top:0">Riwayat revisi</h2><div class="scroll"><table><thead><tr><th>Rev</th><th>Diganti</th><th class="num">Baris</th><th class="num">Total</th><th class="num">HPP</th><th>File</th></tr></thead><tbody>
      <tr style="background:var(--pri2)"><td><b>Rev.${q.revision} (sekarang)</b></td><td></td><td class="num">${(ls || []).length}</td><td class="num">${rp(q.total)}</td><td class="num">${rp(q.cost_total)}</td><td>${q.source_file ? docLink(q.source_file, 'xlsx') : ''}${q.quote_file ? ' · ' + docLink(q.quote_file, 'final') : ''}</td></tr>
      ${rv.map(r => `<tr><td>Rev.${r.rev}</td><td>${new Date(r.replaced_at).toLocaleString('id-ID')}</td><td class="num">${(r.lines || []).length}</td><td class="num">${rp(r.total)}</td><td class="num">${rp(r.cost_total)}</td><td>${r.source_file ? docLink(r.source_file, 'xlsx') : ''}${r.quote_file ? ' · ' + docLink(r.quote_file, 'final') : ''}</td></tr>`).join('')}</tbody></table></div>`;
    app.appendChild(box);
  });
  $('#qf')?.addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
    try { const path = await uploadDoc(f, 'penawaran/final'); const { error } = await sb.rpc('set_quotation_status', { p_id: id, p_status: 'sent', p_quote_file: path });
      if (error) throw error; toast('Penawaran final terupload, status Terkirim'); viewQuotation(id); } catch (err) { toast('Gagal: ' + errMsg(err), 1); } });
  $('#lost')?.addEventListener('click', async () => { const r = prompt('Alasan kalah / batal?'); if (!r) return;
    const { error } = await sb.rpc('set_quotation_status', { p_id: id, p_status: 'lost', p_reason: r }); if (error) return toast(errMsg(error), 1); viewQuotation(id); });
}

// ---- PO customer masuk: isi dibantu dari penawaran, cek selisih ----
async function viewCustomerPOForm(quoId) {
  if (!can('sales', 'finance')) return deny('mencatat PO customer');
  const [{ data: q, error }, { data: ls }] = await Promise.all([sb.from('v_quotation_list').select('*').eq('id', quoId).single(),
    sb.from('quotation_line').select('*').eq('quotation_id', quoId).order('line_no')]);
  if (error) return toast(errMsg(error), 1);
  if (!['draft', 'sent'].includes(q.status)) { app.innerHTML = '<p class="pad">Penawaran ini sudah jadi PO / kalah.</p>'; return; }
  app.innerHTML = `<h1>PO customer untuk ${esc(q.quo_no)}</h1><form id="f" class="card" autocomplete="off">
  <p class="muted" style="margin-top:0">${esc(q.customer)}${q.project_name ? ' · ' + esc(q.project_name) : ''}. Baris sudah diisi dari penawaran — <b>ubah qty/harga sesuai yang tertulis di PDF PO</b>, hapus yang tidak dipesan, tambah yang tidak ada di penawaran. Selisih ditandai kuning.</p>
  <div class="grid2"><label>No. PO customer<input id="pono" required></label><label>Tanggal PO<input id="pod" type="date" value="${today()}" required></label>
  <label>File PO (PDF / foto)<input id="pof" type="file" accept=".pdf,image/*" required></label><label>Catatan<input id="memo"></label></div>
  <div class="scroll" style="margin-top:12px"><table class="lines"><thead><tr><th>Deskripsi</th><th class="num">Qty penawaran</th><th class="num">Qty PO</th><th class="num">Harga penawaran</th><th class="num">Harga PO</th><th class="num">Jumlah PO</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
  <p class="bar"><button type="button" id="add">+ Baris tambahan (tidak ada di penawaran)</button><button type="button" id="mode">Ubah ke 1 baris per panel</button></p>
  <div class="grid2"><div><label><span><input type="checkbox" id="ppn" ${q.ppn > 0 ? 'checked' : ''} style="min-height:auto"> PO kena PPN 11%</span></label><label>Diskon di PO (Rp)<input id="disc" inputmode="numeric" value="${rp(q.discount)}"></label></div><div class="tot" id="tot"></div></div>
  <p class="right"><button class="pri" id="save">Simpan & cek PO</button></p></form>`;
  const tb = $('#ln');
  const addLine = l => { const tr = document.createElement('tr'); if (l) tr.dataset.ql = l.id;
    tr.innerHTML = `<td>${l ? esc(l.description) + (l.section ? `<br><small class="muted">${esc(l.section)}</small>` : '') : '<input class="ds" placeholder="deskripsi">'}</td><td class="num">${l ? fnum(l.qty) : '-'}</td><td><input class="q num" inputmode="decimal" style="width:80px" value="${l ? String(Number(l.qty)).replace('.', ',') : 1}"></td>
      <td class="num">${l ? rp(l.price) : '-'}</td><td><input class="p num" inputmode="numeric" style="width:130px" value="${l ? rp(l.price) : 0}"></td><td class="num am"></td><td><button type="button" class="danger rm" aria-label="hapus baris">✕</button></td>`;
    tr._q = l; tb.appendChild(tr); $('.rm', tr).onclick = () => { tr.remove(); calc(); }; tr.addEventListener('input', calc); };
  const addSec = g => { const tr = document.createElement('tr'); tr._s = g;
    tr.innerHTML = `<td><input class="ds" value="${esc(g.name)}"><br><small class="muted">${g.n} komponen di penawaran — rincian ikut ke invoice untuk stok</small></td><td class="num">1</td><td><input class="q num" inputmode="decimal" style="width:80px" value="1"></td>
      <td class="num">${rp(g.sum)}</td><td><input class="p num" inputmode="numeric" style="width:130px" value="${rp(g.sum)}"></td><td class="num am"></td><td><button type="button" class="danger rm" aria-label="hapus baris">✕</button></td>`;
    tb.appendChild(tr); $('.rm', tr).onclick = () => { tr.remove(); calc(); }; tr.addEventListener('input', calc); };
  const groups = []; (ls || []).forEach(l => { if (!l.section) return; let g = groups.find(x => x.name === l.section); if (!g) groups.push(g = { name: l.section, sum: 0, n: 0 }); g.sum += Number(l.amount); g.n++; });
  let perPanel = false;
  const build = () => { tb.innerHTML = ''; if (perPanel) { groups.forEach(addSec); (ls || []).filter(l => !l.section).forEach(addLine); } else (ls || []).forEach(addLine);
    $('#mode').textContent = perPanel ? 'Ubah ke rincian per komponen' : 'Ubah ke 1 baris per panel'; calc(); };
  const calc = () => { let sub = 0;
    [...tb.rows].forEach(r => { const qy = num($('.q', r).value.replace('.', ',')), p = num($('.p', r).value), a = r2(qy * p); sub += a; $('.am', r).textContent = rp(a);
      const diff = r._s ? (qy !== 1 || p !== r2(r._s.sum)) : (!r._q || qy !== Number(r._q.qty) || p !== Number(r._q.price)); r.style.background = diff ? '#fff6d6' : ''; });
    const disc = num($('#disc').value), base = sub - disc, ppn = $('#ppn').checked ? r2(base * 0.11) : 0, tot = base + ppn;
    $('#tot').innerHTML = `<div><span>Subtotal PO</span><span class="num">${rp(sub)}</span></div><div><span>PPN</span><span class="num">${rp(ppn)}</span></div><div class="g"><span>Total PO</span><span class="num">Rp ${rp(tot)}</span></div>
      <div class="muted"><span>Total penawaran</span><span class="num">Rp ${rp(q.total)}</span></div><div style="color:${tot === Number(q.total) ? 'var(--ok,green)' : 'var(--bad)'}"><span>Selisih</span><span class="num">${rp(tot - q.total)}</span></div>`; };
  build(); if (!groups.length) $('#mode').hidden = true;
  $('#mode').onclick = () => { perPanel = !perPanel; build(); };
  $('#add').onclick = () => { addLine(null); calc(); }; ['ppn', 'disc'].forEach(i => $('#' + i).addEventListener('input', calc));
  $('#f').addEventListener('submit', async e => {
    e.preventDefault(); const file = $('#pof').files[0]; if (!file) return toast('Lampirkan file PO', 1);
    const lines = [...tb.rows].map(r => r._s ? { section_ref: r._s.name, description: $('.ds', r).value.trim() || r._s.name, qty: num($('.q', r).value.replace('.', ',')), price: num($('.p', r).value) }
      : { quotation_line_id: r._q ? r._q.id : null, description: r._q ? r._q.description : $('.ds', r).value.trim(), qty: num($('.q', r).value.replace('.', ',')), price: num($('.p', r).value) });
    if (!lines.length) return toast('PO harus punya minimal satu baris', 1);
    if (lines.some(l => !(l.qty > 0) || !l.description)) return toast('Setiap baris butuh deskripsi dan qty > 0', 1);
    $('#save').disabled = true;
    try { const path = await uploadDoc(file, 'po-customer');
      const { data, error } = await sb.rpc('save_customer_po', { p_quotation_id: quoId, p_po_no: $('#pono').value.trim(), p_po_date: $('#pod').value, p_po_file: path, p_with_ppn: $('#ppn').checked, p_discount: num($('#disc').value), p_lines: lines, p_memo: $('#memo').value.trim() || null });
      if (error) throw error; toast('PO customer tersimpan'); location.hash = '#po-cust-' + data;
    } catch (err) { toast('Gagal: ' + errMsg(err), 1); } finally { $('#save') && ($('#save').disabled = false); }
  });
}

// ---- detail PO customer + hasil cek ----
async function viewCustomerPO(id) {
  const [{ data: p, error }, { data: ls }] = await Promise.all([sb.from('v_customer_po_list').select('*').eq('id', id).single(),
    sb.from('customer_po_line').select('*').eq('po_id', id).order('line_no')]);
  if (error) return toast(errMsg(error), 1);
  const T = { beda: 'Qty/harga beda', tambahan: 'Tidak ada di penawaran', tidak_ada_di_po: 'Ada di penawaran, tidak dipesan', total: 'Total beda' };
  const diffs = p.check_result || [];
  app.innerHTML = `<div class="bar"><button onclick="history.back()">← Kembali</button>${docLink(p.po_file, '📄 Buka PDF PO')}
    ${p.invoice_id ? `<a class="btn pri" href="#inv-${p.invoice_id}">Invoice ${esc(p.inv_no)}</a>` : p.check_status !== 'beda' && can('sales', 'finance') ? `<a class="btn pri" href="#invoice-baru-pocust${id}">Buat invoice dari PO ini</a>` : ''}</div>
  <div class="card"><h1 style="margin:0">PO customer ${esc(p.po_no)}</h1>
  <div>${esc(p.customer)} · ${fdate(p.po_date)} · dari penawaran <a href="#penawaran-${p.quotation_id}">${esc(p.quo_no)}</a>${p.project_name ? ' · ' + esc(p.project_name) : ''}${p.sales_name ? ' · Sales: ' + esc(p.sales_name) : ''}</div>
  <p><span class="pill p-${p.check_status === 'beda' ? 'late' : 'paid'}" style="font-size:15px">${CST[p.check_status]}</span>${p.approve_note ? ` <span class="muted">Alasan: ${esc(p.approve_note)}</span>` : ''}</p>
  ${diffs.length ? `<h2>Selisih dengan penawaran</h2><div class="scroll"><table><thead><tr><th>Jenis</th><th>Deskripsi</th><th class="num">Qty penawaran</th><th class="num">Qty PO</th><th class="num">Harga penawaran</th><th class="num">Harga PO</th></tr></thead><tbody>
    ${diffs.map(d => d.type === 'total' ? `<tr><td><b>${T.total}</b></td><td></td><td colspan="2" class="num">Penawaran Rp ${rp(d.quo_total)}</td><td colspan="2" class="num">PO Rp ${rp(d.po_total)}</td></tr>`
      : `<tr><td>${T[d.type] || d.type}</td><td>${esc(d.description || '')}</td><td class="num">${d.quo_qty != null ? fnum(d.quo_qty) : '-'}</td><td class="num">${d.po_qty != null ? fnum(d.po_qty) : '-'}</td><td class="num">${d.quo_price != null ? rp(d.quo_price) : '-'}</td><td class="num">${d.po_price != null ? rp(d.po_price) : '-'}</td></tr>`).join('')}</tbody></table></div>` : '<p>Semua baris, qty, harga dan total sama dengan penawaran.</p>'}
  ${p.check_status === 'beda' && can('sales', 'finance') ? `<form id="ap" class="bar" style="margin-top:12px"><label style="flex:1">Setujui selisih (mis. harga sudah dinego, revisi penawaran)<input id="apn" required placeholder="alasan"></label><button class="pri">Setujui</button></form><p class="muted">Invoice baru bisa dibuat setelah selisih disetujui.</p>` : ''}
  <h2>Isi PO</h2><div class="scroll"><table><thead><tr><th>#</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>
  ${(ls || []).map(l => `<tr><td>${l.line_no}</td><td>${esc(l.description)}</td><td class="num">${fnum(l.qty)}</td><td class="num">${rp(l.price)}</td><td class="num">${rp(l.amount)}</td></tr>`).join('')}</tbody></table></div>
  <div class="tot" style="margin-top:12px"><div><span>Subtotal</span><span class="num">${rp(p.subtotal)}</span></div><div><span>PPN</span><span class="num">${rp(p.ppn)}</span></div><div class="g"><span>Total</span><span class="num">Rp ${rp(p.total)}</span></div></div></div>`;
  $('#ap')?.addEventListener('submit', async e => { e.preventDefault();
    const { error } = await sb.rpc('approve_customer_po', { p_po_id: id, p_note: $('#apn').value.trim() }); if (error) return toast(errMsg(error), 1); toast('Selisih disetujui'); viewCustomerPO(id); });
}
async function viewCustomerPOs() {
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">PO customer</h1><a class="btn" href="#penawaran">Penawaran</a></div>
  <div class="bar"><input id="q" type="search" placeholder="No. PO / customer / proyek" style="flex:1"><select id="st"><option value="todo">Belum diinvoice</option><option value="">Semua</option></select></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>No. PO</th><th>Tanggal</th><th>Customer / proyek</th><th>Penawaran</th><th class="num">Total</th><th>Cek</th><th>Invoice</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  let h;
  const load = async () => { let q = sb.from('v_customer_po_list').select('*').order('po_date', { ascending: false }).limit(300);
    if ($('#st').value === 'todo') q = q.is('invoice_id', null);
    const t = $('#q').value.trim().replace(/[,()%]/g, ' '); if (t) q = q.or(`po_no.ilike.%${t}%,customer.ilike.%${t}%,project_name.ilike.%${t}%,quo_no.ilike.%${t}%`);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => `<tr class="click" data-i="${r.id}"><td><b>${esc(r.po_no)}</b></td><td>${fdate(r.po_date)}</td><td>${esc(r.customer)}${r.project_name ? `<br><small class="muted">${esc(r.project_name)}</small>` : ''}</td><td>${esc(r.quo_no)}</td><td class="num">${rp(r.total)}</td><td><span class="pill p-${r.check_status === 'beda' ? 'late' : 'paid'}">${CST[r.check_status]}</span></td><td>${esc(r.inv_no || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Tidak ada PO customer</td></tr>'; };
  $('#q').addEventListener('input', () => { clearTimeout(h); h = setTimeout(load, 300); }); $('#st').addEventListener('change', load);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = '#po-cust-' + tr.dataset.i; });
  load();
}


// ---- estimasi masuk (file xlsx dari estimator untuk diolah sales penawaran) ----
const EST = { baru: 'Baru', diproses: 'Diproses', jadi_penawaran: 'Jadi penawaran', batal: 'Batal' };
async function viewEstimates() {
  app.innerHTML = `<div class="bar"><h1 style="margin:0;flex:1">Estimasi masuk</h1><a class="btn" href="#penawaran">Penawaran</a>${can('sales', 'finance', 'penawaran') ? '<a class="btn pri" href="#estimasi-baru">+ Upload estimasi</a>' : ''}</div>
  <div class="bar"><select id="st"><option value="todo">Baru + diproses</option><option value="">Semua</option></select></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Tanggal</th><th>Judul</th><th>Customer / proyek</th><th>Untuk</th><th>Dari</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const load = async () => { let q = sb.from('v_estimate_list').select('*').order('created_at', { ascending: false }).limit(300);
    if ($('#st').value === 'todo') q = q.in('status', ['baru', 'diproses']);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => `<tr class="click" data-i="${r.id}"><td>${fdate(r.created_at.slice(0, 10))}</td><td><b>${esc(r.title)}</b></td><td>${esc(r.customer || '')}${r.project_name ? `<br><small class="muted">${esc(r.project_name)}</small>` : ''}</td><td>${esc(r.assigned_to || '')}</td><td>${esc(r.created_by_name || '')}</td><td><span class="pill p-${r.status === 'jadi_penawaran' ? 'paid' : r.status === 'batal' ? 'void' : 'open'}">${EST[r.status]}</span>${r.quo_no ? `<br><small>${esc(r.quo_no)}</small>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Tidak ada estimasi</td></tr>'; };
  $('#st').addEventListener('change', load);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = '#estimasi-' + tr.dataset.i; });
  load();
}
async function viewEstimateForm() {
  if (!can('sales', 'finance', 'penawaran')) return deny('upload estimasi');
  app.innerHTML = `<h1>Upload estimasi</h1><form id="f" class="card" autocomplete="off"><div class="grid2">
    <label>Judul<input id="tt" required placeholder="mis. Panel Sinkron 2x1600A Armen Rev1"></label>
    <label>File estimasi (.xlsx)<input id="fl" type="file" accept=".xlsx,.xls" required></label>
    <label>Customer (kalau sudah ada di daftar)<div class="ac"><input id="cust" placeholder="ketik min. 2 huruf" style="width:100%"></div></label>
    <label>…atau nama customer baru<input id="ctext"></label>
    <label>Nama proyek<input id="proj" list="projlist"><datalist id="projlist"></datalist></label>
    <label>Untuk sales<input id="sales" list="saleslist"><datalist id="saleslist"></datalist></label>
    <label style="grid-column:1/-1">Catatan untuk sales<textarea id="note" rows="3" placeholder="mis. TBQ meter DC tolong cari harga; margin minimal 25%"></textarea></label></div>
  <p class="right"><button class="pri" id="save">Upload</button></p></form>`;
  fillProjects();
  autocomplete($('#cust'), customers, x => ({ main: x.name, sub: x.address || '', text: x.name + ' ' + (x.company || '') }), () => {},
    t => customerDialog(c => { $('#cust').value = c.name; $('#cust').dataset.id = c.id; }, t));
  $('#f').addEventListener('submit', async e => { e.preventDefault(); const file = $('#fl').files[0]; if (!file) return toast('Pilih file', 1);
    $('#save').disabled = true;
    try { const path = await uploadDoc(file, 'estimasi');
      const { data, error } = await sb.rpc('create_estimate', { p_title: $('#tt').value.trim(), p_customer_id: +$('#cust').dataset.id || null, p_customer_text: $('#ctext').value.trim() || ($('#cust').dataset.id ? null : $('#cust').value.trim()) || null,
        p_project: $('#proj').value.trim() || null, p_assigned: $('#sales').value.trim() || null, p_note: $('#note').value.trim() || null, p_file_path: path, p_file_name: file.name });
      if (error) throw error; toast('Estimasi terupload'); location.hash = '#estimasi-' + data;
    } catch (err) { toast('Gagal: ' + errMsg(err), 1); } finally { $('#save') && ($('#save').disabled = false); } });
}
async function viewEstimate(id) {
  const { data: e, error } = await sb.from('v_estimate_list').select('*').eq('id', id).single(); if (error) return toast(errMsg(error), 1);
  const act = ['baru', 'diproses'].includes(e.status) && can('sales', 'finance', 'penawaran');
  app.innerHTML = `<div class="bar"><button onclick="history.back()">← Kembali</button><button id="dl">⬇ Download file estimasi</button>
    ${act ? `<label class="btn pri" style="cursor:pointer">⬆ Upload hasil revisi → jadi penawaran<input type="file" id="up" accept=".xlsx,.xls" hidden></label><a class="btn" href="#penawaran-baru-est${id}">Buat penawaran dari file asli</a>${e.status === 'baru' ? '<button id="proc">Tandai diproses</button>' : ''}<button class="danger" id="cancel">Batal</button>` : ''}
    ${e.quotation_id ? `<a class="btn pri" href="#penawaran-${e.quotation_id}">Penawaran ${esc(e.quo_no)}</a>` : ''}</div>
  <div class="card"><h1 style="margin:0">${esc(e.title)}</h1><p><span class="pill p-${e.status === 'jadi_penawaran' ? 'paid' : e.status === 'batal' ? 'void' : 'open'}">${EST[e.status]}</span></p>
  <table><tbody><tr><td class="muted">File</td><td>${esc(e.file_name || '')}</td></tr><tr><td class="muted">Customer</td><td>${esc(e.customer || '-')}</td></tr><tr><td class="muted">Proyek</td><td>${esc(e.project_name || '-')}</td></tr>
  <tr><td class="muted">Untuk sales</td><td>${esc(e.assigned_to || '-')}</td></tr><tr><td class="muted">Dari</td><td>${esc(e.created_by_name || '-')} · ${fdate(e.created_at.slice(0, 10))}</td></tr>
  <tr><td class="muted">Catatan</td><td style="white-space:pre-line">${esc(e.note || '-')}</td></tr></tbody></table>
  <p class="muted">Alur: <b>⬇ Download</b> → revisi di Excel (harga, TBQ, margin) → <b>⬆ Upload hasil revisi</b> → cek → Simpan. Penawaran tercetak dengan harga total per panel, tanpa harga satuan (bisa diubah di halaman penawaran).</p></div>`;
  $('#dl').onclick = async () => { await openDoc(e.file_path, e.file_name || 'estimasi.xlsx');
    if (act && e.status === 'baru') { await sb.rpc('set_estimate_status', { p_id: id, p_status: 'diproses' }); } };
  $('#up')?.addEventListener('change', ev => { const f = ev.target.files[0]; if (!f) return; window.__revFile = f; location.hash = '#penawaran-baru-est' + id; });
  $('#proc')?.addEventListener('click', async () => { const { error } = await sb.rpc('set_estimate_status', { p_id: id, p_status: 'diproses' }); if (error) return toast(errMsg(error), 1); viewEstimate(id); });
  $('#cancel')?.addEventListener('click', async () => { if (!confirm('Batalkan estimasi ini?')) return; const { error } = await sb.rpc('set_estimate_status', { p_id: id, p_status: 'batal' }); if (error) return toast(errMsg(error), 1); viewEstimate(id); });
}

// ---------------- router ----------------
async function route() {
  if (!me) return;
  const quoteOnly = me && me.role === 'penawaran';
  document.querySelectorAll('#nav a').forEach(a => { a.hidden = quoteOnly && !['#penawaran', '#stok'].includes(a.getAttribute('href')); });
  let h = location.hash || (quoteOnly ? '#penawaran' : '#piutang');
  if (quoteOnly && !/^#(penawaran|estimasi|stok|password)/.test(h)) { h = '#penawaran'; history.replaceState(null, '', h); }
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === h));
  app.innerHTML = '<p class="muted pad">Memuat…</p>';
  try {
    let m;
    if (h === '#piutang') await viewPiutang();
    else if (h === '#invoice') await viewInvoices();
    else if ((m = h.match(/^#invoice-c(\d+)$/))) await viewInvoices(+m[1]);
    else if (h === '#invoice-baru') await viewNewInvoice();
    else if ((m = h.match(/^#invoice-baru-pocust(\d+)$/))) await viewNewInvoice(null, +m[1]);
    else if (h === '#penawaran') await viewQuotations();
    else if (h === '#estimasi') await viewEstimates();
    else if (h === '#estimasi-baru') await viewEstimateForm();
    else if ((m = h.match(/^#estimasi-(\d+)$/))) await viewEstimate(+m[1]);
    else if ((m = h.match(/^#penawaran-baru-est(\d+)$/))) await viewQuotationForm(null, +m[1]);
    else if (h === '#penawaran-baru') await viewQuotationForm();
    else if ((m = h.match(/^#penawaran-edit-(\d+)$/))) await viewQuotationForm(+m[1]);
    else if ((m = h.match(/^#penawaran-(\d+)$/))) await viewQuotation(+m[1]);
    else if (h === '#po-cust') await viewCustomerPOs();
    else if ((m = h.match(/^#po-cust-baru-(\d+)$/))) await viewCustomerPOForm(+m[1]);
    else if ((m = h.match(/^#po-cust-(\d+)$/))) await viewCustomerPO(+m[1]);
    else if ((m = h.match(/^#inv-(\d+)$/))) await viewInvoice(+m[1]);
    else if ((m = h.match(/^#inv-edit-(\d+)$/))) await viewNewInvoice(+m[1]);
    else if (h === '#bayar') await viewPayment();
    else if ((m = h.match(/^#bayar-c(\d+)$/))) await viewPayment(+m[1]);
    else if (h === '#bank') await viewBank();
    else if ((m = h.match(/^#bank-(\d+)$/))) await viewBank(+m[1]);
    else if ((m = h.match(/^#bank-(masuk|keluar|transfer)(?:-(\d+))?$/))) await viewBankEntry({ masuk: 'receive', keluar: 'spend', transfer: 'transfer' }[m[1]], m[2] ? +m[2] : null);
    else if (h === '#utang') await viewUtang();
    else if (h === '#stok') await viewStock();
    else if (h === '#jual-item') await viewSalesItems();
    else if ((m = h.match(/^#stok-(\d+)$/))) await viewStockCard(+m[1]);
    else if (h === '#po') await viewPOs();
    else if (h === '#po-baru') await viewNewPO();
    else if ((m = h.match(/^#po-edit-(\d+)$/))) await viewNewPO(+m[1]);
    else if ((m = h.match(/^#po-(\d+)$/))) await viewPO(+m[1]);
    else if (h === '#bill') await viewBills();
    else if ((m = h.match(/^#bill-v(\d+)$/))) await viewBills(+m[1]);
    else if (h === '#bill-baru') await viewNewBill();
    else if ((m = h.match(/^#bill-baru-po(\d+)$/))) await viewNewBill(+m[1]);
    else if ((m = h.match(/^#bill-edit-(\d+)$/))) await viewNewBill(null, +m[1]);
    else if ((m = h.match(/^#bill-(\d+)$/))) await viewBill(+m[1]);
    else if (h === '#bayar-vendor') await viewPayVendor();
    else if ((m = h.match(/^#bayar-vendor-v(\d+)$/))) await viewPayVendor(+m[1]);
    else if ((m = h.match(/^#qb-edit-(.+)$/))) await viewNewInvoice(null, null, decodeURIComponent(m[1]));
    else if ((m = h.match(/^#qb-(.+)$/))) await viewQbDoc(decodeURIComponent(m[1]));
    else if (h === '#password') await changePassword();
    else await viewPiutang();
  } catch (e) { toast(errMsg(e), 1); app.innerHTML = `<p class="pad">Terjadi kesalahan: ${esc(errMsg(e))}</p>`; }
}
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { me = null; return viewLogin(); }
  const { data } = await sb.from('app_user').select('username,full_name,role,extra_roles').eq('auth_id', session.user.id).maybeSingle();
  if (!data) { app.innerHTML = `<div class="login card"><h1>Akses belum aktif</h1><p>Akun ${esc(session.user.email)} belum terdaftar sebagai user pembukuan. Hubungi admin.</p><button id="lo">Keluar</button></div>`; $('#lo').onclick = async () => { await sb.auth.signOut(); boot(); }; return; }
  me = data; $('#nav').hidden = false;
  sb.rpc('can_writeoff').then(r => { me.can_wo = !!r.data; }, () => {}); sb.rpc('can_void_invoice').then(r => { me.can_void = !!r.data; }, () => {});
  $('#who').innerHTML = `${esc(me.full_name || me.username)} · ${esc([me.role, ...(me.extra_roles || [])].join(' + '))} <a href="#password">ganti password</a> <button id="lo" style="min-height:34px;padding:4px 10px">Keluar</button>`;
  $('#lo').onclick = async () => { await sb.auth.signOut(); me = null; cache = {}; viewLogin(); };
  route();
}
addEventListener('hashchange', route);
boot();
}
