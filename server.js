'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const PROD = process.env.NODE_ENV === 'production';
const SITE = String(process.env.SITE_NAME || 'RacikCuan Market').trim();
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
const rp = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const affiliateContact = AFFILIATE_EMAIL ? `<p>Kontak afiliasi: <a href="mailto:${esc(AFFILIATE_EMAIL)}">${esc(AFFILIATE_EMAIL)}</a></p>` : '';
const PLAT = {
  shopee: { name: 'Shopee', className: 'platform-shopee' },
  tokopedia: { name: 'Tokopedia', className: 'platform-tokopedia' },
};
const platformClass = (p) => (PLAT[p.platform] || { className: 'platform-other' }).className;
const CAT_ICON = {
  Fashion: '👕', Kecantikan: '💄', Elektronik: '📱', 'Makanan & Minuman': '🍵',
  'Rumah Tangga': '🏠', 'Perawatan Tubuh': '🧴', 'Aksesoris HP': '🔌', Kesehatan: '🩺',
  'Perbaikan Rumah/Pertukangan': '🛠️', 'Lainnya (hobi/hewan/olahraga/pertanian)': '🐾',
};
const categoryIcon = (p) => CAT_ICON[p.category] || '🛍️';
const DEFAULT_STORE = { name: 'RacikCuan Kurasi', slug: 'racikcuan-kurasi', tagline: 'Pilihan produk terkurasi.', location: 'Indonesia' };
const storeOf = (p) => ({
  name: String(p.store_name || DEFAULT_STORE.name).trim(),
  slug: String(p.store_slug || DEFAULT_STORE.slug).trim(),
  tagline: String(p.store_tagline || DEFAULT_STORE.tagline).trim(),
  location: String(p.store_location || DEFAULT_STORE.location).trim(),
});
const storeTone = (slug) => {
  let n = 0;
  for (const ch of String(slug)) n = (n + ch.charCodeAt(0)) % 6;
  return `store-tone-${n}`;
};
const storeAvatar = (s) => `<span class="store-avatar ${storeTone(s.slug)}" aria-hidden="true">${esc(s.name.slice(0, 1).toUpperCase())}</span>`;
const productMedia = (p) => p.image_url && imgOk(p.image_url)
  ? `<img loading="lazy" alt="${esc(p.name)}" src="${esc(p.image_url)}">`
  : `<span class="product-emoji" aria-hidden="true">${categoryIcon(p)}</span>`;
const storesFrom = (list) => {
  const map = new Map();
  for (const p of list.filter((x) => x.active)) {
    const s = storeOf(p);
    if (!map.has(s.slug)) map.set(s.slug, { ...s, count: 0, categories: new Set() });
    const row = map.get(s.slug);
    row.count += 1;
    row.categories.add(p.category);
  }
  return [...map.values()].map((s) => ({ ...s, categories: [...s.categories].sort() })).sort((a, b) => a.name.localeCompare(b.name, 'id'));
};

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

