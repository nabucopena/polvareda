// Vuelcos en tierra: freno de mano doblando y derrapes de costado (node tools/roll-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12, P504 } from '../src/vehicles.js';

const SURF = { asfalto: 1, camino: 0.62, ripio: 0.55, tierra: 0.5, arena: 0.35, pasto: 0.5 };
const mkT = (kind) => ({ heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => SURF[kind], surfaceAt: () => ({ grip: SURF[kind], kind, drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } });
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false }, o);
const dt = 1 / 120;

for (const spec of [R12, P504]) {
  console.log(`\n== ${spec.id} ==`);
  for (const kind of ['camino', 'ripio', 'tierra', 'arena']) {
    const row = [];
    // freno de mano con volante a fondo, a varias velocidades
    for (const kmh of [40, 60, 80]) {
      const s = new CarSim(mkT(kind), spec); s.setSpec(spec); s.damageOn = false; s.reset(0, 0, 0); s.gear = 2;
      s.vel.set(0, 0, kmh / 3.6); s.forwardSpeed = kmh / 3.6;
      let maxRoll = 0;
      for (let i = 0; i < 360; i++) { s.step(dt, inp({ steer: i < 240 ? 1 : 0, handbrake: i < 90, throttle: i > 90 && i < 240 ? 0.5 : 0 })); maxRoll = Math.max(maxRoll, Math.abs(s.roll)); }
      row.push(`${kmh}: ${s.overState !== 'ok' ? 'VUELCA' : `ok (${((maxRoll * 180) / Math.PI).toFixed(0)}°)`}`);
    }
    // derrape puro de costado (como llegando cruzado): a qué velocidad lateral vuelca
    let flip = null;
    for (let v = 10; v <= 70 && flip == null; v += 5) {
      const s = new CarSim(mkT(kind), spec); s.setSpec(spec); s.damageOn = false; s.reset(0, 0, 0); s.gear = 2;
      s.vel.set(v / 3.6, 0, 0.1); // de costado
      for (let i = 0; i < 240; i++) s.step(dt, inp({}));
      if (s.overState !== 'ok') flip = v;
    }
    console.log(`${kind.padEnd(7)} freno de mano a fondo de volante → ${row.join(' · ')} | de costado vuelca desde ${flip ?? '>70'} km/h`);
  }
}
