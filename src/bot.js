// Piloto automático de referencia: maneja el mismo auto con la misma física, siguiendo el eje del
// camino y yendo en cada curva a una parte fija del agarre del suelo. No es un rival "inteligente":
// sirve para tener un tiempo con qué compararse. Es un fantasma: no choca con nada.
import { CarSim } from './carSim.js';

export class Bot {
  constructor(W, spec, { f = 0.85, brakeK = 0.75 } = {}) {
    this.W = W; this.spec = spec;
    const tr = W.track, n = tr.n, ds = tr.step, g = spec.gH ?? 9.81, T = W.terrain;
    const latMu = spec.latMu ?? 0.85, brakeMu = spec.drive?.brakeMu ?? 0.8;
    const grip = (i) => { const s = T.surfaceAt?.(tr.x[i], tr.z[i]); return Math.max(0.05, s?.grip ?? T.roadAt?.(tr.x[i], tr.z[i]) ?? 1); };
    const k = Math.max(2, Math.round(10 / ds));
    const at = (i) => (tr.open ? Math.max(0, Math.min(n - 1, i)) : ((i % n) + n) % n);
    this.vmax = new Float32Array(n);
    const mu = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = at(i - k), b = at(i + k);
      let d = Math.atan2(tr.tx[b], tr.tz[b]) - Math.atan2(tr.tx[a], tr.tz[a]);
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const span = tr.open ? Math.max(1, b - a) : 2 * k;
      mu[i] = latMu * Math.pow(grip(i), 0.7);
      this.vmax[i] = Math.min(55, Math.sqrt((f * mu[i] * g) / Math.max(1e-4, Math.abs(d) / (span * ds))));
    }
    // frenadas, hacia atrás (en un circuito, dos pasadas para que dé la vuelta)
    for (let pass = 0; pass < (tr.open ? 1 : 2); pass++) {
      for (let j = n - 2 + (tr.open ? 0 : 1); j >= 0; j--) {
        const i = at(j), i1 = at(j + 1);
        const grade = (tr.h[i1] - tr.h[i]) / ds;
        const aB = Math.max(1, brakeK * brakeMu * (mu[i] / latMu) * g + g * grade);
        this.vmax[i] = Math.min(this.vmax[i], Math.sqrt(this.vmax[i1] ** 2 + 2 * aB * ds));
      }
    }
    this.at = at;
    this.sim = new CarSim(T, spec);
    this.sim.setSpec(spec);
    this.sim.manual = false;
    this.sim.damageOn = false; // fantasma: ni choca ni se rompe
    this.sim.altitude0 = W.altitude ?? 0;
    this.passT = new Float32Array(n).fill(-1); // a qué hora pasó por cada punto (para las diferencias)
  }

  /** Lo pone en la largada. idx: punto de la pista; laps: vueltas (circuito). */
  reset(x, z, yaw, idx, laps = 1) {
    const s = this.sim, tr = this.W.track;
    s.initMechanics?.(this.spec);
    s.reset(x, z, yaw);
    if ('engineOn' in s) s.engineOn = true;
    this.idx = idx; this.prog = 0; this.i0 = idx; this.laps = laps;
    this.total = tr.open ? (this.W.checkpoints?.[this.W.checkpoints.length - 1] ?? tr.n - 3) - idx : laps * tr.n;
    this.t = 0; this.lastMove = 0; this.finishTime = null; this.resets = 0;
    this.passT.fill(-1);
  }

  get done() { return this.finishTime != null; }

  /** Un paso de física. t: hora de carrera. */
  step(dt, t) {
    const s = this.sim, W = this.W, tr = W.track, n = tr.n, ds = tr.step, at = this.at, spec = this.spec;
    this.t = t;
    // punto más cercano, buscando hacia adelante
    let best = 0, bd = Infinity;
    for (let j = 0; j < 40; j++) {
      const i = at(this.idx + j);
      const d = (tr.x[i] - s.pos.x) ** 2 + (tr.z[i] - s.pos.z) ** 2;
      if (d < bd) { bd = d; best = j; }
    }
    if (best > 0) { this.prog += best; this.idx = at(this.idx + best); this.lastMove = t; }
    const i = this.idx, lat = Math.sqrt(bd);
    if (this.passT[i] < 0 || !tr.open) this.passT[i] = t;
    if (!this.done && this.prog >= this.total) this.finishTime = t;
    const v = Math.max(0, s.forwardSpeed);
    // se fue lejos, volcó o quedó trabado: vuelve al camino (como la R del juego)
    if (!this.done && (lat > tr.half + 12 || t - this.lastMove > 10 || (s.overState && s.overState !== 'ok' && s.overTimer > 3))) {
      const j = at(i + 3);
      s.reset(tr.x[j], tr.z[j], Math.atan2(tr.tx[j], tr.tz[j]));
      if ('engineOn' in s) s.engineOn = true;
      this.lastMove = t; this.resets++;
    }
    // volante: persecución pura de un punto adelante sobre el eje
    const L = 6 + 0.4 * v, jl = at(i + Math.round(L / ds));
    const dX = tr.x[jl] - s.pos.x, dZ = tr.z[jl] - s.pos.z;
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    const lx = dX * c - dZ * sn, lz = dX * sn + dZ * c;
    const kappa = (2 * lx) / Math.max(1, lx * lx + lz * lz);
    const delta = Math.atan(kappa * ((spec.wheelbase ?? 2.6) + (spec.understeer ?? 0) * v * v));
    const steer = Math.max(-1, Math.min(1, -delta / (spec.steerMaxAngle ?? 0.5)));
    // velocidad: la que permite lo que viene; terminado, frena
    const vt = this.done ? 0 : this.vmax[at(i + Math.round((v * 0.6) / ds))];
    const err = vt - v;
    const throttle = err > 0 ? Math.min(1, err * 0.5 + 0.15) : 0;
    const brake = err < -0.5 ? Math.min(1, -err * 0.35) : this.done ? 1 : 0;
    s.braking = brake > 0.05; // luces de freno
    s.step(dt, { throttle, brake, pedal: brake, steer, handbrake: false, noReverse: true });
  }
}