// ---------- components ----------
const layout = ({ title, desc, body, path: p = '/', jsonld, admin, nonce = '' }) => `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#f4ecdc">
<title>${esc(title)}</title><meta name="description" content="${esc(desc || '')}">
${admin ? '<meta name="robots" content="noindex,nofollow">' : `<link rel="canonical" href="${esc(BASE + p)}">`}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc || '')}"><meta property="og:type" content="website"><meta property="og:url" content="${esc(BASE + p)}">
<link rel="stylesheet" href="/style.css">${jsonld ? `<script type="application/ld+json" nonce="${esc(nonce)}">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head><body class="grain">
<a class="skip-link" href="#main-content">Lewati ke konten</a>
<header class="site-header"><div class="header-inner">
<a class="brand" href="/" aria-label="${esc(SITE)} — beranda"><span class="brand-name">RacikCuan</span><span class="brand-sub">Market</span></a>
<nav class="main-nav" id="main-nav" aria-label="Navigasi utama"><a href="/">Katalog</a><a href="/toko">Toko</a><a href="/panduan">Panduan</a><a href="/tentang">Tentang</a><a class="cart-nav" href="/keranjang" aria-label="Buka keranjang"><span aria-hidden="true">🛒</span> Keranjang <span id="cart-count">0</span></a></nav>
<button class="menu-toggle" type="button" aria-label="Buka menu" aria-controls="main-nav" aria-expanded="false">☰</button>
</div></header>
<main id="main-content">${body}</main>
<footer class="site-footer"><div class="footer-inner">
<div><a class="brand footer-brand" href="/"><span class="brand-name">RacikCuan</span><span class="brand-sub">Market</span></a><p>Marketplace pilihan untuk menemukan produk menarik dari Shopee dan Tokopedia—dikurasi dengan hati, dibandingkan dengan jujur.</p></div>
<div><h3>Jelajahi</h3><a href="/">Katalog produk</a><a href="/toko">Daftar toko</a><a href="/panduan">Panduan belanja</a><a href="/keranjang">Keranjang</a></div>
<div><h3>Informasi</h3><a href="/tentang">Tentang &amp; disclosure</a>${affiliateContact}</div>
</div><p class="footer-bottom">© ${new Date().getFullYear()} ${esc(SITE)}. Harga dan stok dapat berubah sesuai marketplace.</p></footer>
<script src="/app.js" defer></script>
</body></html>`;

const card = (p) => {
  const pl = PLAT[p.platform] || { name: p.platform };
  const store = storeOf(p);
  return `<article class="product-card">
<a class="product-media ${platformClass(p)}" href="/p/${esc(p.slug)}">${productMedia(p)}<span class="badge ${platformClass(p)}">${esc(pl.name)}</span><span class="media-category">${esc(p.category)}</span></a>
<div class="product-body"><a class="store-link" href="/toko/${esc(store.slug)}">${esc(store.name)}</a>
<h3><a href="/p/${esc(p.slug)}">${esc(p.name)}</a></h3>
<div class="price-row"><p class="price">${rp(p.price)}${/ESTIMASI/.test(p.price_status) ? ' <small>(estimasi)</small>' : ''}</p><span class="stock-note">Stok marketplace</span></div>
<div class="card-actions"><button class="btn btn-ghost add-to-cart" type="button" data-add-id="${p.id}" data-name="${esc(p.name)}" data-price="${p.price}" data-platform="${esc(p.platform)}" data-store="${esc(store.name)}" data-slug="${esc(p.slug)}" data-category="${esc(p.category)}" aria-label="Tambahkan ${esc(p.name)} ke keranjang">+ Keranjang</button><a class="btn btn-buy" rel="sponsored nofollow noopener" target="_blank" href="/go/${p.id}?src=list">Lihat</a></div></div></article>`;
};

const storeCard = (s) => `<a class="store-card" href="/toko/${esc(s.slug)}">${storeAvatar(s)}<div class="store-card-body"><h3>${esc(s.name)}</h3><p>${esc(s.tagline)}</p><span>${s.count} produk · ${s.categories.length} kategori</span></div><span class="store-arrow" aria-hidden="true">→</span></a>`;
const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;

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
  if (req.path === '/admin' || req.path.startsWith('/admin/') || req.path === '/keranjang' || req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '1h' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '50kb' }));

app.get('/healthz', (_, res) => {
  try {
    const list = load();
    if (!Array.isArray(list)) throw new Error('Data produk tidak valid.');
    fs.accessSync(DATA_DIR, fs.constants.W_OK);
    res.set('Cache-Control', 'no-store').json({ ok: true, products: list.length, stores: storesFrom(list).length, uptime: Math.round(process.uptime()) });
  } catch {
    res.set('Cache-Control', 'no-store').status(503).json({ ok: false });
  }
});

app.get('/', (req, res) => {
  const all = load().filter((p) => p.active);
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const plat = ['shopee', 'tokopedia'].includes(req.query.platform) ? req.query.platform : '';
  const cat = String(req.query.cat || '');
  const toko = String(req.query.toko || '');
  const sort = ['rekomendasi', 'termurah', 'termahal'].includes(req.query.sort) ? req.query.sort : 'rekomendasi';
  const cats = [...new Set(all.map((p) => p.category))].sort((a, b) => a.localeCompare(b, 'id'));
  const stores = storesFrom(all);
  let items = all.filter((p) => {
    const store = storeOf(p);
    const matchesQ = !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || store.name.toLowerCase().includes(q);
    return matchesQ && (!plat || p.platform === plat) && (!cat || p.category === cat) && (!toko || store.slug === toko);
  });
  if (sort === 'termurah') items.sort((a, b) => a.price - b.price);
  else if (sort === 'termahal') items.sort((a, b) => b.price - a.price);
  else items.sort((a, b) => a.rank - b.rank);

  const filterText = [q ? `“${q}”` : '', cat, toko ? stores.find((s) => s.slug === toko)?.name : ''].filter(Boolean).join(' · ');
  const isFiltered = Boolean(q || cat || toko || plat);
  const hero = isFiltered
    ? `<section class="page-hero compact"><span class="eyebrow">Katalog RacikCuan</span><h1>${filterText ? `Pilihan untuk ${esc(filterText)}` : 'Temukan produk yang Anda cari.'}</h1><p>Bandingkan harga, kenali tokonya, dan simpan produk pilihan ke keranjang.</p></section>`
    : `<section class="hero"><div class="hero-copy"><p class="hero-kicker"><span aria-hidden="true"></span>Harga Shopee &amp; Tokopedia diperbarui setiap pagi</p><h1>Belanja rapi dimulai dari <em>produk yang tepat.</em></h1><p>RacikCuan membandingkan produk pilihan dari berbagai toko—lalu menyajikan harga, informasi toko, dan panduan jujur agar Anda mudah memilih.</p><div class="hero-actions"><a class="btn btn-primary" href="#produk">Bandingkan produk <span aria-hidden="true">→</span></a><a class="btn btn-outline" href="/panduan">Baca panduan</a></div></div><div class="hero-visual"><div class="hero-image-frame"><img src="/img/hero-market.jpg" alt="Koleksi produk fashion, kecantikan, gadget, dan rumah dalam satu meja" width="1200" height="900"></div><dl class="hero-stats"><div><dt>Produk pilihan</dt><dd>${all.length}</dd></div><div><dt>Toko kurasi</dt><dd>${stores.length}</dd></div><div><dt>Marketplace</dt><dd>2</dd></div></dl></div></section>
