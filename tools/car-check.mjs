// Mediciones como las de las pruebas de revista, para calibrar un auto con ficha real.
// Uso: node tools/car-check.mjs p504   (o r12)
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { vehicleById } from '../src/vehicles.js';
const spec = vehicleById(process.argv[2] || 'p504');
const mkT = (kind) => ({ heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => (kind === 'asfalto' ? 1 : 0.85), surfaceAt: () => ({ grip: 1, kind, drag: 0, visc: 0 }), limits: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 } });
const inp = (o) => Object.assign({ throttle: 0, brake: 0, steer: 0, handbrake: false, noReverse: true }, o);
const fresh = (kind = 'asfalto') => { const s = new CarSim(mkT(kind), spec); s.setSpec(spec); s.reset(0, 0, 0); for (let i = 0; i < 120; i++) s.step(1 / 120, inp({})); return s; };
const kmh = (s) => s.forwardSpeed * 3.6;

// Aceleración (caja automática, como la usa el juego)
{
  const s = fresh(); let t = 0; const at = {}; const x0 = s.pos.z; let d400 = null, d1000 = null, top = 0;
  for (let i = 0; i < 120 * 120; i++) {
    s.step(1 / 120, inp({ throttle: 1 })); t += 1 / 120;
    for (const v of [60, 80, 100, 120, 140]) if (!at[v] && kmh(s) >= v) at[v] = t;
    const d = Math.hypot(s.pos.x, s.pos.z - x0);
    if (!d400 && d >= 400) d400 = t; if (!d1000 && d >= 1000) d1000 = t;
    top = Math.max(top, kmh(s));
  }
  console.log(`${spec.name}: 0-60 ${at[60]?.toFixed(1)} · 0-80 ${at[80]?.toFixed(1)} · 0-100 ${at[100]?.toFixed(1)} · 0-120 ${at[120]?.toFixed(1)} · 0-140 ${at[140]?.toFixed(1)} s`);
  console.log(`  400 m ${d400?.toFixed(1)} s · 1000 m ${d1000?.toFixed(1)} s · máxima ${top.toFixed(1)} km/h a ${s.rpm | 0} rpm en ${s.gear}ª`);
}
// Frenadas (en frío)
{
  const out = [];
  for (const v0 of [60, 80, 100, 120]) {
    const s = fresh(); s.vel.set(0, 0, v0 / 3.6); s.forwardSpeed = v0 / 3.6; s.gear = spec.drive.gears.length;
    const z0 = s.pos.z; let n = 0;
    while (s.forwardSpeed > 0.2 && n++ < 120 * 30) s.step(1 / 120, inp({ brake: 1 }));
    out.push(`${v0}-0 ${(s.pos.z - z0).toFixed(1)} m`);
  }
  console.log('  frenadas:', out.join(' · '));
}
// Curva en tierra a 50 km/h con el volante fijo: ángulo de deriva antes y después de pisar a fondo
for (const [kind, st] of [['tierra', 0.18], ['tierra', 0.45], ['asfalto', 0.45]]) {
  const s = fresh(kind); s.vel.set(0, 0, 50 / 3.6); s.gear = 2;
  for (let i = 0; i < 240; i++) s.step(1 / 120, inp({ throttle: 0.3, steer: st }));
  const slip = () => { const vF = s.vel.x * Math.sin(s.yaw) + s.vel.z * Math.cos(s.yaw), vR = s.vel.x * Math.cos(s.yaw) - s.vel.z * Math.sin(s.yaw); return (Math.atan2(Math.abs(vR), Math.abs(vF)) * 180 / Math.PI).toFixed(1); };
  const a = slip(), yr0 = s.yawRate;
  let maxSlip = 0;
  for (let i = 0; i < 180; i++) { s.step(1 / 120, inp({ throttle: 1, steer: st })); maxSlip = Math.max(maxSlip, +slip()); }
  console.log(`  ${kind}, volante ${st}, curva a 50 km/h: deriva ${a}° → a fondo 1,5 s: máx ${maxSlip.toFixed(1)}°, giro ${(yr0 * 57.3).toFixed(0)} → ${(s.yawRate * 57.3).toFixed(0)} °/s, ${kmh(s).toFixed(0)} km/h`);
}
