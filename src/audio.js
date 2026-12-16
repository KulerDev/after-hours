// Процедурный эмбиент: гул лампы, вентиляция, редкие скрипы и шаги.
// Никаких внешних аудиофайлов — всё генерируется через Web Audio API.

export class Ambience {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.wet = null;
    this.humGain = null;
    this.buzzGain = null;
    this.active = false;
    this.eventTimer = 5;
    this.rng = Math.random;
  }

  async start() {
    if (!this.ctx) this._build();
    if (!this.ctx) return;
    try {
      await this.ctx.resume();
    } catch (e) {
      /* ignore */
    }
    this.active = true;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0.72, t, 0.25);
  }

  stop() {
    this.active = false;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0.0001, t, 0.12);
  }

  dispose() {
    this.stop();
    if (this.ctx) setTimeout(() => this.ctx && this.ctx.close(), 600);
    this.ctx = null;
  }

  _build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // Reverb send
    const conv = ctx.createConvolver();
    conv.buffer = this._impulse(2.8, 2.6);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.34;
    conv.connect(this.wet);
    this.wet.connect(this.master);

    // --- 50 Hz mains hum + harmonics -------------------------------
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 1;
    this.humGain.connect(this.master);

    const mkHum = (freq, type, gainVal, filtFreq) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filtFreq;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      o.connect(f);
      f.connect(g);
      g.connect(this.humGain);
      o.start();
      return g;
    };
    mkHum(50, 'sawtooth', 0.022, 320);
    mkHum(100, 'sine', 0.014, 500);
    mkHum(150, 'sine', 0.006, 900);
    mkHum(236, 'triangle', 0.0022, 1600);

    // slow breathing of the hum
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.006;
    lfo.connect(lfoGain);
    lfoGain.connect(this.humGain.gain);
    lfo.start();

    // --- ventilation / room tone -----------------------------------
    const air = ctx.createBufferSource();
    air.buffer = this._noise(5, true);
    air.loop = true;
    const airF = ctx.createBiquadFilter();
    airF.type = 'lowpass';
    airF.frequency.value = 170;
    const airG = ctx.createGain();
    airG.gain.value = 0.12;
    air.connect(airF);
    airF.connect(airG);
    airG.connect(this.master);
    air.start();

    const hiss = ctx.createBufferSource();
    hiss.buffer = this._noise(4, false);
    hiss.loop = true;
    const hissF = ctx.createBiquadFilter();
    hissF.type = 'bandpass';
    hissF.frequency.value = 1400;
    hissF.Q.value = 0.5;
    const hissG = ctx.createGain();
    hissG.gain.value = 0.009;
    hiss.connect(hissF);
    hissF.connect(hissG);
    hissG.connect(this.master);
    hiss.start();

    // --- fluorescent buzz (driven by flicker controller) ------------
    this.buzzGain = ctx.createGain();
    this.buzzGain.gain.value = 0.002;
    this.buzzGain.connect(this.master);
    const bz = ctx.createOscillator();
    bz.type = 'sawtooth';
    bz.frequency.value = 100;
    const bzF = ctx.createBiquadFilter();
    bzF.type = 'bandpass';
    bzF.frequency.value = 850;
    bzF.Q.value = 0.9;
    const bzG = ctx.createGain();
    bzG.gain.value = 0.4;
    bz.connect(bzF);
    bzF.connect(bzG);
    bzG.connect(this.buzzGain);
    bz.start();

    const crackle = ctx.createBufferSource();
    crackle.buffer = this._noise(2, false);
    crackle.loop = true;
    const cF = ctx.createBiquadFilter();
    cF.type = 'highpass';
    cF.frequency.value = 3200;
    const cG = ctx.createGain();
    cG.gain.value = 0.22;
    crackle.connect(cF);
    cF.connect(cG);
    cG.connect(this.buzzGain);
    crackle.start();
  }

  _noise(seconds, brown) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.4;
      } else {
        d[i] = w;
      }
    }
    return buf;
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (1 - Math.exp(-i / 90));
      }
    }
    return buf;
  }

  /** 0..1 — how hard the nearest lamp is currently strobing. */
  setFlicker(level) {
    if (!this.buzzGain) return;
    const v = 0.002 + Math.max(0, Math.min(1, level)) * 0.05;
    this.buzzGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.025);
  }

  /** One muffled footstep on the carpet/linoleum. */
  step(strength = 1, side = 0) {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.005;
    const amp = Math.max(0.25, Math.min(1.2, strength));

    const src = ctx.createBufferSource();
    src.buffer = this._noise(0.16, true);
    src.loop = false;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(520 - side * 60, t);
    f.frequency.exponentialRampToValueAtTime(180, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16 * amp, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.35;
    g.connect(send);
    send.connect(this.wet);
    src.start(t, 0, 0.16);

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(76, t);
    thump.frequency.exponentialRampToValueAtTime(42, t + 0.09);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.exponentialRampToValueAtTime(0.09 * amp, t + 0.015);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    thump.connect(tg);
    tg.connect(this.master);
    thump.start(t);
    thump.stop(t + 0.14);
  }

  /** Short click/ding for UI or the reception bell. */
  bell() {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.01;
    [1320, 2640, 3960].forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07 / (i + 1), t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8 / (i + 1));
      o.connect(g);
      g.connect(this.master);
      const send = ctx.createGain();
      send.gain.value = 0.6;
      g.connect(send);
      send.connect(this.wet);
      o.start(t);
      o.stop(t + 2);
    });
  }

  update(dt) {
    if (!this.ctx || !this.active) return;
    this.eventTimer -= dt;
    if (this.eventTimer > 0) return;
    this.eventTimer = 6 + Math.random() * 10;
    const r = Math.random();
    if (r < 0.45) this._creak();
    else if (r < 0.8) this._knock();
    else this._rattle();
  }

  _creak() {
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const dur = 1.0 + Math.random() * 1.2;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const base = 42 + Math.random() * 35;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * (0.7 + Math.random() * 0.5), t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 190 + Math.random() * 150;
    f.Q.value = 9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.055, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.9;
    g.connect(send);
    send.connect(this.wet);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _knock() {
    const ctx = this.ctx;
    const count = 2 + ((Math.random() * 2) | 0);
    const start = ctx.currentTime + 0.03;
    for (let i = 0; i < count; i++) {
      const t = start + i * (0.16 + Math.random() * 0.08);
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(88, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.095, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g);
      g.connect(this.master);
      const send = ctx.createGain();
      send.gain.value = 0.8;
      g.connect(send);
      send.connect(this.wet);
      o.start(t);
      o.stop(t + 0.24);
    }
  }

  _rattle() {
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const dur = 0.5 + Math.random() * 0.7;
    const src = ctx.createBufferSource();
    src.buffer = this._noise(dur, false);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 420 + Math.random() * 350;
    f.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.03, t + 0.08);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    g.connect(send);
    send.connect(this.wet);
    src.start(t);
  }
}