<section class="zone-grid"><article class="zone-card"><span class="zone-number">01</span><h2>Zona produk</h2><p>Fashion, kecantikan, gadget, hingga perlengkapan rumah. Setiap produk ditampilkan dengan harga acuan dan tautan langsung ke marketplace.</p><a class="text-link" href="#produk">Jelajahi produk →</a></article><article class="zone-card"><span class="zone-number">02</span><h2>Zona toko</h2><p>Kenali toko di balik setiap pilihan. Telusuri kolepsi per toko dan bandingkan produk dari kategori yang sama.</p><a class="text-link" href="/toko">Lihat semua toko →</a></article></section>`;
  const storeSection = !isFiltered && stores.length ? `<section class="stores-section"><div class="section-heading"><div><h2>Toko pilihan</h2><span>Beragam toko, satu tempat.</span></div><a class="text-link" href="/toko">Lihat semua toko →</a></div><div class="store-grid">${stores.slice(0, 4).map(storeCard).join('')}</div></section>` : '';
  const catalog = `<section class="catalog-section" id="produk"><div class="section-heading"><div><h2>${isFiltered ? 'Hasil pencarian' : 'Pilihan redaksi'}</h2><span>${items.length} produk ditemukan${filterText ? ` untuk ${esc(filterText)}` : '—diuji, dibandingkan, dan dipilih untuk Anda.'}</span></div></div>
