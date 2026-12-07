// Pendiente máxima que sube cada auto arrancando parado en 1ª (12 s a fondo): node tools/slope-check.mjs unimog
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { vehicleById } from '../src/vehicles.js';
const id = process.argv[2] || 'unimog';
const spec = vehicleById(id); if (!spec?.drive) { console.log('sin ficha: ' + id); process.exit(); }
const mkT = (kind, g) => { const n = new THREE.Vector3(0, 1, -g).normalize(); return { heightAt: (x, z) => z * g, normalAt: (x, z, o) => (o || new THREE.Vector3()).copy(n), roadAt: () => (kind === 'asfalto' ? 1 : 0.85), surfaceAt: () => ({ grip: 1, kind, drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } }; };
const inp = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, noReverse: true }, o);
function climbs(kind, g, mode) {
  const s = new CarSim(mkT(kind, g), spec); s.setSpec(spec); s.reset(0, 0, 0);
  s.manual = true; s.gear = 1;
  if (mode >= 1) s.centerLock = true; if (mode >= 2) s.axleLock = true; if (mode === 3) s.lowRange = true;
  for (let i = 0; i < 240; i++) s.step(1 / 120, inp({ brake: 1 }));
  const z0 = s.pos.z;
  for (let i = 0; i < 120 * 12; i++) s.step(1 / 120, inp({ throttle: 1 }));
  return (s.pos.z - z0) > 5;
}
const modes = spec.drive.partTime ? [['4x2', 0], ['4x4', 1], ['4x4+bloq', 2]] : spec.drive.awd ? [['4H libre', 0], ['4H trabado', 1], ['4L', 3]] : [['', 0]];
for (const kind of ['tierra', 'asfalto']) {
  const out = [];
  for (const [name, m] of modes) {
    let best = 0;
    for (let pct = 5; pct <= 150; pct += 5) { if (climbs(kind, pct / 100, m)) best = pct; else break; }
    out.push(`${name} ${best}% (${(Math.atan(best / 100) * 57.3).toFixed(0)}°)`);
  }
  console.log(`${spec.name}, ${kind}, en 1ª: ` + out.join(' · '));
}
