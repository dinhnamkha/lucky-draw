/*
 * admin.js
 * All Admin Panel UI wiring: event settings, employee import/management,
 * prize CRUD + reorder, audio/logo upload, draw results, export, reset.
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

  var editingPrizeId = null;

  // ---------------------------------------------------------------
  // Event settings
  // ---------------------------------------------------------------
  function fillSettingsForm() {
    var s = AppState.settings;
    $('adminCompanyName').value = s.companyName || '';
    $('adminTitleVN').value = s.titleVN || '';
    $('adminTitleJP').value = s.titleJP || '';
    $('adminSubtitleVN').value = s.subtitleVN || '';
    $('adminSubtitleJP').value = s.subtitleJP || '';
    var preview = $('adminLogoPreview');
    if (AppState.logoUrl) { preview.src = AppState.logoUrl; preview.classList.remove('hidden'); }
    else preview.classList.add('hidden');
    $('adminGoogleClientId').value = s.googleClientId || '';
    $('adminGoogleApiKey').value = s.googleApiKey || '';
  }

  function bindSettingsForm() {
    $('adminSettingsForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      await AppState.saveSettings({
        companyName: $('adminCompanyName').value.trim(),
        titleVN: $('adminTitleVN').value.trim(),
        titleJP: $('adminTitleJP').value.trim(),
        subtitleVN: $('adminSubtitleVN').value.trim(),
        subtitleJP: $('adminSubtitleJP').value.trim()
      });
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
        showToast('File logo quá lớn (tối đa 5MB).');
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
  // employee and prize "Import từ Google Drive" buttons (see
  // js/drive-import.js). Just plain settings persistence, same mechanism
  // as the rest of bindSettingsForm().
  function bindDriveConfig() {
    $('adminGoogleConfigSaveBtn').addEventListener('click', async function () {
      await AppState.saveSettings({
        googleClientId: $('adminGoogleClientId').value.trim(),
        googleApiKey: $('adminGoogleApiKey').value.trim()
      });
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
    countEl.textContent = employees.length + ' nhân viên';
    var filtered = employees;
    if (filterText) {
      var norm = filterText.trim().toLowerCase();
      filtered = employees.filter(function (e) {
        return e.id.toLowerCase().indexOf(norm) !== -1 ||
          e.name.toLowerCase().indexOf(norm) !== -1 ||
          e.department.toLowerCase().indexOf(norm) !== -1;
      });
    }
    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty-hint">' + (employees.length ? 'Không tìm thấy kết quả.' : 'Chưa có nhân viên nào. Hãy import file Excel.') + '</div>';
      return;
    }
    listEl.innerHTML = filtered.map(function (e) {
      var statusLabel = e.isWinner ? (e.winnerStatus === 'yielded' ? '↺ Đã nhường' : '✓ Đã trúng') : '';
      return '<div class="admin-emp-row">' +
        '<span>' + escapeHtml(e.id) + '</span>' +
        '<span>' + escapeHtml(e.name) + '</span>' +
        '<span>' + escapeHtml(e.department) + '</span>' +
        '<span>' + statusLabel + '</span>' +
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
      showToast('Live Draw đang quay — vui lòng đợi quay xong rồi mới import danh sách nhân viên.');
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
      message:result.employees.length + ' dòng hợp lệ · ' + duplicates + ' MNV đã có · ' + result.warnings.length + ' dòng bỏ qua. Hiển thị tối đa 15 dòng.\n' +
        (AppState.winners.length ? 'Đã có kết quả: trạng thái đã trúng/đã nhường sẽ được giữ theo MNV, kể cả khi thay danh sách.' : 'Chọn cách nhập danh sách; Hủy không thay đổi dữ liệu.'),
      rows:result.employees.map(function (e) { return [e.id,e.name,e.department]; }),
      choices:[{label:'Hủy',value:null},{label:'Thêm vào',value:'append'},{label:'Thay thế',value:'replace',primary:true}]
    });
    if (!mode) { summary.textContent='Đã hủy import. Dữ liệu hiện tại được giữ nguyên.'; return; }
    if (global.isDrawing() || AppState.pendingDraw) { showToast('Hãy hoàn tất lượt quay trước khi import.'); return; }

    var addedCount;
    if (mode === 'replace') {
      await AppState.replaceEmployees(result.employees);
      addedCount = result.employees.length;
    } else {
      addedCount = await AppState.appendEmployees(result.employees);
    }

    var msg = 'Đã import thành công ' + addedCount + ' nhân viên.';
    if (result.warnings.length) msg += ' (' + result.warnings.length + ' dòng bị bỏ qua)';
    summary.innerHTML = '<span class="text-success">' + escapeHtml(msg) + '</span>' +
      (result.warnings.length ? '<details><summary>Xem chi tiết cảnh báo</summary>' + result.warnings.map(escapeHtml).join('<br>') + '</details>' : '');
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
        showToast(err.message || 'Import từ Google Drive thất bại.');
      }
    });

    $('adminEmployeeSearch').addEventListener('input', function (e) {
      renderEmployeeAdminList(e.target.value);
    });

    $('adminClearEmployeesBtn').addEventListener('click', async function () {
      if (!AppState.employees.length) return;
      if (global.isDrawing && global.isDrawing()) {
        showToast('Live Draw đang quay — vui lòng đợi quay xong rồi mới xóa danh sách nhân viên.');
        return;
      }
      if (!window.confirm('Xóa danh sách nhân viên hiện tại? Lịch sử kết quả vẫn được giữ.\nHãy sao lưu trước nếu cần phục hồi.\nTổng cộng ' + AppState.employees.length + ' nhân viên khỏi hệ thống?')) return;
      await AppState.clearEmployees();
      renderEmployeeAdminList('');
      showToast('Đã xóa danh sách nhân viên.');
    });
  }

  // ---------------------------------------------------------------
  // Prize management
  // ---------------------------------------------------------------
  function renderPrizeAdminList() {
    var listEl = $('adminPrizeList');
    if (!AppState.prizes.length) {
      listEl.innerHTML = '<div class="empty-hint">Chưa có giải thưởng nào. Hãy thêm giải mới hoặc import từ Excel.</div>';
      return;
    }
    listEl.innerHTML = AppState.prizes.map(function (p, i) {
      var drawn = AppState.getPrizeDrawnCount(p.id);
      return '<div class="admin-prize-row" draggable="true" data-id="' + escapeHtml(p.id) + '">' +
        '<span class="prize-drag-handle" title="Kéo để sắp xếp">⠿</span>' +
        '<span class="prize-order">#' + p.order + '</span>' +
        '<span class="prize-names"><strong>' + escapeHtml(p.nameVN) + '</strong>' + (p.nameJP ? ' <em>(' + escapeHtml(p.nameJP) + ')</em>' : '') +
        (p.description ? '<br><span class="prize-desc-preview">' + escapeHtml(p.description) + '</span>' : '') + '</span>' +
        '<span class="prize-qty">' + drawn + '/' + p.quantity + ' đã quay</span>' +
        '<span class="prize-actions">' +
        '<button type="button" class="btn-icon" data-action="up" ' + (i === 0 ? 'disabled' : '') + '>↑</button>' +
        '<button type="button" class="btn-icon" data-action="down" ' + (i === AppState.prizes.length - 1 ? 'disabled' : '') + '>↓</button>' +
        '<button type="button" class="btn-icon" data-action="edit">Sửa</button>' +
        '<button type="button" class="btn-icon btn-danger" data-action="delete">Xóa</button>' +
        '</span></div>';
    }).join('');
  }

  function resetPrizeForm() {
    editingPrizeId = null;
    $('adminPrizeForm').reset();
    $('adminPrizeSubmitBtn').textContent = '+ THÊM GIẢI';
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

      if (editingPrizeId) {
        var existing = AppState.prizes.find(function (p) { return p.id === editingPrizeId; });
        var drawn = AppState.getPrizeDrawnCount(editingPrizeId);
        if (quantity < drawn) {
          showToast('Giải này đã có ' + drawn + ' người trúng, không thể đặt số lượng nhỏ hơn ' + drawn + '.');
          return;
        }
        existing.nameVN = nameVN;
        existing.nameJP = nameJP;
        existing.description = description;
        existing.quantity = quantity;
        await AppState.updatePrize(existing);
        showToast('Đã cập nhật giải "' + nameVN + '".');
      } else {
        await AppState.addPrize({ nameVN: nameVN, nameJP: nameJP, description: description, quantity: quantity });
        showToast('Đã thêm giải "' + nameVN + '".');
      }
      resetPrizeForm();
      renderPrizeAdminList();
    });

    $('adminPrizeCancelEditBtn').addEventListener('click', resetPrizeForm);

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
        $('adminPrizeSubmitBtn').textContent = 'CẬP NHẬT GIẢI';
        $('adminPrizeNameVN').focus();
      } else if (action === 'delete') {
        if (global.isDrawing && global.isDrawing()) {
          showToast('Live Draw đang quay — vui lòng đợi quay xong rồi mới xóa giải.');
          return;
        }
        var drawn = AppState.getPrizeDrawnCount(id);
        var msg = 'Xóa giải "' + prize.nameVN + '"?';
        if (drawn > 0) msg += '\nGiải này đã có ' + drawn + ' người trúng — lịch sử trúng thưởng vẫn được giữ lại.';
        if (!window.confirm(msg)) return;
        await AppState.deletePrize(id);
        if (editingPrizeId === id) resetPrizeForm();
        renderPrizeAdminList();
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
    var msg = 'Đọc được ' + result.prizes.length + ' giải thưởng từ file.';
    if (result.warnings.length) msg += ' (' + result.warnings.length + ' dòng bị bỏ qua)';
    summary.innerHTML = '<span class="text-success">' + escapeHtml(msg) + '</span>' +
      (result.warnings.length ? '<details><summary>Xem chi tiết cảnh báo</summary>' + result.warnings.map(escapeHtml).join('<br>') + '</details>' : '');

    previewEl.classList.remove('hidden');
    previewEl.innerHTML =
      '<div class="admin-table-head admin-prize-preview-row"><span>#</span><span>Tên giải</span><span>Chi tiết</span><span>SL</span></div>' +
      result.prizes.map(function (p) {
        return '<div class="admin-prize-preview-row">' +
          '<span>' + p.order + '</span>' +
          '<span>' + escapeHtml(p.nameVN) + '</span>' +
          '<span>' + escapeHtml(p.description) + '</span>' +
          '<span>' + p.quantity + '</span></div>';
      }).join('') +
      '<div class="form-actions">' +
      '<button type="button" id="adminPrizeImportConfirmBtn" class="btn btn-primary">Xác nhận import</button>' +
      '<button type="button" id="adminPrizeImportCancelBtn" class="btn btn-outline">Hủy</button>' +
      '</div>';

    $('adminPrizeImportConfirmBtn').addEventListener('click', async function () {
      if (!pendingPrizeImport) return;
      if (global.isDrawing && global.isDrawing()) {
        showToast('Live Draw đang quay — vui lòng đợi quay xong rồi mới import giải thưởng.');
        return;
      }
      var mode = await Workflow.choose({title:'Nhập giải thưởng',message:pendingPrizeImport.length + ' giải hợp lệ. Thêm vào giữ giải hiện tại; Thay thế tạo danh sách mới và vẫn giữ lịch sử kết quả cũ.',choices:[{label:'Hủy',value:null},{label:'Thêm vào',value:'append'},{label:'Thay thế',value:'replace',primary:true}]});
      if (!mode || !pendingPrizeImport) return;
      if (global.isDrawing() || AppState.pendingDraw) { showToast('Hãy hoàn tất lượt quay trước khi import.'); return; }
      var count = mode === 'replace'
        ? await AppState.replacePrizes(pendingPrizeImport)
        : await AppState.appendPrizes(pendingPrizeImport);
      pendingPrizeImport = null;
      previewEl.classList.add('hidden');
      previewEl.innerHTML = '';
      summary.innerHTML = '';
      renderPrizeAdminList();
      showToast('Đã import ' + count + ' giải thưởng.');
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
        showToast(err.message || 'Import từ Google Drive thất bại.');
      }
    });
  }

  // ---------------------------------------------------------------
  // Audio uploads
  // ---------------------------------------------------------------
  function updateAudioStatus() {
    ['background', 'countdown', 'victory'].forEach(function (kind) {
      var el = $('adminAudioStatus_' + kind);
      if (el) el.textContent = AppState.audioMeta[kind] ? '✓ Đã tải lên' : 'Chưa có (dùng âm mặc định)';
    });
  }

  function bindAudioUploads() {
    ['background', 'countdown', 'victory'].forEach(function (kind) {
      $('adminAudioInput_' + kind).addEventListener('change', async function (e) {
        var file = e.target.files[0];
        if (!file) return;
        if (!/^audio\/(mpeg|mp3|wav|wave|ogg|x-wav)$/.test(file.type) && !/\.(mp3|wav|ogg)$/i.test(file.name)) {
          showToast('File âm thanh phải là .mp3, .wav hoặc .ogg');
          e.target.value = '';
          return;
        }
        if (file.size > 15 * 1024 * 1024) {
          showToast('File âm thanh quá lớn (tối đa 15MB) — trình duyệt có thể không lưu được, hãy chọn file nhỏ hơn.');
        }
        try {
          await AppState.saveAudio(kind, file);
          updateAudioStatus();
          showToast('Đã tải lên âm thanh.');
        } catch (err) {
          showToast('Không thể lưu file âm thanh: ' + err.message);
        }
        e.target.value = '';
      });
    });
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
    $('adminBgStatus').textContent = AppState.backgroundUrl ? '✓ Đang dùng background tùy chỉnh' : 'Đang dùng nền Tết mặc định (chưa upload)';
    BackgroundView.apply(getAdminBgPreviewTargets(), AppState.backgroundUrl, s);
  }

  function bindBackgroundAdmin() {
    $('adminBgInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
        showToast('Background phải là file PNG, JPG hoặc WEBP.');
        e.target.value = '';
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        showToast('File background quá lớn (tối đa 8MB).');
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
      showToast('Đã cập nhật background Live Draw.');
      e.target.value = '';
    });

    $('adminBgResetBtn').addEventListener('click', async function () {
      if (!AppState.backgroundUrl) { showToast('Đang dùng nền mặc định rồi.'); return; }
      if (!window.confirm('Xóa background tùy chỉnh và quay về nền Tết mặc định?')) return;
      await AppState.clearBackgroundImage();
      await AppState.saveBackgroundSettings(Object.assign({}, BackgroundView.DEFAULTS));
      renderBackgroundAdmin();
      showToast('Đã đặt lại về background mặc định.');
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
      listEl.innerHTML = '<div class="empty-hint">Chưa có kết quả quay thưởng.</div>';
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
        '<span>' + escapeHtml(w.employeeName) + (yielded ? ' <em class="yielded-tag">(đã nhường lại)</em>' : ' <button type="button" class="result-yield-btn" data-yield-id="' + escapeHtml(w.id) + '">Nhường giải</button>') + '</span>' +
        '<span>' + escapeHtml(w.department) + '</span>' +
        '<span>' + escapeHtml(time) + '</span>' +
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
      showToast('Đã nhường giải. Vào Live Draw, chọn lại giải này để quay tiếp.');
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
        showToast('Live Draw đang quay — vui lòng đợi quay xong rồi mới reset kết quả.');
        return;
      }
      if (!window.confirm('Bạn có chắc chắn muốn xóa toàn bộ kết quả trúng thưởng?\nDanh sách nhân viên và giải thưởng sẽ được giữ nguyên.')) return;
      await AppState.resetAllResults();
      showToast('Đã xóa toàn bộ kết quả.');
    });

    $('adminResetAllBtn').addEventListener('click', async function () {
      if (global.isDrawing && global.isDrawing()) {
        showToast('Live Draw đang quay — vui lòng đợi quay xong rồi mới xóa toàn bộ dữ liệu.');
        return;
      }
      if (!window.confirm('CẢNH BÁO: Thao tác này sẽ xóa TOÀN BỘ dữ liệu (nhân viên, giải thưởng, kết quả, logo, âm thanh, cài đặt sự kiện).\nBạn có chắc chắn muốn tiếp tục?')) return;
      if (!window.confirm('Xác nhận lần cuối: xóa toàn bộ dữ liệu và không thể khôi phục?')) return;
      await AppState.resetEverything();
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
  // Media from Google Drive — Logo / Background / Audio x3 all share the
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
      pickerOpts: { mimeTypes: DRIVE_IMAGE_MIME_TYPES, title: 'Chọn Background từ Google Drive', imagesView: true },
      appliedMessage: 'Đã cập nhật background Live Draw từ Google Drive.',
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
    ['background', 'countdown', 'victory'].forEach(function (kind) {
      bindDrivePickerMedia({
        pickBtn: 'adminAudioDriveBtn_' + kind,
        errorEl: 'adminAudioDriveError_' + kind,
        previewWrap: 'adminAudioDrivePreviewWrap_' + kind,
        applyBtn: 'adminAudioDriveApplyBtn_' + kind,
        cancelBtn: 'adminAudioDriveCancelBtn_' + kind,
        pickerOpts: { mimeTypes: DRIVE_AUDIO_MIME_TYPES, title: 'Chọn âm thanh từ Google Drive' },
        appliedMessage: 'Đã cập nhật âm thanh từ Google Drive.',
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
          await AppState.saveAudio(kind, blob);
          updateAudioStatus();
        }
      });
    });
  }

  // ---------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async function () {
    bindSettingsForm();
    bindDriveConfig();
    bindEmployeeManagement();
    bindPrizeManagement();
    bindPrizeExcelImport();
    bindAudioUploads();
    bindBackgroundAdmin();
    bindLogoDriveImport();
    bindBackgroundDriveImport();
    bindAudioDriveImports();
    bindResultsExportReset();

    function refreshAdminPanel() {
      if (!document.activeElement || !document.activeElement.closest('#adminSettingsForm, .drive-config')) fillSettingsForm();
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
