// Médanos de la costa: boceto del circuito (~2 km) para discutir antes de construir.
// Primero el relieve (mar, playa, cordón de médanos, campo de médanos, pinar, laguna) y después el
// camino encima. Resultado: un mapa con curvas de nivel, el trazado por zonas y el perfil.
//
// Uso: node tools/route-medanos.mjs  ->  .cache/medanos/trazado.html
import { writeFileSync, mkdirSync } from 'node:fs';
import jpeg from 'jpeg-js';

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
const N1 = makeNoise(5), N2 = makeNoise(17), N3 = makeNoise(29);
const fbm = (N, x, y, o = 4) => { let a = 0, f = 1, s = 0.5; for (let k = 0; k < o; k++) { a += N(x * f, y * f) * s; f *= 2; s *= 0.5; } return a; };

// ---------------------------------------------------------------- relieve
// x al este (el mar), y al sur. Alturas en m sobre el nivel del mar.
const X0 = -420, X1 = 500, Y0 = -420, Y1 = 380;
const shoreX = (y) => 380 + 18 * Math.sin(y / 260) + 8 * Math.sin(y / 90); // la línea del agua
const LAGOON = { x: -150, y: -215, a: 70, b: 40, rot: 0.4 };
function zoneAt(x, y) {
  const sx = shoreX(y);
  if (x > sx) return 'mar';
  if (x > sx - 45) return 'playa-dura'; // arena mojada y firme
  if (x > sx - 110) return 'playa-blanda';
  const lg = lagoonD(x, y);
  if (lg < 1) return 'laguna';
  if (x < -95 + 50 * fbm(N3, x / 300, y / 300, 2)) return 'pinar';
  return 'medanos';
}
function lagoonD(x, y) {
  const dx = x - LAGOON.x, dy = y - LAGOON.y, c = Math.cos(LAGOON.rot), s = Math.sin(LAGOON.rot);
  const u = dx * c + dy * s, v = -dx * s + dy * c;
  return Math.hypot(u / LAGOON.a, v / LAGOON.b) * (1 + 0.15 * N2(x / 60, y / 60));
}
function heightAt(x, y) {
  const sx = shoreX(y), d = sx - x; // metros tierra adentro desde el agua
  if (d < 0) return -0.4 - Math.min(3, -d * 0.02);
  // playa: sube suave hasta el pie del cordón
  let h = Math.min(d, 110) * 0.03;
  // cordón costero: una loma de 8–13 m a ~150 m del agua, con "cortaderos" (huecos que abre el viento)
  const fore = Math.exp(-(((d - 150) / 38) ** 2)) * (10 + 3 * fbm(N1, y / 180, 0.3, 3));
  const gap = (gy, w) => 1 - 0.75 * Math.exp(-(((y - gy) / w) ** 2));
  h += fore * gap(-250, 40) * gap(185, 38);
  // campo de médanos: crestas que corren de norte a sur (perpendiculares al viento del mar)
  if (d > 150) {
    const k = sstep(150, 240, d) * (1 - sstep(440, 520, d));
    // médanos irregulares: crestas sinuosas que se cortan y se juntan (ruido "con filo" deformado)
    const wx = x + 45 * fbm(N2, y / 200, x / 200, 3), wy = y + 45 * fbm(N3, x / 200, y / 200, 3);
    const ridge = 1 - Math.abs(fbm(N1, wx / 160, wy / 260, 3)) * 2.2;
    const dunes = Math.max(0, ridge) ** 2 * (7 + 6 * (fbm(N2, x / 400, y / 400, 2) + 0.5));
    h += k * (dunes + 4 + 3 * fbm(N2, x / 120, y / 120, 3));
    // el médano grande: una loma de arena de ~22 m que el camino rodea
    h += 17 * Math.exp(-(((x - 55) / 55) ** 2 + ((y + 75) / 60) ** 2));
  }
  // pinar: médanos viejos y fijos, lomas suaves
  if (d > 440) h += sstep(440, 520, d) * (6 + 4 * fbm(N3, x / 220, y / 220, 3));
  // laguna en un bajo entre médanos
  const lg = lagoonD(x, y);
  if (lg < 1.8) h = h * sstep(0.7, 1.8, lg) + (lg < 1 ? -0.3 : 1.5) * (1 - sstep(0.7, 1.8, lg)); // fondo bajo el agua (nivel 0,9), orilla seca
  return h;
}