<form class="filters" method="get" action="/">${q ? `<input type="hidden" name="q" value="${esc(q)}">` : ''}${cat ? `<input type="hidden" name="cat" value="${esc(cat)}">` : ''}${toko ? `<input type="hidden" name="toko" value="${esc(toko)}">` : ''}
<select name="platform" aria-label="Platform">${opt('', 'Semua marketplace', plat)}${opt('shopee', 'Shopee', plat)}${opt('tokopedia', 'Tokopedia', plat)}</select>
<select name="sort" aria-label="Urutkan">${opt('rekomendasi', 'Rekomendasi', sort)}${opt('termurah', 'Harga terendah', sort)}${opt('termahal', 'Harga tertinggi', sort)}</select><button class="btn btn-dark" type="submit">Terapkan</button></form>
${items.length ? `<div class="product-grid">${items.map(card).join('')}</div>` : '<div class="empty-state"><span>🔎</span><h3>Produk tidak ditemukan</h3><p>Coba kata kunci atau kategori lain.</p><a class="btn" href="/">Kembali ke katalog</a></div>'}</section>`;
  const extras = !isFiltered ? `<section class="process-section" id="cara-kami"><div class="section-heading"><div><span class="eyebrow">Cara kami memilih</span><h2>Sedikit lebih teliti, jauh lebih tenang.</h2></div><p>Kami menyeleksi produk dan toko agar Anda tidak perlu membandingkan semuanya sendirian.</p></div><div class="process-grid"><article><span>01</span><h3>Toko terkurasi</h3><p>Kami mengelompokkan produk berdasarkan toko dan kategori agar koleksi mudah ditelusuri.</p></article><article><span>02</span><h3>Harga dibandingkan</h3><p>Harga acuan dari Shopee dan Tokopedia ditampilkan apa adanya, termasuk status estimasi.</p></article><article><span>03</span><h3>Informasi jujur</h3><p>Bukti permintaan, batasan harga, dan disclosure afiliasi dijelaskan tanpa menyembunyikan detail.</p></article></div></section>
<section class="editorial-feature"><img src="/img/editorial-market.jpg" alt="Paket produk pilihan dan ponsel di atas kursi rotan" width="1200" height="900" loading="lazy"><div><span class="eyebrow">Catatan RacikCuan</span><h2>Belanja bukan sekadar mencari harga termurah.</h2><p>Produk yang tepat adalah produk yang sesuai kebutuhan, datang dari toko yang jelas, dan memiliki informasi yang bisa dipercaya. Itulah yang kami coba bawa ke setiap halaman.</p><a class="btn btn-outline" href="/tentang">Kenali RacikCuan →</a></div></section>
<section class="guide-preview"><div class="section-heading"><div><span class="eyebrow">Panduan belanja</span><h2>Sebelum klik beli, baca dulu.</h2></div><a class="text-link" href="/panduan">Semua panduan →</a></div><div class="guide-grid"><a href="/panduan#memilih-toko"><span>01</span><h3>Memilih toko yang tepercaya</h3><p>Periksa reputasi, kelengkapan informasi, dan jejak penjual.</p></a><a href="/panduan#membandingkan-harga"><span>02</span><h3>Membandingkan harga dengan benar</h3><p>Hitung ongkir, voucher, dan variasi ukuran sebelum memutuskan.</p></a><a href="/panduan#belanja-aman"><span>03</span><h3>Belanja marketplace dengan aman</h3><p>Gunakan pembayaran internal dan simpan bukti transaksi.</p></a></div></section>` : '';
  const body = `${hero}<section class="category-section"><div class="section-heading"><h2>Kategori</h2><span>Pilih sesuai kebutuhan</span></div><div class="category-chips"><a class="chip ${!cat ? 'active' : ''}" href="/">Semua</a>${cats.map((c) => `<a class="chip ${cat === c ? 'active' : ''}" href="/?cat=${encodeURIComponent(c)}">${categoryIcon({ category: c })} ${esc(c)}</a>`).join('')}</div></section>${storeSection}${catalog}${extras}`;
  res.send(layout({ title: `${SITE} — Marketplace pilihan Shopee & Tokopedia`, desc: 'Temukan produk pilihan dari berbagai toko di Shopee dan Tokopedia.', body, path: '/' }));
});

app.get('/toko', (req, res) => {
  const stores = storesFrom(load());
  const body = `<section class="page-hero"><span class="eyebrow">Mitra &amp; kurasi</span><h1>Toko pilihan di ${esc(SITE)}</h1><p>Temukan produk dari berbagai kategori dan toko terkurasi.</p></section>
