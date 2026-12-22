/**
 * Fully procedural WebAudio soundscape — no external samples.
 * Gunshots, impacts, machinery, footsteps and ambience are synthesized at runtime.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.ambientNodes = [];
    this.ambientPaused = false;
    this.creakTimer = 5;
    this.alarmTimer = 0;
    this.pan = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 7;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // Noise / impulse buffers
    const len = Math.floor(ctx.sampleRate * 2);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) nd[i] = Math.random() * 2 - 1;

    const ilen = Math.floor(ctx.sampleRate * 2.6);
    const ir = ctx.createBuffer(2, ilen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < ilen; i++) {
        const t = i / ilen;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.1) * (i < 400 ? 0.25 : 1);
      }
      // sparse early reflections
      for (let k = 0; k < 8; k++) {
        const p = Math.floor((0.012 + Math.random() * 0.13) * ctx.sampleRate);
        d[p] += (Math.random() * 2 - 1) * 0.55;
      }
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const rvGain = ctx.createGain();
    rvGain.gain.value = 0.5;
    this.reverb.connect(rvGain);
    rvGain.connect(this.master);

    this.dry = ctx.createGain();
    this.dry.gain.value = 1;
    this.dry.connect(this.master);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.34;
    this.wet.connect(this.reverb);

    this.distCurve = this._makeDistCurve(18);
    this._buildAmbient();
  }

  setVolume(v) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setAmbientLevel(level) {
    if (!this.ctx || !this.ambientGain) return;
    this.ambientGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.25);
  }

  _makeDistCurve(k) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  _buildAmbient() {
    const ctx = this.ctx;
    const g = (this.ambientGain = ctx.createGain());
    g.gain.value = 0.34;
    g.connect(this.master);

    // Deep ventilation drone
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 170; lp.Q.value = 0.8;
    lp.connect(g);
    for (const [freq, gain, type] of [[36, 0.3, 'sawtooth'], [37.4, 0.18, 'triangle'], [54.5, 0.11, 'sawtooth'], [108, 0.028, 'sine']]) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = freq;
      const og = ctx.createGain(); og.gain.value = gain;
      o.connect(og); og.connect(lp); o.start();
      this.ambientNodes.push(o);
    }
    // slow LFO breathing
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.065;
    lfo.connect(lfoG); lfoG.connect(g.gain); lfo.start();
    // filtered air hiss
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 420; nf.Q.value = 0.5;
    const ng = ctx.createGain(); ng.gain.value = 0.035;
    n.connect(nf); nf.connect(ng); ng.connect(g); n.start();
    // distant electrical hum
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 100;
    const hum2 = ctx.createOscillator(); hum2.type = 'sine'; hum2.frequency.value = 200.6;
    const hg = ctx.createGain(); hg.gain.value = 0.012;
    hum.connect(hg); hum2.connect(hg); hg.connect(g); hum.start(); hum2.start();
    this.ambientNodes.push(n, hum, hum2);
  }

  _ok() { return this.ctx && this.ctx.state !== 'closed'; }

  _noise(t0, dur, gain, filterType, freq, q = 1, dest = this.dry, pan = 0, sweepTo = 0, playbackRate = 1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = playbackRate;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.008, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g);
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest);
    } else g.connect(dest);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.05);
    return { src, f, g };
  }

  _tone(t0, dur, gain, type, f0, f1, dest = this.dry, pan = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(10, f0), t0);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.006, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest);
    } else g.connect(dest);
    o.start(t0); o.stop(t0 + dur + 0.03);
    return o;
  }

  _click(t0, freq, dur, gain, type = 'bandpass', pan = 0) {
    this._noise(t0, dur, gain, type, freq, 3.5, this.dry, pan);
    this._tone(t0, dur * 0.7, gain * 0.35, 'square', freq * 0.55, freq * 0.35, this.dry, pan);
  }

  /* --------------------------- Weapons --------------------------- */

  playerShot(kind = 'rifle') {
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.004;
    if (kind === 'shotgun') {
      // short high crack
      this._noise(t, 0.07, 0.9, 'highpass', 2500, 0.7, this.dry, 0.04);
      // wide, deep body
      this._noise(t, 0.36, 0.88, 'lowpass', 3400, 0.8, this.dry, 0.04, 190);
      this._noise(t + 0.004, 0.2, 0.58, 'bandpass', 540, 0.9, this.dry, 0.04, 250);
      // sub thump + low mechanical growl
      this._tone(t, 0.3, 0.92, 'sine', 70 + Math.random() * 6, 33);
      this._tone(t, 0.09, 0.34, 'triangle', 230, 62);
      this._tone(t, 0.04, 0.24, 'square', 640, 130);
      // longer reverb tail
      this._noise(t, 0.5, 0.66, 'lowpass', 2300, 0.7, this.wet, 0.04, 230);
      this._noise(t + 0.07, 0.62, 0.36, 'lowpass', 1100, 0.6, this.wet, 0.04, 150);
      this._tone(t, 0.4, 0.52, 'sine', 64, 30, this.wet);
    } else if (kind === 'rifle') {
      // crack
      this._noise(t, 0.055, 1.0, 'highpass', 1500, 0.7, this.dry, 0.04);
      // body
      this._noise(t, 0.24, 0.85, 'lowpass', 4200, 0.9, this.dry, 0.04, 380);
      this._noise(t + 0.002, 0.12, 0.55, 'bandpass', 820, 1.1, this.dry, 0.04);
      // mechanical thump
      this._tone(t, 0.15, 0.85, 'sine', 150 + Math.random() * 14, 42);
      this._tone(t, 0.035, 0.32, 'square', 850, 160);
      // reverb send
      this._noise(t, 0.26, 0.55, 'lowpass', 3000, 0.7, this.wet, 0.04);
      this._tone(t, 0.18, 0.5, 'sine', 118, 40, this.wet);
    } else {
      this._noise(t, 0.045, 0.95, 'highpass', 2100, 0.8, this.dry, 0.04);
      this._noise(t, 0.16, 0.8, 'lowpass', 5000, 0.9, this.dry, 0.04, 700);
      this._noise(t, 0.075, 0.4, 'bandpass', 1400, 1.2, this.dry, 0.04);
      this._tone(t, 0.11, 0.72, 'sine', 185 + Math.random() * 18, 55);
      this._tone(t, 0.025, 0.3, 'square', 1200, 220);
      this._noise(t, 0.24, 0.42, 'lowpass', 3400, 0.7, this.wet, 0.04);
    }
  }

  dryFire() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._click(t, 2100, 0.035, 0.3, 'bandpass');
    this._tone(t, 0.03, 0.12, 'square', 330, 180);
  }

  /** Two-beat pump action: back at ~0.06 s, forward at ~0.22 s. */
  shotgunPump() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    // beat 1: fore-end pulls back
    const t1 = t + 0.06;
    this._noise(t1, 0.045, 0.42, 'bandpass', 1850, 2.2);
    this._noise(t1, 0.025, 0.22, 'bandpass', 3200, 1.5);
    this._tone(t1, 0.07, 0.34, 'sine', 175, 70);
    this._tone(t1, 0.025, 0.12, 'square', 420, 160);
    // slide travel between the beats
    this._noise(t1 + 0.035, 0.095, 0.12, 'bandpass', 700, 1.1, this.dry, 0.02, 1400);
    // beat 2: bolt slams forward
    const t2 = t + 0.22;
    this._noise(t2, 0.055, 0.5, 'bandpass', 1250, 2.0);
    this._noise(t2, 0.03, 0.26, 'highpass', 2800, 0.9);
    this._tone(t2, 0.085, 0.4, 'sine', 132, 56);
    this._tone(t2, 0.03, 0.15, 'square', 300, 110);
    this._noise(t2, 0.06, 0.1, 'bandpass', 1500, 2.0, this.wet, 0.04);
  }

  reload(kind = 'rifle', stage = 0) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    if (kind === 'shotgun') {
      const r = Math.random();
      if (stage === 0) {
        // hand moves to the shell carrier / loading port
        this._noise(t, 0.2, 0.13, 'bandpass', 850, 0.8, this.dry, -0.08, 480);
        this._click(t + 0.1, 1400, 0.04, 0.2, 'bandpass', -0.06);
        this._tone(t + 0.12, 0.06, 0.1, 'sine', 240, 150, this.dry, -0.06);
      } else if (stage === 1) {
        // one shell pushed into the tube magazine (called once per shell)
        const f = 900 + r * 320;
        this._noise(t, 0.1, 0.07, 'bandpass', 1300 + r * 400, 1.2, this.dry, -0.08);
        this._click(t + 0.02, f, 0.03, 0.3, 'bandpass', -0.08);
        this._click(t + 0.052, f * 1.5, 0.022, 0.24, 'bandpass', -0.08);
        this._noise(t + 0.05, 0.06, 0.24, 'lowpass', 520, 1.6, this.dry, -0.08);
        this._tone(t + 0.05, 0.075, 0.3, 'sine', 165 + r * 22, 85, this.dry, -0.08);
        this._tone(t + 0.055, 0.05, 0.08, 'triangle', 430 + r * 60, 380, this.dry, -0.08);
      } else {
        // finish: hand away + action ready click
        this._noise(t, 0.18, 0.13, 'bandpass', 900, 0.7, this.dry, -0.04, 560);
        this._click(t + 0.06, 1900, 0.038, 0.36, 'bandpass', 0.02);
        this._click(t + 0.12, 1250, 0.06, 0.34, 'lowpass', 0.04);
        this._tone(t + 0.125, 0.08, 0.28, 'sine', 190, 85, this.dry, 0.04);
      }
      return;
    }
    // cloth / handling swish
    this._noise(t, 0.22, 0.12, 'bandpass', 900, 0.7, this.dry, -0.05, 500);
    if (stage === 0) {
      this._click(t + 0.12, 1500, 0.05, 0.36);
      this._tone(t + 0.14, 0.08, 0.22, 'sine', 190, 90);
    } else if (stage === 1) {
      this._click(t + 0.06, 800, 0.07, 0.4, 'lowpass');
      this._tone(t + 0.07, 0.1, 0.34, 'sine', 150, 70);
      this._click(t + 0.18, 1900, 0.04, 0.3);
    } else {
      this._click(t + 0.04, 2300, 0.04, 0.38);
      this._click(t + 0.17, 1600, 0.05, 0.42);
      this._tone(t + 0.18, 0.07, 0.25, 'sine', 220, 110);
    }
  }

  weaponSwitch() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.18, 0.16, 'bandpass', 1100, 0.6, this.dry, 0.05, 480);
    this._click(t + 0.16, 1700, 0.04, 0.3);
    this._click(t + 0.24, 1100, 0.06, 0.26, 'lowpass');
  }

  emptyMag() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.06, 0.28, 'bandpass', 1100, 1.5, this.dry, 0.05);
  }

  /* --------------------------- Melee --------------------------- */

  /** Fast blade whoosh, ~0.14 s. */
  meleeSwing() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    // rising air sweep past the blade
    this._noise(t, 0.14, 0.32, 'bandpass', 480, 1.4, this.dry, 0.03, 2300);
    this._noise(t + 0.02, 0.1, 0.17, 'highpass', 2500, 0.7, this.dry, 0.03, 5200);
    // sleeve / cloth swish underneath
    this._noise(t, 0.1, 0.1, 'bandpass', 360, 0.8, this.dry, -0.02, 880);
  }

  /** Blade impact on a metallic android chassis; head hits ring brighter. */
  meleeHit(head = false) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime + Math.random() * 0.004;
    const p = head ? 1.45 : 1;
    const r = Math.random();
    // low thud through the chassis
    this._tone(t, head ? 0.09 : 0.115, head ? 0.42 : 0.55, 'sine', (head ? 150 : 132) + r * 14, head ? 62 : 48);
    this._noise(t + 0.002, 0.085, head ? 0.26 : 0.32, 'lowpass', 850, 0.9);
    // metallic clang partials
    this._tone(t, 0.17, 0.3, 'triangle', (880 + r * 140) * p, 540 * p);
    this._tone(t + 0.003, 0.11, 0.19, 'square', (1540 + r * 220) * p, (1180 + r * 120) * p);
    this._tone(t + 0.002, 0.24, 0.14, 'triangle', 2260 * p, 2080 * p);
    if (head) this._tone(t + 0.004, 0.3, 0.17, 'sine', 3450 + r * 300, 2950);
    // sharp tick + short impact noise
    this._noise(t, 0.032, 0.42, 'bandpass', 2900 * p, 1.6);
    // metallic ring in the room
    this._tone(t, 0.22, 0.12, 'triangle', 2350 * p, 2050 * p, this.wet);
    this._noise(t, 0.11, 0.13, 'highpass', 3800, 0.8, this.wet);
  }

  /* --------------------------- Combat FX --------------------------- */

  impact(kind = 'concrete', pan = 0) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime + Math.random() * 0.008;
    if (kind === 'metal') {
      this._tone(t, 0.14, 0.2, 'triangle', 1400 + Math.random() * 1800, 500 + Math.random() * 600, this.dry, pan);
      this._noise(t, 0.07, 0.34, 'bandpass', 2800, 2, this.dry, pan);
      this._noise(t, 0.12, 0.18, 'highpass', 4200, 0.8, this.wet, pan);
    } else if (kind === 'robot') {
      this._tone(t, 0.09, 0.26, 'square', 620 + Math.random() * 500, 140, this.dry, pan);
      this._noise(t, 0.05, 0.36, 'bandpass', 2400, 1.4, this.dry, pan);
      this._noise(t, 0.09, 0.14, 'highpass', 5000, 0.8, this.wet, pan);
    } else {
      this._noise(t, 0.075, 0.42, 'bandpass', 1500 + Math.random() * 700, 0.9, this.dry, pan, 700);
      this._noise(t, 0.12, 0.16, 'lowpass', 600, 0.8, this.wet, pan);
      this._tone(t, 0.05, 0.12, 'sine', 190, 80, this.dry, pan);
    }
  }

  hitMarker(head = false) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    if (head) {
      this._tone(t, 0.045, 0.3, 'sine', 2350, 1700);
      this._tone(t + 0.035, 0.06, 0.26, 'sine', 3100, 2300);
      this._noise(t, 0.025, 0.14, 'highpass', 5000, 0.7);
    } else {
      this._tone(t, 0.035, 0.22, 'sine', 1500, 1050);
      this._noise(t, 0.02, 0.1, 'highpass', 4200, 0.8);
    }
  }

  kill() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.07, 0.24, 'sine', 880, 660);
    this._tone(t + 0.055, 0.12, 0.24, 'sine', 1320, 990);
    this._tone(t, 0.14, 0.28, 'sine', 120, 48);
  }

  enemyShot(kind = 'raider', pan = 0) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime + 0.002;
    if (kind === 'titan') {
      this._noise(t, 0.32, 0.7, 'lowpass', 1800, 1.2, this.dry, pan);
      this._tone(t, 0.26, 0.8, 'sawtooth', 170, 44, this.dry, pan);
      this._tone(t + 0.01, 0.15, 0.38, 'square', 340, 70, this.dry, pan);
      this._noise(t, 0.34, 0.35, 'bandpass', 1100, 0.8, this.wet, pan);
    } else {
      this._tone(t, 0.13, 0.36, 'sawtooth', 1050 + Math.random() * 220, 180, this.dry, pan);
      this._tone(t, 0.09, 0.24, 'square', 1700, 420, this.dry, pan);
      this._noise(t, 0.09, 0.36, 'bandpass', 1900, 1.1, this.dry, pan);
      this._noise(t, 0.16, 0.2, 'bandpass', 1300, 0.8, this.wet, pan);
    }
  }

  playerHit() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.22, 0.65, 'sine', 130, 38);
    this._noise(t, 0.16, 0.55, 'lowpass', 700, 0.8, this.dry);
    this._noise(t, 0.06, 0.25, 'bandpass', 1800, 1.2);
    this._tone(t, 0.3, 0.15, 'sawtooth', 420, 120);
  }

  footstep(crouch = false, sprint = false, pan = 0) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    const g = crouch ? 0.035 : sprint ? 0.14 : 0.085;
    const f = 250 + Math.random() * 120;
    this._noise(t, 0.085, g, 'lowpass', f * 1.6, 0.9, this.dry, pan);
    this._noise(t, 0.035, g * 0.5, 'bandpass', 1400 + Math.random() * 600, 1.5, this.dry, pan);
    this._tone(t, 0.06, g * 0.6, 'sine', 95, 55, this.dry, pan);
  }

  pickup(health = false) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    if (health) {
      this._tone(t, 0.1, 0.22, 'sine', 620, 760);
      this._tone(t + 0.08, 0.16, 0.22, 'sine', 930, 1240);
      this._tone(t + 0.06, 0.2, 0.08, 'triangle', 310, 460);
    } else {
      this._click(t, 900, 0.05, 0.3, 'lowpass');
      this._click(t + 0.09, 1300, 0.05, 0.28, 'bandpass');
      this._tone(t + 0.13, 0.1, 0.16, 'square', 420, 560);
    }
  }

  /* --------------------------- World / UI --------------------------- */

  alarm() {
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    for (let i = 0; i < 4; i++) {
      const p = t + i * 0.36;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(i % 2 ? 466 : 622, p);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, p);
      g.gain.exponentialRampToValueAtTime(0.13, p + 0.03);
      g.gain.setValueAtTime(0.13, p + 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, p + 0.34);
      o.connect(f); f.connect(g); g.connect(this.dry); g.connect(this.wet);
      o.start(p); o.stop(p + 0.36);
    }
  }

  waveClear() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    [392, 523.25, 659.25].forEach((f, i) => {
      this._tone(t + i * 0.11, 0.34, 0.16, 'triangle', f, f);
      this._tone(t + i * 0.11, 0.3, 0.08, 'sine', f * 2, f * 2, this.wet);
    });
  }

  titanStep(pan = 0) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.28, 0.55, 'sine', 74, 30, this.dry, pan);
    this._noise(t, 0.22, 0.34, 'lowpass', 180, 1.2, this.dry, pan);
    this._tone(t, 0.12, 0.14, 'square', 340, 90, this.dry, pan);
  }

  explosion(pan = 0, big = true) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime + 0.01;
    this._noise(t, big ? 0.9 : 0.35, big ? 0.9 : 0.5, 'lowpass', big ? 1800 : 2400, 0.7, this.dry, pan, 90);
    this._tone(t, big ? 0.7 : 0.25, big ? 0.95 : 0.5, 'sine', big ? 95 : 160, 26, this.dry, pan);
    this._tone(t + 0.01, big ? 0.3 : 0.12, 0.24, 'sawtooth', 520, 70, this.dry, pan);
    this._noise(t, big ? 0.8 : 0.35, big ? 0.45 : 0.25, 'bandpass', 900, 0.6, this.wet, pan);
  }

  ui() {
    if (!this._ok()) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.045, 0.12, 'square', 880, 1320);
    this._noise(t, 0.025, 0.08, 'highpass', 3500, 0.8);
  }

  /** Called each frame while not paused. */
  update(dt, inGame = true) {
    if (!this._ok()) return;
    this.creakTimer -= dt;
    this.alarmTimer -= dt;
    if (this.creakTimer <= 0) {
      this.creakTimer = 6 + Math.random() * 11;
      const t = this.ctx.currentTime;
      const p = (Math.random() * 2 - 1) * 0.8;
      // Distant structural groan / metal tick
      this._tone(t, 0.7 + Math.random() * 0.5, 0.045, 'triangle', 120 + Math.random() * 150, 70 + Math.random() * 60, this.wet, p);
      this._noise(t, 0.22, 0.025, 'bandpass', 700 + Math.random() * 900, 4, this.wet, p);
    }
    if (inGame && this.alarmTimer <= 0) {
      this.alarmTimer = 16 + Math.random() * 20;
      const t = this.ctx.currentTime, p = Math.random() * 1.2 - 0.6;
      for (let i = 0; i < 2; i++) {
        this._tone(t + i * 0.42, 0.36, 0.022, 'sawtooth', 520, 500, this.wet, p);
      }
    }
  }
}
