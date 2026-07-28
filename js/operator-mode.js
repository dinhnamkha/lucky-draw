/*
 * operator-mode.js
 * iPad Operator Mode — a pure UI-layer toggle (body.operator-mode) that
 * css/ipad-operator.css hooks into. Deliberately owns ZERO Lucky Draw
 * logic: every action below (open results, open employee list, shuffle,
 * switch view) just calls the exact same functions/elements the desktop
 * UI already uses (see js/app.js), so Operator Mode can never see, store,
 * or mutate data differently than Desktop Mode — there is only ever one
 * AppState/IndexedDB store, shared by both.
 *
 * Preference storage: localStorage only (a per-device "how does THIS
 * iPad prefer to show Live Draw" UI setting, not event data), separate
 * from AppState's IndexedDB-backed settings which stay fully shared.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'condorDisplayMode'; // 'desktop' | 'operator'

  function $(id) { return document.getElementById(id); }

  // ---------------------------------------------------------------
  // iPad detection — iPadOS 13+ Safari reports a Mac-like User-Agent, so
  // UA sniffing alone misses every modern iPad. Multi-touch capability
  // (real Macs report 0) combined with the Mac platform string is the
  // standard, documented way to tell them apart. Older iPadOS (<13) still
  // says "iPad" directly in the UA, kept as a fallback.
  // ---------------------------------------------------------------
  function isIPad() {
    if (/iPad/.test(navigator.userAgent)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }

  function getStoredMode() {
    try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }
  function setStoredMode(mode) {
    try { localStorage.setItem(STORAGE_KEY, mode); } catch (e) { /* private-browsing or disabled storage — mode still applies for this session */ }
  }

  function applyMode(mode) {
    document.body.classList.toggle('operator-mode', mode === 'operator');
    var deskRadio = $('displayModeDesktop'), opRadio = $('displayModeOperator');
    if (deskRadio) deskRadio.checked = mode !== 'operator';
    if (opRadio) opRadio.checked = mode === 'operator';
  }

  function setMode(mode) {
    setStoredMode(mode);
    applyMode(mode);
  }
  global.OperatorMode = { setMode: setMode, isIPad: isIPad };

  // ---------------------------------------------------------------
  // One-time "detected an iPad" callout — only when no choice has ever
  // been made on this device. Never auto-switches (spec requirement).
  // ---------------------------------------------------------------
  function maybeShowIpadPrompt() {
    if (getStoredMode() !== null) return; // admin already chose, once, ever
    if (!isIPad()) return;
    var prompt = $('ipadModePrompt');
    if (prompt) prompt.classList.remove('hidden');
  }

  // ---------------------------------------------------------------
  // Operator menu popover — same open/close-on-outside-click shape as the
  // existing prize dropdown in app.js, kept independent here since it has
  // no other state to share.
  // ---------------------------------------------------------------
  function closeOperatorMenu() {
    var menu = $('operatorMenu'), btn = $('operatorMenuBtn');
    if (menu) menu.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  function toggleOperatorMenu() {
    var menu = $('operatorMenu'), btn = $('operatorMenuBtn');
    if (!menu) return;
    var opening = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !opening);
    if (btn) btn.setAttribute('aria-expanded', String(opening));
  }

  document.addEventListener('DOMContentLoaded', function () {
    // Apply any previously-stored preference immediately on boot so the
    // correct layout is already active before the admin ever presses
    // START LIVE DRAW — avoids a visible flash of the wrong layout.
    var stored = getStoredMode();
    if (stored === 'operator') applyMode('operator');
    else if (stored === 'desktop') applyMode('desktop');

    maybeShowIpadPrompt();

    var enableBtn = $('ipadPromptEnableBtn'), keepBtn = $('ipadPromptKeepBtn'), prompt = $('ipadModePrompt');
    if (enableBtn) enableBtn.addEventListener('click', function () {
      setMode('operator');
      if (prompt) prompt.classList.add('hidden');
    });
    if (keepBtn) keepBtn.addEventListener('click', function () {
      setMode('desktop');
      if (prompt) prompt.classList.add('hidden');
    });

    var deskRadio = $('displayModeDesktop'), opRadio = $('displayModeOperator');
    if (deskRadio) deskRadio.addEventListener('change', function () { if (deskRadio.checked) setMode('desktop'); });
    if (opRadio) opRadio.addEventListener('change', function () { if (opRadio.checked) setMode('operator'); });

    var menuBtn = $('operatorMenuBtn');
    if (menuBtn) menuBtn.addEventListener('click', function (e) { e.stopPropagation(); toggleOperatorMenu(); });
    document.addEventListener('click', function (e) {
      var menu = $('operatorMenu');
      if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target)) closeOperatorMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.code === 'Escape') closeOperatorMenu();
    });

    // Every item below is a thin proxy to an existing, already-tested
    // action — Operator Mode adds no new Lucky Draw behavior, only a
    // shorter path to behavior that already exists.
    var resultsBtn = $('opMenuResultsBtn');
    if (resultsBtn) resultsBtn.addEventListener('click', function () {
      closeOperatorMenu();
      if (typeof global.openResultsModal === 'function') global.openResultsModal();
    });
    var employeesBtn = $('opMenuEmployeesBtn');
    if (employeesBtn) employeesBtn.addEventListener('click', function () {
      closeOperatorMenu();
      if (typeof global.openEmployeeModal === 'function') global.openEmployeeModal();
    });
    var shuffleProxyBtn = $('opMenuShuffleBtn');
    if (shuffleProxyBtn) shuffleProxyBtn.addEventListener('click', function () {
      closeOperatorMenu();
      var realShuffleBtn = $('shuffleBtn');
      if (realShuffleBtn) realShuffleBtn.click(); // reuses the exact same handler/mid-spin guard as the visible pill
    });
    var switchDesktopBtn = $('opMenuSwitchDesktopBtn');
    if (switchDesktopBtn) switchDesktopBtn.addEventListener('click', function () {
      closeOperatorMenu();
      setMode('desktop');
    });
    var adminBtn = $('opMenuAdminBtn');
    if (adminBtn) adminBtn.addEventListener('click', function () {
      closeOperatorMenu();
      // Spec §U: never let a stray tap during the show land in Admin —
      // require an explicit confirmation, no new account/PIN system needed.
      if (window.confirm('Vào Admin Panel? Bạn sẽ có thể chỉnh sửa dữ liệu (nhân viên, giải thưởng, cài đặt) tại đây.')) {
        if (typeof global.setView === 'function') global.setView('admin');
      }
    });
  });
})(window);
