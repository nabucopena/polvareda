// Prueba rápida de la caja manual del R12 en llano: arranca en N, pone 1ª y va subiendo a mano.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12 } from '../src/vehicles.js';
const T = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } };
const s = new CarSim(T, R12); s.manual = true; s.setSpec(R12); s.reset(0, 0, 0);
const inp = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, noReverse: false }, o);
const run = (sec, o) => { for (let i = 0; i < sec * 120; i++) s.step(1 / 120, inp(o)); };
run(1, {}); console.log('inicio: marcha', s.gear);
run(2, { throttle: 1 }); console.log('en N acelerando 2 s:', (s.forwardSpeed * 3.6).toFixed(1), 'km/h, rpm', s.rpm | 0);
s.shift(1);
let t = 0, hit100 = null;
for (let i = 0; i < 40 * 120; i++) {
  s.step(1 / 120, inp({ throttle: 1 })); t += 1 / 120;
  if (s.rpm > 5800 && s.gear < 4 && s.shiftT <= 0) { const g = s.gear; s.shift(1); console.log(`  ${g}ª→${s.gear}ª a ${(s.forwardSpeed * 3.6).toFixed(0)} km/h (${t.toFixed(1)} s)`); }
  if (!hit100 && s.forwardSpeed * 3.6 >= 100) hit100 = t;
}
console.log('0-100:', hit100?.toFixed(1), 's · a los 40 s:', (s.forwardSpeed * 3.6).toFixed(0), 'km/h en', s.gear + 'ª');
console.log('reducir de 4ª a 1ª a esa velocidad entra?', s.shift(-1) && s.shift(-1) && s.shift(-1), '→ marcha', s.gear);
console.log('poner R andando?', (() => { s.gear = 1; return s.shift(-1) && s.shift(-1); })(), '→ marcha', s.gear);
// En manual, la tecla de frenar/reversa (brake sin pedal) no hace nada; el pedal sí frena.
for (const [name, o] of [['S (frenar/reversa)', { brake: 1, pedal: 0 }], ['Espacio (pedal)', { brake: 1, pedal: 1, noReverse: true }]]) {
  s.reset(0, 0, 0); s.gear = 0; run(0.5, {}); s.shift(1);
  run(6, { throttle: 1 }); const v0 = s.forwardSpeed * 3.6;
  run(2, o); console.log(`manual, ${name} 2 s: de ${v0.toFixed(0)} a ${(s.forwardSpeed * 3.6).toFixed(0)} km/h, marcha ${s.gear}`);
}
