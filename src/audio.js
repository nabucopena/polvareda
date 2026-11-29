// Motor sintetizado con Web Audio (sin archivos de sonido). Arranca con la primera tecla,
// porque los navegadores no permiten audio sin interacción del usuario.

const GEARS = [0, 9, 17, 25, 33, 41, 80];

export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.o1 = ctx.createOscillator();
    this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator();
    this.o2.type = 'square';
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 3;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    const g2 = ctx.createGain();
    g2.gain.value = 0.5;
    this.o1.connect(this.filter);
    this.o2.connect(g2).connect(this.filter);
    this.filter.connect(this.gain).connect(ctx.destination);
    this.o1.start();
    this.o2.start();
  }

  toggleMute() {
    this.muted = !this.muted;
  }

  update(speed, throttle, contact) {
    if (!this.ctx) return;
    let g = 0;
    while (g < GEARS.length - 2 && speed > GEARS[g + 1]) g++;
    let rpm = (speed - GEARS[g]) / (GEARS[g + 1] - GEARS[g]);
    rpm = 0.18 + 0.82 * Math.min(1, rpm);
    if (!contact && throttle > 0) rpm = Math.min(1, rpm + 0.35); // ruedas libres en el aire
    const t = this.ctx.currentTime;
    const f = 38 + rpm * 120;
    this.o1.frequency.setTargetAtTime(f, t, 0.05);
    this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.filter.frequency.setTargetAtTime(350 + rpm * 1300 + throttle * 500, t, 0.05);
    this.gain.gain.setTargetAtTime(this.muted ? 0 : 0.03 + throttle * 0.035, t, 0.08);
  }
}
