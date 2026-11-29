// Importa la Cuesta del Obispo desde el proyecto 2D (../videojuego_autos_2) a src/tracks/cuesta.json.
// Uso: node tools/import-cuesta.mjs [ruta del proyecto 2D]
// Datos: trazado y elementos © colaboradores de OpenStreetMap (ODbL), alturas SRTM (NASA),
// colores del terreno a partir de Sentinel-2 cloudless 2016 de EOX (CC BY 4.0).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] || '../videojuego_autos_2');
const require = createRequire(path.join(src, 'package.json'));
const { TRACK_DEFS } = require(path.join(src, 'js/tracks.js'));
const { CUESTA_DEM } = require(path.join(src, 'js/cuesta-dem.js'));
const d = TRACK_DEFS.find((t) => t.name === 'Cuesta del Obispo');
if (!d) throw new Error('No encontré la Cuesta del Obispo en ' + src);

const r1 = (v) => Math.round(v * 10) / 10;
const pts = (a) => a.map(([x, y]) => [r1(x), r1(y)]);
const f = CUESTA_DEM.features;
const out = {
  name: 'Cuesta del Obispo',
  credit: d.credit,
  // El 2D usa halfWidth + 2 m de ensanche; acá guardamos el medio ancho final.
  halfWidth: d.halfWidth + 2,
  elevSmooth: d.elevSmooth,
  points: pts(d.points),
  elev: d.elev,
  widths: d.widths,
  base: d.base,
  sections: d.sections,
  patches: d.patches,
  edges: d.edges,
  parked: d.parked,
  startLine: d.startLine,
  finishLine: d.finishLine,
  clouds: d.clouds,
  dem: { x0: CUESTA_DEM.x0, y0: CUESTA_DEM.y0, step: CUESTA_DEM.step, nx: CUESTA_DEM.nx, ny: CUESTA_DEM.ny, H: CUESTA_DEM.H },
  colors: { pal: CUESTA_DEM.colors.pal, grid: CUESTA_DEM.colors.grid },
  features: {
    river: f.river.map(pts),
    streams: f.streams.map(pts),
    roads: f.roads.map((r) => ({ w: r.w, pts: pts(r.pts) })),
    buildings: f.buildings.map((b) => ({ poly: pts(b.poly), church: !!b.church })),
    pois: f.pois,
    miradores: f.miradores,
    fords: f.fords,
  },
};
const file = new URL('../src/tracks/cuesta.json', import.meta.url);
writeFileSync(file, JSON.stringify(out));
console.log('ok', (JSON.stringify(out).length / 1024).toFixed(0) + ' KB', out.points.length, 'puntos');
