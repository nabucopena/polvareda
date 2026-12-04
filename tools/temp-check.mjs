// Temperatura del agua del R12: andando tranquilo, subiendo a fondo una cuesta de 10 % en 2ª, y con el radiador roto.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12 } from '../src/vehicles.js';
const mkT = (grade) => { const n = new THREE.Vector3(0, 1, -grade).normalize(); return { heightAt: (x, z) => z * grade, normalAt: (x, z, o) => (o || new THREE.Vector3()).copy(n), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e7, maxZ: 1e7 } }; };
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false }, o);
function run(label, grade, { manualGear = null, throttle = 1, front = 0, mins = 6, cruise = null } = {}) {
  const s = new CarSim(mkT(grade), R12); s.setSpec(R12); s.reset(0, 0, 0);
  if (manualGear) { s.manual = true; s.gear = manualGear; }
  s.damage.front = front;
  const out = [];
  for (let i = 0; i < mins * 60 * 120; i++) {
    let th = throttle;
    if (cruise) th = s.forwardSpeed * 3.6 < cruise ? 0.6 : 0.2;
    s.step(1 / 120, inp({ throttle: s.engineOn ? th : 0 }));
    if (i % (60 * 120) === 60 * 120 - 1) out.push(`${(s.temp).toFixed(0)}°C`);
  }
  console.log(`${label}: ${(s.forwardSpeed * 3.6).toFixed(0)} km/h, ${s.fuelFlow.toFixed(1)} l/h · por minuto: ${out.join(' ')}${s.seized ? ' · SE PLANTÓ' : ''} · agua ${(s.coolant * 100).toFixed(0)} %`);
}
run('llano, 100 km/h', 0, { cruise: 100 });
run('cuesta 10 %, a fondo (caja automática)', 0.1);
run('cuesta 10 %, a fondo en 2ª', 0.1, { manualGear: 2 });
run('cuesta 10 %, a fondo en 1ª', 0.1, { manualGear: 1 });
run('cuesta 10 %, a fondo, trompa rota 60 %', 0.1, { front: 0.6 });
run('llano 100 km/h, trompa rota 80 %', 0, { cruise: 100, front: 0.8, mins: 8 });
