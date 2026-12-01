// Quebrada del Yaguareté v3: primero el relieve, después el camino trazado sobre las curvas de nivel.
// El camino se busca con A* híbrido (posición + rumbo, arcos de 20 m con radio mínimo ~19 m)
// que prefiere una pendiente objetivo por tramo, castiga las curvas cerradas y no cruza el río
// salvo en el vado. Resultado: un mapa topográfico con el camino para discutir el trazado.
//
// Uso: node tools/route-yaguarete.mjs  ->  .cache/yaguarete/trazado.html (+ trazado.json)
import { writeFileSync, mkdirSync } from 'node:fs';
import jpeg from 'jpeg-js';

// ---------------------------------------------------------------- utilidades
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function makeNoise(seed) {
  const r = mulberry32(seed), p = new Uint8Array(512), perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10), lerp = (a, b, t) => a + (b - a) * t;
  const grad = (h, x, y) => [x + y, -x + y, x - y, -x - y, x, -x, y, -y][h & 7];
  return (x, y) => {
    const fx = Math.floor(x), fy = Math.floor(y), X = fx & 255, Y = fy & 255; x -= fx; y -= fy;
    const u = fade(x), v = fade(y);
    return lerp(lerp(grad(p[p[X] + Y], x, y), grad(p[p[X + 1] + Y], x - 1, y), u), lerp(grad(p[p[X] + Y + 1], x, y - 1), grad(p[p[X + 1] + Y + 1], x - 1, y - 1), u), v);
  };
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (d, w) => Math.exp(-((d / w) ** 2));
const N1 = makeNoise(11), N2 = makeNoise(23), N3 = makeNoise(37);
const fbm = (N, x, y, o = 4) => { let a = 0, f = 1, s = 0.5; for (let k = 0; k < o; k++) { a += N(x * f, y * f) * s; f *= 2; s *= 0.5; } return a; };
const segDist = (px, py, line) => { let best = Infinity, bi = 0, bt = 0; for (let k = 0; k < line.length - 1; k++) { const [ax, ay] = line[k], [bx, by] = line[k + 1], sx = bx - ax, sy = by - ay, L2 = sx * sx + sy * sy || 1; const t = clamp(((px - ax) * sx + (py - ay) * sy) / L2, 0, 1); const d = Math.hypot(ax + sx * t - px, ay + sy * t - py); if (d < best) { best = d; bi = k; bt = t; } } return { d: best, u: bi + bt }; };
const smoothLine = (pts, it = 3) => { let P = pts.map((p) => [...p]); for (let k = 0; k < it; k++) P = P.map((p, i) => (i === 0 || i === P.length - 1 ? p : [(P[i - 1][0] + 2 * p[0] + P[i + 1][0]) / 4, (P[i - 1][1] + 2 * p[1] + P[i + 1][1]) / 4])); return P; };

// ---------------------------------------------------------------- relieve
// x al este, y al sur; n = -y (hacia el norte). Alturas en m sobre el río en la largada.
const X0 = -1600, Y0 = -4400, X1 = 4900, Y1 = 900;
// río principal: baja de la cuenca seca del este por un cañón y corre al oeste por el valle
const RIVER = smoothLine([[4300, -1300], [3900, -900], [3450, -620], [3000, -420], [2600, -200], [2200, -60], [1600, 20], [1000, -10], [400, 30], [-200, 0], [-800, 40], [-1600, 10]].flatMap((p, i, a) => i < a.length - 1 ? [p, [(p[0] + a[i + 1][0]) / 2 + 30 * Math.sin(i * 1.7), (p[1] + a[i + 1][1]) / 2 + 25 * Math.cos(i * 2.3)]] : [p]), 2);
const riverLvl = (u) => { const k = Math.min(Math.floor(u), RIVER.length - 2), f = u - k, px = RIVER[k][0] + (RIVER[k + 1][0] - RIVER[k][0]) * f; return px > 2300 ? 260 * sstep(2300, 4300, px) : -0.002 * (2300 - px); };
// arroyo de la hondonada (afluente que baja de la meseta al río)
const TRIB = []; for (let n = 2700; n >= 0; n -= 50) TRIB.push([480 + 130 * Math.sin(n / 480) + 60 * Math.sin(n / 170), -n]);
// quebrada roja: baja del abra hacia la cuenca seca
const ROJA = smoothLine([[3060, -2780], [3220, -2500], [3330, -2250], [3520, -2000], [3700, -1800], [3850, -1650]], 2);
const LAKE = { x: 1500, y: -2980, r: 210 };
const lakeD = (x, y) => Math.hypot(x - LAKE.x, y - LAKE.y) * (1 + 0.22 * N2(Math.atan2(y - LAKE.y, x - LAKE.x) * 1.3 + 5, 0.5) + 0.08 * N3(x * 0.02, y * 0.02));
const xr = (n) => 2880 + 130 * Math.sin(n / 620); // eje de la sierra
const SADDLE_N = 2900;

