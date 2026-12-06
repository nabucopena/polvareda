// Voz armada con los sonidos del usuario (síntesis por unidades, como las voces de los 90).
//
//  build(): para cada grabación con su transcripción, la voz de formantes (synth.mjs) dice el mismo
//           texto sabiendo dónde cae cada fonema; se comparan las dos cuadro a cuadro (MFCC + DTW) y así
//           se sabe dónde está cada fonema en la grabación. Cada fonema grabado es una "unidad", con el
//           fonema de antes y el de después, si es tónico y su F0. Se marcan los pulsos de la voz (uno por
//           período) para poder cambiarle el tono sin cambiar el timbre.
//  say():   texto → fonemas → entonación y duraciones (las de synth.mjs) → se eligen las unidades que mejor
//           calzan (mismo contexto, que peguen bien, mejor si venían seguidas en la grabación) → se pegan
//           con TD-PSOLA al tono y la duración pedidos.
//
// node tools/voice/units.mjs build
// node tools/voice/units.mjs "texto"

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { speak, wav, intercom, SR } from './synth.mjs';
import { g2p } from './g2p.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const HOP = 220, WIN = 551; // 10 ms, 25 ms

// grabaciones del usuario con lo que dice (transcripto por él)
export const SOURCES = [
  // tramos entre pausas, cada uno con lo que dice (confirmado pasando cada tramo por el reconocedor)
  { wav: 'rec/voz.wav', t0: 0.70, t1: 2.75, text: 'Ah, ¿el que no levantaba la pata del acelerador? Claro.' },
  { wav: 'rec/voz.wav', t0: 3.55, t1: 5.65, text: 'Vos venís y no sabés qué hay del otro lado.' },
  { wav: 'rec/voz.wav', t0: 6.80, t1: 9.10, text: 'Y todos levantan y miran a ver qué hay.' },
  { wav: 'rec/voz.wav', t0: 10.05, t1: 12.25, text: 'Y el que menos levanta es el que más rápido va.' },
  { wav: 'rec/voz2.wav', t0: 1.25, t1: 4.0, text: 'Y, medidas de seguridad no había.' },
  { wav: 'rec/voz2.wav', t0: 5.35, t1: 8.2, text: 'En todas las carreras, en todos los grandes premios,' },
  { wav: 'rec/voz2.wav', t0: 8.2, t1: 10.5, text: 'este, había accidentes,' },
  { wav: 'rec/voz2.wav', t0: 10.5, t1: 15.0, text: 'y que uno preguntaba, o sea, cuando terminaba la etapa de gran premio,' },
  { wav: 'rec/voz2.wav', t0: 15.0, t1: 21.4, text: 'decía che, ¿se pegó alguno? Sí, fulano. ¿Y? Mal.' },
];

const load = (f) => { const b = readFileSync(join(DIR, f)); const n = (b.length - 44) / 2, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768; return x; };

// ---------- MFCC ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr; re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}
const NF = 1024, NMEL = 26, NC = 13;
const mel = (f) => 2595 * Math.log10(1 + f / 700), imel = (m) => 700 * (10 ** (m / 2595) - 1);
const FB = (() => { const lo = mel(80), hi = mel(7600), pts = Array.from({ length: NMEL + 2 }, (_, i) => imel(lo + (hi - lo) * i / (NMEL + 1)) * NF / SR); return Array.from({ length: NMEL }, (_, m) => (k) => (k < pts[m] || k > pts[m + 2] ? 0 : k < pts[m + 1] ? (k - pts[m]) / (pts[m + 1] - pts[m]) : (pts[m + 2] - k) / (pts[m + 2] - pts[m + 1]))); })();
const FBW = FB.map((f) => Float64Array.from({ length: NF / 2 }, (_, k) => f(k)));
export function mfcc(x) {
  const out = [];
  for (let s = 0; s + WIN < x.length; s += HOP) {
    const re = new Float64Array(NF), im = new Float64Array(NF);
    for (let i = 0; i < WIN; i++) re[i] = (x[s + i] - 0.97 * (x[s + i - 1] || 0)) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (WIN - 1)));
    fft(re, im);
    const P = new Float64Array(NF / 2); let E = 0;
    for (let k = 0; k < NF / 2; k++) { P[k] = re[k] * re[k] + im[k] * im[k]; E += P[k]; }
    const lm = FBW.map((w) => { let a = 0; for (let k = 0; k < NF / 2; k++) a += w[k] * P[k]; return Math.log(a + 1e-10); });
    const c = Array.from({ length: NC }, (_, q) => lm.reduce((a, v, m) => a + v * Math.cos(Math.PI * q * (m + 0.5) / NMEL), 0));
    c[0] = Math.log(E + 1e-10);
    out.push(c);
  }
  // normalización por archivo (voces distintas: se compara la forma, no el nivel)
  for (let q = 0; q < NC; q++) { const m = out.reduce((a, c) => a + c[q], 0) / out.length; const v = Math.sqrt(out.reduce((a, c) => a + (c[q] - m) ** 2, 0) / out.length) || 1; for (const c of out) c[q] = (c[q] - m) / v; }
  return out;
}
const dist = (a, b) => { let d = 0; for (let q = 0; q < NC; q++) d += (a[q] - b[q]) ** 2 * (q === 0 ? 0.6 : 1); return Math.sqrt(d); };

