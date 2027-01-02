/* Shared accessible dialogs and presentation preferences. No event data lives here. */
(function (global) {
  'use strict';
  var previousFocus = new WeakMap();
  // Was the last interaction a mouse/touch one? Then focus must not be left on
  // (or returned to) a Live control, where the next SPACE would re-press it.
  var pointerUsed = false;
  document.addEventListener('pointerdown', function () { pointerUsed = true; }, true);
  document.addEventListener('keydown', function () { pointerUsed = false; }, true);
  function isLive() { return document.body.classList.contains('mode-live'); }
  document.addEventListener('click', function () {
    if (!pointerUsed || !isLive()) return;
    setTimeout(function () {
      var el = document.activeElement;
      if (!el || !el.closest || !el.closest('#liveDrawView') || el.closest('[role=dialog]')) return;
      if (el.getAttribute('aria-expanded') === 'true') return; // open dropdown/menu keeps its keyboard control
      if (el.matches('button, summary, input[type=range], input[type=checkbox]')) el.blur();
    }, 0);
  });
  function focusable(root) {
    return Array.from(root.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), a[href], summary, [tabindex="0"]')).filter(function (el) { return el.getClientRects().length; });
  }
  function openModal(root) {
    previousFocus.set(root, pointerUsed && isLive() ? null : document.activeElement);
    root.classList.remove('hidden');
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.tabIndex = -1;
    (root.dataset.focusSelf === 'true' ? root : focusable(root)[0] || root).focus();
  }
  function closeModal(root) {
    root.classList.add('hidden');
    var previous = previousFocus.get(root);
    if (previous && previous.isConnected) previous.focus();
  }
  // A held or repeated SPACE/ENTER must never re-press a Live button, and a
  // freshly revealed winner ignores keys until its data-lock-until has passed.
  function isPressKey(e) { return e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter'; }
  function keysLocked(root) { return Number(root.dataset.lockUntil || 0) > Date.now(); }
  document.addEventListener('keyup', function (e) {
    var card = e.code === 'Space' && document.querySelector('.stage-reveal');
    if (card && keysLocked(card)) e.preventDefault();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.repeat && isPressKey(e) && isLive() && document.activeElement.closest('button,summary')) { e.preventDefault(); e.stopPropagation(); return; }
    var dialogs = Array.from(document.querySelectorAll('[role=dialog]:not(.hidden)')).filter(function (el) { return el.getClientRects().length; });
    var root = dialogs[dialogs.length - 1];
    if (!root) return;
    if (keysLocked(root) && (isPressKey(e) || e.key === 'Escape')) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Tab') {
      var items = focusable(root), first = items[0] || root, last = items[items.length - 1] || root;
      if (!root.contains(document.activeElement) || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
        e.preventDefault(); (e.shiftKey ? last : first).focus();
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (root.dataset.workflowDialog === 'true' || root.id === 'employeeListModal' || root.id === 'resultsListModal') root.dispatchEvent(new Event('cancel-dialog'));
      else if (root.querySelector('#revealCloseBtn')) root.querySelector('#revealCloseBtn').click();
    }
    // Sound, full screen and hiding the tools also work while a winner or the summary is shown.
    if (root.matches('.stage-reveal, .s27-finale') && ['KeyM','KeyF','KeyH'].indexOf(e.code) !== -1) return;
    if (root.matches('.stage-reveal, .unlock-audio-card') && (e.key === 'PageDown' || e.key === 'ArrowRight')) return; // a presenter's next button (js/app.js)
    e.stopPropagation();
  }, true);
  function choose(options) {
    return new Promise(function (resolve) {
      var root = document.createElement('div'); root.className = 'workflow-dialog'; root.dataset.workflowDialog = 'true';
      var card = document.createElement('div'); card.className = 'workflow-dialog-card';
      var title = document.createElement('h2'); title.textContent = options.title; title.id = 'workflowDialogTitle';
      var description = document.createElement('p'); description.textContent = options.message;
      var actions = document.createElement('div'); actions.className = 'form-actions' + (options.people ? ' is-people' : ''); // people: one line for each name
      root.setAttribute('aria-labelledby', title.id);
      card.append(title, description);
      (options.notes || []).forEach(function (note) { // { title, lines, whole }: every line is shown, in a box that scrolls; whole: at full height, the card scrolls instead
        if (!note.lines.length) return;
        var box = document.createElement('div'), heading = document.createElement('b'); box.className = 'import-notes' + (note.whole ? ' is-whole' : ''); if (!note.whole) box.tabIndex = 0;
        heading.textContent = note.title; box.appendChild(heading);
        note.lines.forEach(function (text) { var line = document.createElement('p'); line.textContent = text; box.appendChild(line); });
        card.appendChild(box);
      });
      if (options.rows) {
        var preview = document.createElement('div'); preview.className = 'import-preview-table';
        options.rows.slice(0, 15).forEach(function (row) { var line = document.createElement('p'); line.textContent = row.join(' · '); preview.appendChild(line); });
        card.appendChild(preview);
      }
      function finish(value) { closeModal(root); root.remove(); resolve(value); }
      (options.choices || []).forEach(function (choice) {
        var button = document.createElement('button'); button.type = 'button'; button.className = 'btn ' + (choice.primary ? 'btn-primary' : 'btn-outline'); button.textContent = choice.label;
        button.onclick = function () { finish(choice.value); }; actions.appendChild(button);
      });
      root.addEventListener('cancel-dialog', function () { finish(null); });
      card.appendChild(actions); root.appendChild(card); document.body.appendChild(root); openModal(root);
    });
  }
  // The switch in the presentation settings decides. The device's own setting is where that switch starts (js/workflow-ui.js).
  function reducedMotion() { return document.body.classList.contains('reduce-motion'); }
  // The screen must not go dark while the host talks between two prizes. The browser drops the lock whenever the page is hidden.
  var screenLock = null, awake = false, refused = false;
  async function keepAwake(on) {
    awake = on;
    if (!on) { if (screenLock) screenLock.release(); screenLock = null; return; }
    if (!navigator.wakeLock || screenLock || document.visibilityState !== 'visible') return;
    try {
      var lock = await navigator.wakeLock.request('screen');
      if (!awake || screenLock) { lock.release(); return; }
      screenLock = lock;
      lock.addEventListener('release', function () { if (screenLock === lock) screenLock = null; });
    } catch (error) {
      if (awake && !refused) global.showToast('Máy không cho giữ màn hình luôn sáng, thường do đang tiết kiệm pin. Hãy cắm sạc.');
      refused = true;
    }
  }
  document.addEventListener('visibilitychange', function () { if (awake) keepAwake(true); });
  global.Workflow = { openModal: openModal, closeModal: closeModal, choose: choose, reducedMotion: reducedMotion, keepAwake: keepAwake };
})(window);
