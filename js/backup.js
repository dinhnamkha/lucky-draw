/* Versioned offline JSON backup, including original media bytes. */
(function (global) {
  'use strict';
  var names = ['employees', 'prizes', 'winners', 'settings', 'media'];
  function fail() { throw new Error('Bản sao lưu không hợp lệ hoặc không đúng phiên bản CONDOR.'); }
  function text(value) { return typeof value === 'string' && value.length <= 40000; } // one Excel cell holds up to 32767
  // Deliberately no grouped/repeated regex: that overflows the stack on media above ~3MB.
  function isBase64(value) {
    var end = value.endsWith('==') ? value.length - 2 : value.endsWith('=') ? value.length - 1 : value.length;
    return value.length % 4 === 0 && !/[^A-Za-z0-9+/]/.test(value.slice(0, end));
  }
  function validate(data) {
    if (!data || data.format !== 'condor-event' || data.version !== 1 || !data.stores) fail();
    names.forEach(function (name) {
      var rows = data.stores[name]; if (!Array.isArray(rows) || rows.length > 100000) fail();
      var seen = new Set();
      rows.forEach(function (row) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) fail();
        var key = name === 'settings' || name === 'media' ? row.key : row.id;
        if (!text(key) || !key || seen.has(key)) fail(); seen.add(key);
        if (name === 'employees' && (!text(row.name) || !text(row.department) || typeof row.isWinner !== 'boolean')) fail();
        if (name === 'prizes' && (!text(row.nameVN) || !Number.isSafeInteger(row.quantity) || row.quantity < 1 || !Number.isFinite(row.order) || (row.perDraw !== undefined && !(Number.isInteger(row.perDraw) && row.perDraw >= 1 && row.perDraw <= Lottery.MAX_PER_DRAW)))) fail();
        if (name === 'winners' && (!text(row.employeeId) || !text(row.employeeName) || !text(row.department) || !text(row.prizeId) || !text(row.prizeNameVN) || !Number.isFinite(Date.parse(row.drawTime)) || !['won','yielded'].includes(row.status))) fail();
        if (name === 'settings') {
          if (!['event','liveBackground'].includes(key) || !row.value || typeof row.value !== 'object' || Array.isArray(row.value)) fail();
          if (Object.keys(row.value).some(function (k) { return ['__proto__','prototype','constructor'].includes(k); })) fail();
          if (key === 'event') {
            var allowed = ['companyName','titleVN','titleJP','subtitleVN','subtitleJP','googleClientId','googleApiKey'];
            Object.keys(row.value).forEach(function (k) { if (!allowed.includes(k) || !text(row.value[k])) fail(); });
          } else {
            var ranges = {posX:100,posY:100,overlayDark:80,overlayRed:50,overlayGold:30,vignette:100};
            Object.keys(row.value).forEach(function (k) {
              if (k === 'fitMode') { if (!['cover','contain','center'].includes(row.value[k])) fail(); }
              else if (!(k in ranges) || !Number.isFinite(row.value[k]) || row.value[k] < 0 || row.value[k] > ranges[k]) fail();
            });
          }
        }
        if (name === 'media' && (!['logo','liveBackground','audioBackground','audioCountdown','audioVictory'].includes(key) || !text(row.type) || typeof row.base64 !== 'string' || row.base64.length > 100000000 || !isBase64(row.base64))) fail();
      });
    });
    // History always wins over imported employee flags, including yielded winners.
    var withResult = new Set();
    data.stores.winners.forEach(function (w) { if (withResult.has(w.employeeId)) fail(); withResult.add(w.employeeId); });
    var resultOf = Lottery.resultFinder(data.stores.winners);
    data.stores.employees.forEach(function (employee) {
      var w = resultOf(employee);
      if (w) { employee.isWinner = true; employee.winnerStatus = w.status; employee.winnerPrizeId = w.prizeId; }
      else if (employee.isWinner) fail();
    });
    data.stores.prizes.forEach(function (p) { if (data.stores.winners.filter(function (w) { return w.prizeId === p.id && w.status !== 'yielded'; }).length > p.quantity) fail(); });
    return data.stores;
  }
  function asBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader(); reader.onerror = function () { reject(new Error('Không thể đọc file media.')); };
      reader.onload = function () { resolve(String(reader.result).split(',')[1]); }; reader.readAsDataURL(blob);
    });
  }
  async function encode(stores) {
    var media = await Promise.all(stores.media.map(async function (row) { return {key:row.key, type:row.blob.type, base64:await asBase64(row.blob)}; }));
    return {format:'condor-event', version:1, createdAt:new Date().toISOString(), stores:Object.assign({}, stores, {media:media})};
  }
  function decode(data) {
    var stores = validate(data);
    return Object.assign({}, stores, {media:stores.media.map(function (row) {
      var bytes = atob(row.base64), array = new Uint8Array(bytes.length);
      for (var i = 0; i < bytes.length; i++) array[i] = bytes.charCodeAt(i);
      return {key:row.key, blob:new Blob([array], {type:row.type})};
    })});
  }
  function filename(prefix, extension) {
    var title = (global.AppState && AppState.settings.titleVN || 'CONDOR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi,'d').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,70);
    var now = new Date(), pad = function (v) { return String(v).padStart(2,'0'); };
    return prefix + '_' + title + '_' + now.getFullYear() + pad(now.getMonth()+1) + pad(now.getDate()) + '_' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + extension;
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); },1000);
  }
  global.EventBackup = {validate:validate, encode:encode, decode:decode, filename:filename, download:download};
})(window);
