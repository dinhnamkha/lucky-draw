/*
 * effects.js
 * Canvas-based visual effects: ambient gold particles, confetti, fireworks,
 * and a sweeping spotlight beam for the reveal moment. Everything lives on
 * one full-screen canvas driven by a single requestAnimationFrame loop so
 * there is exactly one animation frame handle to cancel — this is what
 * keeps the app from leaking animation loops across repeated draws.
 */
(function (global) {
  'use strict';

  var canvas, ctx;
  var W = 0, H = 0;
  var particles = [];
  var rafHandle = null;
  var ambientOn = false;
  var lastAmbientSpawn = 0;
  var lastAmbientFireworkAt = 0;
  var nextAmbientFireworkDelay = 0;
  var lastPetalSpawn = 0;
  var lastBokehSpawn = 0;
  var nextBokehDelay = 0;
  var reducedMotion = false;

  function updateReducedMotionPreference() {
    reducedMotion = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  updateReducedMotionPreference();
  if (global.matchMedia) {
    var reducedMotionQuery = global.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotionQuery.addEventListener) {
      reducedMotionQuery.addEventListener('change', updateReducedMotionPreference);
    } else if (reducedMotionQuery.addListener) {
      // Safari/older browsers only support the deprecated listener API.
      reducedMotionQuery.addListener(updateReducedMotionPreference);
    }
  }

  function init(canvasEl) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    ensureLoop();
  }

  function resize() {
    if (!canvas) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureLoop() {
    if (rafHandle !== null) return;
    var prevTime = performance.now();
    function frame(t) {
      var dt = Math.min(0.05, (t - prevTime) / 1000);
      prevTime = t;
      step(dt, t);
      if (ambientOn || particles.length) rafHandle = requestAnimationFrame(frame);
      else rafHandle = null;
    }
    rafHandle = requestAnimationFrame(frame);
  }

  function stopLoopIfIdle() {
    if (!ambientOn && particles.length === 0 && rafHandle !== null) {
      cancelAnimationFrame(rafHandle);
      rafHandle = null;
      if (ctx) ctx.clearRect(0, 0, W, H);
    }
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  function step(dt, t) {
    if (!ctx) return;
    reducedMotion = global.Workflow ? Workflow.reducedMotion() : reducedMotion;
    ctx.clearRect(0, 0, W, H);

    // Reduced motion: keep a faint sparkle/bokeh presence but drop the
    // flashing ambient fireworks and cut petal-fall back to a slow drift,
    // per condor-lucky-draw-motion's accessibility section.
    if (ambientOn && t - lastAmbientSpawn > (reducedMotion ? 700 : 140)) {
      lastAmbientSpawn = t;
      spawnAmbientParticle();
    }
    if (ambientOn && !reducedMotion && t - lastAmbientFireworkAt > nextAmbientFireworkDelay) {
      lastAmbientFireworkAt = t;
      nextAmbientFireworkDelay = rand(2200, 4200); // was 5000-9500 — a noticeably livelier idle screen
      spawnAmbientFirework();
    }
    if (ambientOn && t - lastPetalSpawn > (reducedMotion ? 1800 : 380)) { // was 1100 — denser falling-petal rain
      lastPetalSpawn = t;
      spawnAmbientPetal();
      if (!reducedMotion) spawnAmbientPetal();
    }
    if (ambientOn && t - lastBokehSpawn > nextBokehDelay) {
      lastBokehSpawn = t;
      nextBokehDelay = reducedMotion ? rand(5000, 8000) : rand(3000, 5000);
      spawnAmbientBokeh();
    }

    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      updateParticle(p, dt);
      drawParticle(p);
    }

    if (!ambientOn && particles.length === 0) {
      stopLoopIfIdle();
    }
  }

  function spawnAmbientParticle() {
    particles.push({
      kind: 'sparkle',
      x: rand(0, W), y: H + 10,
      vx: rand(-8, 8), vy: rand(-30, -14),
      size: rand(2, 5),
      hue: rand(42, 50),
      life: 0, maxLife: rand(6, 10),
      spin: rand(-1, 1)
    });
  }

  // Mai/đào petals drifting down — opposite direction from the sparkles
  // rising up, which reads as gentle depth rather than everything moving
  // the same way. Mostly gold (mai), occasionally pink (đào).
  function spawnAmbientPetal() {
    var baseX = rand(0, W);
    particles.push({
      kind: 'petal',
      baseX: baseX, x: baseX, y: -10,
      vy: rand(18, 34),
      swayPhase: rand(0, Math.PI * 2), swaySpeed: rand(1.1, 2.0), swayAmp: rand(18, 46),
      size: rand(5, 9),
      hue: Math.random() < 0.7 ? rand(42, 52) : rand(332, 350),
      rot: rand(0, Math.PI * 2), spin: rand(-1.4, 1.4),
      life: 0, maxLife: rand(7, 12)
    });
  }

  // Large, dim, very slow-drifting glow dots for background depth — a
  // second, farther-away layer behind the sharper sparkles.
  function spawnAmbientBokeh() {
    particles.push({
      kind: 'bokeh',
      x: rand(0, W), y: rand(0, H),
      vx: rand(-4, 4), vy: rand(-6, 6),
      size: rand(28, 58),
      hue: rand(36, 50),
      alphaScale: rand(0.12, 0.26),
      life: 0, maxLife: rand(14, 22)
    });
  }

  function updateParticle(p, dt) {
    if (p.kind === 'petal') {
      // Position-driven sine sway (not velocity-integrated) so the drift
      // stays smooth and predictable regardless of frame timing jitter.
      p.y += p.vy * dt;
      p.x = p.baseX + Math.sin(p.life * p.swaySpeed + p.swayPhase) * p.swayAmp;
      p.rot += p.spin * dt;
      return;
    }
    if (p.kind === 'rocket') {
      var t = Math.min(1, p.life / p.maxLife);
      var eased = 1 - Math.pow(1 - t, 2); // decelerating rise, like a real rocket losing thrust
      p.y = p.startY + (p.targetY - p.startY) * eased;
      p.x = p.startX + (p.targetX - p.startX) * eased;
      return;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'confetti') {
      p.vy += 90 * dt;
      p.rot = (p.rot || 0) + p.spin * dt;
    } else if (p.kind === 'firework-particle') {
      p.vy += 60 * dt;
      p.vx *= (1 - 0.6 * dt);
      p.vy *= (1 - 0.3 * dt);
    } else if (p.kind === 'sparkle') {
      p.vy += 2 * dt;
    }
    // 'bokeh' drifts at its spawned constant slow velocity — no extra force.
  }

  function drawParticle(p) {
    var alpha = (1 - p.life / p.maxLife) * (p.alphaScale || 1);
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    if (p.kind === 'confetti') {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
    } else if (p.kind === 'firework-particle') {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'sparkle' || p.kind === 'bokeh') {
      // Bokeh reuses the exact same soft radial-gradient dot as sparkle —
      // just spawned bigger, slower, and dimmer (see spawnAmbientBokeh) —
      // rather than a real blur filter, which would cost far more per frame.
      var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 3);
      g.addColorStop(0, 'hsla(' + p.hue + ',90%,70%,0.9)');
      g.addColorStop(1, 'hsla(' + p.hue + ',90%,60%,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'petal') {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = 'hsl(' + p.hue + ',80%,65%)';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'rocket') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y + 16);
      ctx.stroke();
      ctx.fillStyle = '#fff8dc';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  var GOLD_PALETTE = ['#d4af37', '#f4d160', '#c9a227', '#fff2c2', '#e8c766'];
  var FESTIVE_PALETTE = ['#d4af37', '#f4d160', '#8e0e2c', '#c0142c', '#fff2c2', '#0f6b52'];

  function startAmbient() {
    ambientOn = true;
    lastAmbientFireworkAt = performance.now();
    nextAmbientFireworkDelay = rand(2500, 5000); // first one arrives fairly soon, feels organic
    ensureLoop();
  }
  function stopAmbient() {
    ambientOn = false;
  }

  // A brighter, more frequent firework for the idle "waiting for the next
  // draw" screen — still distinct from the big victory bursts
  // (fireworksBurst/fireworksShow below) and still biased toward the outer
  // thirds of the screen and upper half so it never competes with the
  // wheel sitting in the center, but bigger and more vivid than before so
  // the idle stage reads as festive rather than sparse.
  function spawnAmbientFirework() {
    var side = Math.random() < 0.5 ? rand(0.06, 0.28) : rand(0.72, 0.94);
    var ox = side * W;
    var oy = rand(0.08, 0.42) * H;
    fireworkWithTrail(ox, oy, Math.floor(rand(26, 42)), 0.7);
  }

  function confettiBurst(count) {
    ensureLoop();
    if (global.Workflow && Workflow.reducedMotion()) return;
    count = count || 140;
    for (var i = 0; i < count; i++) {
      particles.push({
        kind: 'confetti',
        x: rand(0, W), y: rand(-40, -10),
        vx: rand(-40, 40), vy: rand(60, 160),
        size: rand(6, 12),
        color: FESTIVE_PALETTE[Math.floor(rand(0, FESTIVE_PALETTE.length))],
        spin: rand(-6, 6),
        life: 0, maxLife: rand(3.5, 5.5)
      });
    }
  }

  // `scale` (default 1) shrinks everything about the burst together —
  // particle size, travel speed, lifetime, and brightness — so a single
  // knob turns a full victory burst into a small, dim ambient one without
  // duplicating this whole function.
  function fireworksBurst(originX, originY, count, scale) {
    ensureLoop();
    if (global.Workflow && Workflow.reducedMotion()) return;
    count = count || 60;
    scale = scale || 1;
    var hueBase = rand(0, 360);
    for (var i = 0; i < count; i++) {
      var angle = rand(0, Math.PI * 2);
      var speed = rand(60, 220) * (0.5 + scale * 0.5);
      particles.push({
        kind: 'firework-particle',
        x: originX, y: originY,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        size: rand(2, 4) * scale,
        alphaScale: scale,
        color: 'hsl(' + (hueBase + rand(-20, 20)) + ',85%,' + Math.round(50 + scale * 15) + '%)',
        life: 0, maxLife: rand(0.8, 1.6) * (0.7 + scale * 0.3)
      });
    }
  }

  // A short rising streak that arrives at (originX, originY) and only then
  // triggers the actual burst — reads as a real firework being launched
  // rather than just appearing out of nowhere. Purely cosmetic on top of
  // fireworksBurst; the burst itself is unchanged.
  function fireworkWithTrail(originX, originY, count, scale) {
    ensureLoop();
    scale = scale || 1;
    var launchX = originX + rand(-30, 30);
    var launchY = H + 10;
    var travelMs = rand(420, 620) * (0.7 + scale * 0.3);
    particles.push({
      kind: 'rocket',
      x: launchX, y: launchY,
      startX: launchX, startY: launchY,
      targetX: originX, targetY: originY,
      size: 2 + 1.5 * scale,
      color: 'hsla(45,90%,75%,0.95)',
      life: 0, maxLife: travelMs / 1000
    });
    setTimeout(function () {
      fireworksBurst(originX, originY, count, scale);
    }, travelMs);
  }

  function fireworksShow(durationMs) {
    ensureLoop();
    var start = performance.now();
    var timers = [];
    function schedule() {
      var elapsed = performance.now() - start;
      if (elapsed > durationMs) return;
      fireworkWithTrail(rand(W * 0.15, W * 0.85), rand(H * 0.15, H * 0.55), rand(40, 80));
      timers.push(setTimeout(schedule, rand(280, 520)));
    }
    schedule();
    return function cancel() { timers.forEach(clearTimeout); };
  }

  function clearAll() {
    particles.length = 0;
    ambientOn = false;
    stopLoopIfIdle();
  }

  global.Effects = {
    init: init,
    resize: resize,
    startAmbient: startAmbient,
    stopAmbient: stopAmbient,
    confettiBurst: confettiBurst,
    fireworksBurst: fireworksBurst,
    fireworkWithTrail: fireworkWithTrail,
    fireworksShow: fireworksShow,
    clearAll: clearAll,
    GOLD_PALETTE: GOLD_PALETTE
  };
})(window);