function west(x, n) {
  // valle con su planicie, ladera húmeda con quebradas en V y lomos redondeados, meseta arriba
  const wx = x + 260 * N2(x * 0.0007, n * 0.0007), wn = n + 200 * N3(x * 0.0008 + 4, n * 0.0008);
  const a0 = 250 + 160 * N1(x * 0.0006, 1.3), a1 = 2300 + 220 * N2(x * 0.0005, 2.1);
  let h = 200 * sstep(a0, 1150, wn) + 45 * sstep(1150, 1950, wn) + 90 * sstep(1950, a1 + 100, wn) + 70 * sstep(2400, 3400, n); // barranca, repisa, escalón y meseta
  h += 110 * sstep(380, 1600, -n); // lomas al sur del valle
  const flank = sstep(200, 650, n) * (1 - sstep(2050, 2500, n));
  const v = Math.abs(fbm(N1, wx * 0.0021, wn * 0.0009, 4)); // ~0 en el fondo de cada quebrada
  h += flank * (130 * (Math.sqrt(v) - 0.42) + 14 * N2(x * 0.01, n * 0.006));
  const plat = sstep(2200, 2600, n);
  h += plat * (9 * N2(x * 0.0075, n * 0.0075) + 5 * N3(x * 0.02, n * 0.02)); // lomas suaves de la meseta
  // la hondonada: valle en V del afluente
  const t = segDist(x, -n, TRIB).d, dep = 105 * sstep(150, 1100, n) * (1 - sstep(2250, 2750, n));
  h -= dep * Math.max(0, 1 - t / 380) ** 1.6;
  return h;
}
function H(x, y) {
  const n = -y;
  let h = west(x, n);
  const hb = 225 + 0.035 * (n - 500) + 10 * N3(x * 0.004, n * 0.004) + 6 * N1(x * 0.012, n * 0.012); // cuenca seca del este
  h = h + (hb - h) * sstep(2450, 3350, x);
  // sierra que separa la meseta de la cuenca, con un abra
  const A = 430 * sstep(200, 1500, n) * (1 - 0.72 * gauss(n - SADDLE_N, 420));
  const dx = x - xr(n);
  h += A * gauss(dx, 400 + 60 * N2(n * 0.002, 3)) * (1 + 0.15 * N1(x * 0.004, n * 0.004));
  h += 40 * sstep(500, 2000, n) * gauss(dx, 900) * N3(x * 0.005, n * 0.003); // estribaciones
  // cordón del norte
  h += 480 * sstep(3500, 4300, n) * (0.75 + 0.25 * N2(x * 0.002, 7));
  // quebrada roja
  { const q = segDist(x, y, ROJA); const along = q.u / (ROJA.length - 1); h -= 45 * sstep(0, 0.25, along) * Math.max(0, 1 - q.d / 160) ** 1.4; }
  // laguna en la meseta
  { const d = lakeD(x, y); if (d < LAKE.r + 250) { const lvl = LAKE.lvl ?? (LAKE.lvl = west(LAKE.x, -LAKE.y) - 7); h = Math.min(h, lvl - 1.5 + Math.max(0, d - LAKE.r) * 0.06 + (d < LAKE.r ? 0 : 1.5)); } }
  // río principal (planicie y cañón)
  { const q = segDist(x, y, RIVER); if (q.d < 700) { const lvl = riverLvl(q.u); const k2 = Math.min(Math.floor(q.u), RIVER.length - 2), rx = RIVER[k2][0] + (RIVER[k2 + 1][0] - RIVER[k2][0]) * (q.u - k2); const wall = 0.12 + 0.6 * sstep(2200, 2700, rx); h = Math.min(h, lvl + 0.5 + Math.max(0, q.d - 14) * wall); } }
  return h;
}

// grilla de alturas (10 m)
const G = 10, gnx = Math.round((X1 - X0) / G) + 1, gny = Math.round((Y1 - Y0) / G) + 1;
const HG = new Float32Array(gnx * gny), WATER = new Uint8Array(gnx * gny);
console.time('relieve');
for (let j = 0; j < gny; j++) for (let i = 0; i < gnx; i++) {
  const x = X0 + i * G, y = Y0 + j * G;
  HG[j * gnx + i] = H(x, y);
}
for (let j = 0; j < gny; j++) for (let i = 0; i < gnx; i++) {
  const x = X0 + i * G, y = Y0 + j * G;
  if (lakeD(x, y) < LAKE.r) WATER[j * gnx + i] = 2;
}
// río: celdas a menos de 16 m del cauce
for (let k = 0; k < RIVER.length - 1; k++) {
  const [ax, ay] = RIVER[k], [bx, by] = RIVER[k + 1], L = Math.hypot(bx - ax, by - ay);
  for (let s = 0; s <= L; s += 4) { const px = ax + ((bx - ax) * s) / L, py = ay + ((by - ay) * s) / L; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const i = Math.round((px - X0) / G) + di, j = Math.round((py - Y0) / G) + dj; if (i >= 0 && j >= 0 && i < gnx && j < gny && Math.hypot(X0 + i * G - px, Y0 + j * G - py) < 16) WATER[j * gnx + i] = 1; } }
}
for (let k = 0; k < TRIB.length - 1; k++) {
  const [ax, ay] = TRIB[k], [bx, by] = TRIB[k + 1], Lr = Math.hypot(bx - ax, by - ay);
  if (-ay < 150) continue;
  for (let s2 = 0; s2 <= Lr; s2 += 4) { const px = ax + ((bx - ax) * s2) / Lr, py = ay + ((by - ay) * s2) / Lr; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const i = Math.round((px - X0) / G) + di, j = Math.round((py - Y0) / G) + dj; if (i >= 0 && j >= 0 && i < gnx && j < gny && Math.hypot(X0 + i * G - px, Y0 + j * G - py) < 14 && !WATER[j * gnx + i]) WATER[j * gnx + i] = 3; } }
}
const NEARR = new Uint8Array(gnx * gny);
for (let j = 0; j < gny; j++) for (let i = 0; i < gnx; i++) { if (WATER[j * gnx + i] !== 1) continue; for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < gnx && jj < gny && di * di + dj * dj <= 16) NEARR[jj * gnx + ii] = 1; } }
console.timeEnd('relieve');
const hAt = (x, y) => { const gx = clamp((x - X0) / G, 0, gnx - 1.001), gy = clamp((y - Y0) / G, 0, gny - 1.001), i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j; return (HG[j * gnx + i] * (1 - fx) + HG[j * gnx + i + 1] * fx) * (1 - fy) + (HG[(j + 1) * gnx + i] * (1 - fx) + HG[(j + 1) * gnx + i + 1] * fx) * fy; };
const waterAt = (x, y) => { const i = Math.round((x - X0) / G), j = Math.round((y - Y0) / G); return i < 0 || j < 0 || i >= gnx || j >= gny ? 9 : WATER[j * gnx + i]; };