// DTW con pasos (1,1) (1,2) (2,1): ninguno de los dos puede quedarse quieto mucho tiempo
function dtw(A, B) {
  const n = A.length, m = B.length, INF = 1e18;
  const D = Array.from({ length: n }, () => new Float64Array(m).fill(INF)), P = Array.from({ length: n }, () => new Int8Array(m));
  const band = Math.max(80, Math.abs(n - m) + 80);
  for (let i = 0; i < n; i++) {
    const jc = Math.round(i * m / n);
    for (let j = Math.max(0, jc - band); j < Math.min(m, jc + band); j++) {
      const c = dist(A[i], B[j]);
      if (i === 0 && j === 0) { D[i][j] = c; continue; }
      let best = INF, bp = 0;
      if (i > 0 && j > 0 && D[i - 1][j - 1] + 2 * c < best) { best = D[i - 1][j - 1] + 2 * c; bp = 1; }
      if (i > 0 && j > 1 && D[i - 1][j - 2] + 3 * c < best) { best = D[i - 1][j - 2] + 3 * c; bp = 2; }
      if (i > 1 && j > 0 && D[i - 2][j - 1] + 3 * c < best) { best = D[i - 2][j - 1] + 3 * c; bp = 3; }
      if (i > 0 && j === 0 && D[i - 1][0] + c < best) { best = D[i - 1][0] + c; bp = 4; }
      if (j > 0 && i === 0 && D[0][j - 1] + c < best) { best = D[0][j - 1] + c; bp = 5; }
      D[i][j] = best; P[i][j] = bp;
    }
  }
  const map = new Int32Array(n).fill(-1); // para cada cuadro de A, cuadro de B
  let i = n - 1, j = m - 1;
  while (i >= 0 && j >= 0) {
    map[i] = j;
    const bp = P[i][j];
    if (bp === 1) { i--; j--; } else if (bp === 2) { i--; j -= 2; } else if (bp === 3) { map[i - 1] = j; i -= 2; j--; } else if (bp === 4) i--; else if (bp === 5) j--; else break;
  }
  for (let k = 1; k < n; k++) if (map[k] < 0) map[k] = map[k - 1];
  return map;
}

// ---------- F0 y pulsos ----------
function f0track(x) {
  const H = 110, W = 662, F = [];
  for (let s = 0; s + W < x.length; s += H) {
    let best = 0, lag = 0, e = 0;
    for (let i = 0; i < W; i++) e += x[s + i] ** 2;
    for (let L = 63; L < 315; L++) { let c = 0, p = 0, q = 0; for (let i = 0; i < W - L; i += 2) { c += x[s + i] * x[s + i + L]; p += x[s + i] ** 2; q += x[s + i + L] ** 2; } const r = c / Math.sqrt(p * q + 1e-12); if (r > best) { best = r; lag = L; } }
    F.push(best > 0.6 && e / W > 1e-6 ? SR / lag : 0);
  }
  // sacar saltos de octava sueltos
  for (let i = 2; i < F.length - 2; i++) { const nb = [F[i - 2], F[i - 1], F[i + 1], F[i + 2]].filter(Boolean).sort((a, b) => a - b); if (F[i] && nb.length >= 2) { const m = nb[nb.length >> 1]; if (F[i] > m * 1.6 || F[i] < m * 0.62) F[i] = m; } }
  return F; // cada 5 ms
}
function pitchMarks(x, F) {
  // en lo sonoro, un pulso por período en el pico de la onda; en lo sordo, cada 5 ms
  const marks = [];
  let t = 0;
  while (t < x.length - 1) {
    const f = F[Math.min(F.length - 1, Math.floor(t / 110))];
    if (!f) { marks.push({ t, v: false, T: 110 }); t += 110; continue; }
    const T = SR / f;
    let best = t, bv = -1;
    const lo = Math.floor(t + T * 0.7), hi = Math.min(x.length - 1, Math.floor(t + T * 1.3));
    const prevVoiced = marks.length && marks[marks.length - 1].v;
    if (!prevVoiced) { for (let k = Math.floor(t); k < Math.min(x.length, t + T); k++) if (x[k] > bv) { bv = x[k]; best = k; } }
    else for (let k = lo; k <= hi; k++) if (x[k] > bv) { bv = x[k]; best = k; }
    marks.push({ t: best, v: true, T });
    t = best + (prevVoiced ? 0 : 0) + 1;
    if (prevVoiced) t = best + 1; else t = best + T * 0.7;
  }
  // ordenar y sin repetidos
  const out = []; let last = -1;
  for (const m of marks.sort((a, b) => a.t - b.t)) if (m.t > last + 20) { out.push(m); last = m.t; }
  return out;
}

