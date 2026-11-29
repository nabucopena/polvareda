import { buildDesert } from './desert.js';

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
      const [{ buildCuesta }, data] = await Promise.all([import('./cuesta.js'), import('../tracks/cuesta.json')]);
      return buildCuesta(data.default || data);
    },
  },
];

export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
