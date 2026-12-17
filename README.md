# RacikCuan Market

Marketplace afiliasi multi-seller untuk produk pilihan Shopee & Tokopedia. Dibuat dengan Node.js 22 + Express, tanpa database eksternal, dan siap dijalankan di VPS, Docker, atau hosting yang mendukung Node.js.

## Fitur marketplace

- Homepage editorial bernuansa hangat dengan hero fotografi, kategori, toko unggulan, proses kurasi, dan panduan belanja.
- Katalog produk dengan filter marketplace/kategori serta pengurutan harga.
- Halaman detail produk, informasi toko, bukti permintaan, dan produk terkait.
- Direktori toko dan halaman toko per seller.
- Halaman panduan belanja.
- Keranjang belanja persisten di browser menggunakan localStorage.
- Checkout per produk melalui tautan afiliasi Shopee/Tokopedia.
- API produk same-origin untuk mengisi keranjang.
- Admin CRUD produk dan informasi toko, statistik klik, ekspor CSV, CSRF, dan rate limit login.
- Email afiliasi `ekajuniartha7@gmail.com` pada footer dan halaman disclosure.
- Security header, CSP nonce, HSTS production, health check, dan graceful shutdown.
- Font Fraunces dan Instrument Sans di-host sendiri agar tampilan konsisten tanpa dependensi eksternal.
- Docker image non-root, read-only container, serta volume penyimpanan persisten.

## Menjalankan lokal

Prasyarat: Node.js 22 atau lebih baru.

```bash
npm ci
cp .env.example .env
# Edit .env dan ganti ADMIN_PASS dengan password kuat.
npm test
node --env-file=.env server.js
```

Buka `http://localhost:3000`. Admin tersedia di `/admin`.

## Menjalankan dengan Docker Compose

```bash
cp .env.example .env
# Edit .env: BASE_URL, ADMIN_USER, dan ADMIN_PASS wajib disesuaikan.
docker compose up -d --build
docker compose ps
docker compose logs -f market
```

Health check:

```bash
curl http://localhost:3000/healthz
```

Respons sehat: `{"ok":true,"products":30,"stores":8,"uptime":...}`.

## Konfigurasi environment

| Variabel | Keterangan |
| --- | --- |
| `PORT` | Port host untuk Docker Compose. Container internal selalu memakai port `3000`. |
| `BIND_ADDRESS` | Alamat bind port. Default `0.0.0.0`; gunakan `127.0.0.1` jika ada reverse proxy di host yang sama. |
| `BASE_URL` | URL publik kanonis, mis. `https://market.domainanda.com`. |
| `SITE_NAME` | Nama situs. Default `RacikCuan Market`. |
| `AFFILIATE_EMAIL` | Email kontak afiliasi. Default `ekajuniartha7@gmail.com`. |
| `ADMIN_USER` | Username admin. |
| `ADMIN_PASS` | Password admin, minimal 12 karakter. Password contoh dari `.env.example` ditolak di production. |
| `DATA_DIR` | Folder penyimpanan saat jalan lokal. Docker Compose memakai `/data`. |
| `NODE_ENV` | Gunakan `production` untuk deployment. |

Generate password admin:

```bash
openssl rand -base64 32
```

## Deploy di VPS

1. Arahkan DNS subdomain, misalnya `market.domainanda.com`, ke IP VPS.
2. Clone repository dan buat `.env` dari `.env.example`.
3. Set `BASE_URL=https://market.domainanda.com`, ganti password admin, dan biasanya set `BIND_ADDRESS=127.0.0.1`.
4. Jalankan `docker compose up -d --build`.
5. Pasang reverse proxy HTTPS. Contoh Caddy:

```caddyfile
market.domainanda.com {
    reverse_proxy 127.0.0.1:3000
}
```

6. Pastikan `/healthz` dapat diakses melalui proxy dan kembalikan HTTP 200.

## Data dan backup

Docker Compose menyimpan data pada volume `racikcuan-market-data`.

```bash
# Backup
docker run --rm -v racikcuan-market-data:/data -v "$PWD":/backup alpine tar czf /backup/market-backup.tar.gz -C /data .

# Restore
docker run --rm -v racikcuan-market-data:/data -v "$PWD":/backup alpine sh -c "rm -rf /data/* && tar xzf /backup/market-backup.tar.gz -C /data"
```

Gunakan satu instance aplikasi karena penyimpanan menggunakan file JSON/JSONL, bukan database multi-server.

## Keranjang dan checkout

Keranjang disimpan di browser pengguna, bukan di server. Setiap produk memiliki tombol **Beli di Shopee/Tokopedia** yang mengarah ke `/go/:id`. Karena produk dapat berasal dari marketplace berbeda, checkout dilakukan per produk/per marketplace.

## Wajib sebelum live

1. Ganti `ADMIN_PASS` dan aktifkan HTTPS.
2. Daftar akun Shopee Affiliate dan Tokopedia/TikTok Shop Affiliate.
3. Di `/admin`, isi **Link afiliasi** setiap produk dari dashboard afiliasi.
4. Email afiliasi hanya kontak; email tidak otomatis menghasilkan tautan afiliasi.
5. Tambahkan URL gambar produk yang milik Anda atau berlisensi.
6. Periksa kembali harga, stok, komisi, dan informasi toko.

## Tes

```bash
npm ci
npm test
```

Tes mencakup katalog, pencarian, XSS escaping, email afiliasi, CSP, direktori/halaman toko, API produk, keranjang, validasi redirect, admin/CSRF, pencatatan klik, sitemap, robots, dan health check.

## Struktur proyek

```text
.
├── data/products.json       # Data awal produk dan toko
├── public/style.css         # Stylesheet editorial marketplace
├── public/app.js            # Logika keranjang dan menu mobile
├── public/fonts/            # Font self-hosted
├── public/img/              # Aset hero dan editorial
├── test/smoke.js            # Smoke test
├── server.js                # Aplikasi Express
├── Dockerfile               # Image production non-root
├── docker-compose.yml       # Orkestrasi + volume + health check
├── .env.example             # Template konfigurasi
└── package.json
```
