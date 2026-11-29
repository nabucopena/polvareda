// Arma una pista real entre dos puntos con datos abiertos (la misma lógica que la Cuesta):
//  - trazado: ruta más corta por los caminos de OpenStreetMap (archivo .osm de la API oficial)
//  - relieve: Copernicus DEM GLO-30 (AWS Open Data), perfil del camino sacado del relieve
//  - imagen: Sentinel-2 cloudless 2016 de EOX (5 m/px) y clasificación del terreno
//  - ríos, arroyos, caminos, construcciones y lugares de OSM
//
// Uso: node tools/build-track.mjs colorados
// Créditos: © colaboradores de OpenStreetMap (ODbL) · Copernicus DEM GLO-30 (© DLR, Airbus; UE/ESA) ·
// Sentinel-2 cloudless 2016 de EOX (CC BY 4.0).
import { fromUrl } from 'geotiff';
import jpeg from 'jpeg-js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const TRACKS = {
  colorados: {
    name: 'Camino de los Colorados',
    A: [-25.2103283, -65.9714589], // largada (sentido de ida)
    B: [-(25 + 15 / 60 + 15.7 / 3600), -(66 + 5 / 60 + 19.4 / 3600)], // llegada
    osmBbox: [-66.13, -25.30, -65.93, -25.16], // oeste, sur, este, norte (para la API de OSM)
    halfWidth: 4.0,
    trimStart: 2500, // los primeros 2,5 km desde el este son una recta: se sacan
  },
};
const id = process.argv[2] || 'colorados';
const cfg = TRACKS[id];
if (!cfg) throw new Error('Pista desconocida: ' + id);
const ROOT = new URL('../', import.meta.url);
const CACHE = new URL(`.cache/${id}/`, ROOT);
mkdirSync(new URL('tiles/', CACHE), { recursive: true });

// ---------------------------------------------------------------- proyección local (metros; x al este, y al sur)
const lat0 = cfg.A[0], lon0 = cfg.A[1];
const mLon = 111320 * Math.cos((lat0 * Math.PI) / 180), mLat = 110574;
const toXY = (lat, lon) => [(lon - lon0) * mLon, -(lat - lat0) * mLat];
const lonOf = (x) => lon0 + x / mLon, latOf = (y) => lat0 - y / mLat;

// ---------------------------------------------------------------- OSM
const osmFile = new URL('map.osm', CACHE);
if (!existsSync(osmFile)) {
  const [w, s, e, n] = cfg.osmBbox;
  const r = await fetch(`https://api.openstreetmap.org/api/0.6/map?bbox=${w},${s},${e},${n}`, { headers: { 'User-Agent': 'polvareda-game/1.0' } });
  if (!r.ok) throw new Error('OSM: ' + r.status);
  writeFileSync(osmFile, await r.text());
}
const xml = readFileSync(osmFile, 'utf8');
const nodes = new Map();
for (const m of xml.matchAll(/<node id="(\d+)"[^>]*lat="([-\d.]+)" lon="([-\d.]+)"/g)) nodes.set(m[1], [+m[2], +m[3]]);
const ways = [];
for (const m of xml.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
  ways.push({ id: m[1], nd: [...m[2].matchAll(/<nd ref="(\d+)"/g)].map((x) => x[1]).filter((k) => nodes.has(k)), tags: Object.fromEntries([...m[2].matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)].map((x) => [x[1], x[2]])) });
}
const geoDist = (p, q) => Math.hypot((p[1] - q[1]) * mLon, (p[0] - q[0]) * mLat);

