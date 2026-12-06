import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Track, SURF_ASPHALT, SURF_MUD, SURF_WET, SURF_SAND, SURF_SOFT } from '../track.js';
import { Colliders } from '../collide.js';
import { mulberry32, smoothstep, clamp, makeNoise2D } from '../noise.js';
import { part, B } from '../geom.js';
import { cactusGeo, bushGeo, rockGeo, treeGeo, finishTexture } from '../props.js';

// Cuesta del Obispo (RP33, Salta): tramo real de 23,7 km armado con datos abiertos.
// Trazado y elementos © colaboradores de OpenStreetMap (ODbL) · alturas SRTM (NASA) ·
// colores del terreno a partir de Sentinel-2 cloudless 2016 de EOX (CC BY 4.0).

const CH = 64; // chunk de terreno (m)
const SKIRT = 8; // faldones: tapan las grietas entre zonas con distinto detalle (m hacia abajo)
const BLOCK = 256; // bloque de dibujo (m): se agrupan chunks para hacer pocos draw calls
const SHOULDER = 16; // m en los que el terreno se acomoda a la altura del camino
const _c = new THREE.Color();
const C = (hex) => new THREE.Color(hex);

// ------------------------------------------------------------------ utilidades

/** Acumula geometría por bloques de BLOCK m y la convierte en pocas mallas. */
class Blocks {
  constructor() { this.map = new Map(); }
  acc(x, z) {
    const bx = Math.floor(x / BLOCK), bz = Math.floor(z / BLOCK);
    const k = (bx + 1000) * 4000 + bz + 1000;
    let a = this.map.get(k);
    if (!a) this.map.set(k, (a = { pos: [], col: [], idx: [], uv: [], cx: (bx + 0.5) * BLOCK, cz: (bz + 0.5) * BLOCK }));
    return a;
  }
  /** Agrega una geometría no indexada con atributo de color (de part()/mergeGeometries). */
  addGeometry(x, z, geo) {
    const a = this.acc(x, z);
    const p = geo.attributes.position.array, c = geo.attributes.color.array;
    const base = a.pos.length / 3, n = p.length / 3;
    for (let i = 0; i < p.length; i++) a.pos.push(p[i]);
    for (let i = 0; i < c.length; i++) a.col.push(c[i]);
    for (let i = 0; i < n; i++) a.idx.push(base + i);
  }
  build(material, list, range, shadow = false) {
    for (const a of this.map.values()) {
      if (!a.idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
      const col = new Uint8Array(a.col.length);
      for (let i = 0; i < col.length; i++) col[i] = Math.round(clamp(a.col[i], 0, 1) * 255);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
      if (a.uv.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
      const nv = a.pos.length / 3;
      geo.setIndex(new THREE.BufferAttribute(nv < 65535 ? new Uint16Array(a.idx) : new Uint32Array(a.idx), 1));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, material);
      m.receiveShadow = true;
      m.castShadow = shadow;
      list.push({ obj: m, cx: a.cx, cz: a.cz, range });
    }
    this.map.clear();
  }
}

// ------------------------------------------------------------------ terreno

// Tipos de terreno (clasificados con la imagen satelital + pendiente + ríos de OSM).
// grip: agarre (1 = asfalto) · drag: freno por rodadura (m/s²) · visc: freno que crece con la velocidad
// amp/ridge: relieve fino (m): la roca queda quebrada, el pasto apenas ondulado · carve: hundimiento del cauce
export const SURFACES = [
  // drag: freno fijo · visc: freno que crece con la velocidad. Fuera del camino se va bastante
  // más lento (pasto ~120 km/h, monte ~95), pero no "como en el agua".
  // mound: lomas y pozos de 10–25 m (lo que hace saltar y rebotar fuera del camino)
  { kind: 'pasto', grip: 0.58, drag: 2.0, visc: 0.27, amp: 0.3, ridge: 0, mound: 0.55 },
  { kind: 'monte', grip: 0.5, drag: 3.0, visc: 0.4, amp: 0.4, ridge: 0, mound: 0.75 },
  { kind: 'roca', grip: 0.5, drag: 3.2, visc: 0.45, amp: 0.55, ridge: 1.2, mound: 0.9 },
  { kind: 'tierra', grip: 0.42, drag: 1.8, visc: 0.25, amp: 0.32, ridge: 0.3, mound: 0.7 },
  { kind: 'ripio', grip: 0.4, drag: 1.6, visc: 0.22, amp: 0.14, ridge: 0, mound: 0.35 },
  { kind: 'agua', grip: 0.32, drag: 9.0, visc: 0.75, amp: 0, ridge: 0, mound: 0 },
  { kind: 'barro', grip: 0.36, drag: 3.5, visc: 0.4, amp: 0.18, ridge: 0, mound: 0.25 },
  { kind: 'arena', grip: 0.42, drag: 3.5, visc: 0.35, amp: 0.3, ridge: 0, mound: 1.0 },
  { kind: 'hielo', grip: 0.22, drag: 0.3, visc: 0.02, amp: 0.05, ridge: 0, mound: 0.1 },
  // costa: arena mojada de la orilla (firme y lisa) y piso del pinar (pinocha sobre arena)
  { kind: 'arena', grip: 0.62, drag: 0.9, visc: 0.08, amp: 0.04, ridge: 0, mound: 0.05 },
  { kind: 'tierra', grip: 0.5, drag: 2.2, visc: 0.28, amp: 0.25, ridge: 0, mound: 0.5 },
];
const S_ASPHALT = { kind: 'asfalto', grip: 1, drag: 0, visc: 0 };
const S_DIRT = { kind: 'camino', grip: 0.85, drag: 0.2, visc: 0 };
const S_FORD = { kind: 'vado', grip: 0.7, drag: 2.5, visc: 0.2 };
const S_MUD = { kind: 'barro', grip: 0.6, drag: 1.4, visc: 0.06 }; // camino embarrado
const S_WET = { kind: 'mojado', grip: 0.7, drag: 0.4, visc: 0 }; // llovizna: piso mojado
const S_ICE = { kind: 'hielo', grip: 0.3, drag: 0.1, visc: 0 }; // escarcha
const S_SAND = { kind: 'arena', grip: 0.74, drag: 0.6, visc: 0.02 }; // huella en la arena firme (la playa)
const S_SOFT = { kind: 'arena', grip: 0.64, drag: 1.3, visc: 0.05 }; // huella en la arena suelta (médanos)
const ROAD_SURF = [S_DIRT, S_ASPHALT, S_MUD, S_WET, S_SAND, S_SOFT];
const PEBBLE = new THREE.Color(0xaaa395); // canto rodado de las orillas

function decodeSurface(s) {
  if (!s) return null;
  const bytes = typeof atob === 'function' ? Uint8Array.from(atob(s.rle), (c) => c.charCodeAt(0)) : Uint8Array.from(Buffer.from(s.rle, 'base64'));
  const grid = new Uint8Array(s.nx * s.ny);
  let k = 0;
  for (let i = 0; i < bytes.length; i += 2) { grid.fill(bytes[i], k, k + bytes[i + 1]); k += bytes[i + 1]; }
  return { ...s, grid };
}

/**
 * Perfil de ríos y arroyos: re-muestreo cada 5 m, sentido de la corriente según el relieve,
 * nivel que SIEMPRE baja (con una pendiente mínima) y empalme de los arroyos con el río.
 */
function buildRiverProfiles(features, T) {
  const STEP = 5, MIN_DROP = 0.004 * STEP; // al menos 0,4 % de pendiente
  const make = (pts, hw, depth) => {
    const P = [];
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
      for (let i = 0; i < m; i++) P.push({ x: ax + ((bx - ax) * i) / m, z: az + ((bz - az) * i) / m });
    }
    const last = pts[pts.length - 1];
    P.push({ x: last[0], z: last[1] });
    for (const p of P) p.h = T.demAt(p.x, p.z);
    if (P[0].h < P[P.length - 1].h) P.reverse(); // la corriente va de lo alto a lo bajo
    // el agua no puede quedar por encima del suelo: se compara con el terreno real (relieve +
    // acomodo al camino + rugosidad) en el centro y en las dos orillas
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L;
      const p = P[i];
      p.h = Math.min(p.h, T.heightNoCarve(p.x, p.z), T.heightNoCarve(p.x + nx * hw, p.z + nz * hw), T.heightNoCarve(p.x - nx * hw, p.z - nz * hw));
    }
    // nivel: nunca sube (mínimo corrido desde la naciente)
    let cur = P[0].h - 0.3;
    for (const p of P) { cur = Math.min(cur - MIN_DROP, p.h - 0.3); p.s = cur; }
    // suavizado sin levantar el agua: me quedo con el menor entre el suavizado y el original
    // (el mínimo de dos perfiles que no suben tampoco sube)
    for (let pass = 0; pass < 2; pass++) {
      const out = P.map((p, i) => { let a = 0, c = 0; for (let k = -3; k <= 3; k++) { const q = P[Math.max(0, Math.min(P.length - 1, i + k))]; a += q.s; c++; } return a / c; });
      P.forEach((p, i) => { p.s = Math.min(out[i], p.s); });
    }
    let dist = 0;
    P.forEach((p, i) => { if (i) dist += Math.hypot(p.x - P[i - 1].x, p.z - P[i - 1].z); p.u = dist; });
    return { P, hw, depth };
  };
  const rivers = (features.river || []).map((pts) => make(pts, features.riverHalfWidth ?? 3.5, features.riverDepth ?? 0.6));
  const streams = (features.streams || []).map((pts) => make(pts, 1.4, 0.3));
  // empalme: un arroyo que desemboca en el río no puede terminar por debajo del nivel del río
  for (const st of streams) {
    const end = st.P[st.P.length - 1];
    let lvl = null, bd = 25;
    for (const rv of rivers) for (const p of rv.P) { const d = Math.hypot(p.x - end.x, p.z - end.z); if (d < bd) { bd = d; lvl = p.s; } }
    if (lvl !== null) for (const p of st.P) p.s = Math.max(p.s, lvl + 0.05);
  }
  const all = [...rivers, ...streams];
  all.forEach((r, k) => { r.id = k; });
  // índice espacial de segmentos (celdas de 32 m, con margen de 60 m)
  const cell = 32, grid = new Map(), segs = [];
  for (const r of all) {
    for (let i = 0; i < r.P.length - 1; i++) {
      const a = r.P[i], b = r.P[i + 1];
      const sg = { rid: r.id, ax: a.x, az: a.z, ah: a.s, bx: b.x, bz: b.z, bh: b.s, hw: r.hw, depth: r.depth };
      segs.push(sg);
      const M = 60 + r.hw;
      for (let cx = Math.floor((Math.min(a.x, b.x) - M) / cell); cx <= Math.floor((Math.max(a.x, b.x) + M) / cell); cx++)
        for (let cz = Math.floor((Math.min(a.z, b.z) - M) / cell); cz <= Math.floor((Math.max(a.z, b.z) + M) / cell); cz++) {
          const k = cx * 100000 + cz;
          let bk = grid.get(k);
          if (!bk) grid.set(k, (bk = []));
          bk.push(sg);
        }
    }
  }
  return { all, segs, grid, cell };
}

class MountainTerrain {
  constructor(track, data, patches, noise) {
    this.track = track;
    this.noise = noise;
    const dem = (this.dem = data.dem);
    this.pal = data.colors.pal.map((c) => C(c));
    this.cgrid = data.colors.grid;
    this.patches = patches;
    let maxHalf = 0;
    for (let i = 0; i < track.n; i++) maxHalf = Math.max(maxHalf, track.half[i]);
    this.R = maxHalf + SHOULDER;
    const x1 = dem.x0 + (dem.nx - 1) * dem.step, z1 = dem.y0 + (dem.ny - 1) * dem.step;
    this.gx0 = Math.ceil(dem.x0 / CH) * CH;
    this.gz0 = Math.ceil(dem.y0 / CH) * CH;
    this.gnx = Math.floor((x1 - this.gx0) / CH);
    this.gnz = Math.floor((z1 - this.gz0) / CH);
    this.limits = { minX: this.gx0 + 30, maxX: this.gx0 + this.gnx * CH - 30, minZ: this.gz0 + 30, maxZ: this.gz0 + this.gnz * CH - 30 };
    this.chunks = new Map();
    this.info = { road: 0, shoulder: 0, surf: 0, patch: null };
    this.sat = data._satPixels || null; // imagen satelital a 5 m (si está cargada)
    // brillo promedio de la imagen: el retoque se adapta (la Cuesta es oscura, Los Colorados muy clara)
    this.satGain = 1;
    if (this.sat) {
      let sum = 0, n = 0;
      const D = this.sat.data;
      for (let k = 0; k < D.length; k += 4 * 97) { sum += 0.3 * D[k] + 0.59 * D[k + 1] + 0.11 * D[k + 2]; n++; }
      this.satGain = clamp(118 / (sum / n), 0.7, 1.4);
    }
    this.surface = decodeSurface(data.surface); // tipos de terreno a 10 m
    this.curRes = 32;
    this.rivers = buildRiverProfiles(data.features || {}, this); // ríos y arroyos que siempre bajan
  }

  demAt(x, z) {
    const d = this.dem;
    let gx = (x - d.x0) / d.step, gz = (z - d.y0) / d.step;
    gx = clamp(gx, 0, d.nx - 1.001); gz = clamp(gz, 0, d.ny - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const H = d.H, nx = d.nx;
    const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i], e = H[(j + 1) * nx + i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + e * fx) * fz;
  }