${stores.length ? `<div class="store-grid store-directory">${stores.map(storeCard).join('')}</div>` : '<p class="empty-state">Belum ada toko aktif.</p>'}`;
  res.send(layout({ title: `Daftar toko — ${SITE}`, desc: 'Daftar toko pilihan di RacikCuan Market.', body, path: '/toko' }));
});

app.get('/toko/:slug', (req, res) => {
  const all = load().filter((p) => p.active);
  const store = storesFrom(all).find((s) => s.slug === req.params.slug);
  if (!store) return res.status(404).send(layout({ title: 'Toko tidak ditemukan', body: '<section class="empty-state"><h1>Toko tidak ditemukan</h1><a class="btn" href="/toko">Kembali ke daftar toko</a></section>', path: '/toko' }));
  const items = all.filter((p) => storeOf(p).slug === store.slug).sort((a, b) => a.rank - b.rank);
  const body = `<nav class="breadcrumb"><a href="/">Katalog</a> / <a href="/toko">Toko</a> / ${esc(store.name)}</nav>
<section class="store-banner">${storeAvatar(store)}<div><span class="eyebrow">Toko kurasi</span><h1>${esc(store.name)}</h1><p>${esc(store.tagline)}</p><div class="store-meta"><span>📍 ${esc(store.location)}</span><span>${store.count} produk</span><span>${store.categories.length} kategori</span></div></div></section>
<div class="section-heading"><div><h2>Produk dari toko ini</h2><span>${items.length} produk tersedia</span></div></div><div class="product-grid">${items.map(card).join('')}</div>`;
  res.send(layout({ title: `${store.name} — ${SITE}`, desc: store.tagline, body, path: `/toko/${store.slug}` }));
});

app.get('/p/:slug', (req, res) => {
  const all = load();
  const p = all.find((x) => x.slug === req.params.slug && x.active);
  if (!p) return res.status(404).send(layout({ title: 'Produk tidak ditemukan', body: '<section class="empty-state"><h1>Produk tidak ditemukan</h1><a class="btn" href="/">Kembali ke katalog</a></section>', path: '/' }));
  const pl = PLAT[p.platform];
  const store = storeOf(p);
  const related = all.filter((x) => x.active && x.id !== p.id && (storeOf(x).slug === store.slug || x.category === p.category)).slice(0, 4);
  const body = `<nav class="breadcrumb"><a href="/">Katalog</a> / <a href="/?cat=${encodeURIComponent(p.category)}">${esc(p.category)}</a> / <a href="/toko/${esc(store.slug)}">${esc(store.name)}</a></nav>
