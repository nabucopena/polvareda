import { smoothstep } from './noise.js';

// Zonas del mapa, repartidas alrededor del centro (la pista da la vuelta y pasa por todas):
// 0 dunas (este, largada) · 1 cañón rojo (sur) · 2 monte con arbustos (oeste) · 3 salar (norte)
export const DUNAS = 0, CANON = 1, MONTE = 2, SALAR = 3;
const CENTERS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

export function makeBiomeWeights(noise) {
  return function weights(x, z, out) {
    const a = Math.atan2(z, x) + noise(x * 0.004 + 50, z * 0.004 - 20) * 0.45;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      let d = a - CENTERS[k];
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const w = smoothstep(1.0, 0.55, Math.abs(d));
      out[k] = w;
      sum += w;
    }
    for (let k = 0; k < 4; k++) out[k] /= sum || 1;
    return out;
  };
}

/** Altura natural mezclando las zonas. forTrack=true omite las mesetas del cañón
 *  (así la pista pasa por el fondo y las mesetas quedan como paredes a los costados). */
export function makeBaseHeight(noise, biomeW) {
  const w = new Float32Array(4);
  const dunas = (x, z) => {
    let h = noise(x * 0.0035, z * 0.0035) * 26;
    h += noise(x * 0.009 + 13.1, z * 0.009 - 7.7) * 9;
    const r = 1 - Math.abs(noise(x * 0.016 - 3.3, z * 0.011 + 8.1));
    return h + r * r * 7 + noise(x * 0.06, z * 0.06) * 0.8;
  };
  const canon = (x, z, forTrack) => {
    let h = noise(x * 0.0035 + 7, z * 0.0035) * 12 + noise(x * 0.05, z * 0.05) * 1.0;
    if (!forTrack) {
      const m = noise(x * 0.0075 + 21.3, z * 0.0075 - 4.1);
      h += smoothstep(0.02, 0.1, m) * 24 + smoothstep(0.28, 0.34, m) * 16;
    }
    return h;
  };
  const monte = (x, z) =>
    noise(x * 0.005 + 3, z * 0.005 + 9) * 15 + noise(x * 0.02 - 5, z * 0.02) * 3.5 + noise(x * 0.09, z * 0.09) * 0.5;
  const salar = (x, z) => noise(x * 0.003 - 8, z * 0.003) * 5 - 3 + noise(x * 0.04, z * 0.04) * 0.25;

  return (x, z, forTrack = false) => {
    biomeW(x, z, w);
    let h = 0;
    if (w[0] > 0) h += w[0] * dunas(x, z);
    if (w[1] > 0) h += w[1] * canon(x, z, forTrack);
    if (w[2] > 0) h += w[2] * monte(x, z);
    if (w[3] > 0) h += w[3] * salar(x, z);
    return h;
  };
}