  /** ¿Hay algún río o arroyo a menos de 60 m? (devuelve la celda con sus tramos) */
  riverAt(x, z) {
    const R = this.rivers;
    if (!R || !R.segs.length) return null;
    return R.grid.get(Math.floor(x / R.cell) * 100000 + Math.floor(z / R.cell)) || null;
  }

  /**
   * Talla los cauces: el terreno nunca queda por encima del agua cerca de un río. Se tiene en cuenta
   * cada tramo cercano y se queda con el más bajo (en las confluencias manda el río, no el arroyo).
   * Cerca del camino (grilla de 2 m) hay lecho y orillas; con grilla gruesa, un fondo plano más ancho.
   */
  carve(h, segs, res, x, z) {
    // el tramo más cercano de CADA cauce (si no, el tramo de más abajo de un arroyo empinado
    // hundiría el terreno y el agua de más arriba quedaría flotando)
    const best = new Map();
    for (const sg of segs) {
      const sx = sg.bx - sg.ax, sz = sg.bz - sg.az, L2 = sx * sx + sz * sz || 1;
      const t = clamp(((x - sg.ax) * sx + (z - sg.az) * sz) / L2, 0, 1);
      const d = Math.hypot(sg.ax + sx * t - x, sg.az + sz * t - z);
      const cur = best.get(sg.rid);
      if (!cur || d < cur.d) best.set(sg.rid, { d, lvl: sg.ah + (sg.bh - sg.ah) * t, hw: sg.hw, depth: sg.depth });
    }
    // dentro del agua de un cauce (o casi) manda sólo ese cauce: la orilla de otro cauce cercano
    // más bajo no puede hundirle el lecho (si no, su agua quedaría colgando)
    let own = null;
    for (const c of best.values()) if (c.d < c.hw + 1.5 && (!own || c.d - c.hw < own.d - own.hw)) own = c;
    const list = own ? [own] : best.values();
    let out = h;
    for (const { d, lvl, hw, depth } of list) {
      if (d > 60 + hw) continue;
      // lecho en forma de cuenco, al menos del tamaño de una celda de la grilla, que sube hasta
      // el nivel del agua en la orilla (así el borde del agua no queda en el aire)
      const bowl = res <= 2 ? hw : res <= 4 ? Math.max(hw, 4.5) : res <= 8 ? 10 : 46;
      const deep = res <= 4 ? depth : 0.4;
      let target;
      if (d <= bowl) target = lvl - 0.05 - deep * (1 - (d / bowl) ** 2);
      else target = lvl - 0.05 + (d - bowl) * 0.6; // orillas
      if (target < out) out = target;
    }
    return out;
  }

  /** Cauce más cercano (distancia al eje y medio ancho), o null si no hay agua a menos de 60 m. */
  waterInfo(x, z) {
    const segs = this.riverAt(x, z);
    if (!segs) return null;
    let best = null;
    for (const sg of segs) {
      const sx = sg.bx - sg.ax, sz = sg.bz - sg.az, L2 = sx * sx + sz * sz || 1;
      const t = clamp(((x - sg.ax) * sx + (z - sg.az) * sz) / L2, 0, 1);
      const d = Math.hypot(sg.ax + sx * t - x, sg.az + sz * t - z);
      if (!best || d - sg.hw < best.d - best.hw) best = { d, hw: sg.hw };
    }
    return best;
  }

  /** ¿Hay agua a menos de `r` m? */
  waterNear(x, z, r) {
    const segs = this.riverAt(x, z);
    if (!segs) return false;
    for (const sg of segs) {
      const sx = sg.bx - sg.ax, sz = sg.bz - sg.az, L2 = sx * sx + sz * sz || 1;
      const t = clamp(((x - sg.ax) * sx + (z - sg.az) * sz) / L2, 0, 1);
      if (Math.hypot(sg.ax + sx * t - x, sg.az + sz * t - z) < r) return true;
    }
    return false;
  }

  /**
   * Altura del camino en un punto: rasante + peralte (el lado de afuera de la curva más alto)
   * + deformaciones del piso (lomos, pozos y ondulaciones, más fuertes en el barro).
   */
  roadSurface(q, x, z, half) {
    const tr = this.track, i = q.i;
    const lat = (x - tr.x[i]) * -tr.tz[i] + (z - tr.z[i]) * tr.tx[i]; // + a la derecha
    const l = clamp(lat, -half, half);
    let h = q.h;
    if (tr.bank) h -= tr.bank[i] * l;
    if (tr.rough) {
      const s = q.t * tr.step, a = tr.rough[i], n = this.noise;
      h += a * (0.07 * n(s * 0.31, l * 0.35) + 0.1 * n(s * 0.085 + 11, l * 0.16) + 0.05 * n(s * 0.6 - 4, l * 0.8));
    }
    return h;
  }

  /** Altura del terreno sin tallar los cauces (para calcular el nivel del agua). */
  heightNoCarve(x, z) {
    const saved = this.rivers;
    this.rivers = null;
    const h = this.heightFrom(x, z, this.candidates(x - 1, z - 1, x + 1, z + 1));
    this.rivers = saved;
    return h;
  }

  classAt(x, z) {
    const s = this.surface;
    if (!s) return 0;
    const i = clamp(Math.round((x - s.x0) / s.step), 0, s.nx - 1), j = clamp(Math.round((z - s.y0) / s.step), 0, s.ny - 1);
    return s.grid[j * s.nx + i];
  }

