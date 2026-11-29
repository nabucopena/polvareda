import { CatmullRomCurve3, Vector3 } from 'three';
import { mulberry32, smoothstep } from './noise.js';

export const ROAD_HALF = 7; // medio ancho del camino de tierra (m)

/**
 * Circuito cerrado. Se muestrea cada ~2 m: posición, dirección y altura del camino.
 * La altura sigue suavemente al terreno y le suma saltos y "whoops".
 */
export class Track {
  constructor(baseHeight, seed = 7) {
    const rand = mulberry32(seed);
    const ctrl = [];
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const r = 300 + 70 * Math.sin(2 * a + 0.7) + 45 * Math.cos(3 * a + 1.3) + (rand() - 0.5) * 50;
      ctrl.push(new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    const curve = new CatmullRomCurve3(ctrl, true, 'centripetal');
    this.length = curve.getLength();
    const n = (this.n = Math.round(this.length / 2));
    this.step = this.length / n;
    const pts = curve.getSpacedPoints(n);

    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.h = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = pts[i].x;
      this.z[i] = pts[i].z;
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n;
      let dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }

    // Perfil de altura: terreno base suavizado (media móvil circular, 3 pasadas).
    let prof = new Float32Array(n);
    for (let i = 0; i < n; i++) prof[i] = baseHeight(this.x[i], this.z[i], true);
    const W = 14;
    for (let pass = 0; pass < 3; pass++) {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = -W; k <= W; k++) s += prof[(i + k + n) % n];
        out[i] = s / (2 * W + 1);
      }
      prof = out;
    }

    // Accidentes del recorrido.
    const L = this.length;
    this.jumps = [0.17, 0.43, 0.8].map((f) => f * L);
    this.whoops = [[0.58 * L, 0.66 * L], [0.27 * L, 0.31 * L]];
    for (let i = 0; i < n; i++) prof[i] += this.feature(i * this.step);
    this.h = prof;

    // Índice espacial para búsquedas rápidas del punto de pista más cercano.
    this.cell = 20;
    this.buckets = new Map();
    for (let i = 0; i < n; i++) {
      const k = this.key(Math.floor(this.x[i] / this.cell), Math.floor(this.z[i] / this.cell));
      let b = this.buckets.get(k);
      if (!b) this.buckets.set(k, (b = []));
      b.push(i);
    }
  }

  feature(s) {
    let add = 0;
    for (const j of this.jumps) {
      const u = s - j;
      if (u >= 0 && u < 22) add += 2.6 * (u / 22) ** 2; // rampa que termina empinada
      else if (u >= 22 && u < 28) add += 2.6 * (1 - smoothstep(22, 28, u)); // caída
    }
    for (const [a, b] of this.whoops) {
      if (s > a && s < b) {
        const env = Math.sin(((s - a) / (b - a)) * Math.PI);
        add += 0.38 * (1 - Math.cos((2 * Math.PI * (s - a)) / 10)) * Math.min(1, env * 3);
      }
    }
    return add;
  }

  key(cx, cz) {
    return (cx + 1000) * 4000 + (cz + 1000);
  }

  /** Punto de pista más cercano a (x,z). Devuelve null si no hay ninguno dentro de `radius`. */
  nearest(x, z, radius = 40) {
    const cs = this.cell;
    const cx = Math.floor(x / cs), cz = Math.floor(z / cs);
    const r = Math.ceil(radius / cs);
    let best = -1, bd = radius * radius;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const b = this.buckets.get(this.key(cx + dx, cz + dz));
        if (!b) continue;
        for (let k = 0; k < b.length; k++) {
          const i = b[k];
          const ex = this.x[i] - x, ez = this.z[i] - z;
          const d = ex * ex + ez * ez;
          if (d < bd) { bd = d; best = i; }
        }
      }
    }
    if (best < 0) return null;
    return this.refine(best, x, z, Math.sqrt(bd));
  }

  /** Igual que nearest pero siempre encuentra algo (búsqueda completa si hace falta). */
  nearestAny(x, z) {
    const q = this.nearest(x, z, 80);
    if (q) return q;
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return this.refine(best, x, z, Math.sqrt(bd));
  }

  refine(best, x, z, dist) {
    const n = this.n;
    let resD = dist, resH = this.h[best], resT = best;
    const segs = [[(best - 1 + n) % n, best], [best, (best + 1) % n]];
    for (const [a, b] of segs) {
      const ax = this.x[a], az = this.z[a];
      const sx = this.x[b] - ax, sz = this.z[b] - az;
      const len2 = sx * sx + sz * sz;
      let t = ((x - ax) * sx + (z - az) * sz) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(ax + sx * t - x, az + sz * t - z);
      if (d < resD) {
        resD = d;
        resH = this.h[a] + (this.h[b] - this.h[a]) * t;
        resT = a + t;
      }
    }
    return { i: best, t: resT, dist: resD, h: resH };
  }
}
