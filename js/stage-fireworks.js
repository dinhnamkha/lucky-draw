/*
 * stage-fireworks.js
 * Falling mai and dao blossoms, and laser-cut lanterns that open like a flower
 * and shoot rockets: each one climbs, then bursts to all sides around a blossom.
 * Presentation only: js/stage-3d.js says where the lanterns stand, what is going on
 * and when the machine is too slow for all of it.
 */
(function (global) {
  'use strict';
  global.buildStageFireworks = function (T, scene, petalGeometry, painted) {
    var PI = Math.PI, ENV = scene.environment, d = new T.Object3D(), i;
    var FLIGHT = 0.7; // seconds from launch to burst: one hop of the goat
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
    function paint(c) { return new T.MeshPhysicalMaterial({ color: c, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, envMap: ENV, envMapIntensity: 0.65 }); }
    function metal(c, r) { return new T.MeshPhysicalMaterial({ color: c, metalness: 1, roughness: r, envMap: ENV, envMapIntensity: 1.9 }); }
    function cyl(a, b, h, s) { return new T.CylinderGeometry(a, b, h, s || 28); }
    function step(s, dt) { for (var l = dt; l > 0.0001; l -= 1 / 120) { var h = Math.min(l, 1 / 120); s.v += (s.k * (s.to - s.x) - s.c * s.v) * h; s.x += s.v * h; } return s.x; }

    /* ---------- blossoms with few corners, for the many small ones ---------- */
    function light(mai) {
      var c = mai ? ['#ffc400', '#e86a00', '#b5230c'] : ['#ff7fa6', '#d3164f', '#ffe08a'], parts = [], s = new T.Shape(), i, j; s.moveTo(0, 0);
      if (mai) { s.bezierCurveTo(-0.5, 0.22, -0.62, 0.82, -0.24, 0.98); s.bezierCurveTo(-0.08, 1.04, 0.08, 1.04, 0.24, 0.98); s.bezierCurveTo(0.62, 0.82, 0.5, 0.22, 0, 0); } else { s.bezierCurveTo(-0.56, 0.18, -0.62, 0.76, -0.17, 1.01); s.lineTo(0, 0.86); s.lineTo(0.17, 1.01); s.bezierCurveTo(0.62, 0.76, 0.56, 0.18, 0, 0); }
      for (i = 0; i < 5; i++) { var g = new T.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false, curveSegments: 4 }), p = g.attributes.position; for (j = 0; j < p.count; j++) p.setZ(j, p.getZ(j) + 0.3 * p.getY(j) * p.getY(j) + 0.26 * p.getX(j) * p.getX(j)); g.computeVertexNormals(); parts.push(painted(g.rotateZ(i * PI * 0.4), c[0])); }
      parts.push(painted(new T.SphereGeometry(0.2, 8, 6).scale(1, 1, 0.7).translate(0, 0, 0.1), c[1])); for (i = 0; i < 5; i++) parts.push(painted(new T.SphereGeometry(0.06, 5, 4).translate(Math.sin((i + 0.5) * PI * 0.4) * 0.36, Math.cos((i + 0.5) * PI * 0.4) * 0.36, 0.22), c[2])); return T.mergeGeometries(parts);
    }
    var bloomGeo = [light(true), light(false)], bloomMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: T.DoubleSide, emissive: '#8a4a34', emissiveIntensity: 0.55 });

    /* ---------- pools: fixed numbers of small things that fly ---------- */
    // round: balls in their own colour, stretched along their flight when 'long' is set. The others are blossoms that tumble.
    function pool(geo, m, n, round) {
      var im = new T.InstancedMesh(geo, m, n), list = [], i; im.frustumCulled = false; im.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(im);
      for (i = 0; i < n; i++) list.push({ life: 0 });
      if (round) { im.setColorAt(0, new T.Color('#fff')); im.instanceColor.setUsage(T.DynamicDrawUsage); }
      return { im: im, list: list, at: 0, round: round };
    }
    var PLAIN = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, life: 1, size: 1, long: 0, a: 0, b: 0, c: 0, va: 0, vb: 0, vc: 0, grow: 0.05, fade: 0.4, tail: null, next: 0, crackle: false, age: 0 }, inks = {};
    function ink(hex) { return inks[hex] || (inks[hex] = new T.Color(hex)); }
    function throwOne(p, o) { Object.assign(p.list[p.at], PLAIN, o); p.at = (p.at + 1) % p.list.length; }
    function upload(attribute, size) { attribute.clearUpdateRanges(); attribute.addUpdateRange(0, size); attribute.needsUpdate = true; }
    // Only what is in the air is written and drawn, packed at the front.
    function movePool(p, dt) {
      var M = p.im.instanceMatrix.array, C = p.round ? p.im.instanceColor.array : null, n = 0;
      for (var i = 0; i < p.list.length; i++) {
        var o = p.list[i]; if (o.life <= 0) continue;
        o.age += dt;
        if (o.age >= o.life || o.y < -1.6) {
          o.life = 0;
          if (o.crackle) for (var j = 0; j < 3; j++) throwOne(dots, { x: o.x, y: o.y, z: o.z, vx: rnd(-1.6, 1.6), vy: rnd(-1, 1.8), vz: rnd(-1, 1), drag: 3, g: 1.5, life: rnd(0.2, 0.42), size: rnd(0.03, 0.055), color: '#ffffff' });
          continue;
        }
        var k = o.drag ? Math.exp(-o.drag * dt) : 1; o.vx *= k; o.vz *= k; o.vy = o.vy * k - o.g * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        var s = o.size * Math.min(1, o.age / o.grow) * Math.min(1, (o.life - o.age) / (o.life * o.fade)), q = n * 16;
        if (p.round) {
          var v = o.long ? Math.sqrt(o.vx * o.vx + o.vy * o.vy + o.vz * o.vz) : 0;
          if (v > 0.01) {
            var ux = o.vx / v, uy = o.vy / v, uz = o.vz / v, h = Math.sqrt(ux * ux + uy * uy), ax = h > 0.001 ? -uy / h : 1, ay = h > 0.001 ? ux / h : 0, L = s * (1 + v * o.long);
            M[q] = ax * s; M[q + 1] = ay * s; M[q + 2] = 0; M[q + 4] = ux * L; M[q + 5] = uy * L; M[q + 6] = uz * L; M[q + 8] = ay * uz * s; M[q + 9] = -ax * uz * s; M[q + 10] = (ax * uy - ay * ux) * s;
          } else { M[q] = M[q + 5] = M[q + 10] = s; M[q + 1] = M[q + 2] = M[q + 4] = M[q + 6] = M[q + 8] = M[q + 9] = 0; }
          M[q + 3] = M[q + 7] = M[q + 11] = 0; M[q + 12] = o.x; M[q + 13] = o.y; M[q + 14] = o.z; M[q + 15] = 1;
          var c = ink(o.color); C[n * 3] = c.r; C[n * 3 + 1] = c.g; C[n * 3 + 2] = c.b;
        } else { o.a += o.va * dt; o.b += o.vb * dt; o.c += o.vc * dt; d.position.set(o.x, o.y, o.z); d.rotation.set(o.a, o.b, o.c); d.scale.setScalar(s); d.updateMatrix(); d.matrix.toArray(M, q); }
        n++;
        if (o.tail && !lite && o.age > o.next) { o.next = o.age + 0.055; throwOne(dots, { x: o.x, y: o.y, z: o.z, vy: -0.3, g: 0.8, life: rnd(0.35, 0.6), size: o.size * 0.5, color: o.tail }); }
      }
      // Never quite empty: the graphics card has it ready before the first shot.
      if (!n) { for (i = 0; i < 15; i++) M[i] = 0; M[13] = -50; M[15] = 1; n = 1; }
      p.im.count = n; upload(p.im.instanceMatrix, n * 16); if (C) upload(p.im.instanceColor, n * 3);
    }
    var dots = pool(new T.SphereGeometry(1, 5, 4), new T.MeshBasicMaterial({}), 4800, true), smoke = pool(new T.SphereGeometry(1, 12, 9), new T.MeshStandardMaterial({ roughness: 1 }), 48, true);
    var blooms = [pool(bloomGeo[0], bloomMat, 60), pool(bloomGeo[1], bloomMat, 60)];
    // A soft white flash behind every burst.
    var dot = document.createElement('canvas'); dot.width = dot.height = 128; var x2 = dot.getContext('2d'), gr = x2.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,250,225,.55)'); gr.addColorStop(1, 'rgba(255,250,225,0)'); x2.fillStyle = gr; x2.fillRect(0, 0, 128, 128);
    var tex = new T.CanvasTexture(dot), flashes = [], flashAt = 0; tex.colorSpace = T.SRGBColorSpace;
    for (i = 0; i < 10; i++) { var f = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })); f.frustumCulled = false; f.position.y = -50; f.R = 0.0001; f.age = 0; scene.add(f); flashes.push(f); }

    /* ---------- falling blossoms, both kinds, all the time ---------- */
    var FALL = 46, falling = [0, 1].map(function (k) {
      var im = new T.InstancedMesh(bloomGeo[k], bloomMat, FALL); im.frustumCulled = false; im.instanceMatrix.setUsage(T.DynamicDrawUsage); im.name = 'falling'; scene.add(im);
      return { im: im, list: Array.from({ length: FALL }, function () { return { u: rnd(-1, 1), y: rnd(0, 1), z: rnd(-4.5, 3), s: rnd(0.17, 0.4), v: rnd(0.8, 1.6), p: rnd(0, 6), w: rnd(0.5, 1.2) }; }) };
    });

    /* ---------- the lanterns: every second one is mai, the others dao ---------- */
    var red = paint('#dc1a38'), cream = paint('#fff1d6'), gold = paint('#ffb400'), rose = paint('#ff6d9a'), iron = metal('#4b5a64', 0.4), brass = metal('#ffbe3d', 0.25);
    function plate(w, y0, y1, holes) {
      var s = new T.Shape(); s.moveTo(-w, y0); s.lineTo(w, y0); s.lineTo(w, y1); s.lineTo(-w, y1); s.closePath(); holes.forEach(function (h) { var q = new T.Path(); q.absarc(h[0], h[1], h[2], 0, PI * 2, true); s.holes.push(q); });
      return new T.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1, curveSegments: 12 });
    }
    function lantern(n) {
      var p = new T.Group(), sets = new Map(), mai = n % 2 === 0, i, j; scene.add(p);
      var glow = new T.MeshStandardMaterial({ color: '#ffd35a', emissive: '#ffb81f', emissiveIntensity: 1 });
      function put(geo, m, x, y, z, ry) { var g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); g.clearGroups(); if (ry) { g.translate(x, y, z); g.rotateY(ry); } else g.translate(x, y, z); if (!sets.has(m)) sets.set(m, []); sets.get(m).push(g); }
      put(cyl(0.62, 0.7, 0.13, 8), brass, 0, 0.065, 0); put(cyl(0.41, 0.41, 1, 8), glow, 0, 0.62, 0);
      for (i = 0; i < 8; i++) {
        var a = (i + 0.5) / 8 * PI * 2, holes = [[0, 0.62, 0.046]]; for (j = 0; j < 5; j++) holes.push([Math.sin(j * PI * 0.4) * 0.118, 0.62 + Math.cos(j * PI * 0.4) * 0.118, 0.056]);
        [-0.12, 0, 0.12].forEach(function (x) { holes.push([x, 0.27, 0.03], [x, 0.98, 0.03]); }); put(plate(0.215, 0.13, 1.12, holes), i % 2 ? cream : mai ? red : rose, 0, 0, 0.5, a);
        put(cyl(0.022, 0.022, 0.04, 6).rotateX(PI / 2), brass, 0, 0.42, 0.545, a);
      }
      put(cyl(0.54, 0.62, 0.1, 8), gold, 0, 1.17, 0); put(cyl(0.34, 0.42, 0.12, 24), iron, 0, 1.27, 0); put(cyl(0.27, 0.27, 0.02, 24), glow, 0, 1.335, 0);
      sets.forEach(function (list, m) { var o = new T.Mesh(T.mergeGeometries(list), m); o.castShadow = o.receiveShadow = true; p.add(o); });
      p.visible = false; return { p: p, n: n, mai: mai, glow: glow, grow: { x: 1, v: 0, to: 1, k: 130, c: 13 }, late: 0, open: { x: 0, v: 0, to: 0, k: 170, c: 11 }, kick: { x: 0, v: 0, to: 0, k: 300, c: 14 }, shut: 0, queue: [] };
    }
    var boxes = [0, 1, 2, 3].map(lantern);
    // The petals of all lids: closed over the mouth like a bud, they fold out at every shot.
    var lids = [true, false].map(function (mai) { var g = petalGeometry(mai); g.clearGroups(); var im = new T.InstancedMesh(g, mai ? gold : rose, 10); im.frustumCulled = false; im.castShadow = true; im.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(im); return im; }), hinge = new T.Object3D(), leaf = new T.Object3D(); hinge.add(leaf); hinge.rotation.order = 'YXZ';
    function layLids() {
      boxes.forEach(function (o) {
        var im = lids[o.mai ? 0 : 1], base = (o.n >> 1) * 5, wide = Math.max(-0.1, o.open.x);
        for (var j = 0; j < 5; j++) {
          var a = (j + 0.5) / 5 * PI * 2; leaf.position.set(0, 1.3, 0.34); leaf.rotation.set(-0.62 + wide * 1.75, 0, 0); leaf.scale.setScalar(0.44); leaf.updateMatrix(); hinge.position.copy(o.p.position); hinge.rotation.set(0, a, 0); hinge.scale.copy(o.p.scale); hinge.updateMatrix(); leaf.matrix.premultiply(hinge.matrix);
          if (!o.p.visible) leaf.matrix.makeScale(0.0001, 0.0001, 0.0001); im.setMatrixAt(base + j, leaf.matrix);
        }
      });
      lids.forEach(function (im) { im.instanceMatrix.needsUpdate = true; });
    }

    /* ---------- rockets ---------- */
    var win = false, lite = false, kind = 'wide', view = null, H = 11.6, size = 1, spots = [], rockets = [], recent = [], round = [];
    var LOOKS = { mai: ['#ffd21f', '#ffffff', '#ff8a00'], dao: ['#ff5f92', '#ffffff', '#ff2f6d'], maiWin: ['#ff6a00', '#ffffff', '#e3203f'], daoWin: ['#ff2f7a', '#ffffff', '#12a89a'] };
    // Every rocket picks its own place in the open sky: never behind the prize title, the logo or the winner's
    // name, not straight across the stage, and as far as possible from where the last ones burst.
    // Is this place in front of the logo? pad: world units kept free around it.
    function onLogo(x, y, pad) { var b = win ? view.sign : view.board; return Math.abs(x - b[0]) < 1.9 * b[3] + pad && Math.abs(y - b[1]) < 1.6 * b[3] + pad; }
    // Does the rocket fly past the logo on its way? It comes from the front of the stage.
    function crosses(from, x, y) { for (var s = 0.2; s < 0.95; s += 0.1) if (onLogo(from + (x - from) * (0.35 * s + 0.65 * s * s), 1.4 + (y - 1.4) * s, 0.35)) return true; return false; }
    function goal(o) {
      var f = StageScene.framing(win), wide = global.innerWidth / f.unit / 2 - 1, top = f.y + f.h / 2 - 0.8, from = o.p.position.x, best = null, far = -1, found = 0;
      for (var i = 0; i < 90 && found < 8; i++) {
        var x = rnd(-wide, wide), y = rnd(win ? 4 : 3.2, top);
        if (Math.abs(x - from) > 1.2 * (y - 1.4) || onLogo(x, y, 0.5) || crosses(from, x, y)) continue;
        if (win ? Math.abs(x) < 2.6 * view.hero + 0.6 && y < 4.75 * view.hero + 1.2 : Math.abs(x) < (kind === 'tall' ? 5.2 : 9) && y < (kind === 'tall' ? 10.7 : 5.9)) continue; // the goat, the figures
        if (StageScene.covered(win, x, y, 1.1)) continue;
        var near = recent.reduce(function (d, r) { return Math.min(d, Math.hypot(r[0] - x, r[1] - y)); }, 99); found++;
        if (near > far) { far = near; best = [x, y]; }
      }
      if (!best) best = [Math.max(-wide, Math.min(wide, from + rnd(-1.5, 1.5))), win ? rnd(4, 6) : view.top - 2 + rnd(-0.4, 1)]; // hardly any sky left: straight up
      recent.push(best); if (recent.length > 7) recent.shift(); return best;
    }
    function launch(o, power) {
      var S = size, x = o.p.position.x, y = 1.42 * S, z = o.p.position.z, to = goal(o), deep = rnd(-2.2, -0.7), i;
      // Next to the logo it bursts further back, at the same place on the screen: the stars pass behind the letters.
      if (!win && onLogo(to[0], to[1], 3.4 * power)) { var f = StageScene.framing(false), far = f.h / 2 / Math.tan(13.5 * PI / 180), q = 1 - (deep = -4.4) / far; to = [to[0] * q, f.y + (to[1] - f.y) * q]; }
      o.open.to = 1; o.open.v += 9; o.shut = 0.5; o.kick.v -= 5; o.glow.emissiveIntensity = 3.2;
      rockets.push({ x0: x, y0: y, z0: z, x1: to[0], y1: to[1], z1: deep, bend: rnd(-0.5, 0.5), age: 0, next: 0, mai: o.mai, power: power, tail: win ? (o.mai ? '#ff7a00' : '#ff3f7a') : (o.mai ? '#ffe27a' : '#ffb3cb') });
      for (i = 0; i < 5; i++) throwOne(smoke, { x: x + rnd(-0.12, 0.12), y: y, z: z, vx: rnd(-1.1, 1.1), vy: rnd(0.5, 1.9), vz: rnd(-0.3, 0.6), drag: 2.4, life: rnd(0.5, 0.9), size: rnd(0.12, 0.26), grow: 0.12, color: '#ffffff' });
      for (i = 0; i < 16; i++) { var a = rnd(-0.6, 0.6), v = rnd(3, 7); throwOne(dots, { x: x, y: y, z: z, vx: Math.sin(a) * v, vy: Math.cos(a) * v, vz: rnd(-1, 1), g: 9, drag: 1, life: rnd(0.3, 0.6), size: rnd(0.03, 0.055), long: 0.2, color: pick(['#ffffff', '#ffd21f', '#ff8a00']) }); }
    }
    function burst(r) {
      var c = LOOKS[(r.mai ? 'mai' : 'dao') + (win ? 'Win' : '')], R = r.power * (kind === 'tall' ? (win ? 2.3 : 2.2) : win ? 2.7 : 2.6), K = 3, OUT = lite ? 56 : 90, i, a, h, q, v;
      // stars to all sides, evenly spread over a sphere
      for (i = 0; i < OUT; i++) {
        h = 1 - 2 * (i + 0.5) / OUT; q = Math.sqrt(1 - h * h); a = i * 2.39996 + r.bend; v = R * K * rnd(0.92, 1.06);
        throwOne(dots, { x: r.x1, y: r.y1, z: r.z1, vx: Math.cos(a) * q * v, vy: h * v, vz: Math.sin(a) * q * v * 0.8, drag: K, g: 1.5, life: rnd(1.15, 1.6), size: 0.09, long: 0.24, color: i % 4 === 0 ? c[1] : c[0], tail: i % 3 === 0 ? c[0] : null, next: 0.1, crackle: !lite && i % 3 === 1, fade: 0.55 });
      }
      for (i = 0; i < 26; i++) { h = 1 - 2 * (i + 0.5) / 26; q = Math.sqrt(1 - h * h); a = i * 2.39996; v = R * K * 0.56; throwOne(dots, { x: r.x1, y: r.y1, z: r.z1, vx: Math.cos(a) * q * v, vy: h * v, vz: Math.sin(a) * q * v, drag: K, g: 1.3, life: rnd(0.9, 1.25), size: 0.08, long: 0.18, color: i % 2 ? c[2] : c[1], fade: 0.5 }); }
      // the blossom in the middle, and small ones thrown out with the stars
      throwOne(blooms[r.mai ? 0 : 1], { x: r.x1, y: r.y1, z: r.z1 + 0.5, vy: 0.5, g: 0.9, drag: 0.4, life: 1.75, size: R * 0.3, grow: 0.16, fade: 0.35, a: 0, b: rnd(-0.25, 0.25), c: rnd(0, 6), vc: rnd(0.6, 1.2) * (r.bend < 0 ? -1 : 1) });
      for (i = 0; i < 5; i++) { a = (i + rnd(0, 0.6)) / 5 * PI * 2; v = R * rnd(1.5, 2.2); throwOne(blooms[i % 2], { x: r.x1, y: r.y1, z: r.z1, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 0.6, vz: rnd(-1, 1), drag: 1.5, g: 2, life: rnd(2, 2.8), size: rnd(0.15, 0.24), va: rnd(-4, 4), vb: rnd(-4, 4), vc: rnd(-3, 3) }); }
      var f = flashes[flashAt]; flashAt = (flashAt + 1) % flashes.length; f.age = 0; f.R = R; f.position.set(r.x1, r.y1, r.z1 - 0.3);
    }
    function moveRockets(dt) {
      rockets = rockets.filter(function (r) {
        r.age += dt; var u = Math.min(1, r.age / FLIGHT), s = u * (1.75 - 0.75 * u), px = r.x, py = r.y; // fast from the mouth, slower towards the top
        r.x = r.x0 + (r.x1 - r.x0) * (0.35 * s + 0.65 * s * s) + Math.sin(s * PI) * r.bend; r.y = r.y0 + (r.y1 - r.y0) * s; r.z = r.z0 + (r.z1 - r.z0) * s * s; if (px === undefined) { px = r.x0; py = r.y0; }
        for (; r.next < r.age; r.next += 0.009) { var m = 1 - Math.min(1, (r.age - r.next) / Math.max(dt, 0.001)); throwOne(dots, { x: px + (r.x - px) * m + rnd(-0.05, 0.05), y: py + (r.y - py) * m, z: r.z, vx: rnd(-0.35, 0.35), vy: rnd(-1.6, -0.4), g: 1.5, life: rnd(0.28, 0.6), size: rnd(0.035, 0.085), color: Math.random() < 0.35 ? '#ffffff' : r.tail, fade: 0.8, grow: 0.01 }); }
        throwOne(dots, { x: r.x, y: r.y, z: r.z + 0.05, vx: r.x - px, vy: r.y - py + 0.01, life: 0.035, size: 0.13, long: 3, color: '#ffffff', grow: 0.001, fade: 0.01 });
        if (u >= 1) { burst(r); return false; } return true;
      });
      flashes.forEach(function (f) { f.age += dt; var u = f.age / 0.42; f.visible = u < 1; if (f.visible) { f.scale.setScalar(f.R * (1.2 + 2.2 * Math.sqrt(u))); f.material.opacity = 0.95 * (1 - u) * (1 - u); } });
    }
    // shots: rockets one after the other from the same lantern, each to its own place and of its own size.
    function fire(n, shots, wait) { var o = boxes[n]; if (o && n < spots.length) for (var i = 0; i < shots; i++) o.queue.push({ at: (wait || 0) + i * 0.17, power: rnd(0.72, 1.12) }); }
    // While waiting: every lantern once per round, in a new order each time.
    var before = -1;
    function turn(many) {
      if (!round.length) { for (var i = 0; i < many; i++) round.splice(Math.floor(Math.random() * (i + 1)), 0, i); if (round[0] === before) round.push(round.shift()); }
      return (before = round.shift());
    }

    // Nothing in the air, every lantern shut.
    function clear() {
      rockets = []; [dots, smoke, blooms[0], blooms[1]].forEach(function (p) { p.list.forEach(function (o) { o.life = 0; }); movePool(p, 0); }); flashes.forEach(function (f) { f.visible = false; f.age = 9; });
      boxes.forEach(function (o) { o.queue = []; o.shut = 0; [o.open, o.kick].forEach(function (s) { s.x = s.v = s.to = 0; }); o.p.position.y = 0; });
    }
    function count() { return lite ? 24 : kind === 'tall' ? 30 : FALL; }

    var beat = -1, since = 0, last = '', still = false, front = 1;
    return {
      spots: function () { return spots; },
      place: function (k, v) {
        kind = k; view = v; H = v.h; round = []; recent = []; size = k === 'tall' ? 1.02 : k === 'tablet' ? 1.12 : 1.06; spots = k === 'tall' ? [-4.65, 0, 4.7] : k === 'tablet' ? [-8.75, -4.45, 4.85, 8.85] : [-9.15, -4.45, 4.85, 9.25];
        boxes.forEach(function (o, i) { o.p.visible = i < spots.length; if (o.p.visible) o.p.position.set(spots[i], 0, 2.5); }); falling.forEach(function (f) { f.im.count = count(); });
      },
      // Live Draw opens: the lanterns pop up one after the other.
      enter: function () { clear(); last = ''; boxes.forEach(function (o, i) { o.grow.x = o.grow.v = 0; o.late = 0.8 + i * 0.14; }); },
      // Slow machine: fewer flowers and sparks.
      setLite: function () { lite = true; falling.forEach(function (f) { f.im.count = count(); }); },
      // party: seconds since the goat landed on the winner card; the shots follow its hops (js/stage-3d.js).
      run: function (dt, t, state, quiet, party) {
        var many = spots.length, b; win = state === 'win'; since += dt;
        if (quiet !== still) { still = quiet; clear(); }
        if (state !== last) { boxes.forEach(function (o) { o.queue = []; }); if (win && !quiet) for (b = 0; b < many; b++) fire(b, 2, b === 0 || b === many - 1 ? 0 : 0.18); beat = -1; since = last ? 0 : -1.4; last = state; }
        boxes.forEach(function (o, i) {
          if (!o.p.visible) return;
          var to = !win ? spots[i] : kind === 'tall' ? [-4.65, -2.6, 4.7][i] : [-8.5, -5.3, 6.5, 8.7][i] * (kind === 'tablet' ? 0.97 : 1); o.p.position.x += (to - o.p.position.x) * (quiet ? 1 : Math.min(1, dt * 7));
          if (quiet) o.grow.x = 1; else if (o.late > 0) o.late -= dt; else step(o.grow, dt);
          o.p.scale.setScalar(size * Math.max(0.0001, o.grow.x));
        });
        if (!quiet) {
          if (win && party > 0.4) {
            // Outer pair, inner pair, outer pair, then all of them while the goat rears up.
            var c = (party - 0.4) / 3.6, n = Math.floor(c), q = (c - n) * 3.6; b = n * 4 + (q < 0.7 ? 0 : q < 1.4 ? 1 : q < 2.1 ? 2 : 3);
            if (b !== beat) { beat = b; if (b % 4 === 3) for (n = 0; n < many; n++) fire(n, 2, n * 0.12); else if (b % 4 === 1) { fire(1, 2); if (many > 3) fire(2, 2, 0.1); } else { fire(0, 2); fire(many - 1, 2, 0.1); } }
          } else if (state === 'idle') { b = Math.floor((since - 0.9) / 1.4); if (b >= 0 && b !== beat) { beat = b; fire(turn(many), Math.random() < 0.45 ? 2 : 1); } }
          boxes.forEach(function (o) {
            o.queue = o.queue.filter(function (s) { s.at -= dt; if (s.at > 0) return true; launch(o, s.power); return false; });
            o.shut -= dt; if (o.shut < 0) o.open.to = 0; step(o.open, dt); o.p.position.y = Math.max(-0.12, step(o.kick, dt) * 0.35); o.glow.emissiveIntensity += ((state === 'spin' ? 0.7 : 1) + 0.18 * Math.sin(t * 2.6 + o.n) - o.glow.emissiveIntensity) * Math.min(1, dt * 5);
          });
          moveRockets(dt); [dots, smoke, blooms[0], blooms[1]].forEach(function (p) { movePool(p, dt); });
        }
        layLids();
        // During a draw no blossom falls in front of the wheel: the names and the code must stay readable.
        var W = kind === 'tall' ? 6.6 : 12.5, shown = count(), busy = state === 'spin' || state === 'land'; front += ((busy ? 0 : 1) - front) * (quiet ? 1 : Math.min(1, dt * 5));
        // Nor behind the prize title: the letters stand on the bare backdrop. Nor in front of the logo. far: from the camera to the wheel (its angle is 27 degrees).
        var room = StageScene.framing(win), far = room.h / 2 / Math.tan(13.5 * PI / 180);
        falling.forEach(function (f) {
          for (var i = 0; i < shown; i++) {
            var o = f.list[i]; if (!quiet) { o.y -= dt * o.v / (H * 1.35); if (o.y < 0) { o.y = 1; o.u = rnd(-1, 1); } }
            d.position.set(o.u * W + Math.sin(t * o.w + o.p) * 0.75, o.y * H * 1.35 - 1.4, o.z);
            var q = far / (far - o.z), X = d.position.x * q, Y = room.y + (d.position.y - room.y) * q, away = o.z > (win ? view.sign : view.board)[2] - 1 && onLogo(X, Y, 0.3) || !win && StageScene.covered(false, X, Y, 0.45) ? 0 : 1; o.k = quiet || o.k === undefined ? away : o.k + (away - o.k) * Math.min(1, dt * 7);
            d.rotation.set(Math.sin(t * o.w * 1.1 + o.p) * 0.9, Math.cos(t * o.w * 0.9 + o.p) * 0.9, o.p + t * o.w * 0.8); d.scale.setScalar(o.s * Math.max(0.0001, Math.min(1, o.y * 12, (1 - o.y) * 12) * (o.z > -1 ? front : 1) * o.k)); d.updateMatrix(); f.im.setMatrixAt(i, d.matrix);
          }
          f.im.instanceMatrix.needsUpdate = true;
        });
      }
    };
  };
})(window);
