// Pembukuan RKU - aplikasi web tahap 1 (invoice, penerimaan pembayaran, piutang)
// Semua tulis data lewat fungsi database (RPC) -> jurnal, stok, nomor otomatis & atomik.
{
const C = window.RKU_CONFIG;
const sb = supabase.createClient(C.url, C.key);
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp = n => (Number(n) || 0).toLocaleString('id-ID', {maximumFractionDigits: 0});
const num = s => { const t = String(s ?? '').replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, ''); return t === '' ? 0 : Number(t); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const addDays = (s, n) => { const [y,m,d] = s.split('-').map(Number); const t = new Date(y, m-1, d+n); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; };
const fdate = s => { if (!s) return ''; const [y,m,d] = s.split('-'); return `${d}/${m}/${y}`; };
let me = null, cache = {};

function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', err ? 7000 : 3500); }
function errMsg(e) { return (e && (e.message || e.error_description)) || String(e); }

async function fetchAll(q) { // ambil semua baris (lewati batas 1000)
  let out = [], from = 0, size = 1000;
  for (;;) { const { data, error } = await q().range(from, from + size - 1); if (error) throw error; out = out.concat(data); if (data.length < size) break; from += size; }
  return out;
}
async function customers() { return cache.cust ??= await fetchAll(() => sb.from('contact').select('id,name,company,address,npwp,terms_days').eq('kind', 'customer').eq('is_active', true).order('name')); }
async function items() { return cache.items ??= await fetchAll(() => sb.from('v_item_stock').select('id,sku,description,kind,sales_price,avg_cost,qty_on_hand').eq('is_active', true).order('sku')); }
async function banks() { return cache.banks ??= (await sb.from('account').select('id,full_name').eq('type', 'Bank').eq('is_active', true).order('full_name')).data || []; }

// ---------------- autocomplete ----------------
function autocomplete(input, getList, render, onPick) {
  const wrap = input.parentElement; let box = null, idx = -1, list = [];
  const close = () => { box?.remove(); box = null; idx = -1; };
  input.addEventListener('input', async () => {
    const q = input.value.trim().toLowerCase(); input.dataset.id = '';
    if (q.length < 2) return close();
    const words = q.split(/\s+/);
    list = (await getList()).filter(x => words.every(w => render(x).text.toLowerCase().includes(w))).slice(0, 30);
    close(); box = document.createElement('div'); box.className = 'ac-list';
    box.innerHTML = list.length ? list.map((x, i) => `<div data-i="${i}">${esc(render(x).main)}<small>${esc(render(x).sub)}</small></div>`).join('') : '<div class="muted">Tidak ditemukan</div>';
    box.addEventListener('mousedown', e => { const d = e.target.closest('[data-i]'); if (d) { e.preventDefault(); pick(+d.dataset.i); } });
    wrap.appendChild(box);
  });
  input.addEventListener('keydown', e => {
    if (!box) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, Math.min(list.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1))); [...box.children].forEach((c, i) => c.classList.toggle('on', i === idx)); }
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
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Customer</th><th class="num">Saldo piutang</th><th class="num">Belum jatuh tempo</th><th class="num">1–30 hr</th><th class="num">31–60</th><th class="num">61–90</th><th class="num">&gt; 90 hr</th><th class="num">Inv. terbuka</th></tr></thead><tbody id="tb"><tr><td colspan="8" class="muted">Memuat…</td></tr></tbody></table></div>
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
  draw(); $('#q').addEventListener('input', draw);
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-c]'); if (tr) location.hash = '#invoice-c' + tr.dataset.c; });
}

