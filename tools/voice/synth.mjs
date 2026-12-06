// Voz del copiloto armada de cero: síntesis por formantes (como funciona la garganta).
//   fuente: pulsos de las cuerdas vocales (modelo de Rosenberg) + ruido del aire
//   filtro: resonadores en cascada (F1…F5) que se mueven de un sonido al otro (coarticulación)
//   consonantes: ruido filtrado según el lugar (s, sh, f, j), oclusivas con cierre + explosión
// Los valores de formantes y duraciones son los medidos en grabaciones de castellano (hombre adulto),
// con rasgos rioplatenses: "ll/y" como "sh" (horquilla = "orkisha"), la s antes de consonante
// aspirada ("cresta" = "crehta"), seseo, y las b/d/g suaves entre vocales.
//
// Uso: node tools/voice/synth.mjs  → escribe tools/voice/out/*.wav

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SR = 22050;
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');

// ---------- Inventario ----------
// F: formantes (Hz), A: amplitud de la voz, N: ruido {f, bw, a} (fricción), d: duración base (ms)
// (modelado sobre la grabación del usuario: F3 ~2300–2400, F4 marcado en ~3800 Hz, voz más grave en F2)
const V = (f1, f2, f3, d = 75) => ({ kind: 'v', F: [f1, f2, f3, 3800, 4600], A: 1, d });
const PH = {
  a: V(750, 1300, 2350), e: V(470, 1750, 2450), i: V(310, 2080, 2700, 65), o: V(500, 950, 2350), u: V(340, 820, 2300, 65),
  j: { kind: 'g', F: [300, 2200, 2900, 3400, 4300], A: 0.75, d: 36 }, // i corta ("cierra", "izquierda")
  w: { kind: 'g', F: [330, 700, 2300, 3400, 4300], A: 0.9, d: 48 }, // u corta ("cuatro")
  // nasales: la boca cerrada deja una resonancia grave (~250 Hz) y un "cero" que se come una banda
  // (m ~1000 Hz, n ~1800, ng ~3000): sin el cero suenan a l
  m: { kind: 'n', F: [250, 1050, 2200, 3300, 4300], A: 0.4, Z: 1000, d: 60 },
  n: { kind: 'n', F: [250, 1550, 2500, 3300, 4300], A: 0.4, Z: 1800, d: 60 },
  N: { kind: 'n', F: [250, 1900, 2300, 3300, 4300], A: 0.4, Z: 2900, d: 55 }, // n antes de k/g ("cinco", "cincuenta")
  l: { kind: 'l', F: [360, 1250, 2750, 3400, 4300], A: 0.5, d: 55 },
  r: { kind: 'r', F: [480, 1530, 2400, 3300, 4300], A: 0.25, d: 30 }, // medido en tu voz: 30 ms, la energía baja ~11 dB (no se corta) // vibrante simple: la lengua toca el paladar ~18 ms y corta la voz
  R: { kind: 'R', F: [420, 1450, 1800, 3300, 4300], A: 0.5, d: 100 }, // múltiple ("cierra"): tres toques
  B: { kind: 'l', F: [420, 1000, 2250, 3300, 4300], A: 0.5, d: 40 }, // b suave
  D: { kind: 'l', F: [420, 1500, 2550, 3300, 4300], A: 0.5, d: 30 }, // tu voz: 30 ms, baja ~6 dB // d suave ("izquierda", "seguida")
  G: { kind: 'l', F: [420, 1200, 2300, 3300, 4300], A: 0.62, d: 40 }, // en tu voz casi una vocal: baja sólo ~4 dB // g suave ("larga", "seguida")
  s: { kind: 'f', N: [{ f: 6200, bw: 2200, a: 1 }], A: 0, d: 85 },
  h: { kind: 'h', A: 0, d: 55 }, // s aspirada (soplo con la forma de la vocal de antes)
  S: { kind: 'f', N: [{ f: 3000, bw: 1300, a: 1 }, { f: 5200, bw: 1800, a: 0.45 }], A: 0, d: 95 }, // sh
  f: { kind: 'f', N: [{ f: 4500, bw: 6000, a: 0.25 }], A: 0, d: 85 },
  x: { kind: 'f', N: [{ f: 1300, bw: 900, a: 1.4 }, { f: 2600, bw: 1400, a: 0.9 }], A: 0, d: 105 }, // j de "ojo": soplo fuerte raspando atrás
  p: { kind: 's', burst: { f: 900, bw: 1500 }, locus: 800, d: 65 },
  t: { kind: 's', burst: { f: 4200, bw: 2500 }, locus: 1750, d: 52 }, // la t castellana es suave: explosión chica, sin soplo
  k: { kind: 's', burst: { f: 2200, bw: 500 }, locus: null, d: 80, strong: true, vot: 0.3 }, // explosión compacta y fuerte, un poco de soplo
  b: { kind: 'sv', burst: { f: 900, bw: 1500 }, locus: 800, d: 55 },
  d: { kind: 'sv', burst: { f: 4000, bw: 2500 }, locus: 1700, d: 50 },
  g: { kind: 'sv', burst: { f: 2000, bw: 1200 }, locus: null, d: 55 },
  C: { kind: 'C', d: 105 }, // ch = t + sh
  ',': { kind: 'p', d: 380 }, // pausa de coma (en la grabación: 0,2–0,45 s)
  '.': { kind: 'p', d: 620 }, // fin de oración (0,6–0,9 s)
  '|': { kind: 'p', d: 0 },
};
const BW = [100, 120, 150, 170, 300]; // F1/F2 más anchos: con 70–95 Hz zumban (otra parte de lo gangoso) // F4 angosto: el brillo de la voz grabada

