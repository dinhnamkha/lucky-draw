/*
 * app.js
 * Central in-memory state (backed by IndexedDB via storage.js), the Live
 * Draw Mode renderer, the multi-phase draw animation sequence, view
 * routing between Admin Panel and Live Draw Mode, keyboard shortcuts, and
 * fullscreen handling.
 */
(function (global) {
  'use strict';

  // -----------------------------------------------------------------
  // AppState — single source of truth, persisted through storage.js
  // -----------------------------------------------------------------
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }

  var AppState = {
    employees: [],
    prizes: [],
    winners: [],
    // googleClientId/googleApiKey configure the optional "Import từ Google
    // Drive" feature (js/drive-import.js) — a browser-app OAuth Client ID
    // and API key are not secrets (Google's own security model for them is
    // origin restriction, configured in Google Cloud Console, not
    // confidentiality), so storing them in plain settings here is standard
    // practice, same as any client-side Google Picker integration.
    settings: { companyName: '', titleVN: 'TẾT SUM VẦY 2027', titleJP: 'お楽しみ抽選会', subtitleVN: 'LUCKY DRAW', subtitleJP: '', googleClientId: '', googleApiKey: '' },
    logoUrl: null,
    audioMeta: { background: false, countdown: false, victory: false },
    currentPrizeId: null,
    backgroundUrl: null,
    backgroundSettings: Object.assign({}, BackgroundView.DEFAULTS),
    listeners: [],

    onChange: function (fn) { this.listeners.push(fn); },
    notify: function () { this.listeners.forEach(function (fn) { fn(); }); },

    async init() {
      var [employees, prizes, winners, settingsRow, logoRow, bgRow, cdRow, vicRow, liveBgRow, liveBgSettingsRow] = await Promise.all([
        Storage.getAll('employees'),
        Storage.getAll('prizes'),
        Storage.getAll('winners'),
        Storage.get('settings', 'event'),
        Storage.get('media', 'logo'),
        Storage.get('media', 'audioBackground'),
        Storage.get('media', 'audioCountdown'),
        Storage.get('media', 'audioVictory'),
        Storage.get('media', 'liveBackground'),
        Storage.get('settings', 'liveBackground')
      ]);
      this.employees = employees || [];
      this.prizes = (prizes || []).sort(function (a, b) { return a.order - b.order; });
      this.winners = winners || [];
      if (settingsRow) this.settings = Object.assign(this.settings, settingsRow.value);

      if (logoRow && logoRow.blob) this.logoUrl = URL.createObjectURL(logoRow.blob);
      if (bgRow && bgRow.blob) { AudioSystem.setBackgroundMusic(bgRow.blob); this.audioMeta.background = true; }
      if (cdRow && cdRow.blob) { await AudioSystem.setCountdownSound(cdRow.blob); this.audioMeta.countdown = true; }
      if (vicRow && vicRow.blob) { await AudioSystem.setVictorySound(vicRow.blob); this.audioMeta.victory = true; }
      if (liveBgRow && liveBgRow.blob) this.backgroundUrl = URL.createObjectURL(liveBgRow.blob);
      if (liveBgSettingsRow) this.backgroundSettings = Object.assign({}, BackgroundView.DEFAULTS, liveBgSettingsRow.value);

      this.notify();
    },

    // ---- employees ----
    async replaceEmployees(list) {
      await Storage.clear('employees');
      await Storage.putMany('employees', list);
      this.employees = list;
      this.notify();
    },
    async appendEmployees(list) {
      var existingIds = {};
      this.employees.forEach(function (e) { existingIds[e.id] = true; });
      var added = list.filter(function (e) { return !existingIds[e.id]; });
      await Storage.putMany('employees', added);
      this.employees = this.employees.concat(added);
      this.notify();
      return added.length;
    },
    async clearEmployees() {
      await Storage.clear('employees');
      this.employees = [];
      this.notify();
    },

    // ---- prizes ----
    async addPrize(prize) {
      prize.id = prize.id || uid();
      if (prize.order === undefined) prize.order = this.prizes.length ? Math.max.apply(null, this.prizes.map(function (p) { return p.order; })) + 1 : 1;
      await Storage.put('prizes', prize);
      this.prizes.push(prize);
      this.prizes.sort(function (a, b) { return a.order - b.order; });
      this.notify();
    },
    async updatePrize(prize) {
      await Storage.put('prizes', prize);
      var idx = this.prizes.findIndex(function (p) { return p.id === prize.id; });
      if (idx !== -1) this.prizes[idx] = prize;
      this.prizes.sort(function (a, b) { return a.order - b.order; });
      this.notify();
    },
    async replacePrizes(list) {
      var self = this;
      await Storage.clear('prizes');
      list.forEach(function (p, i) { p.id = p.id || uid(); if (p.order === undefined) p.order = i + 1; });
      await Storage.putMany('prizes', list);
      this.prizes = list.sort(function (a, b) { return a.order - b.order; });
      this.notify();
      return self.prizes.length;
    },
    async appendPrizes(list) {
      var baseOrder = this.prizes.length ? Math.max.apply(null, this.prizes.map(function (p) { return p.order; })) : 0;
      list.forEach(function (p, i) { p.id = p.id || uid(); p.order = baseOrder + i + 1; });
      await Storage.putMany('prizes', list);
      this.prizes = this.prizes.concat(list).sort(function (a, b) { return a.order - b.order; });
      this.notify();
      return list.length;
    },
    async deletePrize(id) {
      await Storage.delete('prizes', id);
      this.prizes = this.prizes.filter(function (p) { return p.id !== id; });
      if (this.currentPrizeId === id) this.currentPrizeId = null;
      this.notify();
    },
    async reorderPrizes(orderedIds) {
      var self = this;
      orderedIds.forEach(function (id, i) {
        var p = self.prizes.find(function (pp) { return pp.id === id; });
        if (p) p.order = i + 1;
      });
      this.prizes.sort(function (a, b) { return a.order - b.order; });
      await Storage.putMany('prizes', this.prizes);
      this.notify();
    },
    // Yielded winners are excluded here on purpose — the whole point of
    // yieldPrize() is to reopen a slot on this prize, so a yielded record
    // must not count toward "already drawn" any more (getPrizeRemaining
    // below reads this, and that's what makes the redraw possible at all).
    getPrizeDrawnCount(prizeId) {
      return this.winners.filter(function (w) { return w.prizeId === prizeId && w.status !== 'yielded'; }).length;
    },
    getPrizeRemaining(prize) {
      return prize.quantity - this.getPrizeDrawnCount(prize.id);
    },
    setCurrentPrize(prizeId) {
      this.currentPrizeId = prizeId;
      this.notify();
    },

    // ---- winners / draw ----
    async recordWinner(employee, prize) {
      // winnerOrder counts every draw EVENT for this prize (won + yielded),
      // not just currently-active ones — so it stays a unique, monotonic
      // "this was the Nth time this prize was drawn" number even after a
      // yield reopens a slot, instead of colliding with an existing order.
      var totalDrawEvents = this.winners.filter(function (w) { return w.prizeId === prize.id; }).length;
      var winner = {
        id: uid(),
        prizeId: prize.id,
        prizeNameVN: prize.nameVN,
        prizeNameJP: prize.nameJP,
        employeeId: employee.id,
        employeeName: employee.name,
        department: employee.department,
        winnerOrder: totalDrawEvents + 1,
        drawTime: new Date().toISOString(),
        status: 'won'
      };
      employee.isWinner = true;
      employee.winnerPrizeId = prize.id;
      employee.winnerStatus = 'won';
      await Storage.put('employees', employee);
      await Storage.put('winners', winner);
      this.winners.push(winner);
      this.notify();
      return winner;
    },

    // ---- yield: winner gives up their prize to someone else ----
    // The yielding employee stays isWinner=true (never eligible again, for
    // ANY prize) but flips to winnerStatus 'yielded' so the UI can tell the
    // two states apart. The winner record itself is never deleted — its
    // status flips to 'yielded' instead — so admin results / Excel export
    // keep a full audit trail of who originally won and gave it up.
    async yieldPrize(winnerId) {
      var winner = this.winners.find(function (w) { return w.id === winnerId; });
      if (!winner || winner.status === 'yielded') return null;
      winner.status = 'yielded';
      winner.yieldedAt = new Date().toISOString();
      await Storage.put('winners', winner);

      var employee = this.employees.find(function (e) { return e.id === winner.employeeId; });
      if (employee) {
        employee.winnerStatus = 'yielded';
        await Storage.put('employees', employee);
      }
      this.notify();
      return winner;
    },

    // ---- settings / media ----
    async saveSettings(patch) {
      this.settings = Object.assign({}, this.settings, patch);
      await Storage.put('settings', { key: 'event', value: this.settings });
      this.notify();
    },
    async saveLogo(blob) {
      await Storage.put('media', { key: 'logo', blob: blob });
      if (this.logoUrl) URL.revokeObjectURL(this.logoUrl);
      this.logoUrl = URL.createObjectURL(blob);
      this.notify();
    },
    async saveAudio(kind, blob) {
      var keyMap = { background: 'audioBackground', countdown: 'audioCountdown', victory: 'audioVictory' };
      await Storage.put('media', { key: keyMap[kind], blob: blob });
      this.audioMeta[kind] = true;
      if (kind === 'background') AudioSystem.setBackgroundMusic(blob);
      if (kind === 'countdown') await AudioSystem.setCountdownSound(blob);
      if (kind === 'victory') await AudioSystem.setVictorySound(blob);
      this.notify();
    },

    // ---- Live Draw custom background (Mode B). No image saved = Mode A
    // (default Tet theme) is used instead — see background.js. ----
    async saveBackgroundImage(blob) {
      await Storage.put('media', { key: 'liveBackground', blob: blob });
      if (this.backgroundUrl) URL.revokeObjectURL(this.backgroundUrl);
      this.backgroundUrl = URL.createObjectURL(blob);
      this.notify();
    },
    async clearBackgroundImage() {
      await Storage.delete('media', 'liveBackground');
      if (this.backgroundUrl) URL.revokeObjectURL(this.backgroundUrl);
      this.backgroundUrl = null;
      this.notify();
    },
    async saveBackgroundSettings(patch) {
      this.backgroundSettings = Object.assign({}, this.backgroundSettings, patch);
      await Storage.put('settings', { key: 'liveBackground', value: this.backgroundSettings });
      this.notify();
    },

    async resetAllResults() {
      this.employees.forEach(function (e) { e.isWinner = false; e.winnerPrizeId = null; e.winnerStatus = null; });
      await Storage.putMany('employees', this.employees);
      await Storage.clear('winners');
      this.winners = [];
      this.currentPrizeId = null;
      this.notify();
    },

    async resetEverything() {
      await Storage.clearAll();
      this.employees = [];
      this.prizes = [];
      this.winners = [];
      this.currentPrizeId = null;
      this.settings = { companyName: '', titleVN: 'TẾT SUM VẦY 2027', titleJP: 'お楽しみ抽選会', subtitleVN: 'LUCKY DRAW', subtitleJP: '', googleClientId: '', googleApiKey: '' };
      if (this.logoUrl) URL.revokeObjectURL(this.logoUrl);
      this.logoUrl = null;
      this.audioMeta = { background: false, countdown: false, victory: false };
      AudioSystem.setBackgroundMusic(null);
      if (this.backgroundUrl) URL.revokeObjectURL(this.backgroundUrl);
      this.backgroundUrl = null;
      this.backgroundSettings = Object.assign({}, BackgroundView.DEFAULTS);
      this.notify();
    }
  };
  AppState.ready = AppState.init();
  global.AppState = AppState;

  // -----------------------------------------------------------------
  // View routing
  // -----------------------------------------------------------------
  function setView(mode) {
    document.body.classList.toggle('mode-live', mode === 'live');
    document.body.classList.toggle('mode-admin', mode === 'admin');
    if (mode === 'live') {
      renderLiveDraw();
      // QA round 2 finding: switching Admin -> Live mid-spin used to
      // unconditionally restart ambient particles, fighting the
      // stopAmbient() call runDraw() already made for the duration of the
      // spin/reveal/celebration. runDraw() is the sole owner of turning
      // ambient back on once the draw actually finishes; entering Live
      // while a draw is still running must not second-guess that.
      if (!drawing) Effects.startAmbient();
      AudioSystem.playBackgroundMusic();
    } else {
      Effects.stopAmbient();
      AudioSystem.pauseBackgroundMusic();
      if (typeof global.refreshAdminPanel === 'function') global.refreshAdminPanel();
    }
  }
  global.setView = setView;

  // -----------------------------------------------------------------
  // Live Draw rendering
  // -----------------------------------------------------------------
  var drawing = false;

  // Wheel display order — a pure presentation-layer shuffle of employee
  // IDs. It never touches AppState.employees, never changes who is
  // eligible, and never changes the odds: a winner is still picked as a
  // uniformly random INDEX into whatever array the wheel is showing, so
  // permuting that array's order cannot bias who gets picked.
  var wheelDisplayOrder = [];

  function getOrderedEligible(employeeList) {
    var eligible = Lottery.getEligibleEmployees(employeeList || AppState.employees);
    var byId = {};
    eligible.forEach(function (e) { byId[e.id] = e; });
    var ordered = [];
    var seen = {};
    wheelDisplayOrder.forEach(function (id) {
      if (byId[id] && !seen[id]) { ordered.push(byId[id]); seen[id] = true; }
    });
    eligible.forEach(function (e) { if (!seen[e.id]) { ordered.push(e); seen[e.id] = true; } });
    return ordered;
  }

  function shuffleWheelOrder() {
    if (drawing) { showToast('Không thể trộn vị trí khi đang quay.'); return; }
    var eligible = Lottery.getEligibleEmployees(AppState.employees);
    var ids = eligible.map(function (e) { return e.id; });
    // Fisher-Yates
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Lottery.secureRandomInt(i + 1);
      var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    }
    wheelDisplayOrder = ids;
    renderWheelPool();
    showToast('Đã trộn vị trí mã nhân viên trên vòng quay.');
  }
  global.shuffleWheelOrder = shuffleWheelOrder;

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderLiveDraw() {
    renderHeader();
    renderBackground();
    renderEmployeePanel();
    renderPrizeArea();
    renderWinnersPanel();
    renderWheelPool();
  }

  var bgTargetsCache = null;
  function renderBackground() {
    if (!bgTargetsCache) {
      bgTargetsCache = {
        imageEl: document.getElementById('liveBgImage'),
        darkEl: document.getElementById('liveBgOverlayDark'),
        redEl: document.getElementById('liveBgOverlayRed'),
        goldEl: document.getElementById('liveBgOverlayGold'),
        vignetteEl: document.getElementById('liveBgVignette')
      };
    }
    document.body.classList.toggle('has-custom-bg', !!AppState.backgroundUrl);
    BackgroundView.apply(bgTargetsCache, AppState.backgroundUrl, AppState.backgroundSettings);
  }

  function renderHeader() {
    var logo = document.getElementById('liveLogo');
    if (AppState.logoUrl) { logo.src = AppState.logoUrl; logo.style.display = ''; }
    else { logo.style.display = 'none'; }
    document.getElementById('liveCompanyName').textContent = AppState.settings.companyName || '';
    document.getElementById('liveTitleVN').textContent = AppState.settings.titleVN || '';

    // Japanese title + both subtitles used to be three separate stacked
    // lines (monotonous, and any empty field left an awkward gap). They're
    // combined into one line with a gold dot between whichever parts are
    // actually filled in — never a dangling separator next to nothing.
    var parts = [AppState.settings.titleJP, AppState.settings.subtitleVN, AppState.settings.subtitleJP]
      .filter(function (s) { return s && s.trim(); });
    document.getElementById('liveSubtitleCombined').innerHTML = parts
      .map(function (s) { return '<span>' + escapeHtml(s) + '</span>'; })
      .join('<span class="live-subtitle-dot" aria-hidden="true">·</span>');
  }

  // The wheel always shows everyone who hasn't won anything yet, independent
  // of which prize is currently selected. Rebuilding is a no-op while the
  // wheel is mid-spin (guarded inside wheel.js) and while the segment set
  // hasn't actually changed, so this is safe to call on every render pass.
  function renderWheelPool() {
    LuckyWheel.setEmployees(getOrderedEligible());
  }

  // Shared by both employee-list surfaces (the compact inline card and the
  // full modal) so marking/exclusion logic for winners/yielded employees
  // lives in exactly one place.
  function buildEmployeeRowsHtml(list) {
    if (!list.length) return '<div class="empty-hint">Không tìm thấy kết quả.</div>';
    return list.map(function (e) {
      var yielded = e.winnerStatus === 'yielded';
      return '<div class="emp-row' + (e.isWinner ? ' is-winner' : '') + (yielded ? ' is-yielded' : '') + '">' +
        '<span class="emp-id">' + escapeHtml(e.id) + '</span>' +
        '<span class="emp-name">' + escapeHtml(e.name) + '</span>' +
        '<span class="emp-dept">' + escapeHtml(e.department) + '</span>' +
        (e.isWinner ? '<span class="emp-badge' + (yielded ? ' badge-yielded' : '') + '">' + (yielded ? '↺ ĐÃ NHƯỜNG' : '✓ WINNER') + '</span>' : '') +
        '</div>';
    }).join('');
  }

  function filterEmployeesByTerm(term) {
    if (!term) return AppState.employees;
    return AppState.employees.filter(function (e) {
      return e.id.toLowerCase().indexOf(term) !== -1 ||
        e.name.toLowerCase().indexOf(term) !== -1 ||
        e.department.toLowerCase().indexOf(term) !== -1;
    });
  }

  // Renders one employee-list surface: reads its own search box (if any),
  // filters, and writes into its own list container. Shared by the modal
  // and the always-on inline card in the left panel — each has its own
  // independent search input/id, so filtering one never affects the other.
  function renderEmployeeListSurface(listId, searchId, totalId) {
    var list = document.getElementById(listId);
    if (!list) return;
    var totalEl = totalId && document.getElementById(totalId);
    if (totalEl) totalEl.textContent = AppState.employees.length;
    if (!AppState.employees.length) {
      list.innerHTML = '<div class="empty-hint">Chưa có danh sách nhân viên.<br>Vào Admin Panel để import file Excel.</div>';
      return;
    }
    var searchInput = searchId && document.getElementById(searchId);
    var term = ((searchInput && searchInput.value) || '').trim().toLowerCase();
    list.innerHTML = buildEmployeeRowsHtml(filterEmployeesByTerm(term));
  }

  function renderEmployeePanel() {
    // Modal list — the full, searchable view (unchanged behavior).
    renderEmployeeListSurface('employeeListPanel', 'liveEmployeeSearch', 'employeeTotalCount');
    // Inline compact list — the always-on glanceable view in the left
    // employee panel, with its own independent search box, scrolling
    // internally within its own flex:1 slot rather than growing the card
    // or the page.
    renderEmployeeListSurface('employeeListInline', 'liveEmployeeSearchInline', 'employeeTotalCountInline');
  }

  // Rebuilds the custom dropdown's option list from AppState.prizes and
  // syncs the trigger button's label — called from renderPrizeArea() below
  // and again after every selection change, so the "remaining" counts in
  // the list and the selected/label state never go stale relative to the
  // native <select> this replaced.
  function renderPrizeDropdown() {
    var list = document.getElementById('prizeDropdownList');
    var label = document.getElementById('prizeDropdownLabel');
    if (!list || !label) return;
    list.innerHTML = AppState.prizes.map(function (p) {
      var remaining = AppState.getPrizeRemaining(p);
      var selected = p.id === AppState.currentPrizeId;
      return '<li role="option" data-prize-id="' + escapeHtml(p.id) + '"' +
        ' class="prize-dropdown-option' + (selected ? ' is-selected' : '') + '"' +
        ' aria-selected="' + (selected ? 'true' : 'false') + '">' +
        '<span>' + escapeHtml(p.nameVN) + '</span>' +
        '<span class="prize-dropdown-option-count">' + remaining + '/' + p.quantity + '</span></li>';
    }).join('');
    var selectedPrize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    label.textContent = selectedPrize ? selectedPrize.nameVN : '▼ Chọn giải';
    label.classList.toggle('is-placeholder', !selectedPrize);
  }

  // -----------------------------------------------------------------
  // Custom prize dropdown — replaces a native <select> (which always pops
  // its option list in the OS's own style, breaking the red/gold theme)
  // with a themed listbox that still behaves like one: arrow keys move the
  // highlight, Enter/Space commits it, Escape/click-outside/Tab close it
  // without changing the selection, and choosing an option always goes
  // through applyCurrentPrizeSelection() — the exact same function the
  // prev/next nav buttons use — so there is only one place that applies
  // the eligibility-warning toast.
  // -----------------------------------------------------------------
  var prizeDropdownActiveIndex = -1;

  function isPrizeDropdownOpen() {
    var list = document.getElementById('prizeDropdownList');
    return !!list && !list.classList.contains('hidden');
  }

  function openPrizeDropdown() {
    var btn = document.getElementById('prizeDropdownBtn');
    var list = document.getElementById('prizeDropdownList');
    if (!btn || !list || btn.disabled) return;
    list.classList.remove('hidden');
    btn.setAttribute('aria-expanded', 'true');
    var options = list.querySelectorAll('.prize-dropdown-option');
    var selectedIndex = -1;
    options.forEach(function (opt, i) { if (opt.classList.contains('is-selected')) selectedIndex = i; });
    prizeDropdownActiveIndex = selectedIndex >= 0 ? selectedIndex : 0;
    highlightPrizeDropdownOption(prizeDropdownActiveIndex);
    list.focus();
  }

  function closePrizeDropdown(returnFocus) {
    var btn = document.getElementById('prizeDropdownBtn');
    var list = document.getElementById('prizeDropdownList');
    if (!list || list.classList.contains('hidden')) return;
    list.classList.add('hidden');
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (returnFocus) btn.focus();
    }
  }

  function highlightPrizeDropdownOption(index) {
    var list = document.getElementById('prizeDropdownList');
    if (!list) return;
    var options = list.querySelectorAll('.prize-dropdown-option');
    options.forEach(function (opt, i) { opt.classList.toggle('is-active', i === index); });
    var active = options[index];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  function choosePrizeDropdownOption(index) {
    var list = document.getElementById('prizeDropdownList');
    if (!list) return;
    var opt = list.querySelectorAll('.prize-dropdown-option')[index];
    if (!opt) return;
    applyCurrentPrizeSelection(opt.getAttribute('data-prize-id'));
    closePrizeDropdown(true);
  }

  function wirePrizeDropdown() {
    var btn = document.getElementById('prizeDropdownBtn');
    var list = document.getElementById('prizeDropdownList');
    if (!btn || !list) return;

    btn.addEventListener('click', function () {
      if (isPrizeDropdownOpen()) closePrizeDropdown(false); else openPrizeDropdown();
    });
    // stopPropagation on every key this widget handles itself — without
    // it, the SAME keydown would also reach the document-level shortcut
    // handler below (a focused <button> isn't excluded by its "typing"
    // check), which would fire a draw at the same moment the host is just
    // trying to open the dropdown or move through its options.
    btn.addEventListener('keydown', function (e) {
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        if (!isPrizeDropdownOpen()) openPrizeDropdown();
      }
    });
    list.addEventListener('keydown', function (e) {
      var options = list.querySelectorAll('.prize-dropdown-option');
      if (e.code === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        if (options.length) { prizeDropdownActiveIndex = Math.min(options.length - 1, prizeDropdownActiveIndex + 1); highlightPrizeDropdownOption(prizeDropdownActiveIndex); }
      } else if (e.code === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        if (options.length) { prizeDropdownActiveIndex = Math.max(0, prizeDropdownActiveIndex - 1); highlightPrizeDropdownOption(prizeDropdownActiveIndex); }
      } else if (e.code === 'Home') {
        e.preventDefault(); e.stopPropagation();
        if (options.length) { prizeDropdownActiveIndex = 0; highlightPrizeDropdownOption(0); }
      } else if (e.code === 'End') {
        e.preventDefault(); e.stopPropagation();
        if (options.length) { prizeDropdownActiveIndex = options.length - 1; highlightPrizeDropdownOption(prizeDropdownActiveIndex); }
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault(); e.stopPropagation();
        choosePrizeDropdownOption(prizeDropdownActiveIndex);
      } else if (e.code === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        closePrizeDropdown(true);
      } else if (e.code === 'Tab') {
        closePrizeDropdown(false);
      }
    });
    list.addEventListener('click', function (e) {
      var opt = e.target.closest ? e.target.closest('.prize-dropdown-option') : null;
      if (!opt) return;
      var options = Array.prototype.slice.call(list.querySelectorAll('.prize-dropdown-option'));
      choosePrizeDropdownOption(options.indexOf(opt));
    });
    document.addEventListener('click', function (e) {
      if (!isPrizeDropdownOpen()) return;
      var wrap = document.getElementById('prizeDropdown');
      if (wrap && !wrap.contains(e.target)) closePrizeDropdown(false);
    });
  }

  function renderPrizeArea() {
    renderPrizeDropdown();
    var prize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    var nameEl = document.getElementById('currentPrizeName');
    var descEl = document.getElementById('currentPrizeDescription');
    var nameJpEl = document.getElementById('currentPrizeNameJP');
    var roundEl = document.getElementById('currentPrizeRemaining');

    var ordinalEl = document.getElementById('prizeOrdinal');
    var prevBtn = document.getElementById('prizePrevBtn');
    var nextBtn = document.getElementById('prizeNextBtn');
    var prizeIndex = AppState.prizes.findIndex(function (p) { return p.id === AppState.currentPrizeId; });
    if (ordinalEl) {
      ordinalEl.textContent = prizeIndex >= 0
        ? ('GIẢI ' + (prizeIndex + 1) + '/' + AppState.prizes.length)
        : 'GIẢI —/' + AppState.prizes.length;
    }
    if (prevBtn) prevBtn.disabled = AppState.prizes.length < 2;
    if (nextBtn) nextBtn.disabled = AppState.prizes.length < 2;

    if (!prize) {
      nameEl.textContent = 'CHỌN GIẢI ĐỂ BẮT ĐẦU';
      descEl.textContent = '';
      nameJpEl.textContent = '';
      roundEl.textContent = '';
      setDrawButtonsDisabled(true);
      return;
    }
    var drawnCount = AppState.getPrizeDrawnCount(prize.id);
    var remaining = prize.quantity - drawnCount;
    nameEl.textContent = prize.nameVN;
    descEl.textContent = prize.description || '';
    nameJpEl.textContent = prize.nameJP || '';
    roundEl.textContent = remaining > 0
      ? ('LƯỢT QUAY ' + (drawnCount + 1) + ' / ' + prize.quantity)
      : 'ĐÃ QUAY ĐỦ';
    setDrawButtonsDisabled(drawing || remaining <= 0);
  }

  // The hub button (#drawButton, inside the wheel) and the bottom action-row
  // pill (#drawButtonMain) both trigger the exact same runDraw() — this just
  // keeps their disabled state (and therefore their clickability) in lockstep
  // wherever either one used to be toggled alone.
  function setDrawButtonsDisabled(state) {
    var btn = document.getElementById('drawButton');
    var btnMain = document.getElementById('drawButtonMain');
    if (btn) btn.disabled = state;
    if (btnMain) btnMain.disabled = state;
  }

  // Moves AppState.currentPrizeId by `offset` within AppState.prizes' order
  // (used by the prize-panel's ‹ › navigator) — shares the exact same
  // AppState.setCurrentPrize()/eligibility-warning path the <select> change
  // handler uses, just reached from a different control.
  function selectPrizeByOffset(offset) {
    var prizes = AppState.prizes;
    if (!prizes.length) return;
    var currentIndex = prizes.findIndex(function (p) { return p.id === AppState.currentPrizeId; });
    var nextIndex = currentIndex < 0
      ? 0
      : Math.max(0, Math.min(prizes.length - 1, currentIndex + offset));
    var nextPrize = prizes[nextIndex];
    if (!nextPrize || nextPrize.id === AppState.currentPrizeId) return;
    applyCurrentPrizeSelection(nextPrize.id);
  }

  // Shared by the custom dropdown and the prev/next nav buttons so both
  // controls apply the exact same eligibility-warning logic.
  function applyCurrentPrizeSelection(prizeId) {
    AppState.setCurrentPrize(prizeId || null);
    renderPrizeDropdown();
    var prize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    if (prize) {
      var remaining = AppState.getPrizeRemaining(prize);
      var eligible = Lottery.getEligibleEmployees(AppState.employees).length;
      if (remaining > 0 && eligible < remaining) {
        showToast('Chỉ còn ' + eligible + ' nhân viên chưa trúng thưởng, không đủ cho ' + remaining + ' người của giải này.');
      }
    }
  }

  function renderWinnersPanel() {
    // Yielded entries stay in AppState.winners for the audit trail (Admin
    // results + Excel export), but the on-stage list is meant to read as
    // "current happy winners" — showing someone who gave their prize away
    // here would just confuse the live audience.
    var active = AppState.winners.filter(function (w) { return w.status !== 'yielded'; });
    var html;
    if (!active.length) {
      html = '<div class="empty-hint">Chưa có ai trúng thưởng.</div>';
    } else {
      var byPrizeOrder = active.slice().sort(function (a, b) { return new Date(b.drawTime) - new Date(a.drawTime); });
      html = byPrizeOrder.map(function (w, idx) {
        return '<div class="winner-card new-winner">' +
          '<div class="winner-prize"><svg class="winner-prize-icon" aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><circle cx="10" cy="4.5" r="3.4"/><circle cx="15.23" cy="8.3" r="3.4"/><circle cx="13.23" cy="14.45" r="3.4"/><circle cx="6.77" cy="14.45" r="3.4"/><circle cx="4.77" cy="8.3" r="3.4"/></svg>' + escapeHtml(w.prizeNameVN) + '</div>' +
          '<div class="winner-name"><span class="winner-rank">' + (idx + 1) + '</span>' + escapeHtml(w.employeeName) + '</div>' +
          '<div class="winner-meta">' + escapeHtml(w.employeeId) + ' · ' + escapeHtml(w.department) + '</div>' +
          '</div>';
      }).join('');
    }
    // #winnersPanel is the always-visible desktop/tablet column;
    // #winnersPanelModal is the same content inside the phone-only "XEM
    // KẾT QUẢ" modal (index.html) — kept in lockstep here so callers never
    // need to know a second target exists.
    var panel = document.getElementById('winnersPanel');
    if (panel) panel.innerHTML = html;
    var modalPanel = document.getElementById('winnersPanelModal');
    if (modalPanel) modalPanel.innerHTML = html;
  }

  // -----------------------------------------------------------------
  // Draw sequence — one click = one winner, phases per spec section 15
  // -----------------------------------------------------------------
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function showToast(msg) {
    var toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toast.classList.remove('show'); }, 3200);
  }
  global.showToast = showToast;

  // Fire-and-forget pointer wobble via the Web Animations API — never a
  // classList+forced-reflow restart, since this can fire many times a
  // second during the fast phase and reflow would be a real jank source.
  //
  // `strength` (0..1) scales both amplitude and duration, and the caller
  // always waits at least the returned duration before firing another —
  // that self-limiting gap is what stops consecutive pings from
  // overlapping (an earlier version used a fixed 70ms gap against a
  // 180ms animation, so fast spins stacked pings and the pointer visibly
  // snapped back to 0 mid-wobble instead of vibrating smoothly).
  // Targets the INNER .wheel-pointer-shape, never the outer #wheelPointer —
  // the outer element's position/transform is fixed entirely in CSS (see
  // the comment on .wheel-pointer in style.css) and must never be written
  // to from here, or the wobble's transform would silently override that
  // fixed positioning and visibly relocate the pointer during the spin.
  function pingPointer(pointerShape, strength) {
    strength = strength == null ? 1 : Math.max(0.3, Math.min(1, strength));
    var amp1 = -9 * strength, amp2 = 7 * strength;
    var duration = Math.round(120 + 80 * strength);
    pointerShape.animate([
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(' + amp1 + 'deg)', offset: 0.3 },
      { transform: 'rotate(' + amp2 + 'deg)', offset: 0.6 },
      { transform: 'rotate(0deg)' }
    ], { duration: duration, easing: 'ease-out' });
    return duration;
  }
  // Lets the wheel rim's chase-light (animations.css) speed up/slow down
  // with the actual spin — reads as the lights "following" the wheel
  // rather than running on their own unrelated clock. Only the chase-pulse
  // animation's *rate* is touched (via WAAPI playbackRate, not by
  // recomputing keyframes or driving it from rAF ourselves), so this is a
  // cheap per-tick property set, not a second animation system — and the
  // slower, independent bulb-ambient-shimmer layer is deliberately left
  // alone so the ring never looks fully synced/mechanical.
  // Bulbs are built once in wheel.js's buildSkeleton() and never rebuilt
  // (setEmployees() only touches segments/labels), so their Animation
  // objects are cached the first time this runs and reused after.
  var bulbChaseAnimsCache = null;
  function getBulbChaseAnimations() {
    if (bulbChaseAnimsCache) return bulbChaseAnimsCache;
    var anims = [];
    document.querySelectorAll('.wheel-bulb').forEach(function (bulb) {
      if (!bulb.getAnimations) return;
      bulb.getAnimations().forEach(function (a) {
        if (a.animationName && a.animationName.indexOf('bulb-chase-pulse') === 0) anims.push(a);
      });
    });
    if (anims.length) bulbChaseAnimsCache = anims;
    return anims;
  }
  function setBulbChaseRate(rate) {
    getBulbChaseAnimations().forEach(function (a) { a.playbackRate = rate; });
  }

  function flashPointer(pointerShape) {
    pointerShape.animate([
      { filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.5)) brightness(1)' },
      { filter: 'drop-shadow(0 0 26px rgba(244,209,96,0.95)) brightness(1.6)', offset: 0.4 },
      { filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.5)) brightness(1)' }
    ], { duration: 800, easing: 'ease-out' });
  }
  function lockGlowWheel(wheelContainer) {
    wheelContainer.animate([
      { filter: 'drop-shadow(0 20px 45px rgba(0,0,0,0.55))', transform: 'scale(1)' },
      { filter: 'drop-shadow(0 0 60px rgba(244,209,96,0.85))', transform: 'scale(1.02)', offset: 0.35 },
      { filter: 'drop-shadow(0 20px 45px rgba(0,0,0,0.55))', transform: 'scale(1)' }
    ], { duration: 1000, easing: 'ease-out' });
  }

  /*
   * Fairness contract (spec section 15): the winner is decided by
   * Lottery.secureRandomInt() BEFORE any wheel rotation is computed, and the
   * full target rotation is calculated right then. Everything after that is
   * ONE continuous requestAnimationFrame-driven animation from the current
   * angle straight to that pre-computed target — never a chain of separate
   * spin/creep/snap calls — so there is nothing that could look like a
   * teleport or a stutter, and nothing that could change who wins mid-spin.
   */
  async function runDraw() {
    if (drawing) return;
    var prize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    if (!prize) { showToast('Vui lòng chọn một giải trước khi quay.'); return; }
    var remaining = AppState.getPrizeRemaining(prize);
    var eligible = getOrderedEligible();
    var check = Lottery.canDrawPrize(prize, remaining, eligible.length);
    if (!check.ok) { showToast(check.reason); return; }

    // Everything from here down to the first `await` runs in one
    // synchronous tick — this atomicity (not the disabled attribute, which
    // a rapid SPACE/ENTER bypasses) is what guarantees a second concurrent
    // call can never slip past the `if (drawing) return;` guard above.
    // QA round 2 regression note: a fresh-data fetch used to sit ABOVE this
    // point (before `drawing = true`), which reopened exactly that race —
    // it must stay below the lock, never above it.
    drawing = true;
    var btn = document.getElementById('drawButton');
    var btnLabel = btn.querySelector('.draw-button-vn');
    var shuffleBtn = document.getElementById('shuffleBtn');
    var prizeSelect = document.getElementById('prizeDropdownBtn');
    var stage = document.getElementById('drawStage');
    // The wobble/flash effects below must never touch #wheelPointer itself
    // (its position is fixed entirely in CSS — see the comment on
    // .wheel-pointer in style.css) — they target this inner shape element
    // instead, which has no positioning transform for them to clobber.
    var pointer = document.querySelector('#wheelPointer .wheel-pointer-shape');
    var wheelContainer = document.getElementById('wheelContainer');
    setDrawButtonsDisabled(true);
    if (shuffleBtn) shuffleBtn.disabled = true;
    // Prevents switching to a different prize mid-spin, which would leave
    // the prize-info panel showing the new prize's name while the wheel is
    // still resolving the old one's draw (found during audit — the winner
    // itself was never at risk since runDraw() closes over `prize` by
    // value, but the display would visibly contradict the reveal card).
    if (prizeSelect) prizeSelect.disabled = true;
    closePrizeDropdown(false);
    if (btnLabel) btnLabel.textContent = 'ĐANG QUAY...';
    document.body.classList.add('is-drawing');
    // Ambient idle effects (fireworks + falling petals) are specifically an
    // idle-screen thing — pausing them for the duration of the spin/reveal/
    // celebration keeps the wheel the undisputed focus during the dramatic
    // beat instead of competing with a second layer of fireworks.
    Effects.stopAmbient();
    stage.innerHTML = '';

    // QA round 2 finding: this app has no cross-tab sync, so if Live Draw
    // is somehow open in two tabs/windows sharing the same IndexedDB, each
    // tab's AppState.employees is only as fresh as its own last load and
    // has no idea another tab just recorded a winner. Re-reading employees
    // now — safely after the synchronous lock above, so this await cannot
    // reopen the double-spin race — and using this SAME list for both the
    // visual wheel and the winner pick keeps DATA WINNER = WHEEL VISUAL
    // WINNER intact. Shrinks the multi-tab window from "the whole tab
    // session" down to milliseconds; does not fully eliminate it
    // (recordWinner() itself still doesn't re-check at write time).
    // Running Live Draw in more than one tab at once remains unsupported.
    var freshEmployees = await Storage.getAll('employees');
    AppState.employees = freshEmployees;
    eligible = getOrderedEligible(freshEmployees);
    if (eligible.length === 0 || AppState.getPrizeRemaining(prize) <= 0) {
      // Someone/something else (another tab, or an admin action that
      // slipped in between) changed the picture since we last checked —
      // abort cleanly rather than draw from data we know is stale.
      showToast('Dữ liệu vừa được cập nhật (có thể từ nơi khác) — vui lòng thử lại.');
      stage.innerHTML = '';
      document.body.classList.remove('is-drawing');
      if (document.body.classList.contains('mode-live')) Effects.startAmbient();
      drawing = false;
      if (shuffleBtn) shuffleBtn.disabled = false;
      if (prizeSelect) prizeSelect.disabled = false;
      renderLiveDraw();
      return;
    }

    // The wheel must show exactly the pool we are about to draw from.
    LuckyWheel.setEmployees(eligible);
    AudioSystem.ensureContext();

    // Phase 1 — Ready (wheel stationary; nothing is being animated here, so
    // a plain timeout is fine — the rule against setTimeout is specifically
    // about driving the rotation, which this does not touch).
    stage.innerHTML = '<div class="stage-ready">SẴN SÀNG?</div>';
    await wait(500);
    stage.innerHTML = '';

    // ---- Winner decided here, before any rotation math runs ----
    var winnerIdx = Lottery.secureRandomInt(eligible.length);
    var winnerEmployee = eligible[winnerIdx];
    var extraSpins = 7 + Math.floor(Math.random() * 3);
    var finalTarget = LuckyWheel.computeTargetRotationForIndex(winnerIdx, extraSpins);

    // Countdown text is purely cosmetic (DOM text only, never the rotation)
    // so scheduling it with setTimeout alongside the single rAF-driven spin
    // below is safe — it cannot introduce any stepping in the wheel itself.
    var SPIN_MS = 8500;
    var countdownTimers = [
      setTimeout(function () { stage.innerHTML = '<div class="stage-countdown">3</div>'; AudioSystem.playCountdownTick(); }, SPIN_MS - 1350),
      setTimeout(function () { stage.innerHTML = '<div class="stage-countdown">2</div>'; AudioSystem.playCountdownTick(); }, SPIN_MS - 900),
      setTimeout(function () { stage.innerHTML = '<div class="stage-countdown">1</div>'; AudioSystem.playCountdownTick(); }, SPIN_MS - 450)
    ];

    // A cheap, CSS-only "energy" cue for the fast-spin stretch — intensifies
    // the glow that's already behind the wheel rather than adding a new
    // element or any per-frame blur work. Timed to roughly match where the
    // eased curve above leaves its high-speed plateau (see wheelSpinVelocity
    // in wheel.js) and switches into the long deceleration.
    document.body.classList.add('is-fast-spin');
    var fastSpinTimer = setTimeout(function () {
      document.body.classList.remove('is-fast-spin');
    }, SPIN_MS * 0.82);

    // Phase 2-7 — ready→accelerate→high speed→second kick→decelerate→
    // final approach→settle, all as one continuous eased rotation.
    var lastTickAt = 0;
    var lastPingAt = 0;
    var pingGapMs = 200; // self-updates to each ping's own duration below —
                          // that's what guarantees consecutive pings never
                          // overlap, regardless of how fast crossings fire.
    var PING_FAST_DEG_PER_SEC = 900;
    var lastChaseSyncAt = 0;
    await LuckyWheel.animateTo(finalTarget, SPIN_MS, LuckyWheel.Easing.wheelSpin, function (deg, crossed, degPerSec) {
      var now = performance.now();
      if (now - lastTickAt > 45) {
        AudioSystem.playWheelTick();
        lastTickAt = now;
      }
      // Fast spin -> subtler, shorter wobble (less visual noise, no
      // overlap risk); slow, near-settle crossings -> full, crisp wobble.
      var speed = Math.min(1, Math.abs(degPerSec) / PING_FAST_DEG_PER_SEC);
      if (now - lastPingAt >= pingGapMs) {
        var strength = 1 - speed * 0.65;
        pingGapMs = pingPointer(pointer, strength);
        lastPingAt = now;
      }
      // Throttled well below the ping cadence — this only sets a playback
      // rate (cheap), but there's no reason to touch 30+ Animation objects
      // more often than the eye can actually perceive a rate change.
      if (now - lastChaseSyncAt >= 120) {
        setBulbChaseRate(0.7 + speed * 2.3);
        lastChaseSyncAt = now;
      }
    });
    clearTimeout(fastSpinTimer);
    document.body.classList.remove('is-fast-spin');
    countdownTimers.forEach(clearTimeout);
    stage.innerHTML = '';
    setBulbChaseRate(1); // back to its own ambient pace once the spin settles

    // The wheel is now sitting exactly on the pre-chosen winner — the eased
    // curve above already ramps velocity to zero right at finalTarget, so
    // there is no separate "final snap" step needed. A tiny bounded wobble
    // (see settleBounce in wheel.js) is the only motion added here, purely
    // cosmetic and incapable of drifting onto a different segment.
    LuckyWheel.settleBounce();
    flashPointer(pointer);
    lockGlowWheel(wheelContainer);
    AudioSystem.playWheelLockIn();
    await wait(200);

    // Phase 7 — reveal (always the full name — never just the MNV). The
    // "Nhường giải" button starts disabled: there is no winner RECORD yet
    // (recordWinner only runs at the end of Phase 9, deliberately after the
    // celebration — see the comment there), so it has nothing to act on
    // until that record exists. It gets wired up and enabled right after.
    var prizeOrdinalNum = AppState.prizes.findIndex(function (p) { return p.id === prize.id; }) + 1;
    // Prize NAME (the actual item, e.g. "Máy giặt LG 9kg"), never the prize
    // TITLE (prize.nameVN, e.g. "Giải 3") — using nameVN here was the bug:
    // whenever an admin's "Tên giải" field literally read "Giải 3" (matching
    // its own ordinal), the line rendered as "GIẢI 3 - Giải 3". description
    // is the actual reward, so it never repeats the ordinal/title.
    // A full-stage scrim BEHIND the card (not just a background on the card
    // itself) so the whole wheel visible around the popup gets softly
    // blurred, not only the sliver of it directly behind the card's own
    // box — the card is rendered after it in the DOM so it stays crisp.
    stage.innerHTML = '<div class="stage-reveal-backdrop" aria-hidden="true"></div>' +
      '<div class="stage-reveal">' +
      '<button type="button" id="revealCloseBtn" class="reveal-close-btn" aria-label="Đóng thông báo trúng thưởng"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '<div class="reveal-congrats">🎊 CHÚC MỪNG 🎊<br><span class="reveal-jp">おめでとうございます</span></div>' +
      '<div class="reveal-name">' + escapeHtml(winnerEmployee.name) + '</div>' +
      '<div class="reveal-meta">' + escapeHtml(winnerEmployee.id) + ' · ' + escapeHtml(winnerEmployee.department) + '</div>' +
      '<div class="reveal-prize-divider" aria-hidden="true"></div>' +
      '<div class="reveal-prize-line">GIẢI ' + prizeOrdinalNum + ' - ' + escapeHtml(prize.description || prize.nameVN) + '</div>' +
      '<button type="button" id="yieldPrizeBtn" class="yield-prize-btn" disabled>Nhường giải cho người khác</button>' +
      '</div>';
    // Dismiss-only: hides the announcement so the host can keep it out of
    // the way before starting the next draw. Never touches winner data,
    // the prize's drawn count, or the eligible pool — recordWinner() below
    // runs on its own regardless of whether this card is still on screen.
    // Only the small top-right X closes it now (the redundant full-width
    // "ĐÓNG" button was removed).
    function closeRevealCard() {
      if (stage.querySelector('.stage-reveal')) stage.innerHTML = '';
    }
    var revealCloseBtn = document.getElementById('revealCloseBtn');
    if (revealCloseBtn) revealCloseBtn.addEventListener('click', closeRevealCard);
    AudioSystem.playRevealChime();
    await wait(300);

    // Phase 8 — victory effects
    var stageRect = stage.getBoundingClientRect();
    Effects.confettiBurst(160);
    Effects.fireworksBurst(stageRect.left + stageRect.width / 2, stageRect.top + stageRect.height / 3, 90);
    var cancelShow = Effects.fireworksShow(2200);
    AudioSystem.playVictoryFanfare();
    document.body.classList.add('is-celebrating');
    await wait(2600);
    cancelShow();
    document.body.classList.remove('is-celebrating');

    // Phase 9 — save. This also removes the winner from the eligible pool,
    // so the next renderLiveDraw() call adaptively shrinks the wheel.
    var winnerRecord = await AppState.recordWinner(winnerEmployee, prize);

    // The reveal card (with its disabled "Nhường giải" button) is still on
    // screen and stays there until the host starts another draw — nothing
    // clears stage.innerHTML in between. Now that a real winner record
    // exists, wire the button up and enable it.
    var yieldBtn = document.getElementById('yieldPrizeBtn');
    if (yieldBtn) {
      yieldBtn.disabled = false;
      yieldBtn.addEventListener('click', function () {
        handleYieldPrize(winnerRecord, prize, winnerEmployee, yieldBtn);
      }, { once: true });
    }

    document.body.classList.remove('is-drawing');
    drawing = false;
    if (btnLabel) btnLabel.textContent = 'TIẾP TỤC QUAY';
    if (shuffleBtn) shuffleBtn.disabled = false;
    if (prizeSelect) prizeSelect.disabled = false;
    if (document.body.classList.contains('mode-live')) Effects.startAmbient();
    renderLiveDraw();
  }
  global.runDraw = runDraw;

  /*
   * "Nhường giải" (yield prize): the just-announced winner gives up this
   * prize to someone else. Per the fairness contract, this must not turn
   * into a shortcut draw — the button that appears afterward ("Quay lại
   * ngay") simply pre-selects this same prize and calls runDraw() again,
   * so the redraw goes through the exact same 9-phase sequence (and the
   * same secureRandomInt-before-rotation ordering) as every other draw.
   */
  async function handleYieldPrize(winnerRecord, prize, employee, btnEl) {
    if (drawing) return;
    var confirmMsg = 'Xác nhận nhường giải "' + prize.nameVN + '" thay cho ' + employee.name + '?\n\n' +
      employee.name + ' sẽ bị loại khỏi TẤT CẢ các lượt quay còn lại của sự kiện (không chỉ giải này) và không thể được quay trúng lần nữa.\n\n' +
      'Thao tác này không thể hoàn tác. Bạn có chắc chắn?';
    if (!window.confirm(confirmMsg)) return;

    await AppState.yieldPrize(winnerRecord.id);
    showToast(employee.name + ' đã nhường lại giải "' + prize.nameVN + '".');
    renderLiveDraw();

    // Swap the button in place for a dedicated "redraw now" trigger, rather
    // than requiring the host to reopen the prize dropdown and press QUAY
    // THƯỞNG again.
    btnEl.outerHTML = '<button type="button" id="redrawNowBtn" class="yield-prize-btn redraw-now-btn">Quay lại ngay cho giải này</button>';
    var redrawBtn = document.getElementById('redrawNowBtn');
    if (redrawBtn) {
      redrawBtn.addEventListener('click', function () {
        AppState.setCurrentPrize(prize.id);
        runDraw();
      }, { once: true });
    }
  }

  // -----------------------------------------------------------------
  // Fullscreen + keyboard shortcuts
  // -----------------------------------------------------------------
  function toggleFullscreen() {
    // Safari macOS < 16.4 only ever shipped the prefixed
    // webkitRequestFullscreen/webkitExitFullscreen pair (no Promise
    // return value) — the button is already hidden entirely on platforms
    // with neither API (see the boot-time capability check), so this only
    // needs to pick whichever of the two forms actually exists here.
    var el = document.documentElement;
    var isFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    if (!isFullscreen) {
      if (el.requestFullscreen) el.requestFullscreen().catch(function () {});
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    }
  }
  global.toggleFullscreen = toggleFullscreen;

  // Lets admin.js refuse destructive employee/prize mutations while a draw
  // is in flight (QA round 2 finding): runDraw() closes over the winner
  // employee/prize objects at the start of the sequence, but only writes
  // them via AppState.recordWinner() ~12s later at the very end — if the
  // admin replaces/clears the employee list or deletes the prize in that
  // window, recordWinner() would silently resurrect a stale, no-longer-
  // current record into IndexedDB (verified: reappears in the live roster
  // after a refresh). Guarding the mutation at the source is simpler and
  // more robust than trying to make recordWinner() detect staleness after
  // the fact.
  global.isDrawing = function () { return drawing; };

  // On-demand employee list (formerly a permanent side panel) — opened from
  // the bottom action row, matching the reference layout which has no
  // always-visible employee list. Reuses #employeeListPanel/#liveEmployee
  // Search/#employeeTotalCount exactly as renderEmployeePanel() already
  // renders them; only the surrounding modal chrome is new.
  function openEmployeeModal() {
    var modal = document.getElementById('employeeListModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderEmployeePanel();
    var search = document.getElementById('liveEmployeeSearch');
    if (search) search.focus();
  }
  function closeEmployeeModal() {
    var modal = document.getElementById('employeeListModal');
    if (modal) modal.classList.add('hidden');
  }
  global.openEmployeeModal = openEmployeeModal;
  global.closeEmployeeModal = closeEmployeeModal;

  // Phone-only counterpart to the employee modal above — same on-demand
  // pattern, for the results list (#viewResultsBtn only becomes visible at
  // the phone breakpoint; renderWinnersPanel() already keeps this modal's
  // content in sync on every winner change, so opening it here just needs
  // one fresh render in case it was stale from before the panel existed).
  function openResultsModal() {
    var modal = document.getElementById('resultsListModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderWinnersPanel();
  }
  function closeResultsModal() {
    var modal = document.getElementById('resultsListModal');
    if (modal) modal.classList.add('hidden');
  }
  global.openResultsModal = openResultsModal;
  global.closeResultsModal = closeResultsModal;

  document.addEventListener('keydown', function (e) {
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    var modal = document.getElementById('employeeListModal');
    var modalOpen = modal && !modal.classList.contains('hidden');
    var resultsModal = document.getElementById('resultsListModal');
    var resultsModalOpen = resultsModal && !resultsModal.classList.contains('hidden');
    if (e.code === 'Escape' && resultsModalOpen) { closeResultsModal(); return; }
    if (resultsModalOpen) return;
    if (e.code === 'Escape' && modalOpen) { closeEmployeeModal(); return; }
    // While the employee list modal is open, shortcuts below (draw/mute/
    // fullscreen) stay disabled — same reasoning as the existing "typing"
    // gate: a keystroke meant for the search box or the modal itself must
    // never accidentally start a draw underneath it.
    if (modalOpen) return;
    if (e.code === 'KeyF' && !typing) { toggleFullscreen(); return; }
    if (e.code === 'KeyM' && !typing) {
      var muted = AudioSystem.toggleMuted();
      showToast(muted ? 'Đã tắt âm thanh' : 'Đã bật âm thanh');
      var btn = document.getElementById('muteToggle');
      if (btn) btn.classList.toggle('is-muted', muted);
      return;
    }
    if (document.body.classList.contains('mode-live') && (e.code === 'Space' || e.code === 'Enter')) {
      if (typing) return;
      e.preventDefault();
      runDraw();
    }
  });

  // -----------------------------------------------------------------
  // Boot
  // -----------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async function () {
    var canvas = document.getElementById('effectsCanvas');
    Effects.init(canvas);
    LuckyWheel.init(document.getElementById('wheelContainer'));

    document.getElementById('unlockAudioOverlay').addEventListener('click', function () {
      // Audio is a nice-to-have, never a gate — if AudioContext throws for
      // any reason (unavailable, restricted permissions policy, a future
      // WebKit quirk), the overlay must still dismiss. Before this guard,
      // an exception here left `classList.add('hidden')` unreached, and
      // since this listener is {once:true}, the overlay would stay stuck
      // over the entire Live Draw screen with no way to retry or dismiss it.
      try { AudioSystem.ensureContext(); } catch (e) { /* fall through to still unlocking the screen */ }
      document.getElementById('unlockAudioOverlay').classList.add('hidden');
    }, { once: true });

    document.getElementById('drawButton').addEventListener('click', runDraw);
    document.getElementById('drawButtonMain').addEventListener('click', runDraw);
    wirePrizeDropdown();
    document.getElementById('prizePrevBtn').addEventListener('click', function () { selectPrizeByOffset(-1); });
    document.getElementById('prizeNextBtn').addEventListener('click', function () { selectPrizeByOffset(1); });
    document.getElementById('viewEmployeeListBtn').addEventListener('click', openEmployeeModal);
    document.getElementById('closeEmployeeModalBtn').addEventListener('click', closeEmployeeModal);
    document.getElementById('employeeModalBackdrop').addEventListener('click', closeEmployeeModal);
    document.getElementById('viewResultsBtn').addEventListener('click', openResultsModal);
    document.getElementById('closeResultsModalBtn').addEventListener('click', closeResultsModal);
    document.getElementById('resultsModalBackdrop').addEventListener('click', closeResultsModal);
    // iPhone Safari has no Fullscreen API for arbitrary elements at all
    // (document.fullscreenEnabled is false there — iPadOS 13+ does support
    // it). Leaving the button visible would mean a tap with zero visible
    // response, which reads as broken rather than "not supported" — hiding
    // it outright is the honest, spec-required behavior for that platform.
    var fullscreenBtnEl = document.getElementById('fullscreenBtn');
    if (document.fullscreenEnabled || document.webkitFullscreenEnabled) {
      fullscreenBtnEl.addEventListener('click', toggleFullscreen);
    } else {
      fullscreenBtnEl.classList.add('hidden');
    }
    document.getElementById('muteToggle').addEventListener('click', function () {
      var muted = AudioSystem.toggleMuted();
      this.classList.toggle('is-muted', muted);
    });
    document.getElementById('volumeSlider').addEventListener('input', function (e) {
      AudioSystem.setVolume(Number(e.target.value) / 100);
    });
    document.getElementById('wheelOpacitySlider').addEventListener('input', function (e) {
      LuckyWheel.setWheelOpacity(Number(e.target.value) / 100);
    });
    // Multiplies --wheel-size-base (style.css) via --wheel-zoom on the root
    // element — the hub button and pointer are both already derived from
    // --wheel-size, so this scales all three together without ever risking
    // the pointer drifting off the wheel's rim.
    document.getElementById('wheelZoomSlider').addEventListener('input', function (e) {
      var pct = Number(e.target.value);
      document.documentElement.style.setProperty('--wheel-zoom', pct / 100);
      var valueEl = document.getElementById('wheelZoomValue');
      if (valueEl) valueEl.textContent = pct + '%';
    });
    document.getElementById('shuffleBtn').addEventListener('click', shuffleWheelOrder);
    document.getElementById('backToAdminBtn').addEventListener('click', function () { setView('admin'); });
    document.getElementById('goLiveBtn').addEventListener('click', function () { setView('live'); });
    document.getElementById('liveEmployeeSearch').addEventListener('input', function () { renderEmployeePanel(); });
    document.getElementById('liveEmployeeSearchInline').addEventListener('input', function () { renderEmployeePanel(); });

    await AppState.ready;
    // Keep this flag correct regardless of which view is active — it has
    // no visible effect while Live Draw is hidden, but should never be
    // allowed to go stale (e.g. admin resets the background while parked
    // on the Admin Panel).
    AppState.onChange(function () {
      document.body.classList.toggle('has-custom-bg', !!AppState.backgroundUrl);
    });
    AppState.onChange(function () {
      if (document.body.classList.contains('mode-live')) renderLiveDraw();
    });
    setView('admin');
  });
})(window);