// ---------------------------------------------------------------- trazado
// Puntos de control (sentido antihorario visto desde arriba): largada en la playa mirando al norte.
const CTRL = [
  [352, 150], [356, 0], [352, -130], // recta de la playa, arena firme junto al agua
  [335, -205], [285, -245], // gira y encara el cortadero norte
  [215, -258], [150, -240], // cruza el cordón: cresta ciega
  [115, -195], [135, -130], // baja al campo de médanos
  [150, -65], [130, 0], [80, 35], [15, 25], [-30, -20], [-55, -85], // rodea el médano grande (más de media vuelta)
  [-95, -145], [-155, -170], [-215, -140], // borde de la laguna
  [-200, -70], [-192, 0], [-212, 35], [-240, 30], // pinar: horquilla a la izquierda
  [-255, -25], [-275, -85], [-312, -108], [-345, -65], // vuelve al norte y da la vuelta grande
  [-340, 30], [-305, 115], [-240, 172], // baja entre los pinos
  [-160, 205], [-80, 196], // sale del pinar
  [0, 210], [80, 188], [160, 178], // médanos bajos
  [230, 186], [295, 206], [328, 204], [348, 178], // cortadero sur y bajada cerrada a la playa
];
// spline cerrada (Catmull-Rom) muestreada cada 1 m
function catmull(P, step = 1) {
  const out = [];
  const n = P.length;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), m = Math.max(2, Math.ceil(L / step));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}
const pts = catmull(CTRL, 1);
let total = 0;
const cum = [0];
for (let i = 1; i < pts.length; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(total); }
total += Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
// perfil: el camino sigue el terreno suavizado (en los médanos se aplana un poco: el camino corta las crestas)
const raw = pts.map(([x, y]) => heightAt(x, y));
const prof = raw.map((_, i) => { let s = 0, w = 0; for (let k = -22; k <= 22; k++) { const j = (i + k + raw.length) % raw.length, ww = 1 - Math.abs(k) / 23; s += raw[j] * ww; w += ww; } return s / w; });
const zoneOf = pts.map(([x, y]) => zoneAt(x, y));
// radios de curva (para marcar las cerradas)
const radius = pts.map((_, i) => {
  const a = pts[(i - 8 + pts.length) % pts.length], b = pts[i], c = pts[(i + 8) % pts.length];
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return cross < 1e-6 ? 1e4 : (ab * bc * ca) / (2 * cross);
});

// ---------------------------------------------------------------- mapa
const RES = 2, W = Math.round((X1 - X0) / RES), H = Math.round((Y1 - Y0) / RES);
const buf = Buffer.alloc(W * H * 4);
const COL = { mar: [70, 120, 160], 'playa-dura': [205, 190, 160], 'playa-blanda': [236, 222, 186], medanos: [232, 210, 165], pinar: [96, 122, 74], laguna: [92, 132, 140] };
const hgrid = new Float32Array(W * H);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) hgrid[j * W + i] = heightAt(X0 + i * RES, Y0 + j * RES);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = X0 + i * RES, y = Y0 + j * RES, h = hgrid[j * W + i];
  const z = zoneAt(x, y);
  let [r, g, b] = COL[z];
  if (z === 'medanos') { const k = clamp(h / 25, 0, 1); r += 10 * k; g += 6 * k; }
  if (z === 'pinar' && (Math.sin(x * 0.9) * Math.sin(y * 1.1) > 0.6)) { r -= 25; g -= 25; b -= 20; }
  // sombreado (luz del noroeste)
  const hl = hgrid[j * W + Math.max(0, i - 1)], hr = hgrid[j * W + Math.min(W - 1, i + 1)], hu = hgrid[Math.max(0, j - 1) * W + i], hd = hgrid[Math.min(H - 1, j + 1) * W + i];
  const sh = clamp(1 + ((hl - hr) + (hu - hd)) * 0.35, 0.55, 1.35);
  // curvas de nivel cada 2 m (cada 10 m más marcadas)
  const c0 = Math.floor(h / 2), cn = [hl, hr, hu, hd].some((v) => Math.floor(v / 2) !== c0) && z !== 'mar';
  const major = cn && [hl, hr, hu, hd].some((v) => Math.floor(v / 10) !== Math.floor(h / 10));
  const f = cn ? (major ? 0.62 : 0.82) : 1;
  const o = (j * W + i) * 4;
  buf[o] = clamp(r * sh * f, 0, 255); buf[o + 1] = clamp(g * sh * f, 0, 255); buf[o + 2] = clamp(b * sh * f, 0, 255); buf[o + 3] = 255;
}
mkdirSync(new URL('../.cache/medanos/', import.meta.url), { recursive: true });
const mapB64 = Buffer.from(jpeg.encode({ data: buf, width: W, height: H }, 88).data).toString('base64');

