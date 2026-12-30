/*
 * code-check.js: the "Kiểm tra mã số" screen.
 * Before the draw everybody finds their own code: all codes and names on one screen for the projector,
 * and a box to type a code into, for a tablet at the door. It also prints the list on A4.
 * It only reads AppState: nothing is drawn, changed or saved here.
 */
(function (global) {
  'use strict';
  var REST = 20000, TURN = 9000, HOLD = 30000; // ms: clear the box for the next person, turn the page, wait after somebody turned it
  var root = null, rows = [], fit = null, page = 0, restTimer = null, turnTimer = null;
  var pen = document.createElement('canvas').getContext('2d'), FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';

  function $(id) { return document.getElementById(id); }
  function esc(text) { var d = document.createElement('div'); d.textContent = text == null ? '' : text; return d.innerHTML.replace(/"/g, '&quot;'); }
  function icon(path) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>'; }

  // Everybody on the list, by code. out: why somebody is no longer on the wheel.
  function people() {
    var find = Lottery.resultFinder(AppState.winners);
    return AppState.employees.map(function (e) {
      var w = e.isWinner ? find(e) : null, out = '';
      if (e.isWinner) out = !w ? 'Đã có kết quả, không quay tiếp' : w.status === 'yielded' ? 'Đã nhường ' + w.prizeNameVN + ', không quay tiếp' : 'Đã trúng ' + w.prizeNameVN;
      return { id: String(e.id), name: String(e.name), place: String(e.department || ''), out: out, won: !!out && !(w && w.status === 'yielded') };
    }).sort(function (a, b) { return a.id.localeCompare(b.id, 'vi', { numeric: true }); });
  }
  function digits(key) { return key.replace(/^\D+/, ''); }
  // What was typed: a whole code (0012, 12 and nv-12 all mean NV012) or a name.
  // found: this person; many: several people; more: only the beginning of a code; none: nobody.
  // A code that is not complete never counts as found: 100 is not 1001.
  function lookup(list, typed) {
    var term = String(typed || '').trim(), key = Lottery.codeKey(term), hits;
    if (!term) return { kind: 'idle', hits: [] };
    hits = list.filter(function (p) { return Lottery.codeKey(p.id) === key; });
    if (!hits.length && /^\d+$/.test(key)) hits = list.filter(function (p) { return digits(Lottery.codeKey(p.id)) === key; });
    if (!hits.length) {
      var names = Lottery.searchEmployees(list.map(function (p) { return { id: '', name: p.name, department: '', row: p }; }), term).map(function (n) { return n.row; });
      var shape = key.indexOf('-') === -1 ? Lottery.looseCode : Lottery.codeKey, part = shape(term); // 11-1 is not a piece of 1-11
      if (!names.length) {
        hits = part ? list.filter(function (p) { return shape(p.id).indexOf(part) !== -1; }) : [];
        return { kind: hits.length ? 'more' : 'none', hits: hits };
      }
      hits = names;
    }
    return { kind: hits.length === 1 ? 'found' : 'many', hits: hits };
  }

  function answer(found, term) {
    var p = found.hits[0], who = p && '<span>' + esc(p.id) + ' ' + esc(p.name) + (p.place ? ', ' + esc(p.place) : '') + '</span>';
    if (found.kind === 'found') return p.out ? { look: 'out', html: '<b>' + esc(p.out) + '</b>' + who } : { look: 'in', html: '<b>Có trong vòng quay</b>' + who };
    if (found.kind === 'many') return { look: 'some', html: '<b>Có ' + found.hits.length + ' người khớp</b><span>Xem các tên được tô vàng</span>' };
    if (found.kind === 'more') return { look: 'some', html: '<b>Gõ đầy đủ mã số</b><span>Có ' + found.hits.length + ' mã chứa “' + esc(term) + '”</span>' };
    if (found.kind === 'none') return { look: 'none', html: '<b>Không có trong danh sách</b><span>Hãy báo ban tổ chức: “' + esc(term) + '”</span>' };
    return { look: '', html: '<span>Tìm mã số của bạn bên dưới, hoặc gõ mã để kiểm tra</span>' };
  }

  /* ---------- the list ---------- */
  function widths(font, texts) {
    pen.font = font + ' 100px ' + FONT;
    return texts.map(function (text) { return pen.measureText ? pen.measureText(text).width / 100 : text.length * 0.6; });
  }
  // The largest letters that show everybody at once. Too small to read then: several pages. A phone scrolls.
  function layList() {
    var list = $('codeCheckList'), W = list.clientWidth, H = list.clientHeight, u = parseFloat(getComputedStyle(root).fontSize) || 10, n = rows.length;
    var code = Math.max.apply(null, widths('800', rows.map(function (p) { return p.id; }))) + 0.8, names = widths('600', rows.map(function (p) { return p.name; }));
    function needs(from, to) { return code + 2 + Math.max.apply(null, names.slice(from, to)); } // width of these people in one column, in letters
    var em = needs(0, n), small = Math.max(13, global.innerWidth > 1200 ? 1.05 * u : 0), best = { size: 0 }, scroll = W < 620 || H < 230;
    for (var cols = 1; cols <= 9 && !scroll; cols++) {
      var tall = Math.ceil(n / cols), wide = 0;
      for (var from = 0; from < n; from += tall) wide += needs(from, from + tall);
      var size = Math.min(W / wide, H / tall / 1.5, 2.3 * u);
      if (size > best.size) best = { size: size, cols: Math.ceil(n / tall), rows: tall };
    }
    if (scroll) { best.size = Math.min(17, W / em); best.cols = Math.max(1, Math.floor(W / em / best.size)); best.rows = Math.ceil(n / best.cols); }
    else if (best.size < small) { best = { size: Math.min(small, W / em) }; best.cols = Math.max(1, Math.floor(W / em / best.size)); best.rows = Math.max(1, Math.floor(H / best.size / 1.5)); }
    best.per = best.cols * best.rows || n; best.pages = scroll ? 1 : Math.max(1, Math.ceil(n / best.per)); best.scroll = scroll;
    list.classList.toggle('is-scroll', scroll); list.style.fontSize = best.size.toFixed(2) + 'px';
    list.style.setProperty('--code', code.toFixed(2) + 'em'); list.style.setProperty('--cols', best.cols); list.style.setProperty('--rows', best.rows);
    list.style.setProperty('--row', scroll ? '2.1em' : Math.min(H / best.rows, best.size * 2.1).toFixed(2) + 'px');
    fit = best; fit.H = H;
  }
  function showPage(to) {
    page = (to + fit.pages) % fit.pages;
    var found = lookup(rows, $('codeCheckInput').value), marked = new Set(found.kind === 'idle' ? [] : found.hits), list = $('codeCheckList');
    list.classList.toggle('is-searching', marked.size > 0);
    list.innerHTML = rows.slice(page * fit.per, (page + 1) * fit.per).map(function (p) {
      return '<li class="' + (p.out ? 'is-out' : '') + (marked.has(p) ? ' is-hit' : '') + '"><b>' + esc(p.id) + '</b><span>' + esc(p.name) + (p.out ? '<i class="code-check-sr">, ' + esc(p.out) + '</i>' : '') + '</span></li>';
    }).join('');
    $('codeCheckPages').hidden = fit.pages < 2; $('codeCheckPage').textContent = 'Trang ' + (page + 1) + '/' + fit.pages;
  }
  function turnLater(ms) {
    clearTimeout(turnTimer);
    if (fit.pages > 1) turnTimer = setTimeout(function () { if (!$('codeCheckInput').value.trim()) showPage(page + 1); turnLater(TURN); }, ms);
  }
  function search() {
    var input = $('codeCheckInput'), term = input.value.trim(), found = lookup(rows, term), said = answer(found, term), box = $('codeCheckAnswer');
    if (box.innerHTML !== said.html) { box.className = 'code-check-answer' + (said.look ? ' is-' + said.look : ''); box.innerHTML = said.html; }
    if (Math.abs($('codeCheckList').clientHeight - fit.H) > 2) layList(); // a long name takes a second line
    showPage(found.hits.length && found.kind !== 'more' ? Math.floor(rows.indexOf(found.hits[0]) / fit.per) : page);
    var hit = fit.scroll && found.kind === 'found' && $('codeCheckList').querySelector('.is-hit');
    if (hit) hit.scrollIntoView && hit.scrollIntoView({ block: 'center' });
    clearTimeout(restTimer);
    if (term) restTimer = setTimeout(function () { input.value = ''; if (byTouch()) input.blur(); search(); }, REST);
  }
  function byTouch() { return !!(global.matchMedia && matchMedia('(pointer: coarse)').matches); }

  /* ---------- open, close, print ---------- */
  function open() {
    if (root || global.isDrawing()) return;
    if (!AppState.employees.length) { showToast('Chưa có danh sách nhân viên. Hãy nhập từ Excel ở mục Nhân viên.'); return; }
    rows = people(); page = 0;
    var live = document.body.classList.contains('mode-live'), left = rows.filter(function (p) { return !p.out; }).length, won = rows.filter(function (p) { return p.won; }).length;
    var settings = document.querySelector('.presentation-settings'); if (settings) settings.open = false;
    root = document.createElement('div'); root.id = 'codeCheck'; root.className = 'code-check'; root.dataset.workflowDialog = root.dataset.focusSelf = 'true'; root.setAttribute('aria-labelledby', 'codeCheckTitle');
    root.innerHTML = '<header><div><h2 id="codeCheckTitle">Kiểm tra mã số</h2><p><span class="code-check-in">' + left + ' người trong vòng quay</span>' + (won ? '<span class="code-check-won">' + won + ' người đã trúng giải</span>' : '') + '</p></div><img class="code-check-goat" src="assets/stage/goat.webp" alt="">' +
      '<img class="code-check-logo" src="assets/logo/condor-sign.svg" alt="Condor"></header>' +
      '<div class="code-check-search"><input type="search" id="codeCheckInput" aria-label="Mã số hoặc tên của bạn" placeholder="Gõ mã số của bạn" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done" maxlength="40"' +
      (rows.every(function (p) { return /^\d+$/.test(p.id); }) ? ' inputmode="numeric"' : '') + '><div id="codeCheckAnswer" class="code-check-answer" role="status" aria-live="polite"></div></div>' +
      '<ol id="codeCheckList" class="code-check-list" tabindex="0" aria-label="Danh sách mã số và tên"></ol>' +
      '<footer><div id="codeCheckPages" class="code-check-pill" hidden><button type="button" id="codeCheckPrev" aria-label="Trang trước">' + icon('M15 5l-7 7 7 7') + '</button><span id="codeCheckPage"></span><button type="button" id="codeCheckNext" aria-label="Trang sau">' + icon('M9 5l7 7-7 7') + '</button></div>' +
      '<div class="code-check-pill"><button type="button" id="codeCheckPrint">' + icon('M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z') + 'In danh sách A4</button><button type="button" id="codeCheckClose">' + icon('M6 6l12 12M18 6L6 18') + 'Đóng</button></div></footer>';
    (live ? $('liveDrawView') : document.body).appendChild(root);
    root.addEventListener('cancel-dialog', close);
    $('codeCheckClose').onclick = close; $('codeCheckPrint').onclick = print;
    $('codeCheckPrev').onclick = function () { showPage(page - 1); turnLater(HOLD); }; $('codeCheckNext').onclick = function () { showPage(page + 1); turnLater(HOLD); };
    $('codeCheckInput').addEventListener('input', search);
    // ENTER: the answer is there already. The next code replaces this one; on a tablet the keyboard goes away.
    $('codeCheckInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (byTouch()) this.blur(); else this.select(); } });
    if (live) StageScene.close(); // this screen covers the set
    Workflow.keepAwake(true);
    layList(); search(); turnLater(TURN);
    Workflow.openModal(root);
    if (!byTouch()) $('codeCheckInput').focus(); // on a tablet the keyboard would cover the list
  }
  function close() {
    if (!root) return;
    clearTimeout(restTimer); clearTimeout(turnTimer);
    var gone = root, live = document.body.classList.contains('mode-live'); root = null;
    Workflow.closeModal(gone); gone.remove();
    Workflow.keepAwake(live);
    if (live) StageScene.open();
  }
  // The sheet stays in the page, never on the screen: some browsers report the end of printing too early.
  function print() {
    var sheet = $('codeSheet'), day = new Date(), list = root ? rows : people();
    if (!sheet) { sheet = document.createElement('section'); sheet.id = 'codeSheet'; sheet.setAttribute('aria-hidden', 'true'); document.body.appendChild(sheet); }
    sheet.innerHTML = '<h1>Danh sách tham gia quay thưởng</h1><p>' + (AppState.settings.titleVN ? esc(AppState.settings.titleVN) + ', ' : '') + list.length + ' người, in ngày ' + day.getDate() + '/' + (day.getMonth() + 1) + '/' + day.getFullYear() + '. Không thấy mã của mình, hãy báo ban tổ chức.</p>' +
      '<ol>' + list.map(function (p) { return '<li><b>' + esc(p.id) + '</b><span>' + esc(p.name) + (p.out ? ' <i>(' + esc(p.out.replace(', không quay tiếp', '')) + ')</i>' : '') + '</span><small>' + esc(p.place) + '</small></li>'; }).join('') + '</ol>';
    global.print();
  }
  global.addEventListener('resize', function () {
    if (!root) return;
    var first = page * fit.per; layList(); showPage(Math.floor(first / fit.per)); turnLater(TURN);
  });
  global.CodeCheck = { open: open, close: close, print: print, lookup: lookup };
})(window);
