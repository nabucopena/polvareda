// Hidroplaneo (node tools/hydro-check.mjs): charco de 6 mm de un solo lado en recta, y de lado a
// lado en una curva, a varias velocidades, con el asfalto empapado.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12, P504 } from '../src/vehicles.js';
const T = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } };
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: true }, o);
const dt = 1 / 120;
for (const spec of [R12, P504]) {
  console.log(`\n== ${spec.id} ==`);
  for (const kmh of [60, 80, 95, 110]) {
    // recta: charco de 20 m sólo del lado izquierdo (x > 0)
    const s = new CarSim(T, spec); s.setSpec(spec); s.reset(0, 0, 0); s.gear = spec.drive.gears.length; s.wet = 1;
    s.vel.set(0, 0, kmh / 3.6); s.forwardSpeed = kmh / 3.6;
    s.waterFilm = (x, z) => (z > 20 && z < 40 && x > 0 ? 6 : 0);
    let maxH = 0, yaw = null;
    for (let i = 0; i < 240; i++) { s.step(dt, inp({ throttle: 0.4 })); maxH = Math.max(maxH, s.hydro); if (s.pos.z > 40 && yaw == null) yaw = s.yaw; }
    const line1 = `recta, charco a la izquierda: flota ${(maxH * 100).toFixed(0)} % · al salir del charco giró hacia el charco ${((yaw * 180) / Math.PI).toFixed(1)}° · 1 s después corrido ${s.pos.x.toFixed(2)} m`;
    // curva de radio ~150 m con el charco de lado a lado: ¿sigue doblando?
    const c = new CarSim(T, spec); c.setSpec(spec); c.reset(0, 0, 0); c.gear = spec.drive.gears.length; c.wet = 1;
    c.vel.set(0, 0, kmh / 3.6); c.forwardSpeed = kmh / 3.6;
    const want = kmh / 3.6 / 150;
    let st = 0;
    for (let i = 0; i < 360; i++) { st += (want - Math.abs(c.yawRate)) * 0.02; c.step(dt, inp({ throttle: 0.4, steer: -st })); }
    const y0 = c.yawRate; c.waterFilm = () => 6;
    let ymin = Infinity; for (let i = 0; i < 60; i++) { c.step(dt, inp({ throttle: 0.4, steer: -st })); ymin = Math.min(ymin, Math.abs(c.yawRate)); }
    console.log(`${kmh} km/h · ${line1} | curva: giro ${y0.toFixed(2)} → ${ymin.toFixed(2)} rad/s en el charco`);
  }
  // sin charcos, sólo mojado: no tiene que pasar nada
  const s = new CarSim(T, spec); s.setSpec(spec); s.reset(0, 0, 0); s.gear = spec.drive.gears.length; s.wet = 1; s.waterFilm = () => 0;
  s.vel.set(0, 0, 120 / 3.6); let mh = 0; for (let i = 0; i < 240; i++) { s.step(dt, inp({ throttle: 0.6 })); mh = Math.max(mh, s.hydro); }
  console.log(`mojado sin charcos a 120 km/h: flota ${(mh * 100).toFixed(0)} %`);
}
