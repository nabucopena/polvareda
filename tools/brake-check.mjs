// Frenos del R12 en una bajada larga: frenando para mantener 50 km/h en 4ª o en 2ª (freno motor).
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12 } from '../src/vehicles.js';
const mkT = (grade) => { const n = new THREE.Vector3(0, 1, grade).normalize(); return { heightAt: (x, z) => -z * grade, normalAt: (x, z, o) => (o || new THREE.Vector3()).copy(n), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e7, maxZ: 1e7 } }; };
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false }, o);
function run(label, grade, gear, kmh = 50, mins = 4) {
  const s = new CarSim(mkT(grade), R12); s.setSpec(R12); s.reset(0, 0, 0);
  s.manual = true; s.gear = gear;
  const out = [];
  for (let i = 0; i < mins * 60 * 120; i++) {
    const v = s.forwardSpeed * 3.6;
    const b = v > kmh ? Math.min(1, (v - kmh) / 8 + 0.15) : 0;
    s.step(1 / 120, inp({ throttle: v < kmh - 3 ? 0.3 : 0, pedal: b, brake: b }));
    if (i % (30 * 120) === 30 * 120 - 1) out.push(`${s.brakeT.toFixed(0)}°`);
  }
  // después: frenada fuerte de 80 a 0 con los frenos así
  const T = s.brakeT;
  console.log(`${label}: cada 30 s ${out.join(' ')} · frenan al ${(s.brakeFade * 100).toFixed(0)} % · ${(s.forwardSpeed * 3.6).toFixed(0)} km/h`);
  return T;
}
function stop(T) {
  const s = new CarSim(mkT(0), R12); s.setSpec(R12); s.reset(0, 0, 0); s.manual = true; s.gear = 0;
  s.vel.set(0, 0, 100 / 3.6); s.brakeT = T; s.brakeFade = 1 - 0.6 * Math.min(1, Math.max(0, (T - 300) / 350));
  let d = 0; for (let i = 0; i < 30 * 120 && s.speed > 0.3; i++) { s.step(1 / 120, inp({ pedal: 1, brake: 1 })); d += s.speed / 120; }
  return d.toFixed(0);
}
run('bajada 8 %, 50 km/h en 4ª (todo con el freno)', 0.08, 4);
run('bajada 8 %, 50 km/h en 2ª (freno motor)', 0.08, 2);
run('bajada 12 %, 50 km/h en 4ª', 0.12, 4);
console.log(`100–0 con frenos fríos: ${stop(40)} m · a 400 °C: ${stop(400)} m · a 600 °C: ${stop(600)} m`);