// ---------------- daftar invoice ----------------
async function viewInvoices(customerId) {
  app.innerHTML = `<h1>Invoice penjualan</h1>
  <div class="bar"><label>Cari (no / customer / PO)<input id="q"></label>
  <label>Status<select id="st"><option value="open">Belum lunas</option><option value="paid">Lunas</option><option value="void">Batal</option><option value="">Semua</option></select></label>
  <label>Dari tanggal<input id="d1" type="date"></label>
  <button class="pri" onclick="location.hash='#invoice-baru'">+ Invoice baru</button></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>No. invoice</th><th>Tanggal</th><th>Customer</th><th>Jatuh tempo</th><th class="num">Total</th><th class="num">Sisa</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div><p class="muted" id="cnt"></p>`;
  let t;
  const load = async () => {
    let q = sb.from('v_invoice_list').select('*').order('inv_date', { ascending: false }).order('id', { ascending: false }).limit(300);
    if ($('#st').value) q = q.eq('status', $('#st').value);
    if ($('#d1').value) q = q.gte('inv_date', $('#d1').value);
    if (customerId) q = q.eq('customer_id', customerId);
    const s = $('#q').value.trim(); if (s) q = q.or(`inv_no.ilike.%${s.replace(/[,()%]/g, '')}%,customer.ilike.%${s.replace(/[,()%]/g, '')}%,po_customer.ilike.%${s.replace(/[,()%]/g, '')}%`);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#tb').innerHTML = data.map(r => { const late = r.status === 'open' && r.days_overdue > 0;
      return `<tr class="click" data-i="${r.id}"><td><b>${esc(r.inv_no)}</b>${r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.inv_date)}</td><td>${esc(r.customer)}</td><td>${fdate(r.due_date)}${late ? ` <span class="pill p-late">+${r.days_overdue} hr</span>` : ''}</td><td class="num">${rp(r.total)}</td><td class="num">${rp(r.balance)}</td><td><span class="pill p-${r.status}">${{open:'Belum lunas',paid:'Lunas',void:'Batal'}[r.status] || r.status}</span></td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Tidak ada invoice</td></tr>';
    $('#cnt').textContent = data.length >= 300 ? 'Menampilkan 300 terbaru — persempit pencarian.' : `${data.length} invoice` + (customerId ? ' (difilter per customer)' : '');
  };
  ['st', 'd1'].forEach(i => $('#' + i).addEventListener('change', load));
  $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
  $('#tb').addEventListener('click', e => { const tr = e.target.closest('[data-i]'); if (tr) location.hash = '#inv-' + tr.dataset.i; });
  load();
}

// ---------------- invoice baru ----------------
async function viewNewInvoice() {
  if (!['admin', 'sales', 'finance'].includes(me.role)) { app.innerHTML = '<p class="pad">Peran Anda tidak bisa membuat invoice.</p>'; return; }
  const d0 = today();
  app.innerHTML = `<h1>Invoice baru</h1><form id="f" class="card" autocomplete="off">
  <div class="grid2">
    <label>Customer<div class="ac"><input id="cust" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
    <label>Tanggal invoice<input id="d" type="date" value="${d0}" required></label>
    <label>Jatuh tempo (hari)<input id="terms" type="number" min="0" value="30"></label>
    <label>No. PO customer<input id="po"></label>
  </div>
  <p style="margin:8px 0"><button type="button" id="newc">+ Customer baru</button></p>
  <h2>Barang / jasa</h2>
  <div class="scroll"><table class="lines"><thead><tr><th style="min-width:260px">Item (kosongkan untuk jasa)</th><th style="min-width:200px">Deskripsi</th><th class="num">Qty</th><th class="num">Harga satuan (Rp)</th><th class="num">Jumlah</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
  <p><button type="button" id="add">+ Baris</button></p>
  <div class="grid2"><div>
    <label><span><input type="checkbox" id="ppn" checked style="min-height:auto"> Kena PPN 11%</span></label>
    <label>Diskon (Rp)<input id="disc" inputmode="numeric" value="0"></label>
    <label>Catatan<textarea id="memo" rows="2"></textarea></label></div>
    <div class="tot" id="tot"></div></div>
  <p class="right"><button class="pri" id="save">Simpan invoice</button></p></form>
  <div id="dlg"></div>`;
  const tb = $('#ln');
  const addLine = () => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><div class="ac"><input class="it" placeholder="SKU / nama"></div><small class="muted st"></small></td><td><input class="ds"></td><td><input class="q num" inputmode="decimal" value="1"></td><td><input class="p num" inputmode="numeric" value="0"></td><td class="num am">0</td><td><button type="button" class="danger rm" aria-label="hapus baris">✕</button></td>`;
    tb.appendChild(tr);
    autocomplete($('.it', tr), items, x => ({ main: x.sku, sub: `${x.description || ''} · stok ${rp(x.qty_on_hand)} · harga ${rp(x.sales_price)}`, text: x.sku + ' ' + (x.description || '') }), x => {
      $('.ds', tr).value = x.description || x.sku; if (x.sales_price > 0) $('.p', tr).value = rp(x.sales_price);
      $('.st', tr).textContent = x.kind === 'inventory' ? `Stok: ${rp(x.qty_on_hand)}` + (x.qty_on_hand <= 0 ? ' ⚠ stok kosong/minus' : '') : ''; calc();
    });
    $('.rm', tr).onclick = () => { tr.remove(); calc(); };
    tr.addEventListener('input', calc);
  };
  const calc = () => {
    let sub = 0; [...tb.rows].forEach(r => { const a = Math.round(num($('.q', r).value.replace('.', ',')) * num($('.p', r).value)); $('.am', r).textContent = rp(a); sub += a; });
    const disc = num($('#disc').value), base = sub - disc, ppn = $('#ppn').checked ? Math.round(base * 0.11) : 0;
    $('#tot').innerHTML = `<div><span>Subtotal</span><span class="num">${rp(sub)}</span></div><div><span>Diskon</span><span class="num">-${rp(disc)}</span></div><div><span>PPN 11%</span><span class="num">${rp(ppn)}</span></div><div class="g"><span>Total</span><span class="num">Rp ${rp(base + ppn)}</span></div>`;
  };
  addLine(); calc();
  $('#add').onclick = addLine; ['ppn', 'disc'].forEach(i => $('#' + i).addEventListener('input', calc));
  autocomplete($('#cust'), customers, x => ({ main: x.name, sub: x.address || '', text: x.name + ' ' + (x.company || '') }), x => { if (x.terms_days != null) $('#terms').value = x.terms_days; });
  $('#newc').onclick = () => customerDialog(c => { $('#cust').value = c.name; $('#cust').dataset.id = c.id; });
  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    const cid = +$('#cust').dataset.id; if (!cid) return toast('Pilih customer dari daftar', 1);
    const lines = [...tb.rows].map(r => ({ item_id: $('.it', r).dataset.id ? +$('.it', r).dataset.id : null, description: $('.ds', r).value.trim(), qty: num($('.q', r).value.replace('.', ',')), price: num($('.p', r).value) }))
      .filter(l => l.item_id || l.description);
    if (!lines.length) return toast('Isi minimal satu baris', 1);
    if (lines.some(l => !(l.qty > 0))) return toast('Qty harus lebih dari 0', 1);
    if (lines.some(l => !l.item_id && !l.description)) return toast('Baris jasa harus ada deskripsi', 1);
    $('#save').disabled = true;
    const d = $('#d').value;
    const { data, error } = await sb.rpc('create_invoice', { p_customer_id: cid, p_inv_date: d, p_due_date: addDays(d, +$('#terms').value || 0), p_lines: lines, p_with_ppn: $('#ppn').checked, p_discount: num($('#disc').value), p_po_customer: $('#po').value.trim() || null, p_memo: $('#memo').value.trim() || null });
    $('#save').disabled = false;
    if (error) return toast('Gagal: ' + errMsg(error), 1);
    cache.items = null; toast('Invoice tersimpan'); location.hash = '#inv-' + data;
  });
}