// ruta más corta por caminos transitables
const drivable = ways.filter((w) => w.tags.highway && !['path', 'footway', 'steps'].includes(w.tags.highway));
const adj = new Map(), wayOf = new Map();
for (const w of drivable) for (let i = 0; i < w.nd.length - 1; i++) {
  const a = w.nd[i], b = w.nd[i + 1], d = geoDist(nodes.get(a), nodes.get(b));
  for (const [u, v] of [[a, b], [b, a]]) { if (!adj.has(u)) adj.set(u, []); adj.get(u).push([v, d]); wayOf.set(u + '-' + v, w); }
}
const nearestNode = (p) => { let best = null, bd = Infinity; for (const k of adj.keys()) { const d = geoDist(nodes.get(k), p); if (d < bd) { bd = d; best = k; } } return best; };
const sa = nearestNode(cfg.A), sb = nearestNode(cfg.B);
const D = new Map([[sa, 0]]), prev = new Map(), done = new Set();
while (true) {
  let u = null, bd = Infinity; for (const [k, v] of D) if (!done.has(k) && v < bd) { bd = v; u = k; }
  if (u === null || u === sb) break;
  done.add(u);
  for (const [v, w] of adj.get(u) || []) { const nd = bd + w; if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, u); } }
}
const pathIds = []; for (let u = sb; u; u = prev.get(u)) pathIds.unshift(u);
const routeWays = new Set(pathIds.slice(0, -1).map((k, i) => wayOf.get(k + '-' + pathIds[i + 1]).id));
let points = pathIds.map((k) => toXY(...nodes.get(k)).map((v) => Math.round(v * 10) / 10));
if (cfg.trimStart) { // recortar el comienzo (cortando el tramo donde cae el corte)
  let acc = 0, k = 1;
  for (; k < points.length; k++) {
    const L = Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]);
    if (acc + L >= cfg.trimStart) {
      const t = (cfg.trimStart - acc) / L, a = points[k - 1], b = points[k];
      points = [[Math.round((a[0] + (b[0] - a[0]) * t) * 10) / 10, Math.round((a[1] + (b[1] - a[1]) * t) * 10) / 10], ...points.slice(k)];
      break;
    }
    acc += L;
  }
  console.log(`recorte: se sacan los primeros ${(cfg.trimStart / 1000).toFixed(1)} km`);
}
console.log(`ruta: ${(D.get(sb) / 1000).toFixed(2)} km por`, [...new Set([...routeWays].map((w) => { const t = ways.find((x) => x.id === w).tags; return `${t.ref || ''} ${t.name || ''}`.trim(); }))].join(', '));

// ---------------------------------------------------------------- caja del mapa (ruta + 1,5 km)
const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
const M = 1500, STEP = 30;
const X0 = Math.floor((Math.min(...xs) - M) / STEP) * STEP, Y0 = Math.floor((Math.min(...ys) - M) / STEP) * STEP;
const nx = Math.ceil((Math.max(...xs) + M - X0) / STEP) + 1, ny = Math.ceil((Math.max(...ys) + M - Y0) / STEP) + 1;
const X1 = X0 + (nx - 1) * STEP, Y1 = Y0 + (ny - 1) * STEP;

// ---------------------------------------------------------------- Copernicus (puede necesitar varias hojas de 1°)
const tiles = new Map();
async function copTile(latS, lonW) {
  const k = latS + ',' + lonW;
  if (!tiles.has(k)) {
    const name = `Copernicus_DSM_COG_10_S${String(latS).padStart(2, '0')}_00_W${String(lonW).padStart(3, '0')}_00_DEM`;
    const img = await (await fromUrl(`https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`)).getImage();
    const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution();
    // leer sólo la ventana que cae dentro del mapa
    const toPx = (lon, lat) => [(lon - ox) / rx, (lat - oy) / ry];
    const [a, b] = toPx(lonOf(X0) - 0.003, latOf(Y0) + 0.003), [c, e] = toPx(lonOf(X1) + 0.003, latOf(Y1) - 0.003);
    const W = img.getWidth(), H = img.getHeight();
    const win = [Math.max(0, Math.floor(Math.min(a, c))), Math.max(0, Math.floor(Math.min(b, e))), Math.min(W, Math.ceil(Math.max(a, c))), Math.min(H, Math.ceil(Math.max(b, e)))];
    const [ras] = await img.readRasters({ window: win });
    tiles.set(k, { ox, oy, rx, ry, win, ras, ww: win[2] - win[0], wh: win[3] - win[1] });
  }
  return tiles.get(k);
}
// precargar las hojas necesarias
for (const lon of [lonOf(X0), lonOf(X1)]) for (const lat of [latOf(Y0), latOf(Y1)]) await copTile(Math.ceil(-lat), Math.ceil(-lon));
const demSample = (lat, lon) => {
  const t = tiles.get(Math.ceil(-lat) + ',' + Math.ceil(-lon));
  let px = (lon - t.ox) / t.rx - t.win[0], py = (lat - t.oy) / t.ry - t.win[1];
  px = Math.max(0, Math.min(t.ww - 1.001, px)); py = Math.max(0, Math.min(t.wh - 1.001, py));
  const i = Math.floor(px), j = Math.floor(py), fx = px - i, fy = py - j, R = t.ras, w = t.ww;
  return (R[j * w + i] * (1 - fx) + R[j * w + i + 1] * fx) * (1 - fy) + (R[(j + 1) * w + i] * (1 - fx) + R[(j + 1) * w + i + 1] * fx) * fy;
};
const z0 = demSample(cfg.A[0], cfg.A[1]);
const Hgrid = new Array(nx * ny);
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) Hgrid[j * nx + i] = Math.round((demSample(latOf(Y0 + j * STEP), lonOf(X0 + i * STEP)) - z0) * 10) / 10;
console.log(`relieve: ${nx}×${ny} celdas de 30 m · largada a ${z0.toFixed(0)} m s.n.m.`);

