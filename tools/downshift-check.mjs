// Rebajes en caja manual del R12: a qué velocidad entra cada uno y cuánto frena el motor.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12 } from '../src/vehicles.js';
const T = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } };
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false }, o);
const mk = (gear, kmh) => { const s = new CarSim(T, R12); s.manual = true; s.setSpec(R12); s.reset(0, 0, 0); s.gear = gear; s.vel.set(0, 0, kmh / 3.6); for (let i = 0; i < 12; i++) s.step(1 / 120, inp({})); return s; };
for (const [from, kmh] of [[4, 140], [4, 110], [4, 90], [3, 90], [3, 70], [2, 60], [2, 40]]) {
  const s = mk(from, kmh), v0 = s.forwardSpeed * 3.6, ok = s.shift(-1);
  for (let i = 0; i < 120; i++) s.step(1 / 120, inp({}));
  console.log(`${from}ª→${from - 1}ª a ${v0.toFixed(0)} km/h: ${ok ? 'entra' : 'NO entra (pasaría el motor de vueltas)'} · marcha ${s.gear}, ${s.rpm | 0} rpm, 1 s después ${(s.forwardSpeed * 3.6).toFixed(1)} km/h`);
}
// freno motor: 1 s soltando en 4ª vs en 2ª a 60 km/h
for (const g of [4, 3, 2]) { const s = mk(g, 60); const v0 = s.forwardSpeed; for (let i = 0; i < 240; i++) s.step(1 / 120, inp({})); console.log(`soltando en ${g}ª desde 60 km/h, 2 s: pierde ${((v0 - s.forwardSpeed) * 3.6).toFixed(1)} km/h (${s.rpm | 0} rpm)`); }