function customerDialog(done) {
  const dlg = $('#dlg');
  dlg.innerHTML = `<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Customer baru</h2><form id="cf" class="grid2">
  <label>Nama *<input id="cn" required></label><label>NPWP<input id="cnp"></label><label>Telepon<input id="cph"></label><label>Email<input id="cem" type="email"></label>
  <label>Termin (hari)<input id="ct" type="number" min="0" value="30"></label><label style="grid-column:1/-1">Alamat<textarea id="cad" rows="2"></textarea></label>
  <p><button class="pri">Simpan customer</button> <button type="button" id="cx">Batal</button></p></form></div>`;
  $('#cx').onclick = () => dlg.innerHTML = '';
  $('#cf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const name = $('#cn').value.trim();
    const { data, error } = await sb.rpc('upsert_customer', { p_id: null, p_name: name, p_npwp: $('#cnp').value.trim() || null, p_phone: $('#cph').value.trim() || null, p_email: $('#cem').value.trim() || null, p_terms_days: +$('#ct').value || 0, p_address: $('#cad').value.trim() || null });
    if (error) return toast(errMsg(error).includes('duplicate') ? 'Nama customer sudah ada' : errMsg(error), 1);
    cache.cust = null; dlg.innerHTML = ''; toast('Customer ditambahkan'); done({ id: data, name });
  });
}

