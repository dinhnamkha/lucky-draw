/*
 * export.js
 * Builds the winners list into a .xlsx via xlsx-lite and triggers a
 * browser download — no server round-trip involved.
 */
(function (global) {
  'use strict';

  var HEADERS = ['Prize', 'Prize VN', 'Prize JP', 'Employee ID', 'Employee Name', 'Department', 'Winner Order', 'Draw Time', 'Status'];

  function formatDrawTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    function pad(n) { return String(n).padStart(2, '0'); }
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function exportWinnersToExcel(winners, prizesById) {
    var rows = [HEADERS];
    winners.forEach(function (w) {
      var prize = prizesById[w.prizeId] || {};
      rows.push([
        prize.nameVN || w.prizeNameVN || '',
        w.prizeNameVN || prize.nameVN || '',
        w.prizeNameJP || prize.nameJP || '',
        w.employeeId,
        w.employeeName,
        w.department,
        String(w.winnerOrder),
        formatDrawTime(w.drawTime),
        w.status === 'yielded' ? 'Đã nhường lại' : 'Đã trao'
      ]);
    });
    global.XLSXLite.downloadWorkbook(rows, 'Lucky_Draw_Result_2027.xlsx', 'Winners');
  }

  function downloadPrizeTemplate() {
    var rows = [
      ['STT', 'Tên giải', 'Chi tiết giải', 'Số lượng'],
      ['1', 'Giải 1', 'Tivi Sony 55 inch 4K', '1'],
      ['2', 'Giải 2', 'Tủ lạnh Panasonic 300L', '1'],
      ['3', 'Giải 3', 'Máy giặt LG 9kg', '2'],
      ['4', 'Giải 4', 'Nồi chiên không dầu Philips', '3'],
      ['5', 'Giải 5', 'Phiếu mua hàng 1.000.000đ', '5']
    ];
    global.XLSXLite.downloadWorkbook(rows, 'Mau_Danh_Sach_Giai_Thuong.xlsx', 'Prizes');
  }

  global.ExportExcel = {
    exportWinnersToExcel: exportWinnersToExcel,
    downloadPrizeTemplate: downloadPrizeTemplate
  };
})(window);
