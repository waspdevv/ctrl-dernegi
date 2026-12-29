(() => {
  'use strict';

  const USERNAME_RE = /^[a-zA-Z0-9_]{1,15}$/;
  const AVATAR_PALETTE = [
    '#12233F', '#9B1C31', '#196A4C', '#6B2D3E',
    '#1D4E89', '#8C5A2B', '#4A3F6B', '#2A6B4A'
  ];

  const state = {
    categories: [],
    categoryMap: new Map(),
    roles: [],
    roleMap: new Map(),
    claimsByRole: {},
    recentClaims: [],
    settings: {
      cooldownSeconds: 300,
      ipCooldownSeconds: 60,
      maxClaimsPerDevice: 0,
      claimsPaused: false,
      announcement: ''
    },
    storage: { mode: '', persistent: true, warning: null },
    updatedAt: null,
    filters: {
      search: '',
      status: 'all',
      category: 'all'
    },
    activeClaimRoleId: null,
    activeBadgeRoleId: null,
    admin: {
      authenticated: false,
      claims: [],
      storage: null,
      settings: null,
      stats: null,
      search: ''
    },
    avatarTimer: null,
    toastTimer: null,
    ctrlClicks: 0
  };

  // ---------------- Yardımcılar ----------------
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanHandle(raw) {
    return String(raw || '').trim().replace(/^@+/, '').trim();
  }

  function colorForName(name) {
    let h = 0;
    const s = String(name || 'ctrl').toLowerCase();
    for (let i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
  }

  function fallbackAvatarDataUri(username) {
    const clean = cleanHandle(username) || 'CTRL';
    const initials = clean.slice(0, 2).toUpperCase().replace(/[^A-Z0-9_]/g, '') || '?';
    const bg = colorForName(clean);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
      <rect width="96" height="96" rx="48" fill="${bg}"/>
      <rect x="4" y="4" width="88" height="88" rx="44" fill="none" stroke="#E8C97E" stroke-width="3" opacity="0.65"/>
      <text x="48" y="57" text-anchor="middle" fill="#FFFDF8" font-family="monospace" font-size="32" font-weight="700">${initials}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  function xAvatarUrl(username) {
    const clean = cleanHandle(username).toLowerCase();
    if (!USERNAME_RE.test(clean)) {
      return fallbackAvatarDataUri('?');
    }
    return `https://unavatar.io/x/${encodeURIComponent(clean)}?fallback=false`;
  }

  function formatTrDate(isoStr) {
    try {
      return new Date(isoStr).toLocaleDateString('tr-TR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return '';
    }
  }

  function formatTrDateTime(isoStr) {
    try {
      return new Date(isoStr).toLocaleString('tr-TR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  }

  function showToast(msg, duration = 3400) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
    const anyOpen = document.querySelector('.modal:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  // ---------------- Veri Çekme ----------------
  async function loadState(silent = false) {
    try {
      const res = await fetch('/api/state', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Veriler alınamadı');
      }

      state.categories = data.categories || [];
      state.categoryMap = new Map(state.categories.map((c) => [c.id, c]));
      state.roles = data.roles || [];
      state.roleMap = new Map(state.roles.map((r) => [r.id, r]));
      state.claimsByRole = data.claimsByRole || {};
      state.recentClaims = data.recentClaims || [];
      state.settings = data.settings || state.settings;
      state.storage = data.storage || state.storage;
      state.updatedAt = data.updatedAt || null;

      renderAll();
      if (silent) {
        showToast('Liste güncellendi.');
      }
    } catch (err) {
      console.error(err);
      if (!silent) {
        $('announcement-text').textContent = 'Bağlantı hatası: ' + (err.message || 'Sunucuya ulaşılamadı.');
      }
      showToast('Veriler yüklenirken hata oluştu.');
    }
  }

  // ---------------- Arayüz Çizimi ----------------
  function renderAll() {
    renderHeaderAndStats();
    renderTicker();
    renderCategoryPills();
    renderRolesGrid();
  }

  function renderHeaderAndStats() {
    const annEl = $('announcement-text');
    if (state.settings.claimsPaused) {
      annEl.textContent = 'Yeni görev alımları geçici olarak duraklatıldı. ' + (state.settings.announcement || '');
    } else {
      annEl.textContent = state.settings.announcement || 'Hoş geldiniz. Görevleri inceleyerek başvurunuzu oluşturabilirsiniz.';
    }

    const warnBar = $('storage-warning-bar');
    if (state.storage && state.storage.persistent === false && state.storage.warning) {
      warnBar.classList.remove('hidden');
      $('storage-warning-text').textContent = state.storage.warning;
    } else {
      warnBar.classList.add('hidden');
    }

    const total = state.roles.length;
    const claimed = Object.keys(state.claimsByRole).length;
    const avail = Math.max(0, total - claimed);
    const pct = total ? ((claimed / total) * 100) : 0;

    $('stat-total').textContent = String(total);
    $('stat-claimed').textContent = String(claimed);
    $('stat-available').textContent = String(avail);
    $('stat-percent').textContent = `%${pct.toFixed(1)}`;
    $('progress-fill').style.width = `${Math.max(1, Math.min(100, pct))}%`;
    $('progress-bar-wrap').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('last-updated-text').textContent = state.updatedAt
      ? `Son defter güncellemesi: ${formatTrDateTime(state.updatedAt)}`
      : 'Canlı JSON defteri';

    // Başkanlık Kartı (#001)
    const pClaim = state.claimsByRole[1];
    const pRole = state.roleMap.get(1);
    if (pRole) {
      $('president-role-title').textContent = pRole.title;
    }
    const pHandle = pClaim ? (pClaim.displayUsername || pClaim.username) : 'enesberrke';
    const pAvatar = $('president-avatar');
    pAvatar.onerror = () => {
      pAvatar.onerror = null;
      pAvatar.src = fallbackAvatarDataUri(pHandle);
    };
    pAvatar.src = xAvatarUrl(pHandle);
    pAvatar.alt = `@${pHandle} profil fotoğrafı`;
    const pLink = $('president-handle');
    pLink.textContent = `@${pHandle}`;
    pLink.href = `https://x.com/${encodeURIComponent(pHandle)}`;

    // Bekleme süresi ipucu
    const cd = Number(state.settings.cooldownSeconds || 0);
    const hintEl = $('cooldown-hint');
    if (state.settings.claimsPaused) {
      hintEl.textContent = '⏸ Alımlar şu an durduruldu';
    } else if (cd > 0) {
      const label = cd >= 3600 ? `${Math.round(cd / 3600)} saat` : cd >= 60 ? `${Math.round(cd / 60)} dk` : `${cd} sn`;
      hintEl.textContent = `Spam koruması: cihaz başına ${label} bekleme`;
    } else {
      hintEl.textContent = '';
    }
  }

  function renderTicker() {
    const wrap = $('recent-ticker');
    if (!state.recentClaims.length) {
      wrap.innerHTML = '<span style="color:var(--ink-muted);font-size:0.8rem;">Henüz katılan yok.</span>';
      return;
    }
    wrap.innerHTML = state.recentClaims
      .map((c) => {
        const r = state.roleMap.get(c.roleId);
        const uname = c.displayUsername || c.username;
        const rTitle = r ? `${r.code} ${r.title}` : `#${c.roleId}`;
        return `
          <button type="button" class="ticker-item" data-open-badge="${c.roleId}" title="${escapeHtml(rTitle)}">
            <img src="${escapeHtml(xAvatarUrl(uname))}" data-fallback-user="${escapeHtml(uname)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <strong>@${escapeHtml(uname)}</strong>
            <span style="color:var(--ink-muted);">${escapeHtml(r ? r.code : '')}</span>
          </button>`;
      })
      .join('');
    bindAvatarFallbacks(wrap);
  }

  function renderCategoryPills() {
    const container = $('category-pills');
    const totalOpen = state.roles.filter((r) => !state.claimsByRole[r.id]).length;

    const pills = [
      `<button type="button" class="cat-pill ${state.filters.category === 'all' ? 'active' : ''}" data-cat="all">
        Tüm Kategoriler <span class="cat-count">${totalOpen} boş</span>
      </button>`
    ];

    for (const cat of state.categories) {
      const openInCat = state.roles.filter((r) => r.category === cat.id && !state.claimsByRole[r.id]).length;
      const active = state.filters.category === cat.id ? 'active' : '';
      pills.push(`
        <button type="button" class="cat-pill ${active}" data-cat="${escapeHtml(cat.id)}">
          <span aria-hidden="true">${escapeHtml(cat.emoji)}</span>
          ${escapeHtml(cat.name)}
          <span class="cat-count">${openInCat}</span>
        </button>`);
    }

    container.innerHTML = pills.join('');
  }

  function getFilteredRoles() {
    const q = state.filters.search.trim().toLocaleLowerCase('tr-TR').replace(/^@/, '');
    return state.roles.filter((role) => {
      const claim = state.claimsByRole[role.id];
      if (state.filters.status === 'open' && claim) return false;
      if (state.filters.status === 'claimed' && !claim) return false;
      if (state.filters.category !== 'all' && role.category !== state.filters.category) return false;

      if (q) {
        const cat = state.categoryMap.get(role.category);
        const hay = [
          role.code,
          String(role.id),
          role.title,
          role.description,
          role.tier,
          cat ? cat.name : '',
          claim ? claim.username : '',
          claim ? claim.displayUsername : ''
        ]
          .join(' ')
          .toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderRolesGrid() {
    const grid = $('roles-grid');
    const empty = $('empty-state');
    const list = getFilteredRoles();

    $('results-count').textContent = `${list.length} / ${state.roles.length} görev listeleniyor`;

    if (list.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    const paused = Boolean(state.settings.claimsPaused);

    grid.innerHTML = list
      .map((role) => {
        const cat = state.categoryMap.get(role.category);
        const claim = state.claimsByRole[role.id];
        const isPres = role.id === 1;
        const cardClasses = ['role-card'];
        if (claim) cardClasses.push('is-claimed');
        if (isPres) cardClasses.push('is-president');

        const rightTag = claim
          ? '<span class="stamp-tag">ALINDI</span>'
          : `<span class="tier-badge tier-${escapeHtml(role.tier)}">${escapeHtml(role.tier)}</span>`;

        let bottomHtml = '';
        if (claim) {
          const uname = claim.displayUsername || claim.username;
          bottomHtml = `
            <div class="claimed-holder">
              <img class="holder-avatar" src="${escapeHtml(xAvatarUrl(uname))}" data-fallback-user="${escapeHtml(uname)}" alt="@${escapeHtml(uname)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
              <div class="holder-info">
                <a class="holder-link" href="https://x.com/${encodeURIComponent(uname)}" target="_blank" rel="noopener noreferrer">@${escapeHtml(uname)}</a>
                <span class="holder-date">${escapeHtml(formatTrDate(claim.claimedAt))}</span>
              </div>
              <button type="button" class="badge-mini-btn" data-open-badge="${role.id}">Mazbata</button>
            </div>`;
        } else {
          bottomHtml = `
            <div class="card-footer-open">
              <span class="status-open-pill">● Boşta</span>
              <button type="button" class="claim-btn" data-claim-role="${role.id}" ${paused ? 'disabled' : ''}>
                ${paused ? 'Duraklatıldı' : 'Görevi Al'}
              </button>
            </div>`;
        }

        return `
          <article class="${cardClasses.join(' ')}" data-role-id="${role.id}">
            <div class="card-top">
              <span class="role-code">${escapeHtml(role.code)}</span>
              ${rightTag}
            </div>
            <div class="card-category">
              <span class="cat-dot" style="background:${escapeHtml(cat ? cat.color : '#12233F')}"></span>
              <span>${escapeHtml(cat ? `${cat.emoji} ${cat.name}` : '')}</span>
            </div>
            <h3 class="role-title">${escapeHtml(role.title)}</h3>
            <p class="role-desc">${escapeHtml(role.description)}</p>
            ${bottomHtml}
          </article>`;
      })
      .join('');

    bindAvatarFallbacks(grid);
  }

  function bindAvatarFallbacks(root) {
    const imgs = root.querySelectorAll('img[data-fallback-user]');
    for (const img of imgs) {
      const uname = img.getAttribute('data-fallback-user') || '?';
      img.onerror = () => {
        img.onerror = null;
        img.src = fallbackAvatarDataUri(uname);
      };
    }
  }

  // ---------------- Görev Alma Modalı ----------------
  function openClaimModal(roleId) {
    const role = state.roleMap.get(roleId);
    if (!role) return;
    if (state.claimsByRole[roleId]) {
      openBadgeModal(roleId);
      return;
    }
    if (state.settings.claimsPaused) {
      showToast('Yeni görev alımları geçici olarak durduruldu.');
      return;
    }
    const cat = state.categoryMap.get(role.category);
    state.activeClaimRoleId = roleId;
    $('claim-role-meta').textContent = `${role.code} · ${cat ? cat.name.toLocaleUpperCase('tr-TR') : ''} · ${role.tier.toLocaleUpperCase('tr-TR')}`;
    $('claim-modal-title').textContent = role.title;
    $('claim-role-desc').textContent = role.description;
    $('claim-username-input').value = '';
    $('claim-error').classList.add('hidden');
    $('claim-error').textContent = '';

    const prevImg = $('claim-avatar-preview');
    prevImg.src = fallbackAvatarDataUri('X');
    prevImg.onerror = () => {
      prevImg.onerror = null;
      prevImg.src = fallbackAvatarDataUri(cleanHandle($('claim-username-input').value) || 'X');
    };

    openModal('claim-modal');
    setTimeout(() => $('claim-username-input').focus(), 80);
  }

  function updateAvatarPreview() {
    clearTimeout(state.avatarTimer);
    const prevImg = $('claim-avatar-preview');
    const clean = cleanHandle($('claim-username-input').value);
    if (!clean || !USERNAME_RE.test(clean)) {
      prevImg.src = fallbackAvatarDataUri(clean || 'X');
      return;
    }
    state.avatarTimer = setTimeout(() => {
      prevImg.onerror = () => {
        prevImg.onerror = null;
        prevImg.src = fallbackAvatarDataUri(clean);
      };
      prevImg.src = xAvatarUrl(clean);
    }, 360);
  }

  async function submitClaim(e) {
    e.preventDefault();
    const roleId = state.activeClaimRoleId;
    const rawUser = $('claim-username-input').value;
    const clean = cleanHandle(rawUser);
    const errEl = $('claim-error');
    const btn = $('btn-submit-claim');

    errEl.classList.add('hidden');

    if (!clean) {
      errEl.textContent = 'Lütfen X kullanıcı adını yaz.';
      errEl.classList.remove('hidden');
      return;
    }
    if (!USERNAME_RE.test(clean)) {
      errEl.textContent = 'Sadece İngilizce harf, rakam ve alt çizgi (_) kullanabilirsin (en fazla 15 karakter).';
      errEl.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Mühürleniyor…';

    try {
      const res = await fetch('/api/claim', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleId, username: clean })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        errEl.textContent = data.error || 'Görev alınamadı.';
        errEl.classList.remove('hidden');
        // Refresh in case someone took it simultaneously
        if (res.status === 409) {
          loadState(false);
        }
        return;
      }

      closeModal('claim-modal');
      showToast(data.message || 'Görev kaydınız başarıyla tamamlandı.');
      await loadState(false);
      openBadgeModal(roleId);
    } catch (err) {
      errEl.textContent = 'Sunucuya bağlanılamadı. Lütfen tekrar dene.';
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Görevi Kalıcı Olarak Mühürle';
    }
  }

  // ---------------- Resmi Görev Mazbatası (HTML5 Canvas PNG) ----------------
  function loadImageSafe(url, timeoutMs = 2800) {
    return new Promise((resolve) => {
      let done = false;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve(null);
        }
      }, timeoutMs);
      img.onload = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(img);
        }
      };
      img.onerror = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(null);
        }
      };
      img.src = url;
    });
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let current = '';
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  async function drawMazbata(role, claim) {
    const canvas = $('mazbata-canvas');
    const ctx = canvas.getContext('2d');
    const W = 1200;
    const H = 675;
    const cat = state.categoryMap.get(role.category);
    const uname = claim.displayUsername || claim.username;

    // Arka plan krem kâğıt
    ctx.fillStyle = '#F6F0E3';
    ctx.fillRect(0, 0, W, H);

    // Hafif köşe süsleme gradyanı
    const grad = ctx.createRadialGradient(W * 0.85, H * 0.18, 30, W * 0.85, H * 0.18, 420);
    grad.addColorStop(0, 'rgba(184, 138, 46, 0.18)');
    grad.addColorStop(1, 'rgba(184, 138, 46, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Çift resmî çerçeve
    ctx.strokeStyle = '#12233F';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    ctx.strokeStyle = '#B88A2E';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, W - 84, H - 84);

    // Üst şerit başlık
    ctx.fillStyle = '#12233F';
    ctx.fillRect(62, 62, W - 124, 72);

    ctx.fillStyle = '#F0D28B';
    ctx.font = '700 22px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('kullanıcıadınınyanında #CTRL olanlarderneği', 88, 106);

    ctx.fillStyle = '#FFFDF8';
    ctx.font = '700 22px "DM Sans", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`SİCİL NO: ${role.code}`, W - 88, 106);

    // Belge başlığı
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9B1C31';
    ctx.font = '700 18px "DM Sans", sans-serif';
    ctx.fillText('GÖREV VE ÜYELİK MAZBATASI', 88, 192);

    // Profil fotoğrafı (CORS desteklerse fotoğraf, aksi halde güvenli monogram!)
    const cx = 178;
    const cy = 355;
    const r = 90;

    const img = await loadImageSafe(xAvatarUrl(uname));
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.fillStyle = '#B88A2E';
    ctx.fill();
    ctx.closePath();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (img) {
      try {
        ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
      } catch {
        ctx.fillStyle = colorForName(uname);
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
    } else {
      ctx.fillStyle = colorForName(uname);
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.fillStyle = '#FFFDF8';
      ctx.font = '700 64px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((uname.slice(0, 2) || 'X').toUpperCase(), cx, cy + 4);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();

    // Sağ ana bilgi
    const tx = 310;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#12233F';
    ctx.font = '700 44px "DM Sans", sans-serif';
    ctx.fillText(`@${uname}`, tx, 286);

    ctx.fillStyle = '#43536B';
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('aşağıdaki görev için görevlendirilmiştir:', tx, 326);

    ctx.fillStyle = '#12233F';
    ctx.font = '700 48px "Libre Baskerville", Georgia, serif';
    const titleLines = wrapCanvasText(ctx, role.title, 780).slice(0, 2);
    let ty = 392;
    for (const line of titleLines) {
      ctx.fillText(line, tx, ty);
      ty += 58;
    }

    ctx.fillStyle = '#6C7889';
    ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${cat ? cat.name : ''}  ·  Kademe: ${role.tier}  ·  Tarih: ${formatTrDate(claim.claimedAt)}`, tx, ty + 18);

    // Kırmızı yuvarlak mühür
    ctx.save();
    ctx.translate(W - 190, H - 185);
    ctx.rotate(-0.18);
    ctx.strokeStyle = 'rgba(155, 28, 49, 0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(155, 28, 49, 0.9)';
    ctx.textAlign = 'center';
    ctx.font = '800 18px "JetBrains Mono", monospace';
    ctx.fillText('MÜHÜRLENDİ', 0, -6);
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText('#CTRL 2026', 0, 18);
    ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('KALICI KOLTUK', 0, 38);
    ctx.restore();

    // Alt imza çizgisi
    ctx.strokeStyle = '#C2B296';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(88, H - 118);
    ctx.lineTo(W - 340, H - 118);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#43536B';
    ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Kurucu Dernek Başkanı: @enesberrke   ·   Görev ve üyelik kayıt belgesi', 88, H - 86);
  }

  async function openBadgeModal(roleId) {
    const role = state.roleMap.get(roleId);
    const claim = state.claimsByRole[roleId];
    if (!role || !claim) return;

    state.activeBadgeRoleId = roleId;
    const uname = claim.displayUsername || claim.username;
    $('badge-modal-title').textContent = `${role.code} ${role.title} — @${uname}`;

    const shareText = `kullanıcıadınınyanında#CTRLolanlarderneği bünyesinde ${role.code} "${role.title}" görevine atandım.\n\nDernek Başkanı: @enesberrke\nGörev başvurusu: ${window.location.origin} #CTRL`;
    $('btn-share-x').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;

    openModal('badge-modal');
    await drawMazbata(role, claim);
  }

  function downloadMazbata() {
    const roleId = state.activeBadgeRoleId;
    const role = state.roleMap.get(roleId);
    const claim = state.claimsByRole[roleId];
    const canvas = $('mazbata-canvas');
    try {
      const link = document.createElement('a');
      const uname = claim ? claim.username : 'uye';
      link.download = `ctrl-dernegi-${role ? role.id : 0}-${uname}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast('Mazbata PNG olarak indirildi!');
    } catch (err) {
      console.error(err);
      showToast('Görsel indirilemedi.');
    }
  }

  // ---------------- Rastgele Görev ----------------
  function pickRandomRole() {
    if (state.settings.claimsPaused) {
      showToast('Yeni görev alımları şu an duraklatıldı.');
      return;
    }
    const openRoles = state.roles.filter((r) => !state.claimsByRole[r.id]);
    if (!openRoles.length) {
      showToast('İnanılmaz! 300 görevin tamamı dolmuş.');
      return;
    }
    const chosen = openRoles[Math.floor(Math.random() * openRoles.length)];
    openClaimModal(chosen.id);
  }

  // ---------------- Admin Paneli ----------------
  function showAdminFeedback(msg, isError = false) {
    const el = $('admin-feedback');
    el.textContent = msg;
    el.className = `form-alert ${isError ? 'error' : 'success'}`;
    el.classList.remove('hidden');
  }

  async function openAdminModal() {
    openModal('admin-modal');
    $('admin-login-error').classList.add('hidden');
    $('admin-feedback').classList.add('hidden');
    await refreshAdminState();
  }

  async function refreshAdminState() {
    try {
      const res = await fetch('/api/admin', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Admin verisi alınamadı');
      }

      if (!data.authenticated) {
        state.admin.authenticated = false;
        $('admin-login-view').classList.remove('hidden');
        $('admin-panel-view').classList.add('hidden');
        $('btn-admin-logout').classList.add('hidden');
        if (!data.passwordConfigured) {
          const errEl = $('admin-login-error');
          errEl.textContent = 'Not: Yerel ortamda varsayılan şifre ayarlı değilse "ctrl2026" geçerlidir. Vercel’de mutlaka ADMIN_PASSWORD ortam değişkenini ekleyin.';
          errEl.classList.remove('hidden');
        }
        return;
      }

      state.admin.authenticated = true;
      state.admin.claims = data.claims || [];
      state.admin.storage = data.storage || null;
      state.admin.settings = data.settings || {};
      state.admin.stats = data.stats || {};

      $('admin-login-view').classList.add('hidden');
      $('admin-panel-view').classList.remove('hidden');
      $('btn-admin-logout').classList.remove('hidden');

      renderAdminPanel();
    } catch (err) {
      showAdminFeedback(err.message || 'Yönetim verisi alınamadı.', true);
    }
  }

  function renderAdminPanel() {
    const sBox = $('admin-storage-box');
    const st = state.admin.storage || {};
    if (st.persistent) {
      sBox.className = 'admin-storage-box ok';
      sBox.innerHTML = `<strong>Depolama Modu:</strong> ${escapeHtml(st.label || st.mode)} — Kalıcı JSON aktif.`;
    } else {
      sBox.className = 'admin-storage-box warn';
      sBox.innerHTML = `<strong>Depolama Modu:</strong> ${escapeHtml(st.label || 'Geçici')} — ${escapeHtml(st.warning || '')}`;
    }

    $('admin-claim-count').textContent = String(state.admin.claims.length);

    // Manuel atama dropdown
    const sel = $('admin-assign-role');
    if (sel.options.length !== state.roles.length) {
      sel.innerHTML = state.roles
        .map((r) => `<option value="${r.id}">${escapeHtml(r.code)} — ${escapeHtml(r.title)}</option>`)
        .join('');
    }

    // Ayarlar inputları
    const set = state.admin.settings || {};
    $('set-cooldown').value = String(set.cooldownSeconds ?? 300);
    $('set-ip-cooldown').value = String(set.ipCooldownSeconds ?? 60);
    $('set-max-device').value = String(set.maxClaimsPerDevice ?? 0);
    $('set-announcement').value = set.announcement || '';
    $('set-paused').checked = Boolean(set.claimsPaused);

    const stats = state.admin.stats || {};
    $('admin-lock-stats').textContent = `Aktif kayıtlı cihaz kilidi: ${stats.deviceLockCount || 0} · Aktif IP hash kilidi: ${stats.ipLockCount || 0}`;

    renderAdminClaimsTable();
  }

  function renderAdminClaimsTable() {
    const tbody = $('admin-claims-tbody');
    const q = state.admin.search.trim().toLocaleLowerCase('tr-TR').replace(/^@/, '');
    const filtered = state.admin.claims.filter((c) => {
      if (!q) return true;
      const r = state.roleMap.get(c.roleId);
      const hay = `${c.roleId} ${r ? r.code + ' ' + r.title : ''} ${c.username} ${c.displayUsername || ''}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    });

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink-muted);padding:18px;">Kayıt bulunamadı.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((c) => {
        const r = state.roleMap.get(c.roleId);
        const uname = c.displayUsername || c.username;
        return `
          <tr>
            <td><code>${escapeHtml(r ? r.code : '#' + c.roleId)}</code></td>
            <td>${escapeHtml(r ? r.title : '—')}</td>
            <td><a href="https://x.com/${encodeURIComponent(uname)}" target="_blank" rel="noopener noreferrer">@${escapeHtml(uname)}</a></td>
            <td>${escapeHtml(c.source || 'web')}</td>
            <td>${escapeHtml(formatTrDateTime(c.claimedAt))}</td>
            <td>
              <button type="button" class="btn btn-sm btn-danger" data-admin-release="${c.roleId}" data-admin-user="${escapeHtml(uname)}">
                Sil / Boşalt
              </button>
            </td>
          </tr>`;
      })
      .join('');
  }

  async function adminPost(action, payload = {}) {
    const res = await fetch(`/api/admin?action=${encodeURIComponent(action)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'İşlem başarısız.');
    }
    return data;
  }

  // ---------------- Event Bağlantıları ----------------
  function bindEvents() {
    // Modal kapatma
    document.addEventListener('click', (e) => {
      const closeTarget = e.target.closest('[data-close]');
      if (closeTarget) {
        closeModal(closeTarget.getAttribute('data-close'));
        return;
      }

      const claimBtn = e.target.closest('[data-claim-role]');
      if (claimBtn) {
        openClaimModal(Number(claimBtn.getAttribute('data-claim-role')));
        return;
      }

      const badgeBtn = e.target.closest('[data-open-badge]');
      if (badgeBtn) {
        openBadgeModal(Number(badgeBtn.getAttribute('data-open-badge')));
        return;
      }

      const catBtn = e.target.closest('[data-cat]');
      if (catBtn) {
        state.filters.category = catBtn.getAttribute('data-cat');
        renderCategoryPills();
        renderRolesGrid();
        return;
      }

      const statusBtn = e.target.closest('[data-status]');
      if (statusBtn) {
        state.filters.status = statusBtn.getAttribute('data-status');
        document.querySelectorAll('.seg-btn').forEach((b) => {
          b.classList.toggle('active', b === statusBtn);
        });
        renderRolesGrid();
        return;
      }

      const adminTab = e.target.closest('[data-admin-tab]');
      if (adminTab) {
        const key = adminTab.getAttribute('data-admin-tab');
        document.querySelectorAll('.admin-tab').forEach((t) => t.classList.toggle('active', t === adminTab));
        document.querySelectorAll('.admin-tab-pane').forEach((p) => {
          p.classList.toggle('hidden', p.id !== `admin-pane-${key}`);
        });
        return;
      }

      const relBtn = e.target.closest('[data-admin-release]');
      if (relBtn) {
        const rid = Number(relBtn.getAttribute('data-admin-release'));
        const user = relBtn.getAttribute('data-admin-user') || '';
        const warningMsg = rid === 1
          ? `Dikkat! #001 Dernek Başkanı koltuğunu (@${user}) silmek üzeresin. Emin misin?`
          : `#${String(rid).padStart(3, '0')} görevinden @${user} kaydını silip koltuğu boşa çıkarmak istiyor musun?`;
        if (!window.confirm(warningMsg)) return;
        adminPost('release', { roleId: rid })
          .then(async (data) => {
            showAdminFeedback(data.message || 'Koltuk boşaltıldı.');
            await refreshAdminState();
            await loadState(false);
          })
          .catch((err) => showAdminFeedback(err.message, true));
      }
    });

    // ESC ile modal kapat & #CTRL kısayolları
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openModals = Array.from(document.querySelectorAll('.modal:not(.hidden)'));
        if (openModals.length) {
          closeModal(openModals[openModals.length - 1].id);
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('search-input').focus();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        openAdminModal();
      }
    });

    // #CTRL tuşu mini easter egg
    $('ctrl-keycap').addEventListener('click', () => {
      state.ctrlClicks += 1;
      const messages = [
        'Tık! #CTRL ruhu aktif.',
        'Ctrl+C / Ctrl+V onursal selam!',
        'Pişmanlık yok, Ctrl+Z kapalı.',
        'Hâlâ boş koltuklar var, birini kap!'
      ];
      showToast(messages[(state.ctrlClicks - 1) % messages.length], 2200);
    });

    $('btn-random-role').addEventListener('click', pickRandomRole);
    $('btn-open-charter').addEventListener('click', () => openModal('charter-modal'));
    $('btn-footer-charter').addEventListener('click', () => openModal('charter-modal'));
    $('btn-scroll-roles').addEventListener('click', () => {
      $('roles-section').scrollIntoView({ behavior: 'smooth' });
    });
    $('btn-president-badge').addEventListener('click', () => openBadgeModal(1));
    $('btn-refresh').addEventListener('click', () => loadState(true));
    $('btn-open-admin').addEventListener('click', openAdminModal);

    $('search-input').addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      renderRolesGrid();
    });

    $('btn-reset-filters').addEventListener('click', () => {
      state.filters = { search: '', status: 'all', category: 'all' };
      $('search-input').value = '';
      document.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-status') === 'all');
      });
      renderCategoryPills();
      renderRolesGrid();
    });

    $('claim-username-input').addEventListener('input', updateAvatarPreview);
    $('claim-form').addEventListener('submit', submitClaim);

    $('btn-download-badge').addEventListener('click', downloadMazbata);
    $('btn-copy-link').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.origin);
        showToast('Site linki panoya kopyalandı (Ctrl+V yapabilirsin).');
      } catch {
        showToast('Link kopyalanamadı.');
      }
    });

    // Admin login
    $('admin-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pwd = $('admin-password-input').value;
      const errEl = $('admin-login-error');
      errEl.classList.add('hidden');
      try {
        await adminPost('login', { password: pwd });
        $('admin-password-input').value = '';
        await refreshAdminState();
      } catch (err) {
        errEl.textContent = err.message || 'Giriş başarısız.';
        errEl.classList.remove('hidden');
      }
    });

    $('btn-admin-logout').addEventListener('click', async () => {
      try {
        await adminPost('logout', {});
        await refreshAdminState();
        showToast('Yönetici çıkışı yapıldı.');
      } catch (err) {
        showToast(err.message);
      }
    });

    $('admin-search-claims').addEventListener('input', (e) => {
      state.admin.search = e.target.value;
      renderAdminClaimsTable();
    });

    $('admin-assign-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const roleId = Number($('admin-assign-role').value);
      const username = cleanHandle($('admin-assign-username').value);
      const replace = $('admin-assign-replace').checked;
      try {
        const data = await adminPost('assign', { roleId, username, replace });
        $('admin-assign-username').value = '';
        showAdminFeedback(data.message || 'Görev atandı.');
        await refreshAdminState();
        await loadState(false);
      } catch (err) {
        showAdminFeedback(err.message, true);
      }
    });

    $('admin-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await adminPost('settings', {
          cooldownSeconds: Number($('set-cooldown').value),
          ipCooldownSeconds: Number($('set-ip-cooldown').value),
          maxClaimsPerDevice: Number($('set-max-device').value),
          announcement: $('set-announcement').value,
          claimsPaused: $('set-paused').checked
        });
        showAdminFeedback(data.message || 'Ayarlar kaydedildi.');
        await refreshAdminState();
        await loadState(false);
      } catch (err) {
        showAdminFeedback(err.message, true);
      }
    });

    $('btn-clear-locks').addEventListener('click', async () => {
      if (!window.confirm('Tüm cihaz ve ağ bekleme kilitlerini sıfırlamak istiyor musun?')) return;
      try {
        const data = await adminPost('clearLocks', {});
        showAdminFeedback(data.message || 'Kilitler temizlendi.');
        await refreshAdminState();
      } catch (err) {
        showAdminFeedback(err.message, true);
      }
    });

    $('admin-import-file').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!window.confirm(`${Array.isArray(parsed.claims) ? parsed.claims.length : 0} görev içeren bu yedeği yükleyip mevcut verilerin üzerine yazmak istiyor musun?`)) {
          e.target.value = '';
          return;
        }
        const data = await adminPost('import', { data: parsed });
        showAdminFeedback(data.message || 'Yedek geri yüklendi.');
        await refreshAdminState();
        await loadState(false);
      } catch (err) {
        showAdminFeedback('Geçersiz JSON dosyası: ' + (err.message || ''), true);
      } finally {
        e.target.value = '';
      }
    });
  }

  // Başlat
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    loadState(false);
  });
})();