// ---------------- detail invoice (+ cetak) ----------------
async function viewInvoice(id) {
  const [{ data: inv, error }, { data: lines }, { data: pays }] = await Promise.all([
    sb.from('v_invoice_list').select('*').eq('id', id).single(),
    sb.from('sales_invoice_line').select('description,qty,price,amount,item:item_id(sku)').eq('invoice_id', id).order('id'),
    sb.from('payment_apply').select('amount,payment:payment_id(pay_date,ref_no,bank:bank_acc_id(full_name))').eq('invoice_id', id)]);
  if (error) return toast(errMsg(error), 1);
  const { data: c } = await sb.from('contact').select('name,address,npwp').eq('id', inv.customer_id).single();
  app.innerHTML = `<div class="bar no-print"><button onclick="history.back()">← Kembali</button>
  ${inv.status === 'open' ? `<button class="pri" onclick="location.hash='#bayar-c${inv.customer_id}'">Terima pembayaran</button>` : ''}
  <button onclick="window.print()">Cetak</button>
  ${inv.status === 'open' && Number(inv.paid) === 0 && !inv.from_qb && ['admin','finance'].includes(me.role) ? '<button class="danger" id="void">Batalkan invoice</button>' : ''}</div>
  <div class="card">
  <div class="print-only"><b style="font-size:18px">${esc(C.company)}</b><br></div>
  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px">
    <div><h1 style="margin:0">INVOICE</h1><div style="font-size:18px;font-weight:600">${esc(inv.inv_no)}</div>
    <span class="pill p-${inv.status}">${{open:'Belum lunas',paid:'Lunas',void:'Batal'}[inv.status]}</span>${inv.from_qb ? ' <span class="pill p-void">dari QuickBooks</span>' : ''}</div>
    <div><div class="muted">Kepada</div><b>${esc(c?.name)}</b><div style="white-space:pre-line">${esc(c?.address || '')}</div>${c?.npwp ? `<div>NPWP ${esc(c.npwp)}</div>` : ''}</div>
    <div><div>Tanggal: <b>${fdate(inv.inv_date)}</b></div><div>Jatuh tempo: <b>${fdate(inv.due_date)}</b></div>${inv.po_customer ? `<div>PO: <b>${esc(inv.po_customer)}</b></div>` : ''}</div>
  </div>
  <div class="scroll" style="margin-top:16px"><table><thead><tr><th>#</th><th>Item</th><th>Deskripsi</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead><tbody>
  ${(lines || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.item?.sku || '')}</td><td>${esc(l.description)}</td><td class="num">${Number(l.qty).toLocaleString('id-ID')}</td><td class="num">${rp(l.price)}</td><td class="num">${rp(l.amount)}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="tot" style="margin-top:12px"><div><span>Subtotal</span><span class="num">${rp(inv.subtotal)}</span></div>${Number(inv.discount) ? `<div><span>Diskon</span><span class="num">-${rp(inv.discount)}</span></div>` : ''}
  <div><span>PPN</span><span class="num">${rp(inv.ppn)}</span></div><div class="g"><span>Total</span><span class="num">Rp ${rp(inv.total)}</span></div>
  <div><span>Sudah dibayar</span><span class="num">${rp(inv.paid)}</span></div><div><b>Sisa tagihan</b><b class="num">Rp ${rp(inv.balance)}</b></div></div>
  ${inv.memo ? `<p class="muted">Catatan: ${esc(inv.memo)}</p>` : ''}
  ${(pays || []).length ? `<h2 class="no-print">Pembayaran</h2><table class="no-print"><tbody>${pays.map(p => `<tr><td>${fdate(p.payment?.pay_date)}</td><td>${esc(p.payment?.bank?.full_name || '')}</td><td>${esc(p.payment?.ref_no || '')}</td><td class="num">${rp(p.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
  $('#void')?.addEventListener('click', async () => {
    const box = document.createElement('div'); box.className = 'card no-print'; box.style.marginTop = '12px';
    box.innerHTML = `<form id="vf" class="bar"><label style="flex:1">Alasan pembatalan<input id="vr" required></label><button class="danger">Batalkan invoice ini</button></form>`;
    app.prepend(box);
    $('#vf').addEventListener('submit', async e => { e.preventDefault();
      const { error } = await sb.rpc('void_invoice', { p_invoice_id: id, p_reason: $('#vr').value.trim() });
      if (error) return toast(errMsg(error), 1); toast('Invoice dibatalkan'); viewInvoice(id); });
  });
}

// ---------------- terima pembayaran ----------------
async function viewPayment(customerId) {
  if (!['admin', 'sales', 'finance'].includes(me.role)) { app.innerHTML = '<p class="pad">Peran Anda tidak bisa mencatat pembayaran.</p>'; return; }
  const bk = await banks();
  app.innerHTML = `<h1>Terima pembayaran</h1><form id="f" class="card" autocomplete="off"><div class="grid2">
  <label>Customer<div class="ac"><input id="cust" placeholder="ketik min. 2 huruf" required style="width:100%"></div></label>
  <label>Masuk ke rekening<select id="bank" required><option value="">— pilih —</option>${bk.map(b => `<option value="${b.id}">${esc(b.full_name)}</option>`).join('')}</select></label>
  <label>Tanggal terima<input id="d" type="date" value="${today()}" required></label>
  <label>Jumlah diterima (Rp)<input id="amt" inputmode="numeric" required></label>
  <label>No. referensi / bukti transfer<input id="ref"></label><label>Catatan<input id="memo"></label></div>
  <h2>Alokasi ke invoice</h2><p class="muted" style="margin-top:0">Diisi otomatis dari invoice terlama. Sisa yang tidak dialokasikan dicatat sebagai uang muka customer.</p>
  <div class="scroll"><table><thead><tr><th>No. invoice</th><th>Tanggal</th><th>Jatuh tempo</th><th class="num">Sisa</th><th class="num">Dibayar</th></tr></thead><tbody id="ol"><tr><td colspan="5" class="muted">Pilih customer</td></tr></tbody></table></div>
  <div class="tot" id="tot"></div><p class="right"><button class="pri" id="save">Simpan pembayaran</button></p></form>`;
  let open = [];
  const loadOpen = async cid => {
    const { data, error } = await sb.from('v_invoice_list').select('id,inv_no,inv_date,due_date,balance,from_qb').eq('customer_id', cid).eq('status', 'open').order('due_date');
    if (error) return toast(errMsg(error), 1); open = data;
    $('#ol').innerHTML = open.map((r, i) => `<tr><td>${esc(r.inv_no)}${r.from_qb ? ' <span class="pill p-void">QB</span>' : ''}</td><td>${fdate(r.inv_date)}</td><td>${fdate(r.due_date)}</td><td class="num">${rp(r.balance)}</td><td><input class="al num" data-i="${i}" inputmode="numeric" value="0" style="width:150px"></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Tidak ada invoice terbuka — pembayaran akan dicatat sebagai uang muka.</td></tr>';
    auto();
  };
  const auto = () => { let left = num($('#amt').value); document.querySelectorAll('.al').forEach(inp => { const b = Number(open[inp.dataset.i].balance), a = Math.max(0, Math.min(b, left)); inp.value = rp(a); left -= a; }); tot(); };
  const tot = () => { const amt = num($('#amt').value), al = [...document.querySelectorAll('.al')].reduce((s, i) => s + num(i.value), 0);
    $('#tot').innerHTML = `<div><span>Diterima</span><span class="num">${rp(amt)}</span></div><div><span>Dialokasikan</span><span class="num">${rp(al)}</span></div><div class="g"><span>Uang muka (sisa)</span><span class="num" style="color:${amt - al < 0 ? 'var(--bad)' : 'inherit'}">${rp(amt - al)}</span></div>`; };
  $('#amt').addEventListener('input', auto); $('#ol').addEventListener('input', tot);
  autocomplete($('#cust'), customers, x => ({ main: x.name, sub: x.address || '', text: x.name }), x => loadOpen(x.id));
  if (customerId) { const c = (await customers()).find(x => x.id === customerId); if (c) { $('#cust').value = c.name; $('#cust').dataset.id = c.id; loadOpen(c.id); } }
  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    const cid = +$('#cust').dataset.id; if (!cid) return toast('Pilih customer dari daftar', 1);
    const amt = num($('#amt').value); if (!(amt > 0)) return toast('Isi jumlah diterima', 1);
    const applies = [...document.querySelectorAll('.al')].map(i => ({ invoice_id: open[i.dataset.i].id, amount: num(i.value) })).filter(a => a.amount > 0);
    if (applies.reduce((s, a) => s + a.amount, 0) > amt) return toast('Alokasi melebihi jumlah diterima', 1);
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
  app.innerHTML = `<h1>Rekening bank</h1>
  <div class="kpis"><div class="card kpi"><div class="l">Total saldo semua rekening</div><div class="v">Rp ${rp(total)}</div></div></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Rekening</th><th class="num">Saldo</th><th>Transaksi terakhir</th></tr></thead><tbody id="bl">
  ${list.map(b => `<tr class="click${b.id === accId ? ' on' : ''}" data-b="${b.id}"><td><b>${esc(b.full_name)}</b>${b.is_active ? '' : ' <span class="pill p-void">nonaktif</span>'}</td><td class="num">${rp(b.saldo)}</td><td>${fdate(b.last_txn)}</td></tr>`).join('')}
  </tbody></table></div><div id="mut"></div>
  <p class="muted" style="font-size:13px">Saldo = buku besar: saldo awal dari QuickBooks + transaksi di aplikasi ini. Transfer antar bank dan biaya bank menyusul di tahap 3.</p>`;
  $('#bl').addEventListener('click', e => { const tr = e.target.closest('[data-b]'); if (tr) location.hash = '#bank-' + tr.dataset.b; });
  if (!accId) return;
  const acc = bal.find(b => b.id === accId);
  $('#mut').innerHTML = `<h2>Mutasi: ${esc(acc?.full_name || '')}</h2>
  <div class="bar"><label>Dari<input id="m1" type="date"></label><label>Sampai<input id="m2" type="date"></label></div>
  <div class="scroll card" style="padding:0"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>Ref</th><th>Keterangan</th><th class="num">Masuk</th><th class="num">Keluar</th><th class="num">Saldo</th></tr></thead><tbody id="mt"></tbody></table></div><p class="muted" id="mc"></p>`;
  const SRC = { OPENING: 'Saldo awal', PAYMENT_IN: 'Terima bayar', PAYMENT_OUT: 'Bayar vendor', BANK: 'Bank', MANUAL: 'Jurnal' };
  const load = async () => {
    let q = sb.from('v_bank_mutation').select('*').eq('account_id', accId).order('jdate', { ascending: false }).order('id', { ascending: false }).limit(300);
    if ($('#m1').value) q = q.gte('jdate', $('#m1').value);
    if ($('#m2').value) q = q.lte('jdate', $('#m2').value);
    const { data, error } = await q; if (error) return toast(errMsg(error), 1);
    $('#mt').innerHTML = data.map(r => `<tr><td>${fdate(r.jdate)}</td><td>${esc(SRC[r.source] || r.source)}</td><td>${esc(r.ref_no || '')}</td><td>${esc([r.contact, r.memo].filter(Boolean).join(' · '))}</td><td class="num">${Number(r.masuk) ? rp(r.masuk) : ''}</td><td class="num">${Number(r.keluar) ? rp(r.keluar) : ''}</td><td class="num">${rp(r.saldo_berjalan)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada mutasi</td></tr>';
    $('#mc').textContent = data.length >= 300 ? 'Menampilkan 300 terbaru — persempit tanggal.' : `${data.length} mutasi`;
  };
  ['m1', 'm2'].forEach(i => $('#' + i).addEventListener('change', load));
  load(); $('#mut').scrollIntoView({ behavior: 'smooth' });
}

// ---------------- router ----------------
async function route() {
  if (!me) return;
  const h = location.hash || '#piutang';
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === h));
  app.innerHTML = '<p class="muted pad">Memuat…</p>';
  try {
    let m;
    if (h === '#piutang') await viewPiutang();
    else if (h === '#invoice') await viewInvoices();
    else if ((m = h.match(/^#invoice-c(\d+)$/))) await viewInvoices(+m[1]);
    else if (h === '#invoice-baru') await viewNewInvoice();
    else if ((m = h.match(/^#inv-(\d+)$/))) await viewInvoice(+m[1]);
    else if (h === '#bayar') await viewPayment();
    else if ((m = h.match(/^#bayar-c(\d+)$/))) await viewPayment(+m[1]);
    else if (h === '#bank') await viewBank();
    else if ((m = h.match(/^#bank-(\d+)$/))) await viewBank(+m[1]);
    else if (h === '#password') await changePassword();
    else await viewPiutang();
  } catch (e) { toast(errMsg(e), 1); app.innerHTML = `<p class="pad">Terjadi kesalahan: ${esc(errMsg(e))}</p>`; }
}
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { me = null; return viewLogin(); }
  const { data } = await sb.from('app_user').select('username,full_name,role').eq('auth_id', session.user.id).maybeSingle();
  if (!data) { app.innerHTML = `<div class="login card"><h1>Akses belum aktif</h1><p>Akun ${esc(session.user.email)} belum terdaftar sebagai user pembukuan. Hubungi admin.</p><button id="lo">Keluar</button></div>`; $('#lo').onclick = async () => { await sb.auth.signOut(); boot(); }; return; }
  me = data; $('#nav').hidden = false;
  $('#who').innerHTML = `${esc(me.full_name || me.username)} · ${esc(me.role)} <a href="#password">ganti password</a> <button id="lo" style="min-height:34px;padding:4px 10px">Keluar</button>`;
  $('#lo').onclick = async () => { await sb.auth.signOut(); me = null; cache = {}; viewLogin(); };
  route();
}
addEventListener('hashchange', route);
boot();
}
