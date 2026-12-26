/*
 * stage-2027.js
 * One small interface between the draw sequence (js/app.js) and the picture
 * behind it: the real-time 3D set when the device can run it, otherwise still
 * pictures of the same set. Presentation only, never touches event data.
 */
(function (global) {
  'use strict';
  var SPIN_SIZE = 0.52; // wheel face during a spin, as a share of the screen height: the goat stands above it
  var tried = false, zoomed = false, resetTimer = null, sizeFactor = 1, walkTimer = null, step = 0;
  function $(id) { return document.getElementById(id); }
  function in3d() { return !!(global.Stage3D && Stage3D.ready); }

  /* ---------- opening and closing Live Draw ---------- */
  function open() {
    if (!tried) {
      tried = true;
      var ok = !!(global.Stage3D && Stage3D.init($('stageCanvas'), usePictures));
      document.body.classList.toggle('has-3d', ok);
    }
    if (in3d()) Stage3D.start(); else { Effects.startAmbient(); walk(); }
    fitPrize();
  }
  function close() { stopWalk(); if (in3d()) Stage3D.stop(); Effects.stopAmbient(); }
  // The 3D set stopped working mid-event: the same page carries on with pictures.
  function usePictures() {
    document.body.classList.remove('has-3d');
    var wheel = $('stageWheel'); wheel.style.transform = wheel.style.width = '';
    if (zoomed) { goatAt(2); place(true); } else { Effects.startAmbient(); walk(); }
  }

  /* ---------- picture version: zoom into the digit 0 ---------- */
  function place(instant) {
    var scene = $('stageScene');
    scene.style.transition = 'none'; scene.style.transform = 'none';
    var wheel = $('wheelContainer').getBoundingClientRect(), box = scene.getBoundingClientRect();
    if (!wheel.width) { scene.style.transition = scene.style.transform = ''; return; }
    var x = wheel.left + wheel.width / 2, y = wheel.top + wheel.height / 2;
    var scale = Math.max(1, Math.min(SPIN_SIZE * global.innerHeight, 0.84 * global.innerWidth) * sizeFactor / wheel.width);
    scene.style.transformOrigin = (x - box.left) + 'px ' + (y - box.top) + 'px';
    void scene.offsetWidth; // the zoom must start from the resting position
    if (!instant) scene.style.transition = '';
    scene.style.transform = 'translate(' + (global.innerWidth / 2 - x) + 'px,' + (global.innerHeight * 0.64 - y) + 'px) scale(' + scale.toFixed(3) + ')';
    if (instant) { void scene.offsetWidth; scene.style.transition = ''; }
  }

  // The goat walks 7, 2, 0, 2 and back; js/stage-3d.js does the same in 3D.
  var WALK = [0, 1, 2, 3, 2, 1];
  function goatAt(spot) { $('stageGoat').dataset.spot = document.body.classList.contains('has-custom-bg') ? 'photo' : spot; }
  function walk() { stopWalk(); step = 0; goatAt(0); walkTimer = setInterval(function () { if (!Workflow.reducedMotion()) step = (step + 1) % WALK.length; goatAt(WALK[step]); }, 5000); }
  function stopWalk() { clearInterval(walkTimer); walkTimer = null; }
  function stamp(down) { $('wheelPointer').classList.toggle('is-stamped', down); }

  /* ---------- draw sequence ---------- */
  function spin() { clearTimeout(resetTimer); zoomed = true; if (in3d()) Stage3D.setState('spin'); else { Effects.stopAmbient(); stopWalk(); goatAt(2); stamp(false); place(false); } }
  function tick(strength) { if (in3d()) Stage3D.tick(strength); }
  function land() { if (in3d()) { Stage3D.setState('land'); Stage3D.landed(); } else stamp(true); }
  function win() {
    clearTimeout(resetTimer);
    if (in3d()) { Stage3D.setState('win'); Stage3D.celebrate(); zoomed = false; return; }
    setTimeout(function () { if ($('revealCloseBtn')) Effects.petalBurst(170); }, 500);
    resetTimer = setTimeout(rest, 1000); // once the winner picture covers the scene
  }
  function rest() {
    clearTimeout(resetTimer); zoomed = false; $('stageScene').style.transform = '';
    if (in3d()) Stage3D.setState('idle');
    else { Effects.clearAll(); if (document.body.classList.contains('mode-live')) { Effects.startAmbient(); walk(); } }
  }

  // CSS gives each text block a max-height; long names shrink instead of covering the set.
  function shrinkToFit(block) {
    if (!block || !block.clientHeight) return;
    var room = parseFloat(getComputedStyle(block).maxHeight);
    for (var fit = 1; fit >= 0.34; fit -= 0.06) {
      block.style.setProperty('--fit', fit.toFixed(2));
      var used = 0, wide = false;
      for (var i = 0; i < block.children.length; i++) { used += block.children[i].offsetHeight; wide = wide || block.children[i].scrollWidth > block.clientWidth + 1; }
      if (used <= room && !wide) break;
    }
  }
  function fitPrize() { shrinkToFit($('stagePrize')); }
  function fitWinner() { shrinkToFit(document.querySelector('.reveal-text')); }

  global.addEventListener('resize', function () { if (zoomed && !in3d()) place(true); fitPrize(); fitWinner(); });
  global.StageScene = {
    open: open, close: close, spin: spin, tick: tick, land: land, win: win, rest: rest, fitPrize: fitPrize, fitWinner: fitWinner,
    setSpinSize: function (factor) { sizeFactor = factor; if (global.Stage3D) Stage3D.setSpinSize(factor); if (zoomed && !in3d()) place(true); }
  };
})(window);
