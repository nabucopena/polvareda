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
  {
    id: 'cuesta',
    name: 'Cuesta del Obispo (Salta)',
    desc: '23,7 km de bajada por la RP33 · tramo real, una pasada',
    load: async () => {
      const [{ buildCuesta }, mod, pixels] = await Promise.all([import('./cuesta.js'), import('../tracks/cuesta.json'), loadPixels(cuestaSatUrl)]);
      const data = mod.default || mod;
      data._satPixels = pixels && data.sat ? { ...data.sat, data: pixels } : null;
      return buildCuesta(data);
    },
  },
];

export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