// perfil del camino (cada ~25 m)
let cum = [0]; for (let k = 1; k < points.length; k++) cum.push(cum[k - 1] + Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]));
const total = cum[cum.length - 1];
const elev = [];
for (let s = 0, k = 0; s <= total; s += 25) {
  while (k < points.length - 2 && cum[k + 1] < s) k++;
  const t = (s - cum[k]) / (cum[k + 1] - cum[k] || 1);
  const x = points[k][0] + (points[k + 1][0] - points[k][0]) * t, y = points[k][1] + (points[k + 1][1] - points[k][1]) * t;
  elev.push([Math.round((s / total) * 1e5) / 1e5, Math.round((demSample(latOf(y), lonOf(x)) - z0) * 10) / 10]);
}
elev.push([1, Math.round((demSample(latOf(points.at(-1)[1]), lonOf(points.at(-1)[0])) - z0) * 10) / 10]);
console.log(`perfil: de 0 a ${elev.at(-1)[1]} m (relativo) en ${(total / 1000).toFixed(2)} km`);

// ensanche en curvas cerradas (radio < 30 m)
const widths = [];
for (let k = 2; k < points.length - 2; k++) {
  const a = points[k - 2], b = points[k], c = points[k + 2];
  const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  const dh = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
  const L = (cum[k + 2] - cum[k - 2]) / 2;
  if (L > 0 && L / Math.max(dh, 1e-3) < 30) widths.push([Math.max(0, (cum[k] - 12) / total), Math.min(1, (cum[k] + 12) / total), 1.4]);
}

// ---------------------------------------------------------------- imagen satelital (Sentinel-2 2016, z15)
const Z = 15, NT = 2 ** Z;
const merc = (lon, lat) => { const r = (lat * Math.PI) / 180; return [((lon + 180) / 360) * NT * 256, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * NT * 256]; };
{
  const [ax, ay] = merc(lonOf(X0), latOf(Y0)), [bx, by] = merc(lonOf(X1), latOf(Y1));
  let got = 0, n = 0;
  for (let tx = Math.floor(Math.min(ax, bx) / 256); tx <= Math.floor(Math.max(ax, bx) / 256); tx++)
    for (let ty = Math.floor(Math.min(ay, by) / 256); ty <= Math.floor(Math.max(ay, by) / 256); ty++) {
      n++;
      const f = new URL(`tiles/${Z}_${tx}_${ty}.jpg`, CACHE);
      if (existsSync(f)) continue;
      for (let tries = 0; tries < 3; tries++) {
        const r = await fetch(`https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${Z}/${ty}/${tx}.jpg`, { headers: { 'User-Agent': 'polvareda-game/1.0' } });
        if (r.ok) { writeFileSync(f, Buffer.from(await r.arrayBuffer())); got++; break; }
        await new Promise((res) => setTimeout(res, 1500));
      }
      await new Promise((res) => setTimeout(res, 250));
    }
  console.log(`imagen: ${n} teselas (${got} descargadas ahora)`);
}
const tileCache = new Map();
const tileImg = (tx, ty) => { const k = tx + ',' + ty; if (!tileCache.has(k)) { const f = new URL(`tiles/${Z}_${tx}_${ty}.jpg`, CACHE); tileCache.set(k, existsSync(f) ? jpeg.decode(readFileSync(f), { useTArray: true }) : null); } return tileCache.get(k); };
const pix = (X, Y) => { const t = tileImg(Math.floor(X / 256), Math.floor(Y / 256)); if (!t) return [120, 100, 80]; const i = ((Math.floor(Y) % 256) * 256 + (Math.floor(X) % 256)) * 4; return [t.data[i], t.data[i + 1], t.data[i + 2]]; };
const sat = (x, y) => {
  const [X, Y] = merc(lonOf(x), latOf(y));
  const fx = X - 0.5, fy = Y - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), a2 = fx - ix, b2 = fy - iy;
  const c00 = pix(ix, iy), c10 = pix(ix + 1, iy), c01 = pix(ix, iy + 1), c11 = pix(ix + 1, iy + 1);
  return [0, 1, 2].map((c) => (c00[c] * (1 - a2) + c10[c] * a2) * (1 - b2) + (c01[c] * (1 - a2) + c11[c] * a2) * b2);
};
const S5 = 5, W5 = Math.round((X1 - X0) / S5) + 1, H5 = Math.round((Y1 - Y0) / S5) + 1;
{
  const buf = Buffer.alloc(W5 * H5 * 4);
  for (let j = 0; j < H5; j++) for (let i = 0; i < W5; i++) { const c = sat(X0 + i * S5, Y0 + j * S5), k = (j * W5 + i) * 4; buf[k] = c[0]; buf[k + 1] = c[1]; buf[k + 2] = c[2]; buf[k + 3] = 255; }
  writeFileSync(new URL(`src/tracks/${id}-sat.jpg`, ROOT), jpeg.encode({ data: buf, width: W5, height: H5 }, 86).data);
}