// ---------- armado del banco ----------
import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
const norm = (w) => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zñ]/g, '');
/** Palabras con hora: el reconocedor, guiado con la transcripción (así no se saltea partes). */
function wordTimes(S, x) {
  const base = join(DIR, S.wav.replace('.wav', `.${S.t0}.words`));
  if (!existsSync(base + '.json')) {
    wav(base + '.src.wav', x);
    execSync(`ffmpeg -loglevel error -y -i ${base}.src.wav -ar 16000 ${base}.16.wav`);
    execSync(`whisper-cli -m ${homedir()}/.cache/whisper/ggml-small.bin -l es -ml 1 -sow -dtw small --prompt "${S.text.replace(/"/g, '')}" -oj -of ${base} -np -f ${base}.16.wav 2>/dev/null`);
  }
  const J = JSON.parse(readFileSync(base + '.json'));
  return J.transcription.map((s) => ({ w: s.text.trim(), t0: s.offsets.from / 1000, t1: s.offsets.to / 1000 })).filter((w) => norm(w.w));
}
const cache = {};
/** Tramos de la lectura larga (voz3): las frases del reconocedor con su hora. */
export function voz3() {
  const J = JSON.parse(readFileSync(join(DIR, 'rec/voz3.seg.json')));
  return J.transcription.map((s) => ({ wav: 'rec/voz3.wav', t0: s.offsets.from / 1000, t1: s.offsets.to / 1000, text: s.text.trim() }))
    .filter((s) => s.t1 - s.t0 > 0.8 && s.t1 - s.t0 < 7 && s.text.length > 5);
}
export function build(sources = SOURCES) {
  const units = [], audio = [];
  for (const [si, S] of sources.entries()) {
    const full = (cache[S.wav] ||= load(S.wav)), x = full.slice(Math.floor(S.t0 * SR), Math.floor(S.t1 * SR));
    const ph = g2p(S.text), info = {};
    const y = speak(ph, { info, seed: 3 });
    // recortar el silencio del principio y del final de la grabación (la voz de formantes no tiene)
    const A = mfcc(y), B = mfcc(x);
    const map = dtw(A, B);
    const at = (t) => (map[Math.min(map.length - 1, Math.max(0, Math.round(t * SR / HOP)))] * HOP + WIN / 2) / SR;
    const F = f0track(x);
    const segs = info.segs.filter((s) => s.ph !== '|');
    for (let k = 0; k < segs.length; k++) {
      const s = segs[k];
      if (/^[,.]$/.test(s.ph)) continue;
      const a = at(s.t0), b = at(s.t1);
      if (b - a < 0.012) continue;
      const fs = F.slice(Math.floor(a * 200), Math.ceil(b * 200)).filter(Boolean).sort((p, q) => p - q);
      units.push({ src: si, ph: s.ph, stress: s.stress, prev: segs[k - 1]?.ph ?? ',', next: segs[k + 1]?.ph ?? ',', a, b, f0: fs.length ? fs[fs.length >> 1] : 0, idx: units.length });
    }
    audio.push({ x, marks: pitchMarks(x, F) });
  }
  return { units, audio };
}