  /** Relieve fino según el terreno (mezcla suave entre celdas vecinas, sin escalones). */
  detail(x, z) {
    const s = this.surface;
    if (!s) return this.noise(x * 0.07, z * 0.07) * 0.6;
    const gx = clamp((x - s.x0) / s.step, 0, s.nx - 1.001), gz = clamp((z - s.y0) / s.step, 0, s.ny - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    let amp = 0, ridge = 0, carve = 0, mound = 0;
    for (const [di, dj, w] of [[0, 0, (1 - fx) * (1 - fz)], [1, 0, fx * (1 - fz)], [0, 1, (1 - fx) * fz], [1, 1, fx * fz]]) {
      const S = SURFACES[s.grid[(j + dj) * s.nx + i + di]];
      amp += S.amp * w; ridge += S.ridge * w; carve += (S.carve || 0) * w; mound += (S.mound || 0) * w;
    }
    const n = this.noise;
    let h = carve + amp * (n(x * 0.23, z * 0.23) * 0.8 + n(x * 0.55 + 3, z * 0.55) * 0.4);
    if (ridge > 0) { const r = 1 - Math.abs(n(x * 0.14 + 7, z * 0.14 - 2)); h += ridge * (r * r * 1.6 - 0.55); }
    if (mound > 0) {
      // lomas y pozos, con zonas más castigadas que otras
      const zone = 0.55 + 0.45 * n(x * 0.006 - 13, z * 0.006 + 9);
      h += mound * zone * (n(x * 0.045 + 21, z * 0.045 - 6) * 1.1 + n(x * 0.09 - 3, z * 0.09 + 17) * 0.55);
      // cárcavas: zanjas angostas que cortan la ladera (en el pasto y la tierra suelta)
      const g = 1 - Math.abs(n(x * 0.022 + 31, z * 0.022 - 40));
      h -= mound * zone * 1.4 * smoothstep(0.86, 0.98, g);
    }
    return h;
  }

  colorAt(x, z, out) {
    if (this.sat) {
      // imagen satelital (sRGB), bilineal, un poco más clara y saturada para que se lea en el juego
      const S = this.sat;
      const gx = clamp((x - S.x0) / S.step, 0, S.w - 1.001), gz = clamp((z - S.y0) / S.step, 0, S.h - 1.001);
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, D = S.data, w4 = S.w * 4;
      const at = (c) => {
        const k = j * w4 + i * 4 + c;
        return (D[k] * (1 - fx) + D[k + 4] * fx) * (1 - fz) + (D[k + w4] * (1 - fx) + D[k + w4 + 4] * fx) * fz;
      };
      const k0 = this.satGain;
      let r = at(0) * k0, g = at(1) * k0, b = at(2) * k0;
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      r = l + (r - l) * 1.06; g = l + (g - l) * 1.06; b = l + (b - l) * 1.06; // saturación (apenas)
      const lift = (v) => clamp(((v - 118) * 1.12 + 128) / 255, 0, 1); // contraste
      return out.setRGB(lift(r), lift(g), lift(b), THREE.SRGBColorSpace);
    }
    const d = this.dem;
    let gx = (x - d.x0) / d.step, gz = (z - d.y0) / d.step;
    gx = clamp(gx, 0, d.nx - 1.001); gz = clamp(gz, 0, d.ny - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const g = this.cgrid, nx = d.nx, P = this.pal;
    const p = (ii, jj) => P[g.charCodeAt(jj * nx + ii) - 97] || P[0];
    const a = p(i, j), b = p(i + 1, j), c = p(i, j + 1), e = p(i + 1, j + 1);
    const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
    out.setRGB(a.r * w00 + b.r * w10 + c.r * w01 + e.r * w11, a.g * w00 + b.g * w10 + c.g * w01 + e.g * w11, a.b * w00 + b.b * w10 + c.b * w01 + e.b * w11);
    return out;
  }

  /** Índices de muestras de pista cerca de un rectángulo (ordenados). */
  candidates(x0, z0, x1, z1) {
    const tr = this.track, cs = tr.cell, R = this.R;
    const out = [];
    for (let cx = Math.floor((x0 - R) / cs); cx <= Math.floor((x1 + R) / cs); cx++) {
      for (let cz = Math.floor((z0 - R) / cs); cz <= Math.floor((z1 + R) / cs); cz++) {
        const b = tr.buckets.get(tr.key(cx, cz));
        if (b) for (const i of b) out.push(i);
      }
    }
    return out.sort((a, b) => a - b);
  }

  /**
   * Altura "de diseño": relieve real (DEM) acomodado al camino. Mezcla ponderada de todas las
   * pasadas cercanas del camino y de los ensanches (miradores, vados): sin escalones en las horquillas.
   */
  heightFrom(x, z, cands) {
    const tr = this.track, info = this.info;
    const R2 = this.R * this.R;
    info.road = 0; info.shoulder = 0; info.surf = -1; info.patch = null;
    let num = this.demAt(x, z), den = 1, onRoad = null, bestE = Infinity;
    const det = this.detail(x, z);
    let patchE = Infinity;
    let runI = -1, runD = Infinity, prev = -1000;
    const flush = () => {
      if (runI < 0) return;
      const q = tr.refine(runI, x, z, Math.sqrt(runD));
      const half = tr.half[q.i];
      const e = q.dist - half;
      if (tr.bank || tr.rough) q.h = this.roadSurface(q, x, z, half);
      if (e < bestE) { bestE = e; info.surf = tr.surf[q.i]; }
      info.road = Math.max(info.road, 1 - smoothstep(-0.5, 0.5, e));
      info.shoulder = Math.max(info.shoulder, 1 - smoothstep(0.5, 2.2, e));
      if (e <= 0) { if (!onRoad || e < onRoad.e) onRoad = { h: q.h, e }; }
      else {
        const t = Math.min(1, e / SHOULDER);
        const w = ((1 - t) * (1 - t)) / (t * t + 1e-3);
        num += w * q.h; den += w;
      }
      runI = -1; runD = Infinity;
    };
    for (let k = 0; k < cands.length; k++) {
      const i = cands[k];
      const d2 = (tr.x[i] - x) ** 2 + (tr.z[i] - z) ** 2;
      if (d2 > R2) continue;
      if (i - prev > 12) flush();
      prev = i;
      if (d2 < runD) { runD = d2; runI = i; }
    }
    flush();
    for (const p of this.patches) {
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz > (p.a + 10) ** 2) continue;
      const u = dx * p.tx + dz * p.tz, v = dx * p.rx + dz * p.rz;
      const rr = Math.sqrt((u / p.a) ** 2 + (v / p.b) ** 2);
      const e = (rr - 1) * Math.min(p.a, p.b);
      patchE = Math.min(patchE, e);
      if (e <= 0) { info.patch = p; if (!onRoad) onRoad = { h: p.h, e: 0 }; }
      else if (e < 8) { const t = e / 8; const w = ((1 - t) * (1 - t)) / (t * t + 1e-3); num += w * p.h; den += w; }
      if (e < 0.8 && p.type !== 'water') info.road = Math.max(info.road, 1 - smoothstep(-0.4, 0.8, e)), info.patch = info.patch || p;
    }
    if (onRoad) return onRoad.h;
    // el relieve fino se suaviza cerca del camino y de los ensanches
    let h = num / den + det * smoothstep(1, 7, Math.min(bestE, patchE));
    const rv = this.riverAt(x, z);
    if (rv) h = this.carve(h, rv, this.curRes, x, z);
    return h;
  }

  build(list, quality) {
    const tr = this.track;
    const R = this.R;
    // 1) decidir qué chunks existen y con qué resolución. Todo el mapa se puede manejar (fuera de
    // ruta también): grilla fina junto al camino, media hasta ~250 m y gruesa (8 m) en el resto.
    // Distancia aproximada de cada chunk al camino (barriendo el camino, hasta ~800 m):
    const far = new Float32Array(this.gnx * this.gnz).fill(1e4), NB = 13;
    for (let i = 0; i < tr.n; i += 3) {
      const ci = Math.floor((tr.x[i] - this.gx0) / CH), cj = Math.floor((tr.z[i] - this.gz0) / CH);
      for (let a = Math.max(0, ci - NB); a <= Math.min(this.gnx - 1, ci + NB); a++)
        for (let b = Math.max(0, cj - NB); b <= Math.min(this.gnz - 1, cj + NB); b++) {
          const d = Math.hypot(this.gx0 + (a + 0.5) * CH - tr.x[i], this.gz0 + (b + 0.5) * CH - tr.z[i]);
          if (d < far[a * this.gnz + b]) far[a * this.gnz + b] = d;
        }
    }
    for (let cx = 0; cx < this.gnx; cx++) {
      for (let cz = 0; cz < this.gnz; cz++) {
        const x0 = this.gx0 + cx * CH, z0 = this.gz0 + cz * CH;
        const mx = x0 + CH / 2, mz = z0 + CH / 2;
        const fd = far[cx * this.gnz + cz];
        const q = fd < 46 + R + 4 ? tr.nearest(mx, mz, 46 + R + 4) : null;
        const wet = this.waterNear(mx, mz, 46 + 12);
        let res = q ? 2 : fd < 46 + 250 ? 4 : 8;
        if (wet && res > 4) res = 4; // ríos y arroyos con terreno detallado (si no, el agua flota o se tapa)
        this.chunks.set(cx * 10000 + cz, { res, n: CH / res + 1, x0, z0, h: null, far: fd });
      }
    }
    // 2) alturas y colores de cada chunk
    const blocks = new Blocks();
    const col = new THREE.Color(), tmp = new THREE.Color();
    const asphalt = C(0x4d4d52), dirt = C(0x9e7c58), gravel = C(0xa3957d), water = C(0x6f98b0), rockC = C(0x8a7362);
    const mudC = C(0x5e4630), wetC = C(0x6f5940), iceC = C(0xdfe8ee), sandC = C(0xb9a27a), softC = C(0xd2bb8c);
    for (const ch of this.chunks.values()) {
      const { res, n, x0, z0 } = ch;
      this.curRes = res;
      const cands = this.candidates(x0, z0, x0 + CH, z0 + CH);
      const h = (ch.h = new Float32Array(n * n));
      const marks = new Float32Array(n * n * 3);
      const surfs = new Int8Array(n * n);
      const pt = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i;
        h[k] = this.heightFrom(x0 + i * res, z0 + j * res, cands);
        marks[k * 3] = this.info.road;
        marks[k * 3 + 1] = this.info.shoulder;
        marks[k * 3 + 2] = this.info.patch ? ({ water: 2, mud: 3, ice: 4 }[this.info.patch.type] || 1) : 0;
        surfs[k] = this.info.surf;
      }
      const a = blocks.acc(x0 + CH / 2, z0 + CH / 2);
      const base = a.pos.length / 3;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const x = x0 + i * res, z = z0 + j * res;
        a.pos.push(x, h[k], z);
        // pendiente aproximada (diferencias en la grilla)
        const hl = h[j * n + Math.max(0, i - 1)], hr = h[j * n + Math.min(n - 1, i + 1)];
        const hd = h[Math.max(0, j - 1) * n + i], hu = h[Math.min(n - 1, j + 1) * n + i];
        const span = res * ((i > 0 && i < n - 1) ? 2 : 1);
        const slope = Math.hypot(hr - hl, hu - hd) / span;
        this.groundColor(x, z, slope, col, tmp, rockC);
        const wi = this.waterInfo(x, z);
        if (wi && wi.d < wi.hw + 2.8) { // canto rodado en la orilla, salpicado
          const sp = 0.82 + (Math.abs(Math.sin(x * 12.99 + z * 78.23) * 43758.5) % 1) * 0.3;
          col.lerp(tmp.copy(PEBBLE).multiplyScalar(sp), smoothstep(wi.hw + 2.8, wi.hw + 1.2, wi.d));
        }
        const road = marks[k * 3], sh = marks[k * 3 + 1], pk = marks[k * 3 + 2];
        if (sh > 0 && surfs[k] === SURF_ASPHALT) col.lerp(gravel, sh * 0.8);
        if (road > 0) {
          const rc = pk === 2 ? water : pk === 3 ? mudC : pk === 4 ? iceC : pk === 1 ? dirt : surfs[k] === SURF_ASPHALT ? asphalt : surfs[k] === SURF_MUD ? mudC : surfs[k] === SURF_WET ? wetC : surfs[k] === SURF_SAND ? sandC : surfs[k] === SURF_SOFT ? softC : dirt;
          tmp.copy(rc).multiplyScalar(0.94 + this.noise(x * 0.3, z * 0.3) * 0.08);
          col.lerp(tmp, road);
        }
        a.col.push(col.r, col.g, col.b);
      }
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
        const p0 = base + j * n + i, p1 = base + (j + 1) * n + i + 1, p2 = base + j * n + i + 1, p3 = base + (j + 1) * n + i;
        a.idx.push(p0, p1, p2, p0, p3, p1);
      }
      // Faldones en los bordes: tapan las grietas entre chunks de distinta resolución.
      const edges = [[0, 0, 1, 0], [0, n - 1, 1, 0], [0, 0, 0, 1], [n - 1, 0, 0, 1]];
      for (const [si, sj, di, dj] of edges) {
        const sb = a.pos.length / 3;
        for (let t = 0; t < n; t++) {
          const i = si + di * t, j = sj + dj * t, k = j * n + i;
          a.pos.push(x0 + i * res, h[k] - SKIRT, z0 + j * res);
          a.col.push(a.col[(base + k) * 3], a.col[(base + k) * 3 + 1], a.col[(base + k) * 3 + 2]);
        }
        for (let t = 0; t < n - 1; t++) {
          const i = si + di * t, j = sj + dj * t;
          const top0 = base + j * n + i, top1 = base + (j + dj) * n + i + di;
          const b0 = sb + t, b1 = sb + t + 1;
          a.idx.push(top0, b0, top1, top1, b0, b1, top0, top1, b0, top1, b1, b0);
        }
      }
    }
    // 3) fondo: grilla gruesa (32 m) donde no hay chunks
    const CS = 32, cn = this.gnx * 2 + 1, cm = this.gnz * 2 + 1;
    const ch = (this.coarse = new Float32Array(cn * cm));
    const cc = new Float32Array(cn * cm * 3);
    for (let j = 0; j < cm; j++) for (let i = 0; i < cn; i++) {
      const x = this.gx0 + i * CS, z = this.gz0 + j * CS;
      const k = j * cn + i;
      ch[k] = this.demAt(x, z);
      const rv = this.riverAt(x, z);
      if (rv) ch[k] = this.carve(ch[k], rv, CS, x, z);
      // si lo comparte con un chunk, usar la altura del chunk (empalme exacto)
      const own = this.chunkAt(x - 0.01, z - 0.01) || this.chunkAt(x + 0.01, z + 0.01) || this.chunkAt(x - 0.01, z + 0.01) || this.chunkAt(x + 0.01, z - 0.01);
      if (own) ch[k] = rv ? Math.min(ch[k], this.chunkHeight(own, x, z)) : this.chunkHeight(own, x, z);
    }
    for (let j = 0; j < cm; j++) for (let i = 0; i < cn; i++) {
      const k = j * cn + i, x = this.gx0 + i * CS, z = this.gz0 + j * CS;
      const hl = ch[j * cn + Math.max(0, i - 1)], hr = ch[j * cn + Math.min(cn - 1, i + 1)];
      const hd = ch[Math.max(0, j - 1) * cn + i], hu = ch[Math.min(cm - 1, j + 1) * cn + i];
      this.groundColor(x, z, Math.hypot(hr - hl, hu - hd) / (2 * CS), col, tmp, rockC);
      cc[k * 3] = col.r; cc[k * 3 + 1] = col.g; cc[k * 3 + 2] = col.b;
    }
    for (let j = 0; j < cm - 1; j++) for (let i = 0; i < cn - 1; i++) {
      const x = this.gx0 + i * CS, z = this.gz0 + j * CS;
      if (this.chunkAt(x + CS / 2, z + CS / 2)) continue; // ese lugar lo cubre un chunk detallado
      const a = blocks.acc(x + CS / 2, z + CS / 2);
      const base = a.pos.length / 3;
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const k = (j + dj) * cn + i + di;
        a.pos.push(this.gx0 + (i + di) * CS, ch[k], this.gz0 + (j + dj) * CS);
        a.col.push(cc[k * 3], cc[k * 3 + 1], cc[k * 3 + 2]);
      }
      a.idx.push(base, base + 3, base + 1, base, base + 2, base + 3);
      // Faldones también en el terreno grueso, en los bordes que tocan zonas detalladas: si el borde
      // grueso queda más alto que el detallado, sin esto se abre una ranura por la que se ve el fondo.
      for (const [di, dj, v0, v1] of [[-1, 0, 0, 2], [1, 0, 1, 3], [0, -1, 0, 1], [0, 1, 2, 3]]) {
        if (!this.chunkAt(x + CS / 2 + di * CS, z + CS / 2 + dj * CS)) continue;
        const sb = a.pos.length / 3;
        for (const v of [v0, v1]) {
          a.pos.push(a.pos[(base + v) * 3], a.pos[(base + v) * 3 + 1] - SKIRT, a.pos[(base + v) * 3 + 2]);
          a.col.push(a.col[(base + v) * 3], a.col[(base + v) * 3 + 1], a.col[(base + v) * 3 + 2]);
        }
        const t0 = base + v0, t1 = base + v1, b0 = sb, b1 = sb + 1;
        a.idx.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0); // las dos caras
      }
    }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    mat.userData.terrain = true;
    blocks.build(mat, list, 'terrain');
  }

  groundColor(x, z, slope, out, tmp, rockC) {
    this.colorAt(x, z, out);
    const v = this.noise(x * 0.09 + 40, z * 0.09) * 0.5 + 0.5;
    if (this.sat) {
      out.multiplyScalar(0.94 + v * 0.12); // un poco de textura de cerca
      out.lerp(rockC, smoothstep(0.9, 1.4, slope) * 0.35);
      if (this.classAt(x, z) === 5) out.lerp(tmp.set(0x5f8fa6), 0.55); // agua
      return out;
    }
    // sin imagen: paleta estilizada
    out.r = out.r * 1.12 + 0.02; out.g = out.g * 1.08 + 0.015;
    out.multiplyScalar(0.9 + v * 0.18);
    out.lerp(rockC, smoothstep(0.55, 1.1, slope) * 0.55);
    return out;
  }

  chunkAt(x, z) {
    const cx = Math.floor((x - this.gx0) / CH), cz = Math.floor((z - this.gz0) / CH);
    if (cx < 0 || cz < 0 || cx >= this.gnx || cz >= this.gnz) return null;
    return this.chunks.get(cx * 10000 + cz) || null;
  }

  chunkHeight(c, x, z) {
    const n = c.n, res = c.res;
    let gx = (x - c.x0) / res, gz = (z - c.z0) / res;
    gx = clamp(gx, 0, n - 1.0001); gz = clamp(gz, 0, n - 1.0001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const h = c.h;
    const h00 = h[j * n + i], h10 = h[j * n + i + 1], h01 = h[(j + 1) * n + i], h11 = h[(j + 1) * n + i + 1];
    if (fx >= fz) return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  /** Altura exacta de la superficie dibujada (la física usa esto). */
  heightAt(x, z) {
    const c = this.chunkAt(x, z);
    if (c) return this.chunkHeight(c, x, z);
    const CS = 32, cn = this.gnx * 2 + 1, cm = this.gnz * 2 + 1;
    let gx = (x - this.gx0) / CS, gz = (z - this.gz0) / CS;
    gx = clamp(gx, 0, cn - 1.0001); gz = clamp(gz, 0, cm - 1.0001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const h = this.coarse;
    const h00 = h[j * cn + i], h10 = h[j * cn + i + 1], h01 = h[(j + 1) * cn + i], h11 = h[(j + 1) * cn + i + 1];
    // mismos triángulos que la malla gruesa (diagonal 00-11)
    if (fx >= fz) return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  normalAt(x, z, out, e = 1) {
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  /** Superficie bajo el auto: camino (asfalto/tierra), vado, mirador o el tipo de terreno. */
  surfaceAt(x, z) {
    const q = this.track.nearest(x, z, 20);
    let onRoad = q && q.dist <= q.half + 0.5;
    for (const p of this.patches) {
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz > (p.a + 2) ** 2) continue;
      const u = dx * p.tx + dz * p.tz, v = dx * p.rx + dz * p.rz;
      if ((u / p.a) ** 2 + (v / p.b) ** 2 <= 1) return p.type === 'water' ? S_FORD : p.type === 'mud' ? S_MUD : p.type === 'ice' ? S_ICE : S_DIRT;
    }
    if (onRoad) return ROAD_SURF[this.track.surf[q.i]] || S_DIRT;
    const wi = this.waterInfo(x, z);
    if (wi && wi.d < wi.hw) return SURFACES[5]; // dentro del agua
    if (wi && wi.d < wi.hw + 2.5) return SURFACES[4]; // orilla de piedritas (se maneja como ripio)
    return SURFACES[this.classAt(x, z)] || SURFACES[0];
  }

  roadAt(x, z) {
    return this.surfaceAt(x, z).grip;
  }
}

// ------------------------------------------------------------------ escenario

function rightNormal(track, i) {
  return [-track.tz[i], track.tx[i]];
}

/** Curvatura suavizada con signo (+ dobla a la derecha) para limitar muros interiores. */
function curvature(track) {
  const n = track.n, raw = new Float32Array(n), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = track.wrap(i - 1), b = track.wrap(i + 1);
    const dx = track.tx[b] - track.tx[a], dz = track.tz[b] - track.tz[a];
    const [rx, rz] = rightNormal(track, i);
    const mag = Math.hypot(dx, dz) / (2 * track.step);
    raw[i] = (dx * rx + dz * rz >= 0 ? 1 : -1) * mag;
  }
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -6; k <= 6; k++) s += raw[track.wrap(i + k)];
    out[i] = s / 13;
  }
  return out;
}