// ---------------------------------------------------------------- elementos de OSM
const geom = (w) => w.nd.map((k) => toXY(...nodes.get(k)).map((v) => Math.round(v * 10) / 10));
const inBox = (p) => p[0] > X0 - 500 && p[0] < X1 + 500 && p[1] > Y0 - 500 && p[1] < Y1 + 500;
const features = {
  river: ways.filter((w) => w.tags.waterway === 'river').map(geom).filter((g) => g.some(inBox)),
  streams: ways.filter((w) => w.tags.waterway === 'stream').map(geom).filter((g) => g.some(inBox)),
  roads: ways.filter((w) => w.tags.highway && !routeWays.has(w.id) && !['path', 'footway'].includes(w.tags.highway))
    .map((w) => ({ w: { primary: 7, secondary: 7, tertiary: 6, unclassified: 5, service: 4, track: 3 }[w.tags.highway] || 3, pts: geom(w) })).filter((r) => r.pts.some(inBox)),
  buildings: ways.filter((w) => w.tags.building).map((w) => ({ poly: [geom(w)[0]], church: w.tags.building === 'church' })),
  pois: [], miradores: [], fords: [],
};
console.log(`OSM: ${features.river.length} río(s), ${features.streams.length} arroyos, ${features.roads.length} caminos, ${features.buildings.length} construcciones`);

