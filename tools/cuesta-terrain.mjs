// Mejora el terreno de la Cuesta del Obispo con datos reales:
//  1) elevación Copernicus GLO-30 (menos ruido que el SRTM en montaña)
//  2) imagen satelital Sentinel-2 cloudless 2016 (EOX) reproyectada a 5 m -> src/tracks/cuesta-sat.jpg
//  3) clasificación del terreno a 10 m (pasto, monte, roca, tierra suelta, ripio, agua)
//
// Uso:  node tools/cuesta-terrain.mjs        (descarga lo que falte en .cache/cuesta/)
//
// Ubicación: los datos de la pista están en metros (x al este, y al sur) con una proyección simple.
// Se ajustó con 4 lugares con nombre de OpenStreetMap (Parador El Maray, miradores Peña Caracol y
// El Balcón, Capella San Rafael): error 0,0 m. Origen (0,0) = Piedra del Molino.
//
// Créditos: Copernicus DEM GLO-30 © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018,
// provisto bajo COPERNICUS por la Unión Europea y la ESA · Sentinel-2 cloudless 2016 de EOX IT Services
// GmbH (CC BY 4.0) · ríos y arroyos © colaboradores de OpenStreetMap (ODbL).
import { fromUrl } from 'geotiff';
import jpeg from 'jpeg-js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const CACHE = new URL('.cache/cuesta/', ROOT);
mkdirSync(new URL('tiles/', CACHE), { recursive: true });
const TRACK_JSON = new URL('src/tracks/cuesta.json', ROOT);
const data = JSON.parse(readFileSync(TRACK_JSON, 'utf8'));
const d = data.dem;

// ---------------------------------------------------------------- ubicación
const G = { lonA: 0.00000992695898652026, lonB: -65.8649697269738, latA: -0.000009046644842731497, latB: -25.191500191772842 };
const lonOf = (x) => G.lonA * x + G.lonB, latOf = (y) => G.latA * y + G.latB;
const X0 = d.x0, Y0 = d.y0, X1 = d.x0 + (d.nx - 1) * d.step, Y1 = d.y0 + (d.ny - 1) * d.step;

// ---------------------------------------------------------------- 1) Copernicus
async function copernicus() {
  const url = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S26_00_W066_00_DEM/Copernicus_DSM_COG_10_S26_00_W066_00_DEM.tif';
  const img = await (await fromUrl(url)).getImage();
  const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution();
  const toPx = (lon, lat) => [(lon - ox) / rx, (lat - oy) / ry];
  const [a, b] = toPx(lonOf(X0) - 0.002, latOf(Y0) + 0.002), [c, e] = toPx(lonOf(X1) + 0.002, latOf(Y1) - 0.002);
  const win = [Math.floor(Math.min(a, c)), Math.floor(Math.min(b, e)), Math.ceil(Math.max(a, c)), Math.ceil(Math.max(b, e))];
  const [ras] = await img.readRasters({ window: win });
  const ww = win[2] - win[0];
  const sample = (lon, lat) => {
    let [px, py] = toPx(lon, lat); px -= win[0]; py -= win[1];
    const i = Math.floor(px), j = Math.floor(py), fx = px - i, fy = py - j;
    return (ras[j * ww + i] * (1 - fx) + ras[j * ww + i + 1] * fx) * (1 - fy) + (ras[(j + 1) * ww + i] * (1 - fx) + ras[(j + 1) * ww + i + 1] * fx) * fy;
  };
  const z0 = sample(lonOf(data.points[0][0]), latOf(data.points[0][1]));
  const H = new Array(d.nx * d.ny);
  for (let j = 0; j < d.ny; j++) for (let i = 0; i < d.nx; i++) H[j * d.nx + i] = Math.round((sample(lonOf(X0 + i * d.step), latOf(Y0 + j * d.step)) - z0) * 10) / 10;
  console.log('Copernicus GLO-30: listo (altura absoluta de la largada', z0.toFixed(0), 'm)');
  return H;
}

