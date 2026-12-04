// Cruzar agua con el R12: a qué velocidad tose y a cuál se para (distribuidor mojado).
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12 } from '../src/vehicles.js';
const n = new THREE.Vector3(0, 1, 0);
const T = (kind) => ({ heightAt: () => 0, normalAt: (x, z, o) => (o || new THREE.Vector3()).copy(n), roadAt: () => 1, surfaceAt: (x, z) => (z > 50 && z < 50 + 25 ? { grip: 0.6, kind, drag: 0.5, visc: 0.2 } : { grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e7, maxZ: 1e7 } });
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false }, o);
for (const kind of ['vado', 'agua']) for (const kmh of [15, 25, 40, 60]) {
  const s = new CarSim(T(kind), R12); s.setSpec(R12); s.reset(0, 0, 0); s.vel.set(0, 0, kmh / 3.6);
  let maxW = 0, misses = 0;
  for (let i = 0; i < 20 * 120; i++) {
    const v = s.forwardSpeed * 3.6;
    s.step(1 / 120, inp({ throttle: s.engineOn && v < kmh ? 0.7 : 0 }));
    maxW = Math.max(maxW, s.wetIgn); if (s.missT > 0) misses++;
  }
  console.log(`${kind} a ${kmh} km/h: distribuidor ${(maxW * 100).toFixed(0)} % mojado, ${s.drowned ? 'SE PARÓ' : s.engineOn ? 'sigue andando' : 'apagado'}, fallas ${(misses / 120).toFixed(1)} s`);
}