// ---------------------------------------------------------------- clasificación del terreno (igual que la Cuesta)
function distanceField(nxx, nyy, step, lines, maxD) {
  const Df = new Float32Array(nxx * nyy).fill(maxD);
  for (const pts of lines) for (let k = 0; k < pts.length - 1; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - maxD - X0) / step)), i1 = Math.min(nxx - 1, Math.ceil((Math.max(ax, bx) + maxD - X0) / step));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - maxD - Y0) / step)), j1 = Math.min(nyy - 1, Math.ceil((Math.max(ay, by) + maxD - Y0) / step));
    const sx = bx - ax, sy = by - ay, L2 = sx * sx + sy * sy || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + i * step, y = Y0 + j * step, t = Math.max(0, Math.min(1, ((x - ax) * sx + (y - ay) * sy) / L2));
      const dd = Math.hypot(ax + sx * t - x, ay + sy * t - y);
      if (dd < Df[j * nxx + i]) Df[j * nxx + i] = dd;
    }
  }
  return Df;
}
const demAt = (x, y) => {
  const gx = Math.max(0, Math.min(nx - 1.001, (x - X0) / STEP)), gy = Math.max(0, Math.min(ny - 1.001, (y - Y0) / STEP));
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
  return (Hgrid[j * nx + i] * (1 - fx) + Hgrid[j * nx + i + 1] * fx) * (1 - fy) + (Hgrid[(j + 1) * nx + i] * (1 - fx) + Hgrid[(j + 1) * nx + i + 1] * fx) * fy;
};
const CS = 10, cnx = Math.floor((X1 - X0) / CS) + 1, cny = Math.floor((Y1 - Y0) / CS) + 1;
const river = distanceField(cnx, cny, CS, features.river, 200), streams = distanceField(cnx, cny, CS, features.streams, 60);
const cls = new Uint8Array(cnx * cny);
for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
  const x = X0 + i * CS, y = Y0 + j * CS;
  let r = 0, g = 0, b = 0;
  for (const [ox, oy] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) { const c = sat(x + ox, y + oy); r += c[0] / 4; g += c[1] / 4; b += c[2] / 4; }
  const v = (r + g + b) / 3, satu = Math.max(r, g, b) - Math.min(r, g, b), green = g - (r + b) / 2, redness = (r - g) / Math.max(20, v);
  const sl = (Math.atan(Math.hypot(demAt(x + 15, y) - demAt(x - 15, y), demAt(x, y + 15) - demAt(x, y - 15)) / 30) * 180) / Math.PI;
  const k = j * cnx + i, dR = river[k], dS = streams[k];
  let c = 0;
  if (dR < 4 || dS < 1.5) c = 5;
  else if ((dR < 160 && sl < 14 && satu < 40 && v > 58) || (dS < 22 && sl < 16 && satu < 38 && v > 60)) c = 4;
  else if (sl > 34 || (v > 128 && satu < 75) || (redness > 0.42 && sl > 24)) c = 2;
  else if (redness > 0.42) c = 3;
  else if (green > 5 && v < 66) c = 1;
  cls[k] = c;
}
const out = cls.slice();
for (let j = 1; j < cny - 1; j++) for (let i = 1; i < cnx - 1; i++) {
  if (cls[j * cnx + i] === 5) continue;
  const cnt = [0, 0, 0, 0, 0, 0];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) cnt[cls[(j + dj) * cnx + i + di]]++;
  let best = cls[j * cnx + i]; for (let q = 0; q < 5; q++) if (cnt[q] > cnt[best]) best = q;
  out[j * cnx + i] = best;
}
const st = [0, 0, 0, 0, 0, 0]; for (const c of out) st[c]++;
console.log('terreno:', ['pasto', 'monte', 'roca', 'tierra', 'ripio', 'agua'].map((n, q) => `${n} ${((st[q] / out.length) * 100).toFixed(1)}%`).join(' · '));
const rle = []; for (let k = 0; k < out.length;) { let n = 1; while (k + n < out.length && out[k + n] === out[k] && n < 255) n++; rle.push(out[k], n); k += n; }

// ---------------------------------------------------------------- pista
const data = {
  name: cfg.name,
  credit: 'Datos: © colaboradores de OpenStreetMap (ODbL) · alturas Copernicus GLO-30 (© DLR, Airbus; UE/ESA) · imagen Sentinel-2 cloudless 2016 de EOX (CC BY 4.0)',
  halfWidth: cfg.halfWidth,
  elevSmooth: 60,
  points, elev, widths,
  base: 'dirt', sections: [],
  // zona de asistencia a mitad de camino (para reparar): un ensanche de tierra al costado
  patches: [[0.5, 9.2, 17, 2.4, 'dirt']],
  edges: [], parked: [],
  startLine: 0.003, finishLine: 0.997,
  dem: { x0: X0, y0: Y0, step: STEP, nx, ny, H: Hgrid, source: 'Copernicus GLO-30' },
  colors: { pal: ['#8a7a5a'], grid: 'a'.repeat(nx * ny) },
  sat: { x0: X0, y0: Y0, step: S5, w: W5, h: H5 },
  surface: { x0: X0, y0: Y0, step: CS, nx: cnx, ny: cny, classes: ['pasto', 'monte', 'roca', 'tierra', 'ripio', 'agua'], rle: Buffer.from(rle).toString('base64') },
  features,
  geo: { lat0, lon0, mLon, mLat },
};
writeFileSync(new URL(`src/tracks/${id}.json`, ROOT), JSON.stringify(data));
console.log(`src/tracks/${id}.json (${(JSON.stringify(data).length / 1024).toFixed(0)} KB) y src/tracks/${id}-sat.jpg`);