function buildWalls(track, terrain, edges, colliders, list) {
  const n = track.n;
  const curv = curvature(track);
  const typeAt = (side) => {
    const t = new Array(n).fill(null), dist = new Float32Array(n);
    for (const [f0, f1, sd, type, ds] of edges) {
      if (!(sd === 'B' || (sd === 'R') === (side > 0))) continue;
      if (type === 'rockwall') continue; // del lado del cerro no va muro: el cerro ya está ahí
      for (let i = Math.floor(f0 * (n - 1)); i <= Math.ceil(f1 * (n - 1)) && i < n; i++) { t[i] = type; dist[i] = ds; }
    }
    return { t, dist };
  };
  const blocks = new Blocks();
  const rnd = mulberry32(5);
  const stone = C(0x9a8c78), rock = C(0x7d5d48), col = new THREE.Color();
  let wallSamples = 0;
  for (const side of [1, -1]) {
    const { t, dist } = typeAt(side);
    let i = 0;
    while (i < n) {
      if (!t[i]) { i++; continue; }
      const type = t[i];
      const run = [];
      while (i < n && t[i] === type) { run.push(i); i += 2; }
      if (run.length < 2) continue;
      const pirca = type !== 'rockwall';
      const H = pirca ? 0.55 : 3.0, TH = pirca ? 0.5 : 1.4; // pirca baja: un auto en el aire la salta
      const pts = run.map((k) => {
        const [rx, rz] = rightNormal(track, k);
        let off = track.half[k] + dist[k];
        const inner = curv[k] * side > 0; // ese lado es el de adentro de la curva
        if (inner && Math.abs(curv[k]) > 1e-4) off = Math.min(off, Math.max(track.half[k] + 0.8, 0.8 / Math.abs(curv[k])));
        const x = track.x[k] + rx * side * off, z = track.z[k] + rz * side * off;
        return { x, z, rx: rx * side, rz: rz * side, y: terrain.heightAt(x, z), hh: H * (pirca ? 0.9 + rnd() * 0.2 : 0.8 + rnd() * 0.6) };
      });
      let gap = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        // huecos: la pirca está derrumbada a trechos (de 4 a 16 m)
        if (gap > 0) { gap--; continue; }
        if (pirca && k > 1 && rnd() < 0.05) { gap = 1 + Math.floor(rnd() * 4); continue; }
        const p = pts[k], q = pts[k + 1];
        const a = blocks.acc(p.x, p.z);
        const base = a.pos.length / 3;
        const lean = pirca ? 0 : 0.5;
        for (const s of [p, q]) {
          // 0 interior-abajo, 1 interior-arriba, 2 exterior-arriba, 3 exterior-abajo
          a.pos.push(s.x, s.y - 0.4, s.z);
          a.pos.push(s.x + s.rx * lean, s.y + s.hh, s.z + s.rz * lean);
          a.pos.push(s.x + s.rx * (TH + lean), s.y + s.hh * 0.95, s.z + s.rz * (TH + lean));
          a.pos.push(s.x + s.rx * TH, s.y - 0.4, s.z + s.rz * TH);
        }
        col.copy(pirca ? stone : rock).multiplyScalar(0.85 + rnd() * 0.3);
        for (let v = 0; v < 8; v++) a.col.push(col.r * (v % 4 === 1 ? 1.1 : 1), col.g, col.b);
        for (let f = 0; f < 3; f++) {
          const A = base + f, Bv = base + f + 1, Cv = base + 4 + f + 1, D = base + 4 + f;
          a.idx.push(A, Bv, Cv, A, Cv, D);
        }
        // choques: círculos a lo largo del muro
        const segLen = Math.hypot(q.x - p.x, q.z - p.z);
        const steps = Math.max(1, Math.round(segLen / 1.3));
        for (let s = 0; s < steps; s++) {
          const u = s / steps;
          const cx = p.x + (q.x - p.x) * u + p.rx * (TH * 0.5 + 0.2), cz = p.z + (q.z - p.z) * u + p.rz * (TH * 0.5 + 0.2);
          // la pirca choca hasta su altura (antes 40 cm más: no se podía saltar) y de costado hace rolar
          colliders.add(cx, cz, pirca ? 0.5 : 0.9, pirca ? p.hh : p.hh + 0.4, { trip: pirca });
          wallSamples++;
        }
      }
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  blocks.build(mat, list, 'near', true);
  return { wallSide: (side) => typeAt(side).t, wallSamples };
}

/** Líneas pintadas en el asfalto y postes delineadores donde no hay muro. */
function buildRoadMarks(track, terrain, wallR, wallL, list) {
  const n = track.n;
  const blocks = new Blocks();
  const white = C(0xf0eee6), yellow = C(0xe8c12c);
  const quad = (a, p1, p2, w, y, color) => {
    // tira entre dos puntos del eje, de ancho w
    const base = a.pos.length / 3;
    for (const p of [p1, p2]) {
      a.pos.push(p.x - p.rx * w, p.y + y, p.z - p.rz * w, p.x + p.rx * w, p.y + y, p.z + p.rz * w);
      a.col.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
    a.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
  };
  const P = (i, off = 0) => {
    const [rx, rz] = rightNormal(track, i);
    const x = track.x[i] + rx * off, z = track.z[i] + rz * off;
    return { x, z, rx, rz, y: track.h[i] };
  };
  const per = Math.round(10 / track.step), dash = Math.round(4 / track.step);
  for (let i = 0; i + dash < n; i += per) {
    if (track.surf[i] !== SURF_ASPHALT) continue;
    quad(blocks.acc(track.x[i], track.z[i]), P(i), P(i + dash), 0.08, 0.035, yellow);
  }
  for (let i = 0; i + 1 < n; i += 1) {
    if (track.surf[i] !== SURF_ASPHALT) continue;
    for (const s of [1, -1]) {
      const off = s * (track.half[i] - 0.35);
      quad(blocks.acc(track.x[i], track.z[i]), P(i, off), P(i + 1, track.half[i + 1] * s - 0.35 * s), 0.06, 0.035, white);
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  blocks.build(mat, list, 'near');

  // Postes delineadores cada ~24 m en los lados sin muro.
  const post = [];
  part(post, B(0.12, 1.0, 0.12), 0xf4f1ea, 0, 0.5, 0);
  part(post, B(0.13, 0.12, 0.13), 0x222222, 0, 0.92, 0);
  part(post, B(0.06, 0.14, 0.135), 0xff6a1a, 0, 0.75, 0);
  const postGeo = mergeGeometries(post);
  const pb = new Blocks();
  const everyP = Math.round(24 / track.step);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < n; i += everyP) {
    for (const [s, walls] of [[1, wallR], [-1, wallL]]) {
      if (walls[i]) continue;
      const [rx, rz] = rightNormal(track, i);
      const off = track.half[i] + 0.9;
      const x = track.x[i] + rx * s * off, z = track.z[i] + rz * s * off;
      const g = postGeo.clone();
      g.applyMatrix4(m4.makeTranslation(x, terrain.heightAt(x, z) - 0.05, z));
      pb.addGeometry(x, z, g);
    }
  }
  pb.build(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), list, 'near');
}

function ichuGeo() {
  // pajonal de altura (ichu): matas amarillentas bajas
  const p = [];
  for (const [x, z, sc] of [[0, 0, 1], [0.5, 0.2, 0.7], [-0.4, 0.3, 0.6]]) {
    const g = new THREE.ConeGeometry(0.45 * sc, 0.9 * sc, 5);
    part(p, g, 0xcdb46c, x, 0.4 * sc, z);
  }
  return mergeGeometries(p);
}

/**
 * Vegetación y rocas a los costados del camino según el tipo de terreno y la altura:
 * pajonal arriba, cardones en las laderas secas del medio, monte y árboles abajo, rocas en la roca.
 */
/**
 * Ordena los objetos de un bloque con los que chocan primero (items: [x, z, escala, ...]) y devuelve
 * cuántos son: la calidad baja sólo saca de los demás, así los obstáculos no cambian con la calidad.
 */
function solidFirst(items, isSolid) {
  const a = items.filter((it) => isSolid(it[2])), b = items.filter((it) => !isSolid(it[2]));
  items.length = 0; items.push(...a, ...b);
  return a.length;
}

function buildScatter(track, terrain, colliders, list, decor) {
  const n = track.n;
  const rnd = mulberry32(77);
  // pesos por tipo de terreno: [pasto, monte, roca, tierra, ripio, agua]
  const tri = (h, a, peak, b) => (h <= a || h >= b ? 0 : h < peak ? (h - a) / (peak - a) : (b - h) / (b - peak));
  const kinds = [
    { geo: cactusGeo(), dens: 0.002, w: [0.6, 0.1, 0.8, 0.7, 0, 0], alt: (h) => tri(h, -1000, -500, -120), scale: () => 0.7 + rnd() * 0.9, collide: (sc) => [0.45 * sc, 5 * sc] },
    { geo: ichuGeo(), dens: 0.018, w: [1, 0.2, 0.3, 0.3, 0.1, 0], alt: (h) => smoothstep(-750, -450, h), scale: () => 0.6 + rnd() * 0.8, plant: 0.4 },
    { geo: bushGeo(), dens: 0.013, w: [0.25, 1, 0.15, 0.2, 0.1, 0], alt: () => 1, scale: () => 0.5 + rnd() * 0.9, plant: 0.7 },
    { geo: treeGeo(), dens: 0.008, w: [0.05, 1, 0, 0, 0.05, 0], alt: (h) => smoothstep(-300, -550, h), scale: () => 0.8 + rnd() * 0.7, collide: (sc) => [0.45 * sc, 6 * sc] },
    { geo: rockGeo(), dens: 0.005, w: [0.12, 0.1, 1, 0.5, 0.4, 0], alt: () => 1, scale: () => 0.4 + rnd() ** 3 * 3.5, collide: (sc) => (sc > 1 ? [sc * 0.85, sc * 0.7] : null), tumble: true },
  ];
  const MIN = 2.5, MAX = 55, band = MAX - MIN;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const dummy = new THREE.Object3D();
  const nrm = new THREE.Vector3();
  const rockTint = C(0x8f7766);
  for (const kd of kinds) {
    const byBlock = new Map();
    const maxW = Math.max(...kd.w);
    const pPerSample = kd.dens * maxW * track.step * band;
    for (let i = 0; i < n; i++) {
      for (const side of [1, -1]) {
        let p = pPerSample;
        while (p > 0) {
          if (rnd() > p) break;
          p -= 1;
          const [rx, rz] = rightNormal(track, i);
          const off = track.half[i] + MIN + rnd() * band;
          const x = track.x[i] + rx * side * off + track.tx[i] * (rnd() - 0.5) * track.step;
          const z = track.z[i] + rz * side * off + track.tz[i] * (rnd() - 0.5) * track.step;
          const c = terrain.classAt(x, z);
          const h = terrain.heightAt(x, z);
          if (rnd() > (kd.w[c] / maxW) * kd.alt(h)) continue;
          const q = track.nearest(x, z, 12);
          if (q && q.dist < track.half[q.i] + MIN) continue; // sobre otra pasada del camino
          terrain.normalAt(x, z, nrm, 1.5);
          if (!kd.tumble && nrm.y < 0.6) continue; // plantas no en paredes
          const k = Math.floor(x / BLOCK) * 4000 + Math.floor(z / BLOCK);
          let arr = byBlock.get(k);
          if (!arr) byBlock.set(k, (arr = { items: [], cx: (Math.floor(x / BLOCK) + 0.5) * BLOCK, cz: (Math.floor(z / BLOCK) + 0.5) * BLOCK }));
          arr.items.push([x, z, kd.scale(), rnd() * Math.PI * 2, rnd(), h]);
        }
      }
    }
    for (const { items, cx, cz } of byBlock.values()) {
      const solid = solidFirst(items, (sc) => kd.plant || kd.stone || (kd.collide && kd.collide(sc)));
      const mesh = new THREE.InstancedMesh(kd.geo, mat, items.length);
      items.forEach(([x, z, sc, rot, r2, h], idx) => {
        dummy.position.set(x, h - (kd.tumble ? sc * 0.3 : 0.15), z);
        if (kd.tumble) dummy.rotation.set(rot, r2 * 3, rot * 0.7);
        else dummy.rotation.set(0, rot, 0);
        dummy.scale.set(sc, kd.tumble ? sc * (0.5 + r2 * 0.4) : sc * (0.85 + r2 * 0.3), sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        if (kd.tumble) mesh.setColorAt(idx, rockTint);
        const col = kd.collide && kd.collide(sc);
        if (col) colliders.add(x, z, col[0], col[1], { mesh, idx });
        if (kd.plant) colliders.add(x, z, kd.plant * sc, 1.2, { mesh, idx, breakable: { kind: 'plant', harm: kd.plant < 0.5 ? HARM.ichu : HARM.bush, mesh, idx, matrix: dummy.matrix.clone() } });
      });
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      list.push({ obj: mesh, cx, cz, range: 'decor' });
      decor.push({ mesh, total: items.length, solid });
    }
  }
}

// ------------------------------------------------------------------ vegetación por zonas (pistas con biomas)

function jungleTreeGeo() {
  // árbol de selva: tronco alto, raíces tabulares y copa en capas
  const p = [];
  part(p, new THREE.CylinderGeometry(0.45, 0.8, 11, 7), 0x5b4632, 0, 5.5, 0);
  for (let k = 0; k < 4; k++) { const b = B(0.25, 1.6, 1.8); b.rotateY((k * Math.PI) / 2); part(p, b, 0x5b4632, 0, 0.8, 0); }
  for (const [y, r, c, ox] of [[10.5, 4.2, 0x2f5a26, 0], [12.4, 3.4, 0x3b6e2e, 0.8], [9.4, 3.0, 0x2a4f22, -1.2], [13.6, 2.4, 0x467a34, -0.5]]) {
    const g = new THREE.IcosahedronGeometry(r, 0); g.scale(1, 0.55, 1); part(p, g, c, ox, y, ox * 0.6);
  }
  for (const [x, z] of [[1.4, 0.6], [-1.1, -0.9]]) part(p, B(0.06, 7, 0.06), 0x3c5a2a, x, 6.5, z); // lianas
  return mergeGeometries(p);
}
function cloudTreeGeo() {
  // bosque de niebla: árbol torcido con musgo y "barba de viejo" colgando
  const p = [];
  const t = new THREE.CylinderGeometry(0.3, 0.5, 7, 6); t.rotateZ(0.12); part(p, t, 0x6b5a46, 0, 3.5, 0);
  for (const [y, r, c, ox] of [[7.2, 2.8, 0x4f6a48, 0], [8.4, 2.0, 0x5d7a55, 0.9], [6.6, 2.2, 0x46603f, -1]]) { const g = new THREE.IcosahedronGeometry(r, 0); g.scale(1, 0.7, 1); part(p, g, c, ox, y, -ox * 0.4); }
  for (const [x, z, h] of [[1.2, 0.4, 2.2], [-1.4, -0.3, 1.6], [0.3, 1.5, 1.9], [-0.4, -1.4, 2.4]]) part(p, B(0.25, h, 0.08), 0xa7b59a, x, 6.2 - h / 2, z);
  return mergeGeometries(p);
}
function pineGeo() {
  // pino marítimo de la costa: tronco recto y rojizo, copa oscura en pisos (más ancha abajo)
  const p = [];
  part(p, new THREE.CylinderGeometry(0.22, 0.38, 9, 6), 0x6e4a32, 0, 4.5, 0);
  for (const [y, r, h, c] of [[5.2, 2.6, 2.6, 0x2c4a2a], [7.0, 2.1, 2.4, 0x33552f], [8.7, 1.5, 2.2, 0x3a5e34], [10.1, 0.9, 1.8, 0x416737]]) part(p, new THREE.ConeGeometry(r, h, 7), c, 0, y, 0);
  return mergeGeometries(p);
}
function duneGrassGeo() {
  // espartillo y pasto de médano: matas altas, finas y claras
  const p = [];
  for (let k = 0; k < 9; k++) { const g = B(0.05, 0.9 + (k % 3) * 0.25, 0.05); g.translate(0, 0.45, 0); g.rotateZ(0.25 + (k % 2) * 0.2); g.rotateY((k / 9) * Math.PI * 2); part(p, g, k % 2 ? 0xb8b06e : 0xa4a35e, 0, 0, 0); }
  return mergeGeometries(p);
}
function reedGeo() {
  // juncos de la orilla de la laguna
  const p = [];
  for (let k = 0; k < 16; k++) { const hh = 0.9 + (k % 5) * 0.18; const g = B(0.025, hh, 0.025); g.translate(0, hh / 2, 0); g.rotateZ(0.1 + (k % 3) * 0.08); g.translate(0.12 + (k % 4) * 0.12, 0, 0); g.rotateY((k / 16) * Math.PI * 2 + k); part(p, g, k % 3 ? 0x6a8040 : 0x8c9150, 0, 0, 0); }
  return mergeGeometries(p);
}
function fernGeo() {
  // helechos y plantas de selva: hojas en abanico
  const p = [];
  for (let k = 0; k < 6; k++) { const g = B(0.35, 0.05, 1.6); g.translate(0, 0, 0.7); g.rotateX(-0.5); g.rotateY((k / 6) * Math.PI * 2); part(p, g, k % 2 ? 0x3f7a30 : 0x4d8a3a, 0, 0.5, 0); }
  return mergeGeometries(p);
}

const BIOME_KINDS = {
  // densidad por m² en la franja de 3 a 60 m del camino
  pueblo: [['tree', 0.0018], ['bush', 0.003], ['rock', 0.0005]],
  selva: [['jungle', 0.0085], ['fern', 0.01], ['rock', 0.0008]],
  nubes: [['cloud', 0.008], ['fern', 0.006]],
  pastizal: [['ichu', 0.01], ['rock', 0.0015], ['bush', 0.0008]],
  puna: [['rock', 0.004], ['ichu', 0.003], ['cactus', 0.0004]],
  canon: [['rock', 0.004], ['cactus', 0.0015], ['bush', 0.0008]],
  adobe: [['bush', 0.002], ['cactus', 0.0008], ['tree', 0.0008]],
  // costa
  playa: [['grass', 0.0015]],
  medanos: [['grass', 0.012], ['bush', 0.0015]],
  pinar: [['pine', 0.011], ['grass', 0.002], ['bush', 0.0015]],
  laguna: [['reed', 0.012], ['grass', 0.004], ['bush', 0.002]],
};

function buildBiomeScatter(track, terrain, colliders, list, decor, biomes) {
  const n = track.n, rnd = mulberry32(91);
  const biomeAtF = (f) => { for (const [a, b, z] of biomes) if (f >= a && f <= b) return z; return biomes[biomes.length - 1][2]; };
  const sc = () => 0.7 + rnd() * 0.6;
  const KINDS = {
    tree: { geo: treeGeo(), scale: () => 0.8 + rnd() * 0.6, collide: (s) => [0.45 * s, 6 * s] },
    bush: { geo: bushGeo(), scale: () => 0.5 + rnd() * 0.9, plant: 0.7 },
    rock: { geo: rockGeo(), scale: () => 0.4 + rnd() ** 3 * 3.5, collide: (s) => (s > 1 ? [s * 0.85, s * 0.7] : null), tumble: true },
    jungle: { geo: jungleTreeGeo(), scale: () => 0.8 + rnd() * 0.6, collide: (s) => [0.7 * s, 14 * s] },
    cloud: { geo: cloudTreeGeo(), scale: sc, collide: (s) => [0.45 * s, 8 * s] },
    fern: { geo: fernGeo(), scale: () => 0.8 + rnd() * 1.0, plant: 0.6 },
    ichu: { geo: ichuGeo(), scale: () => 0.6 + rnd() * 0.8, plant: 0.4 },
    cactus: { geo: cactusGeo(), scale: () => 0.7 + rnd() * 0.9, collide: (s) => [0.45 * s, 5 * s] },
    pine: { geo: pineGeo(), scale: () => 0.75 + rnd() * 0.6, collide: (s) => [0.4 * s, 10 * s] },
    grass: { geo: duneGrassGeo(), scale: () => 0.7 + rnd() * 0.7, plant: 0.35 },
    reed: { geo: reedGeo(), scale: () => 0.8 + rnd() * 0.5, plant: 0.4 },
  };
  const MIN = 3, MAX = 60, band = MAX - MIN;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const dummy = new THREE.Object3D(), nrm = new THREE.Vector3(), rockTint = C(0x8f7766);
  const byKind = {};
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    // en los bordes entre zonas se mezclan (±100 m)
    const fz = clamp(f + ((rnd() - 0.5) * 200) / track.length, 0, 1);
    const kinds = BIOME_KINDS[biomeAtF(fz)] || [];
    for (const side of [1, -1]) for (const [kind, dens] of kinds) {
      let p = dens * track.step * band;
      while (p > 0) {
        if (rnd() > p) break;
        p -= 1;
        const [rx, rz] = rightNormal(track, i);
        const off = track.half[i] + MIN + rnd() * band;
        const x = track.x[i] + rx * side * off + track.tx[i] * (rnd() - 0.5) * track.step;
        const z = track.z[i] + rz * side * off + track.tz[i] * (rnd() - 0.5) * track.step;
        const q = track.nearest(x, z, 14);
        if (q && q.dist < track.half[q.i] + MIN) continue;
        const wi = terrain.waterInfo(x, z);
        if (wi && wi.d < wi.hw + 2) continue; // no en el agua
        if (terrain.classAt(x, z) === 5) continue; // ni en el mar ni en la laguna
        terrain.normalAt(x, z, nrm, 1.5);
        if (!KINDS[kind].tumble && nrm.y < 0.6) continue;
        const k = Math.floor(x / BLOCK) * 4000 + Math.floor(z / BLOCK);
        const bk = (byKind[kind] ||= new Map());
        let arr = bk.get(k);
        if (!arr) bk.set(k, (arr = { items: [], cx: (Math.floor(x / BLOCK) + 0.5) * BLOCK, cz: (Math.floor(z / BLOCK) + 0.5) * BLOCK }));
        arr.items.push([x, z, KINDS[kind].scale(), rnd() * Math.PI * 2, rnd(), terrain.heightAt(x, z)]);
      }
    }
  }
  for (const [kind, bk] of Object.entries(byKind)) {
    const kd = KINDS[kind];
    for (const { items, cx, cz } of bk.values()) {
      const solid = solidFirst(items, (sc) => kd.plant || kd.stone || (kd.collide && kd.collide(sc)));
      const mesh = new THREE.InstancedMesh(kd.geo, mat, items.length);
      items.forEach(([x, z, s2, rot, r2, h], idx) => {
        dummy.position.set(x, h - (kd.tumble ? s2 * 0.3 : 0.15), z);
        if (kd.tumble) dummy.rotation.set(rot, r2 * 3, rot * 0.7); else dummy.rotation.set(0, rot, 0);
        dummy.scale.set(s2, kd.tumble ? s2 * (0.5 + r2 * 0.4) : s2 * (0.85 + r2 * 0.3), s2);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        if (kd.tumble) mesh.setColorAt(idx, rockTint);
        const col = kd.collide && kd.collide(s2);
        if (col) colliders.add(x, z, col[0], col[1], { mesh, idx });
        if (kd.plant) colliders.add(x, z, kd.plant * s2, 1.2, { mesh, idx, breakable: { kind: 'plant', harm: HARM[kind] ?? 1, mesh, idx, matrix: dummy.matrix.clone() } });
      });
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      list.push({ obj: mesh, cx, cz, range: 'decor' });
      decor.push({ mesh, total: items.length, solid });
    }
  }
}

// cuánto lastima cada planta al pisarla (1 = arbusto común)
const HARM = { ichu: 0.25, fern: 0.25, bush: 0.7, scrub: 1.5, grass: 0.2, reed: 0.2 };

function scrubGeo() {
  // monte bajo espinoso (churqui, jarilla): mata baja y rala, ramas que pinchan las cubiertas
  const p = [];
  const a = new THREE.IcosahedronGeometry(0.9, 0); a.scale(1.2, 0.55, 1.2); part(p, a, 0x5f6a3c, 0, 0.35, 0);
  const b = new THREE.IcosahedronGeometry(0.6, 0); b.scale(1, 0.7, 1); part(p, b, 0x6e7646, 0.5, 0.45, -0.3);
  for (let k = 0; k < 5; k++) {
    const g = B(0.05, 0.9, 0.05); g.rotateZ(0.7); g.rotateY((k / 5) * Math.PI * 2 + 0.3); part(p, g, 0x6b5a44, 0, 0.45, 0);
  }
  return mergeGeometries(p);
}

/**
 * Fuera de ruta en todo el mapa: monte bajo y piedras sueltas también al lado del camino (pisarlos
 * castiga las ruedas), y lejos del camino la misma vegetación que en sus costados, más rala cuanto
 * más lejos. [pasto, monte, roca, tierra, ripio, agua, barro, arena, hielo]
 */
function buildOffroadScatter(track, terrain, colliders, list, decor, biomes, patches) {
  const rnd = mulberry32(123);
  const tri = (h, a, peak, b) => (h <= a || h >= b ? 0 : h < peak ? (h - a) / (peak - a) : (b - h) / (b - peak));
  const BIO = {
    tree: { geo: treeGeo(), collide: (s) => [0.45 * s, 6 * s], scale: () => 0.8 + rnd() * 0.6 },
    jungle: { geo: jungleTreeGeo(), collide: (s) => [0.7 * s, 14 * s], scale: () => 0.8 + rnd() * 0.6 },
    cloud: { geo: cloudTreeGeo(), collide: (s) => [0.45 * s, 8 * s], scale: () => 0.7 + rnd() * 0.6 },
    fern: { geo: fernGeo(), plant: 0.6, scale: () => 0.8 + rnd() },
    ichu: { geo: ichuGeo(), plant: 0.4, scale: () => 0.6 + rnd() * 0.8 },
    cactus: { geo: cactusGeo(), collide: (s) => [0.45 * s, 5 * s], scale: () => 0.7 + rnd() * 0.9 },
    bush: { geo: bushGeo(), plant: 0.7, scale: () => 0.5 + rnd() * 0.9 },
    pine: { geo: pineGeo(), collide: (s) => [0.4 * s, 10 * s], scale: () => 0.75 + rnd() * 0.6 },
    grass: { geo: duneGrassGeo(), plant: 0.35, scale: () => 0.7 + rnd() * 0.7 },
    reed: { geo: reedGeo(), plant: 0.4, scale: () => 0.8 + rnd() * 0.5 },
  };
  const ROCK = rockGeo();
  const kinds = [
    // desde el borde del camino
    { id: 'scrub', geo: scrubGeo(), dens: 0.013, near: true, nearOnly: 260, w: [0.35, 1, 0.2, 0.4, 0.15, 0, 0.1, 0.25, 0, 0, 0.3], plant: 0.55, scale: () => 0.6 + rnd() * 0.7 },
    { id: 'stone', geo: ROCK, dens: 0.008, near: true, nearOnly: 260, w: [0.3, 0.3, 1, 0.6, 0.5, 0, 0.05, 0.1, 0.1, 0, 0.05], stone: true, tumble: true, scale: () => 0.22 + rnd() ** 2 * 0.45 },
    // desde los 25 m: piedras grandes (sólidas)
    { id: 'boulder', geo: ROCK, dens: 0.0005, from: 25, w: [0.05, 0.05, 1, 0.3, 0.1, 0, 0, 0, 0], tumble: true, scale: () => 1.1 + rnd() ** 2 * 2.6, collide: (s) => [s * 0.85, s * 0.7] },
  ];
  if (!biomes) {
    // la Cuesta: pajonal arriba, cardones en el medio, árboles abajo (como al costado del camino)
    kinds.push(
      { id: 'cactus', ...BIO.cactus, dens: 0.001, from: 55, w: [0.6, 0.1, 0.8, 0.7, 0, 0, 0, 0.3, 0], alt: (h) => tri(h, -1000, -500, -120) },
      { id: 'ichu', ...BIO.ichu, dens: 0.009, from: 55, w: [1, 0.2, 0.3, 0.3, 0.1, 0, 0, 0.2, 0.3], alt: (h) => smoothstep(-750, -450, h) },
      { id: 'tree', ...BIO.tree, dens: 0.004, from: 55, w: [0.05, 1, 0, 0, 0.05, 0, 0.2, 0, 0], alt: (h) => smoothstep(-300, -550, h) },
      { id: 'bush', ...BIO.bush, dens: 0.0045, from: 55, w: [0.25, 1, 0.15, 0.2, 0.1, 0, 0.2, 0.1, 0] },
    );
  }
  const biomeAtF = (f) => { for (const [a, b, z] of biomes) if (f >= a && f <= b) return z; return biomes[biomes.length - 1][2]; };
  const byKind = new Map();
  const nrm = new THREE.Vector3();
  const add = (kd, x, z, h, sc) => {
    const k = Math.floor(x / BLOCK) * 4000 + Math.floor(z / BLOCK);
    let bk = byKind.get(kd);
    if (!bk) byKind.set(kd, (bk = new Map()));
    let arr = bk.get(k);
    if (!arr) bk.set(k, (arr = { items: [], cx: (Math.floor(x / BLOCK) + 0.5) * BLOCK, cz: (Math.floor(z / BLOCK) + 0.5) * BLOCK }));
    arr.items.push([x, z, sc, rnd() * Math.PI * 2, rnd(), h]);
  };
  const L = terrain.limits;
  for (const ch of terrain.chunks.values()) {
    const mx = ch.x0 + CH / 2, mz = ch.z0 + CH / 2;
    const far = ch.far; // distancia aproximada del chunk al camino
    const dfac = far < 250 ? 1 : far < 700 ? 0.75 : 0.45;
    let list2 = kinds;
    if (biomes) {
      // lejos del camino, la vegetación de la zona del camino más cercano
      const extra = (BIOME_KINDS[biomeAtF(track.nearestAny(mx, mz).t / (track.n - 1))] || []).filter(([id]) => BIO[id]);
      list2 = kinds.concat(extra.map(([id, d]) => ({ id, ...BIO[id], dens: d * 0.6, from: 60, w: [1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1] })));
    }
    for (const kd of list2) {
      // lo espeso (monte espinoso, piedras) sólo cerca del camino: lejos se usa la densidad de antes
      let cnt = (kd.nearOnly && far > kd.nearOnly ? kd.dens * 0.45 : kd.dens) * CH * CH * dfac * Math.max(...kd.w);
      while (cnt > 0) {
        if (rnd() > cnt) break;
        cnt -= 1;
        const x = ch.x0 + rnd() * CH, z = ch.z0 + rnd() * CH;
        if (x < L.minX || x > L.maxX || z < L.minZ || z > L.maxZ) continue;
        const c = terrain.classAt(x, z);
        const h = terrain.heightAt(x, z);
        if (rnd() > (kd.w[c] ?? 0) / Math.max(...kd.w) * (kd.alt ? kd.alt(h) : 1)) continue;
        const q = far < 140 ? track.nearest(x, z, 70) : null;
        const d = q ? q.dist - track.half[q.i] : 99;
        if (d < (kd.from ?? 2.5)) continue; // ni en el camino ni (para lo grande) pegado a él
        if (patches.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < (Math.max(p.a, p.b) + 3) ** 2)) continue;
        const wi = terrain.waterInfo(x, z);
        if (wi && wi.d < wi.hw + 2) continue;
        terrain.normalAt(x, z, nrm, 1.5);
        if (!kd.tumble && nrm.y < 0.6) continue;
        add(kd, x, z, h, kd.scale());
      }
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color(), rockA = C(0x8f7766), rockB = C(0x9b948a);
  for (const [kd, bk] of byKind) {
    for (const { items, cx, cz } of bk.values()) {
      const solid = solidFirst(items, (sc) => kd.plant || kd.stone || (kd.collide && kd.collide(sc)));
      const mesh = new THREE.InstancedMesh(kd.geo, mat, items.length);
      items.forEach(([x, z, sc, rot, r2, h], idx) => {
        dummy.position.set(x, h - (kd.tumble ? sc * (kd.stone ? 0.35 : 0.3) : 0.15), z);
        if (kd.tumble) dummy.rotation.set(rot, r2 * 3, rot * 0.7); else dummy.rotation.set(0, rot, 0);
        dummy.scale.set(sc, kd.tumble ? sc * (0.5 + r2 * 0.4) : sc * (0.85 + r2 * 0.3), sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        if (kd.tumble) mesh.setColorAt(idx, tint.copy(rockA).lerp(rockB, r2).multiplyScalar(0.85 + rot * 0.04));
        const col = kd.collide && kd.collide(sc);
        if (col) colliders.add(x, z, col[0], col[1], { mesh, idx });
        if (kd.plant) colliders.add(x, z, kd.plant * sc, 1.2, { mesh, idx, breakable: { kind: 'plant', harm: HARM[kd.id] ?? 1, mesh, idx, matrix: dummy.matrix.clone() } });
        if (kd.stone) colliders.add(x, z, 0.15 + sc * 0.6, 0.9, { mesh, idx, breakable: { kind: 'stone', size: clamp(sc / 0.45, 0.5, 1.5) } });
      });
      mesh.castShadow = !kd.stone;
      mesh.computeBoundingSphere();
      list.push({ obj: mesh, cx, cz, range: 'decor' });
      decor.push({ mesh, total: items.length, solid });
    }
  }
}

/** Huellas del camino de tierra: dos surcos que serpentean un poco, más marcados en el barro. */
function buildRuts(track, terrain, patches, noise, list) {
  const n = track.n, blocks = new Blocks();
  const base = { dirt: C(0x7a5d40), mud: C(0x3f2e20), wet: C(0x54412f), sand: C(0x9c8562), soft: C(0xb59c70) };
  const tmp = new THREE.Color();
  const water = patches.filter((p) => p.type === 'water');
  const wet = (x, z) => water.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < (p.a + 2) ** 2);
  for (const side of [-1, 1]) {
    let prev = null;
    for (let i = 0; i < n; i++) {
      const s = i * track.step;
      const fade = noise(s * 0.013, side * 3.1); // tramos donde la huella casi no se ve
      const off = side * (1.05 + 0.18 * noise(s * 0.02, side * 7)) + 0.9 * noise(s * 0.006 + 20, 1); // serpentea y se corre de a poco
      const rx = -track.tz[i], rz = track.tx[i];
      const x = track.x[i] + rx * off, z = track.z[i] + rz * off;
      const w = (track.surf[i] === SURF_MUD ? 0.38 : 0.3) * (0.85 + 0.3 * noise(s * 0.05, side));
      const skip = fade < -0.35 || track.surf[i] === SURF_ASPHALT || wet(x, z);
      if (skip) { prev = null; continue; }
      const y = terrain.heightAt(x, z) + 0.03;
      const kind = track.surf[i] === SURF_MUD ? 'mud' : track.surf[i] === SURF_WET ? 'wet' : track.surf[i] === SURF_SAND ? 'sand' : track.surf[i] === SURF_SOFT ? 'soft' : 'dirt';
      tmp.copy(base[kind]).lerp(C(0x9e7c58), clamp(0.35 - fade * 0.5, 0, 0.6) * (kind === 'dirt' ? 1 : 0.4));
      const cur = { x, z, y, rx, rz, w, c: tmp.clone() };
      if (prev) {
        const a = blocks.acc(x, z), b0 = a.pos.length / 3;
        for (const p of [prev, cur]) {
          a.pos.push(p.x - p.rx * p.w, p.y, p.z - p.rz * p.w, p.x + p.rx * p.w, p.y, p.z + p.rz * p.w);
          a.col.push(p.c.r, p.c.g, p.c.b, p.c.r, p.c.g, p.c.b);
        }
        a.idx.push(b0, b0 + 1, b0 + 3, b0, b0 + 3, b0 + 2);
      }
      prev = cur;
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 });
  blocks.build(mat, list, 'near');
}

/** Laguna: superficie de agua plana sobre la cubeta tallada en el relieve. */
function buildLake(lake, group) {
  const shape = new THREE.Shape(lake.poly.map(([x, y]) => new THREE.Vector2(x, -y)));
  const geo = new THREE.ShapeGeometry(shape, 2);
  geo.rotateX(-Math.PI / 2);
  const tex = flowTexture(); tex.repeat.set(0.02, 0.02);
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: lake.color ?? 0x4d7f9c, map: tex }));
  m.position.y = lake.lvl;
  m.receiveShadow = true;
  group.add(m);
}