// ---------------------------------------------------------------- 2) imagen satelital
const Z = 15, NT = 2 ** Z;
const merc = (lon, lat) => { const r = (lat * Math.PI) / 180; return [((lon + 180) / 360) * NT * 256, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * NT * 256]; };
async function tiles() {
  const [ax, ay] = merc(lonOf(X0), latOf(Y0)), [bx, by] = merc(lonOf(X1), latOf(Y1));
  const list = [];
  for (let tx = Math.floor(Math.min(ax, bx) / 256); tx <= Math.floor(Math.max(ax, bx) / 256); tx++)
    for (let ty = Math.floor(Math.min(ay, by) / 256); ty <= Math.floor(Math.max(ay, by) / 256); ty++) list.push([tx, ty]);
  let got = 0;
  for (const [tx, ty] of list) {
    const f = new URL(`tiles/${Z}_${tx}_${ty}.jpg`, CACHE);
    if (existsSync(f)) continue;
    const r = await fetch(`https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${Z}/${ty}/${tx}.jpg`, { headers: { 'User-Agent': 'polvareda-game/1.0' } });
    if (r.ok) { writeFileSync(f, Buffer.from(await r.arrayBuffer())); got++; }
    await new Promise((res) => setTimeout(res, 250));
  }
  console.log('Sentinel-2:', list.length, 'teselas (' + got + ' descargadas ahora)');
  const cache = new Map();
  const tile = (tx, ty) => {
    const k = tx + ',' + ty;
    if (!cache.has(k)) { const f = new URL(`tiles/${Z}_${tx}_${ty}.jpg`, CACHE); cache.set(k, existsSync(f) ? jpeg.decode(readFileSync(f), { useTArray: true }) : null); }
    return cache.get(k);
  };
  const px = (X, Y) => { const t = tile(Math.floor(X / 256), Math.floor(Y / 256)); if (!t) return [0, 0, 0]; const i = ((Math.floor(Y) % 256) * 256 + (Math.floor(X) % 256)) * 4; return [t.data[i], t.data[i + 1], t.data[i + 2]]; };
  return (x, y) => {
    const [X, Y] = merc(lonOf(x), latOf(y));
    const fx = X - 0.5, fy = Y - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), ax2 = fx - ix, ay2 = fy - iy;
    const c00 = px(ix, iy), c10 = px(ix + 1, iy), c01 = px(ix, iy + 1), c11 = px(ix + 1, iy + 1);
    return [0, 1, 2].map((c) => (c00[c] * (1 - ax2) + c10[c] * ax2) * (1 - ay2) + (c01[c] * (1 - ax2) + c11[c] * ax2) * ay2);
  };
}

// ---------------------------------------------------------------- 3) clasificación
export const CLASSES = ['pasto', 'monte', 'roca', 'tierra', 'ripio', 'agua'];
const PREVIEW = [[196, 176, 92], [46, 96, 40], [120, 110, 105], [190, 90, 50], [205, 205, 200], [40, 110, 220]];

function distanceField(nx, ny, step, lines, maxD) {
  const D = new Float32Array(nx * ny).fill(maxD);
  for (const pts of lines) for (let k = 0; k < pts.length - 1; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - maxD - X0) / step)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + maxD - X0) / step));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - maxD - Y0) / step)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + maxD - Y0) / step));
    const sx = bx - ax, sy = by - ay, L2 = sx * sx + sy * sy || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + i * step, y = Y0 + j * step;
      const t = Math.max(0, Math.min(1, ((x - ax) * sx + (y - ay) * sy) / L2));
      const dd = Math.hypot(ax + sx * t - x, ay + sy * t - y);
      if (dd < D[j * nx + i]) D[j * nx + i] = dd;
    }
  }
  return D;
}