// ---------- decir ----------
const FALLBACK = { C: ['t', 'S'], R: ['r'], S: ['s'], x: ['h'], N: ['n'], B: ['b'], D: ['d'], G: ['g'], b: ['B'], d: ['D'], g: ['G'], h: ['s'], j: ['i'], w: ['u'], f: ['s'] };
export function say(text, bank, o = {}) {
  const ph = g2p(text), info = {};
  const ref = speak(ph, { info, seed: 1, rate: o.rate ?? 1.0 }); // entonación y duraciones de referencia
  const wordStart = new Set(); { let k = 0; for (const s of info.segs) { if (s.ph === '|') wordStart.add(k); else k++; } }
  const segs = info.segs.filter((s) => s.ph !== '|');
  const { units, audio } = bank;
  // energía típica de cada fonema (para descartar pedazos mal cortados)
  const medE = {}; { const by = {}; for (const u of units) if (u.e) (by[u.ph] ||= []).push(u.e); for (const [k, v] of Object.entries(by)) { v.sort((a, b) => a - b); medE[k] = v[v.length >> 1]; } }
  // candidatos por fonema
  const cands = segs.map((s, k) => {
    if (/^[,.]$/.test(s.ph)) return null;
    let c = units.filter((u) => u.ph === s.ph);
    if (!c.length) for (const alt of FALLBACK[s.ph] || []) { c = units.filter((u) => u.ph === alt); if (c.length) break; }
    return c.length ? c : null;
  });
  // selección (Viterbi): costo de objetivo (contexto, acento) + costo de unión (si no venían seguidas)
  const tcost = (u, k) => (u.prev === (segs[k - 1]?.ph ?? ',') ? 0 : 1) + (u.next === (segs[k + 1]?.ph ?? ',') ? 0 : 1) + (u.stress === segs[k].stress ? 0 : 0.6) + (u.ph === segs[k].ph ? 0 : 1.5)
    + 0.4 * Math.abs(Math.log((u.b - u.a) / Math.max(0.02, segs[k].t1 - segs[k].t0))) // duración parecida a la pedida
    + (u.e && medE[u.ph] ? 0.8 * Math.max(0, Math.abs(Math.log(u.e / medE[u.ph])) - 0.7) : 0); // pedazos mucho más flojos o fuertes que lo normal: mal cortados
  // quedarse con los mejores candidatos de cada fonema (si no, la búsqueda es muy lenta)
  for (let k = 0; k < cands.length; k++) if (cands[k] && cands[k].length > 80) cands[k] = cands[k].map((u) => [tcost(u, k), u]).sort((a, b) => a[0] - b[0]).slice(0, 80).map((q) => q[1]);
  // costo de unión: cuánto se parece el final de un pedazo a lo que venía antes del otro en la grabación (espectro y tono)
  const fr = (u, t) => { const X = audio[u.src].X; if (!X) return null; return X[Math.max(0, Math.min(X.length - 1, Math.round((t * SR - WIN / 2 + HOP / 2) / HOP)))]; };
  const sd = (a, b) => { if (!a || !b) return 1; let d = 0; for (let q = 1; q < 13; q++) d += (a[q] - b[q]) ** 2; return Math.sqrt(d) / 4; };
  const joinCost = (u, v) => {
    if (u.src === v.src && v.idx === u.idx + 1) return 0;
    const f = u.f0 && v.f0 ? Math.abs(Math.log(u.f0 / v.f0)) * 3 : 0.3;
    return 0.8 + sd(fr(u, u.b - 0.005), fr(v, v.a - 0.005)) + sd(fr(u, u.b + 0.005), fr(v, v.a + 0.005)) + f;
  };
  const choice = new Array(segs.length).fill(null);
  let prevC = null, prevScores = null, back = [];
  for (let k = 0; k < segs.length; k++) {
    const C = cands[k];
    if (!C) { prevC = null; prevScores = null; back.push(null); continue; }
    const sc = new Float64Array(C.length), bp = new Int32Array(C.length).fill(-1);
    for (let i = 0; i < C.length; i++) {
      let best = 0, arg = -1;
      if (prevC) {
        best = Infinity;
        for (let j = 0; j < prevC.length; j++) {
          const u = prevC[j], v = C[i];
          const join = joinCost(u, v);
          const s = prevScores[j] + join;
          if (s < best) { best = s; arg = j; }
        }
      }
      sc[i] = best + tcost(C[i], k); bp[i] = arg;
    }
    back.push({ C, sc, bp, prevK: prevC ? k - 1 : -1 });
    prevC = C; prevScores = sc;
  }
  // rastreo hacia atrás por tramos
  for (let k = segs.length - 1; k >= 0; k--) {
    const B = back[k];
    if (!B || choice[k]) continue;
    let i = B.sc.indexOf(Math.min(...B.sc)), kk = k;
    while (kk >= 0 && back[kk]) { choice[kk] = back[kk].C[i]; const p = back[kk].bp[i]; if (p < 0) break; i = p; kk--; }
  }
  // TD-PSOLA. Cada fonema se pega con su duración natural. Dos mejoras sobre pegar fonemas enteros:
  //  - la unión cae en el medio del fonema, no en el paso de un sonido al otro: si el pedazo anterior venía
  //    seguido en la grabación por este mismo sonido, la primera mitad sale de ahí (el paso queda natural);
  //  - el tono se suaviza: cada pedazo trae el tono con que lo leíste, y saltar de una frase a otra se oye.
  const total = segs.reduce((a, s) => a + s.t1 - s.t0, 0) + segs.length * 0.05 + 0.3;
  const out = new Float32Array(Math.ceil(total * SR));
  const f0s = choice.map((u) => (u && u.f0 ? u.f0 : 0));
  const tf0 = f0s.map((f, k) => { if (!f) return 0; const w = []; for (let j = k - 2; j <= k + 2; j++) if (f0s[j]) w.push(f0s[j]); w.sort((a, b) => a - b); return w[w.length >> 1] * (o.pitch ?? 1); });
  const rms = (x, a, b) => { let e = 0, n = 0; for (let i = Math.max(0, a | 0); i < Math.min(x.length, b | 0); i++) { e += x[i] * x[i]; n++; } return Math.sqrt(e / Math.max(1, n)) + 1e-6; };
  let gT = 0, gVoiced = false, gPer = 0;
  // registro: la mediana del tono de los pedazos elegidos frente a la de la curva de referencia
  const refV = []; for (let i = 0; i < info.f0.length; i += 220) if (info.f0[i] > 0) refV.push(info.f0[i]); refV.sort((a, b) => a - b);
  const uV = choice.filter((u) => u && u.f0).map((u) => u.f0).sort((a, b) => a - b);
  const scale = (o.pitch ?? 1) * (uV.length && refV.length ? uV[uV.length >> 1] / refV[refV.length >> 1] : 1.4);
  const span = (src, s0, s1, o0, o1, ft, gain) => {
    const { x, marks } = audio[src];
    const sm = marks.filter((m) => m.t >= s0 - 300 && m.t <= s1 + 300);
    if (!sm.length) return;
    const voiced = sm.filter((m) => m.v).length > sm.length / 2;
    // el reloj de pulsos sigue de un pedazo al otro: si cada fonema arrancara su primer pulso donde empieza,
    // el período se rompe en cada unión y la voz se oye cortada por sílabas
    let t = voiced && gVoiced && gT > o0 - 400 && gT < o0 + 400 ? gT : o0;
    while (t < o1) {
      const frac = (t - o0) / Math.max(1, o1 - o0), ts = s0 + frac * (s1 - s0);
      let m = sm[0];
      for (const q of sm) if (Math.abs(q.t - ts) < Math.abs(m.t - ts)) m = q;
      const P = Math.round(m.v ? m.T : 110);
      let step = 110;
      if (voiced && m.v) { const fv = typeof ft === 'function' ? ft(Math.min(1, Math.max(0, frac))) : ft; const want = fv && o.smooth !== false ? SR / fv : m.T; gPer = gPer ? gPer + (want - gPer) * 0.25 : want; step = gPer; } // el tono se mueve de a poco
      for (let i = -P; i < P; i++) {
        const si = Math.round(m.t + i), oi = Math.round(t + i);
        if (si < 0 || si >= x.length || oi < 0 || oi >= out.length) continue;
        const gg = gain + (1 - gain) * Math.min(1, (t - o0) / Math.max(1, o1 - o0));
        out[oi] += x[si] * gg * (0.5 + 0.5 * Math.cos(Math.PI * i / P));
      }
      t += step;
    }
    gT = t; gVoiced = voiced;
    if (!voiced) gPer = 0;
  };
  let cursor = 0, lastLevel = 0;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k], u = choice[k];
    if (/^[,.]$/.test(s.ph) || !u) { cursor += (s.t1 - s.t0) * SR; lastLevel = 0; continue; }
    const p = choice[k - 1], contiguous = p && p.src === u.src && u.idx === p.idx + 1;
    const succ = p && !contiguous ? units[p.idx + 1] : null;
    const pieces = [];
    if (succ && succ.src === p.src && succ.ph === u.ph && o.midJoin !== false) {
      // primera mitad: la continuación del pedazo anterior; segunda mitad: el elegido
      const d1 = (succ.b - succ.a) / 2, d2 = (u.b - u.a) / 2;
      pieces.push({ src: succ.src, a: succ.a, b: succ.a + d1 }, { src: u.src, a: u.a + d2, b: u.b, join: true });
    } else pieces.push({ src: u.src, a: u.a, b: u.b, join: !contiguous });
    for (const q of pieces) {
      const x = audio[q.src].x, s0 = q.a * SR, s1 = q.b * SR;
      // volumen: que el pedazo empiece al nivel en que terminó el anterior (sin pasarse)
      let g = 1;
      const son = /^[aeiouwjlmnNBDGr]$/.test(u.ph) && /^[aeiouwjlmnNBDGr]$/.test(choice[k - 1]?.ph ?? '');
      if (o.level !== false && son && q.join && lastLevel) g = Math.min(1.8, Math.max(0.55, lastLevel / rms(x, s0, s0 + 0.012 * SR)));
      // fin de palabra: el último sonido se estira un poco (separa las palabras sin meter silencio)
      const stretch = wordStart.has(k + 1) && q === pieces[pieces.length - 1] ? (o.wordStretch ?? 0.025) * SR : 0;
      const o0 = cursor, o1 = o0 + (s1 - s0) + stretch;
      // tono: la curva de entonación de la voz de referencia (subida en la tónica, caída al final), llevada al
      // registro de tu lectura; cada pedazo recorre el tramo de la curva que le toca a su fonema
      const r0 = s.t0 + (q === pieces[0] ? 0 : (s.t1 - s.t0) / 2), r1 = q === pieces[pieces.length - 1] ? s.t1 : s.t0 + (s.t1 - s.t0) / 2;
      const ftf = o.mono ? o.mono : o.contour === false ? tf0[k] : (fr) => (info.f0[Math.min(info.f0.length - 1, Math.round((r0 + fr * (r1 - r0)) * SR))] || 118) * scale;
      span(q.src, s0, s1, o0, o1, ftf, g);
      lastLevel = rms(x, s1 - 0.012 * SR, s1);
      cursor = o1;
    }
  }
  let mx = 0; for (const v of out) mx = Math.max(mx, Math.abs(v));
  if (mx) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / mx;
  return { x: out, choice: choice.map((u, k) => (u ? `${segs[k].ph}←${u.ph}${u.src === (choice[k - 1]?.src) && u.idx === (choice[k - 1]?.idx ?? -9) + 1 ? '' : '·'}` : segs[k].ph)).join(' ') };
}