/** Puente de troncos sobre el arroyo: tablero, barandas y pilotes hasta el fondo. */
function buildBridge(track, terrain, br, group) {
  const n = track.n, ic = Math.round(br.f * (n - 1)), k = Math.round(br.len / 2 / track.step);
  const p = [];
  for (let i = Math.max(1, ic - k); i < Math.min(n - 1, ic + k); i++) {
    const rx = -track.tz[i], rz = track.tx[i], half = track.half[i] + 0.3;
    const x = track.x[i], z = track.z[i], y = terrain.heightAt(x, z) + 0.06;
    const yaw = Math.atan2(track.tx[i], track.tz[i]);
    // tablones cruzados
    const plank = B(half * 2, 0.1, track.step * 0.9);
    plank.rotateY(yaw); plank.translate(x, y, z);
    p.push(plank.toNonIndexed ? plank : plank);
    plank.setAttribute('color', new THREE.Float32BufferAttribute(new Array(plank.attributes.position.count * 3).fill(0).map((_, q) => [0.42, 0.3, 0.2][q % 3] * (0.85 + 0.3 * ((i * 7) % 5) / 5)), 3));
    for (const sd of [-1, 1]) {
      const bx = x + rx * sd * half, bz = z + rz * sd * half;
      const rail = B(0.18, 0.18, track.step * 1.02); rail.rotateY(yaw); rail.translate(bx, y + 1.0, bz);
      rail.setAttribute('color', new THREE.Float32BufferAttribute(new Array(rail.attributes.position.count * 3).fill(0).map((_, q) => [0.36, 0.26, 0.17][q % 3]), 3));
      p.push(rail);
      if ((i - ic) % 3 === 0) {
        const post = B(0.22, 1.1 + 6, 0.22); post.translate(bx, y + 1.05 - (1.1 + 6) / 2 + 0.55, bz);
        post.setAttribute('color', new THREE.Float32BufferAttribute(new Array(post.attributes.position.count * 3).fill(0).map((_, q) => [0.33, 0.24, 0.16][q % 3]), 3));
        p.push(post);
      }
    }
  }
  const geo = mergeGeometries(p.map((g) => (g.index ? g.toNonIndexed() : g)));
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  m.castShadow = true; m.receiveShadow = true;
  group.add(m);
}

