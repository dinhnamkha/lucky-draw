/*
 * drive-import.js
 * Optional, online-only bridge from Google Drive to the exact same Excel
 * import pipeline (excel.js) the local "IMPORT EXCEL" file inputs already
 * use — this module's only job is turning a file the admin picks in
 * Google's own Picker UI into a real `File` object, so nothing downstream
 * needs to know or care where the bytes came from.
 *
 * This is the one deliberate exception to the project's "no external CDN,
 * 100% offline" rule (see CLAUDE.md) — Google's Identity Services and
 * Picker scripts can only be loaded from Google's own servers, and OAuth
 * sign-in requires a live network connection. Both scripts are loaded
 * lazily (only when an admin actually clicks an "Import từ Google Drive"
 * button), so opening index.html locally/offline and using local Excel
 * import is completely unaffected — this file simply never runs.
 */
(function (global) {
  'use strict';

  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var GAPI_SRC = 'https://apis.google.com/js/api.js';
  // drive.file (not drive.readonly): the app only ever gets access to the
  // one file the admin explicitly opens through the Picker, not blanket
  // read access to their whole Drive — the standard, privacy-minded scope
  // for a Picker-only integration.
  var SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var GSHEET_MIME = 'application/vnd.google-apps.spreadsheet';

  var scriptPromises = {};
  function loadScriptOnce(src) {
    if (scriptPromises[src]) return scriptPromises[src];
    scriptPromises[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () {
        delete scriptPromises[src]; // allow retrying on the next click, e.g. once back online
        reject(new Error('Không tải được ' + src + ' — cần kết nối Internet để dùng Import từ Google Drive.'));
      };
      document.head.appendChild(s);
    });
    return scriptPromises[src];
  }

  var pickerApiLoaded = false;
  function ensureGoogleApisLoaded() {
    return Promise.all([loadScriptOnce(GIS_SRC), loadScriptOnce(GAPI_SRC)]).then(function () {
      if (pickerApiLoaded) return;
      return new Promise(function (resolve, reject) {
        global.gapi.load('picker', {
          callback: function () { pickerApiLoaded = true; resolve(); },
          onerror: function () { reject(new Error('Không tải được Google Picker API.')); }
        });
      });
    });
  }

  var tokenClient = null;
  var accessToken = null;
  function getAccessToken(clientId) {
    return new Promise(function (resolve, reject) {
      try {
        tokenClient = global.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          callback: function (resp) {
            if (resp.error) { reject(new Error('Đăng nhập Google thất bại: ' + resp.error)); return; }
            accessToken = resp.access_token;
            resolve(accessToken);
          },
          error_callback: function (err) {
            reject(new Error(err && err.type === 'popup_closed' ? 'Đã hủy đăng nhập Google.' : 'Đăng nhập Google thất bại.'));
          }
        });
      } catch (e) {
        reject(new Error('Client ID không hợp lệ: ' + e.message));
        return;
      }
      // A previously granted token still needs no fresh consent screen;
      // otherwise Google shows its normal account chooser + consent UI.
      tokenClient.requestAccessToken({ prompt: accessToken ? '' : 'consent' });
    });
  }

  function showPicker(apiKey, token) {
    return new Promise(function (resolve, reject) {
      try {
        var view = new global.google.picker.DocsView(global.google.picker.ViewId.DOCS)
          .setMimeTypes(XLSX_MIME + ',' + GSHEET_MIME)
          .setSelectFolderEnabled(false);
        var picker = new global.google.picker.PickerBuilder()
          .setTitle('Chọn file Excel từ Google Drive')
          .addView(view)
          .setOAuthToken(token)
          .setDeveloperKey(apiKey)
          .setCallback(function (data) {
            if (data.action === global.google.picker.Action.PICKED) {
              resolve(data.docs[0]);
            } else if (data.action === global.google.picker.Action.CANCEL) {
              resolve(null);
            }
          })
          .build();
        picker.setVisible(true);
      } catch (e) {
        reject(new Error('API Key không hợp lệ: ' + e.message));
      }
    });
  }

  // Downloads the picked doc's bytes and wraps them in a real File object —
  // native Google Sheets docs have no binary form, so those are asked for
  // an .xlsx export instead of a raw download.
  async function fetchDriveDocAsFile(doc, token) {
    var isGoogleSheet = doc.mimeType === GSHEET_MIME;
    var url = isGoogleSheet
      ? 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(doc.id) + '/export?mimeType=' + encodeURIComponent(XLSX_MIME)
      : 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(doc.id) + '?alt=media';
    var res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('Không tải được file từ Google Drive (HTTP ' + res.status + ').');
    var blob = await res.blob();
    var name = (doc.name || 'drive-file').replace(/\.xlsx$/i, '') + '.xlsx';
    return new File([blob], name, { type: XLSX_MIME });
  }

  /**
   * Opens Google sign-in (if needed) then the Drive file picker, and
   * resolves with a `File` ready to hand straight to
   * ExcelImport.importEmployeesFromFile()/importPrizesFromFile() — exactly
   * as if the admin had chosen it from the local file input. Resolves
   * `null` if the admin cancels the picker; rejects with a
   * Vietnamese-language Error for anything else (offline, bad
   * credentials, popup blocked, etc.) so callers can show it directly in
   * a toast.
   * @param {string} clientId
   * @param {string} apiKey
   * @returns {Promise<File|null>}
   */
  async function pickExcelFileFromDrive(clientId, apiKey) {
    if (!clientId || !apiKey) {
      throw new Error('Chưa cấu hình Google Client ID / API Key — mở mục "⚙ Cấu hình Google Drive" ở phần Danh sách nhân viên.');
    }
    if (!navigator.onLine) {
      throw new Error('Không có kết nối Internet — tính năng Import từ Google Drive cần mạng.');
    }
    await ensureGoogleApisLoaded();
    var token = await getAccessToken(clientId);
    var doc = await showPicker(apiKey, token);
    if (!doc) return null;
    return fetchDriveDocAsFile(doc, token);
  }

  global.DriveImport = { pickExcelFileFromDrive: pickExcelFileFromDrive };
})(window);
