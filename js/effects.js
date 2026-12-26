/*
 * effects.js
 * Mai and đào petals on one full-screen canvas: a light drift while waiting
 * and a burst from both sides when a winner is announced. One
 * requestAnimationFrame loop, which stops itself when nothing is left to draw.
 */
(function (global) {
  'use strict';

  var COLORS = ['#ffd21f', '#ffb400', '#ff8fb4', '#ff5f92', '#fff3f6', '#e3203f'];
  var MAX_DPR = 1.5; // enough for soft petals; full retina would only cost frame time
  var canvas, ctx, W = 0, H = 0, unit = 1;
  var petals = [], rafHandle = null, ambientOn = false, nextAmbientAt = 0;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function calm() { return !!(global.Workflow && Workflow.reducedMotion()); }

  function init(canvasEl) {
    canvas = canvasEl; ctx = canvas.getContext('2d');
    resize();
    global.addEventListener('resize', resize);
  }
  function resize() {
    if (!canvas) return;
    var dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
    W = canvas.clientWidth; H = canvas.clientHeight; unit = Math.min(W, H) / 900;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureLoop() {
    if (rafHandle !== null) return;
    var previous = performance.now();
    function frame(now) {
      var steps = Math.min(3, (now - previous) / 16.67); // same speed on 60 and 120 Hz screens
      previous = now;
      step(steps, now);
      rafHandle = ambientOn || petals.length ? requestAnimationFrame(frame) : null;
    }
    rafHandle = requestAnimationFrame(frame);
  }

  function step(k, now) {
    ctx.clearRect(0, 0, W, H);
    if (ambientOn && !calm() && now > nextAmbientAt) {
      nextAmbientAt = now + rand(500, 1100);
      petals.push(petal(rand(0, W), -20, rand(-0.3, 0.3), rand(0.4, 0.9), 0.004));
    }
    for (var i = petals.length - 1; i >= 0; i--) {
      var p = petals[i];
      p.vy += p.gravity * unit * k;
      p.vx *= Math.pow(0.992, k); p.vy *= Math.pow(0.985, k);
      p.x += (p.vx + Math.sin(now / 500 + p.phase) * unit * p.sway) * k;
      p.y += p.vy * k; p.angle += p.spin * k;
      if (p.y > H + 40) { petals.splice(i, 1); continue; }
      draw(p, now);
    }
  }

  function petal(x, y, vx, vy, gravity) {
    return { x: x, y: y, vx: vx * unit, vy: vy * unit, gravity: gravity, sway: gravity > 0.02 ? 1 : 0.5, angle: rand(0, 6), spin: rand(-0.07, 0.07), phase: rand(0, 6), size: rand(9, 20) * unit, color: COLORS[Math.floor(Math.random() * COLORS.length)] };
  }

  function draw(p, now) {
    var s = p.size;
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    ctx.scale(1, 0.45 + 0.55 * Math.abs(Math.cos(now / 420 + p.phase))); // tumbling
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.moveTo(0, s);
    ctx.bezierCurveTo(-s * 1.1, s * 0.2, -s * 0.7, -s, 0, -s * 0.75);
    ctx.bezierCurveTo(s * 0.7, -s, s * 1.1, s * 0.2, 0, s);
    ctx.fill(); ctx.restore();
  }

  function startAmbient() { ambientOn = true; ensureLoop(); }
  function stopAmbient() { ambientOn = false; }
  function petalBurst(count) {
    if (calm()) return;
    for (var i = 0; i < (count || 170); i++) {
      var left = i % 2 === 0;
      petals.push(petal(left ? -10 : W + 10, H * rand(0.45, 0.85), (left ? 1 : -1) * rand(4, 19) * Math.max(0.7, W / H * 0.7), -rand(7, 20), 0.055));
    }
    ensureLoop();
  }
  function clearAll() {
    petals.length = 0;
    if (ctx) ctx.clearRect(0, 0, W, H);
  }

  global.Effects = { init: init, resize: resize, startAmbient: startAmbient, stopAmbient: stopAmbient, petalBurst: petalBurst, clearAll: clearAll };
})(window);
