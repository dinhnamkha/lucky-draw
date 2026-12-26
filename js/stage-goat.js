/*
 * stage-goat.js
 * The mechanical goat of the 2027 set, built from what the factory makes:
 * bent steel pipe (horns, tail, frame), stamped sheet with pressed ribs and
 * punched holes (body, ears), hydraulic legs, bolts and gears.
 * Presentation only; js/stage-3d.js places and animates it.
 * Feet on y = 0, about 4.4 high, body turned three quarters, head to the audience.
 */
(function (global) {
  'use strict';
  global.buildStageGoat = function (T, scene, flowers) {
    var PI = Math.PI, YAW = -0.78, ENV = scene.environment, UP = new T.Vector3(0, 1, 0), FWD = new T.Vector3(0, 0, 1);
    function material(color, o) { return new T.MeshPhysicalMaterial(Object.assign({ color: color, envMap: ENV, envMapIntensity: 0.7 }, o)); }
    function metal(color, rough, shine) { return material(color, { metalness: 1, roughness: rough, envMapIntensity: shine }); }
    function light(color, power) { return new T.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: power }); }
    var steel = metal('#aebac2', 0.3, 1.75), chrome = metal('#eef3f6', 0.1, 1.6), iron = metal('#5d6b75', 0.42, 1.5), brass = metal('#ffc04a', 0.25, 2);
    var red = material('#e01d3a', { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 }), dark = material('#18242c', { roughness: 0.45, metalness: 0.3 });
    var glass = material('#08131a', { roughness: 0.06, clearcoat: 1 }), hole = new T.MeshBasicMaterial({ color: '#0b1418' }), yellow = material('#ffc61a', { roughness: 0.4 });
    var amber = light('#ffb81f', 0.85), pink = light('#ff5f8a', 0.7);

    function group(p, x, y, z) { var g = new T.Group(); g.position.set(x || 0, y || 0, z || 0); p.add(g); return g; }
    function add(geo, m, p, x, y, z, rx, ry, rz) {
      var o = new T.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); o.rotation.set(rx || 0, ry || 0, rz || 0); o.castShadow = o.receiveShadow = true; p.add(o); return o;
    }
    function cyl(top, bottom, h, sides) { return new T.CylinderGeometry(top, bottom, h, sides || 32); }
    function ring(R, r, arc) { return new T.TorusGeometry(R, r, 10, 40, arc || PI * 2); }
    function box(w, h, d, r) { return new T.RoundedBoxGeometry(w, h, d, 4, r); }
    function v(a) { return new T.Vector3(a[0], a[1], a[2]); }
    function rod(m, p, a, b, r) {
      var A = v(a), d = v(b).sub(A), o = add(cyl(r, r, d.length(), 20), m, p); o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(UP, d.normalize()); return o;
    }
    function curve(points) { return new T.CatmullRomCurve3(points.map(v)); }
    function pipe(m, p, points, r) { return add(new T.TubeGeometry(curve(points), 48, r, 18, false), m, p); }
    function onCurve(o, c, t, axis) { o.position.copy(c.getPointAt(t)); o.quaternion.setFromUnitVectors(axis, c.getTangentAt(t)); return o; }
    // Hexagon bolt with washer, head pointing along local +z.
    function bolt(p, x, y, z, r, m) { var b = group(p, x, y, z); add(cyl(r * 1.45, r * 1.45, r * 0.35, 20), iron, b, 0, 0, 0, PI / 2); add(cyl(r, r, r * 0.95, 6), m || chrome, b, 0, 0, r * 0.55, PI / 2); return b; }
    // Sheet metal: outline with punched round holes, thin, with a rolled edge.
    function sheet(shape, holes, depth) {
      (holes || []).forEach(function (h) { var q = new T.Path(); q.absarc(h[0], h[1], h[2], 0, PI * 2, true); shape.holes.push(q); });
      return new T.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 2, curveSegments: 18 });
    }
    function rounded(w, h, r) {
      var s = new T.Shape(), x = w / 2, y = h / 2;
      s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
      s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y); return s;
    }
    function gear(teeth, R, depth, bore, windows) {
      var s = new T.Shape(), h = R * 0.17, i, w = PI / teeth;
      for (i = 0; i < teeth; i++) [[R - h, -0.62], [R, -0.36], [R, 0.36], [R - h, 0.62]].forEach(function (k, j) {
        var a = i / teeth * PI * 2 + k[1] * w, x = Math.cos(a) * k[0], y = Math.sin(a) * k[0]; if (i || j) s.lineTo(x, y); else s.moveTo(x, y);
      });
      s.closePath();
      var holes = [[0, 0, bore]]; for (i = 0; i < (windows || 0); i++) holes.push([Math.cos(i / windows * PI * 2) * R * 0.52, Math.sin(i / windows * PI * 2) * R * 0.5, R * 0.2]);
      var g = sheet(s, holes, depth); g.translate(0, 0, -depth / 2); return g;
    }

    var root = group(scene), body = group(root), frame = group(body), torso = group(frame), spinners = [], ears = [], eyes = [], legs = [];
    torso.rotation.y = YAW;
    function turned(y, z) { return new T.Vector3(0, y, z).applyAxisAngle(UP, YAW); }

    /* ---------- body: two stamped shells on a pipe frame ---------- */
    add(box(0.98, 0.94, 0.98, 0.2), steel, torso, 0, 1.8, 0.32); add(box(0.94, 0.88, 0.82, 0.2), steel, torso, 0, 1.78, -0.74);
    add(cyl(0.38, 0.38, 0.5), dark, torso, 0, 1.78, -0.25, PI / 2); [0, 1, 2].forEach(function (k) { add(ring(0.39, 0.045), k % 2 ? chrome : iron, torso, 0, 1.78, -0.35 + k * 0.1); });
    var i, k;
    [-1, 1].forEach(function (s) {
      // front shell: punched window with gears turning inside
      var side = group(torso, s * 0.5, 1.8, 0.32); side.rotation.y = s * PI / 2;
      add(sheet(rounded(0.84, 0.78, 0.13), [[0, 0, 0.31]], 0.035), red, side); add(cyl(0.3, 0.3, 0.02), hole, side, 0, 0, 0.004, PI / 2); add(ring(0.305, 0.028), chrome, side, 0, 0, 0.055);
      var big = add(gear(13, 0.265, 0.05, 0.03, 5), brass, side, 0, 0, 0.055); spinners.push([big, s * 0.9]); bolt(side, 0, 0, 0.09, 0.055);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) { bolt(side, c[0] * 0.33, c[1] * 0.3, 0.055, 0.036); });
      // rear shell: pressed ribs and a row of punched holes
      var rear = group(torso, s * 0.475, 1.8, -0.74); rear.rotation.y = s * PI / 2;
      [0.24, 0.12, 0].forEach(function (y) { add(new T.CapsuleGeometry(0.036, 0.46, 4, 10), chrome, rear, 0, y, 0, 0, 0, PI / 2); });
      [-0.21, -0.07, 0.07, 0.21].forEach(function (x) { add(cyl(0.045, 0.045, 0.02, 18), hole, rear, x, -0.17, 0, PI / 2); add(ring(0.05, 0.012), chrome, rear, x, -0.17, 0.012); });
      // bent pipe rail along the back
      pipe(red, torso, [[s * 0.3, 2.2, 0.72], [s * 0.3, 2.37, 0.6], [s * 0.3, 2.39, 0.1], [s * 0.3, 2.37, -0.9], [s * 0.3, 2.18, -1.06]], 0.06);
    });
    add(cyl(0.05, 0.05, 0.62), red, torso, 0, 2.38, 0.18, 0, 0, PI / 2); add(cyl(0.05, 0.05, 0.62), red, torso, 0, 2.37, -0.8, 0, 0, PI / 2);
    // pressure gauge on the chest
    add(cyl(0.21, 0.21, 0.1), chrome, torso, 0, 1.72, 0.84, PI / 2); add(cyl(0.17, 0.17, 0.03), material('#fff', { roughness: 0.3 }), torso, 0, 1.72, 0.885, PI / 2);
    for (i = 0; i < 7; i++) { k = -0.75 * PI + i / 6 * 1.5 * PI; add(box(0.014, 0.045, 0.008, 0.003), i > 4 ? red : hole, torso, Math.sin(k) * 0.125, 1.72 + Math.cos(k) * 0.125, 0.903, 0, 0, -k); }
    var needle = group(torso, 0, 1.72, 0.908); add(box(0.022, 0.13, 0.01, 0.004), red, needle, 0, 0.045, 0);

    /* ---------- hydraulic legs ---------- */
    [[-0.44, 0.48, 1], [0.44, 0.48, 1], [-0.43, -0.78, -1], [0.43, -0.78, -1]].forEach(function (l) {
      var x = l[0], z = l[1], s = x < 0 ? -1 : 1, X = x * 1.08, knee = z - l[2] * 0.09;
      var hip = group(torso, 0, 1.42, z), leg = group(hip, 0, -1.42, -z); legs.push(hip); // swings from the hip
      add(cyl(0.21, 0.21, 0.2, 32), iron, leg, x * 1.03, 1.42, z, 0, 0, PI / 2); var cap = group(leg, x * 1.03 + s * 0.11, 1.42, z); cap.rotation.y = s * PI / 2; bolt(cap, 0, 0, 0, 0.1);
      add(cyl(0.13, 0.13, 0.52), red, leg, X, 1.08, (z + knee) / 2, l[2] * 0.12); add(cyl(0.15, 0.15, 0.07), iron, leg, X, 0.82, knee);
      rod(chrome, leg, [X, 0.84, knee], [X, 0.14, z], 0.075); add(cyl(0.13, 0.13, 0.05), iron, leg, X, 0.36, z);
      rod(iron, leg, [X, 1.25, z - l[2] * 0.2], [X, 0.95, z - l[2] * 0.235], 0.055); rod(chrome, leg, [X, 0.96, z - l[2] * 0.235], [X, 0.2, z - l[2] * 0.08], 0.03);
      add(box(0.31, 0.24, 0.38, 0.06), dark, leg, X, 0.12, z + 0.02); add(box(0.33, 0.05, 0.4, 0.02), yellow, leg, X, 0.2, z + 0.02);
      [-0.09, 0.09].forEach(function (d) { add(cyl(0.032, 0.032, 0.04, 6), chrome, leg, X + d, 0.245, z + 0.14); });
    });

    /* ---------- tail: offcut of pipe with a nut ---------- */
    var tail = group(torso, 0, 2.08, -1.1); tail.rotation.x = -0.5; pipe(chrome, tail, [[0, -0.05, 0], [0, 0.16, -0.02], [0, 0.32, 0.05]], 0.06); add(cyl(0.12, 0.12, 0.12, 6), red, tail, 0, 0.36, 0.06, 0.3);

    /* ---------- neck: flexible steel hose ---------- */
    var n0 = turned(2.14, 0.5), n1 = turned(2.74, 0.74), dir = n1.clone().sub(n0).normalize();
    for (i = 0; i < 7; i++) { var link = add(ring(0.235, 0.05), i % 2 ? iron : chrome, frame); link.position.lerpVectors(n0, n1, i / 6); link.quaternion.setFromUnitVectors(FWD, dir); }
    rod(dark, frame, n0.toArray(), n1.toArray(), 0.23);

    /* ---------- head: stamped shell with a screen ---------- */
    var head = group(frame, n1.x, 3.1, n1.z + 0.12);
    add(box(1.2, 0.98, 0.92, 0.24), steel, head, 0, 0.03, -0.06); add(box(1.04, 0.66, 0.24, 0.115), red, head, 0, 0.1, 0.33); add(box(0.94, 0.56, 0.2, 0.095), glass, head, 0, 0.1, 0.385);
    [-1, 1].forEach(function (s) { bolt(head, s * 0.5, 0.47, 0.36, 0.032).rotation.x = -0.4; bolt(head, s * 0.46, -0.33, 0.39, 0.032); });
    add(box(0.34, 0.09, 0.66, 0.04), red, head, 0, 0.53, -0.06); [-0.24, 0, 0.24].forEach(function (z) { add(cyl(0.042, 0.042, 0.05, 6), chrome, head, 0, 0.585, z - 0.06); });
    // muzzle: cut pipe with a bolted flange, nostrils are punched holes
    var muzzle = group(head, 0, -0.3, 0.36); muzzle.rotation.x = 0.1; muzzle.scale.set(1.12, 0.92, 1);
    add(cyl(0.235, 0.255, 0.42), steel, muzzle, 0, 0, 0.24, PI / 2); add(cyl(0.3, 0.3, 0.06), iron, muzzle, 0, 0, 0.12, PI / 2); add(ring(0.215, 0.035), chrome, muzzle, 0, 0, 0.45); add(cyl(0.21, 0.21, 0.03), steel, muzzle, 0, 0, 0.45, PI / 2);
    for (i = 0; i < 8; i++) { var q = (i + 0.5) / 8 * PI * 2; add(cyl(0.024, 0.024, 0.05, 6), chrome, muzzle, Math.cos(q) * 0.268, Math.sin(q) * 0.268, 0.165, PI / 2); }
    [-1, 1].forEach(function (s) { add(new T.CapsuleGeometry(0.03, 0.05, 4, 10), hole, muzzle, s * 0.075, 0.04, 0.45, 0, 0, s * 0.5); });
    // beard: a curl of metal swarf
    var curl = []; for (i = 0; i <= 60; i++) { var u = i / 60; curl.push([Math.cos(u * 26) * 0.1 * (1 - u * 0.6), -0.52 - u * 0.44, 0.52 + Math.sin(u * 26) * 0.1 * (1 - u * 0.6) - u * 0.05]); }
    add(new T.TubeGeometry(curve(curl), 130, 0.026, 7, false), brass, head);
    // three faces: smiling, watching the wheel, celebrating
    var faces = { idle: group(head), spin: group(head), win: group(head) };
    function star(r) { var s = new T.Shape(); for (var j = 0; j < 10; j++) { var t = j / 10 * PI * 2 + PI / 2, R = j % 2 ? r * 0.48 : r; if (j) s.lineTo(Math.cos(t) * R, Math.sin(t) * R); else s.moveTo(Math.cos(t) * R, Math.sin(t) * R); } s.closePath(); return new T.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }); }
    [-1, 1].forEach(function (s) {
      var x = s * 0.245, e = group(faces.idle, x, 0.13, 0.492); eyes.push(e); add(ring(0.115, 0.036, PI), amber, e, 0, -0.04, 0); [-1, 1].forEach(function (d) { add(new T.SphereGeometry(0.036, 12, 8), amber, e, d * 0.115, -0.04, 0); });
      e = group(faces.spin, x, 0.12, 0.492); add(ring(0.115, 0.032), amber, e); add(new T.SphereGeometry(0.05, 16, 10), amber, e, -0.03, -0.01, 0);
      add(star(0.17), amber, faces.win, x, 0.11, 0.482); add(box(0.12, 0.032, 0.02, 0.008), pink, head, s * 0.36, -0.07, 0.486);
      // horns: two bent pipes, cut open at the end
      var c = curve([[s * 0.34, 0.42, -0.1], [s * 0.42, 0.86, -0.14], [s * 0.66, 1.2, -0.26], [s * 1.0, 1.24, -0.42], [s * 1.24, 1.02, -0.34], [s * 1.3, 0.86, -0.06]]);
      add(new T.TubeGeometry(c, 60, 0.115, 24, false), chrome, head);
      add(cyl(0.21, 0.21, 0.07), iron, head, s * 0.345, 0.5, -0.1, 0, 0, -s * 0.12); add(cyl(0.155, 0.17, 0.12), red, head, s * 0.355, 0.57, -0.105, 0, 0, -s * 0.12);
      for (var b = 0; b < 6; b++) { var w = b / 6 * PI * 2; add(cyl(0.024, 0.024, 0.05, 6), chrome, head, s * 0.345 + Math.cos(w) * 0.178, 0.545 - s * Math.cos(w) * 0.02, -0.1 + Math.sin(w) * 0.178); }
      [0.34, 0.42, 0.8].forEach(function (t) { onCurve(add(ring(0.112, 0.024), t > 0.7 ? iron : red, head), c, t, FWD); });
      onCurve(add(ring(0.095, 0.026), chrome, head), c, 1, FWD); onCurve(add(cyl(0.09, 0.09, 0.012), hole, head), c, 1, UP);
      // ears: folded sheet with punched holes
      var ear = group(head, s * 0.6, 0.08, -0.08); ear.side = s; ears.push(ear); ear.rotation.z = -s * 0.3;
      add(cyl(0.13, 0.13, 0.12, 24), iron, ear, 0, 0, 0, 0, 0, PI / 2);
      var o = new T.Shape(); o.moveTo(0, -0.12); o.lineTo(0.34, -0.15); o.quadraticCurveTo(0.58, -0.1, 0.6, 0); o.quadraticCurveTo(0.56, 0.1, 0.34, 0.14); o.lineTo(0, 0.12); o.closePath();
      var leaf = add(sheet(o, [[0.18, 0, 0.055], [0.33, 0, 0.055], [0.46, 0, 0.04]], 0.04), red, ear, s * 0.05, 0, s < 0 ? 0.02 : -0.02); if (s < 0) leaf.rotation.y = PI;
    });
    var bloom = add(flowers[0], flowers.material, head, 0.5, 0.42, 0.42, -0.3, 0.4, 0); bloom.scale.setScalar(0.23);

    /* ---------- one mesh per material in every moving part: far fewer draw calls ---------- */
    function bake(owner, moving) {
      var parts = new Map(), gone = []; owner.updateMatrixWorld(true); var inverse = owner.matrixWorld.clone().invert();
      (function walk(o) {
        if (o !== owner && moving.indexOf(o) >= 0) return;
        if (o.isMesh && !o.material.vertexColors) {
          var g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.deleteAttribute('uv'); g.clearGroups(); g.applyMatrix4(inverse.clone().multiply(o.matrixWorld));
          if (!parts.has(o.material)) parts.set(o.material, []); parts.get(o.material).push(g); gone.push(o);
        }
        o.children.slice().forEach(walk);
      })(owner);
      gone.forEach(function (o) { o.parent.remove(o); o.geometry.dispose(); });
      parts.forEach(function (list, m) { add(T.mergeGeometries(list), m, owner); });
    }
    var gears = spinners.map(function (s) { return s[0]; }), moving = gears.concat(ears, eyes, legs, [head, tail, needle, faces.idle, faces.spin, faces.win]);
    [tail, needle, head, faces.spin, faces.win].concat(ears, eyes, legs).forEach(function (o) { bake(o, moving); }); bake(body, moving);

    root.body = body; root.head = head; root.ears = ears; root.eyes = eyes; root.tail = tail;
    var turn = 0, stride = 0;
    // face: idle, spin or win. speed 0..1: how fast the wheel under its feet is going.
    root.run = function (dt, face, speed, time) {
      turn += dt * (0.6 + speed * 9); spinners.forEach(function (s) { s[0].rotation.z = turn * s[1]; });
      stride += dt * 21 * speed; legs.forEach(function (leg, n) { leg.rotation.x = Math.sin(stride + (n % 3 ? PI : 0)) * 0.55 * Math.min(1, speed * 2.5); });
      needle.rotation.z = 2.1 - speed * 4.2 + Math.sin(time * 9) * (0.03 + speed * 0.08);
      faces.idle.visible = face === 'idle'; faces.win.visible = face === 'win'; faces.spin.visible = !faces.idle.visible && !faces.win.visible;
    };
    root.run(0, 'idle', 0, 0);
    return root;
  };
})(window);
