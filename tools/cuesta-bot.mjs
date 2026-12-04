// Piloto automático para medir tiempos en una pista real con la física del juego (sin dibujar).
// Se usa desde la consola del navegador con la pista cargada (modo DEV):
//   const m = await import('/tools/cuesta-bot.mjs'); await m.run(__game.W, 'p504', { f: 0.85 })
// f: qué parte del agarre usa en las curvas (0,85 = rápido pero prolijo).
import { CarSim } from '../src/carSim.js';
import { VEHICLES } from '../src/vehicles.js';

export async function run(W, carId, { f = 0.85, brakeK = 0.75, maxT = 3600, log = false, onProgress = null } = {}) {
  const spec = VEHICLES.find((v) => v.id === carId);
  const tr = W.track, n = tr.n, ds = tr.step, g = spec.gH;
  const T = W.terrain;
  const grip = (i) => { const s = T.surfaceAt(tr.x[i], tr.z[i]); return Math.max(0.05, s?.grip ?? T.roadAt(tr.x[i], tr.z[i]) ?? 1); };
  // curvatura con el cambio de rumbo en ±10 m
  const k = Math.max(2, Math.round(10 / ds));
  const curv = new Float32Array(n), vmax = new Float32Array(n), mu = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - k), b = Math.min(n - 1, i + k);
    const h1 = Math.atan2(tr.tx[a], tr.tz[a]), h2 = Math.atan2(tr.tx[b], tr.tz[b]);
    let d = h2 - h1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    curv[i] = Math.abs(d) / Math.max(ds, (b - a) * ds);
    mu[i] = spec.latMu * Math.pow(grip(i), 0.7);
  }
  for (let i = 0; i < n; i++) vmax[i] = Math.min(55, Math.sqrt((f * mu[i] * g) / Math.max(1e-4, curv[i])));
  // frenadas: hacia atrás, con la pendiente (bajando frena menos)
  for (let i = n - 2; i >= 0; i--) {
    const grade = (tr.h[i + 1] - tr.h[i]) / ds;
    const aB = Math.max(1, brakeK * spec.drive.brakeMu * (mu[i] / spec.latMu) * g + g * grade);
    vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] ** 2 + 2 * aB * ds));
  }
  const s = new CarSim(T, spec);
  s.setSpec(spec); s.manual = false; s.damageOn = false; s.colliders = W.colliders; s.track = tr;
  const i0 = Math.max(1, W.startIndex ?? 1);
  s.reset(tr.x[i0], tr.z[i0], Math.atan2(tr.tx[i0], tr.tz[i0]));
  if ('engineOn' in s) s.engineOn = true;
  const dt = 1 / 120;
  let t = 0, idx = i0, offs = 0, resets = 0, vSum = 0, steps = 0, maxV = 0, lastIdx = i0, lastMove = 0;
  const events = [];
  const near = () => { let best = idx, bd = Infinity; for (let j = idx; j < Math.min(n, idx + 40); j++) { const d = (tr.x[j] - s.pos.x) ** 2 + (tr.z[j] - s.pos.z) ** 2; if (d < bd) { bd = d; best = j; } } return [best, Math.sqrt(bd)]; };
  while (t < maxT) {
    const [j, lat] = near(); idx = j;
    if (idx >= n - 3) break;
    const v = Math.max(0, s.forwardSpeed);
    if (lat > tr.half + 4) offs++;
    // se fue del camino o volcó: lo vuelve a poner (como la R del juego) y pierde tiempo
    if (idx > lastIdx) { lastIdx = idx; lastMove = t; }
    const stuck = t - lastMove > 12;
    if (lat > tr.half + 12 || stuck || (s.overState && s.overState !== 'ok' && s.overTimer > 3)) {
      events.push({ km: +((idx * ds) / 1000).toFixed(2), por: stuck ? 'trabado' : lat > tr.half + 12 ? 'afuera' : 'volcó', v: +(v * 3.6).toFixed(0) });
      if (stuck) idx = Math.min(n - 4, idx + 5);
      s.reset(tr.x[idx], tr.z[idx], Math.atan2(tr.tx[idx], tr.tz[idx])); if ('engineOn' in s) s.engineOn = true;
      resets++; t += 5; lastMove = t;
    }
    // volante: persecución pura de un punto adelante sobre el eje del camino
    const L = 6 + 0.4 * v, jl = Math.min(n - 1, idx + Math.round(L / ds));
    const dX = tr.x[jl] - s.pos.x, dZ = tr.z[jl] - s.pos.z;
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    const lx = dX * c - dZ * sn, lz = dX * sn + dZ * c; // lx + = a la izquierda
    const kappa = (2 * lx) / Math.max(1, lx * lx + lz * lz);
    const delta = Math.atan(kappa * (spec.wheelbase + (spec.understeer ?? 0) * v * v));
    const steer = Math.max(-1, Math.min(1, -delta / (spec.steerMaxAngle ?? 0.5)));
    // velocidad: la que permite el tramo que viene en ~0,6 s
    const vt = vmax[Math.min(n - 1, idx + Math.round((v * 0.6) / ds))];
    const err = vt - v;
    const throttle = err > 0 ? Math.min(1, err * 0.5 + 0.15) : 0;
    const brake = err < -0.5 ? Math.min(1, -err * 0.35) : 0;
    s.step(dt, { throttle, brake, pedal: brake, steer, handbrake: false, noReverse: true });
    t += dt; vSum += v; steps++; maxV = Math.max(maxV, v);
    if (log && steps % 12000 === 0) console.log(`${(t / 60).toFixed(1)} min · km ${((idx * ds) / 1000).toFixed(1)}`);
    if (steps % 20000 === 0) { onProgress?.({ t, km: (idx * ds) / 1000, resets, ms: performance.now() }); await new Promise((r) => setTimeout(r, 0)); } // que no se cuelgue la página
  }
  const mm = Math.floor(t / 60), ss = (t - mm * 60).toFixed(1).padStart(4, '0');
  return { car: spec.id, f, tiempo: `${mm}:${ss}`, t, km: (idx * ds) / 1000, promedio: ((((idx - i0) * ds) / t) * 3.6).toFixed(1), maxima: (maxV * 3.6).toFixed(0), afuera: offs, rescates: resets, eventos: events, terminó: idx >= n - 3 };
}
