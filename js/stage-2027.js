/*
 * stage-2027.js
 * One small interface between the draw sequence (js/app.js) and the picture
 * behind it: the real-time 3D set when the device can run it, otherwise still
 * pictures of the same set. Presentation only, never touches event data.
 */
(function (global) {
  'use strict';
  var SPIN_SIZE = 0.52; // wheel face during a spin, as a share of the screen height: the goat stands above it
  var SPIN_WIDTH = 0.79; // and at most this share of the width: the red rim around the face needs the rest (js/stage-3d.js uses it too)
  var tried = false, zoomed = false, resetTimer = null, sizeFactor = 1, walkTimer = null, step = 0;
  function $(id) { return document.getElementById(id); }
  function in3d() { return !!(global.Stage3D && Stage3D.ready); }

  /* ---------- framing: the set fills the room between the prize title and the buttons ---------- */
  var room = null, frames = {};
  function layoutName() { var a = global.innerWidth / global.innerHeight; return a > 1.6 ? 'wide' : a > 0.95 ? 'tablet' : 'tall'; }
  function measure() {
    var head = document.querySelector('.s27-head'), bar = document.querySelector('.s27-bar');
    if (head.offsetHeight) room = { top: head.offsetTop + head.offsetHeight + 14, right: head.offsetLeft + head.offsetWidth, bottom: bar.offsetTop, win: bar.offsetTop };
    var note = document.querySelector('.reveal-status'), actions = document.querySelector('.stage-reveal:not(.is-error) .reveal-actions');
    if (room && note && actions) { var text = document.querySelector('.reveal-text'); room.win = Math.min(note.offsetTop, actions.offsetTop) - 8; room.text = text.offsetTop + text.offsetHeight; room.lines = textLines(text); }
    frames = {};
    if (!in3d()) layPictures();
  }
  // Half the width and the lower edge of each block on the winner card, as they are once their entrance has ended.
  function textLines(text) {
    var range = document.createRange();
    return Array.from(text.children).map(function (el) {
      range.selectNodeContents(el);
      var scale = el.getBoundingClientRect().width / el.offsetWidth || 1;
      return { half: (el.matches('.reveal-group') ? el.offsetWidth : range.getBoundingClientRect().width / scale) / 2, bottom: text.offsetTop + el.offsetTop + el.offsetHeight };
    });
  }
  // World height the balloons may reach on the winner card; inner: where they start, left and right of the middle.
  function balloonTop(inner) {
    var f = framing(true), low = 0;
    if (f.balloons === undefined) {
      (room && room.lines || []).forEach(function (line) { if (line.half > inner * f.unit) low = Math.max(low, line.bottom); });
      f.balloons = low ? Stage3D.views[layoutName()].low + (room.win - low - 10) / f.unit : Infinity;
    }
    return f.balloons;
  }
  // Is this place on the screen, in pixels, behind the prize title? free: pixels kept clear around it.
  function behindTitle(px, py, free) { return !!room && px < room.right + free && py < room.top - 14 + free; }
  // Is this place of the 3D set behind the prize title or the winner's name? pad: world units kept free around them. For the fireworks.
  function covered(win, x, y, pad) {
    if (!room) return false;
    var f = framing(win), px = x * f.unit, py = global.innerHeight / 2 - (y - f.y) * f.unit, free = pad * f.unit;
    if (!win) return behindTitle(px + global.innerWidth / 2, py, free);
    return (room.lines || []).some(function (line) { return py < line.bottom + free && Math.abs(px) < line.half + free; });
  }
  // h: world units over the screen height, y: world height at the middle of the screen. js/stage-3d.js asks every frame.
  function framing(win) {
    var key = win ? 'win' : 'idle'; if (frames[key]) return frames[key];
    var v = Stage3D.views[layoutName()], W = global.innerWidth, H = global.innerHeight, r = room || { top: H * 0.27, bottom: H * 0.9, win: H * 0.9 }, floor = win ? r.win : r.bottom;
    var tall = v.top - v.low, unit = win ? Math.min(H / v.h, W / v.minW) : Math.max(1, Math.min((r.bottom - r.top) / tall, W / v.span, r.bottom / (v.sky - v.low)));
    // Winner: step back when a long name needs the height, so the goat's horns stay below it, also when it hops (0.62, js/stage-3d.js). Pictures must still cover the screen.
    if (win && r.text) unit = Math.max(unit * 0.7, in3d() ? 0 : W / v.stillWin[0], in3d() ? 0 : H / (v.stillWin[2] - v.stillWin[1]), Math.min(unit, (r.win - r.text - 6) / ((4.75 + (in3d() ? 0.62 : 0)) * v.hero - v.low)));
    // Lift the set into spare room, but never so far that the logo board leaves the screen.
    var lift = win ? 0 : Math.max(0, Math.min(((r.bottom - r.top) / unit - tall) / 4, r.bottom / unit + v.low - v.sky));
    return (frames[key] = { unit: unit, h: H / unit, y: v.low - (H - floor) / unit + H / unit / 2 - lift });
  }
  function layPictures() {
    var v = Stage3D.views[layoutName()], W = global.innerWidth, H = global.innerHeight;
    function box(win) { var f = framing(win), p = win ? v.stillWin : v.still, w = p[0] * f.unit; return { w: w, x: (W - w) / 2, y: H / 2 - (p[2] - f.y) * f.unit }; }
    var a = box(false), b = box(true), scene = $('stageScene').style, winner = document.querySelector('.s27-winner-picture').style;
    scene.width = a.w + 'px'; scene.left = a.x + 'px'; scene.top = a.y + 'px';
    winner.backgroundSize = b.w + 'px auto'; winner.backgroundPosition = b.x + 'px ' + b.y + 'px';
    // Screens wider than the picture: its sides melt into the colour beside it.
    document.body.classList.toggle('has-side-room', a.w < W - 1 || b.w < W - 1);
    winner.setProperty('--left', b.x + 'px'); winner.setProperty('--wide', b.w + 'px');
  }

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
    layPictures();
    if (zoomed) { goatAt(2); place(true); } else { Effects.startAmbient(); walk(); }
  }

  /* ---------- picture version: zoom into the digit 0 ---------- */
  function place(instant) {
    var scene = $('stageScene');
    scene.style.transition = 'none'; scene.style.transform = 'none';
    var wheel = $('wheelContainer').getBoundingClientRect(), box = scene.getBoundingClientRect();
    if (!wheel.width) { scene.style.transition = scene.style.transform = ''; return; }
    var x = wheel.left + wheel.width / 2, y = wheel.top + wheel.height / 2;
    var scale = Math.max(1, Math.min(SPIN_SIZE * global.innerHeight * sizeFactor, SPIN_WIDTH * global.innerWidth * Math.min(1, sizeFactor)) / wheel.width);
    scene.style.transformOrigin = (x - box.left) + 'px ' + (y - box.top) + 'px';
    void scene.offsetWidth; // the zoom must start from the resting position
    if (!instant) scene.style.transition = '';
    scene.style.transform = 'translate(' + (global.innerWidth / 2 - x) + 'px,' + (global.innerHeight * 0.66 - y) + 'px) scale(' + scale.toFixed(3) + ')';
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
  // Off again to the next person of the same turn.
  function again() { if (in3d()) Stage3D.setState('spin'); else stamp(false); }
  function win() {
    clearTimeout(resetTimer);
    if (in3d()) { Stage3D.setState('win'); Stage3D.celebrate(); zoomed = false; return; }
    setTimeout(function () { if ($('revealCloseBtn')) Effects.petalBurst(170); }, 500);
    resetTimer = setTimeout(function () { rest(true); }, 1000); // once the winner picture covers the scene
  }
  // keepPetals: the winner card is still open and its burst is in the air.
  function rest(keepPetals) {
    clearTimeout(resetTimer); zoomed = false; $('stageScene').style.transform = '';
    if (in3d()) Stage3D.setState('idle');
    else { if (keepPetals !== true) Effects.clearAll(); if (document.body.classList.contains('mode-live')) { Effects.startAmbient(); walk(); } }
  }

  // CSS gives each text block a max-height; long names shrink instead of covering the set.
  function shrinkToFit(block) {
    if (!block || !block.clientHeight) return;
    var room = parseFloat(getComputedStyle(block).maxHeight);
    for (var fit = 1, least = block.querySelector('.reveal-group') ? 0.21 : 0.34; fit >= least; fit -= 0.06) {
      block.style.setProperty('--fit', fit.toFixed(2));
      var used = 0, wide = false;
      for (var i = 0; i < block.children.length; i++) { used += block.children[i].offsetHeight; wide = wide || block.children[i].scrollWidth > block.clientWidth + 1; }
      // The list of several winners: measured by its lines, because their entrance makes them smaller for a moment.
      block.querySelectorAll('.reveal-group').forEach(function (list) { var last = list.lastElementChild; wide = wide || last.offsetLeft + last.offsetWidth > list.offsetLeft + list.offsetWidth + 1; });
      if (used <= room && !wide) break;
    }
  }
  function fitPrize() { shrinkToFit($('stagePrize')); measure(); }
  function fitWinner() {
    // The prize line is cut after a few lines: write it a little smaller before that happens.
    var line = document.querySelector('.reveal-prize-line');
    if (line) for (var size = 1; size >= 0.7; size -= 0.06) { line.style.setProperty('--line', size.toFixed(2)); if (line.scrollHeight <= line.clientHeight + 1) break; }
    shrinkToFit(document.querySelector('.reveal-text')); measure();
  }

  // The summary: as many names side by side as lets all of them be written largest. More than one screen can hold: the list scrolls.
  function fitFinale() {
    var list = document.querySelector('.s27-finale-list');
    if (!list) return;
    function set(cols, fit) { list.style.setProperty('--cols', cols); list.style.setProperty('--fit', fit.toFixed(2)); }
    function fits() { return list.scrollHeight <= list.clientHeight + 1 && list.scrollWidth <= list.clientWidth + 1; }
    var best = { cols: 0, fit: 0.65 };
    for (var cols = 1; cols <= 6; cols++) {
      for (var fit = 1.8; fit > best.fit + 0.01; fit -= 0.05) { set(cols, fit); if (fits()) { best = { cols: cols, fit: fit }; break; } }
    }
    if (!best.cols) { set(1, 0.9); best = { cols: Math.max(1, Math.floor(list.clientWidth / (26 * parseFloat(getComputedStyle(list).fontSize)))), fit: 0.9 }; }
    set(best.cols, best.fit);
  }

  global.addEventListener('resize', function () { fitFinale(); fitPrize(); fitWinner(); if (zoomed && !in3d()) place(true); });
  global.StageScene = {
    SPIN_WIDTH: SPIN_WIDTH, open: open, close: close, spin: spin, tick: tick, land: land, again: again, win: win, rest: rest, framing: framing, balloonTop: balloonTop, covered: covered, behindTitle: behindTitle, fitPrize: fitPrize, fitWinner: fitWinner, fitFinale: fitFinale,
    setSpinSize: function (factor) { sizeFactor = factor; if (global.Stage3D) Stage3D.setSpinSize(factor); if (zoomed && !in3d()) place(true); }
  };
})(window);