const ZC = { 'playa-dura': '#1d6fd1', 'playa-blanda': '#e0a400', medanos: '#e0601d', pinar: '#2c8a3a', laguna: '#13a3a3', mar: '#000' };
const ZN = { 'playa-dura': 'playa firme (junto al agua)', 'playa-blanda': 'arena blanda', medanos: 'médanos', pinar: 'pinar', laguna: 'orilla de la laguna' };
const VW = W, VH = H;
const px = ([x, y]) => [((x - X0) / RES).toFixed(1), ((y - Y0) / RES).toFixed(1)];
let road = '';
let i0 = 0;
for (let i = 1; i <= pts.length; i++) {
  if (i === pts.length || zoneOf[i] !== zoneOf[i0]) {
    const seg = pts.slice(i0, Math.min(pts.length, i + 1)).map((p) => px(p).join(',')).join(' ');
    road += `<polyline points="${seg}" stroke="${ZC[zoneOf[i0]]}"/>`;
    i0 = i;
  }
}
// marcas cada 250 m, flecha de largada
let kms = '';
for (let m = 250; m < total; m += 250) { const i = cum.findIndex((c) => c >= m); if (i < 0) continue; const [a, b] = px(pts[i]); kms += `<circle cx="${a}" cy="${b}" r="5" fill="#fff" stroke="#000"/><text x="${+a + 8}" y="${+b + 4}" class="km">${m}</text>`; }
const [sx, sy] = px(pts[0]);
kms += `<rect x="${+sx - 14}" y="${+sy - 4}" width="28" height="8" fill="url(#chk)" stroke="#000"/><text x="${+sx + 18}" y="${+sy + 5}" class="lbl">LARGADA ↑</text>`;
// rótulos del lugar
const lbl = (x, y, t, c = '#222') => { const [a, b] = px([x, y]); return `<text x="${a}" y="${b}" class="place" fill="${c}">${t}</text>`; };
const places = lbl(430, 0, 'MAR', '#e8f2ff') + lbl(170, -290, 'cortadero norte') + lbl(190, 160, 'cortadero sur') + lbl(20, -80, 'médano grande') + lbl(150, 110, 'campo de médanos') + lbl(-390, 0, 'PINAR', '#eef') + lbl(-190, -215, 'laguna', '#eef') + lbl(350, 260, 'parador');
// curvas cerradas
let tight = '';
for (let i = 0; i < pts.length; i += 6) if (radius[i] < 25) { const [a, b] = px(pts[i]); tight += `<circle cx="${a}" cy="${b}" r="3" fill="#d00"/>`; }

