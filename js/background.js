/*
 * background.js
 * Custom Live Draw background: an uploaded image plus fit/position/overlay
 * settings. `apply()` is the single source of truth for turning those
 * settings into CSS — it drives both the real Live Draw stage and the
 * admin's 16:9 preview, so what the admin sees always matches what airs.
 */
(function (global) {
  'use strict';

  var DEFAULTS = {
    fitMode: 'cover',   // 'cover' | 'contain' | 'center'
    posX: 50,           // 0-100 (%)
    posY: 50,           // 0-100 (%)
    overlayDark: 45,    // 0-80 (%)
    overlayRed: 0,      // 0-50 (%)
    overlayGold: 10,    // 0-30 (%)
    vignette: 35         // 0-100 (%)
  };

  function backgroundSizeFor(fitMode) {
    if (fitMode === 'contain') return 'contain';
    if (fitMode === 'center') return 'auto';
    return 'cover';
  }

  /**
   * targets = { imageEl, darkEl, redEl, goldEl, vignetteEl } — one image
   * layer plus four overlay layers. Works identically whether `targets`
   * belongs to the fullscreen Live Draw stage or the small admin preview
   * box, since every value here is relative to the target's own size.
   */
  function apply(targets, url, settings) {
    var s = Object.assign({}, DEFAULTS, settings || {});
    targets.imageEl.style.backgroundImage = url ? 'url("' + url + '")' : 'none';
    targets.imageEl.style.backgroundSize = backgroundSizeFor(s.fitMode);
    targets.imageEl.style.backgroundPosition = s.posX + '% ' + s.posY + '%';
    targets.imageEl.style.backgroundRepeat = 'no-repeat';
    targets.darkEl.style.opacity = String(s.overlayDark / 100);
    targets.redEl.style.opacity = String(s.overlayRed / 100);
    targets.goldEl.style.opacity = String(s.overlayGold / 100);
    targets.vignetteEl.style.opacity = String(s.vignette / 100);
  }

  /**
   * Downscales an uploaded background image before it ever reaches
   * IndexedDB. Live Draw only ever needs to fill a 16:9 screen (1920x1080
   * up to 3840x2160), so anything larger than maxDim on its long edge is
   * wasted storage and slower to load — this re-encodes through a canvas
   * once at upload time instead. PNGs stay PNG (in case the admin is
   * relying on transparency); everything else becomes JPEG, which is far
   * smaller for a photographic background.
   */
  function compressImage(file, maxDim, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) { reject(new Error('Không đọc được kích thước ảnh.')); return; }
        var scale = Math.min(1, maxDim / Math.max(w, h));
        var outW = Math.max(1, Math.round(w * scale));
        var outH = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, outW, outH);
        var outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob); else reject(new Error('Không thể xử lý ảnh này.'));
        }, outType, quality);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('File ảnh không hợp lệ hoặc bị hỏng.'));
      };
      img.src = url;
    });
  }

  global.BackgroundView = {
    DEFAULTS: DEFAULTS,
    apply: apply,
    compressImage: compressImage
  };
})(window);
