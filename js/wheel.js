/*
 * wheel.js
 * Premium SVG Lucky Wheel. Renders as crisp vector art at any resolution
 * (no canvas pixelation at 4K) and rotates via a single CSS transform on
 * the <svg>, so the animation loop only ever touches one property per frame.
 * The rim and pointer belong to the stage picture (css/stage-2027.css).
 *
 * Fairness contract (do not weaken): the winner is always chosen by
 * Lottery.drawOneWinner() BEFORE any rotation math runs. This module only
 * computes the rotation angle that makes the wheel visually land on an
 * already-decided winner — it never influences who wins.
 */
(function (global) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var CX = 500, CY = 500;
  var WHEEL_R = 500;        // fills the opening of the digit 0
  var HUB_R = 210;          // covered by the round draw button
  var LABEL_COLOR = '#7a1030';
  var EMPTY_WEDGES = 24;
  // White between every colour; the spare one keeps first and last apart when the count is odd.
  var WEDGES = ['#ffffff', '#ffc928', '#ffffff', '#ff9dbb'], WEDGE_SPARE = '#9be6d8';

  var container = null;
  var svg = null;
  var discGroup = null;        // backing disc and wedges, opacity-controlled
  var segmentsGroup = null;    // wedges only
  var labelsGroup = null;      // text labels, always fully opaque

  var currentFace = [];        // [{fill, label, size}] in wedge order, for other renderers of the same wheel
  var currentEmployees = [];
  var currentSignature = '';
  var currentRotation = 0;
  var currentWheelOpacity = 1;
  var spinning = false;
  var rafHandle = null;

  function el(tag, attrs, children) {
    var e = document.createElementNS(NS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (children) children.forEach(function (c) { e.appendChild(c); });
    return e;
  }

  function pointAtAngle(angleDeg, radius) {
    var rad = angleDeg * Math.PI / 180;
    return { x: CX + radius * Math.sin(rad), y: CY - radius * Math.cos(rad) };
  }

  // ---------------------------------------------------------------
  // Adaptive labeling — spec section 9: full name / short name / MNV /
  // digits-only, depending on how many people are on the wheel right now.
  // ---------------------------------------------------------------
  function getSegmentLabel(employee, total, duplicateDigitIds) {
    if (total <= 20) return employee.name;
    if (total <= 40) {
      var parts = employee.name.trim().split(/\s+/);
      return parts[parts.length - 1]; // Vietnamese given name (last word) — how people are addressed
    }
    if (total <= 70) return employee.id;
    var digits = employee.id.replace(/^\D+/, '') || employee.id;
    // QA audit finding: two different MNV with the same trailing digits
    // (e.g. NV007 and AB007) both reduce to "007" here, showing an
    // identical label on two different wheel segments — the actual result
    // is always correct (full name on reveal), but it's ambiguous to watch
    // mid-spin. Fall back to the full MNV only for IDs that actually
    // collide, so the rest of the wheel keeps the shorter, more legible
    // digits-only label.
    if (duplicateDigitIds && duplicateDigitIds[digits]) return employee.id;
    return digits;
  }

  // ---------------------------------------------------------------
  // Static skeleton (built once)
  // ---------------------------------------------------------------
  function buildSkeleton() {
    svg = el('svg', { viewBox: '0 0 1000 1000', class: 'wheel-svg', 'aria-hidden': 'true' });
    segmentsGroup = el('g', { id: 'wheelSegments' });
    labelsGroup = el('g', { id: 'wheelLabels' });
    discGroup = el('g', {}, [el('circle', { cx: CX, cy: CY, r: WHEEL_R, fill: '#fff' }), segmentsGroup]);
    svg.appendChild(discGroup);
    svg.appendChild(labelsGroup);
    container.innerHTML = '';
    container.appendChild(svg);
  }

  // ---------------------------------------------------------------
  // Segments (rebuilt whenever the eligible employee pool changes)
  // ---------------------------------------------------------------
  function buildSegments(list) {
    while (segmentsGroup.firstChild) segmentsGroup.removeChild(segmentsGroup.firstChild);
    while (labelsGroup.firstChild) labelsGroup.removeChild(labelsGroup.firstChild);
    var n = list.length || EMPTY_WEDGES; // nobody on it: still a colourful wheel, without labels
    currentFace = [];
    var segAngle = 360 / n;
    // Sized up from the previous pass for legibility from stage/LED distance.
    // Labels start near the rim, where a wedge is widest, and never exceed the
    // width their wedge has there — so neighbours cannot overlap at any count.
    var textRadius = WHEEL_R * 0.964;
    var wedgeWidth = 2 * Math.PI * (WHEEL_R * 0.8) / n;
    var fontSize = Math.min(n <= 20 ? 34 : n <= 40 ? 30 : 27, wedgeWidth * 0.86);
    var maxLabelLength = textRadius - HUB_R - 16; // stop before the hub

    // Only the >70 tier uses digits-only labels, and only that tier can
    // collide (see getSegmentLabel) — precomputed once per build, not per
    // segment, so this stays O(n) for the whole wheel.
    var duplicateDigitIds = null;
    if (n > 70) {
      var digitCounts = Object.create(null);
      list.forEach(function (e) {
        var d = e.id.replace(/^\D+/, '') || e.id;
        digitCounts[d] = (digitCounts[d] || 0) + 1;
      });
      duplicateDigitIds = Object.create(null);
      for (var d in digitCounts) if (digitCounts[d] > 1) duplicateDigitIds[d] = true;
    }

    for (var i = 0; i < n; i++) {
      var startAngle = i * segAngle;
      var endAngle = startAngle + segAngle;
      var midAngle = startAngle + segAngle / 2;
      var p1 = pointAtAngle(startAngle, WHEEL_R);
      var p2 = pointAtAngle(endAngle, WHEEL_R);
      var largeArc = segAngle > 180 ? 1 : 0;
      var path = el('path', {
        d: 'M ' + CX + ',' + CY + ' L ' + p1.x + ',' + p1.y + ' A ' + WHEEL_R + ',' + WHEEL_R + ' 0 ' + largeArc + ' 1 ' + p2.x + ',' + p2.y + ' Z',
        fill: n % 2 && i === n - 1 ? WEDGE_SPARE : WEDGES[i % 4]
      });
      if (n === 1) path = el('circle', { cx: CX, cy: CY, r: WHEEL_R, fill: WEDGES[1] }); // a 360-degree arc draws nothing
      segmentsGroup.appendChild(path);

      // Every label ends at the rim, so the one under the pointer always reads the same way.
      var posRotate = midAngle - 90;
      var tx = CX + textRadius, ty = CY;
      var textGroup = el('g', { transform: 'rotate(' + posRotate + ' ' + CX + ' ' + CY + ')' });
      var label = list.length ? getSegmentLabel(list[i], n, duplicateDigitIds) : '';
      var size = Math.min(fontSize, Math.max(18, maxLabelLength / (label.length * 0.56)));
      var maxChars = Math.floor(maxLabelLength / (size * 0.56));
      if (label.length > maxChars) label = label.slice(0, maxChars - 1).trim() + '…';
      var textAttrs = {
        x: tx, y: ty + size * 0.35,
        'text-anchor': 'end',
        fill: LABEL_COLOR,
        class: 'wheel-label',
        style: 'font-size:' + size + 'px'
      };
      var text = el('text', textAttrs);
      text.textContent = label;
      textGroup.appendChild(text);
      labelsGroup.appendChild(textGroup);
      currentFace.push({ fill: n === 1 ? WEDGES[1] : n % 2 && i === n - 1 ? WEDGE_SPARE : WEDGES[i % 4], label: label, size: size });
    }
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------
  function init(containerEl) {
    container = containerEl;
    buildSkeleton();
    buildSegments([]);
  }

  function setEmployees(list) {
    if (spinning) return; // never mutate segment layout mid-spin
    var signature = list.map(function (e) { return e.id + '\t' + e.name; }).join('\n');
    if (signature === currentSignature) return;
    currentSignature = signature;
    currentEmployees = list;
    currentRotation = 0;
    applyRotation(0);
    buildSegments(list);
  }

  function getEmployees() { return currentEmployees; }

  // A CSS transform on the whole <svg>: the compositor turns one ready-made layer.
  function applyRotation(deg) {
    currentRotation = deg;
    svg.style.transform = 'rotate(' + deg + 'deg)';
  }

  function getCurrentRotation() { return currentRotation; }

  // Applies to the wedges only, never to the labels.
  function setWheelOpacity(fraction) {
    currentWheelOpacity = Math.max(0, Math.min(1, fraction));
    discGroup.style.opacity = String(currentWheelOpacity);
  }
  function getWheelOpacity() { return currentWheelOpacity; }

  /**
   * Pure math: given a segment index that must end up under the fixed top
   * pointer, returns the absolute rotation (degrees, monotonically
   * increasing from the current rotation, plus extraSpins full turns).
   */
  function computeTargetRotationForIndex(index, extraSpins) {
    var n = currentEmployees.length;
    if (n === 0) return currentRotation;
    var segAngle = 360 / n;
    var offsetFraction = 0.5 + (Math.random() * 0.36 - 0.18); // land inside the segment, not on its edge
    var targetTheta = (index + offsetFraction) * segAngle;
    var rMod = ((360 - (targetTheta % 360)) % 360 + 360) % 360;
    var baseMod = ((currentRotation % 360) + 360) % 360;
    var delta = ((rMod - baseMod) + 360) % 360;
    return currentRotation + (extraSpins || 0) * 360 + delta;
  }

  // The segment currently under the fixed top pointer (display only).
  function getEmployeeAtPointer() {
    var n = currentEmployees.length;
    if (!n) return null;
    var angle = ((360 - currentRotation % 360) % 360 + 360) % 360;
    return currentEmployees[Math.min(n - 1, Math.floor(angle / (360 / n)))];
  }

  function findIndexById(employeeId) {
    for (var i = 0; i < currentEmployees.length; i++) {
      if (currentEmployees[i].id === employeeId) return i;
    }
    return -1;
  }

  /**
   * Animates rotation from currentRotation to targetDeg over durationMs
   * using the given easing function (t in [0,1] -> eased position in [0,1]).
   * A single rAF loop drives the whole thing — no setInterval/setTimeout
   * anywhere near the rotation value itself, so there is nothing to cause a
   * stepped/teleporting motion. onFrame(deg, segmentsCrossed, degPerSec) is
   * called at most once per animation frame so callers (tick sounds,
   * pointer feedback) can react without touching the animation loop.
   */
  function animateTo(targetDeg, durationMs, easingFn, onFrame) {
    return new Promise(function (resolve) {
      spinning = true;
      var startDeg = currentRotation;
      var startTime = performance.now();
      var lastTime = startTime;
      var lastDeg = startDeg;
      var n = Math.max(1, currentEmployees.length);
      var segAngle = 360 / n;
      var lastSegIndex = Math.floor(startDeg / segAngle);
      // The browser may stop drawing for a while (graphics driver restart): arrive on time all the same.
      // A hidden tab waits until it is shown again.
      var watch = setInterval(function () {
        if (document.hidden || performance.now() - startTime < durationMs + 1000) return;
        cancelAnimationFrame(rafHandle);
        frame(startTime + durationMs);
      }, 500);

      function frame(now) {
        var t = Math.min(1, (now - startTime) / durationMs);
        var eased = easingFn(t);
        var deg = startDeg + (targetDeg - startDeg) * eased;
        applyRotation(deg);

        if (onFrame) {
          var dt = Math.max(1, now - lastTime);
          var degPerSec = (deg - lastDeg) / dt * 1000;
          var segIndex = Math.floor(deg / segAngle);
          var crossed = Math.abs(segIndex - lastSegIndex);
          if (crossed > 0) onFrame(deg, crossed, degPerSec);
          lastSegIndex = segIndex;
        }
        lastTime = now;
        lastDeg = deg;

        if (t < 1) {
          rafHandle = requestAnimationFrame(frame);
        } else {
          clearInterval(watch);
          spinning = false;
          rafHandle = null;
          resolve();
        }
      }
      rafHandle = requestAnimationFrame(frame);
    });
  }

  function isSpinning() { return spinning; }

  /**
   * A tiny cosmetic wobble, played once the wheel has already come to rest
   * exactly on finalTarget. Purely visual (Web Animations API, `fill:
   * none` so it reverts to the real inline rotation once done) — it never
   * touches `currentRotation`, so it can't drift the wheel off the winning
   * segment. Amplitude is capped at 15% of one segment's width (and never
   * more than 1 degree), which stays far inside the segment regardless of
   * how many people are on the wheel, so there is zero risk of it ever
   * reading as landing on the wrong slice.
   */
  function settleBounce() {
    if (global.Workflow && Workflow.reducedMotion()) return;
    var n = Math.max(1, currentEmployees.length);
    var segAngle = 360 / n;
    var amp = Math.min(1, segAngle * 0.15);
    var base = currentRotation;
    svg.animate([
      { transform: 'rotate(' + base + 'deg)' },
      { transform: 'rotate(' + (base - amp) + 'deg)', offset: 0.35 },
      { transform: 'rotate(' + (base + amp * 0.4) + 'deg)', offset: 0.65 },
      { transform: 'rotate(' + base + 'deg)' }
    ], { duration: 420, easing: 'ease-out' });
  }

  // ---------------------------------------------------------------
  // Physically-shaped spin easing. Rather than one generic formula, this
  // is a hand-designed *velocity* profile (ready-accel / high speed /
  // second acceleration kick / long smooth decel / final approach /
  // settle-to-zero) which is numerically integrated ONCE at load time into
  // a lookup table. Position is then a plain table read + lerp per frame —
  // O(1), nothing recomputed during the spin — while still guaranteeing
  // the curve starts at 0, ends at 1, and never has its velocity jump
  // discontinuously (every segment join uses smoothstep, whose slope is
  // zero at both ends, so adjacent segments always meet smoothly).
  // ---------------------------------------------------------------
  function smoothstep(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function wheelSpinVelocity(t) {
    var VHIGH = 1.0, VPEAK = 1.35, VSLOW = 0.12, VTINY = 0.02;
    var b0 = 0, b1 = 0.1176, b2 = 0.3529, b3 = 0.4706, b4 = 0.8235, b5 = 0.9412, b6 = 1.0;
    if (t <= b1) return lerp(0, VHIGH, smoothstep((t - b0) / (b1 - b0)));
    if (t <= b2) return VHIGH;
    if (t <= b3) return lerp(VHIGH, VPEAK, smoothstep((t - b2) / (b3 - b2)));
    if (t <= b4) return lerp(VPEAK, VSLOW, smoothstep((t - b3) / (b4 - b3)));
    if (t <= b5) return lerp(VSLOW, VTINY, smoothstep((t - b4) / (b5 - b4)));
    return lerp(VTINY, 0, smoothstep((t - b5) / (b6 - b5)));
  }

  function buildWheelSpinTable() {
    var N = 2048;
    var cum = new Float64Array(N + 1);
    var dt = 1 / N;
    for (var i = 1; i <= N; i++) {
      var vPrev = wheelSpinVelocity((i - 1) * dt);
      var vCur = wheelSpinVelocity(i * dt);
      cum[i] = cum[i - 1] + (vPrev + vCur) * 0.5 * dt; // trapezoid integration
    }
    var total = cum[N];
    for (i = 0; i <= N; i++) cum[i] /= total;
    return cum;
  }
  var WHEEL_SPIN_TABLE = buildWheelSpinTable();

  function wheelSpinEasing(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    var N = WHEEL_SPIN_TABLE.length - 1;
    var pos = t * N;
    var i0 = Math.floor(pos);
    var i1 = Math.min(N, i0 + 1);
    var frac = pos - i0;
    return WHEEL_SPIN_TABLE[i0] * (1 - frac) + WHEEL_SPIN_TABLE[i1] * frac;
  }

  var Easing = {
    // From one chosen person on to the next: a quick start and a long, soft stop.
    hop: function (t) { return 1 - Math.pow(1 - Math.pow(t, 1.5), 3); },
    decelerate: function (t) { return 1 - Math.pow(1 - t, 3); },
    wheelSpin: wheelSpinEasing
  };

  global.LuckyWheel = {
    init: init,
    setEmployees: setEmployees,
    getEmployees: getEmployees,
    getFace: function () { return currentFace; },
    LABEL_COLOR: LABEL_COLOR,
    LABEL_RADIUS: 0.964,
    findIndexById: findIndexById,
    computeTargetRotationForIndex: computeTargetRotationForIndex,
    animateTo: animateTo,
    applyRotation: applyRotation,
    getCurrentRotation: getCurrentRotation,
    isSpinning: isSpinning,
    setWheelOpacity: setWheelOpacity,
    getWheelOpacity: getWheelOpacity,
    settleBounce: settleBounce,
    getEmployeeAtPointer: getEmployeeAtPointer,
    Easing: Easing
  };
})(window);
