'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const PROD = process.env.NODE_ENV === 'production';
const SITE = String(process.env.SITE_NAME || 'DeepArena Market').trim();
const AFFILIATE_EMAIL = String(process.env.AFFILIATE_EMAIL || 'ekajuniartha7@gmail.com').trim();
const BASE = String(process.env.BASE_URL || `http://localhost:${PORT}`).trim().replace(/\/$/, '');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const ADMIN_USER = String(process.env.ADMIN_USER || 'admin').trim();
const ADMIN_PASS = process.env.ADMIN_PASS || '';
const DEFAULT_ADMIN_PASS = 'ganti-dengan-password-panjang-minimal-12';

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error('PORT harus berupa angka antara 1 dan 65535.');
  process.exit(1);
}
try {
  const baseUrl = new URL(BASE);
  if (!['http:', 'https:'].includes(baseUrl.protocol)) throw new Error('protokol');
} catch {
  console.error('BASE_URL harus URL http/https yang valid, contoh: https://market.domainanda.com');
  process.exit(1);
}
if (AFFILIATE_EMAIL && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(AFFILIATE_EMAIL)) {
  console.error('AFFILIATE_EMAIL tidak valid.');
  process.exit(1);
}
if (PROD && (ADMIN_PASS.length < 12 || ADMIN_PASS === DEFAULT_ADMIN_PASS)) {
  console.error('ADMIN_PASS wajib diganti dengan password kuat (min. 12 karakter) saat NODE_ENV=production.');
  process.exit(1);
}
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const CLICKS_FILE = path.join(DATA_DIR, 'clicks.jsonl');
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(PRODUCTS_FILE)) fs.copyFileSync(path.join(__dirname, 'data', 'products.json'), PRODUCTS_FILE);

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const affiliateContact = AFFILIATE_EMAIL ? `<p>Kontak afiliasi: <a href="mailto:${esc(AFFILIATE_EMAIL)}">${esc(AFFILIATE_EMAIL)}</a></p>` : '';
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const PLAT = {
  shopee: { name: 'Shopee', className: 'platform-shopee' },
  tokopedia: { name: 'Tokopedia', className: 'platform-tokopedia' },
};
const platformClass = (p) => (PLAT[p.platform] || { className: 'platform-other' }).className;
const ALLOWED = ['shopee.co.id', 'shp.ee', 'shope.ee', 'tokopedia.com', 'tokopedia.link', 'tiktok.com'];
const hostOk = (u) => {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return false;
    return ALLOWED.some((h) => x.hostname === h || x.hostname.endsWith('.' + h));
  } catch { return false; }
};
const imgOk = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };

let writeLock = Promise.resolve();
const load = () => JSON.parse(fs.readFileSync(PRODUCTS_FILE, 'utf8'));
const save = (list) => {
  writeLock = writeLock.then(() => {
    const tmp = PRODUCTS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
    fs.renameSync(tmp, PRODUCTS_FILE);
  });
  return writeLock;
};
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '') || 'produk';
const clicks = () => {
  if (!fs.existsSync(CLICKS_FILE)) return [];
  return fs.readFileSync(CLICKS_FILE, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
};

// ---------- layout ----------
const layout = ({ title, desc, body, path: p = '/', jsonld, admin, nonce = '' }) => `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title><meta name="description" content="${esc(desc || '')}">
${admin ? '<meta name="robots" content="noindex,nofollow">' : `<link rel="canonical" href="${esc(BASE + p)}">`}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc || '')}"><meta property="og:type" content="website"><meta property="og:url" content="${esc(BASE + p)}">
<link rel="stylesheet" href="/style.css">${jsonld ? `<script type="application/ld+json" nonce="${esc(nonce)}">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head><body>
<header class="top"><a class="brand" href="/">${esc(SITE)}</a><nav><a href="/">Katalog</a><a href="/tentang">Tentang &amp; disclosure</a></nav></header>
<main>${body}</main>
<footer><p>${esc(SITE)} adalah situs rekomendasi independen. Kami dapat menerima komisi dari pembelian lewat tautan di sini, tanpa biaya tambahan bagi Anda. Harga dan stok ditentukan penjual di Shopee/Tokopedia dan dapat berubah. <a href="/tentang">Selengkapnya</a></p>${affiliateContact}</footer>
</body></html>`;

const card = (p) => {
  const pl = PLAT[p.platform] || { name: p.platform };
  return `<article class="card">
<a class="thumb ${platformClass(p)}" href="/p/${esc(p.slug)}">${p.image_url && imgOk(p.image_url) ? `<img loading="lazy" alt="${esc(p.name)}" src="${esc(p.image_url)}">` : `<span>${esc(p.category.slice(0, 1))}</span>`}</a>
<div class="cb"><span class="badge ${platformClass(p)}">${esc(pl.name)}</span> <span class="cat">${esc(p.category)}</span>
<h3><a href="/p/${esc(p.slug)}">${esc(p.name)}</a></h3>
<p class="price">${rp(p.price)}${/ESTIMASI/.test(p.price_status) ? ' <small>(estimasi)</small>' : ''}</p>
<a class="btn" rel="sponsored nofollow noopener" target="_blank" href="/go/${p.id}?src=list">Lihat di ${esc(pl.name)}</a></div></article>`;
};

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.locals.nonce = nonce;
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': `default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self' 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'`,
    ...(PROD ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  });
  if (req.path === '/admin' || req.path.startsWith('/admin/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '1h' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '50kb' }));

app.get('/healthz', (_, res) => {
  try {
    const list = load();
    if (!Array.isArray(list)) throw new Error('Data produk tidak valid.');
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
    res.set('Cache-Control', 'no-store').json({ ok: true, products: list.length, uptime: Math.round(process.uptime()) });
  } catch {
    res.set('Cache-Control', 'no-store').status(503).json({ ok: false });
  }
});

app.get('/', (req, res) => {
  const list = load().filter((p) => p.active);
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const plat = ['shopee', 'tokopedia'].includes(req.query.platform) ? req.query.platform : '';
  const cat = String(req.query.cat || '');
  const sort = ['rekomendasi', 'termurah', 'termahal'].includes(req.query.sort) ? req.query.sort : 'rekomendasi';
  const cats = [...new Set(list.map((p) => p.category))].sort();
  let items = list.filter((p) => (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) && (!plat || p.platform === plat) && (!cat || p.category === cat));
  if (sort === 'termurah') items.sort((a, b) => a.price - b.price);
  else if (sort === 'termahal') items.sort((a, b) => b.price - a.price);
  else items.sort((a, b) => a.rank - b.rank);
  const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;
  const body = `<section class="hero"><h1>Produk laris Shopee &amp; Tokopedia, dipilih dari data</h1>
<p>Kurasi ${list.length} produk dengan bukti permintaan nyata (jumlah terjual dan ulasan). Klik untuk lanjut belanja di marketplace.</p>
<form class="filters" method="get" action="/"><input name="q" value="${esc(q)}" placeholder="Cari produk atau kategori" aria-label="Cari">
<select name="platform" aria-label="Platform">${opt('', 'Semua platform', plat)}${opt('shopee', 'Shopee', plat)}${opt('tokopedia', 'Tokopedia', plat)}</select>
<select name="cat" aria-label="Kategori">${opt('', 'Semua kategori', cat)}${cats.map((c) => opt(c, c, cat)).join('')}</select>
<select name="sort" aria-label="Urutkan">${opt('rekomendasi', 'Rekomendasi', sort)}${opt('termurah', 'Harga terendah', sort)}${opt('termahal', 'Harga tertinggi', sort)}</select>
<button class="btn" type="submit">Terapkan</button></form></section>
${items.length ? `<section class="grid">${items.map(card).join('')}</section>` : '<p class="empty">Tidak ada produk yang cocok.</p>'}`;
  res.send(layout({ title: `${SITE} — Rekomendasi produk Shopee & Tokopedia`, desc: 'Katalog produk laris Shopee dan Tokopedia dengan bukti permintaan.', body, path: '/' }));
});

app.get('/p/:slug', (req, res) => {
  const p = load().find((x) => x.slug === req.params.slug && x.active);
  if (!p) return res.status(404).send(layout({ title: 'Tidak ditemukan', body: '<h1>Produk tidak ditemukan</h1><p><a href="/">Kembali ke katalog</a></p>' }));
  const pl = PLAT[p.platform];
  const body = `<nav class="crumb"><a href="/">Katalog</a> / ${esc(p.category)}</nav>
<div class="detail"><div class="thumb big ${platformClass(p)}">${p.image_url && imgOk(p.image_url) ? `<img alt="${esc(p.name)}" src="${esc(p.image_url)}">` : `<span>${esc(p.category.slice(0, 1))}</span>`}</div>
<div><span class="badge ${platformClass(p)}">${esc(pl.name)}</span> <span class="cat">${esc(p.category)}</span>
<h1>${esc(p.name)}</h1><p class="price big">${rp(p.price)}</p>
<p class="note">Status harga: ${esc(p.price_status)}. Harga berubah mengikuti voucher dan penjual.</p>
<h2>Bukti permintaan</h2><p>${esc(p.demand)}</p>
<a class="btn lg" rel="sponsored nofollow noopener" target="_blank" href="/go/${p.id}?src=detail">Cek harga &amp; beli di ${esc(pl.name)}</a>
<p class="note">Tautan ini bisa mengandung kode afiliasi. Anda tidak membayar lebih.</p></div></div>`;
  res.send(layout({
    title: `${p.name} — ${SITE}`, desc: `${p.name} di ${pl.name}. ${p.demand}`.slice(0, 200), body, path: `/p/${p.slug}`, nonce: res.locals.nonce,
    jsonld: { '@context': 'https://schema.org', '@type': 'Product', name: p.name, category: p.category, ...(p.image_url && imgOk(p.image_url) ? { image: p.image_url } : {}), offers: { '@type': 'Offer', priceCurrency: 'IDR', price: p.price, availability: 'https://schema.org/InStock', url: `${BASE}/p/${p.slug}` } },
  }));
});

const hits = new Map();
setInterval(() => {
  const cutoff = Date.now() - 60000;
  for (const [ip, times] of hits) {
    const active = times.filter((t) => t > cutoff);
    if (active.length) hits.set(ip, active);
    else hits.delete(ip);
  }
}, 60000).unref();
app.get('/go/:id', (req, res) => {
  const ip = req.ip;
  const now = Date.now();
  const h = (hits.get(ip) || []).filter((t) => now - t < 60000);
  h.push(now); hits.set(ip, h);
  if (h.length > 60) return res.status(429).send('Terlalu banyak permintaan.');
  const p = load().find((x) => String(x.id) === req.params.id && x.active);
  if (!p) return res.status(404).send('Produk tidak ditemukan.');
  const dest = p.affiliate_url && hostOk(p.affiliate_url) ? p.affiliate_url : p.search_url;
  if (!hostOk(dest)) return res.status(404).send('Tujuan tidak valid.');
  const rec = { t: new Date().toISOString(), id: p.id, plat: p.platform, aff: dest === p.affiliate_url, src: String(req.query.src || '').slice(0, 20), ref: String(req.get('referer') || '').slice(0, 120) };
  fs.appendFile(CLICKS_FILE, JSON.stringify(rec) + '\n', (err) => {
    if (err) console.error('Gagal mencatat klik:', err.message);
  });
  res.set('Cache-Control', 'no-store').redirect(302, dest);
});

app.get('/tentang', (req, res) => res.send(layout({
  title: `Tentang & disclosure — ${SITE}`, path: '/tentang', desc: 'Cara kerja situs dan disclosure afiliasi.',
  body: `<h1>Tentang &amp; disclosure</h1>
<p>${esc(SITE)} mengkurasi produk yang terbukti diminati di Shopee dan Tokopedia, berdasarkan jumlah terjual, ulasan, dan laporan tren pihak ketiga.</p>
<h2>Disclosure afiliasi</h2><p>Sebagian tautan adalah tautan afiliasi. Jika Anda membeli lewat tautan tersebut, kami dapat menerima komisi dari marketplace tanpa biaya tambahan bagi Anda. Komisi tidak memengaruhi apa yang kami tampilkan secara jujur tentang harga dan bukti permintaan.</p>
${AFFILIATE_EMAIL ? `<h2>Kontak afiliasi</h2><p>Untuk kerja sama atau pertanyaan terkait afiliasi, hubungi <a href="mailto:${esc(AFFILIATE_EMAIL)}">${esc(AFFILIATE_EMAIL)}</a>.</p>` : ''}
<h2>Batasan</h2><p>Kami bukan Shopee, Tokopedia, atau penjual. Pembelian, pengiriman, garansi, dan pengembalian dilayani marketplace dan penjual. Harga yang tampil adalah acuan saat riset dan dapat berbeda saat Anda membuka halaman penjual.</p>`,
})));

app.get('/robots.txt', (_, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /go/\nSitemap: ${BASE}/sitemap.xml\n`));
app.get('/sitemap.xml', (_, res) => {
  const urls = ['/', '/tentang', ...load().filter((p) => p.active).map((p) => `/p/${p.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(BASE + u)}</loc></url>`).join('')}</urlset>`);
});

// ---------- admin ----------
const CSRF = crypto.randomBytes(24).toString('hex');
const eq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const authFailures = new Map();
setInterval(() => {
  const cutoff = Date.now() - 15 * 60000;
  for (const [ip, times] of authFailures) {
    const active = times.filter((t) => t > cutoff);
    if (active.length) authFailures.set(ip, active);
    else authFailures.delete(ip);
  }
}, 60000).unref();
const auth = (req, res, next) => {
  if (!ADMIN_PASS) return res.status(503).send('Admin nonaktif: set ADMIN_PASS.');
  const now = Date.now();
  const failures = (authFailures.get(req.ip) || []).filter((t) => now - t < 15 * 60000);
  if (failures.length >= 10) {
    res.set('Retry-After', '900');
    return res.status(429).send('Terlalu banyak percobaan login. Coba lagi dalam 15 menit.');
  }
  const m = /^Basic (.+)$/.exec(req.get('authorization') || '');
  if (m) {
    const [u, ...rest] = Buffer.from(m[1], 'base64').toString().split(':');
    if (eq(u || '', ADMIN_USER) && eq(rest.join(':'), ADMIN_PASS)) {
      authFailures.delete(req.ip);
      return next();
    }
  }
  failures.push(now);
  authFailures.set(req.ip, failures);
  res.set('WWW-Authenticate', 'Basic realm="Admin", charset="UTF-8"').status(401).send('Login diperlukan.');
};
const csrf = (req, res, next) => (req.body && req.body._csrf && eq(String(req.body._csrf), CSRF) ? next() : res.status(403).send('CSRF token salah.'));
const A = (title, body) => layout({ title, body, admin: true, path: '/admin' });

app.get('/admin', auth, (req, res) => {
  const list = load();
  const c = clicks();
  const by = {}; c.forEach((k) => { by[k.id] = (by[k.id] || 0) + 1; });
  const missing = list.filter((p) => p.active && !p.affiliate_url).length;
  const rows = list.map((p) => `<tr><td>${p.rank}</td><td>${esc(p.name)}</td><td>${esc(p.platform)}</td><td>${rp(p.price)}</td>
<td>${p.affiliate_url ? '<span class="ok">terisi</span>' : '<span class="warn">kosong</span>'}</td><td>${p.active ? 'ya' : 'tidak'}</td><td>${by[p.id] || 0}</td>
<td><a href="/admin/edit/${p.id}">Edit</a></td></tr>`).join('');
  res.send(A('Admin', `<h1>Admin</h1>
<p>Total klik: <b>${c.length}</b> · Klik via tautan afiliasi: <b>${c.filter((k) => k.aff).length}</b> · Produk tanpa tautan afiliasi: <b class="${missing ? 'warn' : 'ok'}">${missing}</b></p>
${missing ? '<p class="note">Produk bertanda "kosong" mengarah ke pencarian biasa dan TIDAK menghasilkan komisi. Isi dengan tautan dari dashboard afiliasi Anda.</p>' : ''}
<p><a class="btn" href="/admin/new">+ Produk baru</a> <a class="btn alt" href="/admin/export.csv">Ekspor CSV</a></p>
<table><thead><tr><th>#</th><th>Produk</th><th>Platform</th><th>Harga</th><th>Link afiliasi</th><th>Aktif</th><th>Klik</th><th></th></tr></thead><tbody>${rows}</tbody></table>`));
});