// ---------- difonos: de la mitad de un fonema a la mitad del siguiente ----------
// La unión cae en el medio de los sonidos (donde la voz está quieta) y cada pedazo lleva adentro el
// paso de un sonido al otro, que es lo que más se oye. Si un par no está en la grabación, se arma con dos
// mitades sueltas (se nota más).
export function sayDiphones(text, bank, o = {}) {
  const ph = g2p(text);
  const tg = ph.split(' ').filter((p) => p && p !== '|').map((p) => ({ ph: p.replace("'", ''), stress: p[0] === "'" }));
  const { units, audio } = bank;
  const same = (u, p) => u.ph.replace("'", '') === p || (FALLBACK[p] || []).includes(u.ph.replace("'", ''));
  const pieces = []; let missing = 0, found = 0;
  const mid = (u) => (u.a + u.b) / 2;
  for (let k = -1; k < tg.length; k++) {
    const A = tg[k], B = tg[k + 1];
    if (A && /^[,.]$/.test(A.ph)) { pieces.push({ pause: A.ph === ',' ? 0.3 : 0.5 }); continue; }
    // pares: unidad i (A) seguida de i+1 (B) en la grabación
    let best = null, bs = -1;
    for (let i = 0; i < units.length; i++) {
      const u = units[i], v = units[i + 1];
      const okA = !A || /^[,.]$/.test(A?.ph) ? u.prev === ',' || true : same(u, A.ph);
      if (!A) { if (B && same(u, B.ph) && u.prev === ',') { const sc = 2; if (sc > bs) { bs = sc; best = { s: u.src, a: u.a, b: mid(u) }; } } continue; }
      if (!B || /^[,.]$/.test(B.ph)) { if (okA && (v?.src !== u.src || /^[,.]$/.test(u.next) || u.next === ',')) { const sc = (u.ph === A.ph ? 2 : 1) + (u.stress === A.stress ? 0.5 : 0); if (sc > bs) { bs = sc; best = { s: u.src, a: mid(u), b: u.b }; } } continue; }
      if (!okA || !v || v.src !== u.src || v.idx !== u.idx + 1 || !same(v, B.ph)) continue;
      const sc = (u.ph === A.ph ? 2 : 1) + (v.ph === B.ph ? 2 : 1) + (u.stress === A.stress ? 0.5 : 0) + (v.stress === B.stress ? 0.5 : 0);
      if (sc > bs) { bs = sc; best = { s: u.src, a: mid(u), b: mid(v) }; }
    }
    if (best) { found++; pieces.push(best); continue; }
    if (!A || !B) continue;
    // no está el par: segunda mitad de una A + primera mitad de una B
    missing++;
    const ua = units.find((u) => same(u, A.ph)), ub = units.find((u) => same(u, B.ph));
    if (ua) pieces.push({ s: ua.src, a: mid(ua), b: ua.b });
    if (ub) pieces.push({ s: ub.src, a: ub.a, b: mid(ub) });
  }
  // pegar con fundido de 6 ms y emparejando el volumen de cada pedazo con el anterior en la unión
  const XF = Math.round(0.006 * SR);
  const parts = [];
  for (const p of pieces) {
    if (p.pause) { parts.push(new Float32Array(Math.round(p.pause * SR))); continue; }
    const x = audio[p.s].x, a = Math.max(0, Math.round(p.a * SR) - XF), b = Math.min(x.length, Math.round(p.b * SR) + XF);
    if (b - a < 2 * XF + 10) continue;
    parts.push(x.slice(a, b));
  }
  let L = 0; for (const p of parts) L += p.length - XF;
  const out = new Float32Array(L + XF + 10);
  let at = 0, prevTail = null;
  for (const p of parts) {
    // volumen: igualar el RMS del principio con el del final del anterior (sin pasarse de ×3)
    const rms = (arr, i0, i1) => { let e = 0; for (let i = i0; i < i1; i++) e += arr[i] * arr[i]; return Math.sqrt(e / Math.max(1, i1 - i0)) + 1e-6; };
    let g = 1;
    if (prevTail) g = Math.min(3, Math.max(0.33, prevTail / rms(p, 0, Math.min(p.length, 4 * XF))));
    if (prevTail === 0) g = 1;
    for (let i = 0; i < p.length; i++) {
      const w = i < XF ? i / XF : 1;
      out[at + i] = (i < XF ? out[at + i] * (1 - w) : 0) + p[i] * g * w; // fundido: lo anterior baja mientras esto sube
    }
    const allZero = p.every((v) => v === 0);
    prevTail = allZero ? 0 : rms(p, Math.max(0, p.length - 4 * XF), p.length) * g;
    at += p.length - XF;
  }
  let mx = 0; for (const v of out) mx = Math.max(mx, Math.abs(v));
  if (mx) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / mx;
  return { x: out, found, missing };
}

