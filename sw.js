/*
 * sw.js: lets the published page open without a network.
 * Only used on https (GitHub Pages); index.html opened from a folder never needs it.
 * Online the network always comes first, so a new version is never held back by the copy.
 * It holds page files only. Event data stays in IndexedDB and never passes through here.
 */
'use strict';
var CACHE = 'lucky-draw-files-1';
var SLOW_MS = 4000; // a network that says nothing for this long counts as gone
// Every file of the page (tests/regression.cjs compares this list with the folders).
var FILES = [
  './',
  'assets/logo/condor-sign.svg',
  'assets/logo/condor.svg',
  'assets/logo/icon.png',
  'assets/stage/goat.webp',
  'assets/stage/portrait.jpg',
  'assets/stage/preview.jpg',
  'assets/stage/punch.webp',
  'assets/stage/tablet.jpg',
  'assets/stage/wide.jpg',
  'assets/stage/winner-portrait.jpg',
  'assets/stage/winner-tablet.jpg',
  'assets/stage/winner-wide.jpg',
  'css/admin.css',
  'css/animations.css',
  'css/code-check.css',
  'css/responsive.css',
  'css/safari-mobile.css',
  'css/stage-2027.css',
  'css/style.css',
  'css/workflow.css',
  'index.html',
  'js/admin.js',
  'js/app.js',
  'js/audio.js',
  'js/background.js',
  'js/backup.js',
  'js/code-check.js',
  'js/condor-logo.js',
  'js/effects.js',
  'js/excel.js',
  'js/export.js',
  'js/lottery.js',
  'js/sounds.js',
  'js/stage-2027.js',
  'js/stage-3d.js',
  'js/stage-fireworks.js',
  'js/stage-goat.js',
  'js/storage.js',
  'js/wheel.js',
  'js/workflow-ui.js',
  'js/workflow.js',
  'vendor/three-LICENSE.txt',
  'vendor/three-stage.js',
  'vendor/xlsx-lite.js'
];

self.addEventListener('install', function (event) {
  // All or nothing: a half-filled copy would open a broken page.
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(FILES.map(function (file) { return new Request(file, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (name) { return name.indexOf('lucky-draw-files-') === 0 && name !== CACHE; }).map(function (name) { return caches.delete(name); }));
  }).then(function () { return self.clients.claim(); }));
});

// GitHub Pages lets a browser reuse a file for ten minutes without asking. Then a new index.html could meet old scripts: ask every time.
function askAgain(response) {
  if (!response || response.status !== 200) return response;
  var headers = new Headers(response.headers); headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: 200, headers: headers });
}

self.addEventListener('fetch', function (event) {
  var request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.href.indexOf(self.registration.scope) !== 0) return;
  var kept = url.origin + url.pathname; // without ?…, so every way of opening the page finds the same copy
  var stored = Promise.resolve();
  var network = fetch(request, { cache: 'no-cache' }).then(function (response) {
    if (response.status !== 200 || response.redirected) return response;
    var copy = response.clone();
    stored = caches.open(CACHE).then(function (cache) { return cache.put(kept, copy); });
    return response;
  });
  event.waitUntil(network.then(function () { return stored; }).catch(function () { /* no network or disk full: the page itself still works */ }));
  var slow = new Promise(function (resolve) { setTimeout(resolve, SLOW_MS); });
  event.respondWith(Promise.race([network, slow]).catch(function () { /* no network */ }).then(function (response) {
    if (response && response.status < 500) return askAgain(response);
    return caches.match(kept).then(function (copy) { return askAgain(copy) || response || network; });
  }));
});
