// La altura: 0-100, máxima y subida al 8 % a nivel del mar y en la Cuesta (node tools/alt-check.mjs)
import * as THREE from 'three';
import { CarSim, airAt } from '../src/carSim.js';
import { R12, P504 } from '../src/vehicles.js';
const flat = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } };
const g = 0.08, nn = new THREE.Vector3(0, 1, -g).normalize();
const hill = { ...flat, heightAt: (x, z) => z * g, normalAt: (x, z, n) => (n || new THREE.Vector3()).copy(nn) };
const inp = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, noReverse: true }, o);
for (const alt of [0, 2200, 3322]) {
  const a = airAt(alt);
  console.log(`\n${alt} m: aire ${(a.rho * 100).toFixed(0)} %, potencia ${(a.power * 100).toFixed(0)} %`);
  for (const spec of [R12, P504]) {
    const s = new CarSim(flat, spec); s.setSpec(spec); s.altitude0 = alt; s.reset(0, 0, 0);
    let t = 0, t100 = null, top = 0;
    for (let i = 0; i < 120 * 120; i++) { s.step(1 / 120, inp({ throttle: 1 })); t += 1 / 120; if (!t100 && s.forwardSpeed * 3.6 >= 100) t100 = t; top = Math.max(top, s.forwardSpeed * 3.6); }
    const h = new CarSim(hill, spec); h.setSpec(spec); h.altitude0 = alt; h.reset(0, 0, 0);
    let v = 0; for (let i = 0; i < 120 * 60; i++) { h.step(1 / 120, inp({ throttle: 1 })); v = Math.max(v, h.forwardSpeed * 3.6); }
    const c = new CarSim(flat, spec); c.setSpec(spec); c.altitude0 = alt; c.reset(0, 0, 0);
    for (let i = 0; i < 120 * 240; i++) c.step(1 / 120, inp({ throttle: 0.55 }));
    console.log(`  ${spec.id}: 0-100 ${t100?.toFixed(1)} s · máxima ${top.toFixed(0)} km/h · subiendo al 8 % ${v.toFixed(0)} km/h · agua tras 4 min a medio pie ${c.temp.toFixed(0)} °C`);
  }
}
