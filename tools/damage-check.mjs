// Resistencia al daño de cada auto (spec.tough) y choques entre autos de distinto peso
// (node tools/damage-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
const mk = (heightAt) => ({ heightAt, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const flat = mk(() => 0);
function car(spec, T = flat) { const s = new CarSim(T, spec); s.setSpec(spec); s.reset(0, 0, 0); if ('engineOn' in s) s.engineOn = true; return s; }
// Resistencia al daño de cada auto: mismo golpe, distinto resultado.
import { VEHICLES } from '../src/vehicles.js';
import { collideCars } from '../src/collide.js';
const pct = (v) => (v * 100).toFixed(1).padStart(5) + ' %';
for (const spec of VEHICLES) {
  const a = car(spec); a.yaw = 0;
  a.applyImpact(0, -1, 60 / 3.6);
  const b = car(spec); b.vel.set(0, 0, 20);
  for (let i = 0; i < 10; i++) b.plantHit(1.5);
  const c = car(spec); c.stoneHit({}, 1.2); c.vel.set(0, 0, 20); c.stoneHit({}, 1.2);
  console.log(spec.id.padEnd(7), 'pared a 60:', pct(a.damage.front), '· 10 matas espinosas a 72: susp', pct(b.damage.susp));
}
for (const [x, y] of [[VEHICLES[0], VEHICLES[3]], [VEHICLES[3], VEHICLES[0]], [VEHICLES[4], VEHICLES[1]], [VEHICLES[1], VEHICLES[4]], [VEHICLES[1], VEHICLES[1]]]) {
  const a = car(x), b = car(y);
  a.yaw = 0; b.yaw = Math.PI; a.pos.set(0, a.pos.y, 0); b.pos.set(0, b.pos.y, 2.0); a.vel.set(0, 0, 12.5); b.vel.set(0, 0, -12.5); b.pos.z = x.colF + y.colF + 0.6;
  collideCars(a, b);
  console.log(`${x.id} contra ${y.id} (de frente, 45 + 45 km/h): el ${x.id} queda con`, pct(a.damage.front), "de daño adelante");
}