<div class="product-detail"><div class="detail-media ${platformClass(p)}">${productMedia(p)}<span class="badge ${platformClass(p)}">${esc(pl.name)}</span></div>
<div class="detail-info"><span class="eyebrow">${esc(p.category)}</span><h1>${esc(p.name)}</h1><a class="detail-store" href="/toko/${esc(store.slug)}">${storeAvatar(store)}<span><b>${esc(store.name)}</b><small>${esc(store.location)}</small></span></a>
<p class="price detail-price">${rp(p.price)}${/ESTIMASI/.test(p.price_status) ? ' <small>(estimasi)</small>' : ''}</p><p class="note">Status harga: ${esc(p.price_status)}. Harga berubah mengikuti voucher dan penjual.</p>
<div class="detail-actions"><button class="btn add-to-cart" type="button" data-add-id="${p.id}" data-name="${esc(p.name)}" data-price="${p.price}" data-platform="${esc(p.platform)}" data-store="${esc(store.name)}" data-slug="${esc(p.slug)}" data-category="${esc(p.category)}">+ Tambah ke keranjang</button><a class="btn btn-buy" rel="sponsored nofollow noopener" target="_blank" href="/go/${p.id}?src=detail">Beli di ${esc(pl.name)}</a></div>
<div class="info-box"><h3>Bukti permintaan</h3><p>${esc(p.demand)}</p></div><p class="note">Tautan bisa mengandung kode afiliasi. Anda tidak membayar lebih. Pembelian, pengiriman, dan garansi ditangani marketplace serta penjual.</p></div></div>
${related.length ? `<section class="related-section"><div class="section-heading"><div><h2>Produk terkait</h2><span>Pilihan lain yang mungkin Anda suka.</span></div></div><div class="product-grid">${related.map(card).join('')}</div></section>` : ''}`;
  res.send(layout({
    title: `${p.name} — ${SITE}`, desc: `${p.name} di ${pl.name}. ${p.demand}`.slice(0, 200), body, path: `/p/${p.slug}`, nonce: res.locals.nonce,
    jsonld: { '@context': 'https://schema.org', '@type': 'Product', name: p.name, category: p.category, brand: { '@type': 'Brand', name: store.name }, ...(p.image_url && imgOk(p.image_url) ? { image: p.image_url } : {}), offers: { '@type': 'Offer', priceCurrency: 'IDR', price: p.price, availability: 'https://schema.org/InStock', url: `${BASE}/p/${p.slug}` } },
  }));
});

app.get('/keranjang', (req, res) => {
  const body = `<section class="page-hero compact"><span class="eyebrow">Belanja lebih rapi</span><h1>Keranjang Anda</h1><p>Simpan produk pilihan, lalu lanjutkan pembelian per marketplace.</p></section>
<div class="cart-layout"><section class="cart-items" id="cart-items" aria-live="polite"><div class="cart-loading">Memuat keranjang…</div></section><aside class="cart-summary" id="cart-summary"><h2>Ringkasan</h2><div id="cart-total">Rp0</div><p class="note">Checkout dilakukan di Shopee/Tokopedia. Tombol beli tersedia pada setiap produk.</p><a class="btn btn-dark" href="/">Lanjut belanja</a></aside></div>
<noscript><p class="empty-state">Aktifkan JavaScript untuk menggunakan keranjang.</p></noscript>`;
  res.send(layout({ title: `Keranjang — ${SITE}`, desc: 'Keranjang belanja RacikCuan Market.', body, path: '/keranjang' }));
});

app.get('/api/products', (_, res) => {
  const products = load().filter((p) => p.active).map((p) => ({
    id: p.id, slug: p.slug, name: p.name, price: p.price, platform: p.platform,
    category: p.category, store: storeOf(p).name, image_url: p.image_url && imgOk(p.image_url) ? p.image_url : '',
  }));
  res.set('Cache-Control', 'no-store').json({ products });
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

app.get('/panduan', (req, res) => res.send(layout({
  title: `Panduan belanja — ${SITE}`, path: '/panduan', desc: 'Panduan memilih toko, membandingkan harga, dan belanja marketplace dengan aman.',
  body: `<section class="page-hero"><span class="eyebrow">Panduan RacikCuan</span><h1>Belanja lebih tenang, langkah demi langkah.</h1><p>Catatan singkat sebelum memilih produk, membandingkan harga, dan menyelesaikan pembelian di marketplace.</p></section>
