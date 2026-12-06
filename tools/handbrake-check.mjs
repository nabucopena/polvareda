// Giro con freno de mano (node tools/handbrake-check.mjs [auto] [km/h]): cómo gira la carrocería
// (yaw) y cuánto se cruza respecto de hacia dónde va (ángulo de deriva), cuadro por cuadro.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { VEHICLES } from '../src/vehicles.js';
const flat = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: process.argv[4] || 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } };
const DT = 1 / 120;
const spec = VEHICLES.find((v) => v.id === (process.argv[2] || 'r12'));
const kmh = Number(process.argv[3] || 60);
const s = new CarSim(flat, spec); s.manual = false; s.setSpec(spec); s.reset(0, 0, 0); s.engineOn = true;
s.vel.set(0, 0, kmh / 3.6);
for (let i = 0; i < 30; i++) s.step(DT, { throttle: 0.3, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: true });
const deg = (r) => ((r * 180) / Math.PI).toFixed(0).padStart(4);
const y0 = s.yaw;
let prevRate = 0, maxJerk = 0, out = [];
for (let i = 0; i < 4 / DT; i++) {
  const hb = i * DT < Number(process.env.HB || 1.2);
  s.step(DT, { throttle: 0, brake: 0, pedal: 0, steer: hb ? -1 : 0, handbrake: hb, noReverse: true });
  const vdir = Math.atan2(s.vel.x, s.vel.z), sp = Math.hypot(s.vel.x, s.vel.z);
  let beta = Math.atan2(Math.sin(s.yaw - vdir), Math.cos(s.yaw - vdir));
  const acc = (s.yawRate - prevRate) / DT; prevRate = s.yawRate;
  if (i > 2 && Math.abs(acc) > maxJerk) { maxJerk = Math.abs(acc); globalThis.tMax = i * DT; globalThis.stMax = s.overState; }
  if (i % 6 === 0) out.push(`${(i * DT).toFixed(2)}s giro ${deg(s.yaw - y0)}° · cruzado ${sp > 0.5 ? deg(beta) : '   -'}° · ${(sp * 3.6).toFixed(0).padStart(3)} km/h · yawRate ${(s.yawRate * 57.3).toFixed(0).padStart(4)}°/s · aceleración de giro ${(acc * 57.3).toFixed(0).padStart(6)}°/s²${hb ? ' (freno de mano)' : ''}`);
}
console.log(out.join('\n'));
console.log(`aceleración de giro máxima: ${(maxJerk * 57.3).toFixed(0)}°/s² a los ${globalThis.tMax.toFixed(2)} s (${globalThis.stMax})`);
