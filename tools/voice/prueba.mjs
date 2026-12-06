// node tools/voice/prueba.mjs "frase"  → out/prueba-A.wav, B, C (variantes para comparar)
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { speak, wav } from './synth.mjs';
import { g2p } from './g2p.mjs';
const DIR = dirname(fileURLToPath(import.meta.url));
const ph = g2p(process.argv.slice(2).join(' ') || 'cuatro derecha larga');
console.log(ph);
// vocales de hombre adulto castellano (medidas de manual), F4/F5 normales
const V = (a, b, c) => [a, b, c, 3500, 4500];
// vocales: mitad las de manual, mitad las medidas en tu voz (sólo las medidas quedan muy apagadas: hablabas rápido)
const mix = (m, t) => m.map((f, i) => Math.round(i < 2 ? (f + t[i]) / 2 : f));
const vt = {
  a: mix([700, 1250, 2550, 3500, 4500], [645, 1380]), e: mix([450, 1850, 2550, 3500, 4500], [510, 1596]),
  i: mix([290, 2200, 2950, 3500, 4500], [350, 1861]), o: mix([460, 900, 2450, 3500, 4500], [522, 1151]),
  u: mix([310, 760, 2400, 3500, 4500], [380, 897]),
};
const base = { eq: false, vt, bw: [80, 100, 160, 250, 300] };
const rA = { cl: 18, depth: 0.06, f1: 250 };
const Gv = { F: [380, 1450, 1900, 3300, 4300], A: 0.45, noise: 0.25, nf: 1600 }; // g suave "de atrás"
const variants = {
  1: { ...base, r: rA, rr: { taps: 2, cl: 15, gap: 18, depth: 0.06 }, G: Gv },
};
const parts = Object.values(variants).map((o) => speak(ph, { seed: 5, ...o }));
const gap = new Float32Array(Math.round(0.9 * 22050));
const all = new Float32Array(parts.reduce((a, p) => a + p.length + gap.length, 0));
let at = 0; for (const p of parts) { all.set(p, at); at += p.length + gap.length; }
wav(join(DIR, 'out', 'cuatro-derecha-v4.wav'), all);