<div class="guide-list"><article id="memilih-toko"><span class="guide-index">01</span><div><h2>Memilih toko yang tepercaya</h2><p>Mulai dari reputasi toko, rating penjual, kelengkapan alamat, dan konsistensi ulasan. Jangan hanya melihat harga terendah—pastikan produk yang ditawarkan sesuai deskripsi dan variasi yang Anda pilih.</p><ul><li>Periksa usia akun dan respons penjual.</li><li>Baca ulasan yang menyebut pengiriman dan kualitas barang.</li><li>Waspadai harga yang terlalu jauh di bawah pasaran.</li></ul></div></article>
<article id="membandingkan-harga"><span class="guide-index">02</span><div><h2>Membandingkan harga dengan benar</h2><p>Harga yang terlihat belum tentu harga akhir. Masukkan ongkir, voucher, cashback, dan perbedaan ukuran atau isi paket. Bandingkan total biaya untuk produk yang benar-benar setara.</p><ul><li>Periksa berat dan tujuan pengiriman.</li><li>Pastikan voucher dapat digunakan di toko tersebut.</li><li>Bandingkan harga per satuan, bukan hanya harga kemasan.</li></ul></div></article>
<article id="belanja-aman"><span class="guide-index">03</span><div><h2>Belanja marketplace dengan aman</h2><p>Gunakan metode pembayaran resmi marketplace, lakukan komunikasi di dalam aplikasi, dan simpan bukti transaksi. Hindari transfer langsung atau memberikan kode OTP kepada siapa pun.</p><ul><li>Periksa kembali alamat dan variasi produk.</li><li>Simpan tangkapan layar pesanan dan pembayaran.</li><li>Ajukan komplain atau pengembalian melalui marketplace.</li></ul></div></article></div>`,
})));

app.get('/tentang', (req, res) => res.send(layout({
  title: `Tentang & disclosure — ${SITE}`, path: '/tentang', desc: 'Cara kerja marketplace dan disclosure afiliasi.',
  body: `<section class="page-hero"><span class="eyebrow">Tentang kami</span><h1>Belanja pilihan, dengan informasi yang jelas.</h1><p>${esc(SITE)} mengkurasi produk dari berbagai toko dan marketplace berdasarkan harga, kategori, dan bukti permintaan.</p></section>
