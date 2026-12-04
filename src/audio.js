// Sonidos sintetizados con Web Audio (sin archivos): motor, burro de arranque, bocina, chillido de
// cubiertas, cambios y relé del guiño. Arranca con la primera tecla, porque los navegadores no
// permiten audio sin interacción del usuario.

const GEARS = [0, 9, 17, 25, 33, 41, 80];

export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.hornOn = false;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    // ruido blanco (para la admisión, el escape y los golpes)
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };

    // Motor: un 4 cilindros explota dos veces por vuelta (frecuencia base = rpm / 30). Una onda con
    // muchos armónicos que caen de a poco (el "ronroneo" del escape), media frecuencia (cada vuelta
    // del cigüeñal no es perfectamente pareja) y ruido de admisión que crece con el acelerador.
    const re = new Float32Array(16), im = new Float32Array(16);
    for (let k = 1; k < 16; k++) im[k] = (k === 1 ? 1 : k === 2 ? 0.75 : k === 4 ? 0.5 : 0.55 / k) * (k % 2 ? 1 : 0.9);
    const wave = ctx.createPeriodicWave(re, im);
    this.o1 = ctx.createOscillator();
    this.o1.setPeriodicWave(wave);
    this.o2 = ctx.createOscillator();
    this.o2.type = 'triangle';
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 2.5;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    const g2 = ctx.createGain();
    g2.gain.value = 0.45;
    this.o1.connect(this.filter);
    this.o2.connect(g2).connect(this.filter);
    this.intake = ctx.createBiquadFilter();
    this.intake.type = 'bandpass';
    this.intake.Q.value = 1.2;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    noise().connect(this.intake).connect(this.intakeGain).connect(this.gain);
    this.filter.connect(this.gain).connect(this.master);
    this.o1.start();
    this.o2.start();

    // Burro de arranque: zumbido eléctrico que "tironea" con cada compresión
    this.crankO = ctx.createOscillator();
    this.crankO.type = 'sawtooth';
    this.crankO.frequency.value = 95;
    const crankF = ctx.createBiquadFilter();
    crankF.type = 'lowpass'; crankF.frequency.value = 900;
    this.crankGain = ctx.createGain();
    this.crankGain.gain.value = 0;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
    lfo.frequency.value = 7; lfoG.gain.value = 0.5;
    const crankAM = ctx.createGain();
    crankAM.gain.value = 0.5;
    lfo.connect(lfoG).connect(crankAM.gain);
    this.crankO.connect(crankF).connect(crankAM).connect(this.crankGain).connect(this.master);
    this.crankO.start(); lfo.start();

    // Chillido de cubiertas: la goma vibra pegándose y soltándose del asfalto. Varios tonos que
    // derivan solos (nunca quedan quietos) más ruido filtrado en bandas que también se mueven.
    this.sqGain = ctx.createGain();
    this.sqGain.gain.value = 0;
    this.sqGain.connect(this.master);
    this.sqAM = ctx.createGain(); // temblor de volumen (chirridos entrecortados)
    this.sqAM.gain.value = 1;
    this.sqAM.connect(this.sqGain);
    this.sqTones = [1, 1.47, 2.08].map((ratio, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sawtooth' : 'triangle';
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.Q.value = 6;
      const g = ctx.createGain();
      g.gain.value = [0.55, 0.3, 0.18][i];
      o.connect(f).connect(g).connect(this.sqAM);
      o.start();
      return { o, f, g, ratio, drift: 0, vel: 0 };
    });
    this.sqBands = [0.9, 1.9, 3.1].map((ratio, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.Q.value = 5 + i * 2;
      const g = ctx.createGain();
      g.gain.value = [0.9, 0.6, 0.35][i];
      noise().connect(f).connect(g).connect(this.sqAM);
      return { f, g, ratio, drift: 0, vel: 0 };
    });
    this.sqBase = 950; this.sqLevel = 0;

    // Bocina: dos tonos (grave y agudo, como las de dos cornetas), con algo de distorsión
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hornF = ctx.createBiquadFilter();
    hornF.type = 'bandpass'; hornF.frequency.value = 1000; hornF.Q.value = 0.9;
    for (const f of [415, 520]) {
      const o = ctx.createOscillator();
      o.type = 'square'; o.frequency.value = f;
      o.connect(hornF); o.start();
    }
    hornF.connect(this.hornGain).connect(this.master);
  }

  /** Relé del guiño: un "tic" al prender y un "tac" al apagar. */
  tick(on) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = on ? 1900 : 1400;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.04);
  }

  /** Golpe seco y corto (pasar un cambio, un pozo): ruido grave. */
  clunk(strength = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18 * strength, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random()); s.stop(t + 0.09);
  }

  /**
   * Chillido: el tono base depende de cómo patina (de costado agudo, trabadas frenando grave,
   * patinando al acelerar en el medio) y baja cuanto más patina; sube un poco con la velocidad.
   * Cada tono y cada banda de ruido deriva por su cuenta (paseo al azar), y patinando poco el
   * sonido sale a los saltos (la goma se pega y se suelta).
   */
  updateSqueal(t, speed, amt, kind) {
    const now = performance.now() / 1000, dt = Math.min(0.1, now - (this.sqT || now));
    this.sqT = now;
    this.sqLevel += (amt - this.sqLevel) * Math.min(1, dt * (amt > this.sqLevel ? 14 : 6));
    const L = this.sqLevel;
    if (L < 0.01 && amt === 0) { this.sqGain.gain.setTargetAtTime(0, t, 0.05); return; }
    const base = { lat: 1150, spin: 900, lock: 640 }[kind] - 330 * L + Math.min(1, speed / 35) * 160;
    this.sqBase += (base - this.sqBase) * Math.min(1, dt * 3);
    const walk = (w, spread, rate) => { // paseo al azar con resorte (vuelve hacia 0)
      w.vel += ((Math.random() * 2 - 1) * rate - w.drift * 2.5 - w.vel * 1.5) * dt;
      w.drift = Math.max(-spread, Math.min(spread, w.drift + w.vel * dt * 60));
      return w.drift;
    };
    for (const tn of this.sqTones) {
      const f = this.sqBase * tn.ratio * (1 + walk(tn, 0.09, 2.2) + (Math.random() - 0.5) * 0.012);
      tn.o.frequency.setTargetAtTime(f, t, 0.03);
      tn.f.frequency.setTargetAtTime(f, t, 0.05);
    }
    for (const bd of this.sqBands) bd.f.frequency.setTargetAtTime(this.sqBase * bd.ratio * (1 + walk(bd, 0.15, 3)), t, 0.04);
    // más patinada = más ruido áspero y menos tono limpio
    const tonal = kind === 'lock' ? 0.55 : 1 - 0.45 * L;
    this.sqTones.forEach((tn, i) => tn.g.gain.setTargetAtTime([0.55, 0.3, 0.18][i] * tonal, t, 0.05));
    // chirridos: patinando poco (o arrancando) el volumen salta; patinando mucho es un aullido parejo
    const chirpy = kind === 'spin' ? 0.8 : Math.max(0, 1 - L * 1.8);
    const am = 1 - chirpy * (Math.random() < 0.35 ? 0.85 : Math.random() * 0.3);
    this.sqAM.gain.setTargetAtTime(am, t, 0.012);
    this.sqGain.gain.setTargetAtTime(Math.pow(L, 1.2) * 0.05 * (0.85 + Math.random() * 0.3), t, 0.03);
  }

  /**
   * Bocina de otro auto: cada uno tiene su par de cornetas (un poco distintas), con volumen según la
   * distancia (0–1) y paneo izquierda/derecha (−1–1). remove: el auto se fue de la sala.
   */
  remoteHorn(id, on, vol, pan, remove = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.remoteHorns ??= new Map();
    let h = this.remoteHorns.get(id);
    if (remove) {
      if (h) { h.oscs.forEach((o) => o.stop()); h.out.disconnect(); this.remoteHorns.delete(id); }
      return;
    }
    if (!h) {
      if (!on) return;
      const out = ctx.createGain(); out.gain.value = 0;
      const pn = ctx.createStereoPanner();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 0.9;
      const k = 0.92 + Math.random() * 0.16; // cada auto con su bocina
      const oscs = [415, 520].map((fr) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr * k; o.connect(f); o.start(); return o; });
      f.connect(out).connect(pn).connect(this.master);
      h = { out, pn, oscs };
      this.remoteHorns.set(id, h);
    }
    const t = ctx.currentTime;
    h.out.gain.setTargetAtTime(on ? 0.07 * vol : 0, t, 0.015);
    h.pn.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.03);
  }

  horn(on) {
    this.hornOn = on;
    if (!this.ctx) return;
    this.hornGain.gain.setTargetAtTime(on && !this.muted ? 0.07 : 0, this.ctx.currentTime, 0.015);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  /**
   * realRpm: rpm del motor si el auto tiene caja de verdad (R12); si no, se inventan marchas.
   * x: { engineOn, cranking, squeal }.
   */
  update(speed, throttle, contact, realRpm = null, x = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const on = x.engineOn !== false;
    this.crankGain.gain.setTargetAtTime(x.cranking ? 0.06 : 0, t, 0.02);
    this.updateSqueal(t, speed, Math.min(1, x.squeal || 0), x.squealKind || 'lat');
    if (realRpm !== null) {
      // cuatro cilindros: dos explosiones por vuelta -> frecuencia = rpm / 30 (850 rpm ≈ 28 Hz, 6000 ≈ 200 Hz)
      const vo = x.voice || { bright: 1, body: 1 }; // timbre propio de cada motor
      // (un bóxer de dos cilindros explota una vez por vuelta: rpm / 60)
      const r = Math.min(1, realRpm / 6200), f = Math.max(5, (realRpm * (vo.cyl || 4)) / 120);
      this.o1.frequency.setTargetAtTime(f, t, 0.03);
      this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
      this.filter.frequency.setTargetAtTime((380 + r * 1700 + throttle * 700) * vo.bright, t, 0.04);
      this.intake.frequency.setTargetAtTime((300 + r * 1500) * vo.bright, t, 0.05);
      this.intakeGain.gain.setTargetAtTime(on ? 0.15 * throttle * (0.3 + r) : 0, t, 0.05);
      // al soltar el acelerador con el motor alto suena más apagado (sólo el escape)
      // tosiendo (distribuidor mojado): el sonido se corta de golpe
      const cough = x.cough ? 0.25 : 1;
      this.gain.gain.setTargetAtTime(on ? (0.024 + throttle * 0.032 + r * 0.012) * cough * vo.body : 0, t, x.cough ? 0.01 : on ? 0.06 : 0.25);
      return;
    }
    let g = 0;
    while (g < GEARS.length - 2 && speed > GEARS[g + 1]) g++;
    let rpm = (speed - GEARS[g]) / (GEARS[g + 1] - GEARS[g]);
    rpm = 0.18 + 0.82 * Math.min(1, rpm);
    if (!contact && throttle > 0) rpm = Math.min(1, rpm + 0.35); // ruedas libres en el aire
    const f = 38 + rpm * 120;
    this.o1.frequency.setTargetAtTime(f, t, 0.05);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.filter.frequency.setTargetAtTime(350 + rpm * 1300 + throttle * 500, t, 0.05);
    this.intake.frequency.setTargetAtTime(250 + rpm * 1200, t, 0.05);
    this.intakeGain.gain.setTargetAtTime(on ? 0.12 * throttle : 0, t, 0.05);
    this.gain.gain.setTargetAtTime(on ? 0.03 + throttle * 0.035 : 0, t, on ? 0.08 : 0.25);
  }
}