/** Cascada: pared de roca, cortina de agua que cae (con corriente) y salpicaduras al pie. */
function buildCascada(c, terrain, group, colliders) {
  const g = new THREE.Group();
  const baseY = terrain.heightAt(c.x, c.y) - 1;
  const top = Math.max(baseY + 16, c.h);
  g.position.set(c.x, baseY, c.y);
  g.rotation.y = c.facing;
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x6d6457, flatShading: true });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(18, top - baseY + 4, 6, 6, 6, 2), rockMat);
  const pos = wall.geometry.attributes.position; const r = mulberry32(4);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + (r() - 0.5) * 1.2, pos.getY(i) + (r() - 0.5) * 0.8, pos.getZ(i) + (r() - 0.5) * 1.6);
  wall.geometry.computeVertexNormals();
  wall.position.set(0, (top - baseY + 4) / 2 - 2, -3.5);
  wall.castShadow = true;
  g.add(wall);
  const tex = flowTexture(); tex.repeat.set(1, 3);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(4.5, top - baseY + 1), new THREE.MeshLambertMaterial({ color: 0xe8f4fa, map: tex, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  water.position.set(0, (top - baseY + 1) / 2, -0.3);
  g.add(water);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(5.5, 18), new THREE.MeshLambertMaterial({ color: 0x4f7d99, map: tex }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.8, 2.5);
  g.add(pool);
  group.add(g);
  colliders.add(c.x - Math.sin(c.facing) * 3.5, c.y - Math.cos(c.facing) * 3.5, 8, 30);
  return { tex, emitter: { x: c.x + Math.sin(c.facing) * 1.5, y: baseY + 1.2, z: c.y + Math.cos(c.facing) * 1.5 } };
}

/** Apachetas: montículos de piedras con banderitas, al costado del camino en el abra. */
function buildApachetas(list, terrain, group, colliders) {
  const parts = []; const r = mulberry32(8);
  for (const [x, z] of list) {
    const p = [];
    let y = 0;
    for (let k = 0; k < 9; k++) { const s2 = 0.9 - k * 0.08; const g = new THREE.DodecahedronGeometry(s2, 0); part(p, g, [0x8e8478, 0x9d9488, 0x7b7266][k % 3], (r() - 0.5) * 0.6, y + s2 * 0.6, (r() - 0.5) * 0.6); y += s2 * 0.55; }
    part(p, B(0.05, 1.6, 0.05), 0x5a4632, 0, y + 0.6, 0);
    for (const [c, o] of [[0xd8332a, 0], [0x2c7be8, 0.25], [0xe8c12c, 0.5]]) part(p, B(0.03, 0.22, 0.35), c, 0, y + 1.25 - o, 0.18);
    const g = mergeGeometries(p);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(r() * 6).setPosition(x, terrain.heightAt(x, z) - 0.2, z));
    parts.push(g);
    colliders.add(x, z, 1.1, 3);
  }
  if (!parts.length) return;
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.castShadow = true;
  group.add(mesh);
}