<div class="content-grid"><section class="content-card"><h2>Cara kerja</h2><p>Anda dapat mencari produk, mengunjungi halaman toko, dan menyimpan produk ke keranjang. Pembelian akhirnya dilakukan di Shopee atau Tokopedia melalui tautan marketplace.</p></section>
<section class="content-card"><h2>Disclosure afiliasi</h2><p>Sebagian tautan adalah tautan afiliasi. Jika Anda membeli lewat tautan tersebut, kami dapat menerima komisi tanpa biaya tambahan bagi Anda. Komisi tidak memengaruhi informasi harga dan bukti permintaan yang ditampilkan.</p></section>
<section class="content-card"><h2>Kontak afiliasi</h2><p>Untuk kerja sama atau pertanyaan terkait afiliasi, hubungi <a href="mailto:${esc(AFFILIATE_EMAIL)}">${esc(AFFILIATE_EMAIL)}</a>.</p></section>
<section class="content-card"><h2>Batasan</h2><p>Kami bukan Shopee, Tokopedia, atau penjual. Pembelian, pengiriman, garansi, dan pengembalian dilayani marketplace dan penjual. Harga yang tampil adalah acuan saat riset dan dapat berubah.</p></section></div>`,
})));

app.get('/robots.txt', (_, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /go/\nDisallow: /keranjang\nDisallow: /api/\nSitemap: ${BASE}/sitemap.xml\n`));
app.get('/sitemap.xml', (_, res) => {
  const list = load().filter((p) => p.active);
  const urls = ['/', '/toko', '/panduan', '/tentang', ...storesFrom(list).map((s) => `/toko/${s.slug}`), ...list.map((p) => `/p/${p.slug}`)];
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
  const rows = list.map((p) => `<tr><td>${p.rank}</td><td>${esc(p.name)}</td><td>${esc(storeOf(p).name)}</td><td>${esc(p.platform)}</td><td>${rp(p.price)}</td>
<td>${p.affiliate_url ? '<span class="ok">terisi</span>' : '<span class="warn">kosong</span>'}</td><td>${p.active ? 'ya' : 'tidak'}</td><td>${by[p.id] || 0}</td>
<td><a href="/admin/edit/${p.id}">Edit</a></td></tr>`).join('');
  res.send(A('Admin', `<h1>Admin marketplace</h1>
<p>Total klik: <b>${c.length}</b> · Klik via tautan afiliasi: <b>${c.filter((k) => k.aff).length}</b> · Produk tanpa tautan afiliasi: <b class="${missing ? 'warn' : 'ok'}">${missing}</b></p>
${missing ? '<p class="note">Produk bertanda "kosong" mengarah ke pencarian biasa dan TIDAK menghasilkan komisi. Isi dengan tautan dari dashboard afiliasi Anda.</p>' : ''}
<p><a class="btn" href="/admin/new">+ Produk baru</a> <a class="btn alt" href="/admin/export.csv">Ekspor CSV</a></p>
<div class="table-wrap"><table><thead><tr><th>#</th><th>Produk</th><th>Toko</th><th>Platform</th><th>Harga</th><th>Link afiliasi</th><th>Aktif</th><th>Klik</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`));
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
<fieldset class="form-section"><legend>Informasi toko</legend>
<label>Nama toko<input name="store_name" maxlength="80" value="${v('store_name')}"></label>
<label>Slug toko<input name="store_slug" maxlength="60" value="${v('store_slug')}" placeholder="fashion-street"></label>
<label>Deskripsi singkat toko<input name="store_tagline" maxlength="160" value="${v('store_tagline')}"></label>
<label>Lokasi toko<input name="store_location" maxlength="80" value="${v('store_location')}"></label></fieldset>
<label>Link afiliasi (https, shopee.co.id / shp.ee / tokopedia.com / tokopedia.link / tiktok.com)<input name="affiliate_url" maxlength="500" value="${v('affiliate_url')}"></label>
<label>Link cadangan (pencarian/toko)<input name="search_url" maxlength="500" value="${v('search_url')}"></label>
<label>URL gambar (https, milik Anda atau berlisensi)<input name="image_url" maxlength="500" value="${v('image_url')}"></label>
<label class="chk"><input type="checkbox" name="active" value="1"${p.active !== false ? ' checked' : ''}> Tampilkan di situs</label>
<button class="btn" type="submit">Simpan</button> <a href="/admin">Batal</a></form>
${p.id ? `<form method="post" action="/admin/delete" class="del"><input type="hidden" name="_csrf" value="${CSRF}"><input type="hidden" name="id" value="${p.id}"><button class="btn danger" type="submit">Hapus produk</button></form>` : ''}`);
};
app.get('/admin/new', auth, (req, res) => res.send(form({ platform: 'shopee', active: true, store_name: DEFAULT_STORE.name, store_slug: DEFAULT_STORE.slug, store_tagline: DEFAULT_STORE.tagline, store_location: DEFAULT_STORE.location })));
app.get('/admin/edit/:id', auth, (req, res) => {
  const p = load().find((x) => String(x.id) === req.params.id);
  p ? res.send(form(p)) : res.status(404).send('Tidak ada.');
});
app.post('/admin/save', auth, csrf, async (req, res) => {
  const b = req.body;
  const list = load();
  const storeName = String(b.store_name || '').trim().slice(0, 80) || DEFAULT_STORE.name;
  const data = {
    name: String(b.name || '').trim().slice(0, 160), category: String(b.category || '').trim().slice(0, 60),
    platform: b.platform === 'tokopedia' ? 'tokopedia' : 'shopee', price: Math.max(0, +b.price || 0),
    price_status: String(b.price_status || '').slice(0, 120), demand: String(b.demand || '').slice(0, 600),
    store_name: storeName, store_slug: slugify(String(b.store_slug || '').trim() || storeName),
    store_tagline: String(b.store_tagline || '').trim().slice(0, 160) || DEFAULT_STORE.tagline,
    store_location: String(b.store_location || '').trim().slice(0, 80) || DEFAULT_STORE.location,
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
  const head = 'id,nama,toko,platform,kategori,harga,affiliate_url,aktif,klik\n';
  res.type('text/csv').set('Content-Disposition', 'attachment; filename="produk.csv"')
    .send(head + load().map((p) => [p.id, q(p.name), q(storeOf(p).name), p.platform, q(p.category), p.price, q(p.affiliate_url), p.active, by[p.id] || 0].join(',')).join('\n'));
});

app.use((req, res) => res.status(404).send(layout({ title: 'Halaman tidak ditemukan', body: '<section class="empty-state"><span>🧭</span><h1>Halaman tidak ditemukan</h1><p>Mungkin halaman telah dipindahkan atau alamatnya salah.</p><a class="btn" href="/">Kembali ke katalog</a></section>', path: '/' })));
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
