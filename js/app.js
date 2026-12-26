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
    pendingDraw: null,
    lastSavedAt: null,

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
      if (cdRow && cdRow.blob) { try { await AudioSystem.setCountdownSound(cdRow.blob); this.audioMeta.countdown = true; } catch (e) { showToast('Không đọc được âm đếm ngược. Sẽ dùng âm mặc định.'); } }
      if (vicRow && vicRow.blob) { try { await AudioSystem.setVictorySound(vicRow.blob); this.audioMeta.victory = true; } catch (e) { showToast('Không đọc được âm chiến thắng. Sẽ dùng âm mặc định.'); } }
      if (liveBgRow && liveBgRow.blob) this.backgroundUrl = URL.createObjectURL(liveBgRow.blob);
      if (liveBgSettingsRow) this.backgroundSettings = Object.assign({}, BackgroundView.DEFAULTS, liveBgSettingsRow.value);

      var pendingRow = await Storage.get('settings', 'pendingDraw');
      this.pendingDraw = pendingRow ? pendingRow.value : null;
      if (this.pendingDraw) this.currentPrizeId = this.pendingDraw.prize.id;
      this.lastSavedAt = new Date();
      this.notify();
    },

    reconcileEmployees(list) {
      var history = new Map(this.winners.map(function (w) { return [w.employeeId, w]; }));
      return list.map(function (e) {
        var winner = history.get(e.id);
        return Object.assign({}, e, {isWinner:!!winner, winnerPrizeId:winner ? winner.prizeId : null, winnerStatus:winner ? winner.status : null});
      });
    },
    assertMutable() {
      if (drawing || this.pendingDraw || Workflow.busy) throw new Error('Vui lòng hoàn tất lượt quay hoặc tác vụ dữ liệu trước khi thay đổi dữ liệu.');
    },
    // ---- employees ----
    async replaceEmployees(list) {
      this.assertMutable();
      list = this.reconcileEmployees(list);
      await Storage.atomic(['employees'], function (t) { var store = t.objectStore('employees'); store.clear(); list.forEach(function (e) { store.put(e); }); });
      this.employees = list;
      this.notify();
    },
    async appendEmployees(list) {
      this.assertMutable();
      list = this.reconcileEmployees(list);
      var existingIds = Object.create(null);
      this.employees.forEach(function (e) { existingIds[e.id] = true; });
      var added = list.filter(function (e) { return !existingIds[e.id]; });
      await Storage.putMany('employees', added);
      this.employees = this.employees.concat(added);
      this.notify();
      return added.length;
    },
    async clearEmployees() {
      this.assertMutable();
      await Storage.clear('employees');
      this.employees = [];
      this.notify();
    },

    // ---- prizes ----
    async addPrize(prize) {
      this.assertMutable();
      prize.id = prize.id || uid();
      if (prize.order === undefined) prize.order = this.prizes.length ? Math.max.apply(null, this.prizes.map(function (p) { return p.order; })) + 1 : 1;
      await Storage.put('prizes', prize);
      this.prizes.push(prize);
      this.prizes.sort(function (a, b) { return a.order - b.order; });
      this.notify();
    },
    async updatePrize(prize) {
      this.assertMutable();
      await Storage.put('prizes', prize);
      var idx = this.prizes.findIndex(function (p) { return p.id === prize.id; });
      if (idx !== -1) this.prizes[idx] = prize;
      this.prizes.sort(function (a, b) { return a.order - b.order; });
      this.notify();
    },
    async replacePrizes(list) {
      this.assertMutable();
      var self = this;
      list.forEach(function (p, i) { p.id = p.id || uid(); if (p.order === undefined) p.order = i + 1; });
      await Storage.atomic(['prizes'], function (t) { var store = t.objectStore('prizes'); store.clear(); list.forEach(function (p) { store.put(p); }); });
      this.prizes = list.sort(function (a, b) { return a.order - b.order; });
      this.notify();
      return self.prizes.length;
    },
    async appendPrizes(list) {
      this.assertMutable();
      var baseOrder = this.prizes.length ? Math.max.apply(null, this.prizes.map(function (p) { return p.order; })) : 0;
      list.forEach(function (p, i) { p.id = p.id || uid(); p.order = baseOrder + i + 1; });
      await Storage.putMany('prizes', list);
      this.prizes = this.prizes.concat(list).sort(function (a, b) { return a.order - b.order; });
      this.notify();
      return list.length;
    },
    async deletePrize(id) {
      this.assertMutable();
      await Storage.delete('prizes', id);
      this.prizes = this.prizes.filter(function (p) { return p.id !== id; });
      if (this.currentPrizeId === id) this.currentPrizeId = null;
      this.notify();
    },
    async reorderPrizes(orderedIds) {
      this.assertMutable();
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
      if (drawing || this.pendingDraw || Workflow.busy) return;
      this.currentPrizeId = prizeId;
      this.notify();
    },

    // ---- winners / draw ----
    async recordWinner(employee, prize, drawId) {
      var winner = await Storage.commitWinner({
        id: drawId || uid(), prizeId: prize.id, prizeNameVN: prize.nameVN,
        prizeNameJP: prize.nameJP || '', prizeDescription: prize.description || '',
        employeeId: employee.id, employeeName: employee.name, department: employee.department,
        drawTime: new Date().toISOString(), status: 'won'
      });
      Object.assign(employee, {isWinner:true, winnerPrizeId:prize.id, winnerStatus:'won'});
      var currentEmployee = this.employees.find(function (e) { return e.id === employee.id; });
      if (currentEmployee) Object.assign(currentEmployee, {isWinner:true, winnerPrizeId:prize.id, winnerStatus:'won'});
      if (!this.winners.some(function (w) { return w.id === winner.id; })) this.winners.push(winner);
      this.pendingDraw = null;
      this.lastSavedAt = new Date();
      // Caller renders after the landing/reveal so the wheel does not rebuild under the pointer.
      return winner;
    },

    // Re-read what decides eligibility, so a stale view can never start a draw.
    async refreshDrawData() {
      var rows = await Promise.all([Storage.getAll('employees'), Storage.getAll('prizes'), Storage.getAll('winners')]);
      this.employees = rows[0];
      this.prizes = rows[1].sort(function (a, b) { return a.order - b.order; });
      this.winners = rows[2];
    },
    // Only for a draw that can never be saved (see Storage.commitWinner conflicts).
    async discardPendingDraw() {
      await Storage.delete('settings', 'pendingDraw');
      this.pendingDraw = null;
      await this.refreshDrawData();
      this.notify();
    },

    // ---- yield: winner gives up their prize to someone else ----
    // The yielding employee stays isWinner=true (never eligible again, for
    // ANY prize) but flips to winnerStatus 'yielded' so the UI can tell the
    // two states apart. The winner record itself is never deleted — its
    // status flips to 'yielded' instead — so admin results / Excel export
    // keep a full audit trail of who originally won and gave it up.
    async yieldPrize(winnerId) {
      this.assertMutable();
      var winner = this.winners.find(function (w) { return w.id === winnerId; });
      if (!winner || winner.status === 'yielded') return null;
      var updated = Object.assign({}, winner, {status:'yielded', yieldedAt:new Date().toISOString()});
      var employee = this.employees.find(function (e) { return e.id === winner.employeeId; });
      await Storage.atomic(['winners','employees'], function (t) {
        t.objectStore('winners').put(updated);
        if (employee) t.objectStore('employees').put(Object.assign({}, employee, {winnerStatus:'yielded'}));
      });
      Object.assign(winner, updated);
      if (employee) employee.winnerStatus = 'yielded';
      this.notify();
      return winner;
    },

    // ---- settings / media ----
    async saveSettings(patch) {
      this.assertMutable();
      var settings = Object.assign({}, this.settings, patch);
      await Storage.put('settings', { key: 'event', value: settings });
      this.settings = settings;
      this.notify();
    },
    async saveLogo(blob) {
      this.assertMutable();
      await Storage.put('media', { key: 'logo', blob: blob });
      if (this.logoUrl) URL.revokeObjectURL(this.logoUrl);
      this.logoUrl = URL.createObjectURL(blob);
      this.notify();
    },
    async saveAudio(kind, blob) {
      this.assertMutable();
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
      this.assertMutable();
      await Storage.put('media', { key: 'liveBackground', blob: blob });
      if (this.backgroundUrl) URL.revokeObjectURL(this.backgroundUrl);
      this.backgroundUrl = URL.createObjectURL(blob);
      this.notify();
    },
    async clearBackgroundImage() {
      this.assertMutable();
      await Storage.delete('media', 'liveBackground');
      if (this.backgroundUrl) URL.revokeObjectURL(this.backgroundUrl);
      this.backgroundUrl = null;
      this.notify();
    },
    async saveBackgroundSettings(patch) {
      this.assertMutable();
      var settings = Object.assign({}, this.backgroundSettings, patch);
      await Storage.put('settings', { key: 'liveBackground', value: settings });
      this.backgroundSettings = settings;
      this.notify();
    },

    async resetAllResults() {
      this.assertMutable();
      var employees = this.employees.map(function (e) { return Object.assign({},e,{isWinner:false,winnerPrizeId:null,winnerStatus:null}); });
      await Storage.atomic(['employees','winners'],function (t) {
        employees.forEach(function (e) { t.objectStore('employees').put(e); });
        t.objectStore('winners').clear();
      });
      this.employees = employees;
      this.winners = [];
      this.currentPrizeId = null;
      this.notify();
    },

    async resetEverything() {
      this.assertMutable();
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
      await AudioSystem.setCountdownSound(null);
      await AudioSystem.setVictorySound(null);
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
      if (!drawing && !document.querySelector('#drawStage .stage-reveal')) wheelLanded = false;
      renderLiveDraw();
      // QA round 2 finding: switching Admin -> Live mid-spin used to
      // unconditionally restart ambient particles, fighting the
      // stopAmbient() call runDraw() already made for the duration of the
      // spin/reveal/celebration. runDraw() is the sole owner of turning
      // ambient back on once the draw actually finishes; entering Live
      // while a draw is still running must not second-guess that.
      if (!drawing) Effects.startAmbient();
      AudioSystem.playBackgroundMusic();
      var audioOverlay = document.getElementById('unlockAudioOverlay');
      if (!audioOverlay.classList.contains('hidden')) document.getElementById('enableAudioBtn').focus();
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
  var drawPhase = 'ready';
  var revealedWinnerId = null;
  // True from landing until the next draw: the wheel keeps pointing at the winner
  // instead of being rebuilt (and reset to 0 degrees) as soon as the result is saved.
  var wheelLanded = false;

  // Wheel display order — a pure presentation-layer shuffle of employee
  // IDs. It never touches AppState.employees, never changes who is
  // eligible, and never changes the odds: a winner is still picked as a
  // uniformly random INDEX into whatever array the wheel is showing, so
  // permuting that array's order cannot bias who gets picked.
  var wheelDisplayOrder = [];

  function getOrderedEligible(employeeList) {
    var eligible = Lottery.getEligibleEmployees(employeeList || AppState.employees);
    var byId = Object.create(null);
    eligible.forEach(function (e) { byId[e.id] = e; });
    var ordered = [];
    var seen = Object.create(null);
    wheelDisplayOrder.forEach(function (id) {
      if (byId[id] && !seen[id]) { ordered.push(byId[id]); seen[id] = true; }
    });
    eligible.forEach(function (e) { if (!seen[e.id]) { ordered.push(e); seen[e.id] = true; } });
    return ordered;
  }

  function shuffleWheelOrder() {
    if (drawing || AppState.pendingDraw || Workflow.busy) { showToast('Hãy hoàn tất lượt quay trước khi trộn.'); return; }
    var eligible = Lottery.getEligibleEmployees(AppState.employees);
    var ids = eligible.map(function (e) { return e.id; });
    // Fisher-Yates
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Lottery.secureRandomInt(i + 1);
      var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    }
    wheelDisplayOrder = ids;
    wheelLanded = false;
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
    if (wheelLanded) return;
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
        (e.isWinner ? '<span class="emp-badge' + (yielded ? ' badge-yielded' : '') + '">' + (yielded ? '↺ ĐÃ NHƯỜNG' : '✓ ĐÃ TRÚNG') + '</span>' : '') +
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
      list.innerHTML = '<div class="empty-hint">Chưa có danh sách nhân viên.<br>Vào trang Quản trị để nhập file Excel.</div>';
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
    if (prevBtn) prevBtn.disabled = drawing || !!AppState.pendingDraw || prizeIndex <= 0;
    if (nextBtn) nextBtn.disabled = drawing || !!AppState.pendingDraw || prizeIndex >= AppState.prizes.length - 1;

    if (!prize) {
      nameEl.textContent = 'CHỌN GIẢI ĐỂ BẮT ĐẦU';
      descEl.textContent = '';
      nameJpEl.textContent = '';
      roundEl.textContent = '';
      setDrawButtonsDisabled(true);
      updateDrawLabels();
      return;
    }
    var drawnCount = AppState.getPrizeDrawnCount(prize.id);
    var remaining = prize.quantity - drawnCount;
    nameEl.textContent = prize.nameVN; nameEl.title = prize.nameVN;
    descEl.textContent = prize.description || ''; descEl.title = prize.description || '';
    nameEl.classList.toggle('is-long', prize.nameVN.length > 28);
    descEl.classList.toggle('is-long', (prize.description || '').length > 50);
    nameJpEl.textContent = prize.nameJP || '';
    roundEl.textContent = remaining > 0
      ? ('LƯỢT QUAY ' + (drawnCount + 1) + ' / ' + prize.quantity)
      : 'ĐÃ QUAY ĐỦ';
    setDrawButtonsDisabled(drawing || (!AppState.pendingDraw && (remaining <= 0 || !Lottery.getEligibleEmployees(AppState.employees).length)));
    updateDrawLabels();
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
    if (drawing || AppState.pendingDraw) return;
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
    if (drawing || AppState.pendingDraw) return;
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
  function updateDrawLabels() {
    var prize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    var label = drawing ? (drawPhase === 'saving' ? 'ĐANG LƯU…' : 'ĐANG QUAY…')
      : AppState.pendingDraw ? 'KHÔI PHỤC LƯỢT QUAY' : prize && AppState.getPrizeRemaining(prize) <= 0 ? 'HOÀN TẤT GIẢI'
      : AppState.winners.length ? 'QUAY TIẾP' : 'QUAY NGAY';
    var hub = document.querySelector('#drawButton .draw-button-vn');
    document.getElementById('drawButton').classList.remove('is-readout', 'is-long-id');
    var main = document.querySelector('#drawButtonMain strong');
    if (hub) hub.textContent = label;
    if (main) main.textContent = label;
    var hint = document.getElementById('drawButtonHint');
    if (hint) hint.textContent = AppState.pendingDraw ? 'Giữ nguyên người đã chọn' : 'Bấm SPACE / ENTER';
    var status = document.getElementById('liveDrawStatus');
    if (status) status.textContent = drawing ? (drawPhase === 'saving' ? 'Đang lưu kết quả an toàn…' : 'Đang quay — vui lòng đợi kết quả.')
      : AppState.pendingDraw ? 'Có lượt quay chưa hoàn tất. Khôi phục để lưu đúng người đã chọn.'
      : prize ? 'Đã trao ' + AppState.getPrizeDrawnCount(prize.id) + '/' + prize.quantity + ' suất · Còn ' + Lottery.getEligibleEmployees(AppState.employees).length + ' người đủ điều kiện' : 'Chọn giải để bắt đầu.';
  }

  // Publishes the space the wheel really has. CSS caps --wheel-size with it, so
  // no screen size, browser bar or zoom setting can push the wheel over the
  // status line or the draw button. 1.07 leaves room for the pointer's tip.
  function fitWheelToStage() {
    var stage = document.querySelector('.wheel-stage');
    if (!stage || !window.ResizeObserver) return;
    new ResizeObserver(function () {
      if (!stage.clientHeight) return; // Live Draw hidden
      var fit = Math.floor(Math.min(stage.clientWidth * 0.98, stage.clientHeight / 1.07));
      stage.style.setProperty('--wheel-fit', Math.max(160, fit) + 'px');
    }).observe(stage);
  }

  // Hub readout during the spin: stays legible even when 300 labels on the rim are not.
  function showPointerReadout() {
    var employee = LuckyWheel.getEmployeeAtPointer(), button = document.getElementById('drawButton');
    if (!employee) return;
    var hub = button.querySelector('.draw-button-vn');
    if (hub.textContent !== employee.id) hub.textContent = employee.id;
    button.classList.add('is-readout');
    button.classList.toggle('is-long-id', employee.id.length > 7);
  }

  function closeReveal() {
    var stage = document.getElementById('drawStage');
    var card = stage.querySelector('.stage-reveal');
    if (card) Workflow.closeModal(card);
    stage.innerHTML = '';
    // Focus is intentionally not moved to the draw button: closing and drawing stay two separate actions.
  }

  var REVEAL_KEY_LOCK_MS = 2500; // stray SPACE/ENTER/ESC cannot dismiss a name the audience has not read yet
  function presentWinner(winner, prize, employee) {
    var nameFit = winner.employeeName.length > 42 ? ' is-very-long' : winner.employeeName.length > 22 ? ' is-long' : '';
    var stage = document.getElementById('drawStage');
    stage.innerHTML = '<div class="stage-reveal-backdrop" aria-hidden="true"></div><div class="stage-reveal" role="dialog" aria-modal="true" aria-label="Kết quả đã lưu" data-focus-self="true" data-lock-until="' + (Date.now() + REVEAL_KEY_LOCK_MS) + '" tabindex="-1">' +
      '<button type="button" id="revealCloseBtn" class="reveal-close-btn" aria-label="Đóng thông báo">×</button>' +
      '<div class="reveal-congrats">CHÚC MỪNG</div><div class="reveal-name' + nameFit + '">' + escapeHtml(winner.employeeName) + '</div>' +
      '<div class="reveal-meta">' + escapeHtml(winner.employeeId) + ' · ' + escapeHtml(winner.department) + '</div>' +
      '<div class="reveal-prize-divider"></div><div class="reveal-prize-line">' + escapeHtml(winner.prizeNameVN) + '</div><div class="reveal-prize-detail">' + escapeHtml(winner.prizeDescription || '') + '</div>' +
      '<p class="reveal-status">✓ Đã lưu kết quả · Đã trao ' + AppState.getPrizeDrawnCount(prize.id) + '/' + prize.quantity + ' suất</p>' +
      '<div class="reveal-actions"><button type="button" id="continueDrawBtn" class="btn btn-gold">' + (AppState.getPrizeRemaining(prize) <= 0 ? 'Chuyển giải tiếp theo' : 'Quay tiếp') + '</button>' +
      '<button type="button" id="yieldPrizeBtn" class="yield-prize-btn">Nhường giải cho người khác</button></div></div>';
    Workflow.openModal(stage.querySelector('.stage-reveal'));
    document.getElementById('revealCloseBtn').onclick = closeReveal;
    document.getElementById('continueDrawBtn').onclick = function () {
      closeReveal();
      if (AppState.getPrizeRemaining(prize) <= 0) {
        var index = AppState.prizes.findIndex(function (p) { return p.id === prize.id; });
        var next = AppState.prizes.slice(index + 1).concat(AppState.prizes.slice(0,index)).find(function (p) { return AppState.getPrizeRemaining(p) > 0; });
        if (next) applyCurrentPrizeSelection(next.id); else showToast('Đã hoàn tất tất cả giải thưởng.');
      } else runDraw();
    };
    document.getElementById('yieldPrizeBtn').onclick = function (event) { handleYieldPrize(winner, prize, employee, event.currentTarget); };
  }

  var LANDING_HOLD_MS = 1300; // lets the audience see where the wheel stopped; the winner is already persisted
  async function runDraw() {
    if (drawing || Workflow.busy) return;
    var prize = AppState.pendingDraw ? AppState.pendingDraw.prize : AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    if (!prize) { showToast('Vui lòng chọn một giải trước khi quay.'); return; }
    if (!AppState.pendingDraw) {
      var check = Lottery.canDrawPrize(prize, AppState.getPrizeRemaining(prize), Lottery.getEligibleEmployees(AppState.employees).length);
      if (!check.ok) { showToast(check.reason); return; }
    }
    drawing = true; drawPhase = 'spinning';
    var stage = document.getElementById('drawStage'), timers = [], cancelShow = null, savedRecord = null;
    stage.innerHTML = ''; document.body.classList.add('is-drawing');
    document.getElementById('shuffleBtn').disabled = true; document.getElementById('prizeDropdownBtn').disabled = true;
    closePrizeDropdown(false); renderPrizeArea(); Effects.stopAmbient(); updateDrawLabels();
    try {
      var pending = AppState.pendingDraw;
      if (!pending) {
        await AppState.refreshDrawData();
        prize = AppState.prizes.find(function (p) { return p.id === prize.id; });
        if (!prize) throw new Error('Giải này không còn trong danh sách.');
        var eligible = getOrderedEligible();
        var recheck = Lottery.canDrawPrize(prize, AppState.getPrizeRemaining(prize), eligible.length);
        if (!recheck.ok) throw new Error(recheck.reason);
        wheelLanded = false;
        LuckyWheel.setEmployees(eligible);
        var employee = eligible[Lottery.secureRandomInt(eligible.length)];
        pending = {id:uid(), employee:Object.assign({},employee), prize:Object.assign({},prize)};
        // Persist the chosen identity BEFORE animation. Recovery never picks another person.
        AppState.pendingDraw = pending;
        await Storage.put('settings', {key:'pendingDraw',value:pending});
        AudioSystem.ensureContext();
        stage.innerHTML = '<div class="stage-ready">SẴN SÀNG?</div>'; await wait(Workflow.reducedMotion() ? 0 : 500); stage.innerHTML = '';
        var target = LuckyWheel.computeTargetRotationForIndex(eligible.indexOf(employee), Workflow.reducedMotion() ? 0 : 7 + Math.floor(Math.random()*3));
        wheelLanded = true;
        if (Workflow.reducedMotion()) LuckyWheel.applyRotation(target);
        else {
          document.body.classList.add('is-fast-spin');
          [3,2,1].forEach(function (n, i) { timers.push(setTimeout(function () { stage.innerHTML = '<div class="stage-countdown">'+n+'</div>'; AudioSystem.playCountdownTick(); },8500-1350+i*450)); });
          timers.push(setTimeout(function () { document.body.classList.remove('is-fast-spin'); },6900));
          var lastTick = 0, lastPing = 0, gap = 200;
          await LuckyWheel.animateTo(target,8500,LuckyWheel.Easing.wheelSpin,function (deg,crossed,speed) {
            var now = performance.now();
            try {
              showPointerReadout();
              if (now-lastTick > 45) { AudioSystem.playWheelTick(); setBulbChaseRate(.7+Math.min(1,Math.abs(speed)/900)*2.3); lastTick=now; }
              if (now-lastPing > gap) { gap=pingPointer(document.querySelector('#wheelPointer .wheel-pointer-shape'),1-Math.min(1,Math.abs(speed)/900)*.65); lastPing=now; }
            } catch (effectError) { /* Decorative feedback never blocks the selected result. */ }
          });
          try { LuckyWheel.settleBounce(); flashPointer(document.querySelector('#wheelPointer .wheel-pointer-shape')); lockGlowWheel(document.getElementById('wheelContainer')); } catch (e) { /* optional */ }
          stage.innerHTML = '';
          showPointerReadout();
          await wait(LANDING_HOLD_MS);
        }
      }
      drawPhase = 'saving'; updateDrawLabels(); stage.innerHTML = '<div class="stage-ready">ĐANG LƯU…</div>';
      // Safe to repeat: winner ID is stable and commitWinner is idempotent.
      var record = await AppState.recordWinner(pending.employee,pending.prize,pending.id);
      savedRecord = record;
      revealedWinnerId = record.id;
      drawing = false; document.body.classList.remove('is-drawing','is-fast-spin');
      AppState.notify(); renderLiveDraw(); presentWinner(record,pending.prize,pending.employee);
      try {
        AudioSystem.playVictoryFanfare();
        if (!Workflow.reducedMotion()) { Effects.confettiBurst(160); cancelShow=Effects.fireworksShow(2200); }
      } catch (effectError) { /* A saved result is independent from decorative effects. */ }
    } catch (error) {
      if (savedRecord) {
        stage.innerHTML = '';
        showToast('Kết quả đã được lưu. Xem trong danh sách kết quả.');
        return;
      }
      if (!AppState.pendingDraw) { // nobody was chosen, so there is nothing to retry
        stage.innerHTML = '';
        showToast(error.message || 'Chưa thể quay. Vui lòng thử lại.');
        return;
      }
      var stuck = !!error.unrecoverable;
      stage.innerHTML = '<div class="stage-reveal" role="dialog" aria-modal="true" aria-label="Chưa thể lưu lượt quay" data-focus-self="true" tabindex="-1"><h2>Chưa thể hoàn tất</h2><p>' + escapeHtml(error.message || 'Lỗi lưu dữ liệu.') + '</p><p>' + (stuck ? 'Lượt này chưa được lưu và không thể lưu lại. Hủy lượt này để tiếp tục, các kết quả đã lưu vẫn giữ nguyên.' : 'Không quay người mới. Hãy thử lưu lại cùng lượt đã chọn.') + '</p><div class="reveal-actions">' + (stuck ? '<button type="button" id="discardDrawBtn" class="btn btn-gold">Hủy lượt chưa lưu</button>' : '<button type="button" id="retryDrawBtn" class="btn btn-gold">Thử lại</button>') + '</div></div>';
      Workflow.openModal(stage.querySelector('.stage-reveal'));
      if (stuck) document.getElementById('discardDrawBtn').onclick = async function () {
        this.disabled = true;
        try { await AppState.discardPendingDraw(); wheelLanded = false; closeReveal(); renderLiveDraw(); document.getElementById('shuffleBtn').disabled = document.getElementById('prizeDropdownBtn').disabled = false; showToast('Đã hủy lượt chưa lưu. Có thể quay tiếp.'); }
        catch (discardError) { this.disabled = false; showToast('Chưa thể hủy: ' + discardError.message); }
      };
      else document.getElementById('retryDrawBtn').onclick = runDraw;
      showToast('Lượt quay chưa hoàn tất. Vui lòng thử lại.');
    } finally {
      timers.forEach(clearTimeout);
      setBulbChaseRate(1);
      if (cancelShow) setTimeout(cancelShow,2300);
      drawing=false; drawPhase='ready'; document.body.classList.remove('is-drawing','is-fast-spin');
      document.getElementById('shuffleBtn').disabled=!!AppState.pendingDraw;
      document.getElementById('prizeDropdownBtn').disabled=!!AppState.pendingDraw;
      renderPrizeArea(); updateDrawLabels();
      AppState.notify();
      if (document.body.classList.contains('mode-live')) Effects.startAmbient();
    }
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
    if (drawing || btnEl.disabled || winnerRecord.status === 'yielded') return;
    var choice = await Workflow.choose({title:'Xác nhận nhường giải',message:employee.name + ' sẽ bị loại khỏi tất cả lượt quay tiếp theo. Lịch sử vẫn được giữ. Suất giải được mở lại.',choices:[{label:'Hủy',value:null},{label:'Xác nhận nhường',value:'yield',primary:true}]});
    if (choice !== 'yield' || drawing || winnerRecord.status === 'yielded') return;
    btnEl.disabled=true;
    try {
      await AppState.yieldPrize(winnerRecord.id);
      btnEl.textContent='Đã nhường giải';
      var next=document.getElementById('continueDrawBtn');
      if (next) { next.textContent='Quay lại cho giải này'; next.onclick=function () { closeReveal(); applyCurrentPrizeSelection(prize.id); runDraw(); }; }
      showToast('Đã nhường giải. Người nhường vẫn được loại khỏi các lượt tiếp theo.');
    } catch (err) { btnEl.disabled=false; showToast('Chưa thể nhường giải: '+err.message); }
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
    Workflow.openModal(modal);
    renderEmployeePanel();
    var search = document.getElementById('liveEmployeeSearch');
    if (search) search.focus();
  }
  function closeEmployeeModal() {
    var modal = document.getElementById('employeeListModal');
    if (modal) Workflow.closeModal(modal);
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
    Workflow.openModal(modal);
    renderWinnersPanel();
  }
  function closeResultsModal() {
    var modal = document.getElementById('resultsListModal');
    if (modal) Workflow.closeModal(modal);
  }
  global.openResultsModal = openResultsModal;
  global.closeResultsModal = closeResultsModal;

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.repeat) return;
    var interactive = document.activeElement && document.activeElement.closest('button,a,input,textarea,select,summary,[contenteditable=true],[role=menu],[role=listbox]');
    if (interactive) return;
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
    fitWheelToStage();

    function unlockAudio(silent) {
      if (silent) { AudioSystem.setMuted(true); document.getElementById('muteToggle').classList.add('is-muted'); }
      else { AudioSystem.ensureContext(); AudioSystem.playBackgroundMusic(); }
      document.getElementById('unlockAudioOverlay').classList.add('hidden');
      document.activeElement.blur(); // SPACE, M and F all work when no control holds focus
    }
    document.getElementById('enableAudioBtn').onclick=function () { unlockAudio(false); };
    document.getElementById('skipAudioBtn').onclick=function () { unlockAudio(true); };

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