// ---------------------------------------------------------------- buscador de camino (A* híbrido)
const NB = 48, DA = (2 * Math.PI) / NB, L = 16; // rumbo en 48 pasos de 7,5°; arcos de 16 m
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 6, -6]; // Δ rumbo por arco: R ∞, 122, 61, 41, 31, 20 m
const TURN_COST = (k) => [0, 0.008, 0.04, 0.12, 0.32, 0, 1.4][Math.abs(k)];
class Heap { constructor() { this.k = []; this.v = []; } push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; } pop() { const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(); if (k.length) { let i = 0; const n = k.length; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; } return top; } get size() { return this.k.length; } }
const C = 8, cnx = Math.ceil((X1 - X0) / C), cny = Math.ceil((Y1 - Y0) / C); // celdas de 8 m para cerrar estados
const USED = new Uint8Array(cnx * cny); // celdas a menos de 45 m de tramos anteriores del camino
const markUsed = (P) => { for (const [x, y] of P) { const ci = Math.floor((x - X0) / C), cj = Math.floor((y - Y0) / C); for (let dj = -5; dj <= 5; dj++) for (let di = -5; di <= 5; di++) if (di * di + dj * dj <= 20 && ci + di >= 0 && cj + dj >= 0 && ci + di < cnx && cj + dj < cny) USED[(cj + dj) * cnx + ci + di] = 1; } };
function route(from, to, opt) {
  const { grade = 0.08, gmax = 0.12, avoid = [] } = opt;
  const ford = FORD;
  const NS = cnx * cny * NB;
  const best = new Float32Array(NS).fill(Infinity), closed = new Uint8Array(NS);
  const PX = [], PY = [], PB = [], PG = [], PP = [], PT = []; // nodos
  const heap = new Heap();
  const key = (x, y, b) => (Math.floor((y - Y0) / C) * cnx + Math.floor((x - X0) / C)) * NB + b;
  const hz0 = hAt(to.x, to.y);
  const heur = (x, y) => { const d = Math.hypot(to.x - x, to.y - y); return 1.15 * Math.max(d, Math.abs(hz0 - hAt(x, y)) / grade); };
  PX.push(from.x); PY.push(from.y); PB.push(from.b); PG.push(0); PP.push(-1); PT.push(0);
  heap.push(heur(from.x, from.y), 0);
  let goal = -1, it = 0;
  while (heap.size) {
    const id = heap.pop(), x = PX[id], y = PY[id], b = PB[id], g = PG[id];
    const kk = key(x, y, b);
    if (closed[kk]) continue;
    closed[kk] = 1;
    if (++it > 6e6) break;
    if (Math.hypot(to.x - x, to.y - y) < 14 && (to.b == null || Math.abs(((b - to.b + NB * 1.5) % NB) - NB / 2) <= 3)) { goal = id; break; }
    const h0 = hAt(x, y);
    for (const t of TURNS) {
      const a0 = b * DA, a1 = (b + t) * DA, nb = (((b + t) % NB) + NB) % NB;
      let ex, ey;
      if (t === 0) { ex = x + Math.sin(a0) * L; ey = y - Math.cos(a0) * L; }
      else { const R = L / Math.abs(t * DA), ch = 2 * R * Math.sin(Math.abs(t * DA) / 2), am = (a0 + a1) / 2; ex = x + Math.sin(am) * ch; ey = y - Math.cos(am) * ch; }
      if (ex < X0 + 20 || ey < Y0 + 20 || ex > X1 - 20 || ey > Y1 - 20) continue;
      const mx = (x + ex) / 2, my = (y + ey) / 2;
      const w = Math.max(waterAt(ex, ey), waterAt(mx, my));
      let extra = 0;
      if (w === 2 || w === 9) continue; // laguna o borde
      if (w === 1) { if (!ford || Math.hypot(ex - ford.x, ey - ford.y) > 40) continue; }
      { const ii = Math.round((ex - X0) / G), jj = Math.round((ey - Y0) / G); if (NEARR[jj * gnx + ii] && Math.hypot(ex - FORD.x, ey - FORD.y) > 45) extra += 4; }
      if (w === 3) { if (!BRIDGE || Math.hypot(ex - BRIDGE.x, ey - BRIDGE.y) > 30) continue; }
      if (USED[Math.floor((ey - Y0) / C) * cnx + Math.floor((ex - X0) / C)]) extra += 2.5;
      for (const av of avoid) { const d = Math.hypot(ex - av.x, ey - av.y); if (d < av.r) extra += (1 - d / av.r) * 30; }
      const h1 = hAt(ex, ey), gr = Math.abs(h1 - h0) / L;
      // pendiente lateral: subir de costado por una ladera muy empinada cuesta más (corte del cerro)
      const side = Math.abs(hAt(mx + Math.cos(am(a0, a1)) * 8, my + Math.sin(am(a0, a1)) * 8) - hAt(mx - Math.cos(am(a0, a1)) * 8, my - Math.sin(am(a0, a1)) * 8)) / 16;
      const over = Math.max(0, gr - grade), crit = Math.max(0, gr - gmax);
      const c = L * (1 + 260 * over * over + 6000 * crit * crit + TURN_COST(t) + 1.2 * Math.max(0, side - 0.5) ** 2 * 4 + extra);
      const nk = key(ex, ey, nb);
      if (closed[nk]) continue;
      const ng = g + c;
      if (ng >= best[nk]) continue;
      best[nk] = ng;
      PX.push(ex); PY.push(ey); PB.push(nb); PG.push(ng); PP.push(id); PT.push(t);
      heap.push(ng + heur(ex, ey), PX.length - 1);
    }
  }
  if (goal < 0) throw new Error(`sin camino de (${from.x},${from.y}) a (${to.x},${to.y}) tras ${it} pasos`);
  // reconstruir con puntos cada 4 m
  const chain = []; for (let id = goal; id >= 0; id = PP[id]) chain.push(id);
  chain.reverse();
  const out = [[PX[chain[0]], PY[chain[0]]]];
  for (let k = 1; k < chain.length; k++) {
    const a = chain[k - 1], bnode = chain[k], t = PT[bnode], a0 = PB[a] * DA;
    for (let s = 1; s <= 4; s++) {
      const l = (L * s) / 4, da = (t * DA * s) / 4;
      let px, py;
      if (t === 0) { px = PX[a] + Math.sin(a0) * l; py = PY[a] - Math.cos(a0) * l; }
      else { const R = L / Math.abs(t * DA), ch = 2 * R * Math.sin(Math.abs(da) / 2), amid = a0 + da / 2; px = PX[a] + Math.sin(amid) * ch; py = PY[a] - Math.cos(amid) * ch; }
      out.push([px, py]);
    }
  }
  return { pts: out, end: { x: PX[goal], y: PY[goal], b: PB[goal] }, it };
}
function am(a0, a1) { return (a0 + a1) / 2; }

