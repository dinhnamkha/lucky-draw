/* Shared accessible dialogs and presentation preferences. No event data lives here. */
(function (global) {
  'use strict';
  var previousFocus = new WeakMap();
  function focusable(root) {
    return Array.from(root.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), a[href], summary, [tabindex="0"]')).filter(function (el) { return el.getClientRects().length; });
  }
  function openModal(root) {
    previousFocus.set(root, document.activeElement);
    root.classList.remove('hidden');
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.tabIndex = -1;
    (focusable(root)[0] || root).focus();
  }
  function closeModal(root) {
    root.classList.add('hidden');
    var previous = previousFocus.get(root);
    if (previous && previous.isConnected) previous.focus();
  }
  document.addEventListener('keydown', function (e) {
    var dialogs = Array.from(document.querySelectorAll('[role=dialog]:not(.hidden)')).filter(function (el) { return el.getClientRects().length; });
    var root = dialogs[dialogs.length - 1];
    if (!root) return;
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
    e.stopPropagation();
  }, true);
  function choose(options) {
    return new Promise(function (resolve) {
      var root = document.createElement('div'); root.className = 'workflow-dialog'; root.dataset.workflowDialog = 'true';
      var card = document.createElement('div'); card.className = 'workflow-dialog-card';
      var title = document.createElement('h2'); title.textContent = options.title; title.id = 'workflowDialogTitle';
      var description = document.createElement('p'); description.textContent = options.message;
      var actions = document.createElement('div'); actions.className = 'form-actions';
      root.setAttribute('aria-labelledby', title.id);
      card.append(title, description);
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
  function reducedMotion() {
    return document.body.classList.contains('reduce-motion') || !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  global.Workflow = { openModal: openModal, closeModal: closeModal, choose: choose, reducedMotion: reducedMotion };
})(window);
