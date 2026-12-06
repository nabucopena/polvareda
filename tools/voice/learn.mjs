// Aprende la voz de las grabaciones, palabra por palabra.
//   1. el reconocedor (whisper.cpp) da cada palabra con su hora;
//   2. g2p da los fonemas de cada palabra;
//   3. dentro de la palabra, cada fonema se ubica con un alineador (Viterbi) que mira si hay voz,
//      cuánta energía y cuánto ruido agudo hay en cada cuadro de 5 ms;
//   4. se mide cada fonema: formantes (LPC), duración, F0, centro del ruido.
// Sale tools/voice/model.json, que synth.mjs usa en lugar de los valores de libro.
// node tools/voice/learn.mjs

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { g2p } from './g2p.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const SR = 22050, HOP = Math.round(SR * 0.005), WIN = Math.round(SR * 0.03);

// grabaciones: [wav, desde, hasta (s), transcripción corregida a mano (o null: la del reconocedor)]
const SOURCES = [
  ['rec/voz.wav', 0, 99, null],
  ['rec/voz2.wav', 0, 21.5, null],
  ['rec/voz2.wav', 21.5, 99, null], // el copiloto de verdad (con ruido de motor: sólo ritmo y entonación)
];

const load = (f) => { const b = readFileSync(join(DIR, f)); const n = (b.length - 44) / 2, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768; return x; };

// ---------- palabras con hora (whisper) ----------
function words(wav) {
  const j16 = join(DIR, wav.replace('.wav', '.w16'));
  if (!existsSync(j16 + '.json')) {
    execSync(`ffmpeg -loglevel error -y -i ${join(DIR, wav)} -ar 16000 ${j16}.wav`);
    execSync(`whisper-cli -m ${homedir()}/.cache/whisper/ggml-small.bin -l es -ml 1 -sow -dtw small -oj -of ${j16} -np -f ${j16}.wav 2>/dev/null`);
  }
  const J = JSON.parse(readFileSync(j16 + '.json'));
  const out = [];
  for (const s of J.transcription) {
    const t = s.text.trim().toLowerCase().replace(/[^a-záéíóúüñ]/g, '');
    if (!t) continue;
    out.push({ w: t, t0: s.offsets.from / 1000, t1: s.offsets.to / 1000 });
  }
  return out;
}