/** Textura de reflejos del agua (casi blanca: el color lo pone la malla). Se desplaza = corriente. */
function flowTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(214,222,228)';
  g.fillRect(0, 0, 64, 256);
  const r = mulberry32(3);
  for (let k = 0; k < 70; k++) {
    const x = r() * 64, y = r() * 256, w = 2 + r() * 6, h = 10 + r() * 40;
    g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.45})`;
    g.beginPath();
    g.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Ríos y arroyos con su perfil (el agua siempre baja, plana de orilla a orilla) y una corriente
 * muy suave; caminos secundarios apoyados sobre el terreno.
 */
function buildRibbons(terrain, track, features, list) {
  // caminos secundarios
  const blocks = new Blocks();
  const road = C(0xa9906c);
  const drape = (pts, w, color, yOff, stepLen) => {
    const P = [];
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / stepLen));
      for (let s2 = 0; s2 < m; s2++) P.push([ax + ((bx - ax) * s2) / m, az + ((bz - az) * s2) / m]);
    }
    P.push(pts[pts.length - 1]);
    for (let k = 0; k < P.length - 1; k++) {
      const [ax, az] = P[k], [bx, bz] = P[k + 1];
      const L = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      const a = blocks.acc(ax, az);
      const base = a.pos.length / 3;
      for (const [x, z] of [[ax, az], [bx, bz]]) for (const sd of [-1, 1]) {
        const px = x + nx * w * sd, pz = z + nz * w * sd;
        a.pos.push(px, terrain.heightAt(px, pz) + yOff, pz);
        a.col.push(color.r, color.g, color.b);
      }
      a.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  };
  for (const r of features.roads || []) drape(r.pts, Math.max(1.5, r.w / 2), road, 0.12, 6);
  blocks.build(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), list, 'terrain');

  // agua: a la altura del perfil del río (nunca sube), sin dibujarla donde cruza el camino
  const wb = new Blocks();
  const riverC = C(0x4f7d99), streamC = C(0x6a94ad);
  for (const rv of terrain.rivers.all) {
    const P = rv.P, color = rv.hw > 2 ? riverC : streamC, w = rv.hw;
    for (let k = 0; k < P.length - 1; k++) {
      const a0 = P[k], b0 = P[k + 1];
      const qa = track.nearest(a0.x, a0.z, 12), qb = track.nearest(b0.x, b0.z, 12);
      if ((qa && qa.dist < qa.half + 1.5) || (qb && qb.dist < qb.half + 1.5)) continue; // ahí está el vado
      const Lm = terrain.limits;
      if (a0.x < Lm.minX || a0.x > Lm.maxX || a0.z < Lm.minZ || a0.z > Lm.maxZ) continue; // fuera del mapa
      const L = Math.hypot(b0.x - a0.x, b0.z - a0.z) || 1;
      const nx = -(b0.z - a0.z) / L, nz = (b0.x - a0.x) / L;
      const a = wb.acc(a0.x, a0.z);
      const base = a.pos.length / 3;
      for (const p of [a0, b0]) for (const sd of [-1, 1]) {
        a.pos.push(p.x + nx * w * sd, p.s, p.z + nz * w * sd);
        a.col.push(color.r, color.g, color.b);
        a.uv.push(sd < 0 ? 0 : 1, p.u / 10);
      }
      a.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  const flow = flowTexture();
  wb.build(new THREE.MeshLambertMaterial({ vertexColors: true, map: flow, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), list, 'terrain');
  return flow;
}

function houseGeo(rnd, church, adobe = false) {
  const p = [];
  const w = 5 + rnd() * 3, d = 4 + rnd() * 3, h = adobe ? 2.5 : 2.8;
  const wall = church ? 0xf2ede2 : adobe ? [0xb98c63, 0xa97d57, 0xc49a70][Math.floor(rnd() * 3)] : [0xd9c2a0, 0xe6d6bd, 0xcfae86][Math.floor(rnd() * 3)];
  if (adobe && !church) {
    // casa de adobe: techo plano de barro con vigas que asoman
    part(p, B(w, h, d), wall, 0, h / 2, 0);
    part(p, B(w + 0.3, 0.3, d + 0.3), 0x7d5a3c, 0, h + 0.15, 0);
    for (let k = -2; k <= 2; k++) part(p, B(0.12, 0.12, d + 0.9), 0x5a4030, (k * w) / 5, h - 0.1, 0);
    part(p, B(0.9, 1.8, 0.1), 0x4a3424, 0, 0.9, d / 2 + 0.02);
    return { geo: mergeGeometries(p), r: Math.max(w, d) * 0.55 };
  }
  part(p, B(w, h, d), wall, 0, h / 2, 0);
  // Techo a dos aguas: prisma triangular con el eje a lo largo de x y la cumbrera arriba.
  const roof = new THREE.CylinderGeometry(1, 1, 1, 3);
  roof.rotateZ(-Math.PI / 2);
  roof.rotateX(-Math.PI / 2);
  roof.scale(w + 0.6, 1.4, (d / 1.732) * 1.12);
  part(p, roof, 0x7a4b32, 0, h + 0.7, 0);
  part(p, B(0.9, 1.8, 0.1), 0x5a3a24, 0, 0.9, d / 2 + 0.02); // puerta
  if (church) {
    part(p, B(2, 6.5, 2), wall, 0, 3.25, d / 2 + 0.8);
    const top = new THREE.ConeGeometry(1.5, 2, 4);
    top.rotateY(Math.PI / 4);
    part(p, top, 0x7a4b32, 0, 7.5, d / 2 + 0.8);
    part(p, B(0.12, 1, 0.12), 0x333333, 0, 9, d / 2 + 0.8);
    part(p, B(0.6, 0.12, 0.12), 0x333333, 0, 9.1, d / 2 + 0.8);
  }
  return { geo: mergeGeometries(p), r: Math.max(w, d) * 0.55 };
}

function sedanGeo(color) {
  const p = [];
  part(p, B(1.75, 0.6, 4.2), color, 0, 0.65, 0);
  part(p, B(1.6, 0.55, 2.1), color, 0, 1.2, -0.2);
  part(p, B(1.62, 0.42, 1.9), 0x24313a, 0, 1.22, -0.2);
  for (const [x, z] of [[-0.82, 1.3], [0.82, 1.3], [-0.82, -1.3], [0.82, -1.3]]) {
    const w = new THREE.CylinderGeometry(0.33, 0.33, 0.25, 10);
    w.rotateZ(Math.PI / 2);
    part(p, w, 0x1b1b1b, x, 0.33, z);
  }
  part(p, B(1.5, 0.12, 0.05), 0xfff2c0, 0, 0.75, 2.11);
  return mergeGeometries(p);
}

function buildSettlements(track, terrain, data, patchesRaw, colliders, group) {
  const rnd = mulberry32(31);
  const parts = [];
  const place = (x, z, church) => {
    const q = track.nearest(x, z, 30);
    if (q && q.dist < track.half[q.i] + 6) return;
    const qa = track.nearestAny(x, z);
    const adobe = !!data.biomes && data.biomes.some(([a2, b2, zn]) => zn === 'adobe' && qa.i / (track.n - 1) >= a2 && qa.i / (track.n - 1) <= b2);
    const { geo, r } = houseGeo(rnd, church, adobe);
    const y = Math.min(terrain.heightAt(x - 3, z - 3), terrain.heightAt(x + 3, z + 3), terrain.heightAt(x, z)) - 0.3;
    geo.applyMatrix4(new THREE.Matrix4().makeRotationY(rnd() * Math.PI * 2).setPosition(x, y, z));
    parts.push(geo);
    colliders.add(x, z, r, 7);
  };
  for (const b of data.features.buildings || []) place(b.poly[0][0], b.poly[0][1], b.church);
  for (const p of data.features.pois || []) place(p.x, p.y, p.kind === 'place_of_worship');
  // Autos estacionados en los miradores.
  const palette = [0xc8553d, 0x2f7f78, 0xe2a72e, 0xf1e4c8, 0x6b4528, 0x7a4d8c, 0x3a5f8a];
  const n = track.n;
  for (const [f, s, a, col] of data.parked || []) {
    const i = Math.round(f * (n - 1));
    const [rx, rz] = rightNormal(track, i);
    const off = shiftS(s);
    const x = track.x[i] + rx * off, z = track.z[i] + rz * off;
    const ang = Math.atan2(track.tz[i], track.tx[i]) + a; // ángulo en el plano (x, z)
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const g = sedanGeo(palette[col % palette.length]);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(x, terrain.heightAt(x, z), z));
    parts.push(g);
    for (const k of [-1.05, 1.05]) colliders.add(x + dx * k, z + dz * k, 0.95, 1.6);
  }
  if (!parts.length) return;
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

/** El 2D define posiciones laterales para un camino más angosto: se corren hacia afuera. */
const HW0 = 2.5, WIDEN = 2;
function shiftS(s) {
  return Math.abs(s) >= HW0 - 0.5 ? s + Math.sign(s) * WIDEN : s * ((HW0 + WIDEN) / HW0);
}

function buildGate(track, i, text, colliders, group, terrain) {
  const g = new THREE.Group();
  g.position.set(track.x[i], track.h[i], track.z[i]);
  g.rotation.y = Math.atan2(track.tx[i], track.tz[i]);
  const span = track.half[i] * 2 + 3;
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x333338 });
  for (const s of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.5, 9, 0.5), poleMat);
    pole.position.set((s * span) / 2, 2.5, 0);
    pole.castShadow = true;
    g.add(pole);
    const [rx, rz] = rightNormal(track, i);
    // el eje x local del arco apunta a la izquierda del sentido de marcha (x = cross(up, fwd))
    colliders?.add(track.x[i] - rx * s * (span / 2), track.z[i] - rz * s * (span / 2), 0.4, 9);
  }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(span, 2.2, 0.3), new THREE.MeshLambertMaterial({ map: finishTexture(text) }));
  banner.position.y = 6;
  banner.castShadow = true;
  g.add(banner);
  group.add(g);
}

function buildFords(track, patches, group, flow) {
  const pos = [], uv = [], idx = [];
  for (const p of patches) {
    if (p.type !== 'water') continue;
    const n0 = Math.round(p.a / track.step) + 1;
    for (let k = -n0; k <= n0; k++) {
      const i = track.wrap(p.i + k);
      const [rx, rz] = rightNormal(track, i);
      const w = track.half[i] + 0.6;
      const base = pos.length / 3;
      for (const sd of [-1, 1]) {
        pos.push(track.x[i] + rx * w * sd, track.h[i] + 0.04, track.z[i] + rz * w * sd);
        uv.push(sd < 0 ? 0 : 1, (k * track.step) / 6);
      }
      if (k > -n0) idx.push(base - 2, base, base - 1, base - 1, base, base + 1);
    }
  }
  if (!pos.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x5f8fa6, map: flow, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  mesh.receiveShadow = true;
  group.add(mesh);
}

/** Piedritas sueltas en las orillas de ríos y arroyos (instanciadas por bloque). */
function buildPebbles(terrain, track, list, decor) {
  const rnd = mulberry32(21);
  const geo = (() => { const p = []; part(p, new THREE.DodecahedronGeometry(1, 0), 0xffffff); return mergeGeometries(p); })();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const tints = [C(0x9d978b), C(0xb3ab9c), C(0x857e73), C(0xc2b8a6)];
  const L = terrain.limits, byBlock = new Map();
  for (const rv of terrain.rivers.all) {
    const P = rv.P;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1];
      if (a.x < L.minX || a.x > L.maxX || a.z < L.minZ || a.z > L.maxZ) continue;
      const q = track.nearest(a.x, a.z, 14);
      if (q && q.dist < q.half + 3) continue;
      const Lg = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / Lg, nz = (b.x - a.x) / Lg;
      for (let k = 0; k < 4; k++) {
        const t = rnd(), sd = rnd() < 0.5 ? -1 : 1, off = rv.hw + 0.2 + rnd() * 2.4;
        const x = a.x + (b.x - a.x) * t + nx * off * sd, z = a.z + (b.z - a.z) * t + nz * off * sd;
        const key = Math.floor(x / BLOCK) * 4000 + Math.floor(z / BLOCK);
        let arr = byBlock.get(key);
        if (!arr) byBlock.set(key, (arr = { items: [], cx: (Math.floor(x / BLOCK) + 0.5) * BLOCK, cz: (Math.floor(z / BLOCK) + 0.5) * BLOCK }));
        arr.items.push([x, z, 0.12 + rnd() ** 2 * 0.35, rnd(), rnd()]);
      }
    }
  }
  const dummy = new THREE.Object3D();
  for (const { items, cx, cz } of byBlock.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(([x, z, sc, r1, r2], k) => {
      dummy.position.set(x, terrain.heightAt(x, z), z);
      dummy.rotation.set(r1 * 3, r2 * 6, r1 * 2);
      dummy.scale.set(sc * (1 + r2 * 0.4), sc * 0.6, sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
      mesh.setColorAt(k, tints[Math.floor(r1 * tints.length)]);
    });
    mesh.computeBoundingSphere();
    list.push({ obj: mesh, cx, cz, range: 'decor' });
    decor.push({ mesh, total: items.length });
  }
}

function buildRepairSigns(zones, terrain, group) {
  const parts = [];
  for (const zn of zones) {
    const p = [];
    part(p, B(0.12, 2.4, 0.12), 0x555555, 0, 1.2, 0);
    part(p, B(1.1, 0.8, 0.08), 0x1f5fb8, 0, 2.5, 0);
    part(p, B(0.5, 0.12, 0.09), 0xffffff, 0, 2.5, 0); // llave (estilizada)
    part(p, B(0.12, 0.4, 0.09), 0xffffff, 0.22, 2.5, 0);
    const g = mergeGeometries(p);
    g.applyMatrix4(new THREE.Matrix4().setPosition(zn.x, terrain.heightAt(zn.x, zn.z), zn.z));
    parts.push(g);
  }
  if (!parts.length) return;
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.castShadow = true;
  group.add(mesh);
}

const _m4 = new THREE.Matrix4(), _sc = new THREE.Matrix4().makeScale(1.3, 0.12, 1.3);
/** Planta pisada: queda aplastada contra el suelo. */
function flattenPlant(c) {
  const b = c.breakable;
  if (b.kind !== 'plant') return;
  _m4.copy(b.matrix).multiply(_sc);
  b.mesh.setMatrixAt(b.idx, _m4);
  b.mesh.instanceMatrix.needsUpdate = true;
}

/**
 * La Cruz de la Cuesta (25°10'45,5"S 65°48'59,0"W). Cae en el borde del camino, junto al mirador del
 * km 16,4; la paramos al fondo del mirador para que no tape el camino, mirando hacia la ruta.
 */
const CRUZ = { x: 4893.8, z: -1348.0 };
function buildCross(track, terrain, colliders, group) {
  const q = track.nearestAny(CRUZ.x, CRUZ.z);
  const i = q.i;
  const [rx, rz] = rightNormal(track, i);
  const side = Math.sign((CRUZ.x - track.x[i]) * rx + (CRUZ.z - track.z[i]) * rz) || 1;
  const off = track.half[i] + 8;
  const x = track.x[i] + rx * side * off, z = track.z[i] + rz * side * off;
  const p = [];
  const stone = 0x8f8577, white = 0xf2f0ea;
  part(p, B(3.0, 0.7, 3.0), stone, 0, 0.35, 0); // base de piedra escalonada
  part(p, B(2.2, 0.6, 2.2), 0x9b9184, 0, 1.0, 0);
  part(p, B(1.3, 0.5, 1.3), stone, 0, 1.55, 0);
  part(p, B(0.45, 7.0, 0.45), white, 0, 1.8 + 3.5, 0); // palo
  part(p, B(3.4, 0.45, 0.45), white, 0, 1.8 + 5.1, 0); // travesaño
  const geo = mergeGeometries(p);
  const h = Math.min(terrain.heightAt(x - 1.4, z - 1.4), terrain.heightAt(x + 1.4, z + 1.4), terrain.heightAt(x, z)) - 0.2;
  // el travesaño paralelo al camino, de frente a la ruta
  geo.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(track.tx[i], track.tz[i]) + Math.PI / 2).setPosition(x, h, z));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  colliders.add(x, z, 1.6, 10);
}

// ------------------------------------------------------------------ mundo

export function buildCuesta(data) {
  const track = Track.fromPolyline(data);
  const n = track.n;
  if (data.bank) {
    // peralte según el radio: hasta 8 % en las curvas cerradas, ~4 % con R 100, casi nada en las abiertas
    const k = curvature(track), bank = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = Math.abs(k[i]); bank[i] = Math.sign(k[i]) * clamp(0.6 * Math.sqrt(a) - 0.02, 0, 0.08); }
    const sm = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) { a += bank[j]; c++; } sm[i] = a / c; }
    track.bank = sm;
  }
  if (data.ruts) {
    // cuánto se deforma el piso: más en el barro y en lo mojado
    track.rough = new Float32Array(n);
    for (let i = 0; i < n; i++) track.rough[i] = track.surf[i] === SURF_MUD ? 1.6 : track.surf[i] === SURF_WET ? 1.25 : track.surf[i] === SURF_ASPHALT ? 0.15 : track.surf[i] === SURF_SOFT ? 1.5 : track.surf[i] === SURF_SAND ? 0.5 : 1;
  }
  const noise = makeNoise2D(33);
  // Manchas: miradores (ensanches de tierra) y vados. [f, s, largo, ancho, tipo]
  const patches = (data.patches || []).map(([f, s, len, w, type]) => {
    const i = Math.round(f * (n - 1));
    const [rx, rz] = rightNormal(track, i);
    const off = shiftS(s);
    return {
      i, type,
      x: track.x[i] + rx * off, z: track.z[i] + rz * off, h: track.h[i],
      tx: track.tx[i], tz: track.tz[i], rx, rz,
      a: type === 'water' ? len / 2 : len * 0.6,
      b: type === 'water' ? track.half[i] + 1 : (w >= HW0 ? w + WIDEN : w * ((HW0 + WIDEN) / HW0)),
    };
  });

  const terrain = new MountainTerrain(track, data, patches, noise);
  const colliders = new Colliders(terrain);
  colliders.onBreak = flattenPlant;
  const group = new THREE.Group();
  const lod = []; // { obj, cx, cz, range }
  const decor = [];

  terrain.build(lod);
  const { wallSide } = buildWalls(track, terrain, data.edges || [], colliders, lod);
  buildRoadMarks(track, terrain, wallSide(1), wallSide(-1), lod);
  if (data.ruts) buildRuts(track, terrain, patches, noise, lod);
  if (data.extras?.lake) buildLake(data.extras.lake, group);
  for (const lk of data.extras?.lakes || []) buildLake(lk, group); // mar y lagunas
  if (data.extras?.bridge) buildBridge(track, terrain, data.extras.bridge, group);
  if (data.biomes) buildBiomeScatter(track, terrain, colliders, lod, decor, data.biomes);
  else buildScatter(track, terrain, colliders, lod, decor);
  buildOffroadScatter(track, terrain, colliders, lod, decor, data.biomes, patches);
  const flow = buildRibbons(terrain, track, data.features || {}, lod);
  buildSettlements(track, terrain, data, patches, colliders, group);
  buildFords(track, patches, group, flow);
  buildPebbles(terrain, track, lod, decor);
  if (data.name === 'Cuesta del Obispo') buildCross(track, terrain, colliders, group);
  const emitters = [];
  let fallTex = null;
  if (data.extras?.cascada) { const cz = buildCascada(data.extras.cascada, terrain, group, colliders); fallTex = cz.tex; emitters.push(cz.emitter); }
  if (data.extras?.apachetas) buildApachetas(data.extras.apachetas, terrain, group, colliders);
  for (const o of lod) group.add(o.obj);

  // Miradores: parando ahí se repara el auto. Cartel azul para reconocerlos.
  const repairZones = patches.filter((p) => p.type !== 'water').map((p) => ({ x: p.x, z: p.z, r: Math.max(p.a, p.b) + 1, name: 'MIRADOR' }));
  buildRepairSigns(repairZones, terrain, group);

  const startIndex = Math.round((data.startLine || 0.003) * (n - 1));
  const finishIndex = Math.round((data.finishLine || 0.996) * (n - 1));

  const ranges = { terrain: 1, near: 0.55, decor: 0.38 };
  // circuito: largada y llegada en el mismo arco (índice 0), controles cada cuarto de vuelta
  const loop = track.open ? null : { startIndex: 3, checkpoints: [Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), 0] };
  if (loop) buildGate(track, 0, 'LARGADA', colliders, group, terrain);
  return {
    id: data.id || 'cuesta',
    name: data.id ? data.name : 'Cuesta del Obispo',
    credit: data.credit,
    track, terrain, colliders, group,
    open: track.open, laps: loop ? data.laps || 3 : 1, repairZones,
    ...(loop || {}),
    animals: data.animals,
    fullStart: startIndex, fullFinish: finishIndex,
    weather: data.weather || null,
    // la Cuesta: arriba (cerca de la cumbre, ~3000 m y más) suele estar metida en las nubes
    fogAlt: data.fogAlt || (data.name === 'Cuesta del Obispo' ? { from: -290, full: -90, max: 1 } : null), // la cumbre (hasta el km ~7)
    // y otra a media ladera (km 8,5–13 de la bajada): de arriba se ve el mar de nubes, se entra y se sale por abajo
    fogMid: data.fogMid || (data.name === 'Cuesta del Obispo' ? { lo: -530, hi: -330, edge: 45, max: 1.3 } : null),
    biomes: data.biomes || null,
    emitters,
    theme: {
      horizon: data.theme?.horizon ?? 0xdde3e8, zenith: data.theme?.zenith ?? 0x3f78c2, hemiSky: 0xd8e6ff, hemiGround: 0x6f6650,
      sun: 0xfff3e0, fogScale: 1.35,
      mist: data.clouds && data.name !== 'Cuesta del Obispo' ? { belowY: data.clouds.maxAlt - 3350, color: 0xc9ced3 } : null,
    },
    setDensity(d) {
      for (const { mesh, total, solid = 0 } of decor) mesh.count = solid + Math.floor((total - solid) * d); // los que chocan, siempre
    },
    resetBreakables() {
      for (const c of colliders.breakables) {
        if (!c.down) continue;
        c.down = false;
        c.breakable.mesh.setMatrixAt(c.breakable.idx, c.breakable.matrix);
        c.breakable.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    /** Muestra sólo lo que está dentro de la distancia de dibujo. */
    update(cam, fogFar) {
      flow.offset.y = -((performance.now() / 1000) * 0.5 / 10) % 1; // corriente suave: 0,5 m/s aguas abajo
      if (fallTex) fallTex.offset.y = ((performance.now() / 1000) * 1.6) % 1; // la cascada cae
      for (const o of lod) {
        const r = fogFar * ranges[o.range] + BLOCK * 0.75;
        const dx = o.cx - cam.x, dz = o.cz - cam.z;
        o.obj.visible = dx * dx + dz * dz < r * r;
      }
    },
    dispose() {
      this.disposed = true;
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
      });
    },
  };
}

/**
 * Un tramo de la Cuesta (o la completa) sobre la pista ya armada: sólo cambian la largada, la llegada
 * y los controles, así que cambiar de tramo es instantáneo. kmA/kmB se miden desde la largada real.
 */
export function cuestaSegment(base, id, name, kmA, kmB, shares = 'cuesta') {
  const tr = base.track;
  const s0 = base.fullStart, s1 = base.fullFinish;
  const ia = Math.max(s0, Math.min(s1 - 50, s0 + Math.round((kmA * 1000) / tr.step)));
  const ib = Math.max(ia + 50, Math.min(s1, s0 + Math.round((kmB * 1000) / tr.step)));
  const group = new THREE.Group();
  group.add(base.group);
  const gates = new THREE.Group();
  buildGate(tr, ia, 'LARGADA', null, gates);
  buildGate(tr, ib, 'LLEGADA', null, gates);
  group.add(gates);
  const checkpoints = [ib]; // sin controles intermedios: el que llega, llega
  const disposeOwn = () => gates.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) { o.material.map?.dispose(); o.material.dispose(); }
  });
  return {
    ...base,
    id, name,
    group,
    startIndex: ia, checkpoints, segment: [ia, ib],
    shares,
    disposeOwn,
    dispose() { disposeOwn(); base.dispose(); },
  };
}

/**
 * La misma pista recorrida al revés: se invierten el trazado, el perfil, los anchos, las superficies
 * y de qué lado quedan miradores, pircas y autos estacionados.
 */
export function reverseTrackData(d) {
  const flip = (f) => 1 - f;
  const side = (sd) => (sd === 'L' ? 'R' : sd === 'R' ? 'L' : sd);
  return {
    ...d,
    points: d.points.slice().reverse(),
    elev: d.elev.map(([f, h]) => [flip(f), h]).reverse(),
    widths: (d.widths || []).map(([a, b, k]) => [flip(b), flip(a), k]),
    sections: (d.sections || []).map(([a, b, t]) => [flip(b), flip(a), t]),
    patches: (d.patches || []).map(([f, sv, len, w, t]) => [flip(f), -sv, len, w, t]),
    edges: (d.edges || []).map(([a, b, sd, t, ds]) => [flip(b), flip(a), side(sd), t, ds]),
    parked: (d.parked || []).map(([f, sv, a, c]) => [flip(f), -sv, a + Math.PI, c]),
    startLine: 1 - d.finishLine, finishLine: 1 - d.startLine,
    biomes: d.biomes ? d.biomes.map(([a, b, z]) => [flip(b), flip(a), z]).reverse() : undefined,
    weather: d.weather ? d.weather.map(([a, b, w]) => [flip(b), flip(a), w]) : undefined,
    extras: d.extras ? { ...d.extras, bridge: d.extras.bridge ? { ...d.extras.bridge, f: 1 - d.extras.bridge.f } : undefined } : undefined,
    features: {
      ...d.features,
      fords: (d.features.fords || []).map(flip),
      miradores: (d.features.miradores || []).map((m) => ({ ...m, f: flip(m.f), side: -m.side })),
    },
  };
}
