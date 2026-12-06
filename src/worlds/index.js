import { buildDesert } from './desert.js';
import cuestaSatUrl from '../tracks/cuesta-sat.jpg';
import coloradosSatUrl from '../tracks/colorados-sat.jpg';
import yaguareteSatUrl from '../tracks/yaguarete-sat.jpg';
import medanosSatUrl from '../tracks/medanos-sat.jpg';

/** Decodifica una imagen a píxeles RGBA (para colorear el terreno con la foto satelital). */
async function loadPixels(url) {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, img.width, img.height).data;
  } catch {
    return null; // sin imagen: se usa la paleta de colores
  }
}

// Pistas disponibles. Los datos de la Cuesta se descargan sólo cuando alguien la elige.
export const TRACKS = [
  {
    id: 'desierto',
    name: 'Desierto — circuito',
    desc: '2 km · 3 vueltas · dunas, cañón, monte y salar',
    load: async () => buildDesert(),
  },
  {
    id: 'playa',
    name: 'Playa de maniobras — pruebas',
    desc: 'Para probar cada auto: skidpad, slalom, clavos que pinchan, muro bajo para volcar, pendientes, vado, barro y arena',
    load: async () => (await import('./playa.js')).buildPlaya(),
  },
  {
    id: 'medanos',
    name: 'Médanos de la costa — circuito',
    desc: '2,7 km · 3 vueltas · playa firme, cortaderos, médano grande, laguna y pinar',
    load: async () => {
      const [{ buildCuesta }, mod, pixels] = await Promise.all([import('./cuesta.js'), import('../tracks/medanos.json'), loadPixels(medanosSatUrl)]);
      const data = { ...(mod.default || mod) };
      data._satPixels = pixels && data.sat ? { ...data.sat, data: pixels } : null;
      return buildCuesta(data);
    },
  },
  ...[
    ['cuesta', 'Cuesta del Obispo — completa', '23,5 km de bajada por la RP33 · tramo real, una pasada', 0, 99],
    ['cuesta-1', 'Cuesta · tramo km 0–5', 'La cumbre: asfalto, 2 horquillas, baja 140 m', 0, 5],
    ['cuesta-2', 'Cuesta · tramo km 5–10', 'Empieza la tierra: 3 horquillas, baja 230 m', 5, 10],
    ['cuesta-3', 'Cuesta · tramo km 10–15', 'Tierra: 8 horquillas, baja 220 m', 10, 15],
    ['cuesta-4', 'Cuesta · tramo km 15–20', 'El más técnico: tierra, 9 horquillas, baja 290 m', 15, 20],
    ['cuesta-5', 'Cuesta · tramo final (5 km)', 'Bajada a la quebrada: vuelve el asfalto, 4 horquillas, baja 330 m', -5, 99],
  ].map(([id, name, desc, a, b]) => ({
    id, name, desc,
    load: async () => {
      const [{ cuestaSegment }, base] = await Promise.all([import('./cuesta.js'), cuestaBase()]);
      const total = ((base.fullFinish - base.fullStart) * base.track.step) / 1000;
      const kmA = a < 0 ? total + a : a; // negativo: los últimos km
      const w = cuestaSegment(base, id, name, kmA, Math.min(b, total));
      w.altitude = 3322; // la largada de arriba (cerca de Piedra del Molino, 3.348 m), según Copernicus GLO-30
      return w;
    },
  })),
  // La Cuesta en subida: la misma pista dada vuelta (reverseTrackData), desde la quebrada hasta el abra.
  // Los tramos son los mismos de la bajada recorridos al revés (kmDown = tramo de la bajada), así los
  // tiempos se comparan. La altura sobre el mar sigue siendo la del abra para la altura 0 de la pista.
  ...[
    ['cuesta-r', 'Cuesta del Obispo — en subida', '23,5 km de subida por la RP33, de la quebrada (2.200 m) hasta el abra (3.320 m) · una pasada', null],
    ['cuesta-r-1', 'Cuesta en subida · tramo 1 (5 km)', 'Desde la quebrada: asfalto, 4 horquillas, sube 330 m', [-5, 99]],
    ['cuesta-r-2', 'Cuesta en subida · tramo 2', 'El más técnico: tierra, 9 horquillas, sube 290 m', [15, 20]],
    ['cuesta-r-3', 'Cuesta en subida · tramo 3', 'Tierra: 8 horquillas, sube 220 m', [10, 15]],
    ['cuesta-r-4', 'Cuesta en subida · tramo 4', 'Se termina la tierra: 3 horquillas, sube 230 m', [5, 10]],
    ['cuesta-r-5', 'Cuesta en subida · tramo 5 (la cumbre)', 'Asfalto hasta el abra, 2 horquillas, sube 140 m', [0, 5]],
  ].map(([id, name, desc, kmDown]) => ({
    id, name, desc,
    load: async () => {
      const [{ cuestaSegment }, base] = await Promise.all([import('./cuesta.js'), realBase('cuesta-r', async () => {
        const [{ reverseTrackData }, mod, pixels] = await Promise.all([import('./cuesta.js'), import('../tracks/cuesta.json'), loadPixels(cuestaSatUrl)]);
        const data = reverseTrackData(mod.default || mod);
        data._satPixels = pixels && data.sat ? { ...data.sat, data: pixels } : null;
        return data;
      })]);
      const total = ((base.fullFinish - base.fullStart) * base.track.step) / 1000;
      let a = 0, b = 99;
      if (kmDown) {
        // km de la bajada -> km de la subida (contados desde la quebrada)
        const dA = kmDown[0] < 0 ? total + kmDown[0] : kmDown[0], dB = Math.min(kmDown[1], total);
        a = total - dB; b = total - dA;
      }
      const w = cuestaSegment(base, id, name, a, b, 'cuesta-r');
      w.altitude = 3322; // la altura 0 de la pista sigue siendo la del abra
      return w;
    },
  })),
  // Quebrada del Yaguareté: pista inventada (selva, río, bosque de niebla, pastizal, puna, cañón), en los dos sentidos
  ...[
    ['yaguarete', 'Quebrada del Yaguareté', '12,8 km inventados: vado, selva con horquillas, puente bajo la cascada, niebla, laguna, abra y bajada al pueblo de adobe', false],
    ['yaguarete-r', 'Quebrada del Yaguareté — al revés', 'Del pueblo de adobe al río: sube al abra, cruza la meseta y baja por la selva', true],
  ].map(([id, name, desc, reverse]) => ({
    id, name, desc,
    hidden: true, // jugable, pero falta arreglar el vado
    load: async () => {
      const [{ cuestaSegment }, base] = await Promise.all([import('./cuesta.js'), realBase(id, async () => {
        const [{ reverseTrackData }, mod, pixels] = await Promise.all([import('./cuesta.js'), import('../tracks/yaguarete.json'), loadPixels(yaguareteSatUrl)]);
        let data = mod.default || mod;
        data = reverse ? reverseTrackData(data) : { ...data };
        data._satPixels = pixels && data.sat ? { ...data.sat, data: pixels } : null;
        return data;
      })]);
      return cuestaSegment(base, id, name, 0, 99, id);
    },
  })),
  // Camino de los Colorados (RP42): 15,5 km de tierra entre cerros colorados, en los dos sentidos
  ...[
    ['colorados', 'Los Colorados — hacia el oeste', '15,5 km de tierra por la RP42 entre cerros colorados · baja 185 m', false],
    ['colorados-r', 'Los Colorados — hacia el este', '15,5 km de tierra por la RP42 entre cerros colorados · sube 185 m', true],
  ].map(([id, name, desc, reverse]) => ({
    id, name, desc,
    hidden: true, // armada pero todavía no jugable: hay que revisarla
    load: async () => {
      const [{ cuestaSegment }, base] = await Promise.all([import('./cuesta.js'), realBase(id, async () => {
        const [{ reverseTrackData }, mod, pixels] = await Promise.all([import('./cuesta.js'), import('../tracks/colorados.json'), loadPixels(coloradosSatUrl)]);
        let data = mod.default || mod;
        data = reverse ? reverseTrackData(data) : { ...data };
        data._satPixels = pixels && data.sat ? { ...data.sat, data: pixels } : null;
        return data;
      })]);
      return cuestaSegment(base, id, name, 0, 99, id);
    },
  })),
];

