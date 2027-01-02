// =====================================================
// RiGeBa Lighting 产品数据加载与渲染
// =====================================================

const PRODUCT_DATA_URL = 'data/products.json';

let productCache = null;

async function loadProducts() {
  if (productCache) return productCache;
  const r = await fetch(PRODUCT_DATA_URL, { cache: 'no-cache' });
  if (!r.ok) throw new Error('Failed to load products.json');
  productCache = await r.json();
  return productCache;
}

// 渲染星级
function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating - full >= 0.5;
  let s = '★'.repeat(full);
  if (half) s += '½';
  s += '☆'.repeat(5 - full - (half ? 1 : 0));
  return `<span class="product-rating">${s}</span>`;
}

// 渲染徽章
function renderBadge(badge) {
  if (!badge) return '';
  const cls = badge.toLowerCase() === 'kit' ? 'kit' : badge.toLowerCase();
  return `<span class="product-badge ${cls}">${badge}</span>`;
}

// 单个产品卡片 HTML
function renderProductCard(p, cats) {
  const catLabel = cats[p.category] ? cats[p.category].label : p.category;
  const thumbInner = p.image
    ? `<img src="${p.image}" alt="${p.name}" loading="lazy" class="product-thumb-img" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" /><span class="product-thumb-icon" style="display:none;color:${p.iconColor || '#ff6b00'}">${p.icon || '◉'}</span>`
    : `<span class="product-thumb-icon" style="color:${p.iconColor || '#ff6b00'}">${p.icon || '◉'}</span>`;
  return `
    <a href="products/${p.category}/${p.id}" class="product-card" data-cat="${p.category}" data-id="${p.id}">
      <div class="product-thumb">
        ${renderBadge(p.badge)}
        ${thumbInner}
      </div>
      <div class="product-info">
        <div class="product-catline">${catLabel}${p.subLabel ? ' · ' + p.subLabel : ''}</div>
        <h4>${p.name}</h4>
        <div class="product-meta">
          <span>${p.tagline}</span>
          ${renderStars(p.rating || 5)}
        </div>
        <div class="product-price">${p.price ? 'From <strong>$' + p.price + '</strong>' : '<strong>Price on request</strong>'}</div>
        <div class="product-actions">
          <span class="btn btn-ghost">Details</span>
          <span class="btn btn-primary" data-quote-add="${p.model}" title="Add to your quote list">＋ Quote</span>
        </div>
      </div>
    </a>
  `;
}

// 渲染完整产品列表（用于 products.html）
async function renderProductGrid(targetId = 'productGrid', filter = 'all', sort = 'featured', sub = 'all', opts = {}) {
  const grid = document.getElementById(targetId);
  if (!grid) return;
  const data = await loadProducts();
  let list = [...data.products];

  if (filter && filter !== 'all') list = list.filter(p => p.category === filter);
  if (sub && sub !== 'all') list = list.filter(p => p.sub === sub);
  if (opts.search) {
    const q = String(opts.search).trim().toLowerCase();
    if (q) {
      list = list.filter(p => [p.name, p.model, p.id, p.shortDesc, p.tagline, (p.features || []).join(' ')]
        .join(' ').toLowerCase().includes(q));
    }
  }
  if (opts.size && opts.size !== 'all') {
    list = list.filter(p => matchSize(p, opts.size));
  }

  switch (sort) {
    case 'price-asc':  list.sort((a, b) => a.price - b.price); break;
    case 'price-desc': list.sort((a, b) => b.price - a.price); break;
    case 'newest':     list.sort((a, b) => (b.badge === 'new' ? 1 : 0) - (a.badge === 'new' ? 1 : 0)); break;
    case 'popular':    list.sort((a, b) => parseInt((b.sold || '0').replace(/[^0-9]/g, '')) - parseInt((a.sold || '0').replace(/[^0-9]/g, ''))); break;
    default:
      /* featured — All Products 按侧栏大类 + 子类顺序；其它筛选保留原顺序 */
      if (filter === 'all') {
        const catList = document.getElementById('catList');
        const cats = catList
          ? Array.from(catList.querySelectorAll('.cat-a')).map(function (b) { return b.dataset.cat; })
          : [];
        const catOrder = new Map(cats.map(function (c, i) { return [c, i]; }));
        const subOrders = {};
        Object.keys(data.subcategories || {}).forEach(function (c) {
          subOrders[c] = new Map((data.subcategories[c] || []).map(function (s, i) { return [s.id, i]; }));
        });
        const emptySubOrder = new Map();
        const originalPos = new Map(list.map(function (p, i) { return [p, i]; }));
        list.sort(function (a, b) {
          const ca = catOrder.has(a.category) ? catOrder.get(a.category) : 999;
          const cb = catOrder.has(b.category) ? catOrder.get(b.category) : 999;
          if (ca !== cb) return ca - cb;
          const sa = (subOrders[a.category] || emptySubOrder).get(a.sub);
          const sb = (subOrders[b.category] || emptySubOrder).get(b.sub);
          if (sa !== sb) return (sa === undefined ? 999 : sa) - (sb === undefined ? 999 : sb);
          return originalPos.get(a) - originalPos.get(b);
        });
      }
  }

  grid.innerHTML = list.map(p => renderProductCard(p, data.categories)).join('') ||
    '<p style="text-align:center; padding:60px 20px; color:#888;">No products match this filter.</p>';
}