// ---------------------------------------------------------------- tramos (puntos de paso y pendiente buscada)
const FORD = { x: 120, y: 40 };
let BRIDGE = null;
const bin = (deg) => Math.round(((deg % 360) + 360) % 360 / 7.5) % NB;
const LEGS = [
  // [hasta, opciones, zona, nota al llegar]
  [{ x: 120, y: 40, b: 0 }, { grade: 0.03 }, 'pueblo', 'Vado ancho del río'],
  [{ x: 60, y: -1150 }, { grade: 0.10 }, 'selva', 'Arriba de la barranca: empieza la repisa'],
  [{ x: 0, y: 0, trib: 1500 }, { grade: 0.06 }, 'selva', 'Puente bajo la cascada, al fondo de la quebrada'],
  [{ x: 1150, y: -2480 }, { grade: 0.09 }, 'nubes', 'Borde de la meseta'],
  [{ x: 1520, y: -2700 }, { grade: 0.09 }, 'pastizal', 'Orilla de la laguna'],
  [{ x: 2150, y: -3250 }, { grade: 0.09 }, 'pastizal', null],
  [{ x: 0, y: 0, abra: 1 }, { grade: 0.08 }, 'puna', 'Abra: apachetas, el punto más alto'],
  [{ x: 4300, y: -760 }, { grade: 0.085 }, 'bajada', 'Pueblo de adobe: llegada'],
];
// puntos que dependen del relieve
for (const lg of LEGS) {
  const p = lg[0];
  if (p.trib) { const n = p.trib, k = TRIB.findIndex((q) => -q[1] <= n); p.x = TRIB[k][0]; p.y = TRIB[k][1]; BRIDGE = { x: p.x, y: p.y }; }
  if (p.abra) { let bx = 0, bh = Infinity; for (let x = xr(SADDLE_N) - 300; x <= xr(SADDLE_N) + 300; x += 10) { /* punto más alto de la línea de cumbres cerca del abra = mínimo de los máximos */ } let best = null; for (let n = SADDLE_N - 300; n <= SADDLE_N + 300; n += 20) { let top = -Infinity, tx = 0; for (let x = xr(n) - 250; x <= xr(n) + 250; x += 10) { const h = hAt(x, -n); if (h > top) { top = h; tx = x; } } if (!best || top < best.h) best = { h: top, x: tx, y: -n }; } p.x = best.x; p.y = best.y; }
}
for (const lg of LEGS) { const p = lg[0]; let k = 0; while (waterAt(p.x, p.y) === 2 && k++ < 100) p.y += 10; } // punto en la laguna: lo corro a la orilla sur
const START = { x: -820, y: 260, b: bin(75) };
const path = [[START.x, START.y]], legEnds = [], zoneAtIdx = [];
let cur = START;
console.time('caminos');
const selfNear = (P) => { const c = [0]; for (let k = 1; k < P.length; k++) c.push(c[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])); for (let i = 0; i < P.length; i += 3) for (let j = i + 3; j < P.length; j += 3) if (c[j] - c[i] > 160 && Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) < 28) return { x: (P[i][0] + P[j][0]) / 2, y: (P[i][1] + P[j][1]) / 2 }; return null; };
for (const [to, opt, zone, txt] of LEGS) {
  let r = route(cur, to, opt);
  for (let tries = 0; tries < 5; tries++) { const bad = selfNear([...path.slice(-100), ...r.pts]); if (!bad) break; console.log(`    vuelta sobre sí mismo cerca de (${bad.x.toFixed(0)}, ${bad.y.toFixed(0)}): recalculo`); opt.avoid = [...(opt.avoid || []), { x: bad.x, y: bad.y, r: 40 }]; r = route(cur, to, opt); }
  for (let k = 1; k < r.pts.length; k++) { path.push(r.pts[k]); zoneAtIdx.push(zone); }
  legEnds.push({ i: path.length - 1, txt, zone, it: r.it });
  markUsed(r.pts.slice(0, Math.max(0, r.pts.length - 40))); // lo trazado, menos los últimos 160 m (para seguir desde ahí)
  cur = r.end;
  console.log(`  ${zone.padEnd(10)} → (${to.x.toFixed(0)}, ${to.y.toFixed(0)}) h ${hAt(to.x, to.y).toFixed(0)} m · ${r.pts.length * 4} m · ${r.it} estados`);
}
zoneAtIdx.unshift(zoneAtIdx[0]);
{ let acc = 0; for (let k = path.length - 1; k > 0 && acc < 900; k--) { acc += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); zoneAtIdx[k] = 'llegada'; } }
console.timeEnd('caminos');

// suavizado acotado: saca el serrucho de la búsqueda sin cambiar la forma (máx 5 m de corrimiento)
{
  const O = path.map((p) => [...p]);
  for (let it = 0; it < 80; it++) {
    for (let k = 2; k < path.length - 2; k++) {
      const nx = (path[k - 2][0] + 4 * path[k - 1][0] + 6 * path[k][0] + 4 * path[k + 1][0] + path[k + 2][0]) / 16;
      const ny = (path[k - 2][1] + 4 * path[k - 1][1] + 6 * path[k][1] + 4 * path[k + 1][1] + path[k + 2][1]) / 16;
      const dx = nx - O[k][0], dy = ny - O[k][1], d = Math.hypot(dx, dy), m = d > 5 ? 5 / d : 1;
      path[k] = [O[k][0] + dx * m, O[k][1] + dy * m];
    }
  }
}
// re-muestreo cada 5 m y análisis
const pts = [path[0]], zoneOf = [zoneAtIdx[0]];
{ let acc = 0; for (let k = 1; k < path.length; k++) { acc += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); if (acc >= 5) { pts.push(path[k]); zoneOf.push(zoneAtIdx[k]); acc = 0; } } }
const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
const total = cum.at(-1);
const raw = pts.map(([x, y]) => hAt(x, y));
const prof = raw.map((_, i) => { let a = 0, c = 0; for (let k = -6; k <= 6; k++) { const j = clamp(i + k, 0, raw.length - 1); a += raw[j]; c++; } return a / c; });
let up = 0, down = 0, gmaxSeen = 0; for (let k = 1; k < prof.length; k++) { const d = prof[k] - prof[k - 1]; if (d > 0) up += d; else down -= d; if (k > 4) gmaxSeen = Math.max(gmaxSeen, Math.abs(prof[k] - prof[k - 4]) / (cum[k] - cum[k - 4])); }
// separación entre ramas
let worst = Infinity; for (let i = 0; i < pts.length; i += 2) for (let j = i + 2; j < pts.length; j += 2) { if (cum[j] - cum[i] < 250) continue; const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]); if (d < worst) worst = d; }
// curvas: tramos con curvatura del mismo signo
const head = pts.map((p, i) => { const a = pts[Math.max(0, i - 2)], b = pts[Math.min(pts.length - 1, i + 2)]; return Math.atan2(b[0] - a[0], -(b[1] - a[1])); });
const curv = head.map((h, i) => { if (i < 2 || i > head.length - 3) return 0; let d = head[i + 2] - head[i - 2]; d = Math.atan2(Math.sin(d), Math.cos(d)); return d / (cum[i + 2] - cum[i - 2]); });
const curves = [];
{ let i = 0; while (i < pts.length) { if (Math.abs(curv[i]) < 1 / 450) { i++; continue; } const sg = Math.sign(curv[i]); let j = i, ang = 0, rmin = Infinity; while (j < pts.length && Math.sign(curv[j]) === sg && Math.abs(curv[j]) >= 1 / 600) { ang += curv[j] * (cum[Math.min(j + 1, pts.length - 1)] - cum[j]); rmin = Math.min(rmin, 1 / Math.abs(curv[j])); j++; } const deg = Math.abs((ang * 180) / Math.PI); if (deg > 12) curves.push({ i, j, s: cum[i], deg, rmin, zone: zoneOf[i], len: cum[Math.min(j, pts.length - 1)] - cum[i] }); i = j; } }
console.log(`largo ${(total / 1000).toFixed(2)} km · sube ${up.toFixed(0)} m · baja ${down.toFixed(0)} m · pendiente máx ${(gmaxSeen * 100).toFixed(1)} % · separación mín ${worst.toFixed(0)} m · ${curves.length} curvas (${curves.filter((c) => c.deg > 150 && c.rmin < 30).length} horquillas, ${curves.filter((c) => c.deg > 180 && c.rmin >= 30).length} de más de 180° amplias)`);