/** La Cuesta se arma una sola vez y la comparten todos sus tramos. */
let cuestaPromise = null;
function cuestaBase() {
  if (cuestaPromise) {
    return cuestaPromise.then((b) => (b.disposed ? ((cuestaPromise = null), cuestaBase()) : b));
  }
  cuestaPromise = (async () => {
    const [{ buildCuesta }, mod, pixels] = await Promise.all([import('./cuesta.js'), import('../tracks/cuesta.json'), loadPixels(cuestaSatUrl)]);
    const data = mod.default || mod;
    data._satPixels = pixels && data.sat ? { ...data.sat, data: pixels } : null;
    return buildCuesta(data);
  })();
  return cuestaPromise;
}

/** Pistas reales armadas con buildCuesta (una base por pista y sentido; se arma una vez). */
const realBases = new Map();
function realBase(key, getData) {
  const cur = realBases.get(key);
  if (cur) return cur.then((b) => (b.disposed ? (realBases.delete(key), realBase(key, getData)) : b));
  const p = (async () => {
    const [{ buildCuesta }, data] = await Promise.all([import('./cuesta.js'), getData()]);
    return buildCuesta(data);
  })();
  realBases.set(key, p);
  return p;
}

/** Pistas que se ofrecen en el selector (las ocultas siguen en el código pero no se pueden elegir). */
export const VISIBLE_TRACKS = TRACKS.filter((t) => !t.hidden);
export const trackById = (id) => VISIBLE_TRACKS.find((t) => t.id === id) || VISIBLE_TRACKS[0];
