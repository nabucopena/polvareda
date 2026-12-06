import { CatmullRomCurve3, Vector3 } from 'three';
import { mulberry32, smoothstep } from './noise.js';

export const ROAD_HALF = 7; // medio ancho del camino del circuito del desierto (m)
export const SURF_DIRT = 0, SURF_ASPHALT = 1, SURF_MUD = 2, SURF_WET = 3, SURF_SAND = 4, SURF_SOFT = 5;
const SURF_BY_NAME = { dirt: SURF_DIRT, asphalt: SURF_ASPHALT, mud: SURF_MUD, wet: SURF_WET, sand: SURF_SAND, softsand: SURF_SOFT };

/**
 * Pista muestreada cada ~2 m: posición, dirección, altura, medio ancho y superficie.
 * Puede ser un circuito cerrado (vueltas) o un tramo abierto (largada y llegada separadas).
 */
export class Track {
  constructor({ x, z, h, half, surf, open = false, length }) {
    const n = (this.n = x.length);
    this.x = x; this.z = z; this.h = h;
    this.open = open;
    this.length = length;
    this.step = length / (open ? n - 1 : n);
    this.half = half || new Float32Array(n).fill(ROAD_HALF);
    this.surf = surf || new Uint8Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.wrap(i - 1), b = this.wrap(i + 1);
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, x[i]); maxX = Math.max(maxX, x[i]);
      minZ = Math.min(minZ, z[i]); maxZ = Math.max(maxZ, z[i]);
    }
    this.bounds = { minX, maxX, minZ, maxZ };
    // Índice espacial para búsquedas rápidas del punto de pista más cercano.
    this.cell = 20;
    this.buckets = new Map();
    for (let i = 0; i < n; i++) {
      const k = this.key(Math.floor(x[i] / this.cell), Math.floor(z[i] / this.cell));
      let bk = this.buckets.get(k);
      if (!bk) this.buckets.set(k, (bk = []));
      bk.push(i);
    }
  }

  wrap(i) {
    const n = this.n;
    return this.open ? (i < 0 ? 0 : i >= n ? n - 1 : i) : ((i % n) + n) % n;
  }

  key(cx, cz) {
    return (cx + 2000) * 5000 + (cz + 2000);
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
    let resD = dist, resH = this.h[best], resT = best;
    const segs = [[this.wrap(best - 1), best], [best, this.wrap(best + 1)]];
    for (const [a, b] of segs) {
      if (a === b) continue;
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
    return { i: best, t: resT, dist: resD, h: resH, half: this.half[best] };
  }

  /**
   * Todos los tramos de pista cercanos (uno por "pasada": en las horquillas el camino pasa
   * varias veces cerca del mismo punto). Para mezclar alturas sin escalones.
   */
  nearbyRuns(x, z, radius) {
    const cs = this.cell;
    const cx = Math.floor(x / cs), cz = Math.floor(z / cs);
    const r = Math.ceil(radius / cs);
    const r2 = radius * radius;
    const found = [];
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const b = this.buckets.get(this.key(cx + dx, cz + dz));
        if (!b) continue;
        for (let k = 0; k < b.length; k++) {
          const i = b[k];
          const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
          if (d < r2) found.push(i, d);
        }
      }
    }
    if (!found.length) return [];
    // Agrupar por índices consecutivos y quedarse con el más cercano de cada grupo.
    const idx = [];
    for (let k = 0; k < found.length; k += 2) idx.push(k);
    idx.sort((a, b) => found[a] - found[b]);
    const runs = [];
    let bestI = found[idx[0]], bestD = found[idx[0] + 1], prev = bestI;
    for (let m = 1; m < idx.length; m++) {
      const i = found[idx[m]], d = found[idx[m] + 1];
      if (i - prev > 12) { runs.push(this.refine(bestI, x, z, Math.sqrt(bestD))); bestI = i; bestD = d; }
      else if (d < bestD) { bestI = i; bestD = d; }
      prev = i;
    }
    runs.push(this.refine(bestI, x, z, Math.sqrt(bestD)));
    return runs;
  }

  // ---------------------------------------------------------------- constructores

  /** Circuito procedural del desierto (cerrado, con saltos y whoops). */
  static procedural(baseHeight, seed = 7) {
    const rand = mulberry32(seed);
    const ctrl = [];
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const r = 300 + 70 * Math.sin(2 * a + 0.7) + 45 * Math.cos(3 * a + 1.3) + (rand() - 0.5) * 50;
      ctrl.push(new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    const curve = new CatmullRomCurve3(ctrl, true, 'centripetal');
    const length = curve.getLength();
    const n = Math.round(length / 2);
    const step = length / n;
    const pts = curve.getSpacedPoints(n);
    const x = new Float32Array(n), z = new Float32Array(n);
    for (let i = 0; i < n; i++) { x[i] = pts[i].x; z[i] = pts[i].z; }

    // Perfil de altura: terreno base suavizado (media móvil circular, 3 pasadas).
    let prof = new Float32Array(n);
    for (let i = 0; i < n; i++) prof[i] = baseHeight(x[i], z[i], true);
    prof = blur(prof, 14, 3, false);

    const jumps = [0.17, 0.43, 0.8].map((f) => f * length);
    const whoops = [[0.58 * length, 0.66 * length], [0.27 * length, 0.31 * length]];
    for (let i = 0; i < n; i++) {
      const s = i * step;
      let add = 0;
      for (const j of jumps) {
        const u = s - j;
        if (u >= 0 && u < 22) add += 2.6 * (u / 22) ** 2; // rampa que termina empinada
        else if (u >= 22 && u < 28) add += 2.6 * (1 - smoothstep(22, 28, u)); // caída
      }
      for (const [a, b] of whoops) {
        if (s > a && s < b) {
          const env = Math.sin(((s - a) / (b - a)) * Math.PI);
          add += 0.38 * (1 - Math.cos((2 * Math.PI * (s - a)) / 10)) * Math.min(1, env * 3);
        }
      }
      prof[i] += add;
    }
    return new Track({ x, z, h: prof, length, open: false });
  }

  /**
   * Tramo abierto a partir de una polilínea real (metros) y un perfil de alturas
   * def.elev = [[fracción, metros], ...]. def.widths = [[f0, f1, factor], ...] ensancha horquillas.
   * def.closed: circuito (el último punto empalma con el primero; se corre en vueltas).
   */
  static fromPolyline(def) {
    const closed = !!def.closed;
    // Intercalar puntos en los tramos largos (máx. 15 m): la curva de Catmull-Rom se pasa de largo
    // cuando la separación entre puntos cambia mucho (p. ej. una recta de 2 km seguida de puntos
    // cada 50 m) y dibuja rulos donde el camino va y vuelve sobre sí mismo.
    const P = [];
    const src = closed ? [...def.points, def.points[0]] : def.points;
    for (let k = 0; k < src.length; k++) {
      const p = src[k];
      if (k > 0) {
        const q = src[k - 1], L = Math.hypot(p[0] - q[0], p[1] - q[1]), m = Math.ceil(L / 15);
        for (let s = 1; s < m; s++) P.push([q[0] + ((p[0] - q[0]) * s) / m, q[1] + ((p[1] - q[1]) * s) / m]);
      }
      P.push(p);
    }
    if (closed) P.pop(); // el primero ya está
    const np = P.length;
    // 1) curva fina con Catmull-Rom
    const fine = [];
    const sub = 4;
    const W = (i) => P[closed ? (i + np) % np : Math.max(0, Math.min(np - 1, i))];
    for (let i = 0; i < (closed ? np : np - 1); i++) {
      const p0 = W(i - 1), p1 = W(i), p2 = W(i + 1), p3 = W(i + 2);
      for (let k = 0; k < sub; k++) fine.push(catmull(p0, p1, p2, p3, k / sub));
    }
    fine.push(closed ? P[0] : P[np - 1]);
    const cum = [0];
    for (let i = 1; i < fine.length; i++) cum.push(cum[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
    const length = cum[cum.length - 1];
    // 2) re-muestreo uniforme cada ~2 m
    const n = Math.round(length / 2) + (closed ? 0 : 1);
    const step = length / (closed ? n : n - 1);
    const x = new Float32Array(n), z = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const target = i * step;
      while (j < fine.length - 2 && cum[j + 1] <= target) j++;
      const a = fine[j], b = fine[j + 1];
      const t = cum[j + 1] > cum[j] ? Math.min(1, (target - cum[j]) / (cum[j + 1] - cum[j])) : 0;
      x[i] = a[0] + (b[0] - a[0]) * t;
      z[i] = a[1] + (b[1] - a[1]) * t;
    }
    // 3) alturas del perfil, suavizadas
    const E = def.elev.slice().sort((p, q) => p[0] - q[0]);
    let h = new Float32Array(n);
    let k = 0;
    const fd = closed ? n : n - 1;
    for (let i = 0; i < n; i++) {
      const f = i / fd;
      while (k < E.length - 1 && E[k + 1][0] <= f) k++;
      const [f0, h0] = E[k], [f1, h1] = E[Math.min(E.length - 1, k + 1)];
      h[i] = f1 > f0 ? h0 + (h1 - h0) * Math.min(1, (f - f0) / (f1 - f0)) : h0;
    }
    h = blur(h, Math.round((def.elevSmooth || 40) / step), 3, !closed);
    // 4) ancho (ensanches en horquillas, con transición suave) y superficie por tramo
    let half = new Float32Array(n).fill(def.halfWidth);
    for (const [f0, f1, fac] of def.widths || []) {
      for (let i = Math.floor(f0 * fd); i <= Math.ceil(f1 * fd) && i < n; i++) half[i] = def.halfWidth * fac;
    }
    half = blur(half, 6, 2, !closed);
    const surf = new Uint8Array(n).fill(def.base === 'asphalt' ? SURF_ASPHALT : SURF_DIRT);
    for (const [f0, f1, type] of def.sections || []) {
      const s = SURF_BY_NAME[type] ?? SURF_DIRT;
      for (let i = Math.floor(f0 * fd); i <= Math.ceil(f1 * fd) && i < n; i++) surf[i] = s;
    }
    return new Track({ x, z, h, half, surf, open: !closed, length });
  }
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

/** Media móvil repetida (≈ gaussiano). open=true no da la vuelta en los extremos. */
function blur(arr, w, passes, open) {
  const n = arr.length;
  let a = arr;
  const at = open ? (i) => a[i < 0 ? 0 : i >= n ? n - 1 : i] : (i) => a[((i % n) + n) % n];
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(n);
    let acc = 0;
    for (let k = -w; k <= w; k++) acc += at(k);
    for (let i = 0; i < n; i++) {
      out[i] = acc / (2 * w + 1);
      acc += at(i + w + 1) - at(i - w);
    }
    a = out;
  }
  return a;
}