const form = (p, err) => {
  const v = (k) => esc(p[k] ?? '');
  return A(p.id ? 'Edit produk' : 'Produk baru', `<h1>${p.id ? 'Edit' : 'Produk baru'}</h1>${err ? `<p class="warn">${esc(err)}</p>` : ''}
<form method="post" action="/admin/save" class="aform"><input type="hidden" name="_csrf" value="${CSRF}"><input type="hidden" name="id" value="${v('id')}">
<label>Nama<input name="name" required maxlength="160" value="${v('name')}"></label>
<label>Kategori<input name="category" required maxlength="60" value="${v('category')}"></label>
<label>Platform<select name="platform"><option value="shopee"${p.platform === 'shopee' ? ' selected' : ''}>Shopee</option><option value="tokopedia"${p.platform === 'tokopedia' ? ' selected' : ''}>Tokopedia</option></select></label>
<label>Harga (Rp)<input name="price" type="number" min="0" required value="${v('price')}"></label>
<label>Status harga<input name="price_status" maxlength="120" value="${v('price_status')}"></label>
<label>Peringkat (1 = teratas)<input name="rank" type="number" min="1" value="${v('rank')}"></label>
<label>Bukti permintaan<textarea name="demand" rows="4" maxlength="600">${v('demand')}</textarea></label>
<label>Link afiliasi (https, shopee.co.id / shp.ee / tokopedia.com / tokopedia.link / tiktok.com)<input name="affiliate_url" maxlength="500" value="${v('affiliate_url')}"></label>
<label>Link cadangan (pencarian/toko)<input name="search_url" maxlength="500" value="${v('search_url')}"></label>
<label>URL gambar (https, milik Anda atau berlisensi)<input name="image_url" maxlength="500" value="${v('image_url')}"></label>
<label class="chk"><input type="checkbox" name="active" value="1"${p.active !== false ? ' checked' : ''}> Tampilkan di situs</label>
<button class="btn" type="submit">Simpan</button> <a href="/admin">Batal</a></form>
${p.id ? `<form method="post" action="/admin/delete" class="del"><input type="hidden" name="_csrf" value="${CSRF}"><input type="hidden" name="id" value="${p.id}"><button class="btn danger" type="submit">Hapus produk</button></form>` : ''}`);
};
app.get('/admin/new', auth, (req, res) => res.send(form({ platform: 'shopee', active: true })));
app.get('/admin/edit/:id', auth, (req, res) => {
  const p = load().find((x) => String(x.id) === req.params.id);
  p ? res.send(form(p)) : res.status(404).send('Tidak ada.');
});
app.post('/admin/save', auth, csrf, async (req, res) => {
  const b = req.body;
  const list = load();
  const data = {
    name: String(b.name || '').trim().slice(0, 160), category: String(b.category || '').trim().slice(0, 60),
    platform: b.platform === 'tokopedia' ? 'tokopedia' : 'shopee', price: Math.max(0, +b.price || 0),
    price_status: String(b.price_status || '').slice(0, 120), demand: String(b.demand || '').slice(0, 600),
    affiliate_url: String(b.affiliate_url || '').trim(), search_url: String(b.search_url || '').trim(),
    image_url: String(b.image_url || '').trim(), active: b.active === '1',
  };
  const back = { ...b, ...data };
  if (!data.name || !data.category) return res.status(400).send(form(back, 'Nama dan kategori wajib diisi.'));
  if (data.affiliate_url && !hostOk(data.affiliate_url)) return res.status(400).send(form(back, 'Link afiliasi harus https dan berasal dari domain Shopee/Tokopedia/TikTok.'));
  if (!hostOk(data.search_url)) return res.status(400).send(form(back, 'Link cadangan wajib diisi (https, domain Shopee/Tokopedia).'));
  if (data.image_url && !imgOk(data.image_url)) return res.status(400).send(form(back, 'URL gambar harus https.'));
  const rank = +b.rank || list.length + 1;
  if (b.id) {
    const i = list.findIndex((x) => String(x.id) === String(b.id));
    if (i < 0) return res.status(404).send('Tidak ada.');
    list[i] = { ...list[i], ...data, rank };
  } else {
    const id = Math.max(0, ...list.map((x) => x.id)) + 1;
    let slug = slugify(data.name); while (list.some((x) => x.slug === slug)) slug += '-' + id;
    list.push({ id, slug, ...data, rank, commission_rate: 0 });
  }
  await save(list);
  res.redirect('/admin');
});
app.post('/admin/delete', auth, csrf, async (req, res) => {
  await save(load().filter((x) => String(x.id) !== String(req.body.id)));
  res.redirect('/admin');
});
app.get('/admin/export.csv', auth, (req, res) => {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`;
  const by = {}; clicks().forEach((k) => { by[k.id] = (by[k.id] || 0) + 1; });
  const head = 'id,nama,platform,kategori,harga,affiliate_url,aktif,klik\n';
  res.type('text/csv').set('Content-Disposition', 'attachment; filename="produk.csv"')
    .send(head + load().map((p) => [p.id, q(p.name), p.platform, q(p.category), p.price, q(p.affiliate_url), p.active, by[p.id] || 0].join(',')).join('\n'));
});

app.use((req, res) => res.status(404).send(layout({ title: 'Tidak ditemukan', body: '<h1>Halaman tidak ditemukan</h1><p><a href="/">Kembali ke katalog</a></p>' })));
app.use((err, req, res, next) => { console.error(err); res.status(500).send('Terjadi kesalahan server.'); });

if (require.main === module) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`${SITE} berjalan di ${BASE || `http://localhost:${PORT}`}`);
  });
  const shutdown = (signal) => {
    console.log(`${signal} diterima, menutup server...`);
    const forceExit = setTimeout(() => process.exit(1), 10000);
    forceExit.unref();
    server.close(() => {
      clearTimeout(forceExit);
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
module.exports = app;
