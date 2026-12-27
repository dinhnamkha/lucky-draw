/*
 * admin.js
 * All Admin Panel UI wiring: event settings, employee import/management,
 * prize CRUD + reorder, music/logo upload, draw results, export, reset.
 * Reads/writes go through window.AppState (defined in app.js) so the Live
 * Draw view re-renders automatically via AppState's change notifications.
 */
(function (global) {
  'use strict';

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function icon(name) { return '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }

  var editingPrizeId = null;

  // ---------------------------------------------------------------
  // Event settings
  // ---------------------------------------------------------------
  // Every change anywhere refreshes this page. A field that differs from what was last filled in
  // holds text the admin typed but has not saved yet, so a refresh leaves it alone.
  var EVENT_FIELDS = { adminCompanyName: 'companyName', adminTitleVN: 'titleVN', adminTitleJP: 'titleJP', adminSubtitleVN: 'subtitleVN', adminSubtitleJP: 'subtitleJP' };
  var DRIVE_FIELDS = { adminGoogleClientId: 'googleClientId', adminGoogleApiKey: 'googleApiKey' };
  var filled = {};
  function isDraft(id) { return filled[id] !== undefined && $(id).value !== filled[id]; }
  function fillFields(fields) {
    Object.keys(fields).forEach(function (id) {
      if (isDraft(id)) return;
      filled[id] = AppState.settings[fields[id]] || '';
      if ($(id).value !== filled[id]) $(id).value = filled[id];
    });
  }
  function forgetDrafts(fields) { Object.keys(fields).forEach(function (id) { delete filled[id]; }); fillFields(fields); showDraftHint(); }
  function showDraftHint() { $('adminSettingsDraft').classList.toggle('hidden', !Object.keys(EVENT_FIELDS).some(isDraft)); }

  function fillSettingsForm() {
    fillFields(EVENT_FIELDS);
    fillFields(DRIVE_FIELDS);
    showDraftHint();
    var preview = $('adminLogoPreview');
    if (AppState.logoUrl) { preview.src = AppState.logoUrl; preview.classList.remove('hidden'); }
    else preview.classList.add('hidden');
  }

  function bindSettingsForm() {
    $('adminSettingsForm').addEventListener('input', showDraftHint);
    $('adminSettingsForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      await AppState.saveSettings({
        companyName: $('adminCompanyName').value.trim(),
        titleVN: $('adminTitleVN').value.trim(),
        titleJP: $('adminTitleJP').value.trim(),
        subtitleVN: $('adminSubtitleVN').value.trim(),
        subtitleJP: $('adminSubtitleJP').value.trim()
      });
      forgetDrafts(EVENT_FIELDS);
      showToast('Đã lưu thông tin sự kiện.');
    });

    $('adminLogoInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|jpg|svg\+xml)$/.test(file.type)) {
        showToast('Logo phải là file PNG, JPG hoặc SVG.');
        e.target.value = '';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showToast('File logo quá lớn (tối đa 5 MB).');
        e.target.value = '';
        return;
      }
      await AppState.saveLogo(file);
      fillSettingsForm();
      showToast('Đã cập nhật logo.');
      e.target.value = '';
    });
  }

  // Google Drive Client ID / API Key — one shared config used by both the
  // employee and prize "Nhập từ Google Drive" buttons (see
  // js/drive-import.js). Just plain settings persistence, same mechanism
  // as the rest of bindSettingsForm().
  function bindDriveConfig() {
    $('adminGoogleConfigSaveBtn').addEventListener('click', async function () {
      await AppState.saveSettings({
        googleClientId: $('adminGoogleClientId').value.trim(),
        googleApiKey: $('adminGoogleApiKey').value.trim()
      });
      forgetDrafts(DRIVE_FIELDS);
      showToast('Đã lưu cấu hình Google Drive.');
    });
  }

  // ---------------------------------------------------------------
  // Employee import & management
  // ---------------------------------------------------------------
  function renderEmployeeAdminList(filterText) {
    var listEl = $('adminEmployeeList');
    var countEl = $('adminEmployeeCount');
    var employees = AppState.employees;
    var filtered = employees;
    var norm = (filterText || '').trim().toLowerCase();
    if (norm) {
      filtered = employees.filter(function (e) {
        return e.id.toLowerCase().indexOf(norm) !== -1 ||
          e.name.toLowerCase().indexOf(norm) !== -1 ||
          e.department.toLowerCase().indexOf(norm) !== -1;
      });
    }
    countEl.textContent = norm ? 'Tìm thấy ' + filtered.length + '/' + employees.length : employees.length + ' nhân viên';
    var clearBtn = $('adminClearEmployeesBtn');
    clearBtn.disabled = !employees.length;
    clearBtn.querySelector('span').textContent = employees.length ? 'Xóa cả ' + employees.length + ' nhân viên' : 'Xóa cả danh sách'; // never just the ones found
    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty-hint">' + (employees.length ? 'Không tìm thấy ai. Thử mã nhân viên hoặc một phần tên.' : 'Chưa có nhân viên nào. Bấm Nhập từ Excel để thêm.') + '</div>';
      return;
    }
    listEl.innerHTML = filtered.map(function (e) {
      return '<div class="admin-emp-row">' +
        '<span>' + escapeHtml(e.id) + '</span>' +
        '<b>' + escapeHtml(e.name) + '</b>' +
        '<span>' + escapeHtml(e.department) + '</span>' +
        '<span>' + (!e.isWinner ? '' : e.winnerStatus === 'yielded' ? '<span class="a-tag is-yielded">Đã nhường</span>' : '<span class="a-tag">Đã trúng</span>') + '</span>' +
        '</div>';
    }).join('');
  }

  // Shared by the local file input's change handler and the Google Drive
  // picker button — same file, same validation/preview-free flow, either
  // way. `file` is a real File object in both cases (Drive import wraps
  // the downloaded bytes in one — see js/drive-import.js).
  async function handleEmployeeExcelFile(file) {
    if (!file) return;
    if (global.isDrawing && global.isDrawing()) {
      showToast('Đang quay. Hãy đợi quay xong rồi nhập danh sách nhân viên.');
      return;
    }
    var summary = $('adminImportSummary');
    summary.textContent = 'Đang đọc file...';
    var result = await ExcelImport.importEmployeesFromFile(file);

    if (result.errors.length) {
      summary.innerHTML = '<span class="text-error">' + result.errors.map(escapeHtml).join('<br>') + '</span>';
      return;
    }

    var duplicates = result.employees.filter(function (e) { return AppState.employees.some(function (existing) { return existing.id === e.id; }); }).length;
    var mode = await Workflow.choose({
      title:'Xem trước danh sách nhân viên',
      message:result.employees.length + ' dòng hợp lệ, ' + duplicates + ' mã đã có, ' + result.warnings.length + ' dòng bỏ qua. Bảng dưới hiện tối đa 15 dòng.\n' +
        (AppState.winners.length ? 'Đã có kết quả quay: người đã trúng hoặc đã nhường vẫn được giữ theo mã nhân viên, kể cả khi thay danh sách.' : 'Chọn cách nhập. Bấm Hủy thì không thay đổi gì.'),
      rows:result.employees.map(function (e) { return [e.id,e.name,e.department]; }),
      choices:[{label:'Hủy',value:null},{label:'Thêm vào',value:'append'},{label:'Thay thế',value:'replace',primary:true}]
    });
    if (!mode) { summary.textContent='Đã hủy nhập. Dữ liệu hiện tại được giữ nguyên.'; return; }
    if (global.isDrawing() || AppState.pendingDraw) { showToast('Hãy hoàn tất lượt quay trước khi nhập.'); return; }

    var addedCount;
    if (mode === 'replace') {
      await AppState.replaceEmployees(result.employees);
      addedCount = result.employees.length;
    } else {
      addedCount = await AppState.appendEmployees(result.employees);
    }

    var msg = 'Đã nhập ' + addedCount + ' nhân viên.';
    if (result.warnings.length) msg += ' (' + result.warnings.length + ' dòng bị bỏ qua)';
    summary.innerHTML = '<span class="text-success">' + escapeHtml(msg) + '</span>' +
      (result.warnings.length ? '<details><summary>Xem các dòng bị bỏ qua</summary>' + result.warnings.map(escapeHtml).join('<br>') + '</details>' : '');
    showToast(msg);
    renderEmployeeAdminList('');
    $('adminEmployeeSearch').value = '';
  }

  function bindEmployeeManagement() {
    $('adminImportInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      await handleEmployeeExcelFile(file);
      e.target.value = '';
    });

    $('adminImportDriveBtn').addEventListener('click', async function () {
      var s = AppState.settings;
      try {
        var file = await DriveImport.pickExcelFileFromDrive(s.googleClientId, s.googleApiKey);
        if (file) await handleEmployeeExcelFile(file);
      } catch (err) {
        showToast(err.message || 'Nhập từ Google Drive thất bại.');
      }
    });

    $('adminEmployeeSearch').addEventListener('input', function (e) {
      renderEmployeeAdminList(e.target.value);
    });

    $('adminClearEmployeesBtn').addEventListener('click', async function () {
      if (!AppState.employees.length) return;
      if (global.isDrawing && global.isDrawing()) {
        showToast('Đang quay. Hãy đợi quay xong rồi xóa danh sách nhân viên.');
        return;
      }
      if (!window.confirm('Xóa cả ' + AppState.employees.length + ' nhân viên?\nLịch sử kết quả vẫn được giữ. Hãy sao lưu trước nếu có thể cần lại.')) return;
      await AppState.clearEmployees();
      renderEmployeeAdminList('');
      showToast('Đã xóa danh sách nhân viên.');
    });
  }

  // ---------------------------------------------------------------
  // Prize management
  // ---------------------------------------------------------------
  function renderPrizeAdminList() {
    var listEl = $('adminPrizeList'), prizes = AppState.prizes;
    if (editingPrizeId && !editedPrize()) resetPrizeForm(); // the prize being edited was replaced or deleted
    var slots = prizes.reduce(function (n, p) { return n + p.quantity; }, 0);
    var left = prizes.reduce(function (n, p) { return n + Math.max(0, AppState.getPrizeRemaining(p)); }, 0);
    $('adminPrizeRemaining').textContent = prizes.length ? (left ? 'Còn ' + left + ' suất' : 'Đã trao hết') : '';
    $('adminPrizeTotal').textContent = prizes.length + ' giải, ' + slots + ' suất';
    if (!prizes.length) {
      listEl.innerHTML = '<div class="empty-hint">Chưa có giải nào. Điền ô Thêm giải mới hoặc bấm Nhập từ Excel.</div>';
      return;
    }
    // The list is drawn again after every move: give the keyboard its button back.
    var focused = listEl.contains(document.activeElement) && document.activeElement.closest('button');
    var back = focused && { id: focused.closest('.admin-prize-row').dataset.id, action: focused.dataset.action };
    listEl.innerHTML = prizes.map(function (p, i) {
      var name = escapeHtml(p.nameVN);
      return '<div class="admin-prize-row' + (p.id === editingPrizeId ? ' is-editing' : '') + '" draggable="true" data-id="' + escapeHtml(p.id) + '">' +
        icon('grip') +
        '<span class="prize-order">' + (i + 1) + '</span>' +
        '<span class="prize-names"><b>' + name + '</b>' + (p.nameJP ? ' <i lang="ja">' + escapeHtml(p.nameJP) + '</i>' : '') + (p.description ? '<small>' + escapeHtml(p.description) + '</small>' : '') + '</span>' +
        '<span class="prize-qty"><b>' + AppState.getPrizeDrawnCount(p.id) + '/' + p.quantity + '</b> đã trao</span>' +
        '<span class="prize-move">' +
        '<button type="button" data-action="up" aria-label="Đưa ' + name + ' lên trước" title="Lên trước" ' + (i === 0 ? 'disabled' : '') + '>' + icon('up') + '</button>' +
        '<button type="button" data-action="down" aria-label="Đưa ' + name + ' xuống sau" title="Xuống sau" ' + (i === prizes.length - 1 ? 'disabled' : '') + '>' + icon('down') + '</button></span>' +
        '<button type="button" class="btn btn-outline" data-action="edit" aria-label="Sửa ' + name + '">' + icon('edit') + 'Sửa' + '</button></div>';
    }).join('');
    if (back) focusPrizeButton(back.id, back.action);
  }
  function focusPrizeButton(id, action) {
    var row = Array.from($('adminPrizeList').children).find(function (r) { return r.dataset.id === id; });
    if (!row) return;
    var button = row.querySelector('[data-action=' + action + ']');
    (button.disabled ? row.querySelector('.prize-move button:not(:disabled)') || row.querySelector('[data-action=edit]') : button).focus();
  }

  function editedPrize() { return AppState.prizes.find(function (p) { return p.id === editingPrizeId; }); }

  function showPrizeFormMode() {
    var prize = editedPrize();
    $('adminPrizeFormTitle').textContent = prize ? 'Sửa giải' : 'Thêm giải mới';
    $('adminPrizeSubmitBtn').textContent = prize ? 'Cập nhật giải' : '+ Thêm giải';
    $('adminPrizeCancelEditBtn').textContent = prize ? 'Hủy sửa' : 'Nhập lại';
    $('adminPrizeDanger').classList.toggle('hidden', !prize);
    if (prize) $('adminPrizeDeleteBtn').querySelector('span').textContent = 'Xóa ' + prize.nameVN;
  }
  function resetPrizeForm() {
    editingPrizeId = null;
    $('adminPrizeForm').reset();
    showPrizeFormMode();
  }
  // Back to the list, on the row that was open, instead of leaving the admin at an empty form.
  function leavePrizeForm() {
    var id = editingPrizeId;
    resetPrizeForm();
    renderPrizeAdminList();
    if (id) focusPrizeButton(id, 'edit');
  }

  function bindPrizeManagement() {
    $('adminPrizeForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (global.isDrawing() || AppState.pendingDraw || Workflow.busy) { showToast('Hãy hoàn tất lượt quay hoặc tác vụ dữ liệu trước khi sửa giải.'); return; }
      var nameVN = $('adminPrizeNameVN').value.trim();
      var nameJP = $('adminPrizeNameJP').value.trim();
      var description = $('adminPrizeDescription').value.trim();
      var quantity = parseInt($('adminPrizeQuantity').value, 10);
      if (!nameVN) { showToast('Vui lòng nhập tên giải.'); return; }
      if (!quantity || quantity < 1) { showToast('Số lượng người trúng phải lớn hơn 0.'); return; }

      try {
        if (editingPrizeId) {
          var existing = editedPrize();
          if (!existing) { resetPrizeForm(); showToast('Giải này không còn trong danh sách nên chưa lưu được. Hãy chọn lại giải cần sửa.'); return; }
          var drawn = AppState.getPrizeDrawnCount(editingPrizeId);
          if (quantity < drawn) {
            showToast('Giải này đã có ' + drawn + ' người trúng, không thể đặt số lượng nhỏ hơn ' + drawn + '.');
            return;
          }
          await AppState.updatePrize(Object.assign({}, existing, { nameVN: nameVN, nameJP: nameJP, description: description, quantity: quantity }));
          showToast('Đã cập nhật giải "' + nameVN + '".');
        } else {
          await AppState.addPrize({ nameVN: nameVN, nameJP: nameJP, description: description, quantity: quantity });
          showToast('Đã thêm giải "' + nameVN + '".');
        }
      } catch (err) { showToast('Chưa lưu được giải: ' + err.message); return; } // what was typed stays in the form
      leavePrizeForm();
    });

    $('adminPrizeCancelEditBtn').addEventListener('click', leavePrizeForm);
    $('adminPrizeDeleteBtn').addEventListener('click', async function () {
      var prize = editedPrize();
      if (!prize) return;
      if (global.isDrawing() || AppState.pendingDraw || Workflow.busy) { showToast('Hãy hoàn tất lượt quay hoặc tác vụ dữ liệu trước khi xóa giải.'); return; }
      var drawn = AppState.getPrizeDrawnCount(prize.id);
      if (!window.confirm('Xóa giải "' + prize.nameVN + '"?' + (drawn ? '\nGiải này đã có ' + drawn + ' người trúng. Lịch sử trúng thưởng vẫn được giữ lại.' : ''))) return;
      try { await AppState.deletePrize(prize.id); } catch (err) { showToast('Chưa xóa được giải: ' + err.message); return; }
      resetPrizeForm();
      renderPrizeAdminList();
      showToast('Đã xóa giải "' + prize.nameVN + '".');
    });

    $('adminPrizeList').addEventListener('click', async function (e) {
      var btn = e.target.closest('button[data-action]');
      if (!btn) return;
      var row = e.target.closest('.admin-prize-row');
      var id = row.dataset.id;
      var action = btn.dataset.action;
      var prize = AppState.prizes.find(function (p) { return p.id === id; });
      if (!prize) return;

      if (action === 'edit') {
        editingPrizeId = id;
        $('adminPrizeNameVN').value = prize.nameVN;
        $('adminPrizeNameJP').value = prize.nameJP || '';
        $('adminPrizeDescription').value = prize.description || '';
        $('adminPrizeQuantity').value = prize.quantity;
        showPrizeFormMode();
        renderPrizeAdminList();
        $('adminPrizeNameVN').focus();
      } else if (action === 'up' || action === 'down') {
        var ids = AppState.prizes.map(function (p) { return p.id; });
        var idx = ids.indexOf(id);
        var swapWith = action === 'up' ? idx - 1 : idx + 1;
        if (swapWith < 0 || swapWith >= ids.length) return;
        var tmp = ids[idx]; ids[idx] = ids[swapWith]; ids[swapWith] = tmp;
        await AppState.reorderPrizes(ids);
        renderPrizeAdminList();
      }
    });

    bindPrizeDragReorder();
  }

  // Native HTML5 drag-and-drop reordering, on top of the up/down buttons
  // (kept for accessibility — dragging isn't keyboard-reachable).
  function bindPrizeDragReorder() {
    var listEl = $('adminPrizeList');
    var draggedId = null;

    listEl.addEventListener('dragstart', function (e) {
      var row = e.target.closest('.admin-prize-row');
      if (!row) return;
      draggedId = row.dataset.id;
      row.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });

    listEl.addEventListener('dragend', function (e) {
      var row = e.target.closest('.admin-prize-row');
      if (row) row.classList.remove('dragging');
      listEl.querySelectorAll('.admin-prize-row.drag-over').forEach(function (r) { r.classList.remove('drag-over'); });
      draggedId = null;
    });

    listEl.addEventListener('dragover', function (e) {
      var row = e.target.closest('.admin-prize-row');
      if (!row || !draggedId || row.dataset.id === draggedId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      listEl.querySelectorAll('.admin-prize-row.drag-over').forEach(function (r) { r.classList.remove('drag-over'); });
      row.classList.add('drag-over');
    });

    listEl.addEventListener('drop', async function (e) {
      var row = e.target.closest('.admin-prize-row');
      if (!row || !draggedId || row.dataset.id === draggedId) return;
      e.preventDefault();
      var targetId = row.dataset.id;
      var ids = AppState.prizes.map(function (p) { return p.id; });
      var fromIdx = ids.indexOf(draggedId);
      var toIdx = ids.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return;
      ids.splice(toIdx, 0, ids.splice(fromIdx, 1)[0]);
      await AppState.reorderPrizes(ids);
      renderPrizeAdminList();
    });
  }

  // ---------------------------------------------------------------
  // Prize import from Excel (STT | Tên giải | Chi tiết giải | Số lượng)
  // ---------------------------------------------------------------
  var pendingPrizeImport = null;

  // Shared by the local file input's change handler and the Google Drive
  // picker button — builds the same preview + confirm/cancel UI either way.
  async function handlePrizeExcelFile(file) {
    if (!file) return;
    var summary = $('adminPrizeImportSummary');
    var previewEl = $('adminPrizeImportPreview');
    summary.textContent = 'Đang đọc file...';
    previewEl.classList.add('hidden');
    previewEl.innerHTML = '';
    var result = await ExcelImport.importPrizesFromFile(file);

    if (result.errors.length) {
      summary.innerHTML = '<span class="text-error">' + result.errors.map(escapeHtml).join('<br>') + '</span>';
      return;
    }

    pendingPrizeImport = result.prizes;
    var msg = 'Đọc được ' + result.prizes.length + ' giải thưởng từ file. Chưa lưu, hãy xem lại bên dưới.';
    if (result.warnings.length) msg += ' (' + result.warnings.length + ' dòng bị bỏ qua)';
    summary.innerHTML = '<span class="text-success">' + escapeHtml(msg) + '</span>' +
      (result.warnings.length ? '<details><summary>Xem các dòng bị bỏ qua</summary>' + result.warnings.map(escapeHtml).join('<br>') + '</details>' : '');

    previewEl.classList.remove('hidden');
    previewEl.innerHTML =
      '<h2>Xem trước file Excel</h2><div class="a-table-head admin-prize-preview-row"><span>STT</span><span>Tên giải</span><span>Chi tiết</span><span>Số suất</span></div>' +
      result.prizes.map(function (p) {
        return '<div class="admin-prize-preview-row">' +
          '<span>' + p.order + '</span>' +
          '<span>' + escapeHtml(p.nameVN) + '</span>' +
          '<span>' + escapeHtml(p.description) + '</span>' +
          '<span>' + p.quantity + '</span></div>';
      }).join('') +
      '<div class="a-row">' +
      '<button type="button" id="adminPrizeImportConfirmBtn" class="btn btn-primary">Nhập các giải này</button>' +
      '<button type="button" id="adminPrizeImportCancelBtn" class="btn btn-outline">Hủy</button>' +
      '</div>';

    $('adminPrizeImportConfirmBtn').addEventListener('click', async function () {
      if (!pendingPrizeImport) return;
      if (global.isDrawing && global.isDrawing()) {
        showToast('Đang quay. Hãy đợi quay xong rồi nhập giải thưởng.');
        return;
      }
      var mode = await Workflow.choose({title:'Nhập giải thưởng',message:pendingPrizeImport.length + ' giải hợp lệ.\nThêm vào: giữ các giải đang có.\nThay thế: dùng danh sách mới, lịch sử kết quả cũ vẫn được giữ.' + (editedPrize() ? '\nBạn đang sửa dở giải "' + editedPrize().nameVN + '". Nếu chọn Thay thế, phần sửa này sẽ bị bỏ.' : ''),choices:[{label:'Hủy',value:null},{label:'Thêm vào',value:'append'},{label:'Thay thế',value:'replace',primary:true}]});
      if (!mode || !pendingPrizeImport) return;
      if (global.isDrawing() || AppState.pendingDraw) { showToast('Hãy hoàn tất lượt quay trước khi nhập.'); return; }
      var count = mode === 'replace'
        ? await AppState.replacePrizes(pendingPrizeImport)
        : await AppState.appendPrizes(pendingPrizeImport);
      pendingPrizeImport = null;
      previewEl.classList.add('hidden');
      previewEl.innerHTML = '';
      summary.innerHTML = '';
      renderPrizeAdminList();
      showToast('Đã nhập ' + count + ' giải thưởng.');
    });
    $('adminPrizeImportCancelBtn').addEventListener('click', function () {
      pendingPrizeImport = null;
      previewEl.classList.add('hidden');
      previewEl.innerHTML = '';
      summary.innerHTML = '';
    });
  }

  function bindPrizeExcelImport() {
    $('adminPrizeTemplateBtn').addEventListener('click', function () {
      ExportExcel.downloadPrizeTemplate();
    });

    $('adminPrizeImportInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      await handlePrizeExcelFile(file);
      e.target.value = '';
    });

    $('adminPrizeImportDriveBtn').addEventListener('click', async function () {
      var s = AppState.settings;
      try {
        var file = await DriveImport.pickExcelFileFromDrive(s.googleClientId, s.googleApiKey);
        if (file) await handlePrizeExcelFile(file);
      } catch (err) {
        showToast(err.message || 'Nhập từ Google Drive thất bại.');
      }
    });
  }

  // ---------------------------------------------------------------
  // Background music upload, and the list of draw sounds to listen to
  // ---------------------------------------------------------------
  function updateAudioStatus() {
    $('adminAudioStatus_background').textContent = AppState.audioMeta.background ? 'Đã có nhạc nền' : 'Chưa có nhạc nền';
  }

  function bindAudioUploads() {
    $('adminAudioInput_background').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (!/^audio\/(mpeg|mp3|wav|wave|ogg|x-wav)$/.test(file.type) && !/\.(mp3|wav|ogg)$/i.test(file.name)) {
        showToast('File âm thanh phải là .mp3, .wav hoặc .ogg');
        e.target.value = '';
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        showToast('File âm thanh lớn hơn 15 MB nên trình duyệt có thể không lưu được. Hãy chọn file nhỏ hơn.');
      }
      try {
        await AppState.saveBackgroundMusic(file);
        updateAudioStatus();
        showToast('Đã lưu nhạc nền.');
      } catch (err) {
        showToast('Không thể lưu file âm thanh: ' + err.message);
      }
      e.target.value = '';
    });
  }

  // Tap to listen, tap again to stop. Listening does not change which sound the next draw gets.
  function bindSoundList() {
    ['countdown', 'victory'].forEach(function (kind) {
      DRAW_SOUNDS[kind].forEach(function (cue) {
        var btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'sound-btn'; btn.innerHTML = icon('play') + icon('stop') + '<span>' + escapeHtml(cue.name) + '</span>';
        btn.setAttribute('aria-pressed', 'false');
        btn.onclick = function () {
          var again = btn.getAttribute('aria-pressed') === 'true';
          AudioSystem.stopCues();
          document.querySelectorAll('.sound-btn').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); b.turn = null; });
          if (!again) hear(cue.id, btn);
        };
        $('soundList_' + kind).appendChild(btn);
      });
    });
  }
  function hear(id, btn, tries) {
    var turn = btn.turn = {};
    AudioSystem.setMuted(false); $('muteToggle').classList.remove('is-muted');
    if (AudioSystem.playCue(id, function () { if (btn.turn === turn) btn.setAttribute('aria-pressed', 'false'); })) btn.setAttribute('aria-pressed', 'true');
    else if ((tries || 0) < 15) setTimeout(function () { if (btn.turn === turn) hear(id, btn, (tries || 0) + 1); }, 200); // the first tap starts decoding
    else showToast('Trình duyệt này không phát được âm thanh.');
  }

  // ---------------------------------------------------------------
  // Live Draw Background — image + fit/position/overlay, reused by both
  // the admin's 16:9 preview and the real Live Draw stage via the same
  // BackgroundView.apply() function (see background.js).
  // ---------------------------------------------------------------
  var adminBgPreviewTargets = null;
  function getAdminBgPreviewTargets() {
    if (!adminBgPreviewTargets) {
      adminBgPreviewTargets = {
        imageEl: $('adminBgPreviewImage'),
        darkEl: $('adminBgPreviewOverlayDark'),
        redEl: $('adminBgPreviewOverlayRed'),
        goldEl: $('adminBgPreviewOverlayGold'),
        vignetteEl: $('adminBgPreviewVignette')
      };
    }
    return adminBgPreviewTargets;
  }

  function renderBackgroundAdmin() {
    var s = AppState.backgroundSettings;
    $('adminBgFitMode').value = s.fitMode;
    $('adminBgPosX').value = s.posX; $('adminBgPosXValue').textContent = s.posX + '%';
    $('adminBgPosY').value = s.posY; $('adminBgPosYValue').textContent = s.posY + '%';
    $('adminBgDark').value = s.overlayDark; $('adminBgDarkValue').textContent = s.overlayDark + '%';
    $('adminBgRed').value = s.overlayRed; $('adminBgRedValue').textContent = s.overlayRed + '%';
    $('adminBgGold').value = s.overlayGold; $('adminBgGoldValue').textContent = s.overlayGold + '%';
    $('adminBgVignette').value = s.vignette; $('adminBgVignetteValue').textContent = s.vignette + '%';
    $('adminBgStatus').textContent = AppState.backgroundUrl ? 'Đang dùng ảnh riêng' : 'Đang dùng nền mặc định';
    BackgroundView.apply(getAdminBgPreviewTargets(), AppState.backgroundUrl, s);
  }

  function bindBackgroundAdmin() {
    $('adminBgInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
        showToast('Ảnh nền phải là file PNG, JPG hoặc WEBP.');
        e.target.value = '';
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        showToast('Ảnh nền quá lớn (tối đa 8 MB).');
        e.target.value = '';
        return;
      }
      showToast('Đang xử lý ảnh...');
      var processed;
      try {
        // Downscale to at most 2560px on the long edge before saving —
        // Live Draw is a 16:9 screen, so anything larger only bloats
        // IndexedDB and slows the page down for no visible benefit.
        processed = await BackgroundView.compressImage(file, 2560, 0.85);
      } catch (err) {
        showToast('Không thể xử lý ảnh: ' + err.message);
        e.target.value = '';
        return;
      }
      await AppState.saveBackgroundImage(processed);
      renderBackgroundAdmin();
      showToast('Đã đổi ảnh nền sân khấu.');
      e.target.value = '';
    });

    $('adminBgResetBtn').addEventListener('click', async function () {
      if (!AppState.backgroundUrl) { showToast('Đang dùng nền mặc định rồi.'); return; }
      if (!window.confirm('Xóa ảnh nền riêng và quay về nền mặc định?')) return;
      await AppState.clearBackgroundImage();
      await AppState.saveBackgroundSettings(Object.assign({}, BackgroundView.DEFAULTS));
      renderBackgroundAdmin();
      showToast('Đã quay về nền mặc định.');
    });

    $('adminBgFitMode').addEventListener('change', function (e) {
      AppState.saveBackgroundSettings({ fitMode: e.target.value });
    });

    document.querySelectorAll('.bg-position-presets [data-pos]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.dataset.pos.split(',');
        AppState.saveBackgroundSettings({ posX: Number(parts[0]), posY: Number(parts[1]) });
      });
    });

    // Sliders: update the preview live on every drag tick (cheap, local
    // only), but only write to IndexedDB + notify the rest of the app
    // once the user releases the slider — avoids hammering IndexedDB with
    // a write per pixel of drag movement.
    var sliderBindings = [
      ['adminBgPosX', 'posX', 'adminBgPosXValue'],
      ['adminBgPosY', 'posY', 'adminBgPosYValue'],
      ['adminBgDark', 'overlayDark', 'adminBgDarkValue'],
      ['adminBgRed', 'overlayRed', 'adminBgRedValue'],
      ['adminBgGold', 'overlayGold', 'adminBgGoldValue'],
      ['adminBgVignette', 'vignette', 'adminBgVignetteValue']
    ];
    sliderBindings.forEach(function (b) {
      var inputId = b[0], key = b[1], valueId = b[2];
      var el = $(inputId);
      el.addEventListener('input', function (e) {
        $(valueId).textContent = e.target.value + '%';
        var previewSettings = Object.assign({}, AppState.backgroundSettings);
        previewSettings[key] = Number(e.target.value);
        BackgroundView.apply(getAdminBgPreviewTargets(), AppState.backgroundUrl, previewSettings);
      });
      el.addEventListener('change', function (e) {
        var patch = {};
        patch[key] = Number(e.target.value);
        AppState.saveBackgroundSettings(patch);
      });
    });
  }

  // ---------------------------------------------------------------
  // Draw results + export + reset
  // ---------------------------------------------------------------
  function renderResults() {
    var listEl = $('adminResultsList');
    var activeCount = AppState.winners.filter(function (w) { return w.status !== 'yielded'; }).length;
    $('adminResultsCount').textContent = activeCount + ' người đã trúng';
    if (!AppState.winners.length) {
      listEl.innerHTML = '<div class="empty-hint">Chưa quay lượt nào. Kết quả sẽ hiện ở đây.</div>';
      return;
    }
    // Kept as a full audit trail — a yielded row is never deleted, just
    // marked, so admins can see who originally won and gave a prize away.
    var sorted = AppState.winners.slice().sort(function (a, b) { return new Date(b.drawTime) - new Date(a.drawTime); });
    listEl.innerHTML = sorted.map(function (w) {
      var d = new Date(w.drawTime);
      var time = d.toLocaleString('vi-VN');
      var yielded = w.status === 'yielded';
      return '<div class="admin-result-row' + (yielded ? ' is-yielded-row' : '') + '">' +
        '<span>' + escapeHtml(w.prizeNameVN) + '</span>' +
        '<span>' + escapeHtml(w.employeeId) + '</span>' +
        '<b>' + escapeHtml(w.employeeName) + '</b>' +
        '<span>' + escapeHtml(w.department) + '</span>' +
        '<span>' + escapeHtml(time) + '</span>' +
        '<span>' + (yielded ? '<span class="a-tag is-yielded">Đã nhường lại</span>' : '<button type="button" class="result-yield-btn" data-yield-id="' + escapeHtml(w.id) + '" aria-label="Nhường giải của ' + escapeHtml(w.employeeName) + '">Nhường giải</button>') + '</span>' +
        '</div>';
    }).join('');
  }

  // Same rule as the button on the reveal card, still reachable after it was closed.
  async function yieldFromResults(btn) {
    var winner = AppState.winners.find(function (w) { return w.id === btn.dataset.yieldId; });
    if (!winner || winner.status === 'yielded') return;
    var choice = await Workflow.choose({title:'Xác nhận nhường giải',message:winner.employeeName + ' (' + winner.employeeId + ') nhường ' + winner.prizeNameVN + '.\nNgười này sẽ bị loại khỏi tất cả lượt quay tiếp theo. Lịch sử vẫn được giữ. Suất giải được mở lại để quay cho người khác.',choices:[{label:'Hủy',value:null},{label:'Xác nhận nhường',value:'yield',primary:true}]});
    if (choice !== 'yield') return;
    try {
      await AppState.yieldPrize(winner.id);
      showToast('Đã nhường giải. Vào trình chiếu, chọn lại giải này để quay tiếp.');
    } catch (err) { showToast('Chưa thể nhường giải: ' + err.message); }
  }

  function bindResultsExportReset() {
    $('adminResultsList').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-yield-id]');
      if (btn) yieldFromResults(btn);
    });
    $('adminExportBtn').addEventListener('click', function () {
      if (!AppState.winners.length) { showToast('Chưa có kết quả để xuất.'); return; }
      var prizesById = {};
      AppState.prizes.forEach(function (p) { prizesById[p.id] = p; });
      ExportExcel.exportWinnersToExcel(AppState.winners, prizesById, AppState.settings);
      showToast('Đã xuất kết quả kèm chi tiết giải.');
    });

    $('adminResetResultsBtn').addEventListener('click', async function () {
      if (global.isDrawing && global.isDrawing()) {
        showToast('Đang quay. Hãy đợi quay xong rồi xóa kết quả.');
        return;
      }
      if (!window.confirm('Bạn có chắc chắn muốn xóa toàn bộ kết quả trúng thưởng?\nDanh sách nhân viên và giải thưởng sẽ được giữ nguyên.')) return;
      await AppState.resetAllResults();
      showToast('Đã xóa toàn bộ kết quả.');
    });

    $('adminResetAllBtn').addEventListener('click', async function () {
      if (global.isDrawing && global.isDrawing()) {
        showToast('Đang quay. Hãy đợi quay xong rồi xóa toàn bộ dữ liệu.');
        return;
      }
      if (!window.confirm('CẢNH BÁO: Thao tác này sẽ xóa TOÀN BỘ dữ liệu (nhân viên, giải thưởng, kết quả, logo, âm thanh, cài đặt sự kiện).\nBạn có chắc chắn muốn tiếp tục?')) return;
      if (!window.confirm('Xác nhận lần cuối: xóa toàn bộ dữ liệu và không thể khôi phục?')) return;
      await AppState.resetEverything();
      forgetDrafts(EVENT_FIELDS); forgetDrafts(DRIVE_FIELDS);
      fillSettingsForm();
      renderEmployeeAdminList('');
      renderPrizeAdminList();
      renderResults();
      updateAudioStatus();
      renderBackgroundAdmin();
      resetPrizeForm();
      showToast('Đã đặt lại toàn bộ dữ liệu.');
    });
  }

  // ---------------------------------------------------------------
  // Media from Google Drive — Logo / Background / Background music all share the
  // same "bấm nút -> Google Picker -> preview -> confirm" shape (see
  // DriveImport.pickMediaFileFromDrive in js/drive-import.js — same
  // OAuth + Picker mechanism as the Excel import buttons above, just a
  // different mime-type filter). No URL/File ID ever touches the admin;
  // the Picker is Google's own file-browsing UI. One generic binder
  // parameterized per field instead of five near-duplicate handlers.
  // Nothing is ever applied until the admin clicks "Áp dụng" on a
  // successfully previewed file, so cancelling the Picker or picking a
  // bad file always leaves whatever Logo/Background/Audio is currently
  // configured untouched — never a blank or crashed state.
  // ---------------------------------------------------------------
  function bindDrivePickerMedia(opts) {
    var pickBtn = $(opts.pickBtn), errorEl = $(opts.errorEl),
      previewWrap = $(opts.previewWrap), applyBtn = $(opts.applyBtn), cancelBtn = $(opts.cancelBtn),
      warningEl = opts.warningEl ? $(opts.warningEl) : null;
    var pendingBlob = null;

    function resetPreview() {
      pendingBlob = null;
      previewWrap.classList.add('hidden');
      previewWrap.querySelectorAll('img,audio').forEach(function (el) { if (el.pause) el.pause(); if (el.src && el.src.indexOf('blob:') === 0) URL.revokeObjectURL(el.src); el.removeAttribute('src'); });
      if (warningEl) warningEl.classList.add('hidden');
    }

    pickBtn.addEventListener('click', async function () {
      errorEl.textContent = '';
      var s = AppState.settings;
      pickBtn.disabled = true;
      try {
        var result = await DriveImport.pickMediaFileFromDrive(s.googleClientId, s.googleApiKey, opts.pickerOpts);
        if (!result) return; // admin cancelled the Picker — no error, no change
        resetPreview();
        // The Drive API's declared Content-Type is not always reliable
        // (many uploads come back as generic application/octet-stream),
        // so the real judge of "is this actually a usable file" is the
        // <img>/<audio> element itself trying to load the bytes.
        await opts.onPreview(result.blob, warningEl);
        pendingBlob = result.blob;
        previewWrap.classList.remove('hidden');
      } catch (err) {
        errorEl.textContent = err.message;
      } finally {
        pickBtn.disabled = false;
      }
    });

    applyBtn.addEventListener('click', async function () {
      if (!pendingBlob) return;
      applyBtn.disabled = true;
      try {
        await opts.onApply(pendingBlob);
        showToast(opts.appliedMessage);
        resetPreview();
      } catch (err) {
        errorEl.textContent = 'Không thể áp dụng: ' + err.message;
      } finally {
        applyBtn.disabled = false;
      }
    });

    cancelBtn.addEventListener('click', resetPreview);
  }

  var DRIVE_IMAGE_MIME_TYPES = 'image/png,image/jpeg,image/webp';
  var DRIVE_AUDIO_MIME_TYPES = 'audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/ogg,audio/mp4';

  function bindLogoDriveImport() {
    bindDrivePickerMedia({
      pickBtn: 'adminLogoDriveBtn', errorEl: 'adminLogoDriveError',
      previewWrap: 'adminLogoDrivePreviewWrap', applyBtn: 'adminLogoDriveApplyBtn', cancelBtn: 'adminLogoDriveCancelBtn',
      pickerOpts: { mimeTypes: DRIVE_IMAGE_MIME_TYPES, title: 'Chọn Logo từ Google Drive', imagesView: true },
      appliedMessage: 'Đã cập nhật logo từ Google Drive.',
      onPreview: function (blob) {
        return new Promise(function (resolve, reject) {
          var img = $('adminLogoDrivePreviewImg');
          var url = URL.createObjectURL(blob);
          img.onload = function () { resolve(); };
          img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('File này không phải ảnh hợp lệ (cần PNG, JPG hoặc WEBP).')); };
          img.src = url;
        });
      },
      onApply: async function (blob) {
        await AppState.saveLogo(blob);
        fillSettingsForm();
      }
    });
  }

  function bindBackgroundDriveImport() {
    bindDrivePickerMedia({
      pickBtn: 'adminBgDriveBtn', errorEl: 'adminBgDriveError',
      previewWrap: 'adminBgDrivePreviewWrap', applyBtn: 'adminBgDriveApplyBtn', cancelBtn: 'adminBgDriveCancelBtn',
      warningEl: 'adminBgDriveWarning',
      pickerOpts: { mimeTypes: DRIVE_IMAGE_MIME_TYPES, title: 'Chọn ảnh nền từ Google Drive', imagesView: true },
      appliedMessage: 'Đã đổi ảnh nền từ Google Drive.',
      onPreview: function (blob, warningEl) {
        return new Promise(function (resolve, reject) {
          var img = $('adminBgDrivePreviewImg');
          var url = URL.createObjectURL(blob);
          img.onload = function () {
            var ratio = img.naturalWidth / img.naturalHeight;
            var isWide = Math.abs(ratio - 16 / 9) < 0.08;
            if (warningEl) warningEl.classList.toggle('hidden', isWide);
            resolve();
          };
          img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('File này không phải ảnh hợp lệ (cần PNG, JPG hoặc WEBP).')); };
          img.src = url;
        });
      },
      onApply: async function (blob) {
        var processed;
        try {
          // Same downscale-before-save step as the local upload path, so
          // a large Drive photo doesn't bloat IndexedDB any more than a
          // large local upload would.
          processed = await BackgroundView.compressImage(blob, 2560, 0.85);
        } catch (err) {
          throw new Error('Không thể xử lý ảnh: ' + err.message);
        }
        await AppState.saveBackgroundImage(processed);
        renderBackgroundAdmin();
      }
    });
  }

  function bindAudioDriveImports() {
    ['background'].forEach(function (kind) {
      bindDrivePickerMedia({
        pickBtn: 'adminAudioDriveBtn_' + kind,
        errorEl: 'adminAudioDriveError_' + kind,
        previewWrap: 'adminAudioDrivePreviewWrap_' + kind,
        applyBtn: 'adminAudioDriveApplyBtn_' + kind,
        cancelBtn: 'adminAudioDriveCancelBtn_' + kind,
        pickerOpts: { mimeTypes: DRIVE_AUDIO_MIME_TYPES, title: 'Chọn âm thanh từ Google Drive' },
        appliedMessage: 'Đã lưu nhạc nền từ Google Drive.',
        onPreview: function (blob) {
          return new Promise(function (resolve, reject) {
            // preload="none" + no .play() call here — the admin must
            // press the native player's own play button, same autoplay-
            // safe rule the rest of the app follows.
            var player = $('adminAudioDrivePreviewPlayer_' + kind);
            var url = URL.createObjectURL(blob);
            player.onloadedmetadata = function () { resolve(); };
            player.onerror = function () { URL.revokeObjectURL(url); reject(new Error('File này không phải âm thanh hợp lệ hoặc định dạng không được trình duyệt hỗ trợ (cần MP3, WAV hoặc OGG).')); };
            player.preload = 'metadata';
            player.src = url;
            player.load();
          });
        },
        onApply: async function (blob) {
          await AppState.saveBackgroundMusic(blob);
          updateAudioStatus();
        }
      });
    });
  }

  // ---------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async function () {
    // Opened from a folder, Google does not allow Drive: the buttons look unavailable and a click says why.
    if (global.location.protocol === 'file:') document.querySelectorAll('.a-drive').forEach(function (btn) { btn.setAttribute('aria-disabled', 'true'); btn.title = 'Chỉ dùng được khi mở app qua link web'; });
    bindSettingsForm();
    bindDriveConfig();
    bindEmployeeManagement();
    bindPrizeManagement();
    bindPrizeExcelImport();
    bindAudioUploads();
    bindSoundList();
    bindBackgroundAdmin();
    bindLogoDriveImport();
    bindBackgroundDriveImport();
    bindAudioDriveImports();
    bindResultsExportReset();

    function refreshAdminPanel() {
      fillSettingsForm();
      renderEmployeeAdminList($('adminEmployeeSearch').value);
      renderPrizeAdminList();
      renderResults();
      updateAudioStatus();
      renderBackgroundAdmin();
    }
    global.refreshAdminPanel = refreshAdminPanel;

    await AppState.ready;
    refreshAdminPanel();

    // Always stay in sync, even while Live Draw Mode is the active view —
    // winners recorded there must not go stale until the next unrelated
    // state change happens after switching back.
    AppState.onChange(refreshAdminPanel);
  });
})(window);
