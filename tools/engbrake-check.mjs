// Freno motor: desaceleración soltando el acelerador en cada marcha (node tools/engbrake-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { VEHICLES } from '../src/vehicles.js';
const flat = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } };
const DT = 1 / 120;
const G = 9.81;
for (const spec of VEHICLES.filter((v) => v.drive)) {
  const D = spec.drive, cols = [];
  for (let g = 0; g <= D.gears.length; g++) {
    // velocidad de prueba: a 75 % del corte en esa marcha (en punto muerto, 60 km/h)
    const s = new CarSim(flat, spec); s.setSpec(spec); s.manual = true; s.reset(0, 0, 0);
    if ('engineOn' in s) s.engineOn = true;
    s.gear = g;
    const ratio = g ? D.gears[g - 1] * D.final : 0;
    const v = g ? (0.75 * D.redline * Math.PI / 30) * spec.wheelR / ratio : 60 / 3.6;
    s.vel.set(0, 0, v); s.rpm = g ? 0.75 * D.redline : D.idle;
    for (let i = 0; i < 60; i++) s.step(DT, { throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: true });
    const v0 = s.forwardSpeed;
    for (let i = 0; i < 120; i++) s.step(DT, { throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: true });
    const dec = (v0 - s.forwardSpeed) / 1 / G;
    cols.push(`${g ? g + 'ª' : 'N'} ${Math.round(v * 3.6)} km/h ${dec.toFixed(3)} g`);
  }
  console.log(spec.name.padEnd(22), cols.join(' · '));
}
