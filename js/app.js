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

  var DEFAULT_SETTINGS = { titleVN: 'TẾT SUM VẦY 2027', titleJP: 'お楽しみ抽選会', subtitleVN: 'LUCKY DRAW' };

  var AppState = {
    employees: [],
    prizes: [],
    winners: [],
    settings: Object.assign({}, DEFAULT_SETTINGS),
    audioMeta: { background: false },
    currentPrizeId: null,
    backgroundUrl: null,
    backgroundSettings: Object.assign({}, BackgroundView.DEFAULTS),
    listeners: [],
    pendingDraw: null,
    pendingStored: false, // the open draw is safely in the database
    lastSavedAt: null,

    onChange: function (fn) { this.listeners.push(fn); },
    notify: function () { this.listeners.forEach(function (fn) { fn(); }); },

    async init() {
      var [employees, prizes, winners, settingsRow, bgRow, liveBgRow, liveBgSettingsRow] = await Promise.all([
        Storage.getAll('employees'),
        Storage.getAll('prizes'),
        Storage.getAll('winners'),
        Storage.get('settings', 'event'),
        Storage.get('media', 'audioBackground'),
        Storage.get('media', 'liveBackground'),
        Storage.get('settings', 'liveBackground')
      ]);
      this.winners = winners || [];
      this.employees = this.reconcileEmployees(employees || []);
      this.prizes = (prizes || []).sort(function (a, b) { return a.order - b.order; });
      // Runs again when a tab takes over from another one, so nothing of the old copy may stay behind.
      this.settings = Object.assign({}, DEFAULT_SETTINGS);
      // Data and backups from older versions may still carry fields this version no longer has.
      if (settingsRow) Object.keys(DEFAULT_SETTINGS).forEach(function (key) { if (typeof settingsRow.value[key] === 'string') this.settings[key] = settingsRow.value[key]; }, this);

      this.audioMeta.background = !!(bgRow && bgRow.blob);
      AudioSystem.setBackgroundMusic(this.audioMeta.background ? bgRow.blob : null);
      if (this.backgroundUrl) URL.revokeObjectURL(this.backgroundUrl);
      this.backgroundUrl = liveBgRow && liveBgRow.blob ? URL.createObjectURL(liveBgRow.blob) : null;
      this.backgroundSettings = Object.assign({}, BackgroundView.DEFAULTS, liveBgSettingsRow && liveBgSettingsRow.value);

      var pendingRow = await Storage.get('settings', 'pendingDraw');
      this.pendingDraw = pendingRow ? pendingRow.value : null;
      this.pendingStored = !!pendingRow;
      if (this.pendingDraw) this.currentPrizeId = this.pendingDraw.prize.id;
      else if (!this.prizes.some(function (p) { return p.id === this.currentPrizeId; }, this)) this.currentPrizeId = null;
      this.lastSavedAt = new Date();
      this.notify();
    },

    // Whoever has a result stays out of the draw, also when the list now writes the code another way.
    reconcileEmployees(list) {
      var resultOf = Lottery.resultFinder(this.winners);
      return list.map(function (e) {
        var winner = resultOf(e);
        return winner ? Object.assign({}, e, {isWinner:true, winnerPrizeId:winner.prizeId, winnerStatus:winner.status}) : e;
      });
    },
    // The people of an imported list who are not in the current one yet.
    newEmployees(list) {
      var ids = new Set(), people = new Set();
      this.employees.forEach(function (e) { ids.add(e.id); people.add(Lottery.personKey(e.id, e.name)); });
      return list.filter(function (e) { return !ids.has(e.id) && !people.has(Lottery.personKey(e.id, e.name)); });
    },
    assertMutable() {
      var reason = this.lockedReason();
      if (reason) throw new Error(reason);
    },
    // Why nothing may be changed right now, in words for the admin; empty when changes are fine.
    lockedReason() {
      return Workflow.inactive ? 'Chương trình đang mở ở tab khác.'
        : drawing ? 'Đang quay. Hãy đợi quay xong rồi làm lại.'
        : this.pendingDraw ? 'Có lượt quay chưa lưu xong. Bấm Bắt đầu trình chiếu rồi chọn Khôi phục, sau đó làm lại.'
        : Workflow.busy ? 'Đang xử lý dữ liệu. Hãy đợi một chút rồi làm lại.' : '';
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
      var added = this.reconcileEmployees(this.newEmployees(list));
      await Storage.putMany('employees', added);
      this.employees = this.employees.concat(added);
      this.notify();
      return added.length;
    },
    // One person at a time. Whoever has a result stays exactly as drawn, so neither the code nor the name can be changed afterwards.
    async addEmployee(person) {
      this.assertMutable();
      var row = this.reconcileEmployees([Object.assign({ isWinner: false, winnerPrizeId: null }, person)])[0];
      if (this.employees.some(function (e) { return e.id === row.id; })) throw new Error('mã ' + row.id + ' đã có trong danh sách.');
      await Storage.put('employees', row);
      this.employees = this.employees.concat(row);
      this.notify();
      return row;
    },
    async updateEmployee(id, person) {
      this.assertMutable();
      var old = this.openEmployee(id), row = this.reconcileEmployees([Object.assign({}, old, person)])[0];
      if (row.id !== id && this.employees.some(function (e) { return e.id === row.id; })) throw new Error('mã ' + row.id + ' đã có trong danh sách.');
      await Storage.atomic(['employees'], function (t) { var store = t.objectStore('employees'); if (row.id !== id) store.delete(id); store.put(row); });
      this.employees = this.employees.map(function (e) { return e === old ? row : e; });
      this.notify();
      return row;
    },
    async removeEmployee(id) {
      this.assertMutable();
      var old = this.openEmployee(id);
      await Storage.delete('employees', id);
      this.employees = this.employees.filter(function (e) { return e !== old; });
      this.notify();
    },
    openEmployee(id) {
      var person = this.employees.find(function (e) { return e.id === id; });
      if (!person) throw new Error('người này không còn trong danh sách.');
      if (person.isWinner) throw new Error('người này đã có kết quả quay.');
      return person;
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
      var prizes = this.prizes.map(function (p) { return Object.assign({}, p, { order: orderedIds.indexOf(p.id) + 1 }); });
      prizes.sort(function (a, b) { return a.order - b.order; });
      await Storage.putMany('prizes', prizes); // what is shown changes only once it is saved
      this.prizes = prizes;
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
    // Everybody of one turn: pending.employee, then pending.others when the prize draws several people at once.
    async recordWinners(pending) {
      var prize = pending.prize, now = Date.now(), known = this.winners;
      var rows = [pending].concat(pending.others || []).map(function (one, i) {
        return {
          id: one.id, prizeId: prize.id, prizeNameVN: prize.nameVN,
          prizeNameJP: prize.nameJP || '', prizeDescription: prize.description || '',
          employeeId: one.employee.id, employeeName: one.employee.name, department: one.employee.department,
          drawTime: new Date(now + i).toISOString(), status: 'won' // a moment apart, so every list keeps the order of the wheel
        };
      });
      var winners = [].concat(await Storage.commitWinner(rows.length > 1 ? rows : rows[0]));
      winners.forEach(function (winner) { if (!known.some(function (w) { return w.id === winner.id; })) known.push(winner); });
      this.employees = this.reconcileEmployees(this.employees);
      this.pendingDraw = null;
      this.lastSavedAt = new Date();
      // Caller renders after the landing/reveal so the wheel does not rebuild under the pointer.
      return winners;
    },

    // Re-read what decides eligibility, so a stale view can never start a draw.
    async refreshDrawData() {
      var rows = await Promise.all([Storage.getAll('employees'), Storage.getAll('prizes'), Storage.getAll('winners')]);
      this.winners = rows[2];
      this.employees = this.reconcileEmployees(rows[0]);
      this.prizes = rows[1].sort(function (a, b) { return a.order - b.order; });
    },
    // Only for a draw that can never be saved (see Storage.commitWinner conflicts).
    async discardPendingDraw() {
      await Storage.clearPendingDraw(this.pendingDraw.id);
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
      var isThisPerson = Lottery.resultFinder([winner]), people = this.employees.filter(isThisPerson);
      await Storage.atomic(['winners','employees'], function (t) {
        t.objectStore('winners').put(updated);
        people.forEach(function (e) { t.objectStore('employees').put(Object.assign({}, e, {winnerStatus:'yielded'})); });
      });
      Object.assign(winner, updated);
      people.forEach(function (e) { e.winnerStatus = 'yielded'; });
      this.notify();
      return winner;
    },

    // A prize that was deleted or replaced since has no slot left to draw again.
    canRedraw(winner) { return this.prizes.some(function (p) { return p.id === winner.prizeId; }); },

    // ---- settings / media ----
    async saveSettings(patch) {
      this.assertMutable();
      var settings = Object.assign({}, this.settings, patch);
      await Storage.put('settings', { key: 'event', value: settings });
      this.settings = settings;
      this.notify();
    },
    async saveBackgroundMusic(blob) {
      this.assertMutable();
      await Storage.put('media', { key: 'audioBackground', blob: blob });
      this.audioMeta.background = true;
      AudioSystem.setBackgroundMusic(blob);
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
      this.settings = Object.assign({}, DEFAULT_SETTINGS);
      this.audioMeta = { background: false };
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
  // 'live' runs the event. 'preview' shows the same stage to look at only: no draw, no saving, no sound.
  var preview = null;
  // "Quay thử": the real draw sequence on a copy of the data (Storage.startRehearsal). Nothing of it reaches the real results.
  var rehearsal = null;
  async function startRehearsal() {
    var reason = AppState.lockedReason(), missing = missingSetup();
    if (reason || missing) { showToast(reason || missing.text + '.'); return; }
    var chosen = AppState.currentPrizeId;
    Workflow.busy = true;
    try {
      await AppState.refreshDrawData();
      await Storage.startRehearsal({
        employees: AppState.employees.map(function (e) { return Object.assign({}, e, { isWinner: false, winnerPrizeId: null, winnerStatus: null }); }),
        prizes: AppState.prizes, winners: [], settings: [], media: []
      });
      await AppState.refreshDrawData();
    } catch (error) {
      Storage.endRehearsal(); await AppState.refreshDrawData();
      showToast('Chưa mở được chế độ quay thử: ' + error.message); return;
    } finally { Workflow.busy = false; }
    rehearsal = { prizeId: chosen }; AppState.currentPrizeId = null;
    if (document.querySelector('#drawStage .stage-reveal')) closeReveal();
    setView('live');
  }
  global.startRehearsal = startRehearsal;
  async function endRehearsal() {
    if (drawing || Workflow.busy) return;
    Workflow.busy = true; // nobody may draw while the real data comes back
    if (document.querySelector('#drawStage .stage-reveal')) closeReveal();
    Storage.endRehearsal();
    try { await AppState.refreshDrawData(); }
    catch (error) { Workflow.busy = false; location.reload(); return; }
    AppState.pendingDraw = null; AppState.pendingStored = false; AppState.currentPrizeId = rehearsal.prizeId;
    rehearsal = null; wheelLanded = false; Workflow.busy = false;
    setView('admin'); AppState.notify();
    showToast('Đã kết thúc quay thử. Kết quả thật không thay đổi.');
  }

  function setView(mode) {
    if (rehearsal && mode !== 'live') { endRehearsal(); return; }
    closeFinale(); CodeCheck.close();
    var wasLive = document.body.classList.contains('mode-live');
    if (mode === 'preview') {
      if (drawing || AppState.pendingDraw) { showToast('Có lượt quay chưa xong. Hãy vào trình chiếu để hoàn tất trước.'); return; }
      if (document.querySelector('#drawStage .stage-reveal')) closeReveal(); // that winner is saved already
      preview = { prizeId: AppState.currentPrizeId };
      if (!preview.prizeId) AppState.currentPrizeId = (AppState.prizes.find(function (p) { return AppState.getPrizeRemaining(p) > 0; }) || AppState.prizes[0] || {}).id || null;
      mode = 'live';
    } else if (preview) {
      if (AppState.currentPrizeId !== preview.prizeId) AppState.currentPrizeId = preview.prizeId; // browsing prizes here must not move the real order
      preview = null; AppState.notify();
    }
    document.body.classList.toggle('is-preview', !!preview);
    document.body.classList.toggle('is-rehearsal', !!rehearsal);
    Workflow.keepAwake(mode === 'live');
    document.body.classList.toggle('mode-live', mode === 'live');
    document.body.classList.toggle('mode-admin', mode === 'admin');
    if (preview) {
      wheelLanded = false; renderLiveDraw(); StageScene.open();
      showToast('Đang xem thử: không quay và không lưu gì.');
    } else if (mode === 'live') {
      if (!drawing && !document.querySelector('#drawStage .stage-reveal')) wheelLanded = false;
      renderLiveDraw();
      StageScene.open();
      AudioSystem.playBackgroundMusic();
      var audioOverlay = document.getElementById('unlockAudioOverlay');
      if (!audioOverlay.classList.contains('hidden')) document.getElementById('enableAudioBtn').focus();
    } else {
      StageScene.close();
      AudioSystem.stopCues();
      AudioSystem.pauseBackgroundMusic();
      if (typeof global.refreshAdminPanel === 'function') global.refreshAdminPanel();
      if (wasLive) global.openAdminSection('readinessSection');
    }
  }
  global.setView = setView;

  // This tab was set aside while another one ran the event: load everything again and drop what still shows the old state.
  AppState.resume = async function () {
    document.querySelectorAll('[data-workflow-dialog=true]').forEach(function (el) { el.dispatchEvent(new Event('cancel-dialog')); });
    if (document.querySelector('#drawStage .stage-reveal')) closeReveal();
    var live = document.body.classList.contains('mode-live') && !preview && !rehearsal;
    if (rehearsal) { rehearsal = null; Storage.endRehearsal(); }
    if (preview) { AppState.currentPrizeId = preview.prizeId; preview = null; } // its browsing must not overwrite the prize of a waiting draw
    wheelLanded = false;
    global.resetAdminForms(); restorePreferences(); // what was typed or chosen here may be older than what the other tab saved
    await AppState.init();
    setView(live ? 'live' : 'admin');
  };

  // -----------------------------------------------------------------
  // Live Draw rendering
  // -----------------------------------------------------------------
  var drawing = false;
  var drawPhase = 'ready';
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
    document.getElementById('liveTitleVN').textContent = AppState.settings.titleVN || '';

    var parts = [AppState.settings.titleJP, AppState.settings.subtitleVN]
      .filter(function (s) { return s && s.trim(); });
    document.getElementById('liveSubtitleCombined').innerHTML = parts
      .map(function (s) { return '<span>' + escapeHtml(s) + '</span>'; })
      .join('');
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
    list.innerHTML = buildEmployeeRowsHtml(Lottery.searchEmployees(AppState.employees, searchInput && searchInput.value));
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
    list.innerHTML = !AppState.prizes.length ? '<li class="empty-hint" role="presentation">Chưa có giải thưởng</li>' : AppState.prizes.map(function (p) {
      var remaining = AppState.getPrizeRemaining(p);
      var selected = p.id === AppState.currentPrizeId;
      return '<li role="option" data-prize-id="' + escapeHtml(p.id) + '"' +
        ' class="prize-dropdown-option' + (selected ? ' is-selected' : '') + '"' +
        ' aria-selected="' + (selected ? 'true' : 'false') + '">' +
        '<span>' + escapeHtml(p.nameVN) + '</span>' +
        '<span class="prize-dropdown-option-count">' + remaining + '/' + p.quantity + '</span></li>';
    }).join('');
    var selectedPrize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    label.textContent = selectedPrize ? selectedPrize.nameVN : 'Chọn giải';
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

  // Live Draw opened on a device without data: say what is missing, offer the way there.
  function missingSetup() {
    if (AppState.pendingDraw || drawing) return null;
    var people = !AppState.employees.length, prizes = !AppState.prizes.length;
    if (people && prizes) return { title: 'Chưa có dữ liệu', text: 'Nhập nhân viên và giải thưởng trước khi quay' };
    if (people) return { title: 'Chưa có nhân viên', text: 'Nhập danh sách nhân viên trước khi quay' };
    if (prizes) return { title: 'Chưa có giải thưởng', text: 'Nhập giải thưởng trước khi quay' };
    return null;
  }
  function mainButtonClick() {
    if (preview) { setView('admin'); return; }
    if (allAwarded()) { openFinale(); return; }
    if (!missingSetup()) { runDraw(); return; }
    var section = AppState.employees.length ? 'prizeSetup' : 'employeeSetup';
    setView('admin'); global.openAdminSection(section);
  }

  // Every slot of every prize has its winner: the main button now shows the summary.
  function allAwarded() {
    return !drawing && !preview && !AppState.pendingDraw && !missingSetup() && AppState.prizes.every(function (p) { return AppState.getPrizeRemaining(p) <= 0; });
  }

  function renderPrizeArea() {
    renderPrizeDropdown();
    var prize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    var nameEl = document.getElementById('currentPrizeName');
    var descEl = document.getElementById('currentPrizeDescription');
    var nameJpEl = document.getElementById('currentPrizeNameJP');

    var ordinalEl = document.getElementById('prizeOrdinal');
    var prevBtn = document.getElementById('prizePrevBtn');
    var nextBtn = document.getElementById('prizeNextBtn');
    var prizeIndex = AppState.prizes.findIndex(function (p) { return p.id === AppState.currentPrizeId; });
    if (ordinalEl) {
      ordinalEl.textContent = prizeIndex >= 0
        ? ('Giải ' + (prizeIndex + 1) + '/' + AppState.prizes.length)
        : 'Giải —/' + AppState.prizes.length;
    }
    if (prevBtn) prevBtn.disabled = drawing || !!AppState.pendingDraw || prizeIndex <= 0;
    document.getElementById('prizeDropdownBtn').disabled = document.getElementById('shuffleBtn').disabled = drawing || !!AppState.pendingDraw;
    if (nextBtn) nextBtn.disabled = drawing || !!AppState.pendingDraw || prizeIndex >= AppState.prizes.length - 1;

    var missing = missingSetup();
    if (!prize || missing) {
      nameEl.textContent = nameEl.title = missing ? missing.title : 'Chọn giải để bắt đầu';
      descEl.textContent = descEl.title = missing ? missing.text : '';
      nameJpEl.textContent = '';
      setDrawButtonsDisabled(true);
      // Leads to the admin page, or restores a waiting draw, which needs no chosen prize.
      document.getElementById('drawButtonMain').disabled = !missing && !preview && !allAwarded() && (drawing || !AppState.pendingDraw);
      updateDrawLabels();
      StageScene.fitPrize();
      return;
    }
    var drawnCount = AppState.getPrizeDrawnCount(prize.id);
    var remaining = prize.quantity - drawnCount;
    nameEl.textContent = prize.nameVN; nameEl.title = prize.nameVN;
    descEl.textContent = prize.description || ''; descEl.title = prize.description || '';
    nameJpEl.textContent = prize.nameJP || '';
    setDrawButtonsDisabled(!preview && (drawing || (!AppState.pendingDraw && (remaining <= 0 || !Lottery.getEligibleEmployees(AppState.employees).length))));
    if (allAwarded()) document.getElementById('drawButtonMain').disabled = false;
    updateDrawLabels();
    StageScene.fitPrize();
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
      html = byPrizeOrder.map(function (w) {
        return '<div class="winner-card new-winner">' +
          '<div class="winner-prize">' + escapeHtml(w.prizeNameVN) + '</div>' +
          '<div class="winner-name">' + escapeHtml(w.employeeName) + '</div>' +
          '<div class="winner-meta">' + escapeHtml(w.employeeId) + ' · ' + escapeHtml(w.department) + '</div>' +
          '</div>';
      }).join('');
    }
    var modalPanel = document.getElementById('winnersPanelModal');
    if (modalPanel) modalPanel.innerHTML = html;
    document.getElementById('resultsCount').textContent = active.length;
  }

  // -----------------------------------------------------------------
  // Summary: every winner on one screen, prize by prize, for the photo at the end
  // -----------------------------------------------------------------
  function finaleGroups() {
    var groups = AppState.prizes.map(function (p) { return { id: p.id, name: p.nameVN, detail: p.description, people: [] }; });
    AppState.winners.slice().sort(function (a, b) { return new Date(a.drawTime) - new Date(b.drawTime); }).forEach(function (w) {
      if (w.status === 'yielded') return;
      var group = groups.find(function (g) { return g.id === w.prizeId; });
      if (!group) groups.push(group = { id: w.prizeId, name: w.prizeNameVN, detail: w.prizeDescription, people: [] }); // its prize was deleted since
      group.people.push(w);
    });
    return groups.filter(function (g) { return g.people.length; });
  }
  function openFinale() {
    if (drawing || document.getElementById('finale')) return;
    var groups = finaleGroups(), count = groups.reduce(function (n, g) { return n + g.people.length; }, 0);
    if (!count) { showToast('Chưa có ai trúng thưởng.'); return; }
    closeResultsModal();
    var root = document.createElement('div');
    root.id = 'finale'; root.className = 's27-finale'; root.dataset.workflowDialog = root.dataset.focusSelf = 'true';
    root.setAttribute('aria-labelledby', 'finaleTitle');
    root.innerHTML = '<button type="button" id="finaleCloseBtn" class="reveal-close-btn" aria-label="Đóng tổng kết">×</button>' +
      '<header><h2 id="finaleTitle">Chúc mừng ' + count + ' người trúng thưởng</h2>' + (AppState.settings.titleVN ? '<p>' + escapeHtml(AppState.settings.titleVN) + '</p>' : '') + '</header>' +
      '<div class="s27-finale-list" tabindex="0" role="region" aria-label="Danh sách người trúng thưởng"><dl>' + groups.map(function (g) {
        return '<div style="--k:' + g.people.length + '"><dt><b>' + escapeHtml(g.name) + '</b>' + (g.detail ? ': ' + escapeHtml(g.detail) : '') + '</dt><dd>' + g.people.map(function (w) {
          return '<p><b>' + escapeHtml(w.employeeName) + '</b><span>' + escapeHtml(w.employeeId) + ', ' + escapeHtml(w.department) + '</span></p>';
        }).join('') + '</dd></div>';
      }).join('') + '</dl></div>' +
      '<img class="s27-finale-goat" src="assets/stage/goat.webp" alt=""><img class="s27-finale-logo" src="assets/logo/condor-sign.svg" alt="Condor">';
    document.getElementById('liveDrawView').appendChild(root);
    root.addEventListener('cancel-dialog', closeFinale);
    document.getElementById('finaleCloseBtn').onclick = closeFinale;
    document.body.classList.add('is-finale');
    StageScene.close(); // the summary covers the set
    StageScene.fitFinale();
    Workflow.openModal(root);
    Effects.petalBurst(170);
  }
  function closeFinale() {
    var root = document.getElementById('finale');
    if (!root) return;
    Workflow.closeModal(root); root.remove();
    document.body.classList.remove('is-finale');
    Effects.clearAll();
    if (document.body.classList.contains('mode-live')) StageScene.open();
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
  function pulseHub() {
    document.getElementById('drawButton').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 620, easing: 'ease-out' });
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
  // How many people the next press draws for this prize.
  function drawSize(prize) { return Math.min(Lottery.perDraw(prize), AppState.getPrizeRemaining(prize), Lottery.getEligibleEmployees(AppState.employees).length); }
  function updateDrawLabels() {
    var prize = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; }), size = prize ? drawSize(prize) : 1;
    var label = drawing ? (drawPhase === 'saving' ? 'Đang lưu…' : 'Đang quay…')
      : AppState.pendingDraw ? 'Khôi phục' : prize && AppState.getPrizeRemaining(prize) <= 0 ? 'Đã trao đủ'
      : size > 1 ? 'Quay ' + size + ' người'
      : rehearsal ? 'Quay thử'
      : AppState.winners.length ? 'Quay tiếp' : 'Quay ngay';
    var hub = document.querySelector('#drawButton .draw-button-vn');
    document.getElementById('drawButton').classList.remove('is-readout', 'is-long-id');
    var main = document.querySelector('#drawButtonMain strong');
    if (hub) hub.textContent = label;
    if (main) main.textContent = preview ? 'Thoát xem thử' : missingSetup() ? 'Vào Quản trị' : allAwarded() ? 'Xem tổng kết' : label;
    document.getElementById('prizeLeft').innerHTML = AppState.pendingDraw && !drawing ? 'Chưa lưu xong' : !prize || missingSetup() ? ''
      : AppState.getPrizeRemaining(prize) <= 0 ? 'Hết suất'
      : Lottery.getEligibleEmployees(AppState.employees).length ? 'Còn <b>' + Number(AppState.getPrizeRemaining(prize)) + '</b> suất' : 'Hết người quay';
    var status = document.getElementById('liveDrawStatus');
    if (status) status.textContent = drawing ? (drawPhase === 'saving' ? 'Đang lưu kết quả an toàn…' : 'Đang quay — vui lòng đợi kết quả.')
      : AppState.pendingDraw ? 'Có lượt quay chưa hoàn tất. Khôi phục để lưu đúng người đã chọn.'
      : !prize ? 'Chọn giải để bắt đầu.'
      : (size > 1 ? 'Lượt này quay ' + size + ' người, đã trao ' + AppState.getPrizeDrawnCount(prize.id) + '/' + prize.quantity + ' suất' : AppState.getPrizeRemaining(prize) > 0 ? 'Lượt ' + (AppState.getPrizeDrawnCount(prize.id) + 1) + '/' + prize.quantity : 'Đã trao đủ ' + prize.quantity + ' suất') + ', còn ' + Lottery.getEligibleEmployees(AppState.employees).length + ' người';
  }

  // Hub readout during the spin: stays legible even when 300 labels on the rim are not.
  function showPointerReadout() {
    var employee = LuckyWheel.getEmployeeAtPointer(), button = document.getElementById('drawButton');
    if (!employee) return;
    var hub = button.querySelector('.draw-button-vn');
    if (hub.textContent !== employee.id) hub.textContent = employee.id;
    button.classList.add('is-readout');
    button.classList.toggle('is-long-id', employee.id.length > 7);
    button.style.setProperty('--chars', employee.id.length); // longer codes are written smaller (css/stage-2027.css)
  }

  // The second press of a double click on the winner card lands on whatever lies under it once the card is gone: drop it.
  var DOUBLE_CLICK_MS = 700, pressed = null, cardClosed = null;
  document.addEventListener('pointerdown', function (e) { pressed = { x: e.clientX, y: e.clientY }; }, true);
  document.addEventListener('click', function (e) {
    if (!cardClosed || !e.detail || performance.now() - cardClosed.at > DOUBLE_CLICK_MS) return;
    if (Math.abs(e.clientX - cardClosed.x) > 40 || Math.abs(e.clientY - cardClosed.y) > 40) return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  function closeReveal() {
    cardClosed = pressed && { at: performance.now(), x: pressed.x, y: pressed.y };
    var stage = document.getElementById('drawStage');
    var card = stage.querySelector('.stage-reveal');
    if (card) Workflow.closeModal(card);
    stage.innerHTML = '';
    document.body.classList.remove('is-revealed');
    StageScene.rest();
    // Focus is intentionally not moved to the draw button: closing and drawing stay two separate actions.
  }

  // What the main button on the result does next, so its words never promise a draw that cannot happen.
  function nextStep(prize) {
    var index = AppState.prizes.findIndex(function (p) { return p.id === prize.id; });
    var next = AppState.prizes.slice(index + 1).concat(AppState.prizes.slice(0, Math.max(0, index))).find(function (p) { return AppState.getPrizeRemaining(p) > 0; });
    var open = index !== -1 && AppState.getPrizeRemaining(AppState.prizes[index]) > 0;
    if (!open && !next) return { label: 'Xem tổng kết', go: openFinale };
    if (!Lottery.getEligibleEmployees(AppState.employees).length) return { label: 'Đóng', go: function () { showToast('Không còn nhân viên nào chưa trúng thưởng để quay.'); } };
    var size = open ? drawSize(AppState.prizes[index]) : 1;
    return open ? { label: size > 1 ? 'Quay tiếp ' + size + ' người' : 'Quay tiếp', draws: true, go: function () { if (AppState.currentPrizeId !== prize.id) applyCurrentPrizeSelection(prize.id); runDraw(); } } : { label: 'Chuyển giải tiếp theo', go: function () { applyCurrentPrizeSelection(next.id); } };
  }

  var REVEAL_KEY_LOCK_MS = 2500; // stray SPACE/ENTER/ESC cannot dismiss a name the audience has not read yet
  function presentWinner(records, prize) {
    var stage = document.getElementById('drawStage'), winner = records[0], many = records.length > 1;
    var line = (many ? records.length + ' người trúng ' : '') + winner.prizeNameVN;
    document.body.classList.add('is-revealed');
    stage.innerHTML = '<div class="stage-reveal' + (many ? ' is-group' : '') + '" role="dialog" aria-modal="true" aria-label="Kết quả đã lưu" data-focus-self="true" data-lock-until="' + (Date.now() + REVEAL_KEY_LOCK_MS + 400 * (records.length - 1)) + '" tabindex="-1">' +
      '<button type="button" id="revealCloseBtn" class="reveal-close-btn" aria-label="Đóng thông báo">×</button>' +
      '<div class="reveal-text"><p class="reveal-prize-line' + ((line + (winner.prizeDescription || '')).length > 60 ? ' is-long' : '') + '">' + escapeHtml(line) + (winner.prizeDescription ? ': <span class="reveal-prize-detail">' + escapeHtml(winner.prizeDescription) + '</span>' : '') + '</p>' +
      (many ? '<ol class="reveal-group' + (records.length > 5 ? ' is-many' : '') + '" style="--n:' + records.length + ';--half:' + Math.ceil(records.length / 2) + '">' + records.map(function (w, i) {
        return '<li style="--i:' + i + '" data-winner="' + escapeHtml(w.id) + '"' + (w.status === 'yielded' ? ' class="is-out"' : '') + '><b>' + escapeHtml(w.employeeId) + '</b><span>' + escapeHtml(w.employeeName) + '<small>' + escapeHtml(w.department) + '</small></span></li>';
      }).join('') + '</ol></div>'
        : '<div class="reveal-name">' + escapeHtml(winner.employeeName) + '</div>' +
          '<p class="reveal-code">Mã ' + escapeHtml(winner.employeeId) + '</p><p class="reveal-meta">' + escapeHtml(winner.department) + '</p></div>') +
      '<p class="reveal-status">' + (rehearsal ? 'Quay thử, không lưu' : 'Đã lưu kết quả') + ', đã trao ' + AppState.getPrizeDrawnCount(prize.id) + '/' + prize.quantity + ' suất</p>' +
      '<div class="reveal-actions"><button type="button" id="continueDrawBtn" class="btn btn-gold">' + nextStep(prize).label + '</button>' +
      '<button type="button" id="yieldPrizeBtn" class="yield-prize-btn">' + (many ? 'Nhường giải' : 'Nhường giải cho người khác') + '</button></div></div>';
    StageScene.fitWinner();
    var card = stage.querySelector('.stage-reveal');
    Workflow.openModal(card);
    function leave() { closeReveal(); backupWhenAwarded(prize); return nextStep(prize); }
    document.getElementById('revealCloseBtn').onclick = leave;
    document.getElementById('continueDrawBtn').onclick = function () { leave().go(); };
    document.getElementById('yieldPrizeBtn').onclick = function (event) { handleYieldPrize(records, prize, event.currentTarget); };
    // A presenter only closes the card and, when the prize is done, moves on. The next press draws: two separate actions.
    card.stepOn = function () {
      var step = leave();
      if (!step.draws) step.go(); else if (AppState.currentPrizeId !== prize.id) applyCurrentPrizeSelection(prize.id);
    };
  }

  // The press that closes the last card of a prize also saves a backup file: a browser lets a page download only after a press.
  function backupWhenAwarded(prize) {
    var now = AppState.prizes.find(function (p) { return p.id === prize.id; });
    if (rehearsal || Workflow.inactive || !document.body.classList.contains('auto-backup')) return;
    if (!now || AppState.getPrizeRemaining(now) <= 0 || !Lottery.getEligibleEmployees(AppState.employees).length) global.autoBackup(prize.nameVN);
  }

  var LANDING_HOLD_MS = 1300; // lets the audience see where the wheel stopped; the winner is already persisted
  var HOP_MS = 1700, HOP_HOLD_MS = 900; // on to the next person of the same turn, and the stop there
  function callOut(stage, person) {
    var list = stage.querySelector('.stage-called'), line = document.createElement('li');
    if (person.name.length > 22) line.className = 'is-long';
    line.innerHTML = '<b>' + escapeHtml(person.id) + '</b><span>' + escapeHtml(person.name) + '</span>';
    if (list) list.appendChild(line);
  }
  async function runDraw() {
    if (drawing || Workflow.busy || Workflow.inactive) return;
    if (preview) { showToast('Đang xem thử nên không quay. Bấm Thoát xem thử, rồi Bắt đầu trình chiếu để quay thật.'); return; }
    var prize = AppState.pendingDraw ? AppState.pendingDraw.prize : AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; });
    if (!prize) { showToast((missingSetup() || { text: 'Vui lòng chọn một giải trước khi quay' }).text + '.'); return; }
    if (!AppState.pendingDraw) {
      var check = Lottery.canDrawPrize(prize, AppState.getPrizeRemaining(prize), Lottery.getEligibleEmployees(AppState.employees).length);
      if (!check.ok) { showToast(check.reason); return; }
    }
    drawing = true; drawPhase = 'spinning';
    AudioSystem.ensureContext(); AudioSystem.stopCues(); // still inside the tap, which iPad needs to let sound through
    var stage = document.getElementById('drawStage'), timers = [], savedRecord = null;
    stage.innerHTML = ''; document.body.classList.add('is-drawing');
    closePrizeDropdown(false); document.querySelector('.presentation-settings').open = false; renderPrizeArea(); updateDrawLabels();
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
        var chosen = Lottery.drawWinners(eligible, drawSize(prize));
        pending = {id:uid(), employee:Object.assign({},chosen[0]), prize:Object.assign({},prize)};
        if (chosen.length > 1) pending.others = chosen.slice(1).map(function (e) { return {id:uid(), employee:Object.assign({},e)}; });
        // Persist everybody chosen BEFORE animation. Recovery never picks another person.
        AppState.pendingDraw = pending; AppState.pendingStored = false;
        await Storage.put('settings', {key:'pendingDraw',value:pending}); AppState.pendingStored = true;
        if (!Workflow.reducedMotion()) { StageScene.spin(); await wait(900); }
        var target = LuckyWheel.computeTargetRotationForIndex(eligible.indexOf(chosen[0]), Workflow.reducedMotion() ? 0 : 7 + Math.floor(Math.random()*3));
        wheelLanded = true;
        if (Workflow.reducedMotion()) LuckyWheel.applyRotation(target);
        else {
          document.body.classList.add('is-fast-spin');
          var spinStart = performance.now();
          [3,2,1].forEach(function (n, i) {
            var due = 8500-1350+i*450;
            timers.push(setTimeout(function () {
              if (performance.now()-spinStart > due+400) return; // the computer stood still: too late to count
              stage.innerHTML = '<div class="stage-countdown">'+n+'</div>'; if (n === 3 && !Workflow.inactive) AudioSystem.playCountdown();
            },due));
          });
          timers.push(setTimeout(function () { document.body.classList.remove('is-fast-spin'); },6900));
          var lastTick = 0, lastPing = 0, gap = 200;
          var feel = function (deg,crossed,speed) {
            var now = performance.now();
            try {
              showPointerReadout();
              if (now-lastTick > 45) { if (!Workflow.inactive) AudioSystem.playWheelTick(); StageScene.tick(1-Math.min(1,Math.abs(speed)/900)*.6); lastTick=now; }
              if (now-lastPing > gap) { gap=pingPointer(document.querySelector('#wheelPointer .wheel-pointer-shape'),1-Math.min(1,Math.abs(speed)/900)*.65); lastPing=now; }
            } catch (effectError) { /* Decorative feedback never blocks the selected result. */ }
          };
          var landed = function () { try { LuckyWheel.settleBounce(); pulseHub(); StageScene.land(); } catch (e) { /* optional */ } showPointerReadout(); };
          await LuckyWheel.animateTo(target,8500,LuckyWheel.Easing.wheelSpin,feel);
          timers.forEach(clearTimeout); document.body.classList.remove('is-fast-spin'); // nothing counts down once the wheel stands
          stage.innerHTML = ''; landed();
          // Several people in one turn: the wheel goes on and stops at each of them. They were all chosen before it moved.
          if (chosen.length > 1) { stage.innerHTML = '<ol class="stage-called" style="--n:' + chosen.length + '"></ol>'; callOut(stage, chosen[0]); }
          await wait(LANDING_HOLD_MS);
          for (var k = 1; k < chosen.length && !Workflow.inactive; k++) {
            StageScene.again();
            await LuckyWheel.animateTo(LuckyWheel.computeTargetRotationForIndex(eligible.indexOf(chosen[k]), 1), HOP_MS, LuckyWheel.Easing.hop, feel);
            landed(); callOut(stage, chosen[k]);
            await wait(HOP_HOLD_MS);
          }
        }
      } else if (!AppState.pendingStored) { // the disk refused it at the start of this turn: same person, second try
        await Storage.put('settings', {key:'pendingDraw',value:pending}); AppState.pendingStored = true;
      }
      if (Workflow.inactive) { stage.innerHTML = ''; return; } // another tab took over: it restores and announces this turn
      drawPhase = 'saving'; updateDrawLabels(); stage.innerHTML = '<div class="stage-ready">Đang lưu…</div>';
      // Safe to repeat: winner ID is stable and commitWinner is idempotent.
      var records = await AppState.recordWinners(pending);
      if (records.every(function (w) { return w.status === 'yielded'; })) { stage.innerHTML = ''; showToast('Người này đã nhường giải ở tab khác. Có thể quay tiếp.'); return; }
      savedRecord = records[0];
      drawing = false; document.body.classList.remove('is-drawing','is-fast-spin');
      AppState.notify(); renderLiveDraw(); presentWinner(records,pending.prize);
      try {
        AudioSystem.playVictory();
        StageScene.win();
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
      stage.innerHTML = '<div class="stage-reveal is-error" role="dialog" aria-modal="true" aria-label="Chưa thể lưu lượt quay" data-focus-self="true" tabindex="-1"><h2>Chưa thể hoàn tất</h2><p>' + escapeHtml(error.message || 'Lỗi lưu dữ liệu.') + '</p><p>' + (stuck ? 'Lượt này chưa được lưu và không thể lưu lại. Hủy lượt này để tiếp tục, các kết quả đã lưu vẫn giữ nguyên.' : 'Không quay người mới. Hãy thử lưu lại cùng lượt đã chọn.') + '</p><div class="reveal-actions">' + (stuck ? '<button type="button" id="discardDrawBtn" class="btn btn-gold">Hủy lượt chưa lưu</button>' : '<button type="button" id="retryDrawBtn" class="btn btn-gold">Thử lại</button>') + '</div></div>';
      Workflow.openModal(stage.querySelector('.stage-reveal'));
      if (stuck) document.getElementById('discardDrawBtn').onclick = async function () {
        this.disabled = true;
        try { await AppState.discardPendingDraw(); wheelLanded = false; closeReveal(); renderLiveDraw(); showToast('Đã hủy lượt chưa lưu. Có thể quay tiếp.'); }
        catch (discardError) { this.disabled = false; showToast('Chưa thể hủy: ' + discardError.message); }
      };
      else document.getElementById('retryDrawBtn').onclick = runDraw;
      showToast('Lượt quay chưa hoàn tất. Vui lòng thử lại.');
    } finally {
      timers.forEach(clearTimeout);
      if (!savedRecord) StageScene.rest();
      drawing=false; drawPhase='ready'; document.body.classList.remove('is-drawing','is-fast-spin');
      renderPrizeArea(); updateDrawLabels();
      AppState.notify();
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
  function yieldNote(winner) {
    return winner.employeeName + ' (' + winner.employeeId + ') nhường ' + winner.prizeNameVN + '.\nNgười này sẽ bị loại khỏi tất cả lượt quay tiếp theo. Lịch sử vẫn được giữ.\n' +
      (AppState.canRedraw(winner) ? 'Suất giải được mở lại để quay cho người khác.' : 'Giải này đã bị xóa khỏi danh sách nên không quay bù được. Nếu cần quay bù, hãy bấm Hủy rồi thêm lại giải ở mục Giải thưởng.');
  }
  global.yieldNote = yieldNote;
  async function handleYieldPrize(records, prize, btnEl) {
    function holders() { return records.filter(function (w) { return w.status !== 'yielded'; }); }
    if (drawing || btnEl.disabled || !holders().length) return;
    var winner = holders()[0];
    if (records.length > 1) {
      var id = await Workflow.choose({title:'Ai nhường giải?',message:'Chọn người nhường. Những người còn lại vẫn giữ giải.',people:true,choices:[{label:'Hủy',value:null}].concat(holders().map(function (w) { return {label:w.employeeId + ' ' + w.employeeName,value:w.id}; }))});
      winner = holders().find(function (w) { return w.id === id; });
      if (!winner) return;
    }
    var choice = await Workflow.choose({title:'Xác nhận nhường giải',message:yieldNote(winner),choices:[{label:'Hủy',value:null},{label:'Xác nhận nhường',value:'yield',primary:true}]});
    if (choice !== 'yield' || drawing || winner.status === 'yielded') return;
    btnEl.disabled=true;
    try {
      if (!(await AppState.yieldPrize(winner.id))) throw new Error('kết quả này không còn trong danh sách.');
      winner.status = 'yielded'; // the card may hold its own copy of this result
      var line = Array.from(document.querySelectorAll('.reveal-group li')).find(function (li) { return li.dataset.winner === winner.id; });
      if (line) { line.classList.add('is-out'); line.querySelector('small').textContent = 'Đã nhường giải'; }
      btnEl.disabled = !holders().length;
      if (btnEl.disabled) btnEl.textContent='Đã nhường giải';
      var redraw=AppState.canRedraw(winner), held=AppState.getPrizeDrawnCount(prize.id);
      document.querySelector('.stage-reveal .reveal-status').textContent='Đã nhường giải'+(redraw?', đã trao '+held+'/'+AppState.prizes.find(function (p) { return p.id === prize.id; }).quantity+' suất':'');
      var next=document.getElementById('continueDrawBtn'), step=nextStep(prize);
      if (next) next.textContent=step.draws ? 'Quay lại cho giải này' : step.label; // its click asks nextStep again
      showToast('Đã nhường giải. Người nhường vẫn được loại khỏi các lượt tiếp theo.');
    } catch (err) { btnEl.disabled=false; showToast('Chưa thể nhường giải: '+err.message); }
  }

  // -----------------------------------------------------------------
  // Fullscreen + keyboard shortcuts
  // -----------------------------------------------------------------
  function canFillScreen() { return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled); }
  // Safari on iPhone lets no page hide its bars. Only a page opened from an icon on the home screen fills the screen there.
  function needsHomeScreen() { return !canFillScreen() && /iPhone|iPod/.test(navigator.userAgent) && !navigator.standalone && !global.matchMedia('(display-mode: standalone)').matches; }
  function showHomeScreenGuide() {
    var steps = ['1. Bấm nút Chia sẻ (ô vuông có mũi tên lên). Nếu không thấy, bấm nút ••• trước.', '2. Chọn “Thêm vào MH chính”, rồi bấm Thêm.', '3. Từ giờ mở trang bằng biểu tượng Quay thưởng trên màn hình chính.'];
    if (/Zalo|FBAN|FBAV|Instagram/.test(navigator.userAgent)) steps.unshift('Trang đang mở trong ứng dụng khác. Hãy mở bằng Safari trước, rồi làm tiếp:');
    Workflow.choose({
      title: 'Toàn màn hình trên iPhone',
      message: 'iPhone không cho trang web tự ẩn thanh địa chỉ. Đưa trang ra màn hình chính là xem được kín màn hình.',
      notes: [{ title: 'Cách làm', whole: true, lines: steps }, { title: 'Dữ liệu trên máy này', whole: true, lines: AppState.employees.length || AppState.prizes.length ? ['Trang mở từ biểu tượng lưu dữ liệu riêng, lúc đầu còn trống. Hãy bấm Sao lưu ở trang Quản trị này trước, rồi bấm Khôi phục trong trang mở từ biểu tượng.'] : [] }],
      choices: [{ label: 'Đã hiểu', value: null, primary: true }]
    });
  }
  function toggleFullscreen() {
    if (needsHomeScreen()) { showHomeScreenGuide(); return; }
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

  // A presenter's "next" button sends Page Down or the right arrow. It closes the winner card, and with no card on show it draws.
  // Two presses within a second count as one: an unsteady thumb must never start a draw.
  var STEP_GAP_MS = 1000, steppedAt = -STEP_GAP_MS;
  function isStepKey(e) { return e.key === 'PageDown' || e.key === 'ArrowRight'; }
  function stepOn() {
    var card = document.querySelector('#drawStage .stage-reveal'), ask = document.getElementById('unlockAudioOverlay');
    if (drawing || performance.now() - steppedAt < STEP_GAP_MS) return;
    if (card && (!card.stepOn || Number(card.dataset.lockUntil) > Date.now())) return; // not read yet, or a failed save that needs the operator
    steppedAt = performance.now();
    if (!ask.classList.contains('hidden')) document.getElementById('enableAudioBtn').click();
    else if (card) card.stepOn();
    else if (allAwarded()) openFinale();
    else if (!toOpenPrize()) runDraw();
  }
  // No prize chosen yet, or the chosen one is done: this press brings up the next prize, the one after it draws.
  function toOpenPrize() {
    var now = AppState.prizes.find(function (p) { return p.id === AppState.currentPrizeId; }), open = AppState.prizes.find(function (p) { return AppState.getPrizeRemaining(p) > 0; });
    if (preview || AppState.pendingDraw || missingSetup() || !open || now && AppState.getPrizeRemaining(now) > 0) return false;
    if (now) nextStep(now).go(); else applyCurrentPrizeSelection(open.id);
    return true;
  }
  // Its "start the show" button sends F5, which would load the page again in front of everybody. During Live Draw it fills the screen instead.
  global.addEventListener('keydown', function (e) {
    if (e.key !== 'F5' || e.ctrlKey || e.metaKey || e.altKey || !document.body.classList.contains('mode-live')) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat && canFillScreen() && !document.fullscreenElement && !document.webkitFullscreenElement) toggleFullscreen();
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl+F belongs to the browser
    var focused = document.activeElement;
    if (focused && focused.closest('input,textarea,select,[contenteditable=true],[role=menu],[role=listbox]')) return;
    if (isStepKey(e) && document.body.classList.contains('mode-live') && !document.querySelector('#employeeListModal:not(.hidden), #resultsListModal:not(.hidden)')) { e.preventDefault(); stepOn(); return; }
    // A button that was just clicked keeps the focus: SPACE and ENTER belong to it, M and F still work.
    if (focused && focused.closest('button,a,summary') && e.code !== 'KeyM' && e.code !== 'KeyF') return;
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
    if (!document.body.classList.contains('mode-live')) return; // the keys below belong to the stage
    if (e.code === 'KeyF' && !typing) { toggleFullscreen(); return; }
    if (e.code === 'KeyM' && !typing) {
      var muted = AudioSystem.toggleMuted();
      showToast(muted ? 'Đã tắt âm thanh' : 'Đã bật âm thanh');
      var btn = document.getElementById('muteToggle');
      if (btn) btn.classList.toggle('is-muted', muted);
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (typing) return;
      e.preventDefault();
      if (allAwarded()) openFinale(); else runDraw();
    }
  });

  // Sound and wheel settings are remembered on this device, like the two switches below them (js/workflow-ui.js).
  var SLIDERS = {
    wheelOpacitySlider: function (pct) { LuckyWheel.setWheelOpacity(pct / 100); },
    wheelZoomSlider: function (pct) { StageScene.setSpinSize(pct / 100); document.getElementById('wheelZoomValue').textContent = pct + '%'; }
  };
  function restorePreferences() {
    AudioSystem.restore();
    document.getElementById('muteToggle').classList.toggle('is-muted', AudioSystem.isMuted());
    document.getElementById('volumeSlider').value = Math.round(AudioSystem.getVolume() * 100);
    Object.keys(SLIDERS).forEach(function (id) {
      var slider = document.getElementById(id), kept = null;
      try { kept = localStorage.getItem('condor-' + id); } catch (e) { /* private window: default */ }
      if (kept !== null && kept !== '' && isFinite(kept)) slider.value = kept; // the browser keeps it inside min and max
      SLIDERS[id](Number(slider.value));
    });
  }

  // -----------------------------------------------------------------
  // Boot
  // -----------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async function () {
    var canvas = document.getElementById('effectsCanvas');
    Effects.init(canvas);
    LuckyWheel.init(document.getElementById('wheelContainer'));

    function unlockAudio(silent) {
      AudioSystem.setMuted(silent); document.getElementById('muteToggle').classList.toggle('is-muted', silent);
      if (!silent) {
        AudioSystem.ensureContext(); AudioSystem.playBackgroundMusic();
        var level = Math.round(AudioSystem.getVolume() * 100);
        if (level < 30) showToast('Âm lượng đang để ' + level + '%. Chỉnh trong Cài đặt trình chiếu.');
      }
      document.getElementById('unlockAudioOverlay').classList.add('hidden');
      document.activeElement.blur(); // SPACE, M and F all work when no control holds focus
    }
    document.getElementById('enableAudioBtn').onclick=function () { unlockAudio(false); };
    document.getElementById('skipAudioBtn').onclick=function () { unlockAudio(true); };

    document.getElementById('drawButton').addEventListener('click', runDraw);
    document.getElementById('drawButtonMain').addEventListener('click', mainButtonClick);
    wirePrizeDropdown();
    document.getElementById('prizePrevBtn').addEventListener('click', function () { selectPrizeByOffset(-1); });
    document.getElementById('prizeNextBtn').addEventListener('click', function () { selectPrizeByOffset(1); });
    document.getElementById('viewEmployeeListBtn').addEventListener('click', openEmployeeModal);
    document.getElementById('openCodeCheckBtn').addEventListener('click', CodeCheck.open);
    document.getElementById('adminCodeCheckBtn').addEventListener('click', CodeCheck.open);
    document.getElementById('closeEmployeeModalBtn').addEventListener('click', closeEmployeeModal);
    document.getElementById('employeeModalBackdrop').addEventListener('click', closeEmployeeModal);
    document.getElementById('viewResultsBtn').addEventListener('click', openResultsModal);
    document.getElementById('closeResultsModalBtn').addEventListener('click', closeResultsModal);
    document.getElementById('resultsModalBackdrop').addEventListener('click', closeResultsModal);
    document.getElementById('openFinaleBtn').addEventListener('click', openFinale);
    document.getElementById('endRehearsalBtn').addEventListener('click', endRehearsal);
    // iPhone Safari has no Fullscreen API for arbitrary elements at all
    // (document.fullscreenEnabled is false there — iPadOS 13+ does support
    // it). There the button explains how to open the page from the home
    // screen instead. Hidden where a tap could do nothing: no API and not an
    // iPhone, or already opened from the home screen.
    var fullscreenBtnEl = document.getElementById('fullscreenBtn');
    if (canFillScreen() || needsHomeScreen()) {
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
    restorePreferences();
    Object.keys(SLIDERS).forEach(function (id) {
      document.getElementById(id).addEventListener('input', function () { SLIDERS[id](Number(this.value)); try { localStorage.setItem('condor-' + id, this.value); } catch (e) { /* this session only */ } });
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
