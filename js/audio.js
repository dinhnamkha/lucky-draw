/*
 * audio.js
 * All sound for the draw: the ten countdown and victory cues from js/sounds.js,
 * dealt so every turn sounds different, a short generated click for each wheel
 * segment, and optional background music uploaded by the admin. Cues and clicks
 * run through one AudioContext + gain graph so volume and mute apply to all.
 */
(function (global) {
  'use strict';

  var ctx = null;
  var masterGain = null;
  var musicGain = null;
  var sfxGain = null;
  var musicEl = null; // <audio> element used for uploaded background music (loops, streams from Blob)
  var muted = false;
  var volume = 0.7;
  var PREF_KEY = 'condor-sound';
  // On opening, and again when this tab takes over from another one that may have changed them.
  function restore() {
    try { var pref = JSON.parse(localStorage.getItem(PREF_KEY)); if (pref) { muted = pref.muted === true; if (pref.volume >= 0 && pref.volume <= 1) volume = Number(pref.volume); } } catch (e) { /* defaults */ }
    try { var kept = JSON.parse(localStorage.getItem(DECK_KEY)); if (kept) { decks = { countdown: [].concat(kept.decks.countdown), victory: [].concat(kept.decks.victory) }; last = kept.last || {}; } } catch (e) { /* start with new decks */ }
    applyVolume();
    if (musicEl) musicEl.muted = muted;
  }
  function remember() { try { localStorage.setItem(PREF_KEY, JSON.stringify({ muted: muted, volume: volume })); } catch (e) { /* this session only */ } }
  var musicBroken = false; // the browser refused the uploaded music
  var musicDuck = 1, duckTimer = null; // uploaded music steps back while a cue plays
  var buffers = {}, playing = []; // decoded cues by id; cues sounding now
  var backgroundBlobUrl = null;

  // Sound is decorative everywhere it's called from — most critically, from
  // inside runDraw()'s winner-selection sequence (app.js), which must never
  // be able to hang because of an audio failure. Any exception here (no
  // AudioContext support at all, a browser/OS audio policy rejection, etc.)
  // is swallowed and simply leaves `ctx` null; every function below checks
  // for that before touching the Web Audio graph, so a broken audio stack
  // degrades to "the draw runs silently," never to "the draw never finishes."
  function ensureContext() {
    try {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
        masterGain = ctx.createGain();
        musicGain = ctx.createGain();
        sfxGain = ctx.createGain();
        musicGain.connect(masterGain);
        sfxGain.connect(masterGain);
        masterGain.connect(ctx.destination);
        applyVolume();
        decodeCues();
      }
      if (ctx.state !== 'running') Promise.resolve(ctx.resume()).catch(function () { /* needs a user gesture first */ });
    } catch (e) { ctx = null; }
    return ctx;
  }

  function applyVolume() {
    if (!masterGain) return;
    masterGain.gain.value = muted ? 0 : volume;
  }

  // --- Generated click (Web Audio oscillator, no file) ---
  function beep(freq, duration, type, startDelay, gainPeak) {
    ensureContext();
    if (!ctx) return;
    var t0 = ctx.currentTime + (startDelay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainPeak || 0.5, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  // --- Countdown and victory cues ---
  // One after another: ten short decodes off the main thread, long before the first one is needed.
  function decodeCues() {
    var list = DRAW_SOUNDS.countdown.concat(DRAW_SOUNDS.victory);
    list.reduce(function (before, cue) {
      return before.then(function () {
        return new Promise(function (resolve) {
          var raw = atob(cue.mp3), bytes = new Uint8Array(raw.length);
          for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
          ctx.decodeAudioData(bytes.buffer, function (buffer) { buffers[cue.id] = buffer; resolve(); }, resolve);
        });
      }).catch(function () { /* this cue stays silent, the others still play */ });
    }, Promise.resolve());
  }

  // Each list is dealt like a shuffled deck: all five are heard before one comes back, and never the
  // same one twice in a row. The decks are remembered, so a reload mid-event does not start over.
  var DECK_KEY = 'lucky-draw-sound-decks', decks = { countdown: [], victory: [] }, last = {};
  function dealCue(kind, usable) {
    var all = DRAW_SOUNDS[kind].map(function (cue) { return cue.id; }).filter(usable || function () { return true; });
    var deck = decks[kind].filter(function (id) { return all.indexOf(id) >= 0; });
    if (!all.length) return null;
    if (!deck.length) {
      deck = all.slice();
      for (var i = deck.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
      if (deck[0] === last[kind]) deck.push(deck.shift());
    }
    last[kind] = deck.shift(); decks[kind] = deck;
    try { localStorage.setItem(DECK_KEY, JSON.stringify({ decks: decks, last: last })); } catch (e) { /* private window: remembered until reload */ }
    return last[kind];
  }

  function playCue(id, onEnd) {
    ensureContext();
    if (!ctx || !buffers[id]) return false;
    var cue = DRAW_SOUNDS.countdown.concat(DRAW_SOUNDS.victory).find(function (c) { return c.id === id; });
    var item = { src: ctx.createBufferSource(), gain: ctx.createGain() };
    item.src.buffer = buffers[id]; item.src.connect(item.gain); item.gain.connect(sfxGain);
    item.src.onended = function () { playing = playing.filter(function (p) { return p !== item; }); if (!playing.length) duckMusic(1); if (onEnd) onEnd(); };
    playing.push(item); duckMusic(0.25);
    item.src.start(0, cue.lead);
    return true;
  }
  function ready(id) { return !!buffers[id]; }
  function playCountdown() { return playCue(dealCue('countdown', ready)); }
  function playVictory() { return playCue(dealCue('victory', ready)); }
  // A new turn or leaving Live Draw: whatever still rings fades out instead of running into the next sound.
  function stopCues() {
    playing.forEach(function (item) {
      if (item.fading) return;
      item.fading = true;
      try {
        item.gain.gain.setValueAtTime(1, ctx.currentTime); item.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.35);
        item.src.stop(ctx.currentTime + 0.4);
      } catch (e) { /* already ended */ }
    });
  }
  function duckMusic(to) {
    clearInterval(duckTimer);
    if (!musicEl) { musicDuck = to; return; }
    duckTimer = setInterval(function () {
      musicDuck += Math.max(-0.12, Math.min(0.04, to - musicDuck)); if (Math.abs(to - musicDuck) < 0.005) { musicDuck = to; clearInterval(duckTimer); }
      musicEl.volume = volume * musicDuck;
    }, 40);
  }

  // Short, quiet click for each wheel segment the pointer crosses while spinning.
  function playWheelTick() {
    beep(1400, 0.05, 'square', 0, 0.18);
  }

  function setBackgroundMusic(blob) {
    if (!musicEl) {
      musicEl = document.createElement('audio');
      musicEl.loop = true;
      musicEl.onerror = function () { if (backgroundBlobUrl && !musicBroken) { musicBroken = true; if (global.AppState) AppState.notify(); } };
      document.body.appendChild(musicEl);
    }
    if (backgroundBlobUrl) URL.revokeObjectURL(backgroundBlobUrl);
    musicBroken = false;
    if (!blob) {
      backgroundBlobUrl = null;
      musicEl.pause();
      musicEl.removeAttribute('src');
      return;
    }
    backgroundBlobUrl = URL.createObjectURL(blob);
    musicEl.src = backgroundBlobUrl;
    musicEl.volume = volume * musicDuck; musicEl.muted = muted;
  }

  // False only when the browser says it cannot play the file. Some say nothing before the first tap: those get the benefit of the doubt.
  function canPlay(file) {
    return new Promise(function (resolve) {
      var probe = document.createElement('audio'), url = URL.createObjectURL(file), timer = setTimeout(function () { done(true); }, 5000);
      function done(ok) { clearTimeout(timer); probe.onloadedmetadata = probe.onerror = null; probe.removeAttribute('src'); URL.revokeObjectURL(url); resolve(ok); }
      probe.onloadedmetadata = function () { done(true); }; probe.onerror = function () { done(false); };
      probe.preload = 'metadata'; probe.src = url;
    });
  }

  function playBackgroundMusic() {
    ensureContext();
    if (musicEl && musicEl.src) {
      musicEl.volume = volume * musicDuck;
      musicEl.play().catch(function () { /* needs a user gesture first; ignored */ });
    }
  }
  function pauseBackgroundMusic() {
    if (musicEl) musicEl.pause();
  }

  function setMuted(v) {
    muted = v; remember();
    applyVolume();
    if (musicEl) musicEl.muted = v;
  }
  function toggleMuted() { setMuted(!muted); return muted; }
  function isMuted() { return muted; }
  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v)); remember();
    applyVolume();
    if (musicEl) musicEl.volume = volume * musicDuck; // HTMLAudioElement is separate from the synthesized SFX gain graph
  }
  function getVolume() { return volume; }

  global.AudioSystem = {
    restore: restore,
    ensureContext: ensureContext,
    playCountdown: playCountdown,
    playVictory: playVictory,
    playCue: playCue,
    stopCues: stopCues,
    dealCue: dealCue,
    playWheelTick: playWheelTick,
    setBackgroundMusic: setBackgroundMusic,
    canPlay: canPlay,
    isMusicBroken: function () { return musicBroken; },
    playBackgroundMusic: playBackgroundMusic,
    pauseBackgroundMusic: pauseBackgroundMusic,
    setMuted: setMuted,
    toggleMuted: toggleMuted,
    isMuted: isMuted,
    setVolume: setVolume,
    getVolume: getVolume
  };
})(window);
