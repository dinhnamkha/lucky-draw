/*
 * admin.js
 * All Admin Panel UI wiring: event settings, employee import/management,
 * prize CRUD + reorder, music/background upload, draw results, export, reset.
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

  var editingPrizeId = null, editingPersonId = null;

  // Says why nothing can be changed right now, before asking the admin to confirm anything.
  function locked() {
    var reason = AppState.lockedReason();
    if (reason) showToast(reason);
    return !!reason;
  }
  // A save that fails must be seen: opened as a file, the page gets no other sign of it.
  async function attempt(failed, work) {
    try { await work(); return true; }
    catch (err) { showToast(failed + ': ' + err.message); return false; }
  }

  // ---------------------------------------------------------------
  // Event settings
  // ---------------------------------------------------------------
  // Every change anywhere refreshes this page. A field that differs from what was last filled in
  // holds text the admin typed but has not saved yet, so a refresh leaves it alone.
  var EVENT_FIELDS = { adminTitleVN: 'titleVN', adminTitleJP: 'titleJP', adminSubtitleVN: 'subtitleVN' };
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
  // Drops what was typed and not saved; the next refresh fills the forms from the stored event.
  global.resetAdminForms = function () { forgetDrafts(EVENT_FIELDS); resetPrizeForm(); resetPersonForm(); };
  function showDraftHint() { $('adminSettingsDraft').classList.toggle('hidden', !Object.keys(EVENT_FIELDS).some(isDraft)); }

  function fillSettingsForm() {
    fillFields(EVENT_FIELDS);
    showDraftHint();
  }

  function bindSettingsForm() {
    $('adminSettingsForm').addEventListener('input', showDraftHint);
    $('adminSettingsForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!(await attempt('Chưa lưu được thông tin', function () {
        return AppState.saveSettings({
          titleVN: $('adminTitleVN').value.trim(),
          titleJP: $('adminTitleJP').value.trim(),
          subtitleVN: $('adminSubtitleVN').value.trim()
        });
      }))) return;
      forgetDrafts(EVENT_FIELDS);
      showToast('Đã lưu thông tin sự kiện.');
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
    var norm = (filterText || '').trim();
    if (norm) filtered = Lottery.searchEmployees(employees, norm);
    countEl.textContent = norm ? 'Tìm thấy ' + filtered.length + '/' + employees.length : employees.length + ' nhân viên';
    var clearBtn = $('adminClearEmployeesBtn');
    clearBtn.disabled = !employees.length;
    $('adminPersonPlaces').innerHTML = Array.from(new Set(employees.map(function (e) { return e.department; }))).sort().map(function (d) { return '<option value="' + escapeHtml(d) + '"></option>'; }).join('');
    if (editingPersonId && !editedPerson()) resetPersonForm(); // replaced, removed or drawn since
    clearBtn.querySelector('span').textContent = employees.length ? 'Xóa cả ' + employees.length + ' nhân viên' : 'Xóa cả danh sách'; // never just the ones found
    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty-hint">' + (employees.length ? 'Không tìm thấy ai. Thử mã nhân viên hoặc một phần tên.' : 'Chưa có nhân viên nào. Bấm Nhập từ Excel, hoặc thêm từng người.') + '</div>';
      return;
    }
    listEl.innerHTML = filtered.map(function (e) {
      return '<div class="admin-emp-row' + (e.id === editingPersonId ? ' is-editing' : '') + '">' +
        '<span>' + escapeHtml(e.id) + '</span>' +
        '<b>' + escapeHtml(e.name) + '</b>' +
        '<span>' + escapeHtml(e.department) + '</span>' +
        '<span>' + (!e.isWinner ? '<button type="button" class="btn btn-outline" data-person="' + escapeHtml(e.id) + '" aria-label="Sửa ' + escapeHtml(e.name) + '">' + icon('edit') + 'Sửa</button>' : e.winnerStatus === 'yielded' ? '<span class="a-tag is-yielded">Đã nhường</span>' : '<span class="a-tag">Đã trúng</span>') + '</span>' +
        '</div>';
    }).join('');
  }

  // ---- one person: added at the door, a name to correct, somebody who does not take part ----
  function editedPerson() { return AppState.employees.find(function (e) { return e.id === editingPersonId && !e.isWinner; }); }
  function typedPerson() {
    function text(id) { return $(id).value.normalize('NFC').replace(/\s+/g, ' ').trim(); }
    // Lists are in capitals as a rule, and phones start with small letters.
    var id = text('adminPersonId'), list = AppState.employees;
    if (list.length && !list.some(function (e) { return e.id !== e.id.toUpperCase(); })) id = id.toUpperCase();
    return { id: id, name: text('adminPersonName'), department: text('adminPersonPlace') };
  }
  function showPersonFormMode() {
    var person = editedPerson();
    $('adminPersonFormTitle').textContent = person ? 'Sửa một người' : 'Thêm một người';
    $('adminPersonSubmitBtn').textContent = person ? 'Lưu thay đổi' : '+ Thêm người';
    $('adminPersonCancelBtn').textContent = person ? 'Hủy sửa' : 'Nhập lại';
    $('adminPersonDanger').classList.toggle('hidden', !person);
  }
  function resetPersonForm() { editingPersonId = null; $('adminPersonForm').reset(); showPersonFormMode(); }
  function personFormChanged() {
    var saved = editedPerson() || { id: '', name: '', department: '' }, typed = typedPerson();
    return typed.id !== saved.id || typed.name !== saved.name || typed.department !== saved.department;
  }
  function personRow(id) {
    var button = Array.from(document.querySelectorAll('#adminEmployeeList [data-person]')).find(function (b) { return b.dataset.person === id; });
    return button && button.closest('.admin-emp-row');
  }
  function showPerson(id) {
    $('adminEmployeeSearch').value = '';
    renderEmployeeAdminList('');
    var row = personRow(id);
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  }
  // What the admin should know before this person goes in. One person twice on the wheel would have twice the chance.
  function personDoubts(person, except) {
    var others = AppState.employees.filter(function (e) { return e !== except; }), doubts = [];
    var won = Lottery.resultFinder(AppState.winners)(person), name = Lottery.personKey('', person.name);
    if (won) doubts.push('Mã ' + won.employeeId + ' của ' + won.employeeName + ' đã có kết quả, nên ' + person.name + ' sẽ không được quay.');
    others.forEach(function (e) {
      if (Lottery.looseCode(e.id) === Lottery.looseCode(person.id)) doubts.push('Mã gần giống: ' + e.id + ' của ' + e.name + '.');
      else if (Lottery.personKey('', e.name) === name) doubts.push('Trùng tên: ' + e.name + ', mã ' + e.id + ', ' + e.department + '.');
    });
    return doubts;
  }
  async function savePerson() {
    if (locked()) return;
    var typed = typedPerson(), old = editedPerson(), key = Lottery.personKey(typed.id, typed.name);
    if (editingPersonId && !old) { resetPersonForm(); showToast('Người này không còn sửa được. Hãy chọn lại trong danh sách.'); return; }
    if (!typed.id || !typed.name) { showToast('Vui lòng nhập mã nhân viên và họ tên.'); $(typed.id ? 'adminPersonName' : 'adminPersonId').focus(); return; }
    typed.department = typed.department || 'Chưa phân loại';
    var same = AppState.employees.find(function (e) { return e !== old && (e.id === typed.id || Lottery.personKey(e.id, e.name) === key); });
    if (same) { showToast('Chưa lưu: mã ' + same.id + ' đã có trong danh sách, tên ' + same.name + '.'); $('adminPersonId').focus(); return; }
    var doubts = old && old.id === typed.id && old.name === typed.name ? [] : personDoubts(typed, old);
    if (doubts.length && !(await Workflow.choose({ title: 'Kiểm tra lại trước khi lưu', message: typed.id + ' ' + typed.name + ', ' + typed.department + '. Nếu là cùng một người, hãy bấm Hủy để người đó không nằm hai lần trên vòng quay.', notes: [{ title: 'Trong danh sách đang có', lines: doubts }], choices: [{ label: 'Hủy', value: null }, { label: old ? 'Vẫn lưu' : 'Vẫn thêm', value: true, primary: true }] }))) return;
    var row;
    if (!(await attempt(old ? 'Chưa lưu được' : 'Chưa thêm được', async function () { row = old ? await AppState.updateEmployee(old.id, typed) : await AppState.addEmployee(typed); }))) return;
    resetPersonForm();
    showPerson(row.id);
    $('adminPersonId').focus();
    showToast((old ? 'Đã lưu ' : 'Đã thêm ') + row.id + ' ' + row.name + (row.isWinner ? '. Người này đã có kết quả nên không được quay.' : ', ' + (old ? 'vòng quay đã cập nhật.' : 'đã có trên vòng quay.')));
  }
  async function editPerson(id) {
    if (id === editingPersonId) { $('adminPersonName').focus(); return; }
    if (personFormChanged() && (await Workflow.choose({ title: 'Phần đang gõ chưa được lưu', message: 'Nếu sửa người khác, phần đang gõ sẽ mất.', choices: [{ label: 'Ở lại', value: null, primary: true }, { label: 'Bỏ phần đang gõ', value: 'drop' }] })) !== 'drop') return;
    resetPersonForm(); editingPersonId = id;
    var person = editedPerson();
    if (!person) { resetPersonForm(); return; }
    $('adminPersonId').value = person.id; $('adminPersonName').value = person.name; $('adminPersonPlace').value = person.department;
    showPersonFormMode();
    renderEmployeeAdminList($('adminEmployeeSearch').value);
    $('adminPersonName').focus();
  }
  function bindPersonForm() {
    $('adminPersonForm').addEventListener('submit', function (e) { e.preventDefault(); savePerson(); });
    $('adminPersonCancelBtn').addEventListener('click', function () {
      var id = editingPersonId; resetPersonForm(); renderEmployeeAdminList($('adminEmployeeSearch').value);
      if (id && personRow(id)) personRow(id).querySelector('button').focus(); else $('adminPersonId').focus();
    });
    $('adminEmployeeList').addEventListener('click', function (e) { var button = e.target.closest('[data-person]'); if (button) editPerson(button.dataset.person); });
    $('adminPersonRemoveBtn').addEventListener('click', async function () {
      var person = editedPerson();
      if (!person || locked()) return;
      if (!window.confirm('Bỏ ' + person.name + ' (' + person.id + ') khỏi danh sách?\nNgười này sẽ không có trên vòng quay.')) return;
      if (!(await attempt('Chưa bỏ được', function () { return AppState.removeEmployee(person.id); }))) return;
      resetPersonForm(); renderEmployeeAdminList($('adminEmployeeSearch').value);
      $('adminPersonId').focus();
      showToast('Đã bỏ ' + person.name + ' khỏi danh sách.');
    });
  }

  function skippedRows(rows, open) {
    return rows.length ? '<details' + (open ? ' open' : '') + '><summary>Xem ' + rows.length + ' dòng bị bỏ qua</summary>' + rows.map(escapeHtml).join('<br>') + '</details>' : '';
  }

  // Compares a file with the list and the results already here, so the admin sees every name in question before choosing.
  //   history: people who are, or may be, someone with a result. leftOut: "Thêm vào" keeps the present name of their code.
  //   alike: "Thêm vào" may put one person in the list twice. dropped: people "Thay thế" takes out.
  function compareWithList(list) {
    var current = AppState.employees, resultOf = Lottery.resultFinder(AppState.winners), found = { history: [], leftOut: [], alike: [], dropped: 0 };
    var byId = new Map(), byLoose = new Map(), wonLoose = new Map(), fileIds = new Set(), filePeople = new Set();
    current.forEach(function (e) { byId.set(e.id, e); byLoose.set(Lottery.looseCode(e.id), e); });
    AppState.winners.forEach(function (w) { wonLoose.set(Lottery.looseCode(w.employeeId), w); });
    var added = new Set(AppState.newEmployees(list));
    list.forEach(function (e) {
      fileIds.add(e.id); filePeople.add(Lottery.personKey(e.id, e.name));
      var won = resultOf(e), here = byId.get(e.id);
      if (won) {
        if (Lottery.personKey(won.employeeId, won.employeeName) !== Lottery.personKey(e.id, e.name)) found.history.push('Mã "' + e.id + '" đã có kết quả với tên ' + won.employeeName + ', nên ' + e.name + ' sẽ không được quay.');
      } else if ((won = wonLoose.get(Lottery.looseCode(e.id)))) {
        found.history.push('Mã "' + e.id + '" của ' + e.name + ' gần giống mã "' + won.employeeId + '" của ' + won.employeeName + ' đã có kết quả. Nếu là một người, hãy ghi đúng mã "' + won.employeeId + '" trong file rồi nhập lại, nếu không người này được quay lần nữa.');
      }
      if (here && here.name.normalize('NFC') !== e.name.normalize('NFC')) found.leftOut.push('Mã "' + e.id + '": đang có ' + here.name + ', file ghi ' + e.name + '.');
      else if (added.has(e) && (here = byLoose.get(Lottery.looseCode(e.id)))) found.alike.push('Mã "' + e.id + '" của ' + e.name + ' gần giống mã "' + here.id + '" của ' + here.name + '.');
    });
    found.added = added.size;
    found.dropped = current.filter(function (e) { return !fileIds.has(e.id) && !filePeople.has(Lottery.personKey(e.id, e.name)); }).length;
    return found;
  }

  async function handleEmployeeExcelFile(file) {
    if (!file) return;
    if (locked()) return;
    var summary = $('adminImportSummary');
    summary.textContent = 'Đang đọc file...';
    var result = await ExcelImport.importEmployeesFromFile(file);

    if (result.errors.length) {
      summary.innerHTML = '<span class="text-error">' + result.errors.map(escapeHtml).join('<br>') + '</span>' + skippedRows(result.warnings || [], true);
      return;
    }

    var total = result.employees.length, found = compareWithList(result.employees), here = AppState.employees.length;
    var mode = await Workflow.choose({
      title:'Xem trước danh sách nhân viên',
      message:(result.sheet ? result.sheet + '\n' : '') + total + ' dòng hợp lệ, ' + (total - found.added) + ' người đã có trong danh sách, ' + result.warnings.length + ' dòng bỏ qua. Bảng dưới hiện tối đa 15 dòng.\n' +
        (here ? 'Thêm vào: thêm ' + found.added + ' người, danh sách có ' + (here + found.added) + ' người.\nThay thế: ' + (found.dropped ? 'bỏ ' + found.dropped + ' người đang có mà file không có, ' : '') + 'danh sách còn ' + total + ' người.\n' : '') +
        (AppState.winners.length ? 'Đã có kết quả quay: người đã trúng hoặc đã nhường không được quay lại, kể cả khi thay danh sách.' : 'Bấm Hủy thì không thay đổi gì.'),
      notes:[
        { title: 'Nên kiểm tra lại', lines: found.history.concat(result.notes || []) },
        { title: 'Nếu chọn Thêm vào, tên trong file của những mã này không được lấy', lines: found.leftOut },
        { title: 'Nếu chọn Thêm vào, một người có thể nằm hai lần trong danh sách', lines: found.alike }
      ],
      rows:result.employees.map(function (e) { return [e.id,e.name,e.department]; }),
      choices:[{label:'Hủy',value:null},{label:'Thêm vào',value:'append',primary:found.dropped > 0 && found.added > 0 && !found.alike.length},{label:'Thay thế',value:'replace',primary:!found.dropped}]
    });
    if (!mode) { summary.textContent='Đã hủy nhập. Dữ liệu hiện tại được giữ nguyên.'; return; }
    var addedCount;
    if (!(await attempt('Chưa nhập được', async function () {
      if (mode === 'replace') { await AppState.replaceEmployees(result.employees); addedCount = result.employees.length; }
      else addedCount = await AppState.appendEmployees(result.employees);
    }))) { summary.textContent = 'Chưa nhập được. Dữ liệu hiện tại được giữ nguyên.'; return; }

    var msg = 'Đã nhập ' + addedCount + ' nhân viên.';
    if (result.warnings.length) msg += ' (' + result.warnings.length + ' dòng bị bỏ qua)';
    var leftOut = mode === 'append' ? found.leftOut : [];
    if (leftOut.length) msg += ' Không lấy ' + leftOut.length + ' tên vì mã đã có người dùng.';
    summary.innerHTML = '<span class="text-success">' + escapeHtml(msg) + '</span>' +
      (leftOut.length ? '<details open><summary>Xem ' + leftOut.length + ' tên không được lấy</summary>' + leftOut.map(escapeHtml).join('<br>') + '</details>' : '') +
      skippedRows(result.warnings);
    showToast(msg);
    renderEmployeeAdminList('');
    $('adminEmployeeSearch').value = '';
  }

  function bindEmployeeManagement() {
    bindPersonForm();
    $('adminImportInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      await handleEmployeeExcelFile(file);
      e.target.value = '';
    });

    $('adminEmployeeSearch').addEventListener('input', function (e) {
      renderEmployeeAdminList(e.target.value);
    });

    $('adminClearEmployeesBtn').addEventListener('click', async function () {
      if (!AppState.employees.length) return;
      if (locked()) return;
      if (!window.confirm('Xóa cả ' + AppState.employees.length + ' nhân viên?\nLịch sử kết quả vẫn được giữ. Hãy sao lưu trước nếu có thể cần lại.')) return;
      if (!(await attempt('Chưa xóa được', function () { return AppState.clearEmployees(); }))) return;
      $('adminImportSummary').textContent = ''; // it told about the list that is gone
      $('adminEmployeeSearch').value = '';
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
        '<span class="prize-names"><b>' + name + '</b>' + (p.nameJP ? ' <i lang="ja">' + escapeHtml(p.nameJP) + '</i>' : '') + (p.description ? '<small>' + escapeHtml(p.description) + '</small>' : '') + (Lottery.perDraw(p) > 1 ? '<small>Mỗi lượt quay ' + Lottery.perDraw(p) + ' người</small>' : '') + '</span>' +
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
  // Something was typed that is not saved yet.
  function prizeFormChanged() {
    var saved = editedPrize() || { nameVN: '', description: '', quantity: 1 };
    return $('adminPrizeNameVN').value.trim() !== saved.nameVN || $('adminPrizeNameJP').value.trim() !== (saved.nameJP || '') ||
      $('adminPrizeDescription').value.trim() !== (saved.description || '') || $('adminPrizeQuantity').value !== String(saved.quantity) || $('adminPrizePerDraw').value !== String(Lottery.perDraw(saved));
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
    // Scrolling the page over this field must not change the number in it.
    ['adminPrizeQuantity', 'adminPrizePerDraw'].forEach(function (id) { $(id).addEventListener('wheel', function () { this.blur(); }, { passive: true }); });
    $('adminPrizeForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (locked()) return;
      var nameVN = $('adminPrizeNameVN').value.trim();
      var nameJP = $('adminPrizeNameJP').value.trim();
      var description = $('adminPrizeDescription').value.trim();
      var quantity = Lottery.parseQuantity($('adminPrizeQuantity').value);
      var perDraw = Lottery.parseQuantity($('adminPrizePerDraw').value);
      if (!nameVN) { showToast('Vui lòng nhập tên giải.'); return; }
      if (!quantity) { showToast('Số suất phải là số nguyên từ 1 đến ' + Lottery.MAX_QUANTITY + '.'); $('adminPrizeQuantity').focus(); return; }
      if (!perDraw || perDraw > Lottery.MAX_PER_DRAW) { showToast('Số người mỗi lượt quay phải là số nguyên từ 1 đến ' + Lottery.MAX_PER_DRAW + '.'); $('adminPrizePerDraw').focus(); return; }

      try {
        if (editingPrizeId) {
          var existing = editedPrize();
          if (!existing) { resetPrizeForm(); showToast('Giải này không còn trong danh sách nên chưa lưu được. Hãy chọn lại giải cần sửa.'); return; }
          var drawn = AppState.getPrizeDrawnCount(editingPrizeId);
          if (quantity < drawn) {
            showToast('Giải này đã có ' + drawn + ' người trúng, không thể đặt số lượng nhỏ hơn ' + drawn + '.');
            return;
          }
          await AppState.updatePrize(Object.assign({}, existing, { nameVN: nameVN, nameJP: nameJP, description: description, quantity: quantity, perDraw: perDraw }));
          showToast('Đã cập nhật giải "' + nameVN + '".');
        } else {
          await AppState.addPrize({ nameVN: nameVN, nameJP: nameJP, description: description, quantity: quantity, perDraw: perDraw });
          showToast('Đã thêm giải "' + nameVN + '".');
        }
      } catch (err) { showToast('Chưa lưu được giải: ' + err.message); return; } // what was typed stays in the form
      leavePrizeForm();
    });

    $('adminPrizeCancelEditBtn').addEventListener('click', leavePrizeForm);
    $('adminPrizeDeleteBtn').addEventListener('click', async function () {
      var prize = editedPrize();
      if (!prize) return;
      if (locked()) return;
      var drawn = AppState.getPrizeDrawnCount(prize.id);
      if (!window.confirm('Xóa giải "' + prize.nameVN + '"?' + (drawn ? '\nGiải này đã có ' + drawn + ' người trúng. Lịch sử trúng thưởng vẫn được giữ lại.' : ''))) return;
      var place = AppState.prizes.indexOf(prize);
      try { await AppState.deletePrize(prize.id); } catch (err) { showToast('Chưa xóa được giải: ' + err.message); return; }
      resetPrizeForm();
      renderPrizeAdminList();
      var next = AppState.prizes[Math.min(place, AppState.prizes.length - 1)];
      if (next) focusPrizeButton(next.id, 'edit'); else $('adminPrizeNameVN').focus();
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
        if (id === editingPrizeId) { $('adminPrizeNameVN').focus(); return; }
        if (prizeFormChanged()) {
          var typed = editedPrize();
          var answer = await Workflow.choose({title:'Phần đang gõ chưa được lưu',message:(typed ? 'Bạn đang sửa dở giải "' + typed.nameVN + '".' : 'Bạn đang thêm dở một giải mới.') + ' Nếu sửa giải "' + prize.nameVN + '" bây giờ, phần đang gõ sẽ bị bỏ.',choices:[{label:'Tiếp tục gõ',value:null,primary:true},{label:'Bỏ và sửa giải kia',value:'drop'}]});
          prize = AppState.prizes.find(function (p) { return p.id === id; });
          if (answer !== 'drop' || !prize) return;
        }
        editingPrizeId = id;
        $('adminPrizeNameVN').value = prize.nameVN;
        $('adminPrizeNameJP').value = prize.nameJP || '';
        $('adminPrizeDescription').value = prize.description || '';
        $('adminPrizeQuantity').value = prize.quantity;
        $('adminPrizePerDraw').value = Lottery.perDraw(prize);
        showPrizeFormMode();
        renderPrizeAdminList();
        $('adminPrizeNameVN').focus();
      } else if (action === 'up' || action === 'down') {
        var ids = AppState.prizes.map(function (p) { return p.id; });
        var idx = ids.indexOf(id);
        var swapWith = action === 'up' ? idx - 1 : idx + 1;
        if (swapWith < 0 || swapWith >= ids.length) return;
        var tmp = ids[idx]; ids[idx] = ids[swapWith]; ids[swapWith] = tmp;
        await attempt('Chưa đổi được thứ tự', function () { return AppState.reorderPrizes(ids); });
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
      await attempt('Chưa đổi được thứ tự', function () { return AppState.reorderPrizes(ids); });
      renderPrizeAdminList();
    });
  }

  // ---------------------------------------------------------------
  // Prize import from Excel (STT | Tên giải | Chi tiết giải | Số lượng)
  // ---------------------------------------------------------------
  var pendingPrizeImport = null;

  async function handlePrizeExcelFile(file) {
    if (!file) return;
    var summary = $('adminPrizeImportSummary');
    var previewEl = $('adminPrizeImportPreview');
    summary.textContent = 'Đang đọc file...';
    previewEl.classList.add('hidden');
    previewEl.innerHTML = '';
    var result = await ExcelImport.importPrizesFromFile(file);

    if (result.errors.length) {
      summary.innerHTML = '<span class="text-error">' + result.errors.map(escapeHtml).join('<br>') + '</span>' + skippedRows(result.warnings || [], true);
      return;
    }

    pendingPrizeImport = result.prizes;
    var msg = result.sheet + ' Có ' + result.prizes.length + ' giải thưởng từ file. Chưa lưu, hãy xem lại bên dưới.';
    if (result.warnings.length) msg += ' (' + result.warnings.length + ' dòng bị bỏ qua)';
    summary.innerHTML = '<span class="text-success">' + escapeHtml(msg) + '</span>' +
      skippedRows(result.warnings, true);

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
      if (locked()) return;
      var mode = await Workflow.choose({title:'Nhập giải thưởng',message:pendingPrizeImport.length + ' giải hợp lệ.\nThêm vào: giữ các giải đang có.\nThay thế: dùng danh sách mới, lịch sử kết quả cũ vẫn được giữ.' + (AppState.winners.length ? '\nĐã có kết quả quay: các giải trong file được tính là giải mới, chưa trao suất nào.' : '') + (editedPrize() ? '\nBạn đang sửa dở giải "' + editedPrize().nameVN + '". Nếu chọn Thay thế, phần sửa này sẽ bị bỏ.' : ''),choices:[{label:'Hủy',value:null},{label:'Thêm vào',value:'append'},{label:'Thay thế',value:'replace',primary:true}]});
      if (!mode || !pendingPrizeImport) return;
      var count;
      if (!(await attempt('Chưa nhập được giải', async function () {
        count = mode === 'replace' ? await AppState.replacePrizes(pendingPrizeImport) : await AppState.appendPrizes(pendingPrizeImport);
      }))) return;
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
  }

  // ---------------------------------------------------------------
  // Background music upload, and the list of draw sounds to listen to
  // ---------------------------------------------------------------
  function updateAudioStatus() {
    $('adminAudioStatus_background').textContent = !AppState.audioMeta.background ? 'Chưa có nhạc nền' : AudioSystem.isMusicBroken() ? 'Nhạc nền không phát được, hãy tải file khác' : 'Đã có nhạc nền';
  }

  function bindAudioUploads() {
    $('adminAudioInput_background').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (locked()) { e.target.value = ''; return; }
      if (!/^audio\/(mpeg|mp3|wav|wave|ogg|x-wav)$/.test(file.type) && !/\.(mp3|wav|ogg)$/i.test(file.name)) {
        showToast('File âm thanh phải là .mp3, .wav hoặc .ogg');
        e.target.value = '';
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        showToast('File âm thanh quá lớn (tối đa 15 MB). Nhạc hiện tại được giữ nguyên.');
        e.target.value = '';
        return;
      }
      if (!(await AudioSystem.canPlay(file))) {
        showToast('Trình duyệt này không phát được file "' + file.name + '". Nhạc hiện tại được giữ nguyên.');
        e.target.value = '';
        return;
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
  // Live Draw Background — image + readability level, reused by both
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
    $('adminBgStatus').textContent = AppState.backgroundUrl ? 'Đang dùng ảnh riêng' : 'Đang dùng nền mặc định';
    $('adminBgOwn').classList.toggle('hidden', !AppState.backgroundUrl); // nothing to adjust on the built-in set
    BackgroundView.apply(getAdminBgPreviewTargets(), AppState.backgroundUrl, s);
  }

  function bindBackgroundAdmin() {
    $('adminBgInput').addEventListener('change', async function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (locked()) { e.target.value = ''; return; }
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
      if (await attempt('Chưa lưu được ảnh nền', function () { return AppState.saveBackgroundImage(processed); })) showToast('Đã đổi ảnh nền sân khấu.');
      renderBackgroundAdmin();
      e.target.value = '';
    });

    $('adminBgResetBtn').addEventListener('click', async function () {
      if (!AppState.backgroundUrl) { showToast('Đang dùng nền mặc định rồi.'); return; }
      if (locked()) return;
      if (!window.confirm('Xóa ảnh nền riêng và quay về nền mặc định?')) return;
      if (await attempt('Chưa đổi được nền', async function () {
        await AppState.clearBackgroundImage();
        await AppState.saveBackgroundSettings(Object.assign({}, BackgroundView.DEFAULTS));
      })) showToast('Đã quay về nền mặc định.');
      renderBackgroundAdmin();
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
    if (!winner || winner.status === 'yielded' || locked()) return;
    var choice = await Workflow.choose({title:'Xác nhận nhường giải',message:yieldNote(winner),choices:[{label:'Hủy',value:null},{label:'Xác nhận nhường',value:'yield',primary:true}]});
    if (choice !== 'yield') return;
    var place = Array.from(document.querySelectorAll('#adminResultsList [data-yield-id]')).findIndex(function (b) { return b.dataset.yieldId === winner.id; });
    try {
      await AppState.yieldPrize(winner.id);
      var left = document.querySelectorAll('#adminResultsList [data-yield-id]'); // the list was drawn again: the keyboard goes on from here
      (left[Math.min(place, left.length - 1)] || $('adminExportBtn')).focus();
      showToast(AppState.canRedraw(winner) ? 'Đã nhường giải. Vào trình chiếu, chọn lại giải này để quay tiếp.' : 'Đã ghi nhận nhường giải. Giải này đã bị xóa nên không có suất để quay bù.');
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
      if (locked()) return;
      if (!window.confirm('Bạn có chắc chắn muốn xóa toàn bộ kết quả trúng thưởng?\nDanh sách nhân viên và giải thưởng sẽ được giữ nguyên.')) return;
      if (await attempt('Chưa xóa được', function () { return AppState.resetAllResults(); })) showToast('Đã xóa toàn bộ kết quả.');
    });

    $('adminResetAllBtn').addEventListener('click', async function () {
      if (locked()) return;
      if (!window.confirm('CẢNH BÁO: Thao tác này sẽ xóa TOÀN BỘ dữ liệu (nhân viên, giải thưởng, kết quả, ảnh nền, nhạc nền, thông tin sự kiện).\nBạn có chắc chắn muốn tiếp tục?')) return;
      if (!window.confirm('Xác nhận lần cuối: xóa toàn bộ dữ liệu và không thể khôi phục?')) return;
      if (!(await attempt('Chưa xóa được', function () { return AppState.resetEverything(); }))) return;
      forgetDrafts(EVENT_FIELDS);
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
  // Boot
  // ---------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', async function () {
    bindSettingsForm();
    bindEmployeeManagement();
    bindPrizeManagement();
    bindPrizeExcelImport();
    bindAudioUploads();
    bindSoundList();
    bindBackgroundAdmin();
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