// ---------------------------------------------------------------- mapa (8 m/px): relieve sombreado, vegetación, curvas de nivel, agua
const MS = 8, MW = Math.round((X1 - X0) / MS), MH = Math.round((Y1 - Y0) / MS);
const img = Buffer.alloc(MW * MH * 4);
const veg = (x, y, h) => {
  const e = sstep(2500, 3300, x); // de húmedo (oeste) a seco (este)
  const wet = [[78, 128, 64], [70, 118, 72], [118, 140, 82], [176, 166, 118]];
  const dry = [[196, 160, 112], [200, 150, 104], [190, 156, 120], [176, 150, 128]];
  const t = clamp(h / 650, 0, 1) * 3, k = Math.min(2, Math.floor(t)), f = t - k;
  const mix = (A) => A[k].map((v, q) => v + (A[k + 1][q] - v) * f);
  const a = mix(wet), b = mix(dry);
  return a.map((v, q) => v + (b[q] - v) * e);
};
for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
  const x = X0 + i * MS, y = Y0 + j * MS, h = hAt(x, y);
  const hx = hAt(x + MS, y) - hAt(x - MS, y), hy = hAt(x, y + MS) - hAt(x, y - MS);
  const nl = Math.hypot(hx, hy, 2 * MS * 1.6);
  const shade = clamp(0.62 + ((-hx - -hy * -1) * 0.7 + 2 * MS * 1.6 * 0.55) / nl * 0.55 - 0.3, 0.45, 1.25);
  let c = veg(x, y, h).map((v) => v * shade);
  // curvas de nivel: cada 20 m (y más marcadas cada 100 m)
  const lv = Math.floor(h / 20), lr = Math.floor(hAt(x + MS, y) / 20), ld = Math.floor(hAt(x, y + MS) / 20);
  if (lv !== lr || lv !== ld) { const major = Math.max(lv, lr, ld) % 5 === 0; c = c.map((v) => v * (major ? 0.45 : 0.72)); }
  const w = waterAt(x, y);
  if (w === 1 || w === 2) c = [96, 150, 196]; else if (w === 3) c = [110, 160, 200];
  else if (segDist(x, y, TRIB).d < 5 && -y > 150 && -y < 2600) c = [110, 160, 200];
  const k = (j * MW + i) * 4; img[k] = clamp(c[0], 0, 255); img[k + 1] = clamp(c[1], 0, 255); img[k + 2] = clamp(c[2], 0, 255); img[k + 3] = 255;
}
const mapB64 = jpeg.encode({ data: img, width: MW, height: MH }, 82).data.toString('base64');

// ---------------------------------------------------------------- página
const ZN = { pueblo: 'Pueblo y vado', selva: 'Subida por la selva', hondonada: 'Bajada a la hondonada', nubes: 'Subida en la niebla', pastizal: 'Meseta y laguna', puna: 'Subida al abra', bajada: 'Bajada por la quebrada roja', llegada: 'Llano y pueblo de adobe' };
const ZC = { pueblo: '#f2c14e', selva: '#ff6b35', hondonada: '#ff9f1c', nubes: '#e84a5f', pastizal: '#ffd23f', puna: '#ff4d6d', bajada: '#d00000', llegada: '#f77f00' };
const ZONES = Object.keys(ZN);
const VW = 900, sc = VW / (X1 - X0), VH = Math.round((Y1 - Y0) * sc);
const P = (p) => `${((p[0] - X0) * sc).toFixed(1)},${((p[1] - Y0) * sc).toFixed(1)}`;
let road = '';
{ let curZ = null, buf = []; for (let k = 0; k < pts.length; k++) { const z = zoneOf[k]; if (z !== curZ && buf.length) { buf.push(P(pts[k])); road += `<polyline points="${buf.join(' ')}" stroke="${ZC[curZ]}"/>`; buf = []; } curZ = z; buf.push(P(pts[k])); } road += `<polyline points="${buf.join(' ')}" stroke="${ZC[curZ]}"/>`; }
let kms = ''; for (let km = 1; km < total / 1000; km++) { const k = cum.findIndex((c) => c >= km * 1000); const [px, py] = P(pts[k]).split(','); kms += `<g class="km"><circle cx="${px}" cy="${py}" r="8"/><text x="${px}" y="${+py + 3.3}">${km}</text></g>`; }
// notas: puntos de paso + curvas destacadas
const notes = [{ s: 0, i: 0, txt: 'Largada en la plaza, junto al río' }];
for (const e of legEnds) if (e.txt) notes.push({ s: cum[Math.min(pts.length - 1, Math.round((e.i / path.length) * pts.length))], i: Math.min(pts.length - 1, Math.round((e.i / path.length) * pts.length)), txt: e.txt });
for (const c of curves) {
  const mid = Math.round((c.i + c.j) / 2);
  if (c.deg > 150 && c.rmin < 30) notes.push({ s: cum[mid], i: mid, txt: `Horquilla (${c.deg.toFixed(0)}°, R ${c.rmin.toFixed(0)} m)` });
  else if (c.deg > 160) notes.push({ s: cum[mid], i: mid, txt: `Curva larga de ${c.deg.toFixed(0)}° (R mín ${c.rmin.toFixed(0)} m, ${c.len.toFixed(0)} m de largo)` });
}
notes.sort((a, b) => a.s - b.s);
let nts = '', list = '';
notes.forEach((n, q) => { const L = String.fromCharCode(65 + (q % 26)) + (q >= 26 ? "'" : ''); const [px, py] = P(pts[n.i]).split(','); nts += `<g class="note"><circle cx="${px}" cy="${py}" r="7.5"/><text x="${px}" y="${+py + 3.2}">${L}</text></g>`; list += `<li><b>${L}</b> km ${(n.s / 1000).toFixed(1)} — ${n.txt}</li>`; });
// tabla por tramo
const rows = ZONES.map((z) => {
  const idx = zoneOf.map((v, i) => (v === z ? i : -1)).filter((i) => i >= 0); if (!idx.length) return '';
  const a = cum[idx[0]], b = cum[idx.at(-1)], cs = curves.filter((c) => c.zone === z);
  const turn = cs.reduce((s, c) => s + c.deg, 0) / Math.max(0.1, (b - a) / 1000);
  const cls = [cs.filter((c) => c.rmin < 30).length, cs.filter((c) => c.rmin >= 30 && c.rmin < 80).length, cs.filter((c) => c.rmin >= 80 && c.rmin < 200).length, cs.filter((c) => c.rmin >= 200).length];
  const dh = prof[idx.at(-1)] - prof[idx[0]], g = Math.abs(dh) / Math.max(1, b - a);
  return `<tr><td><span class="sw" style="background:${ZC[z]}"></span>${ZN[z]}</td><td>${(a / 1000).toFixed(1)}–${(b / 1000).toFixed(1)}</td><td>${dh > 0 ? '+' : ''}${dh.toFixed(0)} m</td><td>${(g * 100).toFixed(1)} %</td>${cls.map((v) => `<td>${v || '·'}</td>`).join('')}<td><div class="bar" style="width:${Math.min(100, turn / 12).toFixed(0)}px"></div>${turn.toFixed(0)}°/km</td></tr>`;
}).join('');
// perfil
const PW = 900, PH = 170, hmin = Math.min(...prof) - 15, hmax = Math.max(...prof) + 30;
const PXf = (s) => (s / total) * PW, PYf = (h) => PH - ((h - hmin) / (hmax - hmin)) * PH;
let pf = '';
for (const z of ZONES) { const idx = zoneOf.map((v, i) => (v === z ? i : -1)).filter((i) => i >= 0); if (!idx.length) continue; const ptsP = idx.filter((_, q) => q % 2 === 0).map((i) => `${PXf(cum[i]).toFixed(1)},${PYf(prof[i]).toFixed(1)}`); pf += `<polygon points="${PXf(cum[idx[0]]).toFixed(1)},${PH} ${ptsP.join(' ')} ${PXf(cum[idx.at(-1)]).toFixed(1)},${PH}" fill="${ZC[z]}" opacity=".85"/>`; }
for (let h = 0; h <= hmax; h += 100) pf += `<line x1="0" x2="${PW}" y1="${PYf(h)}" y2="${PYf(h)}"/><text x="-6" y="${PYf(h) + 4}">${h}</text>`;
for (let km = 0; km <= total / 1000; km++) pf += `<text class="kx" x="${PXf(km * 1000)}" y="${PH + 15}">${km}</text>`;
notes.forEach((n, q) => { pf += `<text class="pn" x="${PXf(n.s)}" y="${PYf(prof[n.i]) - 6}">${String.fromCharCode(65 + (q % 26))}</text>`; });