// ---------- rasgos por cuadro ----------
function lpc(fr, p) {
  const r = new Float64Array(p + 1);
  for (let k = 0; k <= p; k++) for (let i = 0; i < fr.length - k; i++) r[k] += fr[i] * fr[i + k];
  if (r[0] <= 0) return null;
  r[0] *= 1.0001;
  let a = new Float64Array(p + 1); a[0] = 1; let E = r[0];
  for (let i = 1; i <= p; i++) { let acc = r[i]; for (let j = 1; j < i; j++) acc += a[j] * r[i - j]; const k = -acc / E; const na = a.slice(); for (let j = 1; j < i; j++) na[j] = a[j] + k * a[i - j]; na[i] = k; a = na; E *= 1 - k * k; }
  return a;
}
// raíces del polinomio (Durand–Kerner) → formantes [f, bw]
function roots(a, sr = SR) {
  const n = a.length - 1;
  let z = Array.from({ length: n }, (_, k) => [0.9 * Math.cos(2 * Math.PI * k / n + 0.4), 0.9 * Math.sin(2 * Math.PI * k / n + 0.4)]);
  const ev = (re, im) => { let pr = 1, pi = 0; for (let k = 1; k <= n; k++) { const nr = pr * re - pi * im + a[k] * 0, ni = pr * im + pi * re; pr = nr; pi = ni; } return [pr, pi]; };
  // p(z) = z^n + a1 z^(n-1) + … + an
  const P = (re, im) => { let pr = 1, pi = 0; for (let k = 1; k <= n; k++) { const nr = pr * re - pi * im + a[k], ni = pr * im + pi * re; pr = nr; pi = ni; } return [pr, pi]; };
  for (let it = 0; it < 80; it++) {
    let mv = 0;
    z = z.map(([re, im], i) => {
      let [nr, ni] = P(re, im);
      let dr = 1, di = 0;
      for (let j = 0; j < n; j++) if (j !== i) { const xr = re - z[j][0], xi = im - z[j][1]; const t = dr * xr - di * xi; di = dr * xi + di * xr; dr = t; }
      const den = dr * dr + di * di || 1e-12, qr = (nr * dr + ni * di) / den, qi = (ni * dr - nr * di) / den;
      mv = Math.max(mv, Math.abs(qr) + Math.abs(qi));
      return [re - qr, im - qi];
    });
    if (mv < 1e-9) break;
  }
  void ev;
  return z.filter(([, im]) => im > 0).map(([re, im]) => { const r = Math.hypot(re, im); return [Math.atan2(im, re) * sr / (2 * Math.PI), -Math.log(r) * sr / Math.PI]; }).filter(([f, b]) => f > 180 && f < 0.45 * sr && b < 500).sort((p, q) => p[0] - q[0]);
}
function features(x, t0, t1) {
  const a = Math.max(0, Math.floor(t0 * SR)), b = Math.min(x.length - WIN, Math.floor(t1 * SR));
  const F = [];
  for (let s = a; s < b; s += HOP) {
    let e = 0, hf = 0, zc = 0;
    for (let i = 0; i < WIN; i++) { e += x[s + i] ** 2; const d = x[s + i] - (x[s + i - 1] || 0); hf += d * d; if ((x[s + i] > 0) !== (x[s + i - 1] > 0)) zc++; }
    // voz: autocorrelación 70–400 Hz
    let best = 0, lag = 0;
    for (let L = Math.floor(SR / 400); L < SR / 70; L += 1) { let c = 0, p = 0, q = 0; for (let i = 0; i < WIN - L; i += 2) { c += x[s + i] * x[s + i + L]; p += x[s + i] ** 2; q += x[s + i + L] ** 2; } const r = c / Math.sqrt(p * q + 1e-12); if (r > best) { best = r; lag = L; } }
    F.push({ t: s / SR, s, e: 10 * Math.log10(e / WIN + 1e-10), hf: hf / (e + 1e-10), zc: zc / WIN, voi: best, f0: best > 0.55 ? SR / lag : 0 });
  }
  return F;
}
// formantes en 11025 Hz (orden 12 = 2 + fs/1000), promedio de 3 ventanas alrededor del centro
function formantsAt(x, s) {
  const N = Math.round(11025 * 0.025), fr = new Float64Array(N);
  const res = [];
  for (const off of [-HOP * 2, 0, HOP * 2]) {
    for (let i = 0; i < N; i++) { const k = s + off + 2 * i; const v = 0.5 * (x[k] + x[k + 1]); const pv = 0.5 * ((x[k - 2] || 0) + (x[k - 1] || 0)); fr[i] = (v - 0.95 * pv) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (N - 1))); }
    const a = lpc(fr, 12);
    if (!a) continue;
    const r = roots(a, 11025).filter(([f, b]) => f > 200 && f < 4500 && b < 500);
    if (r.length >= 3) res.push(r.slice(0, 4).map((q) => q[0]));
  }
  if (!res.length) return [];
  return [0, 1, 2, 3].map((i) => { const v = res.map((r) => r[i]).filter(Boolean).sort((a, b) => a - b); return v.length ? [v[v.length >> 1]] : [0]; });
}
// núcleos vocálicos: picos de energía con voz, separados por bajadas de 3 dB o más
function nuclei(F) {
  const E = F.map((f, i) => (f.voi > 0.5 ? (F[i - 1]?.e ?? f.e) * 0.25 + f.e * 0.5 + (F[i + 1]?.e ?? f.e) * 0.25 : -200));
  const pk = [];
  for (let i = 1; i < E.length - 1; i++) if (E[i] > -150 && E[i] >= E[i - 1] && E[i] > E[i + 1]) pk.push(i);
  // juntar picos sin un valle de 3 dB entre medio
  const out = [];
  for (const i of pk) {
    const last = out[out.length - 1];
    if (last != null) { let mn = Infinity; for (let k = last; k <= i; k++) mn = Math.min(mn, E[k]); if (Math.min(E[last], E[i]) - mn < 3) { if (E[i] > E[last]) out[out.length - 1] = i; continue; } }
    out.push(i);
  }
  return { pk: out, E };
}