function classify(H, sat) {
  const STEP = 10;
  const nx = Math.floor((X1 - X0) / STEP) + 1, ny = Math.floor((Y1 - Y0) / STEP) + 1;
  const demAt = (x, y) => {
    const gx = Math.max(0, Math.min(d.nx - 1.001, (x - X0) / d.step)), gy = Math.max(0, Math.min(d.ny - 1.001, (y - Y0) / d.step));
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
    return (H[j * d.nx + i] * (1 - fx) + H[j * d.nx + i + 1] * fx) * (1 - fy) + (H[(j + 1) * d.nx + i] * (1 - fx) + H[(j + 1) * d.nx + i + 1] * fx) * fy;
  };
  const river = distanceField(nx, ny, STEP, data.features.river, 200);
  const streams = distanceField(nx, ny, STEP, data.features.streams, 60);
  const cls = new Uint8Array(nx * ny);
  const stats = new Array(CLASSES.length).fill(0);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = X0 + i * STEP, y = Y0 + j * STEP;
    // color promedio de 4 muestras (5 m) dentro de la celda
    let r = 0, g = 0, b = 0;
    for (const [ox, oy] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) { const c = sat(x + ox, y + oy); r += c[0] / 4; g += c[1] / 4; b += c[2] / 4; }
    const v = (r + g + b) / 3, sat_ = Math.max(r, g, b) - Math.min(r, g, b), green = g - (r + b) / 2, red = r - g;
    const sl = Math.atan(Math.hypot(demAt(x + 15, y) - demAt(x - 15, y), demAt(x, y + 15) - demAt(x, y - 15)) / 30) * 180 / Math.PI;
    const k = j * nx + i, dR = river[k], dS = streams[k];
    let c = 0; // pasto
    const redness = red / Math.max(20, v); // rojo relativo al brillo (el pardo-ocre no cuenta)
    if (dR < 4 || dS < 1.5) c = 5; // agua
    else if ((dR < 160 && sl < 14 && sat_ < 40 && v > 58) || (dS < 22 && sl < 16 && sat_ < 38 && v > 60)) c = 4; // ripio del cauce
    else if (sl > 34 || (v > 128 && sat_ < 75) || (redness > 0.42 && sl > 24)) c = 2; // roca (empinado, aflorado claro o rojo erosionado)
    else if (redness > 0.42) c = 3; // tierra suelta roja
    else if (green > 5 && v < 66) c = 1; // monte (vegetación densa: verde oscuro)
    cls[k] = c;
  }
  // filtro de moda 3x3: saca el "ruido" de píxeles sueltos (sin tocar el agua)
  const out = cls.slice();
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    if (cls[j * nx + i] === 5) continue;
    const cnt = new Array(CLASSES.length).fill(0);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) cnt[cls[(j + dj) * nx + i + di]]++;
    let best = cls[j * nx + i]; for (let q = 0; q < cnt.length; q++) if (q !== 5 && cnt[q] > cnt[best]) best = q;
    out[j * nx + i] = best;
  }
  for (const c of out) stats[c]++;
  console.log('clases:', CLASSES.map((n, q) => `${n} ${(stats[q] / out.length * 100).toFixed(1)}%`).join(' · '));
  // vista previa para revisar
  const img = Buffer.alloc(nx * ny * 4);
  for (let k = 0; k < out.length; k++) { const p = PREVIEW[out[k]]; img[k * 4] = p[0]; img[k * 4 + 1] = p[1]; img[k * 4 + 2] = p[2]; img[k * 4 + 3] = 255; }
  // camino en negro para ubicarse
  for (const [x, y] of data.points) { const i = Math.round((x - X0) / STEP), j = Math.round((y - Y0) / STEP); if (i >= 0 && j >= 0 && i < nx && j < ny) { const k = (j * nx + i) * 4; img[k] = img[k + 1] = img[k + 2] = 0; } }
  writeFileSync(new URL('clases.jpg', CACHE), jpeg.encode({ data: img, width: nx, height: ny }, 90).data);
  // RLE (valor, largo) en base64
  const rle = [];
  for (let k = 0; k < out.length;) { let n = 1; while (k + n < out.length && out[k + n] === out[k] && n < 255) n++; rle.push(out[k], n); k += n; }
  return { x0: X0, y0: Y0, step: STEP, nx, ny, classes: CLASSES, rle: Buffer.from(rle).toString('base64') };
}

// ---------------------------------------------------------------- todo junto
const H = await copernicus();
const sat = await tiles();
// imagen a 5 m para los colores del terreno
const S5 = 5, W5 = Math.round((X1 - X0) / S5) + 1, H5 = Math.round((Y1 - Y0) / S5) + 1;
const buf = Buffer.alloc(W5 * H5 * 4);
for (let j = 0; j < H5; j++) for (let i = 0; i < W5; i++) { const c = sat(X0 + i * S5, Y0 + j * S5), k = (j * W5 + i) * 4; buf[k] = c[0]; buf[k + 1] = c[1]; buf[k + 2] = c[2]; buf[k + 3] = 255; }
writeFileSync(new URL('src/tracks/cuesta-sat.jpg', ROOT), jpeg.encode({ data: buf, width: W5, height: H5 }, 86).data);
console.log('imagen satelital:', W5, 'x', H5, 'px (5 m/px)');
const surface = classify(H, sat);
data.dem.H = H;
data.dem.source = 'Copernicus GLO-30';
data.sat = { x0: X0, y0: Y0, step: S5, w: W5, h: H5 };
data.surface = surface;
data.credit = 'Datos: © colaboradores de OpenStreetMap (ODbL) · alturas Copernicus GLO-30 (© DLR, Airbus; UE/ESA) · imagen Sentinel-2 cloudless 2016 de EOX (CC BY 4.0)';
writeFileSync(TRACK_JSON, JSON.stringify(data));
console.log('cuesta.json actualizado (' + (JSON.stringify(data).length / 1024).toFixed(0) + ' KB); vista previa de clases en .cache/cuesta/clases.jpg');