// perfil
const PW = 900, PH = 150, hmax = Math.max(...prof) + 2, hmin = Math.min(0, Math.min(...prof));
const pyH = (h) => (PH - ((h - hmin) / (hmax - hmin)) * PH).toFixed(1);
let pf = '';
i0 = 0;
for (let i = 1; i <= pts.length; i++) {
  if (i === pts.length || zoneOf[i] !== zoneOf[i0]) {
    const seg = []; for (let k = i0; k < Math.min(pts.length, i + 1); k++) seg.push(`${((cum[k] / total) * PW).toFixed(1)},${pyH(prof[k])}`);
    pf += `<polyline points="${seg.join(' ')}" stroke="${ZC[zoneOf[i0]]}" stroke-width="3" fill="none"/>`;
    i0 = i;
  }
}
for (let h = 0; h <= hmax; h += 5) pf += `<line x1="0" x2="${PW}" y1="${pyH(h)}" y2="${pyH(h)}" stroke="#0002"/><text x="-6" y="${+pyH(h) + 4}" text-anchor="end" class="ax">${h} m</text>`;
for (let m = 0; m <= total; m += 250) pf += `<text x="${((m / total) * PW).toFixed(1)}" y="${PH + 16}" text-anchor="middle" class="ax">${m}</text>`;
// pendientes máximas
let maxUp = 0, maxDn = 0;
for (let i = 10; i < prof.length; i += 5) { const g = (prof[i] - prof[i - 10]) / (cum[i] - cum[i - 10]); maxUp = Math.max(maxUp, g); maxDn = Math.min(maxDn, g); }
const share = {}; zoneOf.forEach((z) => (share[z] = (share[z] || 0) + 1));
const legend = Object.entries(share).map(([z, c]) => `<span><i style="background:${ZC[z]}"></i>${ZN[z] || z}: ${Math.round((c / pts.length) * total)} m</span>`).join('');

const html = `<!doctype html><meta charset="utf-8"><title>Médanos — boceto</title>
<style>body{font:14px system-ui;background:#f4efe6;margin:16px;color:#222}.card{background:#fff;border-radius:8px;padding:12px;margin-bottom:12px;box-shadow:0 1px 3px #0002;display:inline-block}
.map{position:relative;line-height:0}.map img{width:${VW}px;height:${VH}px;border-radius:6px}.map svg{position:absolute;inset:0}
svg polyline{fill:none;stroke-width:5;stroke-linecap:round;stroke-linejoin:round}
.km{font:bold 12px system-ui;fill:#000;paint-order:stroke;stroke:#fff;stroke-width:3px}.lbl{font:bold 13px system-ui;fill:#000;paint-order:stroke;stroke:#fff;stroke-width:3px}
.place{font:italic 15px Georgia;paint-order:stroke;stroke:#0004;stroke-width:0.5px}.ax{font:11px system-ui;fill:#555}
.leg span{margin-right:14px;white-space:nowrap}.leg i{display:inline-block;width:14px;height:6px;margin-right:5px;vertical-align:middle;border-radius:2px}</style>
<h2>Médanos de la costa — circuito (boceto)</h2>
<p>${Math.round(total)} m por vuelta · desnivel ${Math.round(Math.min(...prof))}–${Math.round(Math.max(...prof))} m · pendiente máxima ${Math.round(maxUp * 100)} % subiendo, ${Math.round(-maxDn * 100)} % bajando · curvas de nivel cada 2 m · puntos rojos: curvas cerradas (radio &lt; 25 m)</p>
<div class="card"><div class="map"><img src="data:image/jpeg;base64,${mapB64}"><svg width="${VW}" height="${VH}" viewBox="0 0 ${VW} ${VH}"><defs><pattern id="chk" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="4" height="4"/><rect x="4" y="4" width="4" height="4"/></pattern></defs>${places}${road}${tight}${kms}</svg></div>
<p class="leg">${legend}</p></div><br>
<div class="card"><b>Perfil</b><br><svg width="${PW + 50}" height="${PH + 26}" viewBox="-44 -6 ${PW + 50} ${PH + 26}">${pf}</svg></div>`;
writeFileSync(new URL('../.cache/medanos/trazado.html', import.meta.url), html);
console.log('largo', Math.round(total), 'm · alturas', Math.min(...prof).toFixed(1), '–', Math.max(...prof).toFixed(1), '· pend', (maxUp * 100).toFixed(0), (maxDn * 100).toFixed(0), '% ·', JSON.stringify(Object.fromEntries(Object.entries(share).map(([z, c]) => [z, Math.round((c / pts.length) * total)]))), '· radio mín', Math.round(Math.min(...radius)));

