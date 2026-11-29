import { buildDesert } from './desert.js';
import cuestaSatUrl from '../tracks/cuesta-sat.jpg';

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
      return cuestaSegment(base, id, name, kmA, Math.min(b, total));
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

export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
