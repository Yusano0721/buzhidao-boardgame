/* 《不知道》零依赖 Web Audio 复古桌面音效合成器 */
(function () {
  "use strict";

  const STORAGE_KEY = "buzhidao_sfx_muted";
  let ctx = null;
  let muted = localStorage.getItem(STORAGE_KEY) === "1";

  function ensureCtx() {
    if (muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, startOffset, duration, type = "triangle", gainPeak = 0.12, endFreq = null) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + startOffset;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function noiseBurst(startOffset, duration, filterFreq = 1200, gainPeak = 0.08) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + startOffset;
    const len = Math.max(1, Math.floor(c.sampleRate * duration));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq, now);
    const gain = c.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start(now);
  }

  const SFX = {
    isMuted() {
      return muted;
    },
    setMuted(val) {
      muted = !!val;
      try { localStorage.setItem(STORAGE_KEY, muted ? "1" : "0"); } catch (_) {}
      return muted;
    },
    toggle() {
      this.setMuted(!muted);
      if (!muted) this.click();
      return muted;
    },
    click() {
      tone(520, 0, 0.05, "triangle", 0.06, 320);
    },
    card() {
      noiseBurst(0, 0.09, 1800, 0.09);
      tone(290, 0, 0.06, "sine", 0.04, 420);
    },
    coin() {
      tone(1046, 0, 0.09, "sine", 0.11);
      tone(1396, 0.07, 0.16, "sine", 0.11);
    },
    dice() {
      [0, 0.06, 0.13, 0.21].forEach((t, idx) => {
        noiseBurst(t, 0.035, 900 + idx * 240, 0.08);
        tone(220 + idx * 55, t, 0.04, "triangle", 0.05);
      });
    },
    hit() {
      noiseBurst(0, 0.12, 520, 0.14);
      tone(160, 0, 0.14, "sawtooth", 0.11, 52);
    },
    armor() {
      tone(660, 0, 0.12, "triangle", 0.1, 880);
      tone(990, 0.04, 0.14, "sine", 0.08, 760);
    },
    heal() {
      tone(440, 0, 0.12, "sine", 0.09);
      tone(554, 0.08, 0.14, "sine", 0.09);
      tone(659, 0.16, 0.22, "sine", 0.1);
    },
    counter() {
      tone(587, 0, 0.09, "square", 0.07);
      tone(415, 0.09, 0.16, "square", 0.08);
    },
    revive() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.08, 0.24, "triangle", 0.1));
    },
    turn() {
      tone(392, 0, 0.1, "triangle", 0.07);
      tone(523, 0.07, 0.14, "triangle", 0.08);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.34, "triangle", 0.12));
    },
  };

  window.BZSFX = SFX;
})();
