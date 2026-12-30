/*
 * stage-goat.js
 * The mechanical goat of the 2027 set, after the factory's own model: laser-cut
 * sheet metal slotted together (ribs across a spine plate, neck plates side by
 * side, saw-cut horns), powder coated red, cream and yellow, bolted joints.
 * It has a skeleton: hips, knees and hooves are placed so the hooves stay on the
 * ground while the body moves; neck, head, ears, beard, tail and ribs follow.
 * Presentation only; js/stage-3d.js says where it stands and what it does.
 * Hooves on y = 0, about 4.6 high, built walking towards +z and turned by YAW.
 */
(function (global) {
  'use strict';
  global.buildStageGoat = function (T, scene, flowers) {
    var PI = Math.PI, YAW = -0.95, SIZE = 0.97, TH = 0.055, ENV = scene.environment;
    var PAINT = new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 0.55, clearcoatRoughness: 0.3, envMap: ENV, envMapIntensity: 0.65 });
    var METAL = new T.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 0.27, envMap: ENV, envMapIntensity: 1.9 });
    var LAMP = new T.MeshStandardMaterial({ vertexColors: true, emissive: '#ffb81f', emissiveIntensity: 1, roughness: 0.4 });
    // [material, colour of the sheet, colour of the cut edge]
    function look(m, face, edge) { return { m: m, face: new T.Color(face), edge: new T.Color(edge || face) }; }
    var red = look(PAINT, '#dc1a38', '#ff5a6c'), cream = look(PAINT, '#fff1d6', '#ffffff'), gold = look(PAINT, '#ffb400', '#ffdc63'), dark = look(PAINT, '#1b2a33');
    var iron = look(METAL, '#5d6b75'), brass = look(METAL, '#ffbe3d', '#ffe08a'), amber = look(LAMP, '#ffb81f');

    /* ---------- small helpers ---------- */
    function group(p, x, y, z) { var g = new T.Group(); g.position.set(x || 0, y || 0, z || 0); p.add(g); return g; }
    function add(geo, c, p, x, y, z, rx, ry, rz) {
      if (geo.index) geo = geo.toNonIndexed();
      var n = geo.attributes.position.count, colors = new Float32Array(n * 3), i;
      for (i = 0; i < n; i++) c.face.toArray(colors, i * 3);
      geo.groups.forEach(function (g) { if (g.materialIndex === 1 && geo.type === 'ExtrudeGeometry') for (i = g.start; i < g.start + g.count; i++) c.edge.toArray(colors, i * 3); });
      geo.setAttribute('color', new T.BufferAttribute(colors, 3)); geo.deleteAttribute('uv'); geo.clearGroups();
      var o = new T.Mesh(geo, c.m); o.position.set(x || 0, y || 0, z || 0); o.rotation.set(rx || 0, ry || 0, rz || 0); o.castShadow = o.receiveShadow = true; p.add(o); return o;
    }
    function cyl(r, h, sides) { return new T.CylinderGeometry(r, r, h, sides || 28); }
    function trace(path, pts) { pts.forEach(function (p, i) { if (i) path.lineTo(p[0], p[1]); else path.moveTo(p[0], p[1]); }); return path; }
    // A cut sheet; holes are [x, y, radius].
    function sheet(pts, holes, depth) {
      var s = trace(new T.Shape(), pts); s.closePath();
      (holes || []).forEach(function (h) { var q = new T.Path(); q.absarc(h[0], h[1], h[2], 0, PI * 2, true); s.holes.push(q); });
      var g = new T.ExtrudeGeometry(s, { depth: depth || TH, bevelEnabled: true, bevelSize: 0.009, bevelThickness: 0.009, bevelSegments: 2, curveSegments: 18 }); g.translate(0, 0, -(depth || TH) / 2); return g;
    }
    // Sheet along the body, outline as [z, y]; and across it, outline as [x, y].
    function side(pts, c, p, x, holes, depth) { return add(sheet(pts, holes, depth).rotateY(-PI / 2), c, p, x); }
    function cross(pts, c, p, z, holes, depth) { return add(sheet(pts, holes, depth), c, p, 0, 0, z); }
    function bolt(p, x, y, z, r, s) { add(cyl(r * 1.5, r * 0.45), iron, p, x, y, z, 0, 0, PI / 2); add(cyl(r, r, 6), brass, p, x + s * r * 0.55, y, z, 0, 0, PI / 2); }
    function mirror(half) { return half.concat(half.slice().reverse().map(function (p) { return [-p[0], p[1]]; })); }
    function move(pts, z, y) { return pts.map(function (p) { return [p[0] - z, p[1] - y]; }); }
    function teeth(a, b, n, h) {
      var out = [], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      for (var i = 0; i < n; i++) { var u = (i + 0.78) / n; out.push([a[0] + dx * i / n, a[1] + dy * i / n], [a[0] + dx * u - dy / L * h, a[1] + dy * u + dx / L * h]); } return out;
    }
    function gear(teethCount, r, depth) {
      var pts = [], h = r * 0.18, w = PI / teethCount, holes = [[0, 0, 0.05]], i;
      for (i = 0; i < teethCount; i++) [[r - h, -0.62], [r, -0.36], [r, 0.36], [r - h, 0.62]].forEach(function (k) { var a = i / teethCount * PI * 2 + k[1] * w; pts.push([Math.cos(a) * k[0], Math.sin(a) * k[0]]); });
      for (i = 0; i < 5; i++) holes.push([Math.cos(i / 5 * PI * 2) * r * 0.54, Math.sin(i / 5 * PI * 2) * r * 0.54, r * 0.18]); return sheet(pts, holes, depth);
    }
    function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
    function mix(a, b, t) { return a + (b - a) * t; }
    function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
    var springs = [];
    function spring(k, c) { var s = { x: 0, v: 0, to: 0, k: k, c: c }; springs.push(s); return s; }

    /* ---------- body ---------- */
    var MID = 1.6, BACK = -0.15; // the body tilts around this point [y, z]
    var root = group(scene), body = group(root), frame = group(body), trunk = group(frame, 0, MID, BACK), shell = group(trunk, 0, -MID, -BACK), i;
    frame.rotation.y = YAW; frame.scale.setScalar(SIZE);
    var parts = [trunk], ribs = [], gears = [];
    for (i = 0; i < 9; i++) {
      var t = i / 8, z = -1.12 + 1.48 * t, end = Math.sin(Math.min(1, t * 4 + 0.35) * PI / 2), w = (0.5 + 0.05 * Math.sin(t * PI)) * (0.62 + 0.38 * end);
      var top = 2.4 - 0.13 * Math.sin(t * PI) + 0.06 * t - (1 - end) * 0.25, low = 1.42 + (1 - end) * 0.1 - 0.06 * t, mid = (top + low) / 2, H = (top - low) / 2;
      var rib = group(shell, 0, mid, z); ribs.push({ o: rib, y: mid, s: spring(150 + i * 26, 9) }); parts.push(rib);
      cross(mirror(move([[0.09, low - 0.06], [0.13, low], [w * 0.62, low + H * 0.12], [w * 0.95, mid - H * 0.45], [w, mid + H * 0.05], [w * 0.9, mid + H * 0.55], [w * 0.6, top - H * 0.14], [0.17, top], [0.13, top + 0.05], [0.05, top + 0.05]], 0, mid)), i % 2 ? cream : red, rib, 0);
    }
    side([[-1.2, 2.02], [-1.16, 2.3], [-0.9, 2.44], [-0.4, 2.36], [0.4, 2.5], [0.4, 2.3], [-0.4, 2.2], [-0.95, 2.22]], red, shell, 0);
    [-1, 1].forEach(function (s) {
      side([[-1.2, 1.5], [-1.12, 1.84], [-0.72, 1.74], [-0.3, 1.62], [0.2, 1.62], [0.5, 1.78], [0.82, 1.86], [0.96, 1.6], [0.86, 1.3], [0.5, 1.3], [0.2, 1.42], [-0.3, 1.42], [-0.6, 1.34], [-0.98, 1.28]], red, shell, s * 0.33);
      for (var j = 0; j < 4; j++) add(new T.RoundedBoxGeometry(0.07, 0.07, 0.12, 2, 0.01), cream, shell, s * 0.35, 1.51, -0.42 + j * 0.2); // tabs through their slots
      var g = group(shell, s * 0.52, 2.0, 0.64); add(gear(14, 0.25, 0.06).rotateY(PI / 2), brass, g); bolt(g, s * 0.04, 0, 0, 0.05, s); gears.push({ o: g, way: s }); parts.push(g);
    });

    /* ---------- legs: hip, knee and hoof ---------- */
    // Joints as [z, y]; the front knee bends forward, the hock backward.
    var FORE = { bend: 1, hip: [0.6, 1.55], knee: [0.6, 0.88], foot: [0.58, 0.24],
      upper: [[0.36, 1.74], [0.62, 1.8], [0.84, 1.68], [0.86, 1.32], [0.75, 1.02], [0.72, 0.84], [0.66, 0.77], [0.54, 0.77], [0.47, 0.84], [0.42, 1.02], [0.32, 1.32]], holes: [[0.59, 1.2, 0.085]],
      lower: [[0.5, 0.96], [0.56, 1.0], [0.65, 1.0], [0.71, 0.94], [0.71, 0.8], [0.65, 0.45], [0.66, 0.2], [0.5, 0.2], [0.49, 0.45], [0.48, 0.8]],
      hoof: [[0.47, 0.3], [0.68, 0.3], [0.73, 0.18], [0.83, 0], [0.46, 0], [0.48, 0.16]] };
    var HIND = { bend: -1, hip: [-0.86, 1.55], knee: [-0.98, 0.92], foot: [-0.86, 0.24],
      upper: [[-1.16, 1.72], [-0.86, 1.82], [-0.5, 1.62], [-0.5, 1.3], [-0.7, 1.04], [-0.85, 0.86], [-0.93, 0.8], [-1.05, 0.82], [-1.12, 0.92], [-1.04, 1.12], [-1.2, 1.42]], holes: [[-0.85, 1.18, 0.085]],
      lower: [[-1.12, 0.98], [-1.05, 1.05], [-0.92, 1.04], [-0.85, 0.94], [-0.77, 0.45], [-0.77, 0.2], [-0.95, 0.2], [-0.97, 0.45], [-1.1, 0.84]],
      hoof: [[-0.97, 0.3], [-0.76, 0.3], [-0.71, 0.18], [-0.61, 0], [-0.98, 0], [-0.96, 0.16]] };
    function angle(a, b) { return Math.atan2(b[0] - a[0], b[1] - a[1]); }
    // phases: [walking and trotting, galloping]
    var legs = [[-1, FORE, 0.5, 0.5], [1, FORE, 0, -0.4], [-1, HIND, 0, 0], [1, HIND, 0.5, 0.1]].map(function (l) {
      var s = l[0], d = l[1], x = s * 0.42, hip = group(shell, 0, d.hip[1], d.hip[0]), knee = group(hip, 0, d.knee[1] - d.hip[1], d.knee[0] - d.hip[0]), foot = group(knee, 0, d.foot[1] - d.knee[1], d.foot[0] - d.knee[0]);
      side(move(d.upper, d.hip[0], d.hip[1]), cream, hip, x, d.holes.map(function (h) { return [h[0] - d.hip[0], h[1] - d.hip[1], h[2]]; })); bolt(hip, x + s * 0.05, 0, 0, 0.085, s);
      side(move(d.lower, d.knee[0], d.knee[1]), red, knee, x + s * 0.07); bolt(knee, x + s * 0.115, 0, 0, 0.055, s);
      side(move(d.hoof, d.foot[0], d.foot[1]), gold, foot, x, null, 0.13); bolt(foot, x + s * 0.1, 0, 0, 0.032, s);
      add(sheet([[x - 0.12, -0.24], [x + 0.12, -0.24], [x + 0.09, -0.08], [x - 0.09, -0.08]]), gold, foot, 0, 0, 0.05);
      parts.push(hip, knee, foot);
      return { d: d, hip: hip, knee: knee, foot: foot, trot: l[2], run: l[3], side: s, fore: d === FORE, z: d.foot[0], y: d.foot[1], curl: 0, a1: angle(d.hip, d.knee), a2: angle(d.knee, d.foot), L1: Math.hypot(d.knee[0] - d.hip[0], d.knee[1] - d.hip[1]), L2: Math.hypot(d.foot[0] - d.knee[0], d.foot[1] - d.knee[1]) };
    });

    /* ---------- tail, neck, head ---------- */
    var tail = group(shell, 0, 2.2, -1.14); parts.push(tail); side([[0.06, -0.12], [0.02, 0.1], [-0.2, 0.5], [-0.24, 0.12], [-0.12, -0.08]], gold, tail, 0);
    var neck = group(shell, 0, 1.95, 0.62); parts.push(neck);
    var NECK = [[0.26, 2.3], [0.42, 2.56], [0.52, 2.9], [0.56, 3.2], [0.92, 3.2]].concat(teeth([1.0, 3.02], [1.12, 1.8], 7, 0.07), [[0.98, 1.5], [0.74, 1.3], [0.36, 1.44]]);
    [[0, 1], [0.13, 0.95], [0.26, 0.86], [0.37, 0.7]].forEach(function (q, j) {
      (q[0] ? [-1, 1] : [1]).forEach(function (s) {
        var pts = NECK.map(function (p) { return [0.7 + (p[0] - 0.7) * q[1], 2 + (p[1] - 2) * q[1]]; }); if (q[0] > 0.2) pts = pts.map(function (p) { return [p[0], Math.min(p[1], 3.02 - q[0] * 0.9)]; });
        side(move(pts, 0.62, 1.95), j % 2 ? cream : red, neck, s * q[0]);
      });
    });
    [[1.75, 0.44], [2.25, 0.38], [2.62, 0.3]].forEach(function (y) { cross([[-y[1], y[0] - 1.98], [y[1], y[0] - 1.98], [y[1], y[0] - 1.92], [-y[1], y[0] - 1.92]], red, neck, 0.1, null, 0.3); });

    var head = group(neck, 0, 1.17, 0.28), skull = group(head), K = 1.36; skull.scale.setScalar(K); parts.push(head);
    side([[-0.32, 0.12], [-0.2, 0.36], [0.06, 0.46], [0.3, 0.36], [0.5, 0.12], [0.76, -0.14], [0.82, -0.3], [0.74, -0.42], [0.5, -0.4], [0.3, -0.34], [0.16, -0.32], [-0.1, -0.24], [-0.3, -0.12]], cream, skull, 0);
    function slab(z, y, w, h, tilt, c) { add(sheet([[-w * 0.62, h / 2], [-w, h * 0.1], [-w * 0.7, -h / 2], [w * 0.7, -h / 2], [w, h * 0.1], [w * 0.62, h / 2]]), c, skull, 0, y, z, tilt); }
    slab(0.36, 0.3, 0.2, 0.26, -0.75, red); slab(0.6, 0.02, 0.16, 0.2, -0.75, cream); slab(0.8, -0.27, 0.15, 0.18, 0.1, red); slab(-0.22, 0.08, 0.27, 0.34, 0.2, cream); slab(0.2, -0.24, 0.24, 0.14, 0.2, cream);
    var beard = group(skull, 0, -0.36, 0.46); parts.push(beard); side([[0.1, -0.03], [0.14, -0.26], [0.06, -0.64], [-0.08, -0.34], [-0.16, 0.02]], cream, beard, 0);
    var open = group(skull), stars = group(skull), ears = [], eyes = []; parts.push(open, stars);
    [-1, 1].forEach(function (s) {
      side([[-0.3, 0.1], [-0.18, 0.32], [0.08, 0.4], [0.28, 0.3], [0.46, 0.08], [0.68, -0.14], [0.72, -0.28], [0.64, -0.36], [0.42, -0.34], [0.14, -0.28], [-0.12, -0.2], [-0.28, -0.1]], cream, skull, s * 0.11, [[0.62, -0.2, 0.035]]);
      side([[-0.24, 0.06], [-0.12, 0.27], [0.1, 0.32], [0.28, 0.2], [0.4, 0.0], [0.34, -0.18], [0.1, -0.22], [-0.14, -0.14]], red, skull, s * 0.22, [[0.12, 0.07, 0.115]]);
      side([[0.08, -0.02], [0.08, -0.22], [0, -0.46], [-0.08, -0.24], [-0.12, 0.02]], red, beard, s * 0.06);
      // eye: a lamp behind the cut hole, the pupil follows what the goat looks at
      add(cyl(0.13, 0.03), dark, skull, s * 0.2, 0.07, 0.12, 0, 0, PI / 2);
      var eye = group(open, s * 0.25, 0.07, 0.12), pupil = group(eye, s * 0.014); eyes.push({ o: eye, pupil: pupil }); parts.push(eye, pupil);
      add(cyl(0.09, 0.03), amber, eye, 0, 0, 0, 0, 0, PI / 2); add(cyl(0.042, 0.02), dark, pupil, 0, 0, 0, 0, 0, PI / 2); add(new T.SphereGeometry(0.014, 8, 6), cream, pupil, s * 0.012, 0.018, 0.018);
      var star = []; for (var j = 0; j < 10; j++) { var a = j / 10 * PI * 2 + PI / 2, r = j % 2 ? 0.07 : 0.15; star.push([Math.cos(a) * r + 0.12, Math.sin(a) * r + 0.07]); } side(star, amber, stars, s * 0.262, null, 0.02);
      var ear = group(skull, s * 0.24, 0.12, -0.16); ears.push({ o: ear, side: s, s: spring(130, 7) }); parts.push(ear); add(sheet([[0, -0.07], [s * 0.2, -0.13], [s * 0.5, -0.05], [s * 0.24, 0.1], [0, 0.07]]), red, ear, 0, 0, 0, 0, s * 0.35);
      // horn: one saw-cut arc with lightening holes
      var horn = group(skull, s * 0.15, 0.3, 0.02), out = [], inn = [], holes = []; horn.rotation.set(0, s * 0.16, -s * 0.2, 'ZYX'); horn.scale.setScalar(0.66);
      function at(u, off) { var a = -0.12 + u * 1.02 * PI, r = 1.06 - u * 0.24 + off; return [-1 + Math.cos(a) * r, 0.18 + Math.sin(a) * r * 1.06]; }
      function wide(u) { return 0.19 * (1 - u * 0.86); }
      for (j = 0; j < 12; j++) { var u0 = j / 12, u1 = (j + 0.82) / 12; out.push(at(u0, wide(u0) * 0.86), at(u1, wide(u1) + 0.055 * (1 - u1 * 0.5))); }
      for (j = 0; j <= 26; j++) inn.push(at(1 - j / 26, -wide(1 - j / 26)));
      [0.1, 0.24, 0.38, 0.52].forEach(function (u) { var q = at(u, 0); holes.push([q[0], q[1], 0.07 * (1 - u * 0.75)]); });
      side(out.concat([at(1.03, 0)], inn), gold, horn, 0, holes, 0.09);
    });
    var bloom = new T.Mesh(flowers[0], flowers.material); bloom.position.set(0.24, 0.42, 0.24); bloom.rotation.set(-0.2, 0.7, 0); bloom.scale.setScalar(0.15); bloom.castShadow = true; skull.add(bloom);

    /* ---------- one mesh per material in every moving part: far fewer draw calls ---------- */
    parts.slice().reverse().forEach(function (owner) {
      var lists = new Map(), gone = []; owner.updateWorldMatrix(true, true); var inverse = owner.matrixWorld.clone().invert();
      (function walk(o) {
        if (o !== owner && parts.indexOf(o) >= 0) return;
        if (o.isMesh && o !== bloom) { var g = o.geometry.clone(); g.applyMatrix4(inverse.clone().multiply(o.matrixWorld)); if (!lists.has(o.material)) lists.set(o.material, []); lists.get(o.material).push(g); gone.push(o); }
        o.children.slice().forEach(walk);
      })(owner);
      gone.forEach(function (o) { o.parent.remove(o); o.geometry.dispose(); });
      lists.forEach(function (list, m) { var o = new T.Mesh(T.mergeGeometries(list), m); o.castShadow = o.receiveShadow = true; owner.add(o); });
    });

    /* ---------- movement ---------- */
    var crouch = spring(190, 15), tilt = spring(130, 15), back = spring(110, 18), yaw = spring(46, 11), nod = spring(80, 11), roll = spring(120, 7), chin = spring(90, 6), flick = spring(120, 7), aloft = spring(200, 27), rear = spring(60, 13), bend = spring(30, 11);
    var leap = false, late = 0, stride = 0, gallop = 0, pace = 0, turn = 0, wasUp = false, act = { name: '', at: 0, next: 2.5 }, blink = 2, clock = 0;

    // Two-bone reach: turns hip and knee so that the foot joint is at [z, y] of the ground under the body.
    function reach(leg, z, y, curl) {
      var c = Math.cos(trunk.rotation.x), n = Math.sin(trunk.rotation.x), d = leg.d;
      var dy = y - trunk.position.y, dz = z - trunk.position.z, ly = dy * c + dz * n + MID - d.hip[1], lz = -dy * n + dz * c + BACK - d.hip[0];
      var full = leg.L1 + leg.L2 - 0.004, far = Math.max(0.35, Math.hypot(ly, lz)), soft = 0.07; // nearly straight: it slows down instead of snapping
      var D = far > full - soft ? full - soft * Math.exp(-(far - full + soft) / soft) : far, aim = Math.atan2(lz, ly);
      var open = Math.acos(clamp((leg.L1 * leg.L1 + D * D - leg.L2 * leg.L2) / (2 * leg.L1 * D), -1, 1)) * -d.bend, a = aim + open;
      var ky = Math.cos(a) * leg.L1, kz = Math.sin(a) * leg.L1, b = Math.atan2(Math.sin(aim) * D - kz, Math.cos(aim) * D - ky);
      leg.hip.rotation.x = a - leg.a1; leg.knee.rotation.x = (b - leg.a2) - (a - leg.a1); leg.foot.rotation.x = -(b - leg.a2) - trunk.rotation.x + curl;
    }

    /*
     * s.face: idle, spin or win. s.speed: wheel under its hooves in goat lengths per second. s.round: how curved the ground is.
     * s.jump: below 0 it crouches, 0 to 1 in the air, 1 standing. s.lift: height of a hop. s.rear: stands on its hind legs.
     * s.turn: the turn of the whole goat, s.look: where the head should point (0 = audience), s.bow: looks down.
     */
    root.run = function (dt, s) {
      var quiet = s.quiet, up = s.jump > 0 && s.jump < 1, hopping = s.lift > 0.07, inAir = up || hopping, i, v = quiet ? 0 : s.speed;
      dt = Math.min(dt, 0.05); clock += dt; var t = quiet ? 0 : clock;
      pace += (Math.min(1, v / 1.6) - pace) * Math.min(1, dt * 10); if (quiet) pace = 0;
      gallop += ((v > 4.5 ? 1 : 0) - gallop) * Math.min(1, dt * 3); if (quiet) gallop = 0;
      var duty = mix(0.56, 0.42, gallop), step = mix(0.36, 0.6, gallop) * pace;
      stride += dt * Math.min(2.6, step > 0.01 ? v * duty / (2 * step) : 0); // hooves match the rim until it is faster than legs can go
      turn += dt * (0.5 + Math.min(9, v * 1.2)); gears.forEach(function (g) { g.o.rotation.x = turn * g.way; });

      // small habits while it waits
      var resting = s.face === 'idle' && s.jump === 1 && !hopping && pace < 0.05 && !quiet;
      if (!resting) { act.name = ''; act.next = Math.max(act.next, clock + 0.8); }
      else if (act.name && clock > act.at + 1.5) { act.name = ''; act.next = clock + 1.2 + Math.random() * 2; }
      else if (!act.name && clock > act.next) { act.name = ['paw', 'shake', 'flick', 'nod'][Math.floor(Math.random() * 4)]; act.at = clock; if (act.name === 'flick') ears[Math.random() < 0.5 ? 0 : 1].s.v += 14; }
      var a = act.name ? (clock - act.at) / 1.5 : 0, swell = Math.sin(clamp(a, 0, 1) * PI);

      // body: crouch before a jump, tuck in the air, sink on landing
      if (wasUp && !inAir) { crouch.v -= up || s.jump === 1 && !s.party ? 5.4 : 3.6; tilt.v += 1.6; chin.v -= 6; ears.forEach(function (e) { e.s.v -= 9; }); ribs.forEach(function (r) { r.s.v -= 1.6; }); }
      wasUp = inAir;
      crouch.to = s.jump < 0 ? -0.36 : inAir ? 0.02 : -0.05 - 0.13 * pace - (act.name === 'nod' ? 0.05 * swell : 0);
      rear.to = s.rear ? 1 : 0; aloft.to = inAir ? 1 : 0;
      tilt.to = s.jump < 0 ? -0.06 : up ? -0.34 * Math.cos(s.jump * PI) : hopping ? -0.12 : 0;
      back.to = s.jump < 0 ? -0.1 : 0;
      var rel = clamp(s.look - YAW - s.turn, -1.05, 1.05); yaw.to = rel; bend.to = s.bow + (act.name === 'nod' ? 0.5 * swell : 0);
      nod.to = -0.6 * tilt.to; roll.to = act.name === 'shake' ? Math.sin(a * 34) * 0.3 * swell : s.face === 'win' ? Math.sin(t * 5.1) * 0.09 : Math.sin(t * 1.3) * 0.03;
      ears.forEach(function (e) { e.s.to = s.face === 'spin' ? 0.25 : Math.sin(t * 2.1 + e.side) * 0.08; }); flick.to = Math.sin(t * (s.face === 'win' ? 17 : 5.5)) * (s.face === 'win' ? 0.6 : 0.22); chin.to = 0;
      ribs.forEach(function (r) { r.s.to = 0; });
      springs.forEach(function (p) {
        if (quiet) { p.x = p === yaw || p === bend ? p.to : 0; p.v = 0; return; }
        for (var left = dt; left > 0.0001; left -= 1 / 120) { var h = Math.min(left, 1 / 120); p.v += (p.k * (p.to - p.x) - p.c * p.v) * h; p.x += p.v * h; }
      });
      var w = 2 * PI * stride, bob = pace * (mix(0.035, 0.075, gallop) * Math.cos(2 * w + 0.4)), sway = -pace * mix(0.02, 0.15, gallop) * Math.sin(w), R = clamp(rear.x, 0, 1.1);
      trunk.position.set(0, MID + clamp(crouch.x, -0.6, 0.1) + bob + (quiet ? 0 : Math.sin(t * 2.4) * 0.008) + R * 0.12, BACK + back.x - R * 0.12);
      trunk.rotation.x = tilt.x + sway - R * 0.6; trunk.rotation.z = pace * (1 - gallop) * 0.03 * Math.sin(w);

      // hooves
      var air = clamp(aloft.x, 0, 1); if (inAir) { leap = up; late = up ? ease((s.jump - 0.35) / 0.45) : 0; } // kept while the legs come down
      legs.forEach(function (leg) {
        var d = leg.d, u = stride + mix(leg.trot, leg.run, gallop), z = d.foot[0], y = d.foot[1], curl = 0, k; u -= Math.floor(u);
        if (u < duty) z += step * (1 - 2 * u / duty);
        else { k = (u - duty) / (1 - duty); z += step * (2 * ease(k) - 1); y += Math.sin(k * PI) * (leg.fore ? 0.34 : 0.26) * pace; curl = Math.sin(k * PI) * 0.9 * pace * (1 - k * 0.5); }
        y -= s.round * z * z / 2;
        if (act.name === 'paw' && leg.fore && leg.side < 0) { k = a * 3 % 1; var on = Math.min(1, swell * 2.2); z += Math.sin(k * 2 * PI) * 0.17 * on + 0.08 * on; y += Math.max(0, Math.cos(k * 2 * PI)) * 0.2 * on; curl += 0.35 * on; }
        if (R > 0.01 && leg.fore) { z = mix(z, 1.18 + Math.sin(t * 11 + leg.side * 1.4) * 0.16, Math.min(1, R)); y = mix(y, 1.28 + Math.cos(t * 11 + leg.side * 1.4) * 0.14, Math.min(1, R)); curl += 0.9 * Math.min(1, R); }
        if (air > 0.001) {
          var h = d.hip, fz = leap ? leg.fore ? mix(0.16, 0.36, late) : mix(-0.68, 0.14, late) : leg.fore ? 0.2 : -0.24, fy = leap ? leg.fore ? mix(-0.72, -1.22, late) : mix(-1.12, -0.95, late) : leg.fore ? -0.86 : -1.08;
          z = mix(z, h[0] + fz, air); y = mix(y, h[1] + fy, air); curl = mix(curl, leg.fore ? mix(1.1, 0.1, late) : mix(0.9, 0.2, late), air);
        }
        reach(leg, z, y, curl);
      });

      // neck and head share the turn; everything loose follows
      var down = bend.x, level = trunk.rotation.x;
      neck.rotation.set(down * 0.75 - level * 0.45 - pace * 0.05 + crouch.v * 0.012, yaw.x * 0.38, 0); head.rotation.set(down * 0.75 + nod.x * 0.4 - level * 0.35 - crouch.v * 0.02, yaw.x * 0.62, roll.x);
      beard.rotation.x = chin.x * 0.6 + sway * 1.6 - crouch.v * 0.03; beard.rotation.z = -roll.x * 0.8;
      tail.rotation.set(-0.1 - pace * 0.35 + crouch.v * 0.04, 0, flick.x);
      ears.forEach(function (e) { e.o.rotation.z = -e.side * (0.16 + e.s.x - bob * 1.6); e.o.rotation.y = e.side * pace * 0.5; });
      ribs.forEach(function (r, n) { r.o.position.y = r.y + clamp(r.s.x, -0.07, 0.07); r.o.rotation.x = pace * 0.05 * Math.sin(w - n * 0.55) + crouch.v * 0.008 * (n / 4 - 1); var b = quiet ? 1 : 1 + Math.sin(t * 2.4 - n * 0.12) * 0.012; r.o.scale.set(b, b, 1); });

      if (clock > blink + 0.14) blink = clock + 1.6 + Math.random() * 3.2;
      var lid = !quiet && clock > blink ? 0.12 : s.face === 'spin' ? 1.16 : 1;
      eyes.forEach(function (e) { e.o.scale.y = lid; e.pupil.position.z = clamp(rel * -0.02 + 0.02, -0.03, 0.036); e.pupil.position.y = -0.045 * clamp(down * 2, 0, 1); });
      stars.visible = s.face === 'win'; open.visible = !stars.visible;
    };
    root.body = body; root.run(0, { face: 'idle', speed: 0, round: 0, jump: 1, lift: 0, rear: false, turn: 0, look: -0.6, bow: 0, quiet: true });
    return root;
  };
})(window);
