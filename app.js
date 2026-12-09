// Tally Roti - front end.
const API = 'https://script.google.com/macros/s/AKfycbz-h4uegMD5xdUi2Et_ByCXVx9B1GDwCSvn6Cr4yzIhWkjD9Tt3kmeYuxMOHnapN9Mh/exec';
const QUEUE_KEY = 'tally-queue';
const REASONS = ['Tak sampai', 'Rosak', 'Salah kiraan', 'Lain-lain'];
const $ = id => document.getElementById(id);
let skus = [];

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function msg(text) { $('status').textContent = text; }

// Apps Script blocks normal cross-site requests, so calls go through a script tag (JSONP).
function jsonp(params) {
  return new Promise((resolve, reject) => {
    const name = 'tally_cb_' + Date.now() + '_' + Math.floor(Math.random() * 1e6);
    const qs = Object.entries(Object.assign({}, params, { callback: name }))
      .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    const s = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, 20000);
    function cleanup() { clearTimeout(timer); delete window[name]; s.remove(); }
    window[name] = data => { cleanup(); resolve(data); };
    s.onerror = () => { cleanup(); reject(new Error('network')); };
    s.src = API + '?' + qs;
    document.body.appendChild(s);
  });
}

// First run: ask for the branch access code once and remember it on this phone.
function ensureToken() {
  if (!localStorage.getItem('tally-token')) {
    const t = prompt('Masukkan kod akses branch:');
    if (t) localStorage.setItem('tally-token', t.trim());
  }
}

async function loadSkus() {
  try {
    const d = await jsonp({ action: 'skus' });
    if (!d.ok) throw new Error(d.error);
    skus = d.skus;
    localStorage.setItem('tally-skus', JSON.stringify(skus));
  } catch (e) {
    skus = JSON.parse(localStorage.getItem('tally-skus') || '[]');
    msg('Tiada sambungan. Senarai SKU terakhir digunakan.');
  }
  renderLines();
}

function renderLines() {
  $('lines').innerHTML = skus.map(s => `
    <div class="line">
      <div class="head"><span>${esc(s.kod)} ${esc(s.nama)}</span><span class="st"></span></div>
      <div class="row">
        <div><label>Dijangka<input type="number" inputmode="numeric" min="0" class="dij"></label></div>
        <div><label>Sebenar<input type="number" inputmode="numeric" min="0" class="seb"></label></div>
      </div>
      <div class="extra">
        <label>Sebab<select class="sebab"><option value="">-- pilih --</option>${REASONS.map(r => `<option>${r}</option>`).join('')}</select></label>
        <label>Catatan<input class="cat"></label>
      </div>
    </div>`).join('');
  document.querySelectorAll('.line').forEach(el => {
    el.querySelectorAll('.dij,.seb').forEach(inp => inp.addEventListener('input', () => update(el)));
  });
}

// Live difference and status, so the TC sees Lebih/Kurang as they type.
function update(el) {
  const d = el.querySelector('.dij').value;
  const s = el.querySelector('.seb').value;
  const st = el.querySelector('.st');
  const extra = el.querySelector('.extra');
  if (d === '' || s === '') {
    st.textContent = ''; st.className = 'st';
    extra.style.display = 'none';
    return;
  }
  const beza = Number(s) - Number(d);
  const status = beza > 0 ? 'Lebih' : beza < 0 ? 'Kurang' : 'Sama';
  st.textContent = `${status} (${beza > 0 ? '+' : ''}${beza})`;
  st.className = 'st ' + status;
  extra.style.display = beza === 0 ? 'none' : 'block';
}

function collect() {
  const lines = [...document.querySelectorAll('.line')].map((el, i) => ({
    kod: skus[i].kod,
    nama: skus[i].nama,
    dijangka: el.querySelector('.dij').value,
    counted: el.querySelector('.seb').value,
    sebab: el.querySelector('.sebab').value,
    catatan: el.querySelector('.cat').value
  }));
  return {
    token: localStorage.getItem('tally-token'),
    tarikh: $('tarikh').value,
    shift: $('shift').value,
    sumber: $('sumber').value,
    staff: $('staff').value.trim(),
    lines: lines.filter(l => l.dijangka !== '' && l.counted !== '')
  };
}

// Returns an error message, or '' if the tally is ready to save.
function validate(p, all) {
  if (!p.staff) return 'Isi nama staff dahulu.';
  if (p.lines.length === 0) return 'Tiada baris yang lengkap.';
  const incomplete = all.length - p.lines.length;
  if (incomplete > 0) return `${incomplete} SKU belum lengkap (Dijangka dan Sebenar).`;
  const missingReason = p.lines.find(l => Number(l.counted) !== Number(l.dijangka) && !l.sebab);
  if (missingReason) return `Pilih sebab untuk ${missingReason.kod}.`;
  return '';
}

function send(payload) {
  return jsonp({ action: 'save', payload: JSON.stringify(payload) });
}

function queue(p) {
  const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  q.push(p);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}

// Sends anything saved while offline.
async function flushQueue() {
  const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  if (!q.length) return;
  const keep = [];
  for (const p of q) {
    try {
      const d = await send(p);
      if (!d.ok) keep.push(p);
    } catch (e) {
      keep.push(p);
    }
  }
  localStorage.setItem(QUEUE_KEY, JSON.stringify(keep));
  if (keep.length < q.length) msg(`${q.length - keep.length} tally dari telefon telah dihantar.`);
}

async function save() {
  const p = collect();
  const err = validate(p, skus);
  if (err) return msg(err);
  localStorage.setItem('tally-staff', p.staff);
  try {
    const d = await send(p);
    if (!d.ok) return msg('Gagal: ' + d.error);
    msg(`Berjaya: ${d.saved} baris dihantar.`);
  } catch (e) {
    queue(p);
    msg('Tiada sambungan. Disimpan di telefon dan akan dihantar semula.');
  }
}

// Builds a plain-text summary for WhatsApp or any other app.
function summary(p) {
  let lebih = 0, kurang = 0;
  const rows = p.lines.map(l => {
    const b = Number(l.counted) - Number(l.dijangka);
    if (b > 0) lebih += b; else kurang += b;
    return `${l.kod}: ${l.dijangka} → ${l.counted} (${b > 0 ? '+' : ''}${b})${l.sebab ? ' – ' + l.sebab : ''}`;
  });
  return [
    `Tally ${p.sumber} | ${p.tarikh} | Shift ${p.shift} | ${p.staff}`,
    ...rows,
    `Jumlah lebih: +${lebih} | kurang: ${kurang}`
  ].join('\n');
}

async function share() {
  const text = summary(collect());
  if (navigator.share) {
    try { await navigator.share({ title: 'Tally Roti', text }); } catch (e) { /* dibatalkan */ }
  } else {
    await navigator.clipboard.writeText(text);
    msg('Disalin. Tampal ke WhatsApp.');
  }
}

const now = new Date();
$('tarikh').value = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
$('staff').value = localStorage.getItem('tally-staff') || '';
$('save').addEventListener('click', save);
$('share').addEventListener('click', share);
window.addEventListener('online', flushQueue);

ensureToken();
loadSkus().then(flushQueue);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