// ---------- Planificación: fonemas → segmentos con objetivos ----------
/** texto: fonemas separados por espacios; ' antes de la vocal tónica; , pausa. */
function plan(text, o = {}) {
  const rate = o.rate ?? 1.12; // la voz grabada: ~6 sílabas por segundo, sin apuro
  const toks = text.trim().split(/\s+/).map((t, i, A) => (t === 'n' && /^[kg]$/.test(A[i + 1]) ? 'N' : t));
  const segs = [];
  for (let i = 0; i < toks.length; i++) {
    let t = toks[i], stress = false;
    if (t[0] === "'") { stress = true; t = t.slice(1); }
    let p = PH[t];
    if (!p) throw new Error('fonema desconocido: ' + t);
    let d = p.d * rate;
    if (t === 'k' && o.k?.d) d = o.k.d;
    if (t === 'w' && o.wD) d = o.wD;
    if (t === 'w' && o.wF) p = { ...p, F: o.wF };
    if (t === 'R' && o.rr) d = 6 + o.rr.taps * (o.rr.cl + o.rr.gap) + 8; // tantos toques como pida
    if (stress) d *= p.kind === 'v' ? (o.stressV ?? 1.3) : 1.05; // porteño: la tónica se estira mucho
    if (toks[i - 1] === '|' && p.kind !== 'v') d *= 1.25; // consonante de principio de palabra, un poco más larga: se oye dónde empieza cada palabra
    const coda = p.kind === 'r' && toks[i + 1] && !/^'?[aeiouj w]$/.test(toks[i + 1]) && toks[i + 1] !== ',';
    const clus = p.kind === 'r' && i > 0 && /^[ptkbdgf]$/.test(toks[i - 1]);
    if (coda) d *= 1.7;
    if (clus) d *= 1.05; // r en grupo ("tro"): toque con una vocalita muy corta antes // r en grupo ("cresta", "tres"): una vocalita antes del toque ("kᵊresta"), como se dice de verdad // r antes de consonante: toque y una vocalita después ("hor-quilla" → "horᵊquilla")
    // la última vocal de la frase se alarga un poco (final de grupo)
    const restV = toks.slice(i + 1).findIndex((x) => /^'?[aeiou]$/.test(x)) < 0;
    // final de grupo (antes de una pausa o del final): la última sílaba se alarga
    const nextPause = toks.slice(i + 1).findIndex((x) => x === ',' || x === '.');
    const lastV = toks.slice(i + 1, nextPause < 0 ? undefined : i + 1 + nextPause).every((x) => !/^'?[aeiou]$/.test(x));
    if (p.kind === 'v' && (restV || lastV)) d *= stress ? 1.25 : 1.05; // la última sílaba tónica algo más larga; la átona final, corta y firme
    segs.push({ t, p, d: d / 1000, stress, coda, clus, final: p.kind === 'v' && (restV || lastV) });
  }
  return segs;
}

// ---------- Filtros ----------
class Reso {
  constructor() { this.y1 = 0; this.y2 = 0; }
  run(x, f, bw) {
    const T = 1 / SR, C = -Math.exp(-2 * Math.PI * bw * T), B = 2 * Math.exp(-Math.PI * bw * T) * Math.cos(2 * Math.PI * f * T), A = 1 - B - C;
    const y = A * x + B * this.y1 + C * this.y2;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
/** Pasa-banda (ganancia 1 en el centro, nada en los graves): para el ruido de las consonantes. */
/** Anti-resonador (cero): se come una banda (el "cero" nasal). */
class Anti {
  constructor() { this.x1 = 0; this.x2 = 0; }
  run(x, f, bw) {
    const T = 1 / SR, C = -Math.exp(-2 * Math.PI * bw * T), B = 2 * Math.exp(-Math.PI * bw * T) * Math.cos(2 * Math.PI * f * T), A = 1 - B - C;
    const y = (x - B * this.x1 - C * this.x2) / A;
    this.x2 = this.x1; this.x1 = x;
    return y;
  }
}
class BP {
  constructor() { this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0; }
  run(x, f, bw) {
    const w = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, al = Math.sin(w) * Math.sinh(Math.log(2) / 2 * (bw / f) * w / Math.sin(w)), c = Math.cos(w), a0 = 1 + al;
    const y = (al * x - al * this.x2 + 2 * c * this.y1 - (1 - al) * this.y2) / a0;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1; }

// ---------- Render ----------
export function speak(text, o = {}) {
  const segs = plan(text, o);
  const total = segs.reduce((a, s) => a + s.d, 0) + 0.12;
  const n = Math.ceil(total * SR);
  const out = new Float32Array(n);
  const noise = rng(o.seed ?? 7);
  // líneas de tiempo: para cada muestra, objetivos de formantes, amplitud de voz, ruido, F0
  const F = [0, 1, 2, 3, 4].map(() => new Float32Array(n));
  const Av = new Float32Array(n), An = new Float32Array(n), Ah = new Float32Array(n), Ab = new Float32Array(n);
  const Nf = [new Float32Array(n), new Float32Array(n)], Nb = [new Float32Array(n), new Float32Array(n)], Na = [new Float32Array(n), new Float32Array(n)];
  const Bf = new Float32Array(n), Bb = new Float32Array(n), F0 = new Float32Array(n), Zf = new Float32Array(n).fill(1500), Zk = new Float32Array(n);
  let pos = 0;
  let lastF = PH.e.F.slice();
  const vowelF = (k) => { for (let j = k; j < segs.length; j++) if (segs[j].p.F && (segs[j].p.kind === 'v' || segs[j].p.kind === 'g')) return segs[j].p.F; return PH.a.F; }; // (la u de "cue" cuenta: la k se pone redonda)
  // entonación: baja de a poco en la frase, sube en las tónicas, se reinicia en las comas
  const f0base = o.f0 ?? 118; // piso de la voz grabada (las tónicas suben de ahí a 200–230) // la grabación: mediana 149 Hz, de 104 a 218
  let phraseStart = 0;
  const stressAt = [];
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k], p = s.p, i0 = Math.round(pos * SR), i1 = Math.min(n, Math.round((pos + s.d) * SR));
    if (s.stress) stressAt.push({ at: (pos + s.d * 0.85) * SR, k, t0: pos * SR, d: s.d * SR }); // pico al final de la vocal tónica (porteño: subida tardía)
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / Math.max(1, i1 - i0);
      let tgt = (o.vt && o.vt[s.t]) || (o.G && s.t === 'G' && o.G.F) || p.F || lastF;
      if (p.kind === 'g' && segs[k + 1]?.p.kind === 'v') { // semivocal antes de vocal: no se queda quieta, va derecho a la vocal ("cua" de un tirón)
        const nx = segs[k + 1], nf = (o.vt && o.vt[nx.t]) || nx.p.F;
        tgt = tgt.map((f, q) => f + (nf[q] - f) * Math.min(1, u * 1.1));
      }
      if (p.kind === 's' || p.kind === 'sv' || p.kind === 'C') {
        // cierre: los formantes van hacia el "locus" del lugar de articulación
        const nv = vowelF(k + 1);
        const l2 = p.locus ?? (nv[1] > 1600 ? 2300 : 1650);
        // velares: F2 y F3 se juntan ("pinza velar"), es lo que distingue la k de la t
        tgt = [250, l2, p.locus == null ? l2 + 300 : nv[2], 3300, 4300];
      }
      for (let f = 0; f < 5; f++) F[f][i] = tgt[f];
      if (p.Z) { Zf[i] = p.Z; Zk[i] = 1; }
      if (p.kind === 'v' || p.kind === 'g' || p.kind === 'n' || p.kind === 'l') Av[i] = p.A * (s.stress ? 1.15 : 1) * (s.final && !s.stress ? 1 - 0.7 * Math.max(0, u - 0.4) / 0.6 : 1);
      else if (p.kind === 'r' && o.r) {
        // toque: un cierre corto y brusco (la lengua golpea una vez) + una vocalita pegada ("tᵊro", "larᵃga")
        const T = s.d, cl = o.r.cl / 1000, tt = u * T;
        const c0 = s.clus ? T - cl - 0.006 : s.coda ? 0.008 : (T - cl) / 2;
        let inCl = tt >= c0 && tt < c0 + cl;
        if (o.r.taps === 2 && s.coda) inCl = (tt >= 0.006 && tt < 0.006 + cl) || (tt >= 0.006 + cl + 0.018 && tt < 0.006 + 2 * cl + 0.018);
        if (o.r.approx) { inCl = false; const z = Math.sin(Math.PI * u); Av[i] = 0.72 - 0.35 * z; tgt = lastF.slice(); tgt[0] = lastF[0] - 200 * z; tgt[2] = lastF[2] - 600 * z; for (let f = 0; f < 5; f++) F[f][i] = tgt[f]; }
        if (!o.r.approx) {
          Av[i] = inCl ? o.r.depth : 0.72;
          if (inCl) { tgt = tgt.slice(); tgt[0] = o.r.f1 ?? tgt[0]; }
          else { const nb = s.clus ? vowelF(k + 1) : s.coda ? lastF : tt < c0 ? lastF : vowelF(k + 1); tgt = nb; }
          for (let f = 0; f < 5; f++) F[f][i] = tgt[f];
        }
        if (inCl && o.r.click && tt > c0 + cl - 0.004) { Bf[i] = 3500; Bb[i] = 2500; Ab[i] = o.r.click; }
      }
      else if (p.kind === 'r') Av[i] = s.coda ? (u < 0.4 ? 0.7 : u < 0.72 ? 0.25 : 0.6) : s.clus ? (u < 0.35 ? 0.5 : u < 0.68 ? 0.25 : 0.7) : (u < 0.3 || u > 0.7 ? 0.75 : 0.25); // toque: ~11 dB abajo, como en tu voz
      else if (p.kind === 'r_viejo') Av[i] = s.clus ? (u < 0.4 ? 0.5 : u < 0.72 ? 0.03 : 0.7) : s.coda ? (u < 0.15 || u > 0.5 ? 0.6 : 0.03) : (u < 0.22 || u > 0.78 ? 0.7 : 0.03);
      else if (p.kind === 'R' && o.rr) {
        // r fuerte: varios toques bruscos con voz entre medio ("rr" de "cierra", "larga")
        const tt = u * s.d, per = (o.rr.cl + o.rr.gap) / 1000, j = Math.floor((tt - 0.006) / per), ph = (tt - 0.006) - j * per;
        const inCl = tt >= 0.006 && j < o.rr.taps && ph < o.rr.cl / 1000;
        Av[i] = inCl ? o.rr.depth : 0.6;
        const t2 = lastF.slice(); if (inCl) t2[0] = 260; t2[2] = Math.min(t2[2], 2300);
        for (let f = 0; f < 5; f++) F[f][i] = t2[f];
      }
      else if (p.kind === 'R') Av[i] = (u * 3.4) % 1 < 0.45 ? 0.03 : 0.7; // tres toques de ~13 ms con voz entre medio
      else if (p.kind === 'sv') Av[i] = u < 0.8 ? 0.06 : 0; // barra de sonoridad en el cierre
      else Av[i] = 0;
      if (p.kind === 'f' || (p.kind === 'C' && u > 0.38)) {
        const N = p.kind === 'C' ? PH.S.N : p.N;
        const env = Math.min(1, u * 6, (1 - u) * 6);
        for (let q = 0; q < 2; q++) { const z = N[q]; Nf[q][i] = z ? z.f : 1000; Nb[q][i] = z ? z.bw : 100; Na[q][i] = z ? z.a * env * 0.32 : 0; }
      }
      if (s.t === 'G' && o.G) { Av[i] = o.G.A; if (o.G.noise) { Nf[0][i] = o.G.nf ?? 1500; Nb[0][i] = 900; Na[0][i] = o.G.noise * Math.min(1, u * 5, (1 - u) * 5); } }
      if (p.kind === 'h') { Ah[i] = 0.5 * Math.min(1, u * 5, (1 - u) * 4); }
      // explosión de las oclusivas al final del cierre + un poquito de soplo (en castellano casi nada)
      if ((p.kind === 's' || p.kind === 'sv' || (p.kind === 'C' && u < 0.38))) {
        const uu = p.kind === 'C' ? u / 0.38 : u;
        const burst = p.kind === 'C' ? PH.t.burst : p.burst;
        const nv = vowelF(k + 1);
        if (o.k && s.t === 'k') {
          // k: cierre, explosión compacta y un soplo corto que pasa por la "pinza" velar (F2 y F3 juntos)
          const rel = o.k.rel ?? 0.6;
          if (uu > rel) { const z = uu - rel; Bf[i] = o.k.f; Bb[i] = o.k.bw; Ab[i] = o.k.amp * Math.exp(-z * (o.k.decay ?? 12)) * (o.k.double && z > 0.08 && z < 0.12 ? 0.3 : 1); Ah[i] = o.k.vot * Math.min(1, z * 20) * (z > (o.k.votEnd ?? 1) ? 0 : 1); if (o.k.hi && z * s.d < 0.014) { Nf[1][i] = o.k.hi; Nb[1][i] = 1200; Na[1][i] = o.k.hiAmp ?? 0.5; } }
        } else if (uu > 0.82) { Bf[i] = p.locus === null ? (nv[1] > 1600 ? 2700 : 1750) : burst.f; Bb[i] = burst.bw; Ab[i] = (p.kind === 'sv' ? 0.18 : p.strong ? 0.9 : 0.45) * Math.exp(-(uu - 0.82) * (p.strong ? 9 : 30)); }
        if (p.kind === 's' && !(o.k && s.t === 'k') && uu > 1 - 0.1 * (p.vot ? 3 : 1)) Ah[i] = 0.25 + (p.vot || 0);
      }
      if (p.kind === 'p' && p.d === 0) { /* nada */ }
      // F0
      const tPh = (i / SR - phraseStart);
      F0[i] = o.flat ? f0base : f0base * (1.18 - 0.22 * Math.min(1, tPh / 1.6)); // baja de a poco a lo largo de la frase
    }
    if (p.kind === 'p' && s.d > 0) phraseStart = pos + s.d;
    if (p.F) lastF = p.F;
    pos += s.d;
  }
  // acentos: una loma de F0 en cada tónica (y un poco más de fuerza en la primera: "¡cuatro!")
  // acentos: cada tónica sube fuerte y vuelve a bajar (forma medida en la grabación: el pico ~1,6 veces el
  // piso y a ±80 ms ya bajó a 0,6). La última tónica antes de una pausa sube menos y cae: así cierra la frase.
  // entonación de frase afirmativa: arranca arriba y va bajando; cada tónica sube desde el principio de su
  // sílaba con el pico al final de la vocal (el "arrastre" porteño); la última tónica de cada grupo (el núcleo)
  // tiene el pico al principio de la vocal y de ahí cae hasta abajo: así se cierra la frase.
  const pauseAfter = (k) => { for (let j = k + 1; j < segs.length; j++) { if (segs[j].p.kind === 'p' && segs[j].d > 0) return true; if (segs[j].stress) return false; } return true; };
  const groupEnd = (k) => { let t = 0; for (let j = 0; j < segs.length; j++) { t += segs[j].d; if (j >= k && ((segs[j].p.kind === 'p' && segs[j].d > 0) || j === segs.length - 1)) return (t - (segs[j].p.kind === 'p' ? segs[j].d : 0)) * SR; } return n; };
  for (let a = 0; a < stressAt.length; a++) {
    const { k, t0, d } = stressAt[a], last = pauseAfter(k);
    if (!last) {
      const c = t0 + d * 0.8, w = 0.075 * SR, h = (a === 0 ? 0.42 : 0.32) * (o.excite ?? 1);
      for (let i = Math.max(0, Math.floor(c - 3 * w)); i < Math.min(n, c + 3 * w); i++) { const z = (i - c) / w; F0[i] *= 1 + h * Math.exp(-z * z * (z > 0 ? 1.6 : 1)); }
    } else {
      const c = t0 + d * 0.25, e = groupEnd(k), w = 0.07 * SR, h = 0.3 * (o.excite ?? 1);
      for (let i = Math.max(0, Math.floor(c - 3 * w)); i < Math.min(n, e + 0.05 * SR); i++) {
        if (i < c) { const z = (i - c) / w; F0[i] *= 1 + h * Math.exp(-z * z); }
        else { const u = Math.min(1, (i - c) / Math.max(1, e - c)); F0[i] *= (1 + h * (1 - u)) * (1 - 0.22 * u); } // cae hasta ~20 % abajo del piso
      }
    }
  }
  // suavizar los objetivos (los órganos no saltan: ~18 ms para los formantes, ~6 ms para amplitudes)
  const smooth = (arr, ms) => { const k = 1 - Math.exp(-1 / (SR * ms / 1000)); let y = arr[0]; for (let i = 0; i < n; i++) { y += (arr[i] - y) * k; arr[i] = y; } };
  for (let f = 0; f < 5; f++) smooth(F[f], f < 2 ? 22 : 30);
  smooth(Av, 2.5); smooth(Ah, 5); smooth(F0, 25); smooth(Zk, 8); smooth(Zf, 15);
  for (let q = 0; q < 2; q++) { smooth(Na[q], 4); smooth(Nf[q], 10); }
  // síntesis
  const Az = new Anti();
  const R = [0, 1, 2, 3, 4].map(() => new Reso()), Rn = [new BP(), new BP()], Rb = new BP(), Rh = [0, 1, 2].map(() => new Reso());
  let ph = 0, per = 1 / F0[0], jit = 0, shim = 1, prevG = 0, prevSrc = 0;
  for (let i = 0; i < n; i++) {
    // pulso glótico de Rosenberg (abre 40 %, cierra 16 % del período)
    ph += 1 / SR;
    if (ph >= per) { ph -= per; jit = noise() * 0.006; shim = 1 + noise() * 0.04; per = 1 / (F0[i] * (1 + jit)); }
    const x = ph / per, To = 0.45, Tc = 0.07; // cierre corto y brusco: da los agudos (con cierre suave la voz queda tapada, gangosa)
    const g = x < To ? 0.5 * (1 - Math.cos(Math.PI * x / To)) : x < To + Tc ? Math.cos((Math.PI / 2) * (x - To) / Tc) : 0;
    const dg = (g - prevG) * 18; prevG = g; // derivada: incluye la radiación de los labios
    let src = dg * Av[i] * shim + noise() * 0.02 * g * Av[i]; // con un poco de aire en la voz
    let y = src - 0.9 * prevSrc; prevSrc = src; // énfasis de agudos (+6 dB por octava)
    for (let f = 0; f < 5; f++) y = R[f].run(y, F[f][i], (o.bw || BW)[f] * (f === 0 && Av[i] < 0.4 && Zk[i] < 0.5 ? 1.8 : 1));
    if (Zk[i] > 0.01) { const z = Az.run(y, Zf[i], 200); y = y * (1 - Zk[i]) + z * Zk[i] * 0.5; }
    // fricción
    let fr = 0;
    for (let q = 0; q < 2; q++) if (Na[q][i] > 1e-4) fr += Rn[q].run(noise() * Na[q][i], Nf[q][i], Nb[q][i]);
    // aspiración (h): ruido por los formantes de la vocal
    let as = 0;
    if (Ah[i] > 1e-4) { as = noise() * Ah[i] * 0.5; for (let f = 0; f < 3; f++) as = Rh[f].run(as, F[f][i], BW[f] * 2.5); }
    const bu = Ab[i] > 1e-4 ? Rb.run(noise() * Ab[i], Bf[i], Bb[i]) : 0;
    out[i] = y * 0.9 + fr * 2.2 + as * 6 + bu * 2.5;
  }
  if (o.info) { // para el armado con unidades: dónde cae cada fonema y la entonación
    let t = 0;
    o.info.segs = segs.map((sg) => { const r = { ph: sg.t, stress: sg.stress, t0: t, t1: t + sg.d }; t += sg.d; return r; });
    o.info.f0 = F0; o.info.sr = SR;
  }
  return normalize(o.eq === false ? tilt(out) : timbre(out));
}

// Timbre igualado a la voz grabada: corrección por bandas de tercio de octava (dB), medida comparando el
// espectro promedio de la grabación del usuario con el de esta voz (tools/voice/ltas.mjs). Sin esto
// sobran graves (200–300 Hz) y medios y falta brillo en 4 kHz: suena gangosa.
export const EQ = { 125: -15, 160: -11, 200: -13, 250: -10, 315: -3, 400: 0, 500: 1, 630: -9, 800: -10, 1000: -6, 1250: -7, 1600: -4, 2000: -15, 2500: -15, 3150: -11, 4000: 4, 5000: -6, 6300: -9 };
function timbre(x) {
  const y = Float64Array.from(x);
  for (const [fc, g] of Object.entries(EQ)) {
    if (!g) continue;
    // ecualizador de picos (RBJ), Q de tercio de octava
    const A = 10 ** (g / 40), w = 2 * Math.PI * fc / SR, al = Math.sin(w) / (2 * 4.3), c = Math.cos(w);
    const b0 = 1 + al * A, b1 = -2 * c, b2 = 1 - al * A, a0 = 1 + al / A, a1 = -2 * c, a2 = 1 - al / A;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < y.length; i++) { const v = y[i]; const o = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
  }
  return Float32Array.from(y);
}

/** En vez del ecualizador medido: sólo una caída suave de los agudos (una voz real pierde ~6 dB por octava arriba de 1 kHz). */
function tilt(x) { const y = new Float32Array(x.length); let a = 0, h = 0; for (let i = 0; i < x.length; i++) { a += (x[i] - a) * 0.35; h += (a - h) * 0.004; y[i] = a - h; } return y; }

function normalize(x, peak = 0.9) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  return x;
}

/** Intercomunicador de casco: banda de teléfono, un poco saturado y comprimido, con soplido de fondo. */
export function intercom(x, seed = 3) {
  const y = new Float32Array(x.length), nz = rng(seed);
  // pasa-altos 320 Hz y pasa-bajos 3400 Hz (dos polos cada uno)
  const biq = (f, type) => { const w = 2 * Math.PI * f / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * 0.707); let b0, b1, b2; if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } const a0 = 1 + al; return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0, x1: 0, x2: 0, y1: 0, y2: 0 }; };
  const run = (q, v) => { const o = q.b0 * v + q.b1 * q.x1 + q.b2 * q.x2 - q.a1 * q.y1 - q.a2 * q.y2; q.x2 = q.x1; q.x1 = v; q.y2 = q.y1; q.y1 = o; return o; };
  const hp = [biq(320, 'hp'), biq(320, 'hp')], lp = [biq(3400, 'lp'), biq(3400, 'lp')];
  let env = 0;
  for (let i = 0; i < x.length; i++) {
    let v = x[i];
    for (const q of hp) v = run(q, v);
    for (const q of lp) v = run(q, v);
    env = Math.max(Math.abs(v), env * 0.9995);
    v = v / (0.25 + env * 0.75); // compresor sencillo
    v = Math.tanh(v * 1.8) / Math.tanh(1.8);
    y[i] = v * 0.8 + nz() * 0.012;
  }
  return normalize(y, 0.85);
}

