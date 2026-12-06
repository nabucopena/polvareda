// Cómo se ve el auto de otro jugador con distintas redes (node tools/net-check.mjs)
// Un R12 maneja un recorrido con eslalon, frenada fuerte y trompo. Su estado se manda 25 veces por segundo
// por una red simulada (demora, variación, pérdida) y del otro lado se dibuja a 60 cuadros por segundo.
// Se mide: cuánto se aleja lo dibujado de donde está el auto de verdad (contra eso chocás) y los tirones
// (cuadros donde lo dibujado acelera muy distinto que el auto real).
//  "antes": el RemoteCar de antes de la red nueva (commit 78818d2), con el canal confiable y en orden (si se pierde un paquete
//           los siguientes esperan al reenvío).
//  "ahora": src/remoteCar.js, con el canal sin reenvíos (y con el confiable, que es lo único que hay por servidor).
//  "N ms atrás": dibujarlo en el pasado interpolando entre estados reales (se descartó: ver los números).
import * as THREE from 'three';
import { execSync } from 'node:child_process';
import { CarSim } from '../src/carSim.js';
import { R12 } from '../src/vehicles.js';
import { RemoteCar } from '../src/remoteCar.js';

const flat = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } };

// --- el RemoteCar de antes, sacado del commit 78818d2
let OldRemote = null;
try {
  const src = execSync('git show 78818d2:src/mp.js', { encoding: 'utf8' });
  const a = src.indexOf('export class RemoteCar');
  if (a >= 0) {
    const b = src.indexOf('\n}\n', a) + 2;
    OldRemote = new Function('Vector3', src.slice(a, b).replace('export class', 'return class'))(THREE.Vector3);
  }
} catch { /* sin git */ }

// --- recorrido de verdad
const DT = 1 / 120, DUR = 32;
const truth = [];
{
  const s = new CarSim(flat, R12); s.setSpec(R12); s.reset(0, 0, 0); s.yaw = 0;
  if ('engineOn' in s) s.engineOn = true;
  s.manual = false;
  for (let t = 0; t < DUR; t += DT) {
    const inp = { throttle: 1, brake: 0, steer: 0, handbrake: false, noReverse: true };
    if (t > 6 && t < 14) { inp.throttle = 0.7; inp.steer = 0.7 * Math.sin(2 * Math.PI * 0.5 * (t - 6)); }
    else if (t >= 14 && t < 16) { inp.throttle = 0; inp.brake = 1; }
    else if (t >= 16 && t < 21) inp.steer = 0.3;
    else if (t >= 21 && t < 23) { inp.throttle = 0; inp.handbrake = true; inp.steer = 1; }
    else if (t >= 23) inp.steer = -0.5 * Math.sin(2 * Math.PI * (t - 23));
    s.step(DT, inp);
    truth.push({ t: t + DT, p: [s.pos.x, s.pos.y, s.pos.z], v: [s.vel.x, s.vel.y, s.vel.z], y: s.yaw, st: s.steer });
  }
}
const truthAt = (t) => {
  const i = Math.min(truth.length - 1, Math.max(0, Math.round(t / DT) - 1));
  return truth[i];
};

// --- red simulada (semilla fija: siempre los mismos números)
function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
const r2 = (v) => Math.round(v * 100) / 100;

function run(net, kind, delay = 0) {
  const R = rng(12345);
  const exp = () => -Math.log(1 - R() * 0.999);
  // mensajes con su hora de llegada
  const arr = [];
  let lastDeliver = 0, n = 0;
  for (let t = 0.04; t < DUR; t += 0.04) {
    const T = truthAt(t);
    const m = { t: 's', p: T.p.map(r2), v: T.v.map(r2), y: r2(T.y), st: r2(T.st), ts: Math.round(t * 1000), n: n++ };
    let at = t + (net.lat + exp() * net.jit) / 1000;
    const lost = R() < net.loss;
    if (kind === 'antes' || kind === 'confiable') {
      if (lost) at += (2 * net.lat + 200) / 1000; // reenvío (RTO mínimo ~200 ms)
      at = Math.max(at, lastDeliver); // en orden: espera a los anteriores
      lastDeliver = at;
      arr.push({ at, m });
    } else if (!lost) arr.push({ at, m });
  }
  arr.sort((a, b) => a.at - b.at);
  let now = 0;
  const rc = kind === 'antes' ? new OldRemote(flat) : new RemoteCar(flat, () => now * 1000 + net.skew);
  if (kind !== 'antes') rc.delay = delay;
  const F = 1 / 60;
  let k = 0;
  const errs = [], disp = [], tru = [];
  for (now = 0; now < DUR; now += F) {
    while (k < arr.length && arr[k].at <= now) rc.setState(arr[k++].m, now * 1000);
    rc.update(F, now * 1000);
    if (now < 2 || !rc.last) continue;
    const T = truthAt(now);
    errs.push(Math.hypot(rc.pos.x - T.p[0], rc.pos.z - T.p[2]));
    disp.push([rc.pos.x, rc.pos.z]); tru.push([T.p[0], T.p[2]]);
  }
  // tirones: cuadros donde lo dibujado se mueve a una velocidad muy distinta de la del auto real
  // (más de 1,5 m/s de diferencia en ese cuadro = un salto de 2,5 cm que no estaba en el movimiento)
  let jerks = 0;
  const ex = [];
  for (let i = 1; i < disp.length; i++) {
    const vx = (disp[i][0] - disp[i - 1][0]) / F - (tru[i][0] - tru[i - 1][0]) / F;
    const vz = (disp[i][1] - disp[i - 1][1]) / F - (tru[i][1] - tru[i - 1][1]) / F;
    const e = Math.hypot(vx, vz);
    ex.push(e);
    if (e > 1.5) jerks++;
  }
  errs.sort((a, b) => a - b); ex.sort((a, b) => a - b);
  const q = (A, f) => A[Math.min(A.length - 1, Math.floor(A.length * f))];
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  return { mean, p95: q(errs, 0.95), max: errs[errs.length - 1], jerk: (100 * jerks) / ex.length, ex99: q(ex, 0.99) };
}

const NETS = [
  { name: 'directo, buena red', lat: 20, jit: 4, loss: 0, skew: 0 },
  { name: 'wifi con variación', lat: 35, jit: 25, loss: 0.02, skew: 3 },
  { name: 'por servidor (Render)', lat: 105, jit: 20, loss: 0.005, skew: 8 },
  { name: 'datos móviles malos', lat: 80, jit: 60, loss: 0.06, skew: 10 },
];
const fmt = (r) => `error medio ${r.mean.toFixed(2)} m · 95 % ${r.p95.toFixed(2)} m · máx ${r.max.toFixed(1)} m · tirones ${r.jerk.toFixed(1).padStart(4)} % de los cuadros`;
for (const N of NETS) {
  console.log(`— ${N.name} (demora ${N.lat} ms, variación ~${N.jit} ms, pérdida ${(N.loss * 100).toFixed(1)} %)`);
  if (OldRemote) console.log('  antes            ', fmt(run(N, 'antes')));
  console.log('  ahora            ', fmt(run(N, 'ahora', 0)));
  console.log('  ahora, confiable ', fmt(run(N, 'confiable', 0)), '(servidor WebSocket: no hay canal sin reenvíos)');
  for (const d of [0.06, 0.1]) console.log(`  ahora, ${d * 1000} ms atrás `.padEnd(19), fmt(run(N, 'ahora', d)));
}