// ---------- alineado con modelos de cada sonido (HMM entrenados con la propia grabación) ----------
// Arranca del alineado por comparación con la voz de formantes y lo mejora: con lo alineado se estima un
// modelo estadístico de cada fonema (3 estados, gaussianas), con esos modelos se vuelve a alinear cada tramo
// (Viterbi, en el orden de la transcripción, con silencios optativos entre palabras), y así varias vueltas.
const SHORT = new Set(['r', 'D', 'G', 'B', 'j', 'w', 'b', 'd', 'g', 'h']);
const withDelta = (C) => C.map((c, t) => { const p = C[Math.max(0, t - 2)], n = C[Math.min(C.length - 1, t + 2)]; return [...c, ...c.map((v, q) => (n[q] - p[q]) / 4)]; });
export function buildHMM(sources = SOURCES, iters = 5) {
  const items = [];
  for (const [si, S] of sources.entries()) {
    const full = (cache[S.wav] ||= load(S.wav)), x = full.slice(Math.floor(S.t0 * SR), Math.floor(S.t1 * SR));
    const toks = g2p(S.text).split(' ').filter(Boolean);
    // estados: [{m: 'a:0', opt, pi (índice del fonema en phones)}]
    const phones = [], states = [];
    const sil = () => states.push({ m: 'sil:0', opt: true, pi: -1 });
    sil();
    for (const t of toks) {
      if (t === '|' || t === ',' || t === '.') { if (!states[states.length - 1].opt) sil(); continue; }
      const ph = t.replace("'", ''), stress = t[0] === "'";
      const pi = phones.length; phones.push({ ph, stress });
      const nS = SHORT.has(ph) ? 2 : 3;
      for (let k = 0; k < nS; k++) states.push({ m: `${ph}:${k}`, opt: false, pi });
    }
    if (!states[states.length - 1].opt) sil();
    for (let k = 0; k < phones.length; k++) { phones[k].prev = phones[k - 1]?.ph ?? ','; phones[k].next = phones[k + 1]?.ph ?? ','; }
    const X = withDelta(mfcc(x));
    // alineado inicial: el de la comparación con la voz de formantes
    const info = {}; const y = speak(toks.join(' '), { info, seed: 3 });
    const map = dtw(mfcc(y), mfcc(x));
    const fr = (t) => map[Math.min(map.length - 1, Math.max(0, Math.round(t * SR / HOP)))];
    const ps = info.segs.filter((s) => !/^[|,.]$/.test(s.ph));
    const lab = new Array(X.length).fill(-1); // estado por cuadro
    ps.forEach((s, k) => { const a = fr(s.t0), b = Math.max(a + 1, fr(s.t1)); const st = states.map((q, j) => (q.pi === k ? j : -1)).filter((j) => j >= 0); for (let f = a; f < b && f < X.length; f++) lab[f] = st[Math.min(st.length - 1, Math.floor((f - a) * st.length / (b - a)))]; });
    items.push({ si, x, X, states, phones, lab });
  }
  const D = items[0].X[0].length;
  let models = {};
  const estimate = () => {
    const acc = {};
    for (const it of items) it.lab.forEach((j, f) => { if (j < 0) return; const m = it.states[j].m; const a = (acc[m] ||= { n: 0, s: new Float64Array(D), q: new Float64Array(D) }); a.n++; const v = it.X[f]; for (let d = 0; d < D; d++) { a.s[d] += v[d]; a.q[d] += v[d] * v[d]; } });
    // silencio inicial: los cuadros más flojos
    if (!acc['sil:0']) { const a = (acc['sil:0'] = { n: 0, s: new Float64Array(D), q: new Float64Array(D) }); for (const it of items) it.X.forEach((v) => { if (v[0] < -1.2) { a.n++; for (let d = 0; d < D; d++) { a.s[d] += v[d]; a.q[d] += v[d] * v[d]; } } }); }
    const M = {};
    for (const [m, a] of Object.entries(acc)) { if (a.n < 2) continue; const mu = a.s.map((v) => v / a.n), va = a.q.map((v, d) => Math.max(0.05, v / a.n - mu[d] * mu[d])); M[m] = { mu, iv: va.map((v) => 1 / v), c: -0.5 * va.reduce((s, v) => s + Math.log(2 * Math.PI * v), 0) }; }
    return M;
  };
  const ll = (M, v) => { if (!M) return -1e4; let s = M.c; for (let d = 0; d < D; d++) { const z = v[d] - M.mu[d]; s -= 0.5 * z * z * M.iv[d]; } return s; };
  for (let it = 0; it < iters; it++) {
    models = estimate();
    let tot = 0, nf = 0;
    for (const I of items) {
      const { X, states } = I, T = X.length, S = states.length;
      const NEG = -1e30, V = new Float64Array(T * S).fill(NEG), B = new Int32Array(T * S).fill(-1);
      const E = (t, j) => ll(models[states[j].m], X[t]);
      V[0] = E(0, 0); if (states[0].opt && S > 1) V[1] = E(0, 1);
      for (let t = 1; t < T; t++) for (let j = 0; j < S; j++) {
        let best = V[(t - 1) * S + j], arg = j;
        if (j > 0 && V[(t - 1) * S + j - 1] > best) { best = V[(t - 1) * S + j - 1]; arg = j - 1; }
        if (j > 1 && states[j - 1].opt && V[(t - 1) * S + j - 2] > best) { best = V[(t - 1) * S + j - 2]; arg = j - 2; }
        if (best <= NEG / 2) continue;
        V[t * S + j] = best + E(t, j) - (states[j].opt && arg !== j ? 3 : 0); B[t * S + j] = arg;
      }
      let j = S - 1; if (states[S - 1].opt && V[(T - 1) * S + S - 2] > V[(T - 1) * S + S - 1]) j = S - 2;
      if (V[(T - 1) * S + j] <= NEG / 2) continue; // no entra (tramo demasiado corto): queda el alineado anterior
      tot += V[(T - 1) * S + j]; nf += T;
      for (let t = T - 1; t >= 0; t--) { I.lab[t] = j; j = B[t * S + j]; if (j < 0 && t > 0) break; }
    }
    console.error(`vuelta ${it + 1}: verosimilitud media por cuadro ${(tot / nf).toFixed(2)}`);
  }
  // unidades: de los cuadros de cada fonema
  const units = [], audio = [];
  const tf = (f) => (f * HOP + WIN / 2 - HOP / 2) / SR;
  for (const I of items) {
    const F = f0track(I.x);
    const range = {};
    I.lab.forEach((j, f) => { const pi = I.states[j]?.pi; if (pi == null || pi < 0) return; const r = (range[pi] ||= [f, f]); r[1] = f; });
    I.phones.forEach((p, k) => {
      const r = range[k]; if (!r) return;
      const a = tf(r[0]), b = tf(r[1] + 1);
      const fs = F.slice(Math.floor(a * 200), Math.ceil(b * 200)).filter(Boolean).sort((p, q) => p - q);
      let e = 0; const ia = Math.floor(a * SR), ib = Math.floor(b * SR); for (let i = ia; i < ib; i++) e += I.x[i] * I.x[i];
      units.push({ src: I.si, ph: p.ph, stress: p.stress, prev: p.prev, next: p.next, a, b, f0: fs.length ? fs[fs.length >> 1] : 0, idx: units.length, e: Math.sqrt(e / Math.max(1, ib - ia)) });
    });
    audio.push({ x: I.x, marks: pitchMarks(I.x, F), X: I.X });
  }
  return { units, audio };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv.slice(2).join(' ');
  const srcs = process.env.SRC === 'all' ? [...SOURCES, ...voz3()] : SOURCES;
  const bank = process.env.HMM === '1' ? buildHMM(srcs) : build(srcs);
  if (arg === 'build' || !arg) {
    const n = {}; for (const u of bank.units) n[u.ph] = (n[u.ph] || 0) + 1;
    console.log('unidades:', bank.units.length, Object.entries(n).sort().map(([k, v]) => k + ':' + v).join(' '));
    // control: reconstruir las mismas grabaciones con sus unidades alineadas, palabra por palabra
    for (const [si, S] of SOURCES.entries()) console.log(si, S.text.slice(0, 60));
  } else {
    const r = process.env.DI === '1' ? sayDiphones(arg, bank) : say(arg, bank, { natural: process.env.NAT === '1' });
    if (r.found != null) console.log(`difonos encontrados ${r.found}, armados con mitades ${r.missing}`);
    console.log(r.choice);
    wav(join(DIR, 'out', 'unidades.wav'), r.x);
    wav(join(DIR, 'out', 'unidades-casco.wav'), intercom(r.x, 4));
  }
}

