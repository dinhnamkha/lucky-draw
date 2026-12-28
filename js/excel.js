/*
 * excel.js
 * Reads an employee list out of a .xlsx File the admin selects, using the
 * local xlsx-lite engine (vendor/xlsx-lite.js). Column order in the source
 * file is not assumed — headers are matched by normalized text so files
 * exported from different HR systems still work.
 */
(function (global) {
  'use strict';

  var COMBINING_MARKS_RE = new RegExp(
    '[' + String.fromCharCode(0x0300) + '-' + String.fromCharCode(0x036f) + ']', 'g'
  );
  function stripDiacritics(str) {
    return String(str)
      .normalize('NFD')
      .replace(COMBINING_MARKS_RE, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
      .trim();
  }

  var HEADER_ALIASES = {
    id: ['mnv', 'manhanvien', 'ma nhan vien', 'employee id', 'id', 'msnv', 'ma so nhan vien'],
    name: ['ho va ten', 'ho ten', 'full name', 'name', 'hovaten'],
    // A name split over columns. "Tên" alone also counts as the whole name.
    family: ['ho', 'ho dem', 'ho va dem', 'ho va ten dem', 'ho ten dem', 'ho va chu dem', 'ho lot', 'ho va ten lot', 'last name', 'family name', 'surname'],
    middle: ['dem', 'ten dem', 'chu dem', 'ten lot', 'middle name'],
    given: ['ten', 'first name', 'given name'],
    department: ['bo phan', 'phong ban', 'department', 'dept', 'bophan']
  };

  function matchHeader(cell) {
    var norm = stripDiacritics(cell).replace(/\s+/g, ' ');
    for (var key in HEADER_ALIASES) {
      if (HEADER_ALIASES[key].indexOf(norm) !== -1) return key;
    }
    return null;
  }

  // What Excel shows in a cell whose formula failed. Such a cell holds no data.
  var CELL_ERROR = /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NUM!|NULL!|SPILL!|CALC!|FIELD!|GETTING_DATA)$/;
  function brokenCell(row) { return row.find(function (cell) { return CELL_ERROR.test(cell); }); }
  function cellOf(row, column) {
    var text = column === undefined ? '' : String(row[column] || '').trim();
    return CELL_ERROR.test(text) ? '' : text;
  }
  // Only the first sheet a person sees is read; the admin is told which one.
  function sheetNote(workbook) {
    return 'Đọc sheet "' + workbook.visible[0] + '"' + (workbook.sheetNames.length > 1 ? ', các sheet khác trong file không được đọc.' : '.');
  }

  /**
   * warnings: rows left out. notes: rows kept, but worth a look.
   * @param {File} file
   * @returns {Promise<{employees: Array, errors: string[], warnings: string[], notes: string[], totalRows: number}>}
   */
  async function importEmployeesFromFile(file) {
    var errors = [];
    var warnings = [];

    if (!file) {
      return { employees: [], errors: ['Chưa chọn file Excel.'], warnings: [], totalRows: 0 };
    }
    if (!/\.xlsx$/i.test(file.name)) {
      errors.push('File "' + file.name + '" không phải định dạng .xlsx.');
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var buffer;
    try {
      buffer = await file.arrayBuffer();
    } catch (e) {
      errors.push('Không thể đọc file: ' + e.message);
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var workbook;
    try {
      workbook = global.XLSXLite.read(buffer);
    } catch (e) {
      errors.push('File Excel bị lỗi hoặc không đúng định dạng: ' + e.message);
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }

    if (!workbook.sheetNames.length) {
      errors.push('File Excel không có sheet nào.');
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var rows = workbook.sheets[workbook.visible[0]] || [];
    if (!rows.length) {
      errors.push('Sheet "' + workbook.visible[0] + '" không có dữ liệu.');
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }

    // Find header row: first row where at least 2 of the 3 required columns are recognized.
    // The whole-name column wins; without it the name is put together from its parts.
    var headerRowIdx = -1;
    var colMap = null;
    for (var r = 0; r < Math.min(rows.length, 10); r++) {
      var map = {};
      rows[r].forEach(function (cell, c) {
        var key = matchHeader(cell || '');
        if (key) map[key] = c;
      });
      var parts = map.name !== undefined ? [map.name] : map.given === undefined ? [] : [map.family, map.middle, map.given];
      delete map.family; delete map.middle; delete map.given; delete map.name;
      if (parts.length) map.name = parts;
      if (Object.keys(map).length >= 2) {
        headerRowIdx = r;
        colMap = map;
        break;
      }
    }

    if (headerRowIdx === -1) {
      errors.push('Không tìm thấy dòng tiêu đề với các cột bắt buộc: MNV, Họ và tên, Bộ phận.');
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }
    var missing = ['id', 'name', 'department'].filter(function (k) { return colMap[k] === undefined; });
    if (missing.length) {
      var labels = { id: 'MNV', name: 'Họ và tên', department: 'Bộ phận' };
      errors.push('Thiếu cột bắt buộc: ' + missing.map(function (k) { return labels[k]; }).join(', ') + '.');
      return { employees: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var employees = [], notes = [];
    var seenIds = new Set(), byPerson = new Map(), byCode = new Map();
    var dataRows = rows.slice(headerRowIdx + 1), shownRows = workbook.shown[workbook.visible[0]];

    dataRows.forEach(function (row, i) {
      var id = cellOf(shownRows[headerRowIdx + 1 + i], colMap.id);
      var name = colMap.name.map(function (column) { return cellOf(row, column); }).filter(Boolean).join(' ');
      var department = cellOf(row, colMap.department);
      var rowNum = headerRowIdx + 2 + i;
      var broken = brokenCell([row[colMap.id]].concat(colMap.name.map(function (column) { return row[column]; }), row[colMap.department]));

      if (!id && !name && !department && !broken) return; // blank row, skip silently

      if (!id || !name) {
        if (broken) { warnings.push('Dòng ' + rowNum + ': ô Excel báo lỗi ' + broken + ', đã bỏ qua.'); return; }
        warnings.push('Dòng ' + rowNum + ': thiếu MNV hoặc Họ và tên, đã bỏ qua.');
        return;
      }
      if (seenIds.has(id)) {
        warnings.push('Dòng ' + rowNum + ': MNV "' + id + '" bị trùng, đã bỏ qua.');
        return;
      }
      if (broken) notes.push('Dòng ' + rowNum + ': ô Excel báo lỗi ' + broken + ', phần đó của ' + name + ' để trống.');
      var person = Lottery.personKey(id, name), code = Lottery.looseCode(id);
      if (byPerson.has(person)) {
        warnings.push('Dòng ' + rowNum + ': ' + name + ' có mã "' + id + '", trùng với mã "' + byPerson.get(person) + '" ở trên, đã bỏ qua.');
        return;
      }
      var alike = byCode.get(code);
      if (alike) notes.push('Dòng ' + rowNum + ': mã "' + id + '" gần giống mã "' + alike.id + '" của ' + alike.name + '.');
      seenIds.add(id);
      byPerson.set(person, id);
      if (!alike) byCode.set(code, { id: id, name: name });
      employees.push({
        id: id,
        name: name,
        department: department || 'Chưa phân loại',
        isWinner: false,
        winnerPrizeId: null
      });
    });

    if (!employees.length) {
      errors.push('Không có nhân viên hợp lệ nào được import.');
    }

    return { employees: employees, errors: errors, warnings: warnings, notes: notes, sheet: sheetNote(workbook), totalRows: dataRows.length };
  }

  // ---------------------------------------------------------------
  // Prize import — same engine, different columns: STT / Tên giải /
  // Chi tiết giải / Số lượng. Only .xlsx is supported (our xlsx-lite
  // engine reads the OOXML zip format; legacy binary .xls is a totally
  // different format and isn't parsed).
  // ---------------------------------------------------------------
  var PRIZE_HEADER_ALIASES = {
    order: ['stt', 'so thu tu', 'thu tu', 'order', 'prize order'],
    name: ['ten giai', 'prize name', 'name', 'giai'],
    description: ['chi tiet giai', 'chi tiet', 'mo ta', 'description', 'detail', 'prize description'],
    quantity: ['so luong', 'quantity', 'sl', 'qty']
  };
  function matchPrizeHeader(cell) {
    var norm = stripDiacritics(cell).replace(/\s+/g, ' ');
    for (var key in PRIZE_HEADER_ALIASES) {
      if (PRIZE_HEADER_ALIASES[key].indexOf(norm) !== -1) return key;
    }
    return null;
  }

  /**
   * sheet: which sheet was read, in words.
   * @param {File} file
   * @returns {Promise<{prizes: Array, errors: string[], warnings: string[], totalRows: number}>}
   */
  async function importPrizesFromFile(file) {
    var errors = [];
    var warnings = [];

    if (!file) {
      return { prizes: [], errors: ['Chưa chọn file Excel.'], warnings: [], totalRows: 0 };
    }
    if (!/\.xlsx$/i.test(file.name)) {
      if (/\.xls$/i.test(file.name)) {
        errors.push('File "' + file.name + '" là định dạng .xls cũ, chưa được hỗ trợ. Vui lòng lưu lại dưới dạng .xlsx (File → Save As → Excel Workbook) rồi import lại.');
      } else {
        errors.push('File "' + file.name + '" không phải định dạng .xlsx.');
      }
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var buffer;
    try {
      buffer = await file.arrayBuffer();
    } catch (e) {
      errors.push('Không thể đọc file: ' + e.message);
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var workbook;
    try {
      workbook = global.XLSXLite.read(buffer);
    } catch (e) {
      errors.push('File Excel bị lỗi hoặc không đúng định dạng: ' + e.message);
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }

    if (!workbook.sheetNames.length) {
      errors.push('File Excel không có sheet nào.');
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var rows = workbook.sheets[workbook.visible[0]] || [];
    if (!rows.length) {
      errors.push('Sheet "' + workbook.visible[0] + '" không có dữ liệu.');
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var headerRowIdx = -1;
    var colMap = null;
    for (var r = 0; r < Math.min(rows.length, 10); r++) {
      var map = {};
      rows[r].forEach(function (cell, c) {
        var key = matchPrizeHeader(cell || '');
        if (key) map[key] = c;
      });
      if (Object.keys(map).length >= 2) {
        headerRowIdx = r;
        colMap = map;
        break;
      }
    }

    if (headerRowIdx === -1) {
      errors.push('Không tìm thấy dòng tiêu đề với các cột: Tên giải, Chi tiết giải, Số lượng.');
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }
    var missing = ['name', 'quantity'].filter(function (k) { return colMap[k] === undefined; });
    if (missing.length) {
      var labels = { name: 'Tên giải', quantity: 'Số lượng' };
      errors.push('Thiếu cột bắt buộc: ' + missing.map(function (k) { return labels[k]; }).join(', ') + '.');
      return { prizes: [], errors: errors, warnings: [], totalRows: 0 };
    }

    var prizes = [];
    var dataRows = rows.slice(headerRowIdx + 1);

    dataRows.forEach(function (row, i) {
      var orderRaw = cellOf(row, colMap.order);
      var name = cellOf(row, colMap.name);
      var description = cellOf(row, colMap.description);
      var quantityRaw = String(row[colMap.quantity] || '').trim(); // an error cell is named in the warning below
      var rowNum = headerRowIdx + 2 + i;

      if (!orderRaw && !name && !description && !quantityRaw) return; // blank row, skip silently

      if (!name) {
        warnings.push('Dòng ' + rowNum + ': thiếu Tên giải, đã bỏ qua.');
        return;
      }
      var quantity = Lottery.parseQuantity(quantityRaw);
      if (!quantity) {
        warnings.push('Dòng ' + rowNum + ': "' + name + '" bị bỏ qua vì số lượng "' + quantityRaw + '" không phải số nguyên từ 1 đến ' + Lottery.MAX_QUANTITY + '.');
        return;
      }
      prizes.push({
        nameVN: name,
        nameJP: '',
        description: description,
        quantity: quantity,
        order: prizes.length + 1
      });
    });

    if (!prizes.length) {
      errors.push('Không có giải thưởng hợp lệ nào được import.');
    }

    return { prizes: prizes, errors: errors, warnings: warnings, sheet: sheetNote(workbook), totalRows: dataRows.length };
  }

  global.ExcelImport = {
    importEmployeesFromFile: importEmployeesFromFile,
    importPrizesFromFile: importPrizesFromFile
  };
})(window);
