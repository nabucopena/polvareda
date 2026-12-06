// ¿Usar mal la caja calienta más? (node tools/heat-gear-check.mjs)
// Mismo auto, misma velocidad sostenida durante 5 minutos, en distintas marchas: temperatura del agua.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { VEHICLES } from '../src/vehicles.js';
const mk = (slope) => ({ heightAt: (x, z) => z * slope, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, -slope).normalize(), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const DT = 1 / 120;
function hold(spec, slope, kmh, gear, secs = 300, ambient = 30) {
  const s = new CarSim(mk(slope), spec); s.manual = true; s.setSpec(spec); s.reset(0, 0, 0); if ('engineOn' in s) s.engineOn = true;
  s.ambient = ambient; s.vel.set(0, 0, kmh / 3.6);
  for (let g = 0; g < gear; g++) { s.gear = g + 1; }
  let tMax = s.temp, rpm = 0, n = 0, lim = 0;
  for (let i = 0; i < secs / DT; i++) {
    const err = kmh / 3.6 - s.forwardSpeed;
    const throttle = Math.max(0, Math.min(1, 0.3 + err * 0.8));
    s.step(DT, { throttle, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: true });
    tMax = Math.max(tMax, s.temp); rpm += s.rpm; n++;
    if (s.rpm > spec.drive.redline - 50) lim++;
  }
  return `${s.temp.toFixed(0).padStart(3)} °C (${Math.round(rpm / n)} rpm, ${Math.round(s.forwardSpeed * 3.6)} km/h${s.seized ? ', SE PLANTÓ' : ''})`;
}
for (const id of ['r12', 'falcon', 'c3cv']) {
  const spec = VEHICLES.find((v) => v.id === id);
  const G = spec.drive.gears.length;
  console.log(`— ${spec.name}`);
  for (const [name, slope, kmh] of [['llano a 50 km/h', 0, 50], ['subida del 8 % a 40 km/h', 0.08, 40]]) {
    const cols = [];
    for (let g = 1; g <= G; g++) cols.push(`${g}ª ${hold(spec, slope, kmh, g)}`);
    console.log(`  ${name.padEnd(26)} ${cols.join(' · ')}`);
  }
}
