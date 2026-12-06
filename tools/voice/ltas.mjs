import { readFileSync } from 'node:fs';
const SR = 22050;
const load = (f) => { const b = readFileSync(f); const n = (b.length - 44) / 2, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768; return x; };
// espectro promedio en bandas de tercio de octava, sólo cuadros con voz fuerte
function ltas(x, t0 = 0, t1 = 1e9) {
  const W = 1024, bands = [125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300];
  const acc = bands.map(() => 0); let cnt = 0;
  const a = Math.floor(t0 * SR), b = Math.min(x.length - W, Math.floor(t1 * SR));
  let emax = 0; for (let s = a; s < b; s += 512) { let e = 0; for (let i = 0; i < W; i++) e += x[s + i] ** 2; emax = Math.max(emax, e); }
  for (let s = a; s < b; s += 512) {
    let e = 0; for (let i = 0; i < W; i++) e += x[s + i] ** 2;
    if (e < emax * 0.1) continue;
    cnt++;
    bands.forEach((f, k) => { let p = 0; for (const ff of [f * 0.9, f, f * 1.1]) { let re = 0, im = 0; for (let i = 0; i < W; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / W); re += x[s + i] * w * Math.cos(2 * Math.PI * ff * i / SR); im += x[s + i] * w * Math.sin(2 * Math.PI * ff * i / SR); } p += re * re + im * im; } acc[k] += p; });
  }
  const db = acc.map((p) => 10 * Math.log10(p / cnt + 1e-12)); const m = Math.max(...db);
  return bands.map((f, k) => [f, Math.round(db[k] - m)]);
}
const real = ltas(load('./tools/voice/rec/voz2.wav'), 0, 21);
const real1 = ltas(load('./tools/voice/rec/voz.wav'));
const syn = ltas(load('./tools/voice/out/copiloto-limpia.wav'));
console.log('banda   real(2ª,0-21s) real(1ª) armada');
real.forEach(([f, d], k) => console.log(String(f).padStart(5), String(d).padStart(6), String(real1[k][1]).padStart(8), String(syn[k][1]).padStart(7)));
