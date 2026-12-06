// node tools/voice/robot.mjs  → out/robot-sintetica-*.wav: la voz de formantes en estilo robot (no usa grabaciones)
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { speak, wav, intercom, SR } from './synth.mjs';
import { g2p } from './g2p.mjs';
const DIR = dirname(fileURLToPath(import.meta.url));
const FR = process.argv.slice(2).length ? process.argv.slice(2) : ['cuatro derecha larga', 'tres izquierda se cierra', 'ojo, vacas en el camino', 'frenar, dos derecha'];
const V = (a, b, c) => [a, b, c, 3500, 4500];
const vt = { a: V(700, 1250, 2550), e: V(460, 1800, 2550), i: V(300, 2150, 2950), o: V(480, 950, 2450), u: V(330, 780, 2400) };
const base = { eq: false, vt, bw: [80, 100, 160, 250, 300], r: { cl: 18, depth: 0.06, f1: 250 }, rr: { taps: 2, cl: 15, gap: 18, depth: 0.06 },
  G: { F: [380, 1450, 1900, 3300, 4300], A: 0.45, noise: 0.25, nf: 1600 }, k: { f: 1800, bw: 600, amp: 0.8, vot: 0.3, votEnd: 0.35, d: 80, rel: 0.6, hi: 3800, hiAmp: 0.6 },
  wF: [400, 1250, 2350, 3400, 4300], wD: 32 };
const STYLES = {
  'robot-sintetica-1-plana': { ...base, flat: true, excite: 0, f0: 120 },             // un solo tono
  'robot-sintetica-2-golpe': { ...base, flat: true, excite: 0.35, f0: 118 },          // tono plano con un golpecito en la tónica
};
const gap = new Float32Array(Math.round(SR * 0.9));
for (const [name, o] of Object.entries(STYLES)) {
  for (const radio of [false, true]) {
    const parts = FR.map((f, i) => { const x = speak(g2p(f), { seed: i + 3, ...o }); return radio ? intercom(x, i + 7) : x; });
    const all = new Float32Array(parts.reduce((a, p) => a + p.length + gap.length, 0)); let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length + gap.length; }
    wav(join(DIR, 'out', `${name}${radio ? '-radio' : ''}.wav`), all);
  }
}
