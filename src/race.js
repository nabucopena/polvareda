// Reglas de la carrera: cuenta regresiva, puntos de control en orden, vueltas y tiempos.

export class Race {
  constructor(track, laps = 3) {
    this.track = track;
    this.laps = laps;
    const n = track.n;
    // Controles en orden; el último (índice 0) es la línea de llegada.
    this.checkpoints = [Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), 0];
    this.best = Number(localStorage.getItem('polvareda.bestLap')) || null;
    this.reset();
  }

  reset() {
    this.state = 'countdown';
    this.countdown = 3.99;
    this.time = 0;
    this.lap = 1;
    this.next = 0;
    this.lapStart = 0;
    this.lapTimes = [];
    this.wrongWay = false;
    this.lastIndex = 3;
    this.flash = null; // { text, t }
  }

  update(dt, sim) {
    if (this.flash) {
      this.flash.t -= dt;
      if (this.flash.t <= 0) this.flash = null;
    }
    if (this.state === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.flash = { text: '¡YA!', t: 0.8 };
      }
      return;
    }
    if (this.state !== 'racing') return;
    this.time += dt;

    const tr = this.track;
    const q = tr.nearest(sim.pos.x, sim.pos.z, 40);
    if (!q) return;
    this.lastIndex = q.i;

    const sp = sim.speed;
    this.wrongWay = sp > 6 && (sim.vel.x * tr.tx[q.i] + sim.vel.z * tr.tz[q.i]) / sp < -0.5;

    const cp = this.checkpoints[this.next];
    let di = Math.abs(q.i - cp);
    di = Math.min(di, tr.n - di);
    if (di <= 4 && q.dist < 25) {
      this.next++;
      if (this.next === this.checkpoints.length) {
        const lapTime = this.time - this.lapStart;
        this.lapTimes.push(lapTime);
        this.lapStart = this.time;
        this.next = 0;
        if (!this.best || lapTime < this.best) {
          this.best = lapTime;
          localStorage.setItem('polvareda.bestLap', String(lapTime));
          this.flash = { text: '¡MEJOR VUELTA!', t: 2 };
        }
        this.lap++;
        if (this.lap > this.laps) {
          this.state = 'finished';
          this.lap = this.laps;
        } else if (this.lap === this.laps) {
          this.flash = { text: 'ÚLTIMA VUELTA', t: 2 };
        }
      } else if (!this.flash) {
        this.flash = { text: `CONTROL ${this.next}/3`, t: 1.2 };
      }
    }
  }

  get lapTime() {
    return this.time - this.lapStart;
  }
}

export function fmt(t) {
  if (t == null) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