const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quebrada del Yaguareté — trazado v3</title>
<style>
body{margin:0;font:13.5px/1.45 system-ui,sans-serif;background:#f4f1ea;color:#2a2620}
main{max-width:1400px;margin:0 auto;padding:20px;display:grid;grid-template-columns:924px 1fr;gap:20px}
h1{font-size:21px;margin:0 0 2px}.sub{color:#6b6458;margin:0 0 12px}
.card{background:#fffdf8;border:1px solid #e2dccf;border-radius:10px;padding:12px}
.map{position:relative;line-height:0}.map img{width:${VW}px;height:${VH}px;border-radius:6px}.map svg{position:absolute;inset:0}
svg polyline{fill:none;stroke-width:4.5;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 1.5px #000a)}
.km circle{fill:#fff;stroke:#333;stroke-width:1}.km text{font-size:9.5px;text-anchor:middle;fill:#222}
.note circle{fill:#1d1a16;stroke:#fff;stroke-width:1.2}.note text{font-size:9.5px;font-weight:700;text-anchor:middle;fill:#fff}
.prof line{stroke:#0001}.prof text{font-size:10px;fill:#777;text-anchor:end}.prof .kx{text-anchor:middle}.prof .pn{text-anchor:middle;font-weight:700;fill:#2a2620}
ol{padding-left:0;list-style:none;margin:6px 0 0}li{margin:3px 0}li b{display:inline-block;min-width:18px;height:18px;border-radius:9px;background:#1d1a16;color:#fff;text-align:center;font-size:10.5px;line-height:18px;margin-right:6px}
table{border-collapse:collapse;width:100%;font-size:12.5px}td,th{padding:4px 5px;border-bottom:1px solid #eee;text-align:center}td:first-child,th:first-child{text-align:left}
.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}.bar{display:inline-block;height:7px;background:#c96;border-radius:3px;margin-right:5px;vertical-align:middle}
.stats{display:flex;gap:18px;margin:8px 0 0;color:#4a443a}.stats b{font-size:17px;display:block;color:#2a2620}
.leg{font-size:12px;color:#5b554a;margin-top:6px}
</style><main><div>
<h1>Quebrada del Yaguareté — trazado v3</h1><p class="sub">Primero el relieve, después el camino: trazado sobre las curvas de nivel con pendiente casi pareja. Norte arriba.</p>
<div class="card"><div class="map"><img src="data:image/jpeg;base64,${mapB64}"><svg width="${VW}" height="${VH}" viewBox="0 0 ${VW} ${VH}">${road}${kms}${nts}</svg></div>
<div class="leg">Curvas de nivel cada 20 m (las marcadas, cada 100 m). Verde: ladera húmeda (selva y bosque de niebla); ocre: lado seco. Azul: río, arroyo de la hondonada y laguna. Cuadrícula del mapa: ${((X1 - X0) / 1000).toFixed(1)} × ${((Y1 - Y0) / 1000).toFixed(1)} km.</div></div>
<div class="card" style="margin-top:14px"><b>Perfil</b> (m sobre la largada, por km)
<svg class="prof" width="${PW + 40}" height="${PH + 24}" viewBox="-34 -6 ${PW + 40} ${PH + 24}">${pf}</svg>
<div class="stats"><span><b>${(total / 1000).toFixed(1)} km</b>largo</span><span><b>+${up.toFixed(0)} m</b>subida total</span><span><b>−${down.toFixed(0)} m</b>bajada total</span><span><b>${Math.max(...prof).toFixed(0)} m</b>abra</span><span><b>${(gmaxSeen * 100).toFixed(0)} %</b>pendiente máxima</span></div></div>
</div><div>
<div class="card"><b>Tramos</b><table><tr><th>Tramo</th><th>km</th><th>desnivel</th><th>pend. media</th><th>R&lt;30</th><th>30–80</th><th>80–200</th><th>&gt;200</th><th>cuánto gira</th></tr>${rows}</table>
<div class="leg">Columnas R: cantidad de curvas según su radio más cerrado (m). "Cuánto gira": grados de curva por km; mide qué tan revirado es cada tramo.</div></div>
<div class="card" style="margin-top:14px"><b>Puntos destacados</b><ol>${list}</ol></div>
</div></main></html>`;
mkdirSync(new URL('../.cache/yaguarete/', import.meta.url), { recursive: true });
writeFileSync(new URL('../.cache/yaguarete/trazado.html', import.meta.url), html);
writeFileSync(new URL('../.cache/yaguarete/trazado.json', import.meta.url), JSON.stringify({ pts, zoneOf, prof, total }));
console.log('.cache/yaguarete/trazado.html');

// ================================================================ exportar la pista para el juego
// node tools/route-yaguarete.mjs --build  ->  src/tracks/yaguarete.json + yaguarete-sat.jpg
if (process.argv.includes('--build')) {
  const OUT = new URL('../src/tracks/', import.meta.url);
  const r1 = (v) => Math.round(v * 10) / 10;
  // rasante: el terreno bajo el camino suavizado (corte y relleno) con ±60 m
  const ras = prof.map((_, i) => { let a = 0, c = 0; for (let j = Math.max(0, i - 30); j < Math.min(prof.length, i + 30); j++) { if (Math.abs(cum[j] - cum[i]) <= 60) { const w = 1 - Math.abs(cum[j] - cum[i]) / 61; a += raw[j] * w; c += w; } } return a / c; });
  const elev = []; for (let k = 0; k < pts.length; k += 3) elev.push([Math.round((cum[k] / total) * 1e5) / 1e5, r1(ras[k])]); elev.push([1, r1(ras.at(-1))]);
  const fAt = (z, end = false) => { const idx = zoneOf.map((v, i) => (v === z ? i : -1)).filter((i) => i >= 0); return cum[end ? idx.at(-1) : idx[0]] / total; };
  const fOfXY = (x, y) => { let b = 0, bd = Infinity; pts.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; b = i; } }); return { f: cum[b] / total, i: b }; };
  // DEM 20 m
  const DS = 20, dnx = Math.floor((X1 - X0) / DS) + 1, dny = Math.floor((Y1 - Y0) / DS) + 1, DEM = [];
  for (let j = 0; j < dny; j++) for (let i = 0; i < dnx; i++) DEM.push(r1(hAt(X0 + i * DS, Y0 + j * DS)));
  // "satélite" 6 m/px: vegetación por lado húmedo/seco y altura, roca en laderas, playas de piedra en el agua
  const S6 = 6, W6 = Math.floor((X1 - X0) / S6) + 1, H6 = Math.floor((Y1 - Y0) / S6) + 1, buf = Buffer.alloc(W6 * H6 * 4);
  const slopeAt = (x, y) => Math.hypot(hAt(x + 8, y) - hAt(x - 8, y), hAt(x, y + 8) - hAt(x, y - 8)) / 16;
  const dryW = (x) => sstep(2300, 3000, x);
  for (let j = 0; j < H6; j++) for (let i = 0; i < W6; i++) {
    const x = X0 + i * S6, y = Y0 + j * S6, h = hAt(x, y), sl = slopeAt(x, y), e = dryW(x);
    const n1 = N2(x * 0.02, y * 0.02) * 0.5 + 0.5, n2 = N3(x * 0.07, y * 0.07) * 0.5 + 0.5;
    // húmedo: selva oscura abajo, bosque de niebla gris verdoso, pastizal amarillento arriba
    const selva = [38 + 14 * n1, 74 + 20 * n1, 34 + 8 * n2], nubes = [70 + 12 * n1, 94 + 12 * n1, 74 + 8 * n2], pasto = [150 + 20 * n1, 146 + 14 * n1, 84 + 14 * n2];
    const tH = sstep(140, 260, h), tP = sstep(300, 360, h);
    let c = selva.map((v, q) => v + (nubes[q] - v) * tH).map((v, q) => v + (pasto[q] - v) * tP);
    // seco: ocres y rojizos, más claro arriba (puna)
    const ocre = [178 + 16 * n1, 146 + 12 * n1, 110 + 10 * n2], rojo = [156 + 14 * n1, 100 + 12 * n1, 74 + 8 * n2], puna = [176 + 12 * n1, 164 + 10 * n1, 138 + 10 * n2];
    let d = ocre.map((v, q) => v + (rojo[q] - v) * sstep(0.25, 0.6, sl) * 0.7).map((v, q) => v + (puna[q] - v) * sstep(380, 450, h));
    c = c.map((v, q) => v + (d[q] - v) * e);
    if (e < 0.5) c = c.map((v, q) => v + ([128, 116, 100][q] - v) * sstep(0.8, 1.3, sl) * 0.6); // paredones de roca en lo húmedo
    const w = waterAt(x, y);
    if (w === 1 || w === 3) c = c.map((v, q) => v + ([150, 146, 138][q] - v) * 0.85);
    else { const q2 = segDist(x, y, RIVER); if (q2.d < 34) c = c.map((v, q) => v + ([158, 152, 140][q] - v) * (1 - sstep(16, 34, q2.d)) * 0.8); }
    if (w === 2) c = [70, 104, 120];
    const k = (j * W6 + i) * 4; buf[k] = clamp(c[0], 0, 255); buf[k + 1] = clamp(c[1], 0, 255); buf[k + 2] = clamp(c[2], 0, 255); buf[k + 3] = 255;
  }
  writeFileSync(new URL('yaguarete-sat.jpg', OUT), jpeg.encode({ data: buf, width: W6, height: H6 }, 84).data);
  // tipos de terreno (10 m): 0 pasto 1 monte 2 roca 3 tierra 4 ripio 5 agua 6 barro 7 arena 8 hielo
  const CS = 10, snx = Math.floor((X1 - X0) / CS) + 1, sny = Math.floor((Y1 - Y0) / CS) + 1, cls = new Uint8Array(snx * sny);
  for (let j = 0; j < sny; j++) for (let i = 0; i < snx; i++) {
    const x = X0 + i * CS, y = Y0 + j * CS, h = hAt(x, y), sl = slopeAt(x, y), e = dryW(x), n = N3(x * 0.03, y * 0.03), w = waterAt(x, y);
    let c;
    if (w === 2) c = 5;
    else if (w === 1 || w === 3 || segDist(x, y, RIVER).d < 30) c = 4;
    else if (sl > 0.8) c = 2;
    else if (e > 0.5) c = h > 430 ? (n > 0.35 ? 2 : n < -0.5 ? 8 : 7) : sl > 0.4 ? 2 : n > 0.25 ? 7 : 3;
    else if (h < 300) c = n > 0.38 ? 6 : 1; // selva y niebla: monte cerrado con barriales
    else c = n > 0.45 ? 2 : 0; // meseta: pastizal con piedras
    cls[j * snx + i] = c;
  }
  const rle = []; for (let k = 0; k < cls.length;) { let m = 1; while (k + m < cls.length && cls[k + m] === cls[k] && m < 255) m++; rle.push(cls[k], m); k += m; }
  // puntos especiales
  const bridge = fOfXY(BRIDGE.x, BRIDGE.y), ford = fOfXY(FORD.x, FORD.y);
  const tk = TRIB.findIndex((q) => -q[1] <= -BRIDGE.y + 70), up = TRIB[Math.max(0, tk)]; // 70 m aguas arriba del puente
  const cascada = { x: up[0], y: up[1], h: hAt(up[0], up[1]) + 16, base: hAt(up[0], up[1]) - 1, facing: Math.atan2(BRIDGE.x - up[0], BRIDGE.y - up[1]) };
  const abraI = notes.find((n) => /Abra/.test(n.txt))?.i ?? 0;
  const apachetas = [];
  for (const off of [-12, -4, 3, 10]) { const k = clamp(abraI + off, 1, pts.length - 2), dx = pts[k + 1][0] - pts[k - 1][0], dy = pts[k + 1][1] - pts[k - 1][1], L2 = Math.hypot(dx, dy), sd = off % 2 ? 1 : -1; apachetas.push([pts[k][0] - (dy / L2) * 10 * sd, pts[k][1] + (dx / L2) * 10 * sd]); }
  const lake = { lvl: r1(LAKE.lvl), poly: [] };
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 48) { let r = LAKE.r * 0.6; while (r < LAKE.r * 1.6 && lakeD(LAKE.x + Math.cos(a) * r, LAKE.y + Math.sin(a) * r) < LAKE.r) r += 3; lake.poly.push([r1(LAKE.x + Math.cos(a) * r), r1(LAKE.y + Math.sin(a) * r)]); }
  // casas: pueblo de la largada (junto al río) y pueblo de adobe de la llegada
  const rnd = mulberry32(5), buildings = [];
  const house = (k, a, b) => { k = clamp(k, 1, pts.length - 2); const dx = pts[k + 1][0] - pts[k - 1][0], dy = pts[k + 1][1] - pts[k - 1][1], L2 = Math.hypot(dx, dy), sd = rnd() < 0.5 ? 1 : -1, off = a + rnd() * (b - a); const x = pts[k][0] - (dy / L2) * off * sd, y = pts[k][1] + (dx / L2) * off * sd; if (waterAt(x, y)) return; buildings.push({ poly: [[r1(x), r1(y)]], church: false }); };
  for (let k = 3; cum[k] < 700; k += 3) house(k, 15, 30);
  for (let k = pts.length - 3; cum[k] > total - 650; k -= 3) house(k, 14, 28);
  buildings.push({ poly: [[r1(pts[20][0] + 24), r1(pts[20][1] - 10)]], church: true });
  const F = (z, e) => fAt(z, e);
  const data = {
    name: 'Quebrada del Yaguareté', credit: 'Pista inventada (Polvareda)',
    halfWidth: 5.5, elevSmooth: 20, bank: true, ruts: true,
    points: pts.map((p) => [r1(p[0]), r1(p[1])]), elev, widths: [],
    base: 'dirt',
    sections: [[F('selva') + 0.02, F('selva', true), 'mud'], [F('nubes'), F('nubes', true), 'wet']],
    patches: [
      [ford.f, 0, 14, 5.5, 'water'],
      [F('selva') + 0.05, -1.4, 11, 2.6, 'mud'], [F('selva') + 0.12, 1.2, 14, 2.6, 'mud'], [F('selva') + 0.2, 0, 12, 2.8, 'mud'], [F('selva') + 0.27, -1, 10, 2.4, 'mud'],
      [cum[abraI] / total + 0.006, 1.2, 14, 2.6, 'ice'], [cum[abraI] / total + 0.012, -1.2, 10, 2.4, 'ice'],
      [F('pastizal') + 0.03, 10.4, 18, 2.6, 'dirt'], [F('bajada') + 0.06, -10.4, 18, 2.6, 'dirt'],
    ],
    edges: [], parked: [], startLine: 0.004, finishLine: 0.996,
    dem: { x0: X0, y0: Y0, step: DS, nx: dnx, ny: dny, H: DEM, source: 'generado' },
    colors: { pal: ['#7a7a5a'], grid: 'a' },
    sat: { x0: X0, y0: Y0, step: S6, w: W6, h: H6 },
    surface: { x0: X0, y0: Y0, step: CS, nx: snx, ny: sny, classes: ['pasto', 'monte', 'roca', 'tierra', 'ripio', 'agua', 'barro', 'arena', 'hielo'], rle: Buffer.from(rle).toString('base64') },
    features: { riverHalfWidth: 9, riverDepth: 0.75, river: [RIVER.map((p) => [r1(p[0]), r1(p[1])])], streams: [TRIB.filter((q) => -q[1] > 120).map((p) => [r1(p[0]), r1(p[1])])], roads: [], buildings, pois: [], miradores: [], fords: [] },
    biomes: [[0, F('selva'), 'pueblo'], [F('selva'), F('nubes'), 'selva'], [F('nubes'), F('pastizal'), 'nubes'], [F('pastizal'), F('puna'), 'pastizal'], [F('puna'), F('bajada'), 'puna'], [F('bajada'), F('llegada'), 'canon'], [F('llegada'), 1, 'adobe']],
    weather: [[F('selva') + 0.08, F('nubes'), { fog: 0.3 }], [F('nubes'), F('nubes', true), { fog: 0.85, rain: 0.8 }], [F('puna'), F('bajada') + 0.04, { wind: 0.9 }]],
    extras: { cascada, apachetas, lake, bridge: { f: bridge.f, len: 26 } },
    theme: { horizon: 0xd6dde2, zenith: 0x4a80c6 },
  };
  writeFileSync(new URL('yaguarete.json', OUT), JSON.stringify(data));
  console.log(`src/tracks/yaguarete.json (${(JSON.stringify(data).length / 1024).toFixed(0)} KB) · sat ${W6}×${H6} · puente km ${(bridge.f * total / 1000).toFixed(2)} · vado km ${(ford.f * total / 1000).toFixed(2)}`);
}
