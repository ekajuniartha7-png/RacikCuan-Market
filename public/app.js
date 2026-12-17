'use strict';
const CART_KEY = 'racikcuan-cart-v1';
const rupiah = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value) || 0);
const icons = {
  Fashion: '👕', Kecantikan: '💄', Elektronik: '📱', 'Makanan & Minuman': '🍵',
  'Rumah Tangga': '🏠', 'Perawatan Tubuh': '🧴', 'Aksesoris HP': '🔌', Kesehatan: '🩺',
  'Perbaikan Rumah/Pertukangan': '🛠️', 'Lainnya (hobi/hewan/olahraga/pertanian)': '🐾',
};
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function readCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && Number.isFinite(Number(item.id)) && Number.isFinite(Number(item.qty)) && Number(item.qty) > 0)
      .map((item) => ({ ...item, id: Number(item.id), qty: Math.min(99, Math.max(1, Math.floor(Number(item.qty)))) }));
  } catch {
    return [];
  }
}

let cart = readCart();

function saveCart() {
  try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* storage may be disabled */ }
  updateCartCount();
}

function updateCartCount() {
  const count = cart.reduce((sum, item) => sum + item.qty, 0);
  document.querySelectorAll('#cart-count').forEach((node) => { node.textContent = count > 99 ? '99+' : String(count); });
}

let toastTimer;
function showToast(message) {
  let node = document.querySelector('.toast');
  if (!node) {
    node = document.createElement('div');
    node.className = 'toast';
    node.setAttribute('role', 'status');
    document.body.appendChild(node);
  }
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 2200);
}

function addToCart(product) {
  const existing = cart.find((item) => item.id === product.id);
  if (existing) existing.qty = Math.min(99, existing.qty + 1);
  else cart.push({ ...product, qty: 1 });
  saveCart();
  showToast('Produk ditambahkan ke keranjang');
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('.add-to-cart');
  if (!button) return;
  const data = button.dataset;
  addToCart({
    id: Number(data.addId), name: data.name, price: Number(data.price), platform: data.platform,
    store: data.store, slug: data.slug, category: data.category, image_url: '',
  });
});

function cartItemTemplate(item, product) {
  const media = product.image_url
    ? `<img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" loading="lazy">`
    : `<span aria-hidden="true">${icons[product.category] || '🛍️'}</span>`;
  return `<article class="cart-item">
    <a class="cart-item-media" href="/p/${escapeHtml(product.slug)}">${media}</a>
    <div class="cart-item-info"><h3><a href="/p/${escapeHtml(product.slug)}">${escapeHtml(product.name)}</a></h3><p>${escapeHtml(product.store)} · ${escapeHtml(product.platform)}</p>
      <div class="cart-item-controls"><button class="qty-btn" type="button" data-action="dec" data-id="${product.id}" aria-label="Kurangi jumlah">−</button><span class="qty-value">${item.qty}</span><button class="qty-btn" type="button" data-action="inc" data-id="${product.id}" aria-label="Tambah jumlah">+</button><button class="remove-btn" type="button" data-action="remove" data-id="${product.id}">Hapus</button></div>
    </div>
    <div class="cart-item-side"><span class="cart-item-price">${rupiah(product.price * item.qty)}</span><a class="btn btn-buy" rel="sponsored nofollow noopener" target="_blank" href="/go/${product.id}?src=cart">Beli di ${escapeHtml(product.platform)}</a></div>
  </article>`;
}

async function renderCart() {
  const container = document.querySelector('#cart-items');
  const totalNode = document.querySelector('#cart-total');
  if (!container) return;
  if (!cart.length) {
    container.innerHTML = '<div class="cart-empty"><span>🛒</span><h3>Keranjang masih kosong</h3><p>Yuk, temukan produk pilihan untuk Anda.</p><a class="btn" href="/">Mulai belanja</a></div>';
    if (totalNode) totalNode.textContent = rupiah(0);
    return;
  }
  try {
    const response = await fetch('/api/products', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Gagal memuat produk');
    const payload = await response.json();
    const products = new Map(payload.products.map((product) => [product.id, product]));
    const rows = cart.map((item) => ({ item, product: products.get(item.id) })).filter((row) => row.product);
    if (!rows.length) {
      cart = [];
      saveCart();
      container.innerHTML = '<div class="cart-empty"><span>🛒</span><h3>Produk tidak lagi tersedia</h3><p>Silakan pilih produk lain.</p><a class="btn" href="/">Kembali ke katalog</a></div>';
      if (totalNode) totalNode.textContent = rupiah(0);
      return;
    }
    container.innerHTML = rows.map(({ item, product }) => cartItemTemplate(item, product)).join('');
    const total = rows.reduce((sum, { item, product }) => sum + product.price * item.qty, 0);
    if (totalNode) totalNode.textContent = rupiah(total);
  } catch {
    container.innerHTML = '<div class="cart-empty"><span>⚠️</span><h3>Keranjang gagal dimuat</h3><p>Muat ulang halaman atau coba beberapa saat lagi.</p></div>';
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  const item = cart.find((row) => row.id === id);
  if (!item) return;
  if (button.dataset.action === 'inc') item.qty = Math.min(99, item.qty + 1);
  if (button.dataset.action === 'dec') item.qty -= 1;
  if (button.dataset.action === 'remove' || item.qty <= 0) cart = cart.filter((row) => row.id !== id);
  saveCart();
  renderCart();
});

window.addEventListener('storage', (event) => {
  if (event.key === CART_KEY) {
    cart = readCart();
    updateCartCount();
    renderCart();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  updateCartCount();
  renderCart();
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('#main-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    });
    nav.addEventListener('click', (event) => {
      if (event.target.closest('a')) {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Buka menu');
      }
    });
  }
});