// ================================================================ exportar la pista para el juego
// node tools/route-medanos.mjs --build  ->  src/tracks/medanos.json + medanos-sat.jpg
if (process.argv.includes('--build')) {
  const OUT = new URL('../src/tracks/', import.meta.url);
  const r1 = (v) => Math.round(v * 10) / 10;
  // el mapa del juego es más grande que el boceto: médanos y pinar siguen, y el mar hasta el horizonte
  const GX0 = -1400, GX1 = 1000, GY0 = -1400, GY1 = 1300;
  const pts4 = pts.filter((_, i) => i % 4 === 0);
  const elev = []; for (let k = 0; k < pts.length; k += 4) elev.push([Math.round((cum[k] / total) * 1e5) / 1e5, r1(prof[k])]);
  // DEM 8 m
  const DS = 8, dnx = Math.floor((GX1 - GX0) / DS) + 1, dny = Math.floor((GY1 - GY0) / DS) + 1, DEM = [];
  for (let j = 0; j < dny; j++) for (let i = 0; i < dnx; i++) DEM.push(r1(heightAt(GX0 + i * DS, GY0 + j * DS)));
  const grassy = (x, y) => N2(x * 0.018 + 5, y * 0.018) + 0.25 * N3(x * 0.07, y * 0.07); // matas de pasto en los médanos
  // "satélite" 3 m/px
  const S3 = 3, W3 = Math.floor((GX1 - GX0) / S3) + 1, H3 = Math.floor((GY1 - GY0) / S3) + 1, sb = Buffer.alloc(W3 * H3 * 4);
  for (let j = 0; j < H3; j++) for (let i = 0; i < W3; i++) {
    const x = GX0 + i * S3, y = GY0 + j * S3, z = zoneAt(x, y), d = shoreX(y) - x;
    const n1 = N2(x * 0.03, y * 0.03) * 0.5 + 0.5, n2 = N3(x * 0.11, y * 0.11) * 0.5 + 0.5;
    let c;
    if (z === 'mar') c = [58, 104, 140];
    else if (z === 'laguna') c = [74, 104, 108];
    else if (z === 'pinar') { const t = sstep(0.35, 0.65, n2); c = [[64 + 10 * n1, 84 + 12 * n1, 52], [116, 98, 70]][0].map((v, q) => v + ([116 + 10 * n1, 98, 70][q] - v) * t * 0.45); }
    else {
      const dry = sstep(15, 60, d); // de la arena mojada a la seca
      c = [176 + 8 * n1, 158 + 6 * n1, 126].map((v, q) => v + ([232 + 8 * n1, 214 + 6 * n1, 172 + 6 * n2][q] - v) * dry);
      if (z === 'medanos') { const g = sstep(0.18, 0.42, grassy(x, y)); c = c.map((v, q) => v + ([170, 168, 112][q] - v) * g * 0.7); }
      const lg = lagoonD(x, y); if (lg < 1.35) c = c.map((v, q) => v + ([112, 106, 82][q] - v) * (1 - sstep(1.0, 1.35, lg)));
    }
    const k = (j * W3 + i) * 4; sb[k] = clamp(c[0], 0, 255); sb[k + 1] = clamp(c[1], 0, 255); sb[k + 2] = clamp(c[2], 0, 255); sb[k + 3] = 255;
  }
  writeFileSync(new URL('medanos-sat.jpg', OUT), jpeg.encode({ data: sb, width: W3, height: H3 }, 84).data);
  // tipos de terreno (5 m): 0 pasto 5 agua 6 barro 7 arena 9 playa (arena mojada) 10 pinar
  const CS = 5, snx = Math.floor((GX1 - GX0) / CS) + 1, sny = Math.floor((GY1 - GY0) / CS) + 1, cls = new Uint8Array(snx * sny);
  for (let j = 0; j < sny; j++) for (let i = 0; i < snx; i++) {
    const x = GX0 + i * CS, y = GY0 + j * CS, z = zoneAt(x, y);
    let c = 7;
    if (z === 'mar' || z === 'laguna') c = 5;
    else if (z === 'playa-dura') c = 9;
    else if (z === 'pinar') c = 10;
    else if (z === 'medanos' && grassy(x, y) > 0.3) c = 0;
    if (c !== 5 && lagoonD(x, y) < 1.25) c = 6;
    cls[j * snx + i] = c;
  }
  const rle = []; for (let k = 0; k < cls.length;) { let m = 1; while (k + m < cls.length && cls[k + m] === cls[k] && m < 255) m++; rle.push(cls[k], m); k += m; }
  // tramos del camino por zona: superficie y vegetación
  const near = (i) => lagoonD(pts[i][0], pts[i][1]) < 2.4;
  const runs = []; let i0 = 0;
  const key = (i) => (near(i) ? 'laguna' : zoneOf[i]);
  for (let i = 1; i <= pts.length; i++) if (i === pts.length || key(i) !== key(i0)) { runs.push([cum[i0] / total, cum[i - 1] / total, key(i0)]); i0 = i; }
  const SURF = { 'playa-dura': 'sand', 'playa-blanda': 'softsand', medanos: 'softsand', laguna: 'softsand', pinar: 'dirt' };
  const BIO = { 'playa-dura': 'playa', 'playa-blanda': 'playa', medanos: 'medanos', laguna: 'laguna', pinar: 'pinar' };
  // agua: el mar (polígono que sigue la orilla, 40 m tierra adentro bajo la arena, hasta 3 km mar adentro) y la laguna
  const sea = [];
  for (let y = GY0 - 1500; y <= GY1 + 1500; y += 25) sea.push([r1(shoreX(y) - 40), r1(y)]);
  sea.push([GX1 + 3000, GY1 + 1500], [GX1 + 3000, GY0 - 1500]);
  const lag = [];
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 40) { let r = 10; while (r < 200 && lagoonD(LAGOON.x + Math.cos(a) * r, LAGOON.y + Math.sin(a) * r) < 1.08) r += 2; lag.push([r1(LAGOON.x + Math.cos(a) * r), r1(LAGOON.y + Math.sin(a) * r)]); }
  const data = {
    id: 'medanos', name: 'Médanos de la costa', credit: 'Pista inventada (Polvareda)',
    closed: true, laps: 3, animals: [],
    halfWidth: 5.5, elevSmooth: 16, bank: true, ruts: true,
    points: pts4.map((p) => [r1(p[0]), r1(p[1])]), elev, widths: [],
    base: 'softsand',
    sections: runs.map(([a, b, z]) => [a, b, SURF[z]]),
    patches: [[0.985, -11, 18, 4, 'dirt']], // parador: parando ahí se arregla el auto
    edges: [], parked: [], startLine: 0, finishLine: 1,
    dem: { x0: GX0, y0: GY0, step: DS, nx: dnx, ny: dny, H: DEM, source: 'generado' },
    colors: { pal: ['#d8c49a'], grid: 'a' },
    sat: { x0: GX0, y0: GY0, step: S3, w: W3, h: H3 },
    surface: { x0: GX0, y0: GY0, step: CS, nx: snx, ny: sny, classes: ['pasto', 'monte', 'roca', 'tierra', 'ripio', 'agua', 'barro', 'arena', 'hielo', 'playa', 'pinar'], rle: Buffer.from(rle).toString('base64') },
    features: { river: [], streams: [], roads: [], buildings: [], pois: [], miradores: [], fords: [] },
    biomes: runs.map(([a, b, z]) => [a, b, BIO[z]]),
    extras: { lakes: [{ lvl: 0.05, poly: sea, color: 0x3f7299 }, { lvl: 0.9, poly: lag, color: 0x4d7f8c }] },
    theme: { horizon: 0xdde8ef, zenith: 0x4a8ad2 },
  };
  writeFileSync(new URL('medanos.json', OUT), JSON.stringify(data));
  console.log(`src/tracks/medanos.json (${(JSON.stringify(data).length / 1024).toFixed(0)} KB) · sat ${W3}×${H3} · ${runs.length} tramos`);
}
