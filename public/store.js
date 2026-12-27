(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

  const state = {
    catalog: { products: [], currency: 'جنيه', deliveryFee: 0, deliveryZones: [], paymentHint: '', phone: '', businessName: 'متجري' },
    bundles: [],
    category: '',
    cart: [], // { key, productId?, bundleId?, isBundle?, name, price, qty }
    coupon: null, // { code, discount, title }
    zoneId: '',
    paymentMethod: 'cod',
    lastTrackUrl: '',
    qvProduct: null,
    qvQty: 1,
    toastTimer: null,
  };

  function showToast(text) {
    const el = $('#storeToast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove('show'), 2100);
  }

  function addProductToCart(p, qty = 1) {
    if (!p) return;
    const key = 'p:' + p.id;
    const ex = state.cart.find((c) => c.key === key);
    if (ex) ex.qty += qty;
    else state.cart.push({ key, productId: p.id, name: p.name, price: Number(p.price) || 0, qty });
    revalidateCouponIfAny();
    updateCartUI();
    showToast(`تمت إضافة "${p.name}" للسلة`);
  }

  function openQuickView(p) {
    if (!p) return;
    state.qvProduct = p;
    state.qvQty = 1;
    $('#qvCat').textContent = p.category || 'منتج';
    $('#qvName').textContent = p.name || '';
    $('#qvDesc').textContent = p.description || 'منتج متوفر للطلب المباشر عبر المتجر أو واتساب.';
    $('#qvPrice').textContent = `${fmt(p.price)} ${cur()}`;
    $('#qvQty').textContent = '1';
    const meta = [];
    if (p.sku) meta.push(`<span>الكود: <strong class="mono">${esc(p.sku)}</strong></span>`);
    if (p.unit) meta.push(`<span>الوحدة: <strong>${esc(p.unit)}</strong></span>`);
    if (p.stock !== undefined) meta.push(`<span class="num">المتاح: <strong>${fmt(p.stock)}</strong></span>`);
    $('#qvMeta').innerHTML = meta.join('');
    const photo = p.imageUrl
      ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.name)}" referrerpolicy="no-referrer">`
      : `<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`;
    $('#qvPhoto').innerHTML = photo;
    const img = $('#qvPhoto img');
    if (img) {
      img.addEventListener('error', () => {
        $('#qvPhoto').innerHTML = '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>';
      });
    }
    const waUrl = waHref(`مرحبًا، أريد الاستفسار عن المنتج: ${p.name}\nالسعر: ${fmt(p.price)} ${cur()}\nالكود: ${p.sku || '-'}`);
    const waBtn = $('#qvWaLink');
    if (waUrl) {
      waBtn.href = waUrl;
      waBtn.style.display = 'inline-flex';
    } else {
      waBtn.style.display = 'none';
    }
    $('#quickViewModal').classList.add('open');
  }

  function closeQuickView() {
    $('#quickViewModal').classList.remove('open');
    state.qvProduct = null;
  }

  function cur() {
    return state.catalog.currency || 'جنيه';
  }

  function waPhone() {
    let p = String(state.catalog.phone || '').replace(/\D/g, '');
    if (p.startsWith('0')) p = '20' + p.slice(1);
    if (p.length === 10 && p.startsWith('1')) p = '20' + p;
    return p;
  }

  function waHref(msg) {
    const p = waPhone();
    if (!p) return '';
    return 'https://wa.me/' + p + '?text=' + encodeURIComponent(msg);
  }

  function showInline(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.className = 'msg-inline show ' + kind;
  }

  function hideInline(el) {
    if (!el) return;
    el.className = 'msg-inline';
  }

  function cartSubtotal() {
    return Math.round(state.cart.reduce((s, x) => s + x.qty * x.price, 0) * 100) / 100;
  }

  function cartCount() {
    return state.cart.reduce((s, x) => s + x.qty, 0);
  }

  function cartSummary() {
    const subtotal = cartSubtotal();
    const discount = state.coupon ? Math.min(subtotal, Number(state.coupon.discount) || 0) : 0;
    const netBefore = Math.max(0, subtotal - discount);
    const zones = state.catalog.deliveryZones || [];
    const zone = state.zoneId ? zones.find((z) => z.id === state.zoneId) : null;
    let deliveryFee = 0;
    let etaMinutes = null;
    if (state.cart.length) {
      if (zone) {
        etaMinutes = zone.etaMinutes || 45;
        deliveryFee = zone.freeOver > 0 && netBefore >= zone.freeOver ? 0 : Math.max(0, Number(zone.fee) || 0);
      } else {
        deliveryFee = Math.max(0, Number(state.catalog.deliveryFee) || 0);
      }
    }
    const total = Math.max(0, Math.round((netBefore + deliveryFee) * 100) / 100);
    return { subtotal, discount, deliveryFee, etaMinutes, zoneName: zone?.name || '', total };
  }

  function cartMessageText(extra = '') {
    const sum = cartSummary();
    const lines = state.cart.map((x) => `${x.isBundle ? '[باقة] ' : ''}${x.name} × ${x.qty} = ${fmt(x.qty * x.price)} ${cur()}`).join('\n');
    const parts = [
      `مرحبًا ${state.catalog.businessName || ''}، أريد تأكيد الطلب التالي:`,
      lines,
      `المجموع: ${fmt(sum.subtotal)} ${cur()}`,
    ];
    if (sum.discount > 0 && state.coupon) parts.push(`خصم كوبون (${state.coupon.code}): -${fmt(sum.discount)} ${cur()}`);
    if (sum.deliveryFee > 0) parts.push(`التوصيل: ${fmt(sum.deliveryFee)} ${cur()}`);
    parts.push(`الإجمالي: ${fmt(sum.total)} ${cur()}`);
    if (extra) parts.push(extra);
    return parts.join('\n');
  }

  function renderCatTabs() {
    const cats = [...new Set((state.catalog.products || []).map((p) => p.category).filter(Boolean))];
    const tabs = [{ val: '', label: 'الكل' }, ...cats.map((c) => ({ val: c, label: c }))];
    const box = $('#catTabs');
    box.innerHTML = tabs
      .map((t) => `<button type="button" role="tab" class="cat-tab${state.category === t.val ? ' active' : ''}" data-cat="${esc(t.val)}">${esc(t.label)}</button>`)
      .join('');
    box.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.category = btn.dataset.cat;
        renderCatTabs();
        renderProducts();
      });
    });
  }

  function renderBundles() {
    const sec = $('#bundlesSection');
    const grid = $('#bundlesGrid');
    const list = state.bundles || [];
    if (!list.length) {
      sec.style.display = 'none';
      return;
    }
    sec.style.display = 'block';
    grid.innerHTML = list
      .map((b) => {
        const itemsHtml = (b.items || []).map((i) => `<li>${esc(i.name)} × ${fmt(i.qty)}</li>`).join('');
        return `<article class="bundle-card">
          <div class="bundle-top">
            <h3>${esc(b.name)}</h3>
            ${b.saving > 0 ? `<span class="bundle-saving num">وفر ${fmt(b.saving)} ${esc(cur())}</span>` : ''}
          </div>
          ${b.description ? `<p style="margin:0;font-size:13px;color:var(--muted)">${esc(b.description)}</p>` : ''}
          ${itemsHtml ? `<ul class="bundle-items">${itemsHtml}</ul>` : ''}
          <div class="bundle-price-row">
            <strong class="num">${fmt(b.price)} ${esc(cur())}</strong>
            ${b.regularTotal > b.price ? `<s class="num">${fmt(b.regularTotal)} ${esc(cur())}</s>` : ''}
          </div>
          <button class="btn btn-primary btn-full" type="button" data-add-bundle="${esc(b.id)}">أضف الباقة للسلة</button>
        </article>`;
      })
      .join('');

    grid.querySelectorAll('[data-add-bundle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = state.bundles.find((x) => x.id === btn.dataset.addBundle);
        if (!b) return;
        const key = 'b:' + b.id;
        const ex = state.cart.find((c) => c.key === key);
        if (ex) ex.qty += 1;
        else state.cart.push({ key, bundleId: b.id, isBundle: true, name: b.name, price: Number(b.price) || 0, qty: 1 });
        revalidateCouponIfAny();
        updateCartUI();
        showToast(`تمت إضافة باقة "${b.name}" للسلة`);
      });
    });
  }

  function renderProducts() {
    const q = ($('#q')?.value || '').trim().toLowerCase();
    const ps = (state.catalog.products || []).filter((p) => {
      const catOk = !state.category || p.category === state.category;
      const qOk = !q || `${p.name} ${p.sku || ''} ${p.category || ''} ${p.description || ''}`.toLowerCase().includes(q);
      return catOk && qOk;
    });

    const title = $('#prodSecTitle');
    if (title) title.textContent = `${state.category ? state.category : 'كل المنتجات'} (${fmt(ps.length)})`;

    const grid = $('#grid');
    grid.innerHTML = ps
      .map((p) => {
        const waUrl = waHref(`مرحبًا، أريد الاستفسار عن المنتج: ${p.name}\nالسعر: ${fmt(p.price)} ${cur()}\nالكود: ${p.sku || '-'}`);
        const photo = p.imageUrl
          ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.name)}" loading="lazy" referrerpolicy="no-referrer" data-fallback-img="1">`
          : `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`;
        return `<article class="prod-card">
          <div class="prod-photo" data-qv-prod="${esc(p.id)}" title="عرض التفاصيل">${photo}</div>
          <div class="prod-body">
            <div class="prod-cat">${esc(p.category || 'منتجات')}</div>
            <div class="prod-name" data-qv-prod="${esc(p.id)}">${esc(p.name)}</div>
            ${p.description ? `<div class="prod-desc">${esc(p.description)}</div>` : ''}
            <div class="prod-price num">${fmt(p.price)} ${esc(cur())}${p.originalPrice ? ` <s style="font-size:12px;color:var(--muted);font-weight:500">${fmt(p.originalPrice)}</s> <span style="font-size:11px;background:#ecfdf5;color:#047857;padding:2px 6px;border-radius:6px">تصفية -${fmt(p.clearancePercent)}%</span>` : ''}</div>
            ${p.stock !== undefined ? `<div class="prod-stock num">المتاح: ${fmt(p.stock)} ${esc(p.unit || '')}</div>` : ''}
            <div class="prod-actions">
              <button class="btn btn-primary btn-sm" type="button" data-add-prod="${esc(p.id)}">أضف للسلة</button>
              ${waUrl ? `<a class="btn btn-soft btn-sm" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">واتساب</a>` : ''}
            </div>
          </div>
        </article>`;
      })
      .join('');

    // CSP-safe image error fallback (no inline onerror attributes)
    grid.querySelectorAll('img[data-fallback-img]').forEach((img) => {
      img.addEventListener('error', () => {
        const parent = img.parentElement;
        if (parent) {
          parent.innerHTML = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>';
        }
      });
    });

    grid.querySelectorAll('[data-qv-prod]').forEach((el) => {
      el.addEventListener('click', () => {
        const p = state.catalog.products.find((x) => x.id === el.dataset.qvProd);
        if (p) openQuickView(p);
      });
    });

    grid.querySelectorAll('[data-add-prod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = state.catalog.products.find((x) => x.id === btn.dataset.addProd);
        addProductToCart(p, 1);
      });
    });

    const status = $('#status');
    status.style.display = ps.length ? 'none' : 'block';
    status.textContent = state.catalog.products.length ? 'لا توجد منتجات مطابقة للبحث.' : 'لا توجد منتجات منشورة حاليًا.';
  }

  async function revalidateCouponIfAny() {
    if (!state.coupon || !state.coupon.code) return;
    const sub = cartSubtotal();
    if (sub <= 0) {
      state.coupon = null;
      hideInline($('#couponMsg'));
      updateCartUI();
      return;
    }
    try {
      const res = await fetch('/api/public/coupon', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: state.coupon.code, subtotal: sub }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.valid) {
        state.coupon = { code: d.code, discount: d.discount, title: d.title };
        showInline($('#couponMsg'), `تم تطبيق الكوبون ${d.code}: خصم ${fmt(d.discount)} ${cur()}`, 'ok');
      } else {
        state.coupon = null;
        showInline($('#couponMsg'), d.error || 'لم يعد الكوبون صالحًا لهذه السلة.', 'err');
      }
      updateCartUI();
    } catch {
      // keep existing state silently
    }
  }

  function updateCartUI() {
    const count = cartCount();
    const sum = cartSummary();
    $('#cartcount').textContent = `${fmt(count)} ${count === 1 ? 'منتج' : 'منتجات'}`;
    $('#carttotal').textContent = `${fmt(sum.total)} ${cur()}`;
    $('#cartbar').classList.toggle('show', count > 0);

    const listEl = $('#cartItems');
    if (!state.cart.length) {
      listEl.innerHTML = '<div class="notice">سلة التسوق فارغة حاليًا.</div>';
    } else {
      listEl.innerHTML = state.cart
        .map(
          (x) => `<div class="cart-item">
          <div class="cart-item-meta">
            <div class="cart-item-name">${x.isBundle ? 'باقة: ' : ''}${esc(x.name)}</div>
            <div class="cart-item-sub num">${fmt(x.price)} × ${fmt(x.qty)} = ${fmt(x.price * x.qty)} ${esc(cur())}</div>
          </div>
          <div class="qty-ctrl">
            <button class="qty-btn" type="button" data-dec="${esc(x.key)}" aria-label="إنقاص">−</button>
            <strong class="num" style="min-width:20px;text-align:center">${fmt(x.qty)}</strong>
            <button class="qty-btn" type="button" data-inc="${esc(x.key)}" aria-label="زيادة">+</button>
          </div>
        </div>`
        )
        .join('');
      listEl.querySelectorAll('[data-inc]').forEach((b) =>
        b.addEventListener('click', () => {
          const item = state.cart.find((c) => c.key === b.dataset.inc);
          if (item) {
            item.qty += 1;
            revalidateCouponIfAny();
            updateCartUI();
          }
        })
      );
      listEl.querySelectorAll('[data-dec]').forEach((b) =>
        b.addEventListener('click', () => {
          const idx = state.cart.findIndex((c) => c.key === b.dataset.dec);
          if (idx === -1) return;
          if (state.cart[idx].qty > 1) state.cart[idx].qty -= 1;
          else state.cart.splice(idx, 1);
          revalidateCouponIfAny();
          updateCartUI();
        })
      );
    }

    const rows = [`<div class="sum-row"><span>المجموع الفرعي</span><span class="num">${fmt(sum.subtotal)} ${esc(cur())}</span></div>`];
    if (sum.discount > 0 && state.coupon) {
      rows.push(`<div class="sum-row" style="color:var(--a-dark)"><span>خصم كوبون (${esc(state.coupon.code)})</span><span class="num">−${fmt(sum.discount)} ${esc(cur())}</span></div>`);
    }
    if (sum.deliveryFee > 0) {
      rows.push(`<div class="sum-row"><span>رسوم التوصيل${sum.zoneName ? ` (${esc(sum.zoneName)})` : ''}</span><span class="num">${fmt(sum.deliveryFee)} ${esc(cur())}</span></div>`);
    } else if (sum.zoneName && state.cart.length) {
      rows.push(`<div class="sum-row" style="color:var(--a-dark)"><span>التوصيل (${esc(sum.zoneName)})</span><span>مجاني 🎉</span></div>`);
    }
    rows.push(`<div class="sum-row total"><span>الإجمالي</span><span class="num">${fmt(sum.total)} ${esc(cur())}</span></div>`);
    $('#sumRows').innerHTML = rows.join('');

    const waLink = $('#waOrderLink');
    const href = state.cart.length ? waHref(cartMessageText()) : '';
    if (href) {
      waLink.href = href;
      waLink.style.display = 'inline-flex';
    } else {
      waLink.style.display = 'none';
    }

    $('#submitOrderBtn').disabled = !state.cart.length;
  }

  function openCart() {
    $('#cartBackdrop').classList.add('open');
    $('#cartBackdrop').setAttribute('aria-hidden', 'false');
    updateCartUI();
  }

  function closeCart() {
    $('#cartBackdrop').classList.remove('open');
    $('#cartBackdrop').setAttribute('aria-hidden', 'true');
  }

  // Wire UI events
  $('#q').addEventListener('input', renderProducts);
  $('#openCartBtn').addEventListener('click', openCart);
  $('#closeCartBtn').addEventListener('click', closeCart);
  $('#cartBackdrop').addEventListener('click', (e) => {
    if (e.target === $('#cartBackdrop')) closeCart();
  });

  $('#applyCouponBtn').addEventListener('click', async () => {
    const code = ($('#couponInput').value || '').trim();
    if (!code) {
      showInline($('#couponMsg'), 'أدخل كود الكوبون أولًا.', 'err');
      return;
    }
    if (!state.cart.length) {
      showInline($('#couponMsg'), 'أضف منتجًا للسلة قبل تطبيق الكوبون.', 'err');
      return;
    }
    try {
      const res = await fetch('/api/public/coupon', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, subtotal: cartSubtotal() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.valid) {
        state.coupon = null;
        showInline($('#couponMsg'), d.error || 'الكوبون غير صالح.', 'err');
      } else {
        state.coupon = { code: d.code, discount: d.discount, title: d.title };
        showInline($('#couponMsg'), `تم تطبيق ${d.code} — خصم ${fmt(d.discount)} ${cur()}`, 'ok');
      }
      updateCartUI();
    } catch {
      showInline($('#couponMsg'), 'تعذر التحقق من الكوبون حاليًا.', 'err');
    }
  });

  $('#submitOrderBtn').addEventListener('click', async () => {
    if (!state.cart.length) return;
    const customerName = ($('#custName').value || '').trim();
    const phone = ($('#custPhone').value || '').trim();
    const address = ($('#custAddress').value || '').trim();
    const note = ($('#custNote').value || '').trim();
    const msgEl = $('#orderMsg');

    if (!customerName || phone.replace(/\D/g, '').length < 7) {
      showInline(msgEl, 'يرجى إدخال الاسم الكامل ورقم هاتف صحيح.', 'err');
      return;
    }

    const btn = $('#submitOrderBtn');
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'جاري تسجيل الطلب...';
    hideInline(msgEl);

    try {
      const payload = {
        customerName,
        phone,
        address,
        note,
        zoneId: state.zoneId || undefined,
        paymentMethod: state.paymentMethod || 'cod',
        paymentRef: ($('#custPayRef')?.value || '').trim(),
        couponCode: state.coupon?.code || '',
        items: state.cart.map((x) => (x.isBundle ? { bundleId: x.bundleId, qty: x.qty } : { productId: x.productId, qty: x.qty })),
      };
      const res = await fetch('/api/public/order', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) {
        showInline(msgEl, d.error || 'تعذر تسجيل الطلب. حاول مرة أخرى.', 'err');
        return;
      }

      const fullTrackUrl = new URL(d.trackingUrl, window.location.origin).toString();
      state.lastTrackUrl = fullTrackUrl;
      const waConf = waHref(
        cartMessageText(`رقم الطلب: #${d.orderNo}\nكود التتبع: ${d.trackingCode}\nالاسم: ${customerName}\nالهاتف: ${phone}${address ? `\nالعنوان: ${address}` : ''}\nرابط التتبع: ${fullTrackUrl}`)
      );

      $('#confNo').textContent = '#' + d.orderNo;
      $('#confCode').textContent = d.trackingCode;
      $('#confTotal').textContent = `الإجمالي: ${fmt(d.total)} ${cur()}`;
      $('#confTrackLink').href = d.trackingUrl;
      hideInline($('#copyMsg'));

      const confWa = $('#confWaLink');
      if (waConf) {
        confWa.href = waConf;
        confWa.style.display = 'inline-flex';
      } else {
        confWa.style.display = 'none';
      }

      state.cart = [];
      state.coupon = null;
      $('#couponInput').value = '';
      hideInline($('#couponMsg'));
      updateCartUI();
      closeCart();
      $('#confirmModal').classList.add('open');
    } catch {
      showInline(msgEl, 'حدث خطأ في الاتصال بالخادم.', 'err');
    } finally {
      btn.disabled = !state.cart.length;
      btn.textContent = prev;
    }
  });

  $('#copyTrackBtn').addEventListener('click', async () => {
    if (!state.lastTrackUrl) return;
    try {
      await navigator.clipboard.writeText(state.lastTrackUrl);
      showInline($('#copyMsg'), 'تم نسخ رابط التتبع بنجاح.', 'ok');
    } catch {
      showInline($('#copyMsg'), state.lastTrackUrl, 'ok');
    }
  });

  $('#closeConfirmBtn').addEventListener('click', () => {
    $('#confirmModal').classList.remove('open');
  });

  $('#qvCloseBtn').addEventListener('click', closeQuickView);
  $('#quickViewModal').addEventListener('click', (e) => {
    if (e.target === $('#quickViewModal')) closeQuickView();
  });
  $('#qvInc').addEventListener('click', () => {
    state.qvQty = Math.min(99, state.qvQty + 1);
    $('#qvQty').textContent = fmt(state.qvQty);
  });
  $('#qvDec').addEventListener('click', () => {
    state.qvQty = Math.max(1, state.qvQty - 1);
    $('#qvQty').textContent = fmt(state.qvQty);
  });
  $('#qvAddBtn').addEventListener('click', () => {
    if (!state.qvProduct) return;
    addProductToCart(state.qvProduct, state.qvQty);
    closeQuickView();
  });

  // Boot: load catalog and public bundles
  Promise.all([
    fetch('/api/public/catalog').then((r) => r.json()),
    fetch('/api/public/bundles').then((r) => r.json()).catch(() => ({ bundles: [] })),
  ])
    .then(([cat, bData]) => {
      state.catalog = cat || state.catalog;
      state.bundles = Array.isArray(bData?.bundles) ? bData.bundles : [];
      if (cat.brandColor && /^#[0-9a-fA-F]{6}$/.test(cat.brandColor)) {
        document.documentElement.style.setProperty('--a', cat.brandColor);
      }
      if (cat.brandLogo) {
        $('#logo').src = cat.brandLogo;
        $('#logo').style.display = 'block';
        $('#navLogo').innerHTML = `<img src="${esc(cat.brandLogo)}" alt="${esc(cat.businessName || 'شعار')}" referrerpolicy="no-referrer">`;
      } else {
        $('#navLogo').textContent = (cat.businessName || 'د').trim().charAt(0) || 'د';
      }
      $('#navBrand').textContent = cat.businessName || 'متجري';
      $('#brand').textContent = cat.businessName || 'متجري';
      $('#title').textContent = cat.title || 'منتجاتنا';
      $('#desc').textContent = cat.description || 'تصفح المنتجات والباقات واطلب مباشرة بضغطة واحدة';
      $('#bizfoot').textContent = cat.businessName || 'دكان';
      document.title = `${cat.businessName || 'متجر دكان'} — المتجر الإلكتروني`;

      const chips = [];
      const zones = Array.isArray(cat.deliveryZones) ? cat.deliveryZones : [];
      if (zones.length) chips.push(`<span class="hero-chip num">توصيل لـ ${fmt(zones.length)} مناطق</span>`);
      else if (Number(cat.deliveryFee) > 0) chips.push(`<span class="hero-chip num">التوصيل: ${fmt(cat.deliveryFee)} ${esc(cur())}</span>`);
      else chips.push('<span class="hero-chip">استلام من المحل أو توصيل سريع</span>');
      if (state.bundles.length) chips.push(`<span class="hero-chip num">${fmt(state.bundles.length)} باقات توفير</span>`);
      $('#heroMeta').innerHTML = chips.join('');

      const zoneField = $('#zoneField');
      const zoneSel = $('#custZone');
      const zoneHint = $('#zoneHint');
      if (zoneField && zoneSel && zones.length) {
        zoneSel.innerHTML = `<option value="">استلام من المحل / منطقة أخرى</option>` +
          zones.map((z) => `<option value="${esc(z.id)}">${esc(z.name)} — ${fmt(z.fee)} ${esc(cur())} (~${z.etaMinutes} د)</option>`).join('');
        zoneSel.addEventListener('change', () => {
          state.zoneId = zoneSel.value;
          const z = zones.find((x) => x.id === state.zoneId);
          if (z) showInline(zoneHint, `المدة المتوقعة: ~${z.etaMinutes} دقيقة${z.freeOver > 0 ? ` · توصيل مجاني فوق ${fmt(z.freeOver)} ${cur()}` : ''}`, 'ok');
          else hideInline(zoneHint);
          updateCartUI();
        });
        zoneField.style.display = 'grid';
      }

      const pmSel = $('#custPayMethod');
      const payRefField = $('#payRefField');
      const payHintBox = $('#payHintBox');
      if (pmSel) {
        const refreshPayUI = () => {
          state.paymentMethod = pmSel.value || 'cod';
          const needsRef = state.paymentMethod === 'instapay' || state.paymentMethod === 'wallet';
          if (payRefField) payRefField.style.display = needsRef ? 'grid' : 'none';
          if (payHintBox) {
            if (needsRef && cat.paymentHint) showInline(payHintBox, cat.paymentHint, 'ok');
            else hideInline(payHintBox);
          }
        };
        pmSel.addEventListener('change', refreshPayUI);
        refreshPayUI();
      }

      renderCatTabs();
      renderBundles();
      renderProducts();
      updateCartUI();
    })
    .catch(() => {
      $('#status').textContent = 'تعذر تحميل المتجر حاليًا. حاول تحديث الصفحة.';
    });
})();