// ---------- alineador ----------
const CLS = (p) => (/^[aeiou]$/.test(p) ? 'V' : /^[jwlmnNBDGr]$/.test(p) ? 'S' : p === 'R' ? 'S' : /^[sSfxh]$/.test(p) ? 'F' : /^[ptkC]$/.test(p) ? 'P' : /^[bdg]$/.test(p) ? 'Q' : '?');
function align(F, phs) {
  const T = F.length, N = phs.length;
  if (!T || !N || T < N) return null;
  const emax = Math.max(...F.map((f) => f.e));
  const em = (f, c) => {
    const rel = f.e - emax, v = f.voi, h = Math.min(1, f.hf / 1.2);
    switch (c) {
      case 'V': return 3 * v + rel / 6 - 3 * h;
      case 'S': return 2.5 * v - Math.abs(rel + 9) / 6 - 1.5 * h;
      case 'F': return 3 * h - 2 * v + (rel > -30 ? 0 : -2);
      case 'P': return -rel / 8 - v - (h > 0.6 ? 0 : 0.5);
      case 'Q': return -Math.abs(rel + 15) / 8 + v - h;
      default: return 0;
    }
  };
  const C = phs.map((p) => CLS(p.replace("'", '')));
  const D = Array.from({ length: T }, () => new Float64Array(N).fill(-1e9)), B = Array.from({ length: T }, () => new Int8Array(N));
  D[0][0] = em(F[0], C[0]);
  for (let t = 1; t < T; t++) for (let k = 0; k < N; k++) {
    const stay = D[t - 1][k], move = k > 0 ? D[t - 1][k - 1] : -1e9;
    if (stay >= move) { D[t][k] = stay; B[t][k] = 0; } else { D[t][k] = move; B[t][k] = 1; }
    D[t][k] += em(F[t], C[k]);
  }
  const seg = new Array(N).fill(null);
  let k = N - 1;
  for (let t = T - 1; t >= 0; t--) { seg[k] = seg[k] ? [t, seg[k][1]] : [t, t]; if (B[t][k]) k--; if (k < 0) break; }
  return seg;
}

// ---------- juntar ----------
const acc = {}; // fonema → { dur:[], F:[[f1,f2,f3]], f0:[], e:[], hfc:[] }
const prosody = { f0: [], stressRise: [], words: 0, rate: [] };
for (const [wav, ta, tb] of SOURCES) {
  const x = load(wav), W = words(wav).filter((w) => w.t0 >= ta && w.t1 <= tb);
  const noisy = ta > 20;
  for (const w of W) {
    const phs = g2p(w.w).split(' ').filter((p) => p && p !== ',');
    if (!phs.length || w.t1 - w.t0 < 0.08) continue;
    const F = features(x, w.t0 - 0.03, w.t1 + 0.03);
    const vow = phs.map((p, k) => [p.replace("'", ''), p[0] === "'", k]).filter(([p]) => /^[aeiou]$/.test(p));
    const { pk, E } = nuclei(F);
    if (!vow.length || pk.length !== vow.length) continue;
    prosody.words++;
    prosody.rate.push(phs.length / (w.t1 - w.t0));
    let stressF0 = 0, otherF0 = [];
    vow.forEach(([p, st], k) => {
      const i = pk[k], key = p + (st ? "'" : '');
      const A = (acc[key] ??= { dur: [], F: [], f0: [], hf: [] });
      // duración: lo que está a menos de 6 dB del pico, con voz
      let a = i, b = i; while (a > 0 && F[a - 1].voi > 0.5 && E[a - 1] > E[i] - 6) a--; while (b < F.length - 1 && F[b + 1].voi > 0.5 && E[b + 1] > E[i] - 6) b++;
      A.dur.push((b - a + 1) * 0.005);
      if (!noisy) { const fm = formantsAt(x, F[i].s); if (fm.length >= 3 && fm[2][0]) A.F.push(fm.map((q) => q[0])); }
      if (F[i].f0) { A.f0.push(F[i].f0); prosody.f0.push(F[i].f0); if (st) stressF0 = F[i].f0; else otherF0.push(F[i].f0); }
    });
    if (stressF0 && otherF0.length) prosody.stressRise.push(stressF0 / (otherF0.reduce((a, b) => a + b, 0) / otherF0.length));
  }
}
const med = (A) => { if (!A.length) return null; const s = [...A].sort((a, b) => a - b); return s[s.length >> 1]; };
const model = { phones: {}, prosody: {} };
for (const [k, A] of Object.entries(acc)) {
  model.phones[k] = { n: A.dur.length, dur: +med(A.dur).toFixed(3) };
  if (A.F.length >= 2) model.phones[k].F = [0, 1, 2, 3].map((i) => Math.round(med(A.F.map((f) => f[i]).filter(Boolean)) || 0));
  if (A.f0.length) model.phones[k].f0 = Math.round(med(A.f0));
  if (A.hf.length) model.phones[k].zcHz = Math.round(med(A.hf));
}
const f0s = prosody.f0.filter((f) => f < 260);
model.prosody = { f0med: Math.round(med(f0s)), f0lo: Math.round([...f0s].sort((a, b) => a - b)[Math.floor(f0s.length * 0.1)]), f0hi: Math.round([...f0s].sort((a, b) => a - b)[Math.floor(f0s.length * 0.9)]), stressRise: +(med(prosody.stressRise) || 1).toFixed(2), phonesPerSec: +med(prosody.rate).toFixed(1), words: prosody.words };
writeFileSync(join(DIR, 'model.json'), JSON.stringify(model, null, 1));
console.log(JSON.stringify(model.prosody));
for (const k of Object.keys(model.phones).sort()) console.log(k.padEnd(3), JSON.stringify(model.phones[k]));