export function wav(path, x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, b);
}

const join2 = (parts, gap = 0.7) => {
  const sil = new Float32Array(Math.round(gap * SR));
  const L = parts.reduce((a, p) => a + p.length + sil.length, 0);
  const o = new Float32Array(L);
  let k = 0;
  for (const p of parts) { o.set(p, k); k += p.length + sil.length; }
  return o;
};

// ---------- Prueba ----------
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const PHRASES_OLD = [
    ['cuatro derecha larga', "k w 'a t r o D e r 'e C a l 'a r G a"],
    ['tres izquierda, se cierra', "t r 'e s i h k j 'e r D a , s e s j 'e R a"],
    ['horquilla derecha', "o r k 'i S a D e r 'e C a"],
    ['cresta, ciento cincuenta, cinco izquierda', "k r 'e h t a , s j 'e n t o s i n k w 'e n t a , s 'i n k o i h k j 'e r D a"],
    ['¡ojo, vacas en el camino!', "'o x o , b 'a k a s e n e l k a m 'i n o"],
  ];
  const { PHRASES } = await import('./phrases.mjs');
  const clean = PHRASES.slice(0, 5).map(([, p], k) => speak(p, { seed: k + 1 }));
  wav(join(OUT, 'copiloto-limpia.wav'), join2(clean));
  wav(join(OUT, 'copiloto-casco.wav'), join2(clean.map((c, k) => intercom(c, k + 9))));
  console.log('listo:', PHRASES.map((p) => p[0]).join(' · '));
}
