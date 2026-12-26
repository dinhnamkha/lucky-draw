/*
 * audio.js
 * All sound for the draw. Works out of the box with procedurally generated
 * tones (no shipped audio files needed) but happily swaps in admin-uploaded
 * .mp3/.wav/.ogg files for background music, countdown ticks, and the
 * victory sting. Everything routes through one AudioContext + gain graph so
 * volume/mute apply uniformly and nothing overlaps itself.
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
  var customBuffers = { countdown: null, victory: null };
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
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { ctx = null; }
    return ctx;
  }

  function applyVolume() {
    if (!masterGain) return;
    masterGain.gain.value = muted ? 0 : volume;
  }

  // --- Procedural fallback sounds (Web Audio oscillators, zero asset files) ---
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

  function playCountdownTick() {
    if (customBuffers.countdown) { playBuffer(customBuffers.countdown); return; }
    beep(880, 0.18, 'square', 0, 0.4);
  }

  function playVictoryFanfare() {
    if (customBuffers.victory) { playBuffer(customBuffers.victory); return; }
    ensureContext();
    var notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6 — simple triumphant arpeggio
    notes.forEach(function (f, i) { beep(f, 0.5, 'triangle', i * 0.12, 0.45); });
  }

  function playRevealChime() {
    if (customBuffers.countdown) return;
    beep(660, 0.4, 'sine', 0, 0.3);
  }

  // Short, quiet click for each wheel segment the pointer crosses while spinning.
  function playWheelTick() {
    beep(1400, 0.05, 'square', 0, 0.18);
  }

  // Distinct "lock-in" sound for the moment the wheel settles exactly on the winner.
  function playWheelLockIn() {
    ensureContext();
    beep(392, 0.22, 'triangle', 0, 0.4);
    beep(587.33, 0.3, 'triangle', 0.05, 0.4);
  }

  function playBuffer(audioBuffer) {
    ensureContext();
    if (!ctx) return;
    var src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(sfxGain);
    src.start();
  }

  async function decodeUploadedAudio(blob) {
    ensureContext();
    if (!ctx) throw new Error('Trình duyệt này không hỗ trợ phát âm thanh.');
    var arrayBuffer = await blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      ctx.decodeAudioData(arrayBuffer.slice(0), resolve, reject);
    });
  }

  async function setCountdownSound(blob) {
    customBuffers.countdown = blob ? await decodeUploadedAudio(blob) : null;
  }
  async function setVictorySound(blob) {
    customBuffers.victory = blob ? await decodeUploadedAudio(blob) : null;
  }

  function setBackgroundMusic(blob) {
    if (!musicEl) {
      musicEl = document.createElement('audio');
      musicEl.loop = true;
      document.body.appendChild(musicEl);
    }
    if (backgroundBlobUrl) URL.revokeObjectURL(backgroundBlobUrl);
    if (!blob) {
      musicEl.pause();
      musicEl.removeAttribute('src');
      backgroundBlobUrl = null;
      return;
    }
    backgroundBlobUrl = URL.createObjectURL(blob);
    musicEl.src = backgroundBlobUrl;
    musicEl.volume = volume; musicEl.muted = muted;
  }

  function playBackgroundMusic() {
    ensureContext();
    if (musicEl && musicEl.src) {
      musicEl.volume = volume;
      musicEl.play().catch(function () { /* needs a user gesture first; ignored */ });
    }
  }
  function pauseBackgroundMusic() {
    if (musicEl) musicEl.pause();
  }

  function setMuted(v) {
    muted = v;
    applyVolume();
    if (musicEl) musicEl.muted = v;
  }
  function toggleMuted() { setMuted(!muted); return muted; }
  function isMuted() { return muted; }
  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v));
    applyVolume();
    if (musicEl) musicEl.volume = volume; // HTMLAudioElement is separate from the synthesized SFX gain graph
  }
  function getVolume() { return volume; }

  global.AudioSystem = {
    ensureContext: ensureContext,
    playCountdownTick: playCountdownTick,
    playVictoryFanfare: playVictoryFanfare,
    playRevealChime: playRevealChime,
    playWheelTick: playWheelTick,
    playWheelLockIn: playWheelLockIn,
    setCountdownSound: setCountdownSound,
    setVictorySound: setVictorySound,
    setBackgroundMusic: setBackgroundMusic,
    playBackgroundMusic: playBackgroundMusic,
    pauseBackgroundMusic: pauseBackgroundMusic,
    setMuted: setMuted,
    toggleMuted: toggleMuted,
    isMuted: isMuted,
    setVolume: setVolume,
    getVolume: getVolume
  };
})(window);
