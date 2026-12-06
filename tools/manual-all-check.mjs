// Caja manual en todos los autos reales: arranca en 1ª, pasa los cambios cerca del corte y mide 0–100
// y la máxima, contra la automática (node tools/manual-all-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { VEHICLES } from '../src/vehicles.js';
const flat = { heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } };
const DT = 1 / 120;
for (const spec of VEHICLES.filter((v) => v.drive)) {
  const out = [];
  for (const manual of [false, true]) {
    const s = new CarSim(flat, spec); s.manual = manual; s.setSpec(spec); s.reset(0, 0, 0); if ('engineOn' in s) s.engineOn = true;
    if (manual) s.shift(1);
    let t = 0, t100 = null, top = 0, gears = new Set(), last = -9;
    const red = spec.drive.redline ?? spec.drive.maxRpm ?? 6000;
    for (let i = 0; i < 120 / DT; i++) {
      // como un piloto: cambia cerca del corte y no vuelve a tocar la palanca hasta que entró la marcha
      if (manual && t - last > 1 && s.rpm > (spec.drive.upshift ?? red * 0.93) && s.gear < spec.drive.gears.length && s.shift(1)) last = t;
      s.step(DT, { throttle: 1, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: true });
      t += DT; const v = s.forwardSpeed * 3.6; gears.add(s.gear);
      if (!t100 && v >= 100) t100 = t; top = Math.max(top, v);
    }
    out.push(`${manual ? 'manual' : 'autom.'} 0–100 ${t100 ? t100.toFixed(1) + ' s' : '—'} · máx ${top.toFixed(0)} km/h · marchas ${[...gears].filter((g) => g > 0).join('')}`);
  }
  console.log(spec.id.padEnd(7), out.join('   |   '));
}
