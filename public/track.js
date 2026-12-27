(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });
  const fmtDate = (iso) => {
    try {
      return new Date(iso).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return String(iso || '');
    }
  };

  const STATUS_MAP = {
    new: { label: 'تم استلام الطلب', step: 0 },
    pending: { label: 'تم استلام الطلب', step: 0 },
    confirmed: { label: 'قيد التجهيز', step: 1 },
    preparing: { label: 'قيد التجهيز', step: 1 },
    packing: { label: 'قيد التجهيز', step: 1 },
    ready: { label: 'جاهز / مع المندوب', step: 2 },
    shipping: { label: 'جاهز / مع المندوب', step: 2 },
    shipped: { label: 'جاهز / مع المندوب', step: 2 },
    out_for_delivery: { label: 'جاهز / مع المندوب', step: 2 },
    delivered: { label: 'تم التسليم', step: 3 },
    done: { label: 'تم التسليم', step: 3 },
    completed: { label: 'تم التسليم', step: 3 },
    cancelled: { label: 'ملغي', step: -1 },
  };

  const STEPS = ['تم الاستلام', 'قيد التجهيز', 'جاهز / مع المندوب', 'تم التسليم'];

  function showMsg(text, kind) {
    const el = $('#trackMsg');
    el.textContent = text;
    el.className = 'msg-inline show ' + kind;
  }

  function hideMsg() {
    $('#trackMsg').className = 'msg-inline';
  }

  function waHref(phone, text) {
    let p = String(phone || '').replace(/\D/g, '');
    if (!p) return '';
    if (p.startsWith('0')) p = '20' + p.slice(1);
    if (p.length === 10 && p.startsWith('1')) p = '20' + p;
    return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text);
  }

  let currentCode = '';
  let currentToken = '';
  let pollTimer = null;

  function schedulePoll(step) {
    clearTimeout(pollTimer);
    pollTimer = null;
    const note = $('#autoLiveNote');
    const stamp = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    if (step >= 0 && step < 3 && currentToken) {
      if (note) note.textContent = `آخر تحديث: ${stamp} · يتم التحديث تلقائيًا كل 30 ثانية`;
      pollTimer = setTimeout(() => loadOrder(currentCode, currentToken, true), 30000);
    } else if (note) {
      note.textContent = `آخر تحديث: ${stamp}`;
    }
  }

  async function loadOrder(code, token) {
    if (!token) {
      showMsg('يرجى إدخال رمز التتبع للبحث عن الطلب.', 'err');
      return;
    }
    hideMsg();
    const qs = new URLSearchParams({ t: token });
    if (code) qs.set('code', code);

    try {
      const res = await fetch('/api/public/track?' + qs.toString());
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.order) {
        $('#resultArea').style.display = 'none';
        showMsg(d.error || 'لم يتم العثور على طلب مطابق لهذا الرابط.', 'err');
        return;
      }

      currentCode = code || d.order.trackingCode || '';
      currentToken = token;
      const cur = d.currency || 'جنيه';
      const ord = d.order;

      if (d.brandColor && /^#[0-9a-fA-F]{6}$/.test(d.brandColor)) {
        document.documentElement.style.setProperty('--a', d.brandColor);
      }
      if (d.brandLogo) {
        $('#navLogo').innerHTML = `<img src="${esc(d.brandLogo)}" alt="${esc(d.businessName || 'شعار')}" referrerpolicy="no-referrer">`;
      } else {
        $('#navLogo').textContent = (d.businessName || 'د').trim().charAt(0) || 'د';
      }
      $('#navBrand').textContent = d.businessName || 'تتبع الطلب';
      document.title = `تتبع طلب #${ord.no} — ${d.businessName || 'دكان'}`;

      const stInfo = STATUS_MAP[String(ord.status || 'new').toLowerCase()] || { label: ord.status || 'قيد المتابعة', step: 0 };
      $('#ordNo').textContent = '#' + ord.no;
      $('#ordCode').textContent = ord.trackingCode;
      $('#ordStatusLabel').textContent = stInfo.label;
      $('#cancelBanner').style.display = stInfo.step === -1 ? 'block' : 'none';

      $('#timeline').innerHTML = STEPS.map((label, idx) => {
        const cls = stInfo.step === -1 ? '' : idx < stInfo.step ? 'done' : idx === stInfo.step ? 'active' : '';
        return `<div class="tstep ${cls}">
          <div class="tstep-dot">${idx < stInfo.step && stInfo.step !== -1 ? '✓' : idx + 1}</div>
          <span>${esc(label)}</span>
        </div>`;
      }).join('');

      const waUrl = waHref(d.whatsappNumber, `مرحبًا ${d.businessName || ''}، أريد الاستفسار عن طلبي رقم #${ord.no} (كود: ${ord.trackingCode}).`);
      const waBtn = $('#waSupportLink');
      if (waUrl) {
        waBtn.href = waUrl;
        waBtn.style.display = 'inline-flex';
      } else {
        waBtn.style.display = 'none';
      }

      $('#ordItems').innerHTML = (ord.items || [])
        .map(
          (i) => `<tr>
          <td>${esc(i.name)}</td>
          <td class="num">${fmt(i.qty)}</td>
          <td class="num">${fmt(Number(i.qty) * Number(i.price))} ${esc(cur)}</td>
        </tr>`
        )
        .join('');

      const sums = [`<div class="sum-row"><span>المجموع الفرعي</span><span class="num">${fmt(ord.subtotal)} ${esc(cur)}</span></div>`];
      if (Number(ord.discount) > 0) {
        sums.push(`<div class="sum-row" style="color:var(--a-dark)"><span>خصم${ord.couponCode ? ` (${esc(ord.couponCode)})` : ''}</span><span class="num">−${fmt(ord.discount)} ${esc(cur)}</span></div>`);
      }
      if (Number(ord.deliveryFee) > 0) {
        sums.push(`<div class="sum-row"><span>رسوم التوصيل</span><span class="num">${fmt(ord.deliveryFee)} ${esc(cur)}</span></div>`);
      }
      sums.push(`<div class="sum-row total"><span>الإجمالي</span><span class="num">${fmt(ord.total)} ${esc(cur)}</span></div>`);
      $('#ordSums').innerHTML = sums.join('');

      const hist = Array.isArray(ord.history) && ord.history.length ? ord.history : [{ status: ord.status, at: ord.createdAt }];
      $('#ordHistory').innerHTML = [...hist]
        .reverse()
        .map((h) => {
          const hs = STATUS_MAP[String(h.status || '').toLowerCase()]?.label || h.status || 'تحديث';
          return `<div class="history-row">
            <div>
              <strong>${esc(hs)}</strong>
              ${h.note ? `<div style="font-size:12.5px;color:var(--muted)">${esc(h.note)}</div>` : ''}
            </div>
            <span class="num" style="color:var(--muted);font-size:12.5px;white-space:nowrap">${esc(fmtDate(h.at))}</span>
          </div>`;
        })
        .join('');

      $('#resultArea').style.display = 'block';
      schedulePoll(stInfo.step);
    } catch {
      showMsg('حدث خطأ أثناء الاتصال بالخادم. حاول مرة أخرى.', 'err');
    }
  }

  $('#lookupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = ($('#codeInput').value || '').trim().toUpperCase();
    const token = ($('#tokenInput').value || '').trim();
    const qs = new URLSearchParams();
    if (code) qs.set('code', code);
    if (token) qs.set('t', token);
    window.history.replaceState({}, '', '/track?' + qs.toString());
    loadOrder(code, token);
  });

  $('#refreshBtn').addEventListener('click', () => {
    if (currentToken) loadOrder(currentCode, currentToken);
  });

  $('#copyTrackPageBtn').addEventListener('click', async () => {
    const msg = $('#copyTrackMsg');
    try {
      await navigator.clipboard.writeText(window.location.href);
      msg.textContent = 'تم نسخ رابط تتبع الطلب بنجاح.';
    } catch {
      msg.textContent = window.location.href;
    }
    msg.className = 'msg-inline show ok';
    setTimeout(() => { msg.className = 'msg-inline ok'; }, 2400);
  });

  // Boot from query parameters if present
  const params = new URLSearchParams(window.location.search);
  const initCode = (params.get('code') || '').trim().toUpperCase();
  const initToken = (params.get('t') || '').trim();
  if (initCode) $('#codeInput').value = initCode;
  if (initToken) {
    $('#tokenInput').value = initToken;
    loadOrder(initCode, initToken);
  }
})();
