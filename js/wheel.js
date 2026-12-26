/*
 * wheel.js
 * Premium SVG Lucky Wheel. Renders as crisp vector art at any resolution
 * (no canvas pixelation at 4K) and rotates via a single transform on one
 * <g>, so the animation loop only ever touches one attribute per frame.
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
  var WHEEL_R = 450;        // segment radius
  var FRAME_OUTER_R = 486;  // outer gold frame
  var FRAME_INNER_R = 452;
  var BULB_R = 469;
  var BULB_COUNT = 36; // dense marquee-style ring, matching a professional stage Lucky Draw wheel — each one is a small 5-petal medallion, not a single dot
  // The bulb-chase-pulse CSS animation (animations.css) is tuned to take
  // exactly this many seconds for one full lap around the ring — per-bulb
  // delay below is derived from it (CHASE_CYCLE_S / BULB_COUNT) so the
  // delays always land evenly all the way around with no seam, however
  // many bulbs there are. Keep this in sync with the duration set on
  // .wheel-bulb's bulb-chase-pulse-* animations in animations.css.
  var CHASE_CYCLE_S = 2.52;
  var INNER_RING_R = 150;
  var HUB_R = 118;

  var RED_A = '#7a0e1f', RED_B = '#c0142c';
  var WEDGE_DARK = '#4d0a17', WEDGE_RED = '#a81428', WEDGE_MID = '#7a0e1f'; // both keep cream labels at 7:1 contrast or better
  var GOLD_A = '#e9c968', GOLD_B = '#c9a227';

  var container = null;
  var svg = null;
  var rotorGroup = null;       // rotates: frame + bulbs + segments
  var frameShapeGroup = null;  // outer ring + backing disc — opacity-controlled
  var segmentsGroup = null;    // segment wedges only (no text) — opacity-controlled
  var labelsGroup = null;      // segment text labels — always fully opaque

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

  // Five overlapping circles (same fill, no stroke) around a pale center —
  // at this scale the union reads as a simple five-petal blossom silhouette,
  // cheap to draw and legible at LED distance without a bezier petal path.
  function buildMaiMedallion(cx, cy) {
    var petalR = 3.4, dist = 5.6, centerR = 2.1;
    var g = el('g', { class: 'wheel-bulb' });
    for (var k = 0; k < 5; k++) {
      var a = (Math.PI * 2 / 5) * k - Math.PI / 2;
      g.appendChild(el('circle', {
        cx: cx + Math.cos(a) * dist, cy: cy + Math.sin(a) * dist,
        r: petalR, fill: 'url(#bulbGrad)'
      }));
    }
    g.appendChild(el('circle', { cx: cx, cy: cy, r: centerR, fill: '#fff2c2' }));
    return g;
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
  // Static skeleton (built once) — frame, bulbs, pointer, hub
  // ---------------------------------------------------------------
  function buildSkeleton() {
    svg = el('svg', {
      viewBox: '0 0 1000 1000',
      class: 'wheel-svg',
      'aria-hidden': 'true'
    });

    var defs = el('defs', {}, [
      radialGradient('hubGlow', [[0, 'rgba(244,209,96,0.9)'], [100, 'rgba(244,209,96,0)']]),
      linearGradient('frameGrad', 45, [[0, GOLD_A], [50, '#fff2c2'], [100, GOLD_B]]),
      linearGradient('redGrad', 90, [[0, RED_B], [100, RED_A]]),
      linearGradient('goldGrad', 90, [[0, GOLD_A], [100, GOLD_B]]),
      radialGradient('bulbGrad', [[0, '#fff9e0'], [55, '#f4d160'], [100, '#a9821f']]),
      radialGradientOffset('hubDomeGrad', 42, 34, [[0, '#9a1a2e'], [55, '#7a0e1f'], [100, '#4a0812']]),
      radialGradientOffset('hubShadowGrad', 50, 50, [[62, 'rgba(0,0,0,0)'], [100, 'rgba(0,0,0,0.55)']])
    ]);
    svg.appendChild(defs);

    // Rotates via a CSS transform (not the SVG attribute) so the browser can
    // hand the whole layer to the compositor — one property, every frame,
    // nothing else in the subtree needs to be touched while spinning.
    rotorGroup = el('g', { id: 'wheelRotor', class: 'wheel-rotor' });
    svg.appendChild(rotorGroup);

    // Outer gold frame (two concentric circles forming a ring) — grouped so
    // its opacity can be lowered independently to let a background image
    // show through, without touching bulbs, segments, or labels.
    frameShapeGroup = el('g', { id: 'wheelFrameShape' });
    frameShapeGroup.appendChild(el('circle', { cx: CX, cy: CY, r: FRAME_OUTER_R, fill: 'url(#frameGrad)' }));
    frameShapeGroup.appendChild(el('circle', { cx: CX, cy: CY, r: FRAME_INNER_R, fill: '#1a0a0d' }));
    rotorGroup.appendChild(frameShapeGroup);

    // Ornamental ring around the frame — the wheel's signature element: a
    // five-petal mai blossom (hoa mai, the Tet flower) rendered as five
    // overlapping gold circles around a pale center, in place of a plain
    // light bulb. Reads as fine gold metalwork rather than string lights.
    var bulbsGroup = el('g', { id: 'wheelBulbs' });
    for (var i = 0; i < BULB_COUNT; i++) {
      var angle = (360 / BULB_COUNT) * i;
      var p = pointAtAngle(angle, BULB_R);
      var medallion = buildMaiMedallion(p.x, p.y);
      medallion.setAttribute('style', 'animation-delay:' + (i * CHASE_CYCLE_S / BULB_COUNT) + 's');
      bulbsGroup.appendChild(medallion);
    }
    rotorGroup.appendChild(bulbsGroup);

    // Segment wedges and their text labels live in separate groups (labels
    // painted after, so they stay on top) — rebuilt together on every
    // setEmployees() call, but only the wedges group is opacity-controlled.
    segmentsGroup = el('g', { id: 'wheelSegments' });
    rotorGroup.appendChild(segmentsGroup);
    labelsGroup = el('g', { id: 'wheelLabels' });
    rotorGroup.appendChild(labelsGroup);

    // Decorative inner ring
    rotorGroup.appendChild(el('circle', {
      cx: CX, cy: CY, r: INNER_RING_R, fill: 'none', stroke: 'url(#goldGrad)', 'stroke-width': 4, opacity: 0.85
    }));

    // Center hub — decorative only. No logo, no text, no employee data:
    // just a dome of red/gold with an inset shadow and a soft outer glow.
    var hubGroup = el('g', { id: 'wheelHub' });
    hubGroup.appendChild(el('circle', { cx: CX, cy: CY, r: HUB_R + 26, fill: 'url(#hubGlow)' }));
    hubGroup.appendChild(el('circle', { cx: CX, cy: CY, r: HUB_R, fill: 'url(#hubDomeGrad)', stroke: 'url(#frameGrad)', 'stroke-width': 10 }));
    hubGroup.appendChild(el('circle', { cx: CX, cy: CY, r: HUB_R - 6, fill: 'none', stroke: 'rgba(244,209,96,0.5)', 'stroke-width': 1.5 }));
    hubGroup.appendChild(el('circle', { cx: CX, cy: CY, r: HUB_R - 5, fill: 'url(#hubShadowGrad)' }));
    svg.appendChild(hubGroup);

    container.innerHTML = '';
    container.appendChild(svg);
  }

  function linearGradient(id, angle, stops) {
    var g = el('linearGradient', {
      id: id, gradientTransform: 'rotate(' + angle + ' 0.5 0.5)'
    });
    stops.forEach(function (s) { g.appendChild(el('stop', { offset: s[0] + '%', 'stop-color': s[1] })); });
    return g;
  }
  function radialGradient(id, stops) {
    var g = el('radialGradient', { id: id });
    stops.forEach(function (s) { g.appendChild(el('stop', { offset: s[0] + '%', 'stop-color': s[1] })); });
    return g;
  }
  // Off-center radial gradient (fx/fy highlight) for a 3D dome look on the hub
  function radialGradientOffset(id, fxPct, fyPct, stops) {
    var g = el('radialGradient', { id: id, cx: '50%', cy: '50%', r: '65%', fx: fxPct + '%', fy: fyPct + '%' });
    stops.forEach(function (s) { g.appendChild(el('stop', { offset: s[0] + '%', 'stop-color': s[1] })); });
    return g;
  }

  // ---------------------------------------------------------------
  // Segments (rebuilt whenever the eligible employee pool changes)
  // ---------------------------------------------------------------
  function buildSegments(list) {
    while (segmentsGroup.firstChild) segmentsGroup.removeChild(segmentsGroup.firstChild);
    while (labelsGroup.firstChild) labelsGroup.removeChild(labelsGroup.firstChild);
    var n = list.length;
    if (n === 0) return;
    var segAngle = 360 / n;
    // Sized up from the previous pass for legibility from stage/LED distance.
    // Labels start near the rim, where a wedge is widest, and never exceed the
    // width their wedge has there — so neighbours cannot overlap at any count.
    var textRadius = WHEEL_R * 0.93;
    var wedgeWidth = 2 * Math.PI * (WHEEL_R * 0.8) / n;
    var fontSize = Math.min(n <= 20 ? 34 : n <= 40 ? 30 : 27, wedgeWidth * 0.86);
    var maxLabelLength = textRadius - HUB_R - 42; // stop before the hub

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
      var isGold = i % 2 === 0;
      var path = el('path', {
        d: 'M ' + CX + ',' + CY + ' L ' + p1.x + ',' + p1.y + ' A ' + WHEEL_R + ',' + WHEEL_R + ' 0 ' + largeArc + ' 1 ' + p2.x + ',' + p2.y + ' Z',
        fill: n % 2 && n > 1 && i === n - 1 ? WEDGE_MID : isGold ? WEDGE_DARK : WEDGE_RED, // odd count: keep last and first apart
        stroke: '#f4d160', 'stroke-opacity': 0.38, 'stroke-width': 1.2
      });
      if (n === 1) path = el('circle', { cx: CX, cy: CY, r: WHEEL_R, fill: WEDGE_RED }); // a 360-degree arc draws nothing
      segmentsGroup.appendChild(path);

      // Position via an outer rotation around the wheel center (moves the
      // "east" reference point to this segment's mid-angle). Readability
      // for labels in the lower-left half is then fixed with a *second*,
      // independent 180 rotation around the label's own point — verified
      // against every angle 0-359 to confirm no orientation ever inverts.
      var posRotate = midAngle - 90;
      var normalizedTilt = ((posRotate % 360) + 360) % 360;
      var flip = normalizedTilt > 90 && normalizedTilt < 270;
      var tx = CX + textRadius, ty = CY;
      var textGroup = el('g', { transform: 'rotate(' + posRotate + ' ' + CX + ' ' + CY + ')' });
      var label = getSegmentLabel(list[i], n, duplicateDigitIds);
      var size = Math.min(fontSize, Math.max(18, maxLabelLength / (label.length * 0.56)));
      var maxChars = Math.floor(maxLabelLength / (size * 0.56));
      if (label.length > maxChars) label = label.slice(0, maxChars - 1).trim() + '…';
      var textAttrs = {
        x: tx, y: ty + size * 0.35,
        'text-anchor': flip ? 'start' : 'end',
        class: 'wheel-label',
        style: 'font-size:' + size + 'px'
      };
      if (flip) textAttrs.transform = 'rotate(180 ' + tx + ' ' + ty + ')';
      var text = el('text', textAttrs);
      text.textContent = label;
      textGroup.appendChild(text);
      labelsGroup.appendChild(textGroup);
    }
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------
  function init(containerEl) {
    container = containerEl;
    buildSkeleton();
  }

  function setEmployees(list) {
    if (spinning) return; // never mutate segment layout mid-spin
    var signature = list.map(function (e) { return e.id; }).join(',');
    if (signature === currentSignature) return;
    currentSignature = signature;
    currentEmployees = list;
    currentRotation = 0;
    applyRotation(0);
    buildSegments(list);
  }

  function getEmployees() { return currentEmployees; }

  // CSS transform (not the SVG attribute) — lets Chrome/Edge composite the
  // whole rotor on the GPU. transform-origin is set once in CSS to match
  // the wheel center (500,500 in the 0-1000 viewBox), so every frame here
  // touches exactly one property and forces no layout/reflow.
  function applyRotation(deg) {
    currentRotation = deg;
    rotorGroup.style.transform = 'rotate(' + deg + 'deg)';
  }

  function getCurrentRotation() { return currentRotation; }

  // Opacity applies only to the segment wedges and the outer frame — never
  // to labels, the pointer, the hub, or anything drawn outside the wheel
  // (effects, reveal popup). Both target groups are created once in
  // buildSkeleton() and persist across setEmployees() rebuilds, so this
  // only needs to run when the slider actually changes.
  function setWheelOpacity(fraction) {
    currentWheelOpacity = Math.max(0, Math.min(1, fraction));
    frameShapeGroup.style.opacity = String(currentWheelOpacity);
    segmentsGroup.style.opacity = String(currentWheelOpacity);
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
    rotorGroup.animate([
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
    decelerate: function (t) { return 1 - Math.pow(1 - t, 3); },
    wheelSpin: wheelSpinEasing
  };

  global.LuckyWheel = {
    init: init,
    setEmployees: setEmployees,
    getEmployees: getEmployees,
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
