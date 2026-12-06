// Dodge 1500 automático contra la prueba de Corsa (node tools/d1500-check.mjs)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { VEHICLES } from '../src/vehicles.js';
const mk = (slope = 0) => ({ heightAt: (x, z) => z * slope, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, -slope).normalize(), roadAt: () => 1, surfaceAt: () => ({ grip: 1, kind: 'asfalto', drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const DT = 1 / 120;
const spec = VEHICLES.find((v) => v.id === process.argv[2] || v.id === 'd1500');
function car(slope) { const s = new CarSim(mk(slope), spec); s.manual = !spec.drive.converter ? true : false; s.setSpec(spec); s.reset(0, 0, 0); s.engineOn = true; if (s.manual) s.gear = 1; return s; }
const inp = (o) => ({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false, ...o });
// a fondo
{
  const s = car(0); const marks = [20, 40, 60, 80, 100, 120]; const out = []; let t = 0, dist = 0, d1000 = null, g = s.gear; const shifts = [];
  while (t < 90) { s.step(DT, inp({ throttle: 1 })); t += DT; dist += s.forwardSpeed * DT; const v = s.forwardSpeed * 3.6;
    if (marks.length && v >= marks[0]) out.push(`0–${marks.shift()} ${t.toFixed(1)} s`);
    if (s.gear !== g) { shifts.push(`${g}→${s.gear} a ${v.toFixed(0)} km/h`); g = s.gear; }
    if (d1000 === null && dist >= 1000) d1000 = t; }
  console.log('a fondo:', out.join(' · '), `· 1000 m ${d1000?.toFixed(1)} s · máxima ${(s.forwardSpeed * 3.6).toFixed(1)} km/h a ${s.rpm.toFixed(0)} rpm`);
  console.log('  cambios:', shifts.join(', '));
  console.log('  Corsa: 0–20 2,0 · 0–40 3,8 · 0–60 7,5 · 0–80 12 · 0–100 18 · 0–120 32 · 1000 m 41 · máx 143,65; cambia a 45/75/110');
}
// rpm parado a fondo (stall), un instante
{ const s = car(0); for (let i = 0; i < 30; i++) s.step(DT, inp({ throttle: 1 })); console.log(`arrancando a fondo: ${s.rpm.toFixed(0)} rpm a ${(s.forwardSpeed * 3.6).toFixed(1)} km/h`); }
// pisando poco
{ const s = car(0); let g = s.gear, t = 0; const sh = []; while (t < 40) { s.step(DT, inp({ throttle: 0.3 })); t += DT; if (s.gear !== g) { sh.push(`${g}→${s.gear} a ${(s.forwardSpeed * 3.6).toFixed(0)}`); g = s.gear; } } console.log('pisando 30 %:', sh.join(', '), `· ${(s.forwardSpeed * 3.6).toFixed(0)} km/h a ${s.rpm.toFixed(0)} rpm`); }
// arrastre (creep) sin pedales
{ const s = car(0); s.step(DT, inp({ throttle: 0.2 })); for (let i = 0; i < 20 / DT; i++) s.step(DT, inp({})); console.log(`en D sin pedales, llano: ${(s.forwardSpeed * 3.6).toFixed(1)} km/h`); }
{ const s = car(0.05); s.step(DT, inp({ throttle: 0.2 })); for (let i = 0; i < 20 / DT; i++) s.step(DT, inp({})); console.log(`en D sin pedales, subida 5 %: ${(s.forwardSpeed * 3.6).toFixed(1)} km/h`); }
// frenada
for (const v0 of [100, 120]) { const s = car(0); s.vel.set(0, 0, v0 / 3.6); s.gear = 4; let d = 0; s.step(DT, inp({ brake: 1, noReverse: true })); while (s.forwardSpeed > 0.3) { s.step(DT, inp({ brake: 1, noReverse: true })); d += s.forwardSpeed * DT; } console.log(`frenando de ${v0}: ${d.toFixed(1)} m (Corsa ${v0 === 100 ? 56.7 : 78.3})`); }
// kickdown a 60 km/h en 4ª
{ const s = car(0); s.vel.set(0, 0, 60 / 3.6); s.gear = 4; for (let i = 0; i < 60; i++) s.step(DT, inp({ throttle: 1 })); console.log(`a 60 en 4ª, a fondo: pasa a ${s.gear}ª (${s.rpm.toFixed(0)} rpm)`); }
// palanca en 2 a 100 km/h
{ const s = car(0); s.vel.set(0, 0, 70 / 3.6); s.gear = 4; s.shift(-1); s.shift(-1); let t = 0; const v0 = s.forwardSpeed; for (let i = 0; i < 3 / DT; i++) s.step(DT, inp({})); console.log(`palanca en 2 desde 70 km/h: queda en ${s.gear}ª, ${(s.forwardSpeed * 3.6).toFixed(0)} km/h tras 3 s (${s.rpm.toFixed(0)} rpm)`); }
{ const s = car(0); s.vel.set(0, 0, 100 / 3.6); s.gear = 4; for (let i = 0; i < 3 / DT; i++) s.step(DT, inp({})); console.log(`en D desde 100 sin acelerar: ${(s.forwardSpeed * 3.6).toFixed(0)} km/h tras 3 s, ${s.gear}ª`); }
// Palanca (como lo maneja el jugador: caja "de palanca", sim.manual = true)
{
  const s = new CarSim(mk(0), spec); s.manual = true; s.setSpec(spec); s.reset(0, 0, 0); s.initMechanics(spec);
  const st = () => `${s.gear === -1 ? 'R' : s.gear === 0 ? 'N' : (s.autoMax >= 4 ? 'D' : s.autoMax) + ' ' + s.gear + 'ª'} ${(s.forwardSpeed * 3.6).toFixed(1)} km/h`;
  const run = (secs, o) => { for (let i = 0; i < secs / DT; i++) s.step(DT, inp(o)); };
  const log = [`largada: ${st()}`];
  run(3, { throttle: 0.6 }); log.push(`acelerando 3 s: ${st()}`);
  log.push(`E andando para adelante (hacia R): ${s.shift(1) ? 'entró' : 'no entró'} → ${st()}`);
  log.push(`E otra vez: ${s.shift(1) ? 'entró' : 'no entró'} → ${st()}`);
  run(4, { brake: 1 }); log.push(`S (freno) 4 s en N: ${st()}`);
  log.push(`E (a R) parado: ${s.shift(1) ? 'entró' : 'no entró'} → ${st()}`);
  run(3, { throttle: 0.5 }); log.push(`acelerando en R 3 s: ${st()}`);
  run(2, { brake: 1 }); log.push(`S en R 2 s: ${st()}`);
  run(3, {}); log.push(`sin pedales en R 3 s (camina para atrás): ${st()}`);
  run(1, { pedal: 1 }); s.shift(-1); s.shift(-1); log.push(`frena y Q Q (a D): ${st()}`);
  run(5, { brake: 1 }); log.push(`S 5 s en D parado (no pone R): ${st()}`);
  console.log(log.join('\n'));
}
