// El 3CV contra el R12: aceleración, máxima, cabeceo frenando, inclinación en curva y pozos
// de un solo eje (node tools/c3cv-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { TRUCK, R12, P504, C3CV, FALCON, NIVA, C10 } from '../src/vehicles.js';
const deg = (r) => ((r * 180) / Math.PI).toFixed(1);
const mk = (heightAt) => ({ heightAt, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const flat = mk(() => 0);
const inp = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, noReverse: true }, o);
const DT = 1 / 120;
function car(spec, T = flat) { const s = new CarSim(T, spec); s.setSpec(spec); s.reset(0, 0, 0); if ('engineOn' in s) s.engineOn = true; return s; }
for (const spec of [TRUCK, R12, P504, C3CV, FALCON, NIVA, C10]) {
  // aceleración y máxima
  let s = car(spec), t = 0, t60 = null, t96 = null, t100 = null, top = 0;
  for (let i = 0; i < 180 / DT; i++) { s.step(DT, inp({ throttle: 1 })); t += DT; const v = s.forwardSpeed * 3.6; if (!t60 && v >= 60) t60 = t; if (!t96 && v >= 96) t96 = t; if (!t100 && v >= 100) t100 = t; top = Math.max(top, v); }
  // frenada fuerte desde 80: cabeceo máximo y distancia
  s = car(spec); s.vel.set(0, 0, 80 / 3.6);
  for (let i = 0; i < 1 / DT; i++) s.step(DT, inp({ throttle: 0.3 }));
  let pitch = 0, z0 = s.pos.z;
  for (let i = 0; i < 8 / DT && s.forwardSpeed > 0.3; i++) { s.step(DT, inp({ brake: 1, pedal: 1 })); pitch = Math.max(pitch, Math.abs(s.pitch)); }
  const stop = s.pos.z - z0;
  // curva al límite: 60 km/h y volante creciendo, inclinación máxima mientras no vuelque
  s = car(spec); s.vel.set(0, 0, 60 / 3.6);
  let roll = 0, lat = 0;
  for (let i = 0; i < 6 / DT; i++) { s.step(DT, inp({ throttle: 0.6, steer: Math.min(1, i * DT / 4) })); if (s.overState === 'ok') { roll = Math.max(roll, Math.abs(s.sRoll)); lat = Math.max(lat, Math.abs(s.aLatF || 0)); } }
  // loma de 10 cm a 50 km/h: cuánto se mueve la carrocería (cabeceo) y aceleración vertical
  const bump = mk((x, z) => (z > 20 && z < 20.6 ? 0.1 * Math.sin(((z - 20) / 0.6) * Math.PI) : 0));
  s = car(spec, bump); s.pos.y = 0; s.vel.set(0, 0, 50 / 3.6);
  let bp = 0, ay = 0, vy0 = 0;
  for (let i = 0; i < 2 / DT; i++) { s.step(DT, inp({ throttle: 0.4 })); bp = Math.max(bp, Math.abs(s.pitch)); ay = Math.max(ay, Math.abs(s.vel.y - vy0) / DT); vy0 = s.vel.y; }
  console.log(`${spec.id.padEnd(5)} 0-60 ${t60?.toFixed(1)} s · 0-96 ${t96?.toFixed(1) ?? '-'} s · 0-100 ${t100?.toFixed(1) ?? '-'} s · máx ${top.toFixed(0)} km/h · frenando de 80: ${stop.toFixed(1)} m, cabeceo ${deg(pitch)}° · curva: inclinación ${deg(roll)}° con ${(lat / 9.81).toFixed(2)} g · loma de 10 cm: cabeceo ${deg(bp)}°, golpe ${(ay / 9.81).toFixed(2)} g`);
}
// La interconexión: serrucho de 4 cm cada 2,4 m (justo la distancia entre ejes del 3CV) a 40 km/h,
// con y sin el resorte compartido. Con él, cuando la de adelante sube la de atrás baja: cabecea en
// vez de sacudir todo el auto.
const wash = mk((x, z) => 0.02 * Math.sin((z / 2.4) * Math.PI));
for (const L of [0, C3CV.interlink]) {
  const s = car({ ...C3CV, interlink: L }, wash); s.vel.set(0, 0, 40 / 3.6);
  let a2 = 0, n = 0, pm = 0, vy0 = 0, q2 = 0, pr0 = 0;
  for (let i = 0; i < 8 / DT; i++) { s.step(DT, inp({ throttle: 0.35 })); if (i > 2 / DT) { const a = (s.vel.y - vy0) / DT; a2 += a * a; n++; pm = Math.max(pm, Math.abs(s.pitch)); const q = (s.pitchRate - pr0) / DT; q2 += q * q; } vy0 = s.vel.y; pr0 = s.pitchRate; }
  console.log(`serrucho, interconexión ${L}: sacudón vertical ${(Math.sqrt(a2 / n) / 9.81).toFixed(2)} g rms, cabeceo ${deg(pm)}°, sacudón de cabeceo ${Math.sqrt(q2 / n).toFixed(1)} rad/s² rms`);
}
