// Reglas de la carrera: cuenta regresiva, puntos de control en orden, vueltas y tiempos.

export class Race {
  constructor() {
    this.track = null;
    this.state = 'menu';
    // Reloj en ms. Los tiempos salen de "ahora - instante de largada", no de sumar dt:
    // así, con la largada sincronizada, todos los jugadores miden exactamente igual.
    this.clock = () => performance.now();
    this.goAt = 0;
  }

  /** Configura la carrera para un mundo (pista, vueltas, controles, abierta o cerrada). */
  setWorld(w) {
    this.track = w.track;
    this.open = !!w.open;
    this.laps = w.laps;
    this.checkpoints = w.checkpoints;
    this.key = 'polvareda.best.' + w.id;
    this.best = Number(localStorage.getItem(this.key) || (w.id === 'desierto' ? localStorage.getItem('polvareda.bestLap') : 0)) || null;
    this.reset();
    this.lastT = w.startIndex;
  }

  /** goAt: instante de largada en el reloj local (ms). Sin valor: dentro de 4 s. */
  reset(goAt = null) {
    this.state = 'countdown';
    this.goAt = goAt ?? this.clock() + 4000;
    this.countdown = (this.goAt - this.clock()) / 1000;
    this.time = 0;
    this.lap = 1;
    this.next = 0;
    this.lapStart = 0;
    this.lapTimes = [];
    this.wrongWay = false;
    this.lastT = 3; // índice fraccional sobre la pista (para posiciones)
    this.finishTime = null;
    this.flash = null; // { text, t }
  }

  update(dt, sim) {
    if (this.flash) {
      this.flash.t -= dt;
      if (this.flash.t <= 0) this.flash = null;
    }
    const tr = this.track;
    const q = tr.nearest(sim.pos.x, sim.pos.z, 40);
    if (q) this.lastT = q.t;
    if (this.state === 'countdown') {
      this.countdown = (this.goAt - this.clock()) / 1000;
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.flash = { text: '¡YA!', t: 0.8 };
      }
      return;
    }
    if (this.state !== 'racing') return;
    this.time = (this.clock() - this.goAt) / 1000;
    if (!q) return;

    const sp = sim.speed;
    // Sentido contrario: el auto APUNTA al revés y avanza (ir en reversa no cuenta).
    this.wrongWay = sp > 6 && sim.forwardSpeed > 0 && Math.sin(sim.yaw) * tr.tx[q.i] + Math.cos(sim.yaw) * tr.tz[q.i] < -0.5;

    const cp = this.checkpoints[this.next];
    let di = Math.abs(q.i - cp);
    if (!this.open) di = Math.min(di, tr.n - di);
    if (di <= 4 && q.dist < 25) {
      this.next++;
      if (this.next === this.checkpoints.length) {
        const lapTime = this.time - this.lapStart;
        this.lapTimes.push(lapTime);
        this.lapStart = this.time;
        this.next = 0;
        if (!this.best || lapTime < this.best) {
          this.best = lapTime;
          localStorage.setItem(this.key, String(lapTime));
          this.flash = { text: this.open ? '¡RÉCORD!' : '¡MEJOR VUELTA!', t: 2 };
        }
        this.lap++;
        if (this.lap > this.laps) {
          this.state = 'finished';
          this.lap = this.laps;
          this.finishTime = this.time;
        } else if (this.lap === this.laps && this.laps > 1) {
          this.flash = { text: 'ÚLTIMA VUELTA', t: 2 };
        }
      } else if (!this.flash) {
        const total = this.checkpoints.length - 1;
        this.flash = { text: this.open ? `PARCIAL ${this.next}/${total}` : `CONTROL ${this.next}/${total}`, t: 1.2 };
      }
    }
  }

  /** Avance total (para ordenar posiciones). Los que terminaron van primero, por tiempo. */
  progress() {
    if (this.state === 'finished') return 1e7 - this.finishTime;
    const n = this.track.n;
    let lp = this.lastT;
    if (this.open) return lp;
    if (this.next === 0 && lp > n * 0.75) lp -= n; // detrás de la línea, antes de largar
    return (this.lap - 1) * n + lp;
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
