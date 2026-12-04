import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { TRUCK, R12 } from '../src/vehicles.js';
const T = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } };
for (const [name, spec] of [['truck', TRUCK], ['r12', R12]]) for (const manual of [false, true]) {
  if (manual && !spec.drive) continue;
  const s = new CarSim(T, spec); s.manual = manual; s.setSpec(spec); s.reset(0, 0, 0);
  const inp = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, noReverse: false }, o);
  for (let i = 0; i < 120; i++) s.step(1 / 120, inp({}));
  const log = [];
  if (manual) { s.shift(-1); s.shift(-1); } // N, R
  for (let i = 0; i < 120 * 6; i++) { s.step(1 / 120, inp(manual ? { throttle: 1 } : { brake: 1 })); if (i % 120 === 119) log.push((s.forwardSpeed * 3.6).toFixed(1)); }
  console.log(name, manual ? 'manual R+W' : 'auto S', 'gear', s.gear, 'km/h:', log.join(' '));
}
