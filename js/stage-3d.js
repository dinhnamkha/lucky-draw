/*
 * stage-3d.js
 * The live "2027" set in real-time 3D (vendor/three-stage.js, no network).
 * Presentation only. It reads the wheel angle and labels from LuckyWheel and
 * the code in the hub from the page; it never decides or stores anything.
 * If WebGL is missing, too slow or lost, js/stage-2027.js shows still pictures.
 */
(function (global) {
  'use strict';
  var T = global.THREE;
  var DIGITS = {
    2: 'M537 0L44 0L44-56Q44-116 59-160Q73-204 105-242Q136-281 214-341Q270-385 288-405Q307-424 316-442Q325-460 325-481Q325-551 241-551Q155-551 79-489L79-659Q137-688 188-700Q238-712 292-712Q406-712 468-657Q531-603 531-504Q531-428 498-375Q465-323 376-266Q309-222 286-201Q264-181 264-167L537-167Z',
    7: 'M350 0L133 0Q148-96 175-179Q202-262 239-339Q276-417 353-538L48-538L48-700L560-700L560-577Q490-453 454-369Q418-286 392-196Q366-105 350 0Z'
  };
  var RED = '#ec1f3f', PINK = '#ff6f9c', GOLD = '#ffc01a', TEAL = '#12a89a', DARK = '#0c5a55';
  var WALL_IDLE = '#2fb5a4', WALL_WIN = '#f9c01c';
  var FOV = 27, WHEEL_R = 2.24;
  // Three layouts of the same set: wide screen, iPad landscape, portrait.
  // low..top: the flowers up to the goat's horns, which must fit between the prize sign and the buttons; span: width that must show.
  // sky: top edge of the light around the logo, which must stay on the screen (tall has the logo on the prize sign).
  // still, stillWin: the part of the world on the pictures in assets/stage [width, bottom, top].
  var VIEWS = {
    wide: { h: 11.6, minW: 18.4, low: -1.05, top: 8, sky: 11, span: 18.6, still: [30, -3.4, 13.4], stillWin: [27, -3, 10.6], wheel: [-1.95, 2.62], d2a: [-6.7, 0], d2b: [2.75, 0], d7: [6.75, 0], path: ['d7', 'd2b', 'wheel', 'd2a'], board: [7.75, 9.15, 0, 1], hero: 0.77, sign: [3.7, 1.72, 4.2, 0.8], balloonX: 7.4, balloonK: 1 },
    tablet: { h: 13.6, minW: 18.4, low: -1.05, top: 8, sky: 11.9, span: 18.6, still: [23, -3.4, 16], stillWin: [22, -3.4, 16], wheel: [-1.95, 2.62], d2a: [-6.7, 0], d2b: [2.75, 0], d7: [6.75, 0], path: ['d7', 'd2b', 'wheel', 'd2a'], board: [6.4, 9.9, 0, 1.12], hero: 0.93, sign: [4, 1.95, 4.2, 0.9], balloonX: 7.4, balloonK: 1.2 },
    tall: { h: 18.4, minW: 11.4, low: -1.05, top: 13.15, sky: 13.15, span: 11.2, still: [17.5, -5.6, 21], stillWin: [18, -5.6, 21], wheel: [2.35, 7.72], d2a: [-2.55, 5], d2b: [-2.45, 0], d7: [2.35, 0], path: ['d2a', 'wheel'], board: [4.2, 32, 0, 0.82], hero: 1.24, sign: [3.3, 1.95, 4.2, 0.8], balloonX: 4.1, balloonK: 1.6 }
  };

  // Where the goat stands: x offset and height on top of each figure.
  var TOPS = { d7: [0.1, 4.93], d2b: [-0.1, 4.93], d2a: [-0.1, 4.93], wheel: [0, 2.7] };
  var GOAT = 0.58, STAY = 4, JUMP = 1, READY = 0.24; // size on the figures, seconds per stop, per jump, to crouch before it
  var RIM = 2.7, goatDoes = {}; // radius it runs on; what js/stage-goat.js should act
  var renderer, scene, camera, wall, shadowFloor, key, view = VIEWS.wide, kind = '';
  var set = {}, state = 'idle', active = false, raf = null, last = 0, clock = 0, onFail = null;
  var spinSize = 1, pixelRatio = 1, slow = { time: 0, frames: 0, level: 0 };
  var pointerX = 0, pointerY = 0;

  /* ---------- small helpers ---------- */
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function calm() { return !!(global.Workflow && Workflow.reducedMotion()); }
  function mat(color, o) { return new T.MeshPhysicalMaterial(Object.assign({ color: color, roughness: 0.55 }, o)); }
  function gloss(color) { return mat(color, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12 }); }
  function group(parent, x, y, z) { var g = new T.Group(); g.position.set(x || 0, y || 0, z || 0); if (parent) parent.add(g); return g; }
  function mesh(geo, material, parent, x, y, z) {
    var m = new T.Mesh(geo, material); m.position.set(x || 0, y || 0, z || 0); m.castShadow = m.receiveShadow = true;
    if (parent) parent.add(m); return m;
  }
  var SPHERE;
  function ball(material, r, x, y, z, parent, sx, sy, sz) {
    var b = mesh(SPHERE, material, parent, x, y, z); b.scale.set(r * (sx || 1), r * (sy || 1), r * (sz || 1)); return b;
  }
  function spring(value, stiffness, damping) { return { x: value, v: 0, to: value, k: stiffness, c: damping, wait: 0 }; }
  function moveSpring(s, dt) {
    if (calm()) { s.x = s.to; s.v = 0; s.wait = 0; return s.x; }
    if (s.wait > 0) { s.wait -= dt; return s.x; }
    for (var left = dt; left > 0; left -= 1 / 120) {
      var h = Math.min(left, 1 / 120);
      s.v += (s.k * (s.to - s.x) - s.c * s.v) * h; s.x += s.v * h;
    }
    return s.x;
  }
  function aim(s, to, wait) { s.to = to; s.wait = wait || 0; }
  function shapesOf(path) {
    return new T.SVGLoader().parse('<svg xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="' + path + '"/></svg>').paths
      .reduce(function (all, p) { return all.concat(T.SVGLoader.createShapes(p)); }, []);
  }
  // SVG y points down: mirror the solid and turn its faces back outwards.
  function flipY(geo) {
    geo.scale(1, -1, 1);
    var p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    [p, n, uv].forEach(function (a) {
      for (var i = 0; a && i < a.count; i += 3) for (var c = 0; c < a.itemSize; c++) {
        var j = (i + 1) * a.itemSize + c, k = (i + 2) * a.itemSize + c, t = a.array[j]; a.array[j] = a.array[k]; a.array[k] = t;
      }
    });
    return geo;
  }

  /* ---------- parts ---------- */
  function digit(name, color) {
    var holder = group(scene), size = 4.86 / 712;
    var geo = flipY(new T.ExtrudeGeometry(shapesOf(DIGITS[name]), { depth: 118, bevelEnabled: true, bevelSize: 15, bevelThickness: 20, bevelSegments: 5, curveSegments: 12 }));
    geo.computeBoundingBox();
    geo.translate(-(geo.boundingBox.min.x + geo.boundingBox.max.x) / 2, -geo.boundingBox.min.y, -118);
    mesh(geo, gloss(color), holder).scale.setScalar(size);
    holder.grow = spring(0, 150, 13);
    return holder;
  }

  function petalGeometry(mai) {
    var s = new T.Shape(); s.moveTo(0, 0);
    if (mai) { s.bezierCurveTo(-0.5, 0.22, -0.62, 0.82, -0.24, 0.98); s.bezierCurveTo(-0.08, 1.04, 0.08, 1.04, 0.24, 0.98); s.bezierCurveTo(0.62, 0.82, 0.5, 0.22, 0, 0); }
    else { s.bezierCurveTo(-0.56, 0.18, -0.62, 0.76, -0.17, 1.01); s.lineTo(0, 0.86); s.lineTo(0.17, 1.01); s.bezierCurveTo(0.62, 0.76, 0.56, 0.18, 0, 0); }
    var g = new T.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2, curveSegments: 7 });
    var p = g.attributes.position;
    for (var i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.32 * p.getY(i) * p.getY(i) + 0.28 * p.getX(i) * p.getX(i)); // cupped
    g.computeVertexNormals(); return g;
  }
  function painted(geo, color) {
    var g = geo.index ? geo.toNonIndexed() : geo, c = new T.Color(color), a = new Float32Array(g.attributes.position.count * 3);
    for (var i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new T.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
  }
  function flowerGeometry(mai) {
    var c = mai ? ['#ffc400', '#e86a00', '#b5230c'] : ['#ff7fa6', '#d3164f', '#ffe08a'], parts = [], i;
    for (i = 0; i < 5; i++) parts.push(painted(petalGeometry(mai).rotateZ(i * Math.PI * 0.4), c[0]));
    parts.push(painted(new T.SphereGeometry(0.17, 14, 10).scale(1, 1, 0.7).translate(0, 0, 0.1), c[1]));
    for (i = 0; i < 9; i++) { var a = i * 0.698, d = 0.32 + 0.07 * (i % 2); parts.push(painted(new T.SphereGeometry(0.05, 6, 5).translate(Math.sin(a) * d, Math.cos(a) * d, 0.26), c[2])); }
    return T.mergeGeometries(parts);
  }

  function prepareGoat(g) {
    g.from = new T.Vector3(); g.to = new T.Vector3(); g.t = 1; g.size = spring(GOAT, 90, 14); g.hop = 1; g.nextHop = 0; g.stampAt = 0;
    g.spot = null; g.step = 0; g.way = 1; g.facing = -1; g.turn = 0; g.leaveAt = 0; g.glanceAt = 0; g.angle = 0; g.speed = 0; g.party = 0;
  }
  function wheel(flowers) {
    var g = group(scene), rotor = group(g);
    g.grow = spring(0, 130, 14);
    var back = mesh(new T.CylinderGeometry(2.36, 2.36, 0.5, 90), mat('#fff'), g, 0, 0, -0.28); back.rotation.x = Math.PI / 2;
    mesh(new T.TorusGeometry(2.45, 0.25, 22, 120), gloss(RED), g, 0, 0, 0.12);
    var canvas = document.createElement('canvas'); canvas.width = canvas.height = Math.min(2048, renderer.capabilities.maxTextureSize);
    var tex = new T.CanvasTexture(canvas); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    var face = mesh(new T.CircleGeometry(WHEEL_R, 100), mat('#fff', { map: tex, roughness: 0.45, clearcoat: 0.35 }), rotor, 0, 0, 0.02); face.castShadow = false;
    // Lights around the rim: they chase faster while the wheel is fast.
    var lamps = new T.InstancedMesh(new T.SphereGeometry(0.068, 12, 10), new T.MeshStandardMaterial({ color: '#fff', roughness: 0.3, emissive: '#ffd36a', emissiveIntensity: 0.35 }), 28), m = new T.Matrix4();
    for (var i = 0; i < 28; i++) { var a = (i + 0.5) / 28 * Math.PI * 2; m.makeTranslation(Math.sin(a) * 2.45, Math.cos(a) * 2.45, 0.36); lamps.setMatrixAt(i, m); lamps.setColorAt(i, new T.Color('#fff')); }
    g.add(lamps); g.lamps = lamps; g.chase = 0;
    var hub = group(g, 0, 0, 0.02), dome = ball(gloss('#ffbe1a'), 0.92, 0, 0, 0, hub, 1, 1, 0.34);
    dome.castShadow = true;
    var blossom = mesh(flowers[1], mat('#fff', { vertexColors: true, roughness: 0.4 }), hub, 0, 0, 0.31); blossom.scale.setScalar(0.56);
    blossom.material.color.set('#fff');
    var textCanvas = document.createElement('canvas'); textCanvas.width = textCanvas.height = 512;
    var textTex = new T.CanvasTexture(textCanvas); textTex.colorSpace = T.SRGBColorSpace;
    var text = new T.Mesh(new T.CircleGeometry(0.88, 40), new T.MeshBasicMaterial({ map: textTex, transparent: true, depthWrite: false, toneMapped: false })); text.position.z = 0.34; hub.add(text);
    // The pointer is a stamping punch under the goat's feet: only there during a draw.
    var iron = mat('#3c4a54', { metalness: 0.9, roughness: 0.35, envMap: scene.environment, envMapIntensity: 1.6 }), chrome = mat('#f2f6f8', { metalness: 1, roughness: 0.12, envMap: scene.environment, envMapIntensity: 1.7 });
    var tip = group(g, 0, 2.86, 0.47), punch = group(tip); g.show = spring(0, 190, 17); g.stamp = spring(0, 900, 34);
    mesh(new T.RoundedBoxGeometry(0.74, 0.24, 0.36, 4, 0.05), gloss(RED), tip);
    [-0.27, 0.27].forEach(function (x) { mesh(new T.CylinderGeometry(0.055, 0.055, 0.06, 6), chrome, tip, x, 0, 0.19).rotation.x = Math.PI / 2; });
    mesh(new T.CylinderGeometry(0.15, 0.15, 0.1, 24), iron, tip, 0, -0.15, 0); mesh(new T.CylinderGeometry(0.1, 0.1, 0.5, 24), chrome, punch, 0, -0.02, 0);
    mesh(new T.CylinderGeometry(0.135, 0.135, 0.07, 24), iron, punch, 0, 0.26, 0); mesh(new T.CylinderGeometry(0.1, 0.004, 0.2, 24), iron, punch, 0, -0.37, 0);
    g.rotor = rotor; g.hub = hub; g.blossom = blossom; g.text = text; g.textCanvas = textCanvas; g.textTex = textTex; g.canvas = canvas; g.tex = tex; g.face = face; g.tip = tip; tip.punch = punch; g.kick = spring(0, 420, 15); g.pop = spring(1, 260, 13); g.shown = null; g.faceData = null; g.alpha = 1;
    return g;
  }
  function paintFace(w) {
    var data = LuckyWheel.getFace(), alpha = LuckyWheel.getWheelOpacity();
    if (data === w.faceData && alpha === w.alpha) return;
    w.faceData = data; w.alpha = alpha;
    var x = w.canvas.getContext('2d'), S = w.canvas.width, R = S / 2, n = data.length, step = Math.PI * 2 / Math.max(1, n);
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.translate(R, R);
    x.textAlign = 'right'; x.textBaseline = 'middle';
    data.forEach(function (d, i) {
      x.save(); x.rotate(i * step - Math.PI / 2);
      x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R + 2, -0.001, step + 0.001); x.closePath(); x.globalAlpha = alpha; x.fillStyle = d.fill; x.fill(); x.globalAlpha = 1;
      x.rotate(step / 2); x.fillStyle = LuckyWheel.LABEL_COLOR; x.font = '800 ' + (d.size * S / 1000) + 'px "Segoe UI", system-ui, sans-serif'; x.fillText(d.label, R * LuckyWheel.LABEL_RADIUS, 0);
      x.restore();
    });
    w.tex.needsUpdate = true;
  }
  function paintHub(w) {
    var button = document.getElementById('drawButton'), text = button.classList.contains('is-readout') ? button.querySelector('.draw-button-vn').textContent : '';
    if (text === w.shown) return;
    w.shown = text; w.blossom.visible = !text; w.text.visible = !!text;
    if (!text) return;
    var x = w.textCanvas.getContext('2d'); x.clearRect(0, 0, 512, 512); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#7a0f22';
    var size = 190; do { x.font = '900 ' + size + 'px "Segoe UI", system-ui, sans-serif'; size -= 8; } while (size > 30 && x.measureText(text).width > 440);
    x.fillText(text, 256, 262); w.textTex.needsUpdate = true;
  }

  // The Condor logo floats above the 7: raised letters, and lamps behind them that light up a plate and the air around it.
  function board() {
    var root = group(scene), swing = group(root), L = global.CONDOR_LOGO, B = L.box, W = 3.6, D = 0.2, k = W / B[2];
    var c = document.createElement('canvas'), px = 183; c.width = 1024; c.height = 896; // pixels per world unit
    var x = c.getContext('2d'), plate = new Path2D(L.plate); x.setTransform(k * px, 0, 0, k * px, 512 - (B[0] + B[2] / 2) * k * px, 448 - (B[1] + B[3] / 2) * k * px);
    [[150, 0.55], [80, 0.75], [34, 1]].forEach(function (g) { x.shadowBlur = g[0]; x.shadowColor = 'rgba(255,246,205,' + g[1] + ')'; x.fillStyle = 'rgba(255,250,228,' + g[1] + ')'; x.fill(plate); });
    var tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace;
    var glow = new T.Mesh(new T.PlaneGeometry(1024 / px, 896 / px), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })); glow.position.z = -0.3; swing.add(glow);
    var logo = group(swing, 0, 0, -0.12), side = new T.MeshStandardMaterial({ color: '#fff0c0', emissive: '#ffe08a', emissiveIntensity: 0.75, roughness: 0.4 });
    [[L.black, '#1b1412'], [L.red, '#e8232b']].forEach(function (part) {
      var face = mat(part[1], { roughness: 0.62 }), raised = [], small = [];
      shapesOf(part[0]).forEach(function (s) { (s.getPoints(1).every(function (p) { return p.y > 338; }) ? small : raised).push(s); });
      // The line under the name is too small to stand out: it is printed on the plate's front, level with the letters.
      [[raised, D], [small, 0.012]].forEach(function (set) {
        if (!set[0].length) return;
        var flat = set[0] === small, geo = flipY(new T.ExtrudeGeometry(set[0], { depth: set[1] / k, bevelEnabled: false, curveSegments: 6 })); geo.translate(-(B[0] + B[2] / 2), B[1] + B[3] / 2, 0);
        var m = mesh(geo, flat ? face : [face, side], logo, 0, 0, flat ? D : 0); m.scale.setScalar(k); if (flat) m.castShadow = false;
      });
    });
    root.swing = swing;
    ['px', 'py', 'pz'].forEach(function (n) { root[n] = spring(n === 'py' ? 16 : 0, 46, 9); }); root.size = spring(1, 60, 12);
    return root;
  }
  function balloons() {
    var list = [], stringMat = mat('#fff');
    [-1, 1].forEach(function (side) {
      [[0, 3.5, -0.5, 0.95, RED], [side * 0.95, 4.8, -1, 0.9, PINK], [-side * 0.75, 4.95, -1.3, 0.8, TEAL]].forEach(function (p, i) {
        var g = group(scene), b = group(g), m = gloss(p[4]);
        ball(m, p[3], 0, 0, 0, b, 1, 1.18, 1); mesh(new T.ConeGeometry(p[3] * 0.13, p[3] * 0.2, 14), m, b, 0, -p[3] * 1.24, 0);
        g.line = mesh(new T.CylinderGeometry(0.018, 0.018, 1, 5), stringMat, g); g.line.castShadow = false;
        g.balloon = b; g.side = side; g.off = p; g.rise = spring(0, 26, 6.4); g.delay = 0.15 + i * 0.13 + (side > 0 ? 0.08 : 0); g.phase = rnd(0, 6); g.visible = false;
        list.push(g);
      });
    });
    return list;
  }

  // The blossoms on the ground are two instanced meshes; the falling ones belong to js/stage-fireworks.js.
  var GROUND = 46, dummy, blossoms = [];
  function garden(geometries) {
    var half = GROUND / 2; dummy = new T.Object3D();
    [0, 1].forEach(function (type) {
      var im = new T.InstancedMesh(geometries[type], geometries.material, half); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(im);
      for (var i = 0; i < half; i++) blossoms.push({ mesh: im, index: i, size: rnd(0.3, 0.66), u: rnd(-1, 1), z: rnd(1.5, 4.1), rx: rnd(-0.9, -0.4), ry: rnd(-0.4, 0.4), rz: rnd(0, 6), phase: rnd(0, 6), grow: spring(0, 120, 9) });
    });
  }
  function layGarden() {
    var span = kind === 'tall' ? 6.4 : 12.6;
    set.fire.place(kind, view);
    blossoms.forEach(function (b) {
      b.x = b.u * span; b.fit = 1;
      if (kind !== 'tall' && Math.abs(b.x - view.wheel[0]) < 1.9) b.x += b.x < view.wheel[0] ? -2 : 2.2; // keep the wheel's foot clear
      set.fire.spots().forEach(function (x) { if (Math.abs(b.x - x) < 1.5) { b.x = x + (b.x < x ? -1.5 : 1.5); if (b.size > 0.5) b.fit = 0.8; } }); // and the lanterns free
    });
  }
  // Petals thrown from both sides for a winner.
  var PETALS = 220, petals, petalData = [], petalsLive = false;
  function petalCloud() {
    var g = petalGeometry(true); g.translate(0, -0.5, 0);
    petals = new T.InstancedMesh(g, mat('#fff', { roughness: 0.5, side: T.DoubleSide }), PETALS); petals.frustumCulled = false; petals.visible = false; petals.instanceMatrix.setUsage(T.DynamicDrawUsage);
    ['#ffd21f', '#ff8a00', '#ff8fb4', '#ff5f92', '#ffffff', '#e3203f'].forEach(function (c, k) { for (var i = k; i < PETALS; i += 6) petals.setColorAt(i, new T.Color(c)); });
    scene.add(petals);
  }
  // Sparks when the punch strikes.
  var spark, sparkData = [];
  function sparkCloud() {
    spark = new T.InstancedMesh(new T.SphereGeometry(0.035, 6, 5), new T.MeshBasicMaterial({ color: '#ffe27a' }), 26); spark.visible = false; spark.frustumCulled = false; scene.add(spark);
    for (var i = 0; i < 26; i++) sparkData.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  }
  function sparks() {
    spark.visible = true; spark.life = 0.7;
    sparkData.forEach(function (s) { s.x = set.wheel.position.x; s.y = set.wheel.position.y + 2.28; s.z = 0.5; s.vx = rnd(-4.2, 4.2); s.vy = rnd(0.5, 4.2); s.vz = rnd(0.4, 3); });
  }
  function moveSparks(dt) {
    if (!spark.visible) return;
    spark.life -= dt; if (spark.life <= 0) { spark.visible = false; return; }
    sparkData.forEach(function (s, i) {
      s.vy -= 11 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      dummy.position.set(s.x, s.y, s.z); dummy.rotation.set(0, 0, Math.atan2(s.vy, s.vx)); dummy.scale.set(2.4, 1, 1).multiplyScalar(Math.min(1, spark.life * 2.5)); dummy.updateMatrix(); spark.setMatrixAt(i, dummy.matrix);
    });
    spark.instanceMatrix.needsUpdate = true;
  }
  function celebrate() {
    if (calm()) return;
    var w = view.h * camera.aspect / 2;
    for (var i = 0; i < PETALS; i++) {
      var s = i % 2 ? 1 : -1;
      petalData[i] = { x: s * (w + 0.6), y: rnd(0.5, view.h * 0.45), z: rnd(-1.5, 4.5), vx: -s * rnd(2, 12) * Math.max(0.6, w / 9), vy: rnd(5, 14) * Math.sqrt(view.h / 10.3), vz: rnd(-1, 1), a: rnd(0, 6), b: rnd(0, 6), va: rnd(-6, 6), vb: rnd(-5, 5), s: rnd(0.13, 0.27), p: rnd(0, 6) };
    }
    petalsLive = true; petals.visible = true;
  }
  function movePetals(dt) {
    if (!petalsLive) return;
    var any = false;
    for (var i = 0; i < PETALS; i++) {
      var p = petalData[i], drag = Math.exp(-0.95 * dt);
      p.vy = p.vy * drag - 5.2 * dt; if (p.vy < -2.1) p.vy = -2.1;
      p.vx *= drag; p.x += (p.vx + Math.sin(clock * 2.2 + p.p) * 0.8) * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.va * dt; p.b += p.vb * dt;
      if (p.y > -2) any = true;
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(p.a, p.b, 0); dummy.scale.setScalar(p.s); dummy.updateMatrix(); petals.setMatrixAt(i, dummy.matrix);
    }
    petals.instanceMatrix.needsUpdate = true;
    if (!any) { petalsLive = false; petals.visible = false; }
  }

  function backdrop() {
    var z = -7, R = 4, L = 26, g = new T.PlaneGeometry(90, 60, 1, 60), q = g.attributes.position;
    for (var i = 0; i < q.count; i++) {
      var v = q.getY(i) + 30, y, d;
      if (v < L) { d = z + R + L - v; y = 0; } else if (v < L + R * 1.5708) { var a = (v - L) / R; d = z + R - R * Math.sin(a); y = R - R * Math.cos(a); } else { d = z; y = R + v - L - R * 1.5708; }
      q.setY(i, y); q.setZ(i, d);
    }
    g.computeVertexNormals();
    wall = mesh(g, new T.MeshStandardMaterial({ color: WALL_IDLE, roughness: 0.95, side: T.DoubleSide }), scene); wall.castShadow = false; wall.shade = spring(0, 30, 11);
    // Over a custom photo only the shadows are drawn, so the set still stands on something.
    shadowFloor = mesh(new T.PlaneGeometry(60, 14), new T.ShadowMaterial({ opacity: 0.34 }), scene, 0, 0.002, 2); shadowFloor.rotation.x = -Math.PI / 2; shadowFloor.castShadow = false; shadowFloor.visible = false;
  }

  /* ---------- camera ---------- */
  // Critically damped follow: soft start and soft stop, whatever the target does.
  function follow(o, to, time, dt) {
    if (calm()) { o.x = to; o.v = 0; return to; }
    var w = 2 / time, e = Math.exp(-w * dt), d = o.x - to, t = (o.v + w * d) * dt;
    o.v = (o.v - w * t) * e; o.x = to + (d + t) * e; return o.x;
  }
  var cam = { x: { x: 0, v: 0 }, y: { x: 3.6, v: 0 }, h: { x: 13, v: 0 }, ox: { x: 0, v: 0 }, oy: { x: 0, v: 0 } };
  function moveCamera(dt) {
    var a = camera.aspect, f = StageScene.framing(state === 'win'), tx = 0, ty = f.y, h = f.h, ox = 0, oy = 0.15, time = 0.42;
    if (state === 'spin' || state === 'land') {
      // Wheel and goat together: from 2.7 below the hub to 5.4 above it.
      h = Math.max(8.6 / spinSize, 2 * WHEEL_R / StageScene.SPIN_WIDTH / a / Math.min(1, spinSize));
      if (state === 'land') h *= 0.92;
      tx = view.wheel[0]; ty = view.wheel[1] + 1.35;
      ox = state === 'land' ? 0 : Math.sin(clock * 0.55) * 1.5; oy = state === 'land' ? 0 : Math.sin(clock * 0.4) * 0.7;
      time = state === 'land' ? 0.6 : 0.4;
    } else if (!calm()) {
      ox = Math.sin(clock * 0.21) * 0.9 + pointerX * 1.1; oy = 0.35 + Math.sin(clock * 0.17) * 0.3 - pointerY * 0.5;
    }
    follow(cam.x, tx, time, dt); follow(cam.y, ty, time, dt); follow(cam.h, h, time, dt); follow(cam.ox, ox, 0.7, dt); follow(cam.oy, oy, 0.7, dt);
    var d = cam.h.x / 2 / Math.tan(FOV * Math.PI / 360);
    camera.position.set(cam.x.x + cam.ox.x, Math.max(0.3, cam.y.x + cam.oy.x), d); camera.lookAt(cam.x.x, cam.y.x, 0);
  }

  /* ---------- states ---------- */
  function goatGo(x, y, z, size) {
    var g = set.goat; g.from.copy(g.position); g.to.set(x, y, z); g.t = calm() ? 1 : -READY; if (calm()) g.position.copy(g.to); aim(g.size, size);
  }
  // The spot moves with its figure, so the goat rides along when a figure hops.
  function standAt(name, out) { var o = set[name], at = TOPS[name]; return out.set(o.position.x + at[0], o.position.y + at[1] * Math.max(0.5, o.scale.y), -0.12); }
  function goatTo(name) {
    var g = set.goat, o = set[name], at = TOPS[name], x = o.position.x + at[0];
    if (Math.abs(x - g.position.x) > 0.3) g.facing = x > g.position.x ? 1 : -1;
    g.spot = name; goatGo(x, o.position.y + at[1], -0.12, GOAT); g.leaveAt = clock + JUMP + STAY; g.glanceAt = clock + JUMP + rnd(1.2, 2.2);
  }
  // Waiting: 7, 2, 0, 2 and back again.
  function patrol(g) {
    if (clock < g.leaveAt) return;
    if (g.step + g.way < 0 || g.step + g.way >= view.path.length) g.way = -g.way;
    g.step += g.way; goatTo(view.path[g.step]);
  }
  function setState(next) {
    if (!renderer || next === state && next !== 'idle') { state = next; return; }
    var before = state; state = next;
    var win = next === 'win', v = view, digits = [set.d2a, set.wheel, set.d2b, set.d7];
    digits.forEach(function (d, i) { aim(d.grow, win ? 0 : 1, win || before !== 'win' ? 0 : i * 0.07); });
    aim(wall.shade, win ? 1 : 0);
    set.balloons.forEach(function (b) { aim(b.rise, win ? 1 : 0, win ? b.delay : 0); });
    var b = set.board, p = win ? v.sign : v.board;
    aim(b.px, p[0]); aim(b.py, p[1] + (next === 'spin' || next === 'land' ? 2.5 : 0)); // during a draw it rises out of the close-up
    aim(b.pz, p[2]); aim(b.size, p[3]);
    var g = set.goat;
    if (win) { g.spot = null; goatGo(0, 0, 1.2, v.hero); }
    else if (next === 'spin') goatTo('wheel');
    else if (next === 'land') { g.stampAt = clock + 0.3; g.hop = 0; }
    else if (next === 'idle') { g.step = 0; g.way = 1; goatTo(v.path[0]); }
    aim(set.wheel.show, next === 'spin' || next === 'land' ? 1 : 0, next === 'spin' ? 0.45 : 0); aim(set.wheel.stamp, 0);
    // The flowers in front of the goat make room for it on the winner card.
    if (win || before === 'win') blossoms.forEach(function (f) { var hides = win && Math.abs(f.x) < 2.6 * v.hero; aim(f.grow, hides ? 0 : 1); if (!calm() && !hides) f.grow.v += rnd(3, 9); });
  }
  // The set builds itself up when Live Draw opens.
  function entrance() {
    [set.d2a, set.wheel, set.d2b, set.d7].forEach(function (d, i) { d.grow.x = 0; d.grow.v = 0; aim(d.grow, 1, 0.15 + i * 0.16); });
    blossoms.forEach(function (b) { b.grow.x = 0; b.grow.v = 0; aim(b.grow, 1, 0.6 + (b.u + 1) * 0.4); });
    set.fire.enter();
    set.board.py.x = view.board[1] + 7; set.board.px.x = view.board[0]; set.goat.position.set(view.d7[0] + 1.5, 13, 0); set.goat.step = 0; set.goat.way = 1; goatTo(view.path[0]);
    set.goat.t = calm() ? 1 : -0.7;
  }
  function layout() {
    var a = camera.aspect, next = a > 1.6 ? 'wide' : a > 0.95 ? 'tablet' : 'tall';
    if (next === kind) return;
    kind = next; view = VIEWS[next]; var v = view;
    set.d2a.position.set(v.d2a[0], v.d2a[1], -0.3); set.d2b.position.set(v.d2b[0], v.d2b[1], -0.3); set.d7.position.set(v.d7[0], v.d7[1], -0.3); set.wheel.position.set(v.wheel[0], v.wheel[1], 0);
    layGarden();
    var now = state; state = ''; setState(now); state = now; set.goat.t = 1; set.goat.position.copy(set.goat.to);
    [set.board.px, set.board.py, set.board.pz, set.board.size].forEach(function (s) { s.x = s.to; });
  }

  /* ---------- frame ---------- */
  var wave = { at: 5, t: 99 };
  function animate(dt) {
    var quiet = calm(), t = clock;
    if (state === 'idle' && t > wave.at) { wave.t = 0; wave.at = t + rnd(7, 10); }
    wave.t += dt;
    [set.d2a, set.d2b, set.d7, set.wheel].forEach(function (d, i) {
      var g = Math.max(0.0001, moveSpring(d.grow, dt)), order = d === set.wheel ? 1 : i === 0 ? 0 : i + 1, w = (wave.t - order * 0.16) / 0.55;
      var hop = !quiet && w > 0 && w < 1 ? Math.sin(w * Math.PI) : 0; d.visible = g > 0.01;
      if (d === set.wheel) { d.scale.setScalar(g * (1 + hop * 0.035)); }
      else d.scale.set(g * (1 - hop * 0.03) * (2 - Math.min(1.4, Math.max(0.6, g))), g * (1 + hop * 0.09), g);
    });

    var w = set.wheel; paintFace(w); paintHub(w);
    w.rotor.rotation.z = -LuckyWheel.getCurrentRotation() * Math.PI / 180;
    var shown = moveSpring(w.show, dt); w.tip.visible = shown > 0.02; w.tip.scale.setScalar(Math.max(0.01, shown));
    w.tip.punch.position.y = Math.abs(moveSpring(w.kick, dt)) * 0.1 - moveSpring(w.stamp, dt) * 0.2; w.hub.scale.setScalar(moveSpring(w.pop, dt));
    if (!quiet) { w.blossom.rotation.z = -t * 0.5; w.chase += dt * (state === 'spin' ? 26 : state === 'land' ? 9 : 7); }
    if (w.visible) {
      for (var i = 0; i < 28; i++) {
        var on = quiet ? 0.6 : state === 'land' ? (Math.floor(w.chase / 1.5) + i) % 2 : Math.pow(1 - ((w.chase - i) % 7 + 7) % 7 / 7, 2);
        lampColor.setRGB(0.55 + on * 1.6, 0.42 + on * 1.35, 0.25 + on * 0.75); w.lamps.setColorAt(i, lampColor);
      }
      w.lamps.instanceColor.needsUpdate = true;
    }

    var g = set.goat, size = moveSpring(g.size, dt), lift = 0, angle = LuckyWheel.getCurrentRotation(), party = state === 'win' && g.t === 1;
    // How fast the rim passes under its hooves, in the goat's own measure: it runs on the wheel like on a treadmill.
    var speed = dt > 0 && state === 'spin' && g.t === 1 ? Math.abs(angle - g.angle) / dt * Math.PI / 180 * RIM / GOAT : 0; g.angle = angle; g.speed += (speed - g.speed) * Math.min(1, dt * 12);
    if (!quiet && state === 'idle') patrol(g);
    if (g.t < 1) {
      g.t = Math.min(1, g.t + dt / JUMP);
      if (g.t > 0) { var e = g.t * (0.55 + g.t * (1.35 - 0.9 * g.t)); g.position.lerpVectors(g.from, g.to, e); g.position.y += Math.sin(g.t * Math.PI) * 1.6; }
      if (g.t === 1) { g.party = t; g.nextHop = t + 0.4; if (g.spot) set[g.spot].grow.v -= g.spot === 'wheel' ? 0.5 : 1.6; } // the figure gives a little
    } else if (!quiet) {
      if (party && t > g.nextHop) { g.hop = 0; g.nextHop = t + ((t - g.party) % 3.6 < 1.7 ? 0.7 : 2.1); }
      if (g.hop < 1) { g.hop = Math.min(1, g.hop + dt / 0.5); lift = Math.sin(g.hop * Math.PI) * (party ? 0.62 : 0.8); }
    }
    if (g.stampAt && t > g.stampAt) { g.stampAt = 0; aim(set.wheel.stamp, 1); set.wheel.stamp.v = 26; set.wheel.pop.v = 5; sparks(); }
    if (g.t === 1 && g.spot) standAt(g.spot, g.position);
    g.scale.setScalar(size); g.body.position.y = lift;
    var way = g.facing > 0 ? 1 : -1, glance = t > g.glanceAt && t < g.glanceAt + 0.9;
    var turnTo = state === 'win' ? 0 : state !== 'idle' ? -0.25 : way > 0 ? 1.95 : -0.05; g.turn += (turnTo - g.turn) * (quiet ? 1 : Math.min(1, dt * 7));
    g.rotation.y = g.turn + (party && !quiet ? Math.sin(t * 1.5) * 0.1 : 0);
    // On the 0 it leans over to look at the wheel.
    var bow = state === 'land' ? 0.5 : state === 'spin' ? 0.3 : g.spot === 'wheel' && g.t === 1 && t > g.glanceAt - 0.4 && t < g.glanceAt + 1.4 ? 0.55 : 0;
    goatDoes.face = state === 'win' ? 'win' : state !== 'idle' || g.t < 1 || glance ? 'spin' : 'idle'; goatDoes.speed = g.speed; goatDoes.round = g.spot === 'wheel' && g.t === 1 ? 0.8 * GOAT / RIM : 0;
    goatDoes.jump = g.t; goatDoes.lift = lift; goatDoes.party = party; goatDoes.rear = party && !quiet && (t - g.party) % 3.6 > 2.3 && (t - g.party) % 3.6 < 3.4; goatDoes.turn = g.turn; goatDoes.bow = bow; goatDoes.quiet = quiet;
    goatDoes.look = state === 'win' ? -0.4 + (quiet ? 0 : Math.sin(t * 1.7) * 0.35) : state !== 'idle' ? -0.8 : way * 0.55 + (quiet ? 0 : Math.sin(t * 0.6) * 0.35);
    g.run(quiet ? 0 : dt, goatDoes);

    var b = set.board;
    b.position.set(moveSpring(b.px, dt), moveSpring(b.py, dt), moveSpring(b.pz, dt)); b.scale.setScalar(moveSpring(b.size, dt));
    b.rotation.z = quiet ? 0 : Math.sin(t * 1.15) * 0.012 - b.px.v * 0.02; b.swing.rotation.y = quiet ? -0.06 : Math.sin(t * 0.8) * 0.06;

    var lift = Math.min(view.balloonK, Math.max(0.6, (StageScene.balloonTop(view.balloonX - 1.65) - 1.1) / 4.95)); // string length: the balloons stay below long lines of text
    set.balloons.forEach(function (a) {
      var r = moveSpring(a.rise, dt); a.visible = r > 0.02; if (!a.visible) return;
      var bob = quiet ? 0 : Math.sin(t * 1.3 + a.phase), y = a.off[1] * lift * r + bob * 0.12;
      a.position.set(a.side * view.balloonX + a.off[0] + (quiet ? 0 : Math.sin(t * 0.7 + a.phase) * 0.1), 0, a.off[2]);
      a.balloon.position.y = y; a.balloon.rotation.z = bob * 0.06; a.balloon.scale.setScalar(Math.min(1, Math.max(0.01, r * 1.6)));
      var len = Math.max(0.01, y - a.off[3] * 1.3); a.line.scale.y = len; a.line.position.y = len / 2;
    });

    blossoms.forEach(function (f) {
      var s = Math.max(0.0001, moveSpring(f.grow, dt)) * f.size * f.fit;
      dummy.position.set(f.x, f.size * f.fit * 0.62 * Math.min(1.5, f.grow.x), f.z);
      dummy.rotation.set(f.rx, f.ry + (quiet ? 0 : Math.sin(t * 0.9 + f.phase) * 0.12), f.rz + (quiet ? 0 : Math.sin(t * 0.7 + f.phase) * 0.12)); dummy.scale.setScalar(s);
      dummy.updateMatrix(); f.mesh.setMatrixAt(f.index, dummy.matrix); f.mesh.instanceMatrix.needsUpdate = true;
    });
    movePetals(dt); moveSparks(dt); set.fire.run(dt, t, state, quiet, state === 'win' && g.t === 1 ? t - g.party : 0);

    var custom = document.body.classList.contains('has-custom-bg'), k = Math.min(1, Math.max(0, moveSpring(wall.shade, dt)));
    wall.visible = !custom; shadowFloor.visible = custom; wall.material.color.set(WALL_IDLE).lerp(winColor, k);
    renderer.setClearAlpha(custom ? 0 : 1); renderer.setClearColor(wall.material.color, custom ? 0 : 1);
    moveCamera(dt);
  }
  var lampColor, winColor, corner;

  // Keeps the page's real (transparent) hub button exactly over the 3D hub.
  var placed = '';
  function placeButton() {
    if (state !== 'idle') return;
    corner.set(view.wheel[0], view.wheel[1], 0.02).project(camera); var x = (corner.x + 1) / 2 * global.innerWidth, y = (1 - corner.y) / 2 * global.innerHeight;
    corner.set(view.wheel[0] + WHEEL_R, view.wheel[1], 0.02).project(camera); var d = 2 * Math.abs((corner.x + 1) / 2 * global.innerWidth - x);
    var s = 'translate(' + (x - d / 2).toFixed(0) + 'px,' + (y - d / 2).toFixed(0) + 'px)', key2 = s + d.toFixed(0);
    if (key2 === placed) return; placed = key2;
    var el = document.getElementById('stageWheel'); el.style.transform = s; el.style.width = d.toFixed(0) + 'px';
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    var raw = (now - last) / 1000, dt = Math.min(0.05, Math.max(0, raw)); last = now; clock += dt;
    watchSpeed(raw); if (!active) return; // first: a new resolution wipes the canvas, so it must be drawn right after
    animate(dt); placeButton(); renderer.render(scene, camera);
  }
  // Slow machine: first fewer sparks and pixels, then no shadows, finally still pictures.
  function watchSpeed(raw) {
    if (raw > 0.4 || clock < 2.5) return; // tab switch or start-up
    slow.time += raw; slow.frames++;
    if (slow.time < 1.5) return;
    var fps = slow.frames / slow.time; slow.time = slow.frames = 0; api.fps = Math.round(fps);
    if (fps > 40) { slow.strikes = 0; return; }
    if (++slow.strikes < 2) return;
    slow.strikes = 0; slow.level++; set.fire.setLite();
    if (slow.level <= 3) { pixelRatio *= 0.78; resize(); }
    else if (slow.level === 4) { renderer.shadowMap.enabled = false; key.castShadow = false; scene.traverse(function (o) { if (o.material) o.material.needsUpdate = true; }); }
    else if (fps < 18 && state === 'idle') fail('slow');
  }
  function fail(reason) {
    stop(); active = false; api.ready = false; api.failure = reason; if (onFail) onFail(reason);
  }

  function resize() {
    if (!renderer) return;
    var w = global.innerWidth, h = global.innerHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(pixelRatio, Math.sqrt(3.7e6 / (w * h)) || 1)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix(); layout(); placed = '';
  }
  function start() { if (!api.ready || active) return; active = true; resize(); last = performance.now(); entrance(); raf = requestAnimationFrame(frame); }
  function stop() { active = false; cancelAnimationFrame(raf); raf = null; }

  function init(canvas, failed) {
    onFail = failed; slow.strikes = 0;
    if (!T || !global.WebGL2RenderingContext) return false;
    try {
      var options = { alpha: true, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true };
      var gl = canvas.getContext('webgl2', options); if (!gl) return false;
      renderer = new T.WebGLRenderer(Object.assign({ canvas: canvas, context: gl }, options));
      renderer.toneMapping = T.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
      pixelRatio = Math.min(global.devicePixelRatio || 1, 2);
      scene = new T.Scene(); camera = new T.PerspectiveCamera(FOV, 16 / 9, 1, 120); SPHERE = new T.SphereGeometry(1, 26, 18); lampColor = new T.Color(); winColor = new T.Color(WALL_WIN); corner = new T.Vector3();
      var pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.42; pm.dispose();
      scene.add(new T.HemisphereLight('#ffffff', '#bdf3e8', 0.95));
      key = new T.DirectionalLight('#fff4e0', 2.5); key.position.set(-7, 15, 13); key.target.position.set(0, 3, 0); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
      Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -9, near: 1, far: 45 }); scene.add(key, key.target);
      backdrop();
      var flowers = [flowerGeometry(true), flowerGeometry(false)]; flowers.material = mat('#fff', { vertexColors: true, roughness: 0.5 });
      set.d2a = digit(2, RED); set.d2b = digit(2, PINK); set.d7 = digit(7, GOLD); set.wheel = wheel(flowers); set.goat = global.buildStageGoat(T, scene, flowers); prepareGoat(set.goat); set.board = board(); set.balloons = balloons();
      garden(flowers); set.fire = global.buildStageFireworks(T, scene, petalGeometry, painted); petalCloud(); sparkCloud();
      canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); fail('lost'); });
      global.addEventListener('resize', function () { if (active) resize(); });
      global.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') { pointerX = e.clientX / global.innerWidth * 2 - 1; pointerY = e.clientY / global.innerHeight * 2 - 1; } }, { passive: true });
      api.ready = true;
      return true;
    } catch (error) { console.warn('3D stage unavailable:', error); return false; }
  }

  var api = global.Stage3D = {
    ready: false, fps: 0, failure: null, views: VIEWS, init: init, start: start, stop: stop, setState: setState, celebrate: celebrate,
    getState: function () { return state; },
    getAngle: function () { return set.wheel ? set.wheel.rotor.rotation.z : 0; },
    setSpinSize: function (f) { spinSize = f; },
    tick: function (strength) { if (set.wheel) set.wheel.kick.v = 3 + 7 * strength; },
    landed: function () {} // the punch strikes from setState('land')
  };
})(window);