// 渲染首页 Best Sellers（取前 8）
async function renderBestSellers(targetId = 'bestSellers') {
  const grid = document.getElementById(targetId);
  if (!grid) return;
  const data = await loadProducts();
  // 首页 Best Sellers：Hero 款优先，其余保持矩阵顺序
  const list = [...data.products].sort(
    (a, b) => (b.hero ? 1 : 0) - (a.hero ? 1 : 0)
  ).slice(0, 8);
  grid.innerHTML = list.map(p => renderProductCard(p, data.categories)).join('');
}

// 渲染 Related Products（详情页用，排除自己）
async function renderRelatedProducts(targetId, excludeId, limit = 4) {
  const grid = document.getElementById(targetId);
  if (!grid) return;
  const data = await loadProducts();
  const list = data.products.filter(p => p.id !== excludeId).slice(0, limit);
  grid.innerHTML = list.map(p => renderProductCard(p, data.categories)).join('');
}

// 取单个产品
async function getProduct(id) {
  const data = await loadProducts();
  return data.products.find(p => p.id === id);
}

// 估算灯具功率（W），作为“大小”档位依据：优先型号/名称里的 380W / 7x60W 等，
// 其次 specs 里的 Power / Total power 字段。取不到时返回 null。
function productWatts(p) {
  if (p._watts !== undefined) return p._watts;
  let best = 0;
  const text = [p.name || '', p.model || '', p.tagline || ''].join(' ');
  const reTotal = /(\d{1,3})\s*[x×*]\s*(\d{2,4})\s*w(?![a-z0-9])/gi;
  const reSingle = /(\d{2,4})\s*w(?![a-z0-9])/gi;
  let m2;
  while ((m2 = reTotal.exec(text)) !== null) {
    const total = parseInt(m2[1], 10) * parseInt(m2[2], 10);
    if (total >= 5 && total <= 5000) best = Math.max(best, total);
  }
  while ((m2 = reSingle.exec(text)) !== null) {
    const w = parseInt(m2[1], 10);
    if (w >= 5 && w <= 5000) best = Math.max(best, w);
  }
  (p.specs || []).forEach(function (s) {
    const label = (s.label || '').toLowerCase();
    if (!/^(total )?(maximum |rated |max(imum)? )?power( consumption)?$/.test(label.trim())) return;
    const mv = /(\d{2,5})\s*w(?![a-z0-9])/i.exec(s.value || '');
    if (mv) {
      const w = parseInt(mv[1], 10);
      if (w >= 5 && w <= 5000) best = Math.max(best, w);
    }
  });
  p._watts = best > 0 ? best : null;
  return p._watts;
}

function matchSize(p, size) {
  const w = productWatts(p);
  if (w === null) return false;
  if (size === 'small') return w <= 200;
  if (size === 'medium') return w > 200 && w <= 450;
  if (size === 'large') return w > 450;
  return true;
}

// 全局暴露
window.StageLumenProducts = {
  load: loadProducts,
  renderGrid: renderProductGrid,
  renderBestSellers,
  renderRelated: renderRelatedProducts,
  get: getProduct,
  renderCard: renderProductCard,
  renderStars,
  renderBadge,
  watts: productWatts
};
