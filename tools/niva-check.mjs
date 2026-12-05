// El Niva contra los 4x2 en una subida de tierra suelta y en arena (node tools/niva-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12, P504, FALCON, NIVA } from '../src/vehicles.js';
const mk = (slope, surf) => ({ heightAt: (x, z) => z * slope, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, -slope).normalize(), roadAt: () => surf.grip, surfaceAt: () => surf, limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const inp = { throttle: 1, brake: 0, steer: 0, handbrake: false, noReverse: true };
function climb(spec, slope, surf, opts = {}) {
  const T = mk(slope, surf);
  const s = new CarSim(T, spec); s.setSpec(spec); s.reset(0, 0, 0); s.yaw = 0;
  if ('engineOn' in s) s.engineOn = true;
  Object.assign(s, opts);
  for (let t = 0; t < 20; t += 1 / 120) s.step(1 / 120, inp);
  return `${(s.pos.z).toFixed(0).padStart(4)} m, ${(Math.hypot(s.vel.x, s.vel.z) * 3.6).toFixed(0).padStart(3)} km/h`;
}
const LOOSE = { kind: 'tierra', grip: 0.42, drag: 1.8, visc: 0.25 };
const SAND = { kind: 'arena', grip: 0.42, drag: 3.5, visc: 0.35 };
for (const [name, slope, surf] of [['tierra suelta, 25 %', 0.25, LOOSE], ['tierra suelta, 40 %', 0.4, LOOSE], ['arena, 15 %', 0.15, SAND]]) {
  console.log(`— ${name}: recorrido en 20 s desde parado, a fondo`);
  for (const spec of [R12, P504, FALCON]) console.log('  ' + spec.id.padEnd(22), climb(spec, slope, surf));
  console.log('  ' + 'niva (central libre)'.padEnd(22), climb(NIVA, slope, surf));
  console.log('  ' + 'niva (trabado)'.padEnd(22), climb(NIVA, slope, surf, { centerLock: true }));
  console.log('  ' + 'niva (trabado + 4L)'.padEnd(22), climb(NIVA, slope, surf, { centerLock: true, lowRange: true }));
}
